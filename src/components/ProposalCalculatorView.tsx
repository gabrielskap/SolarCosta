import React, { useState, useEffect, useMemo, useRef, useId } from 'react';
import {
  Plus, Trash2, Calculator, Check, FileText, Download, Sparkles, Loader2,
  MapPinned, ArrowLeft, Boxes, User as UserIcon, Zap, Sun, CreditCard,
  Save, ShieldCheck, Info, CheckCircle2, Sliders, MapPin, X, ChevronLeft, ChevronRight, ChevronDown
} from 'lucide-react';
import { ModalCabecalho } from './comuns/ModalCabecalho';
import { dataDaProposta } from '../utils/dataProposta';
import { CHAVE_ESCOPO_PADRAO, EXCLUSOES_ESCOPO_PADRAO } from '../utils/escopoProposta';
import { dividirPagamentoAvista } from '../utils/pagamentoAvista';
import { Proposta, PropostaItem, Produto, Kit, Lead, User } from '../types';
import { maskCPFCNPJ, maskPhone, maskCEP, onlyDigits, docLabel, isValidCPFCNPJ, formatarEnderecoComNumero } from '../utils/format';
import {
  fetchAddressByCep,
  buildEnderecoLine,
  buildEnderecoBusca,
  buildCidadeUf,
  type EnderecoViaCEP,
} from '../services/cep';
import { Api, param, paramNum, type ConfigApp } from '../services/api';
import { slugDoTipoProduto } from '../services/mappers';
import { listarPlacas, type PlacaSolar } from '../services/placas';
import { salvarSimulacaoOffGrid } from '../services/offGrid';
import { calcularFinanciamento, moeda, type AjustesFinanciamento, type CampoFinanciamento } from '../../server/src/domain/financiamento';
import { calcularProposta, entradaSolarZerada, MAX_MODULOS_PROPOSTA, quantidadeInstaladaDaProposta, type EntradaSolar } from '../../server/src/domain/propostaSolar';
import { PropostaPremissas } from './PropostaPremissas';
import { configOffGridPadrao, dimensionarSistema, TENSAO_PADRAO_CARGA_OFF_GRID, type CargaOffGrid, type ConfigOffGrid, type EntradasOffGridProposta } from '../utils/offGrid';
import { DimensionamentoOffGrid } from './DimensionamentoOffGrid';
import { PropostaOffGridCampos } from './PropostaOffGridCampos';
import { SelecionarDimensionamentoOffGrid } from './SelecionarDimensionamentoOffGrid';
import { DicaProposta } from './DicaProposta';
import { FioBPropostaCampos } from './FioBPropostaCampos';
import { FIO_B_PADRAO } from '../../server/src/domain/fioB';
import { GARANTIAS_PROPOSTA_PADRAO, textoGarantiasProposta } from './GarantiasPropostaCampos';
import { PropostaDocumentoCampos } from './PropostaDocumentoCampos';
import { CabecalhoSecaoProposta } from './CabecalhoSecaoProposta';
import './PropostaOrcamento.css';
import { LevantamentoManual } from './mapa/LevantamentoManual';
import { PreviaLevantamento } from './mapa/PreviaLevantamento';
import type { LevantamentoTelhado } from '../utils/levantamentoTelhado';
import {
  PainelTelhado,
  type CoordenadaConhecida,
  type DadosTelhadoProposta,
} from './mapa/PainelTelhado';

interface ProposalCalculatorViewProps {
  propostas: Proposta[];
  produtos: Produto[];
  kits: Kit[];
  leads: Lead[];
  currentLeadId?: string;
  /**
   * Rascunho sendo retomado ("continuar preenchendo").
   *
   * Presente, muda duas coisas: o formulário nasce com o que já foi gravado em
   * vez dos padrões, e o salvamento ATUALIZA a proposta (PUT) em vez de criar
   * outra — é o id carregado aqui que o Api.saveProposta usa para decidir.
   */
  propostaExistente?: Proposta;
  /** Parâmetros e domínios vindos do banco (substituem os antigos literais). */
  config: ConfigApp | null;
  onSaveProposal: (proposta: Proposta) => Promise<Proposta | undefined>;
  onOpenPDF: (type: 'proposta' | 'contrato' | 'boleto', data: any) => void;
  currentUser: User;
  showToast: (title: string, type: 'success' | 'error' | 'info', description?: string) => void;
  /** Quando presente, exibe um link de retorno para a listagem de propostas. */
  onBack?: () => void;
}

const ETAPA = {
  cliente: 'proposta-etapa-1',
  telhado: 'proposta-telhado',
  sistema: 'proposta-etapa-2',
  kit: 'proposta-etapa-3',
  pagamento: 'proposta-etapa-4',
  documento: 'proposta-etapa-5',
} as const;

type EtapaProposta = typeof ETAPA[keyof typeof ETAPA];

const PASSOS = [
  { id: ETAPA.cliente, rotulo: 'Cliente', icone: UserIcon },
  { id: ETAPA.telhado, rotulo: 'Telhado', icone: MapPin },
  { id: ETAPA.sistema, rotulo: 'Sistema', icone: Sun },
  { id: ETAPA.kit, rotulo: 'Kit', icone: Boxes },
  { id: ETAPA.pagamento, rotulo: 'Pagamento', icone: CreditCard },
  { id: ETAPA.documento, rotulo: 'Documento', icone: FileText },
] as const;

/**
 * Remonta o bloco do telhado a partir da proposta gravada.
 *
 * Sem isto, retomar um rascunho e salvar de novo APAGARIA o layout: o
 * PainelTelhado só emite resultado depois de uma busca, e o
 * `...(dadosTelhado ?? {})` do montarProposta iria vazio para o banco.
 *
 * Os `??` cobrem proposta antiga, gravada antes de alguma das colunas existir
 * — o que importa é latitude/longitude, sem elas não há telhado nenhum.
 */
function telhadoDaProposta(p?: Proposta): DadosTelhadoProposta | null {
  if (!p || p.latitude == null || p.longitude == null) return null;
  return {
    latitude: p.latitude,
    longitude: p.longitude,
    placeId: p.placeId ?? '',
    enderecoFormatado: p.enderecoFormatado ?? '',
    edificacaoId: p.edificacaoId ?? '',
    mapaZoom: p.mapaZoom ?? 0,
    telhadoImagemData: p.telhadoImagemData,
    telhadoAreaM2: p.telhadoAreaM2 ?? 0,
    layoutModulos: p.layoutModulos ?? [],
    layoutSegmentos: p.layoutSegmentos ?? [],
    layoutAjusteManual: p.layoutAjusteManual ?? false,
    layoutModulo: p.layoutModulo,
  };
}

/**
 * Achata a lista da proposta até o que de fato vai para o telhado.
 *
 * Linha de kit não é equipamento: o equipamento são os `componentes` dela. Por
 * isso o kit é substituído pelos filhos, e não somado a eles — contar os dois
 * dobraria a potência do inversor e do painel na hora de dimensionar.
 */
function itensInstalados(itens: PropostaItem[]): PropostaItem[] {
  return itens.flatMap(item => (item.componentes?.length ? itensInstalados(item.componentes) : [item]));
}

function parametrosEspecificosOffGrid({ irradiacaoSolar, potenciaModuloWp, perdasSistema, ...config }: ConfigOffGrid) {
  return config;
}

function preencherTensaoOffGrid(equipamentos: CargaOffGrid[]) {
  return equipamentos.map(carga => carga.tensaoV === undefined
    ? { ...carga, tensaoV: TENSAO_PADRAO_CARGA_OFF_GRID }
    : carga);
}

const OFF_GRID_VAZIO: EntradasOffGridProposta = {
  equipamentos: [],
  config: parametrosEspecificosOffGrid(configOffGridPadrao),
};

function CampoDecimalSistema({ value, casas = 2, onChange, ...props }: Omit<
  React.ComponentProps<'input'>, 'type' | 'value' | 'onBlur'
> & { value?: number; casas?: number }) {
  const [digitado, setDigitado] = useState<string | null>(null);
  return (
    <input
      {...props}
      type="number"
      value={digitado ?? (value === undefined ? '' : Number(value.toFixed(casas)))}
      onChange={event => {
        setDigitado(event.target.value);
        onChange?.(event);
      }}
      onBlur={() => setDigitado(null)}
    />
  );
}

export const ProposalCalculatorView: React.FC<ProposalCalculatorViewProps> = ({
  propostas,
  produtos,
  kits,
  leads,
  currentLeadId,
  propostaExistente,
  config,
  onSaveProposal,
  onOpenPDF,
  currentUser,
  showToast,
  onBack
}) => {
  /*
   * Retomando um rascunho.
   *
   * Vale para a montagem inteira: a casca de rota troca de `key` quando a
   * proposta muda, então isto nunca vira de false para true com o formulário
   * já preenchido.
   */
  const idCampos = useId();
  const propostaSalva = useRef(propostaExistente);
  const salvando = useRef(false);
  const [ultimaVersaoSalva, setUltimaVersaoSalva] = useState<Date | null>(null);
  const [salvamentoEmCurso, setSalvamentoEmCurso] = useState(false);
  const editando = !!propostaExistente;
  const [dataProposta, setDataProposta] = useState(() => dataDaProposta(propostaExistente));
  const [levantamentoTelhado, setLevantamentoTelhado] = useState<LevantamentoTelhado | undefined>(propostaExistente?.levantamentoTelhado);
  const [telhadoVisitado, setTelhadoVisitado] = useState(false);
  const [versaoEditorTelhado, setVersaoEditorTelhado] = useState(0);
  const [mostrarPreviaTelhado, setMostrarPreviaTelhado] = useState(false);
  const [salvarVistaPendente, setSalvarVistaPendente] = useState(false);

  // Lead vinculado. Sem lead selecionado o formulário nasce em branco — antes
  // ele caía num lead fixo de demonstração ("Cristiano Duarte Almeida").
  const [leadIdSelecionado, setLeadIdSelecionado] = useState(
    propostaExistente?.leadId || currentLeadId || '',
  );
  const linkedLead = leads.find(l => l.id === leadIdSelecionado);
  const [buscaLead, setBuscaLead] = useState('');
  const [listaLeadsAberta, setListaLeadsAberta] = useState(false);
  const [indiceLead, setIndiceLead] = useState(0);
  const rotuloLead = (lead: typeof leads[number]) => [lead.numero, lead.nome, lead.cidade].filter(Boolean).join(' · ');
  const normalizarBusca = (valor: string) => valor.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const leadsFiltrados = leads.filter(lead => normalizarBusca(rotuloLead(lead)).includes(normalizarBusca(buscaLead)));
  const escolherLead = (id: string) => { setLeadIdSelecionado(id); setListaLeadsAberta(false); setBuscaLead(''); };

  /*
   * Form states.
   *
   * A ordem do `??` é a regra toda: o que foi GRAVADO na proposta ganha do
   * lead. O consultor pode ter corrigido o telefone ou o endereço depois de
   * copiá-los do cadastro, e reabrir o rascunho não pode desfazer isso —
   * inclusive quando o valor gravado é vazio de propósito.
   */
  const [clienteNome, setClienteNome] = useState(propostaExistente?.clienteNome ?? linkedLead?.nome ?? '');
  const [cpfCnpj, setCpfCnpj] = useState(propostaExistente?.cpfCnpj ?? linkedLead?.cpfCnpj ?? '');
  const [telefone, setTelefone] = useState(propostaExistente?.telefone ?? linkedLead?.telefone ?? '');
  const [email, setEmail] = useState(propostaExistente?.email ?? linkedLead?.email ?? '');
  const [enderecoInformado, setEnderecoInformado] = useState(propostaExistente?.endereco ?? linkedLead?.endereco ?? '');
  const [cidade, setCidade] = useState(propostaExistente?.cidade ?? linkedLead?.cidade ?? '');
  const [concessionaria, setConcessionaria] = useState(propostaExistente?.concessionaria ?? linkedLead?.concessionaria ?? '');
  const [telhado, setTelhado] = useState(propostaExistente?.telhado ?? linkedLead?.telhado ?? '');
  const [cep, setCep] = useState(propostaExistente?.cep ?? linkedLead?.cep ?? '');

  const [cepLoading, setCepLoading] = useState(false);

  /**
   * Retorno bruto do ViaCEP.
   *
   * Guardado porque o número do imóvel chega DEPOIS: sem ele, acrescentar
   * "512" à linha de endereço exigiria uma segunda consulta ou um parse da
   * string já formatada com "–".
   */
  const [enderecoViaCep, setEnderecoViaCep] = useState<EnderecoViaCEP | null>(null);
  const [numeroEndereco, setNumeroEndereco] = useState(
    (propostaExistente ? propostaExistente.numeroEndereco : linkedLead?.numeroEndereco) ?? '',
  );

  /**
   * O endereço digitado ou recuperado de uma proposta já é uma linha completa.
   * Para endereços trazidos do lead ou do CEP, a linha acompanha o número.
   */
  const [enderecoCompleto, setEnderecoCompleto] = useState(propostaExistente?.endereco != null);
  const endereco = enderecoCompleto ? enderecoInformado : formatarEnderecoComNumero(enderecoInformado, numeroEndereco);

  /** Coordenada já gravada no lead (V005): dispensa o geocoding. */
  const [coordenadaLead, setCoordenadaLead] = useState<CoordenadaConhecida | null>(null);

  /**
   * Alvo da busca automática de telhado.
   *
   * DERIVADO, não estado: assim é impossível ficar defasado em relação a
   * `enderecoViaCep`/`numeroEndereco`, e como é string primitiva serve de
   * dependência estável do efeito lá dentro do PainelTelhado.
   *
   * Nulo quando o CEP não tem logradouro (CEP geral de cidade, tipo
   * 30000-000): esse endereço geocodifica no centro do município, a Solar API
   * responde 404 e as chamadas do Google saem da fatura à toa. Nesses casos o
   * consultor digita o endereço e usa o botão de busca manual.
   */
  const localizacaoPronta = onlyDigits(cep).length === 8 && !!numeroEndereco.trim();
  const consultaAuto = localizacaoPronta && enderecoViaCep?.logradouro && onlyDigits(enderecoViaCep.cep) === onlyDigits(cep)
    ? buildEnderecoBusca(enderecoViaCep, numeroEndereco)
    : null;

  /**
   * Último CEP efetivamente consultado.
   *
   * O onChange dispara a cada tecla e a máscara pode reemitir o mesmo valor;
   * apagar e redigitar o último dígito também refaria a consulta — e agora
   * arrastaria a cadeia paga do Google atrás.
   */
  const ultimoCepConsultado = useRef('');

  // Integração CEP -> endereço (ViaCEP): preenche endereço e cidade/UF.
  const handleCepLookup = async (cepValue: string) => {
    const digitos = onlyDigits(cepValue);
    if (digitos.length !== 8 || digitos === ultimoCepConsultado.current) return;
    ultimoCepConsultado.current = digitos;

    setCepLoading(true);
    const result = await fetchAddressByCep(cepValue);
    if (ultimoCepConsultado.current !== digitos) return;
    setCepLoading(false);
    if (!result.ok || !result.endereco) {
      // Deixa reconsultar: o erro pode ter sido de rede, não do CEP.
      ultimoCepConsultado.current = '';
      showToast('CEP não encontrado', 'error', result.erro || 'Verifique o CEP informado.');
      return;
    }

    setEnderecoViaCep(result.endereco);
    // E invalida a coordenada herdada do lead — o imóvel agora é outro.
    setCoordenadaLead(null);

    const linha = buildEnderecoLine(result.endereco);
    if (linha) {
      setEnderecoInformado(linha);
      setEnderecoCompleto(!result.endereco.logradouro);
    }
    const cidadeUf = buildCidadeUf(result.endereco);
    if (cidadeUf) setCidade(cidadeUf);
    showToast('Endereço preenchido', 'success', `${linha || cidadeUf} (via ViaCEP).`);
  };

  const cpfInvalido = !!cpfCnpj && !isValidCPFCNPJ(cpfCnpj);

  // Parâmetros de dimensionamento — vêm de SolarCosta_Parametros.
  // Os números abaixo do `??` são só rede de segurança para o caso de a
  // configuração ainda não ter chegado; a fonte da verdade é o banco.
  const [consumoKwh, setConsumoKwh] = useState(propostaExistente?.consumoKwh ?? 0);
  const [tarifaKwh, setTarifaKwh] = useState(() => propostaExistente?.tarifaKwh ?? 0);
  const [hsp, setHsp] = useState(() => propostaExistente?.hsp ?? 0);
  const [perdasPct, setPerdasPct] = useState(() => propostaExistente?.perdasPct ?? 0);
  const [moduloWp, setModuloWp] = useState(() => propostaExistente?.moduloWp ?? 0);

  const legado = !!propostaExistente && !propostaExistente.calculoSolar;
  const [revisaoConfirmada, setRevisaoConfirmada] = useState(false);
  const [entradaSolar, setEntradaSolar] = useState<EntradaSolar>(() => {
    const entradas = propostaExistente?.calculoSolar?.entradas;
    const offGridSalvo = entradas?.offGrid;
    if (offGridSalvo) {
      return { ...entradas, offGrid: { ...offGridSalvo, equipamentos: preencherTensaoOffGrid(offGridSalvo.equipamentos) } };
    }
    return entradas ?? {
      ...entradaSolarZerada(),
      ...(!propostaExistente ? { fioB: { ...FIO_B_PADRAO } } : {}),
      ...(propostaExistente ? { ucs: [{ nome: 'UC 1', meses: Array(12).fill(propostaExistente.consumoKwh), adicionalKwh: 0, disponibilidadeKwh: 0 }], hspMensal: Array(12).fill(propostaExistente.hsp) } : {}),
    };
  });
  const atualizarEntradaSolar = (e: EntradaSolar) => {
    setEntradaSolar(e);
    setConsumoKwh(e.ucs.reduce((s, u) => s + u.meses.reduce((a, b) => a + b, 0) / 12, 0));
    setHsp(e.hspMensal.reduce((a, b) => a + b, 0) / 12);
    setModuloWp(e.moduloWp); setPerdasPct(e.perdasPct);
    if (legado) setRevisaoConfirmada(false);
  };

  const [trocandoOffGrid, setTrocandoOffGrid] = useState(false);
  const [cadastrandoOffGrid, setCadastrandoOffGrid] = useState(false);
  const offGrid = entradaSolar.offGrid ?? OFF_GRID_VAZIO;
  const parametrosSistemaValidos = hsp > 0 && hsp <= 24 && Number.isInteger(moduloWp) && moduloWp > 0
    && Number.isFinite(perdasPct) && perdasPct >= 0 && perdasPct < 100;
  const configOffGrid = useMemo(() => ({
    ...offGrid.config,
    irradiacaoSolar: parametrosSistemaValidos ? hsp : configOffGridPadrao.irradiacaoSolar,
    potenciaModuloWp: parametrosSistemaValidos ? moduloWp : configOffGridPadrao.potenciaModuloWp,
    perdasSistema: parametrosSistemaValidos ? perdasPct : configOffGridPadrao.perdasSistema,
  }), [offGrid.config, parametrosSistemaValidos, hsp, moduloWp, perdasPct]);
  const { resultado: dimensionamentoOffGrid, erro: erroOffGrid } = useMemo(() => {
    const equipamentoSemNome = offGrid.equipamentos.findIndex(carga => !carga.nome.trim());
    if (equipamentoSemNome >= 0) return { erro: `Informe o nome do equipamento ${equipamentoSemNome + 1}.` };
    try {
      const resultado = dimensionarSistema(offGrid.equipamentos, configOffGrid);
      return { resultado: resultado.consumoDiarioKWh > 0 ? resultado : undefined };
    } catch (erro) {
      return { erro: erro instanceof Error ? erro.message : 'Dimensionamento off-grid inválido.' };
    }
  }, [offGrid.equipamentos, configOffGrid]);

  const consumoMensalOffGrid = (dimensionamentoOffGrid?.consumoDiarioKWh ?? 0) * 30;
  const impedimentoAplicarOffGrid = erroOffGrid ? undefined
    : offGrid.equipamentos.length === 0 ? 'Adicione um equipamento em Cargas Críticas.'
    : !dimensionamentoOffGrid ? 'Em Cargas Críticas, preencha Potência (W), Quantidade e Horas de uso por dia com valores maiores que zero.'
    : !Number.isFinite(consumoMensalOffGrid) ? 'O consumo mensal excede o limite de cálculo da proposta.'
    : undefined;

  const aplicarOffGrid = () => {
    if (erroOffGrid || impedimentoAplicarOffGrid) return;
    atualizarEntradaSolar({
      ...entradaSolar,
      ucs: [{
        nome: 'Cargas críticas',
        meses: Array(12).fill(consumoMensalOffGrid),
        adicionalKwh: 0,
        disponibilidadeKwh: 0,
      }],
      moduloWp,
      perdasPct,
    });
    showToast('Premissas atualizadas', 'success', 'O consumo mensal foi atualizado com as cargas críticas.');
  };

  const impedimentoCadastroOffGrid = !clienteNome.trim() ? 'Informe o nome do cliente na proposta.'
    : erroOffGrid ?? (!dimensionamentoOffGrid ? 'Informe cargas com consumo diário para cadastrar.'
      : !parametrosSistemaValidos ? 'Complete HSP, potência do módulo e perdas em Dimensionamento do sistema.' : undefined);

  const cadastrarOffGrid = async (titulo: string) => {
    if (cadastrandoOffGrid || impedimentoCadastroOffGrid) return;
    setCadastrandoOffGrid(true);
    try {
      const simulacao = await salvarSimulacaoOffGrid({
        titulo,
        leadId: linkedLead?.id ?? null,
        cliente: { nome: clienteNome.trim(), empresa: '', cnpj: '', telefone: '', email: '' },
        equipamentos: offGrid.equipamentos,
        config: configOffGrid,
      });
      setEntradaSolar(prev => ({
        ...prev,
        origemOffGrid: { id: simulacao.id, titulo: simulacao.titulo, importadoEm: new Date().toISOString() },
      }));
      showToast('Dimensionamento cadastrado', 'success', 'Disponível no catálogo off-grid.');
    } catch {
      showToast('Falha ao cadastrar dimensionamento', 'error', 'Tente salvar no catálogo novamente.');
    } finally {
      setCadastrandoOffGrid(false);
    }
  };

  // Despesas fixas da conta — o que o cliente continua pagando mesmo gerando a
  // própria energia, e que a folha de despesas mensais do PDF imprime.
  // Começam em 0 e são semeadas pela concessionária no efeito mais abaixo.
  const [iluminacaoPublicaSemSfcr, setIluminacaoPublicaSemSfcr] = useState(propostaExistente?.iluminacaoPublicaSemSfcr ?? 0);
  const [custoDisponibilidade, setCustoDisponibilidade] = useState(propostaExistente?.custoDisponibilidade ?? 0);
  const [iluminacaoPublicaComSfcr, setIluminacaoPublicaComSfcr] = useState(propostaExistente?.iluminacaoPublicaComSfcr ?? 0);

  // Kit vazio: o consultor monta a partir do catálogo real. Retomando um
  // rascunho, vem o kit que já estava montado.
  const [kitItens, setKitItens] = useState<PropostaItem[]>(propostaExistente?.kitItens ?? []);

  // Valor negociado: null = não negociado, vale a soma dos itens. Não é 0 por
  // padrão porque 0 é um valor negociado legítimo (bonificação) e os dois
  // precisam ser distinguíveis até o banco.
  const [valorNegociado, setValorNegociado] = useState<number | null>(
    propostaExistente?.valorTotalAjustado ?? null,
  );

  // Payment Options
  const [formaPagamento, setFormaPagamento] = useState<'avista' | 'cartao' | 'financiamento'>(propostaExistente?.formaPagamento ?? 'avista');
  const [exibirDescontoProposta, setExibirDescontoProposta] = useState(propostaExistente?.exibirDescontoProposta ?? true);
  const [pagamentoAvistaEtapas, setPagamentoAvistaEtapas] = useState(propostaExistente?.pagamentoAvistaEtapas ?? false);
  const [entradaAvistaPct, setEntradaAvistaPct] = useState(propostaExistente?.entradaAvistaPct ?? 50);
  const alterarPercentualAvista = (valor: string, entrega = false) => {
    const percentual = Math.round(Math.min(100, Math.max(0, Number(valor) || 0)) * 100) / 100;
    setEntradaAvistaPct(entrega ? Number((100 - percentual).toFixed(2)) : percentual);
  };
  const [descontoAvistaPct, setDescontoAvistaPct] = useState(() => propostaExistente?.descontoAvistaPct ?? 0);
  const [parcelasCartao, setParcelasCartao] = useState(() => propostaExistente?.parcelasCartao ?? 0);
  const [taxaCartaoPct, setTaxaCartaoPct] = useState(() => propostaExistente?.taxaCartaoPct ?? 0);

  const [entradaFinanciamentoPct, setEntradaFinanciamentoPct] = useState(() => propostaExistente?.entradaFinanciamentoPct ??
    (propostaExistente?.valorTotal ? moeda((propostaExistente.entradaFinanciamentoValor ?? 0) / propostaExistente.valorTotal * 100) : 0));
  const [entradaFinanciamentoEditada, setEntradaFinanciamentoEditada] = useState(false);
  const manterEntradaLegada = !entradaFinanciamentoEditada && propostaExistente?.entradaFinanciamentoPct == null && propostaExistente?.entradaFinanciamentoValor != null;
  const [parcelasFinanciamento, setParcelasFinanciamento] = useState<number | ''>(() => propostaExistente?.parcelasFinanciamento || '');
  const [jurosFinanciamentoMesPct, setJurosFinanciamentoMesPct] = useState<number | ''>(() => propostaExistente?.jurosFinanciamentoMesPct ?? '');
  const [financiamentoAjustes, setFinanciamentoAjustes] = useState<AjustesFinanciamento>(propostaExistente?.financiamentoAjustes ?? {});
  const ajustarFinanciamento = (campo: CampoFinanciamento, valor: string) => setFinanciamentoAjustes(atual => {
    const proximo = { ...atual };
    if (valor === '') delete proximo[campo]; else proximo[campo] = Number(valor);
    return proximo;
  });
  const [bancoFinanciamento, setBancoFinanciamento] = useState(propostaExistente?.bancoFinanciamento ?? '');

  // Observações da proposta: em branco. Os textos prontos ficam em
  // SolarCosta_ObservacaoPresets e são inseridos com um clique.
  const [observacoes, setObservacoes] = useState<string>(propostaExistente?.observacoes ?? '');
  const [textoEscopoPadrao, setTextoEscopoPadrao] = useState(() => param(config, CHAVE_ESCOPO_PADRAO, EXCLUSOES_ESCOPO_PADRAO));
  const [exclusoesEscopo, setExclusoesEscopo] = useState(() => propostaExistente
    ? propostaExistente.exclusoesEscopo ?? EXCLUSOES_ESCOPO_PADRAO
    : param(config, CHAVE_ESCOPO_PADRAO, EXCLUSOES_ESCOPO_PADRAO));
  const escopoEditado = useRef(false);
  const padraoEscopoAlterado = useRef(false);
  const [salvandoEscopoPadrao, setSalvandoEscopoPadrao] = useState(false);
  // Busca o padrão atual mesmo quando a configuração do App veio de outra tela.
  useEffect(() => {
    let ativo = true;
    Api.getConfig().then(atual => {
      if (!ativo || padraoEscopoAlterado.current) return;
      const texto = param(atual, CHAVE_ESCOPO_PADRAO, EXCLUSOES_ESCOPO_PADRAO);
      setTextoEscopoPadrao(texto);
      if (!propostaExistente && !escopoEditado.current) setExclusoesEscopo(texto);
    }).catch(() => { /* Mantém o padrão já carregado se a atualização falhar. */ });
    return () => { ativo = false; };
  }, []);
  const definirEscopoPadrao = async () => {
    if (salvandoEscopoPadrao) return;
    padraoEscopoAlterado.current = true;
    setSalvandoEscopoPadrao(true);
    try {
      const salvo = await Api.salvarEscopoPadrao(exclusoesEscopo);
      setTextoEscopoPadrao(salvo.texto);
      showToast('Texto padrão salvo', 'success', 'Este texto será preenchido nas novas propostas.');
    } catch {
      showToast('Não foi possível salvar o padrão', 'error', 'Tente novamente.');
    } finally {
      setSalvandoEscopoPadrao(false);
    }
  };
  const [garantiasEquipamentos, setGarantiasEquipamentos] = useState(
    () => ({ ...GARANTIAS_PROPOSTA_PADRAO, ...propostaExistente?.garantiasEquipamentos }),
  );
  // Também recebe os prazos salvos pelo painel do PDF, sem perder a edição ao voltar.
  useEffect(() => {
    const salvas = { ...GARANTIAS_PROPOSTA_PADRAO, ...propostaExistente?.garantiasEquipamentos };
    setObservacoes(atual => atual.replace(textoGarantiasProposta(garantiasEquipamentos), textoGarantiasProposta(salvas)));
    setGarantiasEquipamentos(salvas);
  }, [propostaExistente?.garantiasEquipamentos]);

  const [responsavelTecnico, setResponsavelTecnico] = useState(propostaExistente?.responsavelTecnico ?? '');
  const [crea, setCrea] = useState(propostaExistente?.crea ?? '');
  const [conselhoProfissional, setConselhoProfissional] = useState<'CREA' | 'CRT'>(propostaExistente?.conselhoProfissional ?? 'CREA');

  /**
   * Só reaplica quando o LEAD muda de fato.
   *
   * `leads` é recriado pelo App a cada recarga — e salvar a proposta chama
   * getLeads(). Sem esta trava o formulário voltava sozinho para os dados do
   * lead logo depois de salvar, e agora ainda reinjetaria a coordenada,
   * disparando chamadas pagas do Google a cada save.
   *
   * Nasce com o lead da proposta retomada justamente para isso: sem ele, abrir
   * um rascunho sobrescreveria na hora os dados gravados com os do cadastro.
   */
  const leadAplicado = useRef<string | null>(propostaExistente?.leadId || null);

  // Ao trocar de lead, o formulário reflete o cliente escolhido.
  useEffect(() => {
    if (leadAplicado.current === leadIdSelecionado) return;
    const lead = leads.find(l => l.id === leadIdSelecionado);
    if (!lead) return;
    leadAplicado.current = leadIdSelecionado;
    setClienteNome(lead.nome || '');
    setCpfCnpj(lead.cpfCnpj || '');
    setTelefone(lead.telefone || '');
    setEmail(lead.email || '');
    setEnderecoInformado(lead.endereco || '');
    setCidade(lead.cidade || '');
    setConcessionaria(lead.concessionaria || '');
    setTelhado(lead.telhado || '');
    setCep(lead.cep || '');


    // O endereço do lead veio pronto do banco: não há payload do ViaCEP para
    // remontar a linha, então a busca automática por endereço fica desligada
    // até o consultor mexer no CEP (a coordenada abaixo cobre o caso comum).
    setEnderecoViaCep(null);
    setNumeroEndereco(lead.numeroEndereco ?? '');
    setEnderecoCompleto(false);
    // Zera a trava para que redigitar o próprio CEP do lead volte a consultar
    // o ViaCEP — é o caminho do consultor que quer a busca por satélite num
    // lead antigo, sem coordenada gravada.
    ultimoCepConsultado.current = '';
    setCepLoading(false);

    // Coordenada gravada por uma proposta anterior deste lead: o painel abre
    // já localizado, pulando o geocoding.
    setCoordenadaLead(
      lead.latitude != null && lead.longitude != null
        ? { latitude: lead.latitude, longitude: lead.longitude, placeId: lead.placeId }
        : null,
    );
  }, [leadIdSelecionado, leads]);

  const [customLogoUrl, setCustomLogoUrl] = useState<string>(propostaExistente?.customLogoUrl ?? '');

  /*
   * Telhado por satélite. Fica nulo enquanto o consultor não buscar — a
   * proposta é válida sem isso, só não ganha a página do layout no PDF.
   *
   * Num rascunho retomado começa com o layout JÁ GRAVADO, e não com a
   * coordenada jogada no painel para ele buscar de novo: refazer a busca
   * gastaria as três chamadas do Google a cada reabertura e, pior, trocaria um
   * layout ajustado à mão pelo empacotamento automático. Quem quiser refazer
   * usa o botão de busca do painel.
   */
  const [dadosTelhado, setDadosTelhado] = useState<DadosTelhadoProposta | null>(
    () => telhadoDaProposta(propostaExistente),
  );

  // Modal to add catalog item
  const [isAddItemOpen, setIsAddItemOpen] = useState(false);
  // As etapas ficam montadas para preservar os campos e editores ao navegar.
  const [secaoVisivel, setSecaoVisivel] = useState<EtapaProposta>(ETAPA.cliente);
  const indiceEtapa = PASSOS.findIndex(passo => passo.id === secaoVisivel);
  const inicioEtapas = useRef<HTMLDivElement>(null);
  const barraEtapas = useRef<HTMLDivElement>(null);
  const dataPropostaRef = useRef<HTMLInputElement>(null);

  const abrirEtapa = (etapa: EtapaProposta, botao?: HTMLElement, campoId?: string) => {
    setSecaoVisivel(etapa);
    if (etapa === ETAPA.telhado) setTelhadoVisitado(true);
    requestAnimationFrame(() => {
      const inicio = inicioEtapas.current;
      const barra = barraEtapas.current;
      if (inicio && barra && inicio.getBoundingClientRect().top < barra.getBoundingClientRect().top) {
        inicio.scrollIntoView({ block: 'start' });
      }
      barra?.querySelector('[aria-current="step"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      const campo = campoId && document.getElementById(campoId);
      const alvo = campo || botao || document.getElementById(etapa);
      alvo?.focus({ preventScroll: true });
      if (campo && campo.getBoundingClientRect().bottom > window.innerHeight) {
        campo.scrollIntoView({ block: 'nearest' });
      }
    });
  };

  /*
   * Seleção do modal de adicionar item.
   *
   * Começa vazia de propósito. Inicializar com `produtos[0]?.id` parecia
   * conveniente, mas `produtos` chega por fetch: na primeira renderização a
   * lista está vazia, o estado congela em '' e o <select> mostrava o primeiro
   * produto sem que ele estivesse selecionado de fato. Com '' há uma opção
   * "Selecione…" explícita, e o handler simplesmente não acha nada se ninguém
   * escolheu.
   */
  const [abaCatalogo, setAbaCatalogo] = useState<'kit' | 'produto'>('kit');
  const [selectedCatalogKitId, setSelectedCatalogKitId] = useState('');
  const [selectedCatalogProdutoId, setSelectedCatalogProdutoId] = useState('');
  const [qtdAvulsoDigitada, setQtdAvulso] = useState<number>();
  const [valorAvulso, setValorAvulso] = useState(0);

  // Soma dos itens. Só o topo da lista entra: componente de kit tem valor 0,
  // porque o preço do kit está na linha-pai.
  const somaDosItens = kitItens.reduce((acc, item) => acc + item.total, 0);

  // O valor negociado, quando existe, SUBSTITUI a soma — e tudo o que vem
  // depois (payback, entrada, parcela, PDF) consome esta constante, então
  // manter o nome é o que faz o ajuste se propagar sem mais nenhuma mudança.
  const valorTotalInvestimento = valorNegociado ?? somaDosItens;

  const financiamento = calcularFinanciamento({
    investimento: valorTotalInvestimento,
    entradaPct: manterEntradaLegada ? undefined : entradaFinanciamentoPct,
    entradaValor: manterEntradaLegada ? propostaExistente.entradaFinanciamentoValor : undefined,
    jurosMesPct: jurosFinanciamentoMesPct === '' ? undefined : jurosFinanciamentoMesPct,
    parcelas: parcelasFinanciamento === '' ? undefined : parcelasFinanciamento,
    ajustes: financiamentoAjustes,
  });
  const entradaValor = financiamento.entradaValor;
  const pmtParcelaFinanciamento = financiamento.parcela;
  const financiamentoPendente = formaPagamento === 'financiamento' && !financiamento.completo;

  /*
   * Parâmetros técnicos que o catálogo já responde.
   *
   * Potência do inversor e dimensões do módulo só existiam dentro de
   * "Premissas e Parâmetros Avançados", que nasce fechado. O efeito prático
   * era montar um kit com micro inversor e painel cadastrados, preencher a
   * potência do módulo e mesmo assim esbarrar em "Informe potência do módulo,
   * inversor e tarifa maiores que zero" na hora de gerar o PDF — o formulário
   * pedia à mão um número que os próprios itens da proposta já carregam.
   *
   * Agora a ordem é: levantamento do telhado, depois o que o consultor digitou
   * à mão, depois o catálogo. Nada disso sobrescreve valor digitado.
   */
  const itensDoKit = itensInstalados(kitItens);
  // Catálogo de placas: é onde moram as dimensões do módulo. Indisponível, os
  // campos manuais continuam valendo e a proposta só não ganha a área automática.
  const [placas, setPlacas] = useState<PlacaSolar[]>([]);
  useEffect(() => {
    let ativo = true;
    listarPlacas().then(lista => { if (ativo) setPlacas(lista); }).catch(() => undefined);
    return () => { ativo = false; };
  }, []);
  const produtoDoItem = (item: PropostaItem) => produtos.find(p => p.id === item.produtoId);
  const tipoDoItem = (item: PropostaItem) => {
    const produto = produtoDoItem(item);
    return produto ? slugDoTipoProduto(produto.tipo) : item.tipoProduto;
  };
  const contarPaineis = (itens: PropostaItem[]) => itensInstalados(itens).reduce(
    (total, item) => total + (tipoDoItem(item) === 'modulo' ? item.qtd : 0),
    0,
  );
  const modulosEquipamentos = contarPaineis(kitItens);
  const porEquipamentos = entradaSolar.modo === 'tecnico';
  const usaQuantidadePrevista = porEquipamentos && !levantamentoTelhado?.placas.length && modulosEquipamentos === 0;
  const quantidadePrevistaInformada = entradaSolar.quantidadePrevista;
  const quantidadePrevistaValida = quantidadePrevistaInformada !== undefined &&
    Number.isInteger(quantidadePrevistaInformada) && quantidadePrevistaInformada > 0 &&
    quantidadePrevistaInformada <= MAX_MODULOS_PROPOSTA;
  const quantidadePrevista = quantidadePrevistaValida ? quantidadePrevistaInformada : undefined;
  const quantidadePrevistaInvalida = usaQuantidadePrevista && quantidadePrevistaInformada !== undefined && !quantidadePrevistaValida;
  const quantidadeInstalada = quantidadeInstaladaDaProposta(
    entradaSolar.modo, levantamentoTelhado?.placas.length, modulosEquipamentos, quantidadePrevista,
  );
  const produtoAvulso = produtos.find(produto => produto.id === selectedCatalogProdutoId);
  const qtdAvulso = qtdAvulsoDigitada ?? (
    usaQuantidadePrevista && slugDoTipoProduto(produtoAvulso?.tipo) === 'modulo' ? quantidadePrevista ?? 0 : 0
  );

  // Micro inversor entra várias vezes no mesmo kit: o que limita o sistema é a
  // soma das unidades instaladas, e não a potência de uma delas.
  const inversorKwDoKit = itensDoKit.reduce((soma, item) => (
    slugDoTipoProduto(produtoDoItem(item)?.tipo) === 'inversor'
      ? soma + ((produtoDoItem(item)?.potenciaWp ?? 0) * item.qtd) / 1000
      : soma
  ), 0);

  // Largura e altura não ficam no produto, e sim na placa cadastrada — é por
  // ela que a área estimada deixa de imprimir 0 m² sem ninguém digitar nada.
  const placaDoKit = itensDoKit.reduce<PlacaSolar | undefined>((achada, item) => (
    achada ?? (tipoDoItem(item) === 'modulo'
      ? placas.find(p => p.ativo && p.produtoId === item.produtoId)
      : undefined)
  ), undefined);

  const inversorKwEfetivo = entradaSolar.inversorKw || inversorKwDoKit;
  const larguraEfetivaM = levantamentoTelhado?.modulo.larguraM || entradaSolar.larguraM || placaDoKit?.larguraM || 0;
  const alturaEfetivaM = levantamentoTelhado?.modulo.alturaM || entradaSolar.alturaM || placaDoKit?.alturaM || 0;

  const calculoSolar = calcularProposta({
    ...entradaSolar, moduloWp, perdasPct, tarifa: tarifaKwh,
    inversorKw: inversorKwEfetivo,
    larguraM: larguraEfetivaM,
    alturaM: alturaEfetivaM,
    taxaSem: iluminacaoPublicaSemSfcr, disponibilidadeReais: custoDisponibilidade, taxaCom: iluminacaoPublicaComSfcr,
    investimento: valorTotalInvestimento, parcela: formaPagamento === 'financiamento' ? pmtParcelaFinanciamento : 0,
    parcelas: formaPagamento === 'financiamento' && financiamento.completo ? Number(parcelasFinanciamento) : 0,
    considerarParcelasPayback: formaPagamento === 'financiamento' && entradaSolar.considerarParcelasPayback === true,
    entradaFinanciamento: entradaValor,
    quantidadeInstalada,
    quantidadePrevista,
  });
  if (financiamentoPendente) {
    calculoSolar.erros.push(...Object.values(financiamento.erros));
    calculoSolar.completo = false;
  }
  const preservarLegado = legado && !revisaoConfirmada;
  const potenciaKwpCalculada = preservarLegado ? propostaExistente.potenciaKwp : calculoSolar.potenciaKwp;
  const potenciaKwpExibida = potenciaKwpCalculada.toLocaleString('pt-BR', { maximumFractionDigits: 2 });
  const modulosQtdCalculada = preservarLegado ? propostaExistente.modulosQtd : calculoSolar.modulosQtd;
  const geracaoMediaKwh = preservarLegado ? propostaExistente.geracaoMediaKwh : calculoSolar.geracaoMediaKwh;
  const areaEstimadaM2 = preservarLegado ? propostaExistente.areaEstimadaM2 : calculoSolar.areaEstimadaM2;
  const coberturaPct = preservarLegado ? propostaExistente.coberturaPct : calculoSolar.coberturaPct;
  const economiaMensal = preservarLegado
    ? (formaPagamento === 'financiamento' ? propostaExistente.economiaAnual / 12 - pmtParcelaFinanciamento : propostaExistente.economiaMensal)
    : calculoSolar.economiaMensal;
  const economiaAnual = preservarLegado ? propostaExistente.economiaAnual : calculoSolar.economiaAnual;
  const economia25Anos = preservarLegado ? propostaExistente.economia25Anos : calculoSolar.economia25Anos;
  const paybackAnos = preservarLegado ? propostaExistente.paybackAnos : calculoSolar.paybackAnos;

  const modulosRecomendados = Math.ceil(calculoSolar.quantidadeCalculada);
  const avisoPaineis = (itens: PropostaItem[]): string | null => {
    const quantidade = contarPaineis(itens);
    if (!itens.length || !(modulosRecomendados > quantidade)) return null;
    return `Painéis: ${quantidade.toLocaleString('pt-BR')}/${modulosRecomendados.toLocaleString('pt-BR')} recomendados.`;
  };
  const avisoPaineisAtual = avisoPaineis(kitItens);

  const handleUpdateItemQtd = (id: string, newQtd: number) => {
    if (newQtd <= 0) return;
    setKitItens(prev => prev.map(item => {
      if (item.id !== id) return item;
      return {
        ...item,
        qtd: newQtd,
        total: newQtd * item.valorUnit,
        // Dobrar a quantidade de kits dobra o que vai ser instalado — e é
        // disso que a baixa de estoque da obra depende. Reescala a partir da
        // quantidade unitária, e não do valor atual, para não acumular erro a
        // cada ajuste.
        componentes: item.componentes?.map(c => ({
          ...c,
          qtd: (c.qtdUnitaria ?? c.qtd) * newQtd,
        })),
      };
    }));
  };

  const handleUpdateItemValor = (id: string, novoValor: number) => {
    if (novoValor < 0) return;
    setKitItens(prev => prev.map(item => (
      item.id === id ? { ...item, valorUnit: novoValor, total: item.qtd * novoValor } : item
    )));
  };

  const handleRemoveItem = (id: string) => {
    setKitItens(prev => prev.filter(item => item.id !== id));
  };

  const handleAddCatalogKit = () => {
    const kit = kits.find(k => k.id === selectedCatalogKitId);
    if (!kit) return;

    const base = Date.now();
    const novoItem: PropostaItem = {
      id: `i-${base}`,
      kitId: kit.id,
      descricao: kit.nome,
      qtd: 1,
      valorUnit: kit.preco,
      total: kit.preco,
      // Os componentes entram com valor 0: o preço está na linha do kit. Eles
      // existem para o PDF listar o equipamento e para a obra baixar estoque.
      componentes: kit.itens.map((i, idx) => ({
        id: `i-${base}-${idx}`,
        produtoId: i.produtoId,
        kitId: kit.id,
        descricao: i.produtoNome,
        qtd: i.qtd,
        qtdUnitaria: i.qtd,
        valorUnit: 0,
        total: 0,
      })),
    };

    setKitItens(prev => [...prev, novoItem]);
    setIsAddItemOpen(false);
    setSelectedCatalogKitId('');
    const aviso = avisoPaineis([...kitItens, novoItem]);
    showToast(aviso ? 'Kit incluído com menos painéis que o recomendado' : 'Kit adicionado', aviso ? 'info' : 'success', aviso ?? `${kit.nome} incluído na proposta.`);
  };

  const handleAddCatalogItem = () => {
    const prod = produtoAvulso;
    if (!prod) return;
    if (!(qtdAvulso > 0) || !Number.isFinite(qtdAvulso) || valorAvulso < 0 || !Number.isFinite(valorAvulso)) {
      showToast('Item incompleto', 'error', 'Informe quantidade maior que zero e valor unitário válido.');
      return;
    }

    const total = qtdAvulso * valorAvulso;
    const newItem: PropostaItem = {
      id: `i-${Date.now()}`,
      produtoId: prod.id,
      descricao: prod.nome,
      qtd: qtdAvulso,
      // Produto não tem mais preço de cadastro: o valor é o digitado aqui.
      valorUnit: valorAvulso,
      total,
    };

    setKitItens(prev => [...prev, newItem]);
    setIsAddItemOpen(false);
    // Zera a seleção: sem isso o próximo item abriria com a quantidade e o
    // valor do anterior já preenchidos, e é fácil salvar sem reparar.
    setSelectedCatalogProdutoId('');
    setQtdAvulso(undefined);
    setValorAvulso(0);
    const aviso = avisoPaineis([...kitItens, newItem]);
    showToast(aviso ? 'Item incluído; quantidade de painéis inferior à recomendada' : 'Item adicionado', aviso ? 'info' : 'success', aviso ?? `${prod.nome} incluído na proposta.`);
  };

  // Espelha os requisitos mínimos do backend (propostaSchema): sem isso, o
  // POST falha depois que o PDF já foi aberto/impresso com dados fictícios.
  const validarProposta = (rascunho = false, silencioso = false): boolean => {
    const manterPosicao = editando && rascunho;
    const irParaPendencia = (etapa: EtapaProposta, campoId?: string) => {
      if (!manterPosicao) abrirEtapa(etapa, undefined, campoId);
    };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dataProposta) || !Number.isFinite(Date.parse(dataProposta))) {
      if (!silencioso) {
        showToast('Data inválida', 'error', 'Informe a data da proposta.');
        if (!manterPosicao) dataPropostaRef.current?.focus();
      }
      return false;
    }
    if (silencioso && (!clienteNome.trim() || cpfInvalido)) return false;
    if (!clienteNome.trim()) {
      showToast('Campos incompletos', 'error', 'Informe o nome do cliente.');
      irParaPendencia(ETAPA.cliente, idCampos + '-campo-1');
      return false;
    }
    if (cpfInvalido) {
      showToast('Documento inválido', 'error', `Verifique o ${docLabel(cpfCnpj)} informado.`);
      irParaPendencia(ETAPA.cliente, idCampos + '-campo-2');
      return false;
    }
    if (erroOffGrid || (preservarLegado && entradaSolar.offGrid)) {
      if (!silencioso) {
        showToast('Revise o dimensionamento off-grid', 'error', erroOffGrid ?? 'Confirme a revisão dos cálculos para gravar os dados off-grid.');
        irParaPendencia(ETAPA.sistema);
      }
      return false;
    }
    if (quantidadePrevistaInvalida) {
      if (!silencioso) {
        showToast('Quantidade prevista inválida', 'error', 'Informe um número inteiro de módulos maior que zero.');
        irParaPendencia(ETAPA.sistema, idCampos + '-modulos-previstos');
      }
      return false;
    }
    if (!preservarLegado && quantidadeInstalada !== null && !Number.isInteger(quantidadeInstalada)) {
      if (!silencioso) {
        showToast('Quantidade de módulos inválida', 'error', 'Ajuste a quantidade de módulos para um número inteiro.');
        irParaPendencia(ETAPA.kit);
      }
      return false;
    }
    if (rascunho) return true;
    if (financiamentoPendente) {
      showToast('Financiamento incompleto', 'error', Object.values(financiamento.erros).join(' '));
      abrirEtapa(ETAPA.pagamento);
      return false;
    }
    if (!preservarLegado && !calculoSolar.completo) {
      showToast('Pendente de preenchimento', 'error', calculoSolar.erros.join(' '));
      abrirEtapa(ETAPA.sistema);
      return false;
    }
    if (formaPagamento === 'cartao' && parcelasCartao <= 0) {
      showToast('Prazo inválido', 'error', 'Informe o número de parcelas do financiamento.');
      abrirEtapa(ETAPA.pagamento, undefined, idCampos + '-campo-23');
      return false;
    }
    if (consumoKwh <= 0) {
      showToast('Campos incompletos', 'error', 'Informe um consumo médio (kWh/mês) maior que zero.');
      abrirEtapa(ETAPA.sistema, undefined, idCampos + '-campo-9');
      return false;
    }
    if (tarifaKwh <= 0) {
      showToast('Campos incompletos', 'error', 'Informe uma tarifa de energia válida.');
      abrirEtapa(ETAPA.sistema);
      return false;
    }
    if (hsp <= 0) {
      showToast('Campos incompletos', 'error', 'Informe o HSP (horas de sol pleno) da cidade.');
      abrirEtapa(ETAPA.sistema);
      return false;
    }
    if (!rascunho && kitItens.length === 0) {
      showToast('Kit vazio', 'error', 'Adicione pelo menos um item do catálogo antes de gerar a proposta.');
      abrirEtapa(ETAPA.kit);
      return false;
    }
    if (levantamentoTelhado?.placas.length) {
      if (modulosEquipamentos !== levantamentoTelhado.placas.length) {
        showToast('Equipamentos diferentes do layout', 'error', `O levantamento tem ${levantamentoTelhado.placas.length} módulos. Ajuste os itens/kit para a mesma quantidade antes de salvar.`);
        abrirEtapa(ETAPA.kit);
        return false;
      }
    }
    return true;
  };

  /**
   * Monta o objeto da proposta a partir do formulário.
   *
   * Existe porque salvar rascunho e gerar PDF montavam o MESMO objeto de 40
   * campos, copiado duas vezes: qualquer campo novo tinha de ser lembrado nos
   * dois lugares, e esquecer um dava um bug que só aparecia num dos caminhos.
   */
  const montarProposta = (status: Proposta['status']): Proposta => ({
    // Retomando um rascunho, é este id que faz o Api.saveProposta mandar um PUT
    // em vez de um POST — ou seja, é o que impede cada salvamento de virar mais
    // uma proposta na lista.
    id: propostaSalva.current?.id ?? `prop-${Date.now()}`,
    numero: propostaSalva.current?.numero ?? '', // gerado pelo banco ao salvar
    leadId: linkedLead?.id || '',
    clienteNome,
    cpfCnpj,
    telefone,
    email,
    endereco,
    cidade,
    concessionaria,
    telhado,
    consumoKwh,
    tarifaKwh,
    iluminacaoPublicaSemSfcr,
    custoDisponibilidade,
    iluminacaoPublicaComSfcr,
    hsp,
    perdasPct,
    moduloWp,
    potenciaKwp: potenciaKwpCalculada,
    modulosQtd: modulosQtdCalculada,
    areaEstimadaM2,
    geracaoMediaKwh,
    coberturaPct,
    kitItens,
    valorTotal: valorTotalInvestimento,
    valorTotalAjustado: valorNegociado,
    economiaMensal,
    economiaAnual,
    economia25Anos,
    paybackAnos,
    formaPagamento,
    descontoAvistaPct,
    exibirDescontoProposta,
    pagamentoAvistaEtapas,
    entradaAvistaPct,
    parcelasCartao,
    taxaCartaoPct,
    entradaFinanciamentoValor: entradaValor,
    entradaFinanciamentoPct: manterEntradaLegada ? undefined : entradaFinanciamentoPct,
    parcelasFinanciamento: parcelasFinanciamento === '' ? undefined : parcelasFinanciamento,
    jurosFinanciamentoMesPct: jurosFinanciamentoMesPct === '' ? undefined : jurosFinanciamentoMesPct,
    financiamentoAjustes: Object.keys(financiamentoAjustes).length ? financiamentoAjustes : undefined,
    bancoFinanciamento,
    dataProposta,
    // A data de criação é do banco; aqui ela só não pode ser reinventada a
    // cada edição do rascunho.
    dataCriacao: propostaSalva.current?.dataCriacao ?? new Date().toLocaleDateString('pt-BR'),
    status,
    observacoes,
    customLogoUrl,
    garantiasEquipamentos,
    exclusoesEscopo,
    // Vazio vira undefined de propósito: é o que diz ao PDF para usar o
    // responsável técnico do cadastro da empresa em vez de imprimir em branco.
    responsavelTecnicoId: undefined,
    conselhoProfissional,
    responsavelTecnico: responsavelTecnico.trim() || undefined,
    crea: crea.trim() || undefined,
    // Endereço em partes: é o CEP que dispara a busca por satélite e o número
    // que a faz cair sobre a edificação. Sem persistir, reabrir a proposta
    // recomeçaria pelo ponto aproximado.
    cep,
    numeroEndereco,
    // Telhado por satélite: espalhado só quando a busca foi feita, para não
    // gravar um punhado de nulos em proposta que não usou o recurso.
    ...(dadosTelhado ?? {}),
    levantamentoTelhado,
    calculoSolar: preservarLegado ? undefined : calculoSolar,
  });

  const salvar = async (gerarPDF = false, automatico = false) => {
    if (automatico && legado) return false;
    if (salvando.current || !validarProposta(!gerarPDF, automatico)) return;
    salvando.current = true;
    setSalvamentoEmCurso(true);
    const proposta = montarProposta(
      gerarPDF ? 'enviada' : propostaSalva.current?.status ?? 'rascunho',
    );
    try {
      const salva = await onSaveProposal(proposta);
      if (!salva) return false;
      propostaSalva.current = salva;

      setUltimaVersaoSalva(new Date());
      if (gerarPDF) onOpenPDF('proposta', salva);
      return true;
    } finally {
      // A criação pode ter funcionado mesmo se a mudança de status falhou.
      // A API preserva o ID recebido para que a próxima tentativa seja PUT.
      if (!propostaSalva.current && !proposta.id.startsWith('prop-')) {
        propostaSalva.current = { ...proposta, status: 'rascunho' };
      }
      salvando.current = false;
      setSalvamentoEmCurso(false);
    }
  };
  useEffect(() => {
    if (!salvarVistaPendente) return;
    void salvar(false, false).then(ok => {
      if (ok) showToast('Vista e desenho salvos', 'success', 'Continue editando o levantamento.');
      else showToast('Vista ainda nao gravada', 'error', 'Confira os dados obrigatorios da proposta e tente novamente.');
    }).catch(() => showToast('Falha ao salvar a vista', 'error', 'O desenho permanece no editor. Tente novamente.')).finally(() => setSalvarVistaPendente(false));
  }, [salvarVistaPendente]);
  const salvarAutomaticamente = useRef(() => { void salvar(false, true); });
  salvarAutomaticamente.current = () => { void salvar(false, true); };
  useEffect(() => {
    const intervalo = window.setInterval(() => salvarAutomaticamente.current(), 30_000);
    return () => window.clearInterval(intervalo);
  }, []);
  const handleSaveDraft = () => { void salvar(); };
  const handleGeneratePDF = () => { void salvar(true); };

  return (
    <div className="proposta-orcamento">
      <header className="proposta-cabecalho">
        <div className="min-w-0">
          {onBack && (
            <button type="button" onClick={onBack} className="inline-flex items-center gap-1.5 py-1 text-xs font-semibold text-slate-600 hover:text-[#004276]">
              <ArrowLeft className="size-3.5" aria-hidden="true" />
              Propostas
            </button>
          )}
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              {editando ? 'Editar proposta' : 'Nova proposta'}
            </h1>
            <span className="rounded-md border border-blue-100 bg-blue-50 px-2 py-0.5 text-xs font-semibold text-[#004276]">
              {editando ? 'Nº ' + (propostaExistente!.numero || '—') : 'Rascunho'}
            </span>
          </div>
          <p className="mt-1 flex min-h-4 items-center gap-1.5 text-xs text-emerald-700" role="status">
            {ultimaVersaoSalva && (
              <>
                <Check className="size-3.5" aria-hidden="true" />
                Salva às {ultimaVersaoSalva.toLocaleTimeString('pt-BR')}
              </>
            )}
          </p>
        </div>

        <div className="proposta-campos flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <label className="flex flex-wrap items-center gap-x-2 gap-y-1">
            Data da proposta
            <input ref={dataPropostaRef} type="date" value={dataProposta} onChange={e => setDataProposta(e.target.value)} required />
          </label>
          <span className="text-xs text-slate-600">Validade de {paramNum(config, 'proposta.validade_dias', 10)} dias</span>
        </div>
      </header>

      <div ref={inicioEtapas} />
      <div ref={barraEtapas} className="proposta-barra">
        <nav aria-label="Etapas da proposta" className="proposta-etapas">
          {PASSOS.map(({ id, rotulo, icone: Icone }) => (
              <button
                key={id}
                type="button"
                aria-current={id === secaoVisivel ? 'step' : undefined}
                aria-controls={id}
                onClick={e => abrirEtapa(id, e.currentTarget)}
              >
                <Icone className="size-4 shrink-0" aria-hidden="true" />
                {rotulo}
              </button>
          ))}
        </nav>
        <div className="proposta-acoes">
          <button type="button" onClick={handleSaveDraft} disabled={salvamentoEmCurso} className="proposta-acao proposta-acao-secundaria">
            {salvamentoEmCurso ? <Loader2 className="size-4 shrink-0 animate-spin" aria-hidden="true" /> : <Save className="size-4 shrink-0" aria-hidden="true" />}
            {editando ? 'Salvar alterações' : 'Salvar rascunho'}
          </button>
          <button type="button" onClick={handleGeneratePDF} disabled={salvamentoEmCurso} className="proposta-acao proposta-acao-primaria">
            <FileText className="size-4 shrink-0" aria-hidden="true" />
            Gerar PDF
          </button>
        </div>
      </div>

      <div className={secaoVisivel === ETAPA.telhado ? "proposta-layout proposta-layout-telhado" : "proposta-layout"}>
        <div className="min-w-0 space-y-3">
          {/* Section 1: Dados do cliente */}
          <div id={ETAPA.cliente} role="region" aria-labelledby="proposta-etapa-1-titulo" tabIndex={-1} hidden={secaoVisivel !== ETAPA.cliente} className="proposta-secao proposta-campos proposta-cartao space-y-3">
            <CabecalhoSecaoProposta id="proposta-etapa-1-titulo" titulo="Dados do cliente" descricao="Identificação, contato e endereço de instalação." icone={UserIcon} />

            {/* Lead Vinculado Combobox */}
                                    <div className="relative" onBlur={e => {
                                      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setListaLeadsAberta(false);
                                    }}>
                                      <label htmlFor="lead-vinculado" className="block text-xs font-bold uppercase text-slate-500 mb-1">
                                        Vincular lead existente (opcional)
                                      </label>
                                      <div className="relative">
                                        <input
                                          id="lead-vinculado" role="combobox" aria-autocomplete="list"
                                          aria-expanded={listaLeadsAberta} aria-controls="opcoes-lead"
                                          aria-activedescendant={listaLeadsAberta ? 'opcao-lead-' + indiceLead : undefined}
                                          autoComplete="off"
                                          value={listaLeadsAberta ? buscaLead : linkedLead ? rotuloLead(linkedLead) : ''}
                                          placeholder="Nome, número do lead ou cidade"
                                          onFocus={() => { setBuscaLead(''); setIndiceLead(0); setListaLeadsAberta(true); }}
                                          onChange={e => { setBuscaLead(e.target.value); setIndiceLead(0); setListaLeadsAberta(true); }}
                                          onKeyDown={e => {
                                            if (e.key === 'Escape') setListaLeadsAberta(false);
                                            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                                              e.preventDefault(); setListaLeadsAberta(true);
                                              setIndiceLead(i => Math.max(0, Math.min(leadsFiltrados.length, i + (e.key === 'ArrowDown' ? 1 : -1))));
                                            }
                                            if (e.key === 'Enter' && listaLeadsAberta) {
                                              e.preventDefault(); escolherLead(indiceLead === 0 ? '' : leadsFiltrados[indiceLead - 1]?.id ?? '');
                                            }
                                          }}
                                          className="w-full px-3 py-1.5 pr-8 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold focus:outline-none focus:border-[#004276] transition"
                                        />
                                        {linkedLead && !listaLeadsAberta && (
                                          <button
                                            type="button"
                                            onClick={() => escolherLead('')}
                                            className="proposta-botao-icone absolute right-1 top-1/2 -translate-y-1/2 text-slate-600 hover:bg-slate-100"
                                            aria-label="Desvincular lead" title="Desvincular lead"
                                          >
                                            <X className="w-3.5 h-3.5" />
                                          </button>
                                        )}
                                      </div>
                                      {listaLeadsAberta && (
                <div id="opcoes-lead" role="listbox" aria-label="Leads" className="absolute z-30 mt-1 w-full max-h-60 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl">
                  {[null, ...leadsFiltrados].map((lead, indice) => (
                    <button key={lead?.id ?? 'nenhum'} id={'opcao-lead-' + indice} type="button" role="option"
                      aria-selected={lead ? lead.id === leadIdSelecionado : !leadIdSelecionado}
                      onMouseDown={e => e.preventDefault()} onMouseEnter={() => setIndiceLead(indice)}
                      onClick={() => escolherLead(lead?.id ?? '')}
                      className={'block w-full px-3 py-2 text-left text-xs transition ' + (indice === indiceLead ? 'bg-blue-50 text-[#004276] font-bold' : 'text-slate-700 hover:bg-slate-50')}
                    >{lead ? rotuloLead(lead) : 'Nenhum — preencher manualmente'}</button>
                  ))}
                  {leadsFiltrados.length === 0 && <p className="px-3 py-2 text-xs text-slate-600">Nenhum lead encontrado.</p>}
                </div>
              )}
            </div>

            {/* Grid dos Dados do Cliente */}
            <div className="grid grid-cols-1 gap-3 @min-[18rem]:grid-cols-2 @min-[39rem]:grid-cols-4">
              <div className="min-w-0 @min-[18rem]:col-span-2">
                <label htmlFor={`${idCampos}-campo-1`} className="block text-xs font-bold uppercase text-slate-500 mb-1">
                  Nome / razão social
                </label>
                <input id={`${idCampos}-campo-1`}
                  type="text"
                  autoComplete="name"
                  value={clienteNome}
                  onChange={(e) => setClienteNome(e.target.value)}
                  className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold focus:outline-none focus:border-[#004276] transition"
                />
              </div>

              <div>
                <label htmlFor={`${idCampos}-campo-2`} className="block text-xs font-bold uppercase text-slate-500 mb-1">
                  {docLabel(cpfCnpj)}
                </label>
                <input id={`${idCampos}-campo-2`}
                  type="text"
                  inputMode="numeric"
                  aria-invalid={cpfInvalido} aria-describedby={cpfInvalido ? `${idCampos}-erro-documento` : undefined}
                  value={cpfCnpj}
                  onChange={(e) => setCpfCnpj(maskCPFCNPJ(e.target.value))}
                  className={`w-full px-2.5 py-1.5 bg-slate-50 border rounded-lg text-xs font-semibold focus:outline-none transition ${
                    cpfInvalido ? 'border-rose-300 focus:border-rose-500 bg-rose-50/40 text-rose-700' : 'border-slate-200 focus:border-[#004276]'
                  }`}
                />
                {cpfInvalido && <p id={`${idCampos}-erro-documento`} role="alert" className="text-xs text-rose-600 font-semibold mt-0.5">{docLabel(cpfCnpj)} inválido</p>}
              </div>

              <div>
                <label htmlFor={`${idCampos}-campo-3`} className="block text-xs font-bold uppercase text-slate-500 mb-1">
                  Telefone / WhatsApp
                </label>
                <input id={`${idCampos}-campo-3`}
                  type="text"
                  inputMode="tel"
                  value={telefone}
                  onChange={(e) => setTelefone(maskPhone(e.target.value))}
                  className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold focus:outline-none focus:border-[#004276] transition"
                />
              </div>

              {/* Endereço: CEP, Número, Logradouro */}
              <div>
                <label htmlFor={`${idCampos}-campo-4`} className="block text-xs font-bold uppercase text-slate-500 mb-1">
                  CEP
                </label>
                <div className="relative">
                  <input id={`${idCampos}-campo-4`}
                    type="text"
                    inputMode="numeric"
                    value={cep}
                    onChange={(e) => {
                      const masked = maskCEP(e.target.value);
                      setCep(masked);
                      if (onlyDigits(masked).length === 8) handleCepLookup(masked);
                    }}
                    placeholder="00000-000"
                    className="proposta-campo-cep w-full px-2.5 py-1.5 pr-7 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold focus:outline-none focus:border-[#004276] transition"
                  />
                  <span className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-600">
                    {cepLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <MapPinned className="w-3.5 h-3.5" />}
                  </span>
                </div>
              </div>

              <div>
                <label htmlFor={`${idCampos}-campo-5`} className="block text-xs font-bold uppercase text-slate-500 mb-1">Número</label>
                <input id={`${idCampos}-campo-5`}
                  type="text"
                  maxLength={20}
                  value={numeroEndereco}
                  onChange={(e) => setNumeroEndereco(e.target.value)}
                  placeholder="512"
                  className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold focus:outline-none focus:border-[#004276] transition"
                />
              </div>

              <div className="min-w-0 @min-[18rem]:col-span-2">
                <label htmlFor={`${idCampos}-campo-6`} className="block text-xs font-bold uppercase text-slate-500 mb-1">
                  Endereço da instalação
                </label>
                <input id={`${idCampos}-campo-6`}
                  type="text"
                  value={endereco}
                  onChange={(e) => {
                    setEnderecoInformado(e.target.value);
                    setEnderecoCompleto(true);
                  }}
                  className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold focus:outline-none focus:border-[#004276] transition"
                />
              </div>

              {/* Telhado & Concessionária */}
              <div className="min-w-0 @min-[39rem]:col-span-2">
                <label htmlFor={`${idCampos}-campo-7`} className="block text-xs font-bold uppercase text-slate-500 mb-1">
                  Tipo de telhado
                </label>
                <select id={`${idCampos}-campo-7`}
                  value={telhado}
                  onChange={(e) => setTelhado(e.target.value)}
                  className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-slate-800 focus:outline-none focus:border-[#004276] transition"
                >
                  <option value="Laje">Laje</option>
                  <option value="Colonial">Colonial</option>
                  <option value="Metálico">Metálico</option>
                  <option value="Fibrocimento">Fibrocimento</option>
                  <option value="Solo/Estrutura">Solo/Estrutura</option>
                </select>
              </div>

              <div className="min-w-0 @min-[39rem]:col-span-2">
                <label htmlFor={`${idCampos}-campo-8`} className="block text-xs font-bold uppercase text-slate-500 mb-1">
                  Concessionária
                </label>
                <select id={`${idCampos}-campo-8`}
                  value={concessionaria}
                  onChange={(e) => setConcessionaria(e.target.value)}
                  className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-slate-800 focus:outline-none focus:border-[#004276] transition"
                >
                  <option value="CEMIG">CEMIG</option>
                  <option value="ENEL">ENEL</option>
                  <option value="CPFL">CPFL</option>
                  <option value="LIGHT">LIGHT</option>
                </select>
              </div>
            </div>
          </div>

          <section id={ETAPA.telhado} aria-labelledby="proposta-telhado-titulo" tabIndex={-1} hidden={secaoVisivel !== ETAPA.telhado} className="proposta-secao proposta-cartao space-y-3">
            <CabecalhoSecaoProposta
              id="proposta-telhado-titulo"
              titulo="Levantamento do telhado"
              icone={MapPin}
              acao={levantamentoTelhado && (
                <>
                  <span className="rounded-md bg-emerald-50 px-2 py-1 text-xs font-semibold text-emerald-800">
                    {levantamentoTelhado.placas.length} módulos aplicados
                  </span>
                  <button type="button" className="proposta-acao proposta-acao-secundaria"
                    onClick={() => setMostrarPreviaTelhado(visivel => !visivel)}>
                    {mostrarPreviaTelhado ? 'Voltar ao editor' : 'Ver prévia aplicada'}
                  </button>
                  <button type="button" disabled={salvamentoEmCurso || salvarVistaPendente}
                    className="px-2 py-1.5 text-xs font-semibold text-rose-700 hover:underline disabled:opacity-50"
                    onClick={() => {
                      setLevantamentoTelhado(undefined);
                      setMostrarPreviaTelhado(false);
                      setVersaoEditorTelhado(versao => versao + 1);
                    }}>
                    Remover levantamento
                  </button>
                </>
              )}
            />

            {editando && dadosTelhado && (
              <p className="rounded-lg border border-blue-100 bg-blue-50 p-2.5 text-xs font-medium text-[#004276]">
                O layout anterior está incluído no PDF. Aplicar um novo levantamento substitui o desenho atual.
              </p>
            )}

            {secaoVisivel === ETAPA.telhado && mostrarPreviaTelhado && levantamentoTelhado && (
              <PreviaLevantamento
                key={JSON.stringify(levantamentoTelhado.vistaGoogle)}
                dados={levantamentoTelhado}
                propostaId={propostaSalva.current?.id}
                chave={config?.google_maps_browser_key}
                googleAtivo={config?.google_maps_ativo !== false}
              />
            )}

            {telhadoVisitado && (
              <div hidden={mostrarPreviaTelhado}>
                <LevantamentoManual
                  key={versaoEditorTelhado}
                  valor={levantamentoTelhado}
                  potenciaWp={moduloWp}
                  hsp={hsp}
                  perdasPct={perdasPct}
                  alvo={modulosQtdCalculada}
                  enderecoBusca={consultaAuto || [formatarEnderecoComNumero(endereco, numeroEndereco), cidade, cep].filter(Boolean).join(', ')}
                  coordenadaInicial={coordenadaLead ?? undefined}
                  leadId={linkedLead?.id}
                  propostaId={propostaSalva.current?.id}
                  podeAnexarCaptura={currentUser.cargo === 'Administrador' || (!!currentUser.permissoes?.anexarDocumentos && !!currentUser.permissoes?.emitirPropostas)}
                  salvandoVista={salvamentoEmCurso || salvarVistaPendente}
                  onSalvarVista={levantamento => {
                    setLevantamentoTelhado(levantamento);
                    setModuloWp(levantamento.modulo.potenciaWp);
                    if (levantamento.placas.length) setDadosTelhado(null);
                    setSalvarVistaPendente(true);
                  }}
                  chaveMaps={config?.google_maps_browser_key}
                  googleAtivo={config?.google_maps_ativo !== false}
                  onAplicar={levantamento => {
                    setLevantamentoTelhado(levantamento);
                    setModuloWp(levantamento.modulo.potenciaWp);
                    setDadosTelhado(null);
                    showToast('Levantamento aplicado', 'success', 'Potência e geração recalculadas. Confira os equipamentos do kit.');
                  }}
                />
              </div>
            )}
          </section>

          {/* Section 2: Dimensionamento do sistema */}
          <div id={ETAPA.sistema} role="region" aria-labelledby="proposta-etapa-2-titulo" tabIndex={-1} hidden={secaoVisivel !== ETAPA.sistema} className="proposta-secao proposta-campos proposta-cartao space-y-3">
            <CabecalhoSecaoProposta id="proposta-etapa-2-titulo" titulo="Dimensionamento do sistema" icone={Sun} acao={
              <div className="proposta-modo flex min-w-0 flex-wrap items-center justify-end gap-x-1.5 gap-y-1">
                <div className="flex items-center gap-0.5">
                  <span className="text-xs font-semibold text-slate-600">Calculado por:</span>
                  <DicaProposta assunto="o modo de cálculo" texto="Equipamentos instalados usa a quantidade do levantamento ou do kit. Demanda de consumo estima o sistema pelo consumo." />
                </div>
                <button type="button" role="switch"
                  aria-label="Cálculo por equipamentos instalados"
                  aria-checked={porEquipamentos}
                  aria-describedby={porEquipamentos ? undefined : idCampos + '-modo-demanda'}
                  className="group inline-flex min-w-0 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2 py-1 text-left leading-tight hover:border-[#004276]"
                  onClick={() => {
                    setEntradaSolar(prev => ({ ...prev, modo: prev.modo === 'tecnico' ? 'excel' : 'tecnico' }));
                    if (legado) setRevisaoConfirmada(false);
                  }}
                >
                  <span className={porEquipamentos ? 'font-bold text-[#004276]' : 'font-medium text-slate-600'}>Equipamentos instalados</span>
                  <span aria-hidden="true" className="relative h-5 w-9 shrink-0 rounded-full bg-slate-500 group-aria-checked:bg-[#004276]">
                    <span className="absolute left-0.5 top-0.5 size-4 translate-x-4 rounded-full bg-white transition-transform motion-reduce:transition-none group-aria-checked:translate-x-0" />
                  </span>
                  <span id={idCampos + '-modo-demanda'} className={porEquipamentos ? 'font-medium text-slate-600' : 'font-bold text-[#004276]'}>Demanda de consumo</span>
                </button>
              </div>
            } />

            {/* Inputs Principais de Dimensionamento */}
            <div className="grid grid-cols-1 gap-x-3 gap-y-2 @min-[16rem]:grid-cols-2 @min-[33rem]:grid-cols-3">
              <div>
                <div className="proposta-rotulo-dica">
                  <label htmlFor={`${idCampos}-campo-9`}>Consumo médio (kWh/mês)</label>
                  <DicaProposta assunto="o consumo médio" texto="Editar este valor substitui o histórico por uma única unidade consumidora com o mesmo consumo nos 12 meses. Use Consumo mensal para editar por mês ou unidade." />
                </div>
                <CampoDecimalSistema id={`${idCampos}-campo-9`}
                  value={consumoKwh}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    setConsumoKwh(v);
                    setEntradaSolar(prev => ({
                      ...prev,
                      ucs: [{ nome: 'UC 1', meses: Array(12).fill(v), adicionalKwh: 0, disponibilidadeKwh: 0 }],
                    }));
                  }}
                  className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-bold text-slate-900 focus:outline-none focus:border-[#004276] transition"
                />
              </div>

              <div>
                <div className="proposta-rotulo-dica">
                  <label htmlFor={`${idCampos}-campo-10`}>Tarifa (R$/kWh)</label>
                  <DicaProposta assunto="a tarifa" texto="Informe o valor do kWh da conta. Os valores fixos da fatura ficam em Conta e Fio B." />
                </div>
                <CampoDecimalSistema id={`${idCampos}-campo-10`}
                  casas={4}
                  step="0.01"
                  value={tarifaKwh}
                  onChange={(e) => setTarifaKwh(Number(e.target.value))}
                  className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-bold text-slate-900 focus:outline-none focus:border-[#004276] transition"
                />
              </div>

              <div>
                <div className="proposta-rotulo-dica">
                  <label htmlFor={`${idCampos}-campo-11`}>HSP média (h/dia)</label>
                  <DicaProposta assunto="o HSP médio" texto="Horas de Sol Pleno médias na região. Editar este valor aplica o mesmo HSP aos 12 meses." />
                </div>
                <CampoDecimalSistema id={`${idCampos}-campo-11`}
                  step="0.1"
                  value={hsp}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    setHsp(v);
                    setEntradaSolar(prev => ({ ...prev, hspMensal: Array(12).fill(v) }));
                  }}
                  className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-bold text-slate-900 focus:outline-none focus:border-[#004276] transition"
                />
              </div>

              <div>
                <div className="proposta-rotulo-dica">
                  <label htmlFor={`${idCampos}-campo-12`}>Perdas (%)</label>
                  <DicaProposta assunto="as perdas" texto="Redução estimada da geração por fatores como temperatura, sujeira e eficiência dos equipamentos." />
                </div>
                <CampoDecimalSistema id={`${idCampos}-campo-12`}
                  step="0.5"
                  value={perdasPct}
                  onChange={(e) => setPerdasPct(Number(e.target.value))}
                  className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-bold text-slate-900 focus:outline-none focus:border-[#004276] transition"
                />
              </div>

              <div>
                <div className="proposta-rotulo-dica">
                  <label htmlFor={`${idCampos}-campo-13`}>Potência do módulo (Wp)</label>
                  <DicaProposta assunto="a potência do módulo" texto={levantamentoTelhado ? 'Altere a potência do módulo no levantamento do telhado.' : 'Informe a potência nominal de um módulo fotovoltaico, em watts-pico.'} />
                </div>
                <input id={`${idCampos}-campo-13`}
                  type="number"
                  value={moduloWp}
                  disabled={!!levantamentoTelhado}
                  onChange={(e) => setModuloWp(Number(e.target.value))}
                  className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-bold text-slate-900 focus:outline-none focus:border-[#004276] transition disabled:opacity-60"
                />
              </div>

              {usaQuantidadePrevista && (
                <div>
                  <div className="proposta-rotulo-dica">
                    <label htmlFor={idCampos + '-modulos-previstos'}>Módulos previstos</label>
                    <DicaProposta assunto="os módulos previstos" texto="Informe quantos módulos pretende usar. Em branco, o sistema estima a quantidade pelo consumo." />
                  </div>
                  <input id={idCampos + '-modulos-previstos'} type="number" min="1" max={MAX_MODULOS_PROPOSTA} step="1"
                    value={quantidadePrevistaInformada ?? ''} placeholder="Automático"
                    aria-invalid={quantidadePrevistaInvalida}
                    aria-describedby={quantidadePrevistaInvalida ? idCampos + '-modulos-previstos-erro' : undefined}
                    onChange={e => {
                      const valor = e.target.value === '' ? undefined : Number(e.target.value);
                      setEntradaSolar(prev => ({ ...prev, quantidadePrevista: valor }));
                    }}
                    className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-bold text-slate-900 focus:outline-none focus:border-[#004276] transition"
                  />
                  {quantidadePrevistaInvalida && (
                    <p id={idCampos + '-modulos-previstos-erro'} className="mt-1 text-xs text-rose-700">
                      Informe um número inteiro de módulos maior que zero.
                    </p>
                  )}
                </div>
              )}

              {/*
                Área de telhado informada à mão. Em branco, a área continua
                saindo de módulos × dimensões do módulo — que é o que ela sempre
                foi. O campo existe porque nem toda proposta tem as dimensões do
                módulo cadastradas, e sem elas a área imprimia 0 m² no PDF.
              */}
              <div>
                <div className="proposta-rotulo-dica">
                  <label htmlFor={`${idCampos}-campo-14`}>Área estimada (m²)</label>
                  <DicaProposta assunto="a área estimada" texto="Deixe em branco para calcular pela quantidade e pelas dimensões dos módulos." />
                </div>
                <CampoDecimalSistema id={`${idCampos}-campo-14`}
                  min="0"
                  step="0.01"
                  value={entradaSolar.areaManualM2 || undefined}
                  placeholder="Automático"
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    setEntradaSolar(prev => ({ ...prev, areaManualM2: Number.isFinite(v) && v > 0 ? v : 0 }));
                  }}
                  className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-bold text-slate-900 focus:outline-none focus:border-[#004276] transition"
                />
              </div>
            </div>

            <dl className="grid grid-cols-2 gap-x-3 gap-y-2 rounded-lg bg-slate-50 px-3 py-2.5 @min-[26rem]:grid-cols-3 @min-[47rem]:grid-cols-6">
              <div>
                <dt className="flex items-center gap-0.5 text-xs font-semibold text-slate-600">
                  Potência
                  <DicaProposta assunto="a potência do inversor" texto={
                    inversorKwEfetivo > 0
                      ? ['Inversor:', inversorKwEfetivo.toLocaleString('pt-BR', { maximumFractionDigits: 2 }), 'kW.', 'Oversizing permitido:', entradaSolar.oversizingPct + '%.'].join(' ')
                      : 'O inversor ainda não foi informado. Adicione-o no kit ou informe sua potência em Parâmetros.'
                  } />
                </dt>
                <dd className="font-bold tabular-nums text-[#004276]">{potenciaKwpExibida} kWp</dd>
              </div>
              <div>
                <dt className="flex min-h-6 items-center text-xs font-semibold text-slate-600">Módulos</dt>
                <dd className="font-bold tabular-nums text-slate-900">
                  {modulosQtdCalculada} un
                  {!preservarLegado && porEquipamentos && quantidadeInstalada === null && (
                    <span className="block text-xs font-medium text-slate-600">Estimativa pela demanda</span>
                  )}
                </dd>
              </div>
              <div>
                <dt className="flex items-center gap-0.5 text-xs font-semibold text-slate-600">
                  Módulos recomendados
                  <DicaProposta assunto="os módulos recomendados" texto="Quantidade estimada para cobrir o consumo compensável com as perdas informadas." />
                </dt>
                <dd className="font-bold tabular-nums text-slate-900">{modulosRecomendados > 0 ? `${modulosRecomendados} un` : '—'}</dd>
              </div>
              <div>
                <dt className="flex min-h-6 items-center text-xs font-semibold text-slate-600">Área estimada</dt>
                <dd className="font-bold tabular-nums text-slate-900">{areaEstimadaM2.toLocaleString('pt-BR', { maximumFractionDigits: 2 })} m²</dd>
              </div>
              <div>
                <dt className="flex min-h-6 items-center text-xs font-semibold text-slate-600">Geração média</dt>
                <dd className="font-bold tabular-nums text-slate-900">{geracaoMediaKwh.toLocaleString('pt-BR', { maximumFractionDigits: 0 })} kWh</dd>
              </div>
              <div>
                <dt className="flex min-h-6 items-center text-xs font-semibold text-slate-600">Cobertura</dt>
                <dd className="font-bold tabular-nums text-emerald-700">{coberturaPct.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%</dd>
              </div>
            </dl>

            {/* Premissas & Configurações Avançadas */}
            <PropostaPremissas
              entrada={{ ...entradaSolar, moduloWp, perdasPct, inversorKw: inversorKwEfetivo, larguraM: larguraEfetivaM, alturaM: alturaEfetivaM }}
              onChange={atualizarEntradaSolar}
              resultado={calculoSolar}
              legado={legado}
              confirmado={revisaoConfirmada}
              anterior={propostaExistente}
              onConfirmar={() => setRevisaoConfirmada(true)}
              offGrid={!entradaSolar.offGrid || trocandoOffGrid ? (
                <SelecionarDimensionamentoOffGrid
                  onNovo={() => {
                    setEntradaSolar(prev => ({ ...prev, offGrid: OFF_GRID_VAZIO, origemOffGrid: undefined }));
                    setTrocandoOffGrid(false);
                  }}
                  onSelecionar={({ id, titulo, dados }) => {
                    const { irradiacaoSolar, potenciaModuloWp, perdasSistema } = dados.config;
                    const hspMensal = Array(12).fill(irradiacaoSolar);
                    setEntradaSolar(prev => ({
                      ...prev,
                      offGrid: {
                        equipamentos: preencherTensaoOffGrid(dados.equipamentos),
                        config: parametrosEspecificosOffGrid(dados.config),
                      },
                      hspMensal,
                      origemOffGrid: { id, titulo, importadoEm: new Date().toISOString() },
                    }));
                    setHsp(irradiacaoSolar);
                    setModuloWp(potenciaModuloWp);
                    setPerdasPct(perdasSistema);
                    if (legado) setRevisaoConfirmada(false);
                    setTrocandoOffGrid(false);
                  }}
                  onCancelar={entradaSolar.offGrid ? () => setTrocandoOffGrid(false) : undefined}
                />
              ) : (
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-slate-700">{entradaSolar.origemOffGrid?.titulo ?? 'Dimensionamento desta proposta'}</span>
                    <button type="button" disabled={cadastrandoOffGrid} onClick={() => setTrocandoOffGrid(true)}
                      className="rounded-lg border border-slate-200 px-3 py-2 font-bold text-[#004276] hover:bg-blue-50">
                      Trocar dimensionamento
                    </button>
                  </div>
                  <PropostaOffGridCampos
                    dados={offGrid}
                    onChange={dados => setEntradaSolar(prev => ({ ...prev, offGrid: dados }))}
                    onAplicar={aplicarOffGrid}
                    erro={erroOffGrid}
                    impedimentoAplicar={impedimentoAplicarOffGrid}
                    onCadastrar={entradaSolar.origemOffGrid ? undefined : titulo => void cadastrarOffGrid(titulo)}
                    impedimentoCadastro={impedimentoCadastroOffGrid}
                    cadastrando={cadastrandoOffGrid}
                  />
                </div>
              )}
              conta={(
                <div className="space-y-3">
                  <div>
                    <h4 className="mb-1.5 text-sm font-semibold text-slate-800">
                      Despesas fixas da conta (R$/mês)
                    </h4>
                    <div className="grid grid-cols-1 gap-2.5 @min-[24rem]:grid-cols-2 @min-[40rem]:grid-cols-3">
                      <div>
                        <label htmlFor={`${idCampos}-campo-15`} className="block text-xs font-semibold text-slate-500 mb-1">
                          Iluminação pública hoje
                        </label>
                        <CampoDecimalSistema id={`${idCampos}-campo-15`}
                          step="0.01"
                          value={iluminacaoPublicaSemSfcr}
                          onChange={(e) => setIluminacaoPublicaSemSfcr(Number(e.target.value))}
                          className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold focus:outline-none focus:border-[#004276] transition"
                        />
                      </div>

                      <div>
                        <label htmlFor={`${idCampos}-campo-16`} className="block text-xs font-semibold text-slate-500 mb-1">
                          Custo de disponibilidade
                        </label>
                        <CampoDecimalSistema id={`${idCampos}-campo-16`}
                          step="0.01"
                          value={custoDisponibilidade}
                          onChange={(e) => setCustoDisponibilidade(Number(e.target.value))}
                          className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold focus:outline-none focus:border-[#004276] transition"
                        />
                      </div>

                      <div>
                        <label htmlFor={`${idCampos}-campo-17`} className="block text-xs font-semibold text-slate-500 mb-1">
                          Iluminação pública com sistema
                        </label>
                        <CampoDecimalSistema id={`${idCampos}-campo-17`}
                          step="0.01"
                          value={iluminacaoPublicaComSfcr}
                          onChange={(e) => setIluminacaoPublicaComSfcr(Number(e.target.value))}
                          className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold focus:outline-none focus:border-[#004276] transition"
                        />
                      </div>
                    </div>
                  </div>
                  <FioBPropostaCampos valor={entradaSolar.fioB} cobranca={calculoSolar.cobrancaFioB}
                    onChange={fioB => {
                      setEntradaSolar(prev => ({ ...prev, fioB }));
                      if (legado) setRevisaoConfirmada(false);
                    }} />
                </div>
              )}
            />
          </div>

          {/* Section 3: Kit de equipamentos e serviços */}
          <div id={ETAPA.kit} role="region" aria-labelledby="proposta-etapa-3-titulo" tabIndex={-1} hidden={secaoVisivel !== ETAPA.kit} className="proposta-secao proposta-campos proposta-cartao space-y-3">
            <CabecalhoSecaoProposta id="proposta-etapa-3-titulo" titulo="Equipamentos e serviços" descricao="Composição do sistema e valores incluídos no investimento." icone={Boxes} acao={<button type="button" onClick={() => { setAbaCatalogo(kits.length > 0 ? 'kit' : 'produto'); setIsAddItemOpen(true); }} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-4 py-2.5 text-sm font-bold text-[#004276] transition hover:bg-blue-100"><Plus className="h-4 w-4" aria-hidden="true" />Adicionar item</button>} />

            {/* Tabela do Kit */}
            <div className="proposta-tabela-kit border border-slate-200 rounded-xl overflow-hidden text-sm">
              <table className="w-full text-left">
                <caption className="sr-only">Equipamentos e serviços da proposta, quantidades e valores</caption>
                <thead>
                  <tr className="bg-slate-50 text-slate-500 font-bold uppercase text-xs border-b border-slate-200">
                    <th className="py-2.5 px-3">DESCRIÇÃO</th>
                    <th className="py-2.5 px-3 text-center w-24">QTD.</th>
                    <th className="py-2.5 px-3 text-right w-32">VALOR UNIT.</th>
                    <th className="py-2.5 px-3 text-right w-32">TOTAL</th>
                    <th className="py-2.5 px-2 text-center w-10"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {kitItens.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-6 text-center text-slate-600 text-xs">
                        Nenhum item adicionado à proposta. Clique em &quot;Adicionar item&quot; para selecionar um kit ou produto.
                      </td>
                    </tr>
                  ) : (
                    kitItens.map((item) => (
                      <React.Fragment key={item.id}>
                        <tr className="hover:bg-slate-50/80 transition">
                          <td data-label="Descrição" className="py-2 px-3 font-semibold text-slate-900">
                            {item.kitId && (
                              <span className="bg-blue-50 text-[#004276] font-bold px-1.5 py-0.5 rounded text-xs mr-1.5 align-middle border border-blue-200">
                                KIT
                              </span>
                            )}
                            {item.descricao}
                            {avisoPaineisAtual && (item.kitId || contarPaineis([item]) > 0) && (
                              <p role="status" className="mt-0.5 text-xs font-medium text-red-600">
                                {avisoPaineisAtual}
                              </p>
                            )}
                          </td>
                          <td data-label="Quantidade" className="py-2 px-3 text-center">
                            <input
                              type="number"
                              min="1"
                              aria-label={`Quantidade de ${item.descricao}`}
                              value={item.qtd}
                              onChange={(e) => handleUpdateItemQtd(item.id, Number(e.target.value))}
                              className="w-16 px-1.5 py-1 text-center bg-white border border-slate-200 rounded-lg font-bold text-xs focus:outline-none focus:border-[#004276]"
                            />
                          </td>
                          <td data-label="Valor unitário" className="py-2 px-3 text-right">
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              aria-label={`Valor unitário de ${item.descricao}`}
                              value={item.valorUnit}
                              onChange={(e) => handleUpdateItemValor(item.id, Number(e.target.value))}
                              className="w-24 px-1.5 py-1 text-right bg-white border border-slate-200 rounded-lg font-bold text-xs focus:outline-none focus:border-[#004276]"
                            />
                          </td>
                          <td data-label="Total" className="py-2 px-3 text-right font-bold text-slate-900">
                            R$ {item.total.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </td>
                          <td data-label="" className="py-2 px-2 text-center">
                            <button
                              type="button" aria-label={`Remover ${item.descricao}`}
                              onClick={() => handleRemoveItem(item.id)}
                              className="proposta-botao-icone text-rose-700 hover:bg-rose-50 p-1 transition"
                              title="Remover item"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>

                        {/* Composição do kit */}
                        {(item.componentes ?? []).map((c) => (
                          <tr key={c.id} className="bg-slate-50/50 text-slate-500">
                            <td data-label="Descrição" className="py-1.5 px-3 pl-8 text-xs">↳ {c.descricao}</td>
                            <td data-label="Quantidade" className="py-1.5 px-3 text-center text-xs font-bold">
                              {c.qtd.toLocaleString('pt-BR')}
                            </td>
                            <td data-label="Valor unitário" className="py-1.5 px-3 text-right text-xs italic text-slate-600">incluso no kit</td>
                            <td data-label="Total" className="py-1.5 px-3 text-right text-xs text-slate-600">—</td>
                            <td className="py-1.5 px-2"></td>
                          </tr>
                        ))}
                      </React.Fragment>
                    ))
                  )}
                </tbody>
              </table>

              {/* Totalizadores e Negociação */}
              <div className="p-3 bg-slate-50 border-t border-slate-200 space-y-2">
                <div className="flex justify-between items-center text-xs">
                  <span className="font-semibold text-slate-500">Soma dos itens</span>
                  <span className="font-bold text-slate-700">
                    R$ {somaDosItens.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                </div>

                <div className="flex flex-wrap justify-between items-center gap-3">
                  <div className="min-w-0">
                    <label htmlFor={`${idCampos}-valor-negociado`} className="block text-sm font-semibold text-slate-700">Valor negociado (R$)</label>
                    <p id={`${idCampos}-negociado-ajuda`} className="text-xs text-slate-600">Quando informado, substitui o valor final.</p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      id={`${idCampos}-valor-negociado`} aria-describedby={`${idCampos}-negociado-ajuda`}
                      value={valorNegociado ?? ''}
                      placeholder={somaDosItens.toFixed(2)}
                      onChange={(e) => setValorNegociado(
                        e.target.value === '' ? null : Number(e.target.value),
                      )}
                      className="w-32 px-2.5 py-1 text-right bg-white border border-slate-300 rounded-lg font-bold text-xs focus:outline-none focus:border-[#004276]"
                    />
                    {valorNegociado !== null && (
                      <button
                        type="button"
                        onClick={() => setValorNegociado(null)}
                        className="text-xs font-bold text-slate-500 hover:text-rose-600 underline"
                      >
                        limpar
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap justify-between items-center gap-3 border-t border-slate-200 pt-3">
                  <span className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                    Total do investimento
                    {valorNegociado !== null && (
                      <span className="text-xs font-bold text-amber-700 bg-amber-100 px-1.5 py-0.5 rounded border border-amber-200">
                        NEGOCIADO
                      </span>
                    )}
                  </span>
                  <span className="text-lg font-black text-[#004276]">
                    R$ {valorTotalInvestimento.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Section 4: Forma de pagamento */}
          <div id={ETAPA.pagamento} role="region" aria-labelledby="proposta-etapa-4-titulo" tabIndex={-1} hidden={secaoVisivel !== ETAPA.pagamento} className="proposta-secao proposta-campos proposta-cartao space-y-3">
            <CabecalhoSecaoProposta id="proposta-etapa-4-titulo" titulo="Modalidades de pagamento" descricao="Configure os valores e as condições que serão apresentados na proposta." icone={CreditCard} />

            {/* Segmented Selector */}
            <div role="group" aria-label="Modalidade de pagamento" className="grid grid-cols-1 @min-[30rem]:grid-cols-3 gap-2 bg-slate-100 p-1.5 rounded-xl">
              <button
                type="button"
                aria-pressed={formaPagamento === 'avista'}
                onClick={() => setFormaPagamento('avista')}
                className={`py-2 rounded-lg font-bold text-xs transition ${
                  formaPagamento === 'avista'
                    ? 'bg-white text-[#004276] shadow-sm ring-1 ring-[#004276]/25'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                À vista
              </button>
              <button
                type="button"
                aria-pressed={formaPagamento === 'cartao'}
                onClick={() => setFormaPagamento('cartao')}
                className={`py-2 rounded-lg font-bold text-xs transition ${
                  formaPagamento === 'cartao'
                    ? 'bg-white text-[#004276] shadow-sm ring-1 ring-[#004276]/25'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Cartão de crédito
              </button>
              <button
                type="button"
                aria-pressed={formaPagamento === 'financiamento'}
                onClick={() => setFormaPagamento('financiamento')}
                className={`py-2 rounded-lg font-bold text-xs transition ${
                  formaPagamento === 'financiamento'
                    ? 'bg-white text-[#004276] shadow-sm ring-1 ring-[#004276]/25'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Financiamento
              </button>
            </div>

            {/* Modo Financiamento */}
            {formaPagamento === 'financiamento' && (
              <div className="bg-slate-50/80 p-3.5 rounded-xl border border-slate-200 space-y-3 text-xs">
                <fieldset className="space-y-2">
                  <legend className="font-bold text-slate-700">Considerar parcelas no payback?</legend>
                  <div className="flex gap-2">
                    {[false, true].map(valor => (
                      <button key={String(valor)} type="button"
                        aria-pressed={(entradaSolar.considerarParcelasPayback === true) === valor}
                        onClick={() => setEntradaSolar(prev => ({ ...prev, considerarParcelasPayback: valor }))}
                        className={`px-4 py-2 rounded-lg border font-bold ${(entradaSolar.considerarParcelasPayback === true) === valor ? 'bg-[#004276] border-[#004276] text-white' : 'bg-white border-slate-300 text-slate-600'}`}>
                        {valor ? 'Sim' : 'Não'}
                      </button>
                    ))}
                  </div>
                  <p className="text-slate-500">Sim: considera a entrada e desconta as parcelas no saldo e no retorno. Não: calcula o retorno pelo valor do sistema, sem descontar parcelas.</p>
                </fieldset>
                <div className="grid grid-cols-1 @min-[24rem]:grid-cols-2 @min-[48rem]:grid-cols-4 gap-4">
                  <div>
                    <label htmlFor={`${idCampos}-campo-18`} className="block text-xs font-bold text-slate-500 uppercase mb-1">Entrada (%)</label>
                    <input id={`${idCampos}-campo-18`}
                      type="number"
                      min="0" max="100" step="0.01"
                      aria-label="Entrada (%)"
                      aria-invalid={!!financiamento.erros.entradaPct}
                      aria-describedby={financiamento.erros.entradaPct ? 'erro-entrada-financiamento' : undefined}
                      value={entradaFinanciamentoPct}
                      onChange={(e) => { setEntradaFinanciamentoEditada(true); setEntradaFinanciamentoPct(Number(e.target.value)); }}
                      className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg font-bold text-slate-900 focus:outline-none focus:border-[#004276]"
                    />
                    {financiamento.erros.entradaPct && <p id="erro-entrada-financiamento" className="text-red-600 mt-1">{financiamento.erros.entradaPct}</p>}
                  </div>
                  <div>
                    <label htmlFor={`${idCampos}-campo-19`} className="block text-xs font-bold text-slate-500 uppercase mb-1">Parcelas</label>
                    <input id={`${idCampos}-campo-19`}
                      type="number" min="1" max="1200" step="1"
                      aria-label="Prazo do financiamento (meses)"
                      aria-invalid={!!financiamento.erros.parcelas}
                      aria-describedby={financiamento.erros.parcelas ? 'erro-prazo-financiamento' : undefined}
                      placeholder="Informe os meses"
                      value={parcelasFinanciamento}
                      onChange={(e) => setParcelasFinanciamento(e.target.value === '' ? '' : Number(e.target.value))}
                      className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg font-bold text-slate-900 focus:outline-none focus:border-[#004276]"
                    />
                    {financiamento.erros.parcelas && <p id="erro-prazo-financiamento" className="text-red-600 mt-1">{financiamento.erros.parcelas}</p>}
                  </div>
                  <div>
                    <label htmlFor={`${idCampos}-campo-20`} className="block text-xs font-bold text-slate-500 uppercase mb-1">Juros ao mês (%)</label>
                    <input id={`${idCampos}-campo-20`}
                      type="number"
                      min="0" max="999.999" step="0.001"
                      aria-label="Juros mensais (%)"
                      aria-invalid={!!financiamento.erros.jurosMesPct}
                      aria-describedby={financiamento.erros.jurosMesPct ? 'erro-juros-financiamento' : undefined}
                      placeholder="Informe a taxa mensal"
                      value={jurosFinanciamentoMesPct}
                      onChange={(e) => setJurosFinanciamentoMesPct(e.target.value === '' ? '' : Number(e.target.value))}
                      className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg font-bold text-slate-900 focus:outline-none focus:border-[#004276]"
                    />
                    {financiamento.erros.jurosMesPct && <p id="erro-juros-financiamento" className="text-red-600 mt-1">{financiamento.erros.jurosMesPct}</p>}
                  </div>
                  <div>
                    <label htmlFor={`${idCampos}-campo-21`} className="block text-xs font-bold text-slate-500 uppercase mb-1">Agente / banco</label>
                    <input id={`${idCampos}-campo-21`}
                      type="text"
                      value={bancoFinanciamento}
                      onChange={(e) => setBancoFinanciamento(e.target.value)}
                      placeholder="Ex: Santander, BV"
                      className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg font-semibold text-slate-900 focus:outline-none focus:border-[#004276]"
                    />
                  </div>
                </div>

                {financiamento.erros.investimento && <p className="text-red-600" role="status">{financiamento.erros.investimento}</p>}
                <div className="p-4 bg-white rounded-xl border border-slate-200 grid grid-cols-1 @min-[24rem]:grid-cols-2 @min-[42rem]:grid-cols-3 gap-4 font-bold">
                  {([
                    ['entradaValor', 'Valor da entrada'], ['valorFinanciado', 'Valor financiado'],
                    ['parcela', 'Valor da parcela'], ['totalPrestacoes', 'Total das prestações'],
                    ['jurosTotais', 'Juros totais'], ['totalPago', 'Total com entrada'],
                  ] as const).map(([campo, rotulo]) => <div key={campo} className="min-w-0">
                    <label className="text-xs text-slate-500 block uppercase mb-1" htmlFor={`financiamento-${campo}`}>{rotulo} (R$)</label>
                    <input id={`financiamento-${campo}`} type="number" min={campo === 'parcela' || campo === 'valorFinanciado' ? '0.01' : '0'} step="0.01"
                      data-ajustado={financiamentoAjustes[campo] != null}
                      aria-label={rotulo} aria-invalid={!!financiamento.erros[campo]}
                      aria-describedby={financiamento.erros[campo] ? `erro-ajuste-${campo}` : undefined}
                      placeholder="Aguardando cálculo"
                      value={financiamentoAjustes[campo] ?? (financiamento.completo ? financiamento[campo] : '')}
                      onChange={e => ajustarFinanciamento(campo, e.target.value)}
                      className={`w-full min-w-0 px-2 py-1.5 border rounded-lg text-[#004276] text-xs sm:text-sm ${financiamentoAjustes[campo] != null ? 'border-amber-400 bg-amber-50' : 'border-slate-200 bg-white'}`}
                    />
                    {financiamentoAjustes[campo] != null && <div className="text-xs text-amber-800 mt-1 font-normal">
                      <span>Ajustado manualmente</span>
                      <button type="button" aria-label={`Restaurar ${rotulo.toLowerCase()}`} onClick={() => ajustarFinanciamento(campo, '')}
                        className="block underline">Usar calculado: {financiamento.calculados[campo].toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}</button>
                    </div>}
                    {financiamento.erros[campo] && <p id={`erro-ajuste-${campo}`} className="text-red-600 mt-1 font-normal">{financiamento.erros[campo]}</p>}
                  </div>)}
                </div>
                {financiamento.ajusteManual && <button type="button" className="text-xs text-[#004276] underline"
                  onClick={() => setFinanciamentoAjustes({})}>Restaurar todos os valores calculados</button>}
                {!financiamento.completo && <p role="status" className="text-slate-500">Financiamento não simulado. Revise as condições acima.</p>}
                <p className="text-xs text-slate-500">A calculadora do BCB é a referência inicial. Todos os valores em reais podem ser ajustados individualmente; os ajustes são mantidos ao recalcular. Prestações mensais fixas e juros compostos, primeira parcela em um mês. Valores sem IOF, seguros ou tarifas adicionais.</p>
              </div>
            )}

            {/* Modo À Vista */}
            {formaPagamento === 'avista' && (
              <div className="bg-slate-50/80 p-3.5 rounded-xl border border-slate-200 text-xs">
                <fieldset className="mb-4 space-y-2">
                  <legend className="font-bold text-slate-700">Habilitar pagamento com entrada e saldo na entrega?</legend>
                  <div className="flex gap-2">
                    {[true, false].map(valor => (
                      <button key={String(valor)} type="button" aria-pressed={pagamentoAvistaEtapas === valor}
                        onClick={() => setPagamentoAvistaEtapas(valor)}
                        className={`px-4 py-2 rounded-lg border font-bold ${pagamentoAvistaEtapas === valor ? 'bg-[#004276] border-[#004276] text-white' : 'bg-white border-slate-300 text-slate-600'}`}>
                        {valor ? 'Sim' : 'Não'}
                      </button>
                    ))}
                  </div>
                  {pagamentoAvistaEtapas && <>
                    <div className="grid grid-cols-1 @min-[30rem]:grid-cols-2 gap-4">
                      <label className="space-y-1 font-bold text-slate-600">
                        <span className="block">Entrada à vista (%)</span>
                        <input type="number" min="0" max="100" step="0.01" value={entradaAvistaPct}
                          onChange={e => alterarPercentualAvista(e.target.value)}
                          className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-slate-900" />
                      </label>
                      <label className="space-y-1 font-bold text-slate-600">
                        <span className="block">Na entrega da usina instalada (%)</span>
                        <input type="number" min="0" max="100" step="0.01" value={Number((100 - entradaAvistaPct).toFixed(2))}
                          onChange={e => alterarPercentualAvista(e.target.value, true)}
                          className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-slate-900" />
                      </label>
                    </div>
                    <p className="text-slate-500">Os percentuais se ajustam para somar 100% do valor final à vista.</p>
                    <p className="font-semibold text-[#004276]">
                      Entrada: {dividirPagamentoAvista(valorTotalInvestimento * (1 - descontoAvistaPct / 100), entradaAvistaPct).entrada.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                      {' · '}Na entrega: {dividirPagamentoAvista(valorTotalInvestimento * (1 - descontoAvistaPct / 100), entradaAvistaPct).entrega.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                    </p>
                  </>}
                </fieldset>
                <fieldset className="mb-3 space-y-2">
                  <legend className="font-bold text-slate-700">Adicionar dados de desconto na proposta?</legend>
                  <div className="flex gap-2">
                    {[true, false].map(valor => (
                      <button key={String(valor)} type="button" aria-pressed={exibirDescontoProposta === valor}
                        onClick={() => setExibirDescontoProposta(valor)}
                        className={`px-4 py-2 rounded-lg border font-bold ${exibirDescontoProposta === valor ? 'bg-[#004276] border-[#004276] text-white' : 'bg-white border-slate-300 text-slate-600'}`}>
                        {valor ? 'Sim' : 'Não'}
                      </button>
                    ))}
                  </div>
                  <p className="text-slate-500">Ao selecionar Não, o PDF mostra somente o valor final à vista, sem mencionar desconto ou economia do desconto.</p>
                </fieldset>
                <div className="flex flex-wrap items-center gap-4">
                  <div>
                    <label htmlFor={`${idCampos}-campo-22`} className="block text-xs font-bold uppercase text-slate-500 mb-1">Desconto (%)</label>
                    <input id={`${idCampos}-campo-22`}
                      type="number"
                      value={descontoAvistaPct}
                      onChange={(e) => setDescontoAvistaPct(Number(e.target.value))}
                      className="px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg font-bold text-slate-900 w-28 text-center"
                    />
                  </div>
                  <div className="text-xs space-y-0.5">
                    <p className="font-semibold text-slate-700">
                      Economia extra: <strong className="text-emerald-700">R$ {((valorTotalInvestimento * descontoAvistaPct) / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>
                    </p>
                    <p className="text-sm font-black text-[#004276]">
                      Total com desconto: R$ {(valorTotalInvestimento * (1 - descontoAvistaPct / 100)).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </p>
                  </div>
                </div>
              </div>
            )}

            {formaPagamento === 'cartao' && (
              <div className="bg-slate-50/80 p-3.5 rounded-xl border border-slate-200 text-xs">
                <div className="grid grid-cols-1 @min-[30rem]:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor={`${idCampos}-campo-23`} className="block text-xs font-bold uppercase text-slate-500 mb-1">Parcelas no cartão</label>
                    <select id={`${idCampos}-campo-23`}
                      value={parcelasCartao}
                      onChange={(e) => setParcelasCartao(Number(e.target.value))}
                      className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg font-bold"
                    >
                      <option value="0">Selecione o prazo</option>
                      <option value="6">6x</option>
                      <option value="10">10x</option>
                      <option value="12">12x</option>
                      <option value="18">18x</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor={`${idCampos}-campo-24`} className="block text-xs font-bold uppercase text-slate-500 mb-1">Taxa do cartão (%)</label>
                    <input id={`${idCampos}-campo-24`}
                      type="number"
                      step="0.5"
                      value={taxaCartaoPct}
                      onChange={(e) => setTaxaCartaoPct(Number(e.target.value))}
                      className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg font-bold"
                    />
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Section 5: Observações & Personalização do PDF */}
          <div id={ETAPA.documento} tabIndex={-1} role="region" aria-label="Documento da proposta" hidden={secaoVisivel !== ETAPA.documento} className="proposta-campos">
            <PropostaDocumentoCampos
              garantias={garantiasEquipamentos}
              onGarantiasChange={valor => {
                setObservacoes(atual => atual.replace(textoGarantiasProposta(garantiasEquipamentos), textoGarantiasProposta(valor)));
                setGarantiasEquipamentos(valor);
              }}
              observacoes={observacoes}
              onObservacoesChange={setObservacoes}
              exclusoesEscopo={exclusoesEscopo}
              onExclusoesChange={valor => { escopoEditado.current = true; setExclusoesEscopo(valor); }}
              onDefinirPadrao={() => void definirEscopoPadrao()}
              onRestaurarPadrao={() => { escopoEditado.current = true; setExclusoesEscopo(textoEscopoPadrao); }}
              salvandoPadrao={salvandoEscopoPadrao}
              responsavelTecnico={responsavelTecnico}
              onResponsavelChange={setResponsavelTecnico}
              conselho={conselhoProfissional}
              onConselhoChange={setConselhoProfissional}
              registro={crea}
              onRegistroChange={setCrea}
              logoUrl={customLogoUrl}
              onLogoChange={setCustomLogoUrl}
            />
          </div>

          <div className="proposta-rodape-etapa">
            {indiceEtapa > 0 && (
              <button type="button" onClick={() => abrirEtapa(PASSOS[indiceEtapa - 1].id)} className="proposta-acao proposta-acao-secundaria">
                <ChevronLeft className="size-4 shrink-0" aria-hidden="true" />
                Voltar
              </button>
            )}
            {indiceEtapa < PASSOS.length - 1 && (
              <button type="button" onClick={() => abrirEtapa(PASSOS[indiceEtapa + 1].id)} className="proposta-acao proposta-acao-primaria ml-auto">
                Próximo
                <ChevronRight className="size-4 shrink-0" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        <aside hidden={secaoVisivel === ETAPA.telhado} aria-labelledby="proposta-resumo-titulo" className="proposta-resumo min-w-0 space-y-2.5">
          <div className="rounded-xl bg-[#004276] p-4 text-white">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
              <h2 id="proposta-resumo-titulo" className="text-sm font-semibold">Resumo da proposta</h2>
              <span className="rounded-md bg-white/10 px-2 py-0.5 text-xs font-semibold text-blue-100">
                {coberturaPct.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}% de cobertura
              </span>
            </div>

            <div className="my-3">
              <span className="text-xs font-medium text-blue-100">Investimento total</span>
              <p className="break-words text-2xl font-bold tabular-nums tracking-tight">
                R$ {valorTotalInvestimento.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-x-3 gap-y-2 text-xs border-t border-white/20 pt-3">
              <div className="min-w-0">
                <span className="text-blue-200 text-xs block">Potência</span>
                <span className="font-extrabold text-white text-sm">{potenciaKwpExibida} kWp</span>
              </div>
              <div className="min-w-0">
                <span className="text-blue-200 text-xs block">Geração média</span>
                <span className="font-extrabold text-white text-sm">{geracaoMediaKwh.toLocaleString('pt-BR', { maximumFractionDigits: 0 })} kWh</span>
              </div>
              <div className="min-w-0">
                <span className="text-blue-200 text-xs block">Área estimada</span>
                <span className="font-extrabold text-white text-sm">{areaEstimadaM2.toLocaleString('pt-BR', { maximumFractionDigits: 2 })} m²</span>
              </div>
              <div className="min-w-0">
                <span className="text-blue-200 text-xs block">Perdas</span>
                <span className="font-extrabold text-white text-sm">{perdasPct}%</span>
              </div>
            </div>

            {!preservarLegado && !calculoSolar.completo && (
              <p role="status" className="mt-3 rounded-md bg-white/10 px-2 py-1.5 text-xs font-semibold text-amber-200">
                Complete os dados de dimensionamento
              </p>
            )}
          </div>

          <DimensionamentoOffGrid
            resultado={parametrosSistemaValidos ? dimensionamentoOffGrid : undefined}
            config={configOffGrid}
            vazio={erroOffGrid ? 'Revise os dados da aba Off-grid.'
              : !entradaSolar.offGrid ? 'Selecione ou cadastre um dimensionamento na aba Off-grid.'
              : !dimensionamentoOffGrid ? 'Informe as cargas críticas na aba Off-grid para calcular.'
              : 'Informe HSP, potência do módulo e perdas válidos em Dimensionamento do sistema.'}
          />

          {/* Card "Economia estimada" */}
          <div className="proposta-cartao space-y-2.5">
            <h3 className="text-sm font-bold text-slate-900">Economia estimada</h3>

            <div className="space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500 font-medium">Após parcelas / mês</span>
                <span className="text-right font-bold text-emerald-700">
                  {financiamentoPendente ? 'Aguardando simulação' : economiaMensal.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                </span>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500 font-medium">Operacional / ano</span>
                <span className="font-bold text-slate-800">
                  R$ {economiaAnual.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </span>
              </div>

              <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-100">
                <span className="text-slate-500 font-medium">Saldo em 25 anos</span>
                <span className="font-bold text-slate-800">
                  R$ {economia25Anos.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </span>
              </div>

              <div className="bg-emerald-50 px-2.5 py-2 rounded-lg text-emerald-900 font-bold text-xs mt-2 flex flex-wrap gap-2 justify-between items-center">
                <span className="text-xs">Payback operacional estimado</span>
                <span className="bg-emerald-600 text-white px-2.5 py-0.5 rounded-full text-xs font-black">
                  {paybackAnos == null ? 'Sem retorno no período' : `${paybackAnos.toFixed(1)} anos`}
                </span>
              </div>
            </div>
          </div>

          <details className="proposta-condicoes rounded-xl border border-slate-200 bg-white px-3">
            <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between gap-2 rounded text-xs font-semibold text-slate-700">
              Condições comerciais
              <ChevronDown className="size-4 shrink-0" aria-hidden="true" />
            </summary>
            <p className="pb-3 text-xs leading-relaxed text-slate-600">
              Válida por {paramNum(config, 'proposta.validade_dias', 10)} dias · despacho em até 30 dias · instalação agendada após a entrega dos equipamentos · crédito sujeito a aprovação.
            </p>
          </details>
        </aside>
      </div>

      {/* Modal Add Catalog Kit / Product */}
      {isAddItemOpen && (
        <div className="modal-overlay modal-entrada-fundo fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="modal-painel modal-entrada-painel bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden">
            <ModalCabecalho
              icone={Boxes}
              titulo="Adicionar à proposta"
              subtitulo="Kit de instalação ou produto avulso"
              onFechar={() => setIsAddItemOpen(false)}
            />

            <div className="modal-corpo proposta-campos campos-modal p-5 space-y-4 text-xs">
              <div className="bg-slate-100 p-1 rounded-xl flex gap-1">
                <button
                  type="button"
                  onClick={() => setAbaCatalogo('kit')}
                  className={`flex-1 py-2 rounded-lg font-bold transition ${
                    abaCatalogo === 'kit' ? 'bg-white text-[#004276] shadow' : 'text-slate-500'
                  }`}
                >
                  Kit de instalação
                </button>
                <button
                  type="button"
                  onClick={() => setAbaCatalogo('produto')}
                  className={`flex-1 py-2 rounded-lg font-bold transition ${
                    abaCatalogo === 'produto' ? 'bg-white text-[#004276] shadow' : 'text-slate-500'
                  }`}
                >
                  Produto avulso
                </button>
              </div>

              {abaCatalogo === 'kit' ? (
                <>
                  <div>
                    <label htmlFor={`${idCampos}-campo-25`} className="block font-bold text-slate-600 mb-1.5">Selecione o kit</label>
                    <select id={`${idCampos}-campo-25`}
                      value={selectedCatalogKitId}
                      onChange={(e) => setSelectedCatalogKitId(e.target.value)}
                      className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl font-medium"
                    >
                      <option value="">Selecione…</option>
                      {kits.map(k => (
                        <option key={k.id} value={k.id}>
                          {k.nome} — R$ {k.preco.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </option>
                      ))}
                    </select>
                    {kits.length === 0 && (
                      <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-2.5 mt-2">
                        Nenhum kit cadastrado. Monte os kits em Parâmetros &gt; Kits.
                      </p>
                    )}
                  </div>

                  {/* Prévia da composição: o que vai ser listado no PDF e
                      baixado do estoque quando a obra for executada. */}
                  {(() => {
                    const kit = kits.find(k => k.id === selectedCatalogKitId);
                    if (!kit) return null;
                    return (
                      <div className="border border-slate-200 rounded-xl p-3 space-y-1 bg-slate-50">
                        <p className="font-bold text-slate-600 uppercase text-xs">Composição</p>
                        {kit.itens.map(i => (
                          <div key={i.id} className="flex justify-between text-slate-600">
                            <span className="truncate">{i.produtoNome}</span>
                            <span className="font-bold shrink-0 ml-2">{i.qtd.toLocaleString('pt-BR')} un</span>
                          </div>
                        ))}
                      </div>
                    );
                  })()}

                  <div className="rodape-modal barra-acoes">
                    <button
                      type="button"
                      onClick={() => setIsAddItemOpen(false)}
                      className="btn-modal-cancelar"
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      disabled={!selectedCatalogKitId}
                      onClick={handleAddCatalogKit}
                      className="btn-modal-salvar"
                    >
                      Adicionar Kit
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <label htmlFor={`${idCampos}-campo-26`} className="block font-bold text-slate-600 mb-1.5">Selecione o produto</label>
                    <select id={`${idCampos}-campo-26`}
                      value={selectedCatalogProdutoId}
                      onChange={(e) => setSelectedCatalogProdutoId(e.target.value)}
                      className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl font-medium"
                    >
                      <option value="">Selecione…</option>
                      {produtos.map(p => (
                        <option key={p.id} value={p.id}>
                          {p.nome} ({p.fornecedorNome})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label htmlFor={`${idCampos}-campo-27`} className="block font-bold text-slate-600 mb-1.5">Quantidade</label>
                      <input id={`${idCampos}-campo-27`}
                        type="number"
                        min="1"
                        value={qtdAvulso}
                        onChange={(e) => setQtdAvulso(Number(e.target.value))}
                        className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl font-bold text-center"
                      />
                    </div>
                    <div>
                      <label htmlFor={`${idCampos}-campo-28`} className="block font-bold text-slate-600 mb-1.5">Valor unitário (R$)</label>
                      <input id={`${idCampos}-campo-28`}
                        type="number"
                        min="0"
                        step="0.01"
                        value={valorAvulso}
                        onChange={(e) => setValorAvulso(Number(e.target.value))}
                        className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl font-bold text-right"
                      />
                    </div>
                  </div>

                  <p className="text-xs text-slate-500">
                    O valor é digitado aqui: o cadastro de produto não guarda preço de venda.
                    Também dá para ajustar depois, na tabela.
                  </p>

                  <div className="rodape-modal barra-acoes">
                    <button
                      type="button"
                      onClick={() => setIsAddItemOpen(false)}
                      className="btn-modal-cancelar"
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      disabled={!selectedCatalogProdutoId || !(qtdAvulso > 0)}
                      onClick={handleAddCatalogItem}
                      className="btn-modal-salvar"
                    >
                      Adicionar Produto
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
