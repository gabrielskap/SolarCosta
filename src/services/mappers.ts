// Tradução entre o formato da API (snake_case, datas ISO) e os tipos que os
// componentes já usam (camelCase, datas DD/MM/AAAA).
//
// É esta camada que permite trocar o localStorage pelo PostgreSQL sem tocar
// nas 20 telas. Quando o front for modernizado, o caminho é ir apagando
// mapeador por mapeador — não reescrevendo tudo de uma vez.

import {
  Agendamento, AuditEntry, Boleto, Contrato, DocumentoItem, Fornecedor,
  HistoricoItem, Kit, KitItem, LancamentoFinanceiro, Lead, Obra, PastaDocumento,
  Procuracao, Produto, Proposta, PropostaItem, TipoProdutoSlug, User,
} from '../types';

/* ============================================================== DATAS === */

/** '2026-07-29' ou ISO completo -> '29/07/2026'. */
export function paraDataBR(valor?: string | null): string {
  if (!valor) return '';
  const m = valor.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : valor;
}

/** '29/07/2026' -> '2026-07-29'. Devolve null se não reconhecer. */
export function paraDataISO(valor?: string | null): string | null {
  if (!valor) return null;
  const br = valor.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (br) return `${br[3]}-${br[2]}-${br[1]}`;
  const iso = valor.match(/^(\d{4}-\d{2}-\d{2})/);
  return iso ? iso[1] : null;
}

/** ISO -> '29/07/2026 14:05'. */
export function paraDataHoraBR(valor?: string | null): string {
  if (!valor) return '';
  const d = new Date(valor);
  if (isNaN(d.getTime())) return valor;
  return d.toLocaleString('pt-BR', {
    day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit',
  });
}

/** 'HH:MM:SS' -> 'HH:MM'. */
function paraHoraCurta(valor?: string | null): string {
  return valor ? valor.slice(0, 5) : '';
}

/** Junta cidade e UF como o front espera: 'Belo Horizonte/MG'. */
function cidadeComUf(cidade?: string | null, uf?: string | null): string {
  if (!cidade) return '';
  return uf ? `${cidade}/${uf}` : cidade;
}

/** Desmonta 'Belo Horizonte/MG' de volta em cidade + uf para enviar à API. */
export function separarCidadeUf(valor?: string | null): { cidade: string | null; uf: string | null } {
  if (!valor) return { cidade: null, uf: null };
  const m = valor.match(/^(.*?)[/-]\s*([A-Za-z]{2})$/);
  if (m) return { cidade: m[1].trim(), uf: m[2].toUpperCase() };
  return { cidade: valor.trim(), uf: null };
}

/** Converte bytes em '1,4 MB' — o mock guardava esse texto pronto. */
function formatarTamanho(bytes?: number | null): string {
  if (bytes == null) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
}

const num = (v: unknown): number => (v == null ? 0 : Number(v));
const txt = (v: unknown): string => (v == null ? '' : String(v));
/**
 * Como `num`, mas preserva a ausência. Para campos onde 0 é um valor legítimo
 * e diferente de "não preenchido" — latitude/longitude, principalmente: num()
 * mandaria toda proposta sem coordenada para o golfo da Guiné.
 */
const numOpc = (v: unknown): number | undefined => (v == null ? undefined : Number(v));

/* ============================================================ USUÁRIO === */

export function paraUser(linha: any): User {
  return {
    id: linha.id,
    nome: linha.nome,
    email: linha.email,
    telefone: linha.telefone ?? undefined,
    perfil: linha.cargo,
    trocarSenha: !!linha.trocar_senha,
    tipoProfissional: linha.tipo_profissional ?? undefined,
    crea: linha.crea ?? undefined,
    crt: linha.crt ?? undefined,
    cargo: linha.cargo,
    status: linha.status,
    situacao: linha.status === 'ativo' ? 'Ativo' : 'Inativo',
    ultimoAcesso: linha.ultimo_acesso ? paraDataHoraBR(linha.ultimo_acesso) : 'Nunca',
    dataCriacao: paraDataBR(linha.criado_em),
    permissoes: {
      criarEditarLeads: !!linha.criar_editar_leads,
      emitirPropostas: !!linha.emitir_propostas,
      anexarDocumentos: !!linha.anexar_documentos,
      emitirContratos: !!linha.emitir_contratos,
      verLancamentosFinanceiro: !!linha.ver_lancamentos_financeiro,
      gerenciarUsuarios: !!linha.gerenciar_usuarios,
      gerenciarObras: !!linha.gerenciar_obras,
      verAuditoria: !!linha.ver_auditoria,
      gerenciarSite: !!linha.gerenciar_site,
      usarWhatsapp: !!linha.usar_whatsapp,
      usuarioAtivo: linha.status === 'ativo',
    },
  };
}

/** O /auth/me devolve permissões aninhadas; aqui achatamos para paraUser. */
export function paraUserAutenticado(u: any): User {
  return paraUser({ ...u, ...(u.permissoes ?? {}) });
}

export function deUser(u: Partial<User> & { senha?: string }): Record<string, unknown> {
  const corpo: Record<string, unknown> = {
    nome: u.nome,
    email: u.email,
    telefone: u.telefone ?? null,
    cargo: u.cargo ?? u.perfil,
    tipo_profissional: u.tipoProfissional ?? null,
    crea: u.crea ?? null,
    crt: u.crt ?? null,
    status: u.status ?? (u.situacao === 'Ativo' ? 'ativo' : 'inativo'),
  };
  if (u.senha) corpo.senha = u.senha;
  if (u.permissoes) {
    corpo.permissoes = {
      criar_editar_leads: u.permissoes.criarEditarLeads,
      emitir_propostas: u.permissoes.emitirPropostas,
      anexar_documentos: u.permissoes.anexarDocumentos,
      emitir_contratos: u.permissoes.emitirContratos,
      ver_lancamentos_financeiro: u.permissoes.verLancamentosFinanceiro,
      gerenciar_usuarios: u.permissoes.gerenciarUsuarios,
      gerenciar_obras: u.permissoes.gerenciarObras,
      ver_auditoria: u.permissoes.verAuditoria,
      gerenciar_site: u.permissoes.gerenciarSite,
      usar_whatsapp: u.permissoes.usarWhatsapp,
    };
  }
  return corpo;
}

/* ================================================================ LEAD === */

export function paraDocumento(linha: any): DocumentoItem {
  return {
    id: linha.id,
    nome: linha.nome_arquivo,
    pasta: linha.pasta ?? 'Outros',
    pastaId: linha.pasta_id ?? null,
    // O fallback é o NOME do arquivo, e não 'PDF'. A coluna extensao sempre
    // vem preenchida no upload, mas carimbar "PDF" num .jpg porque um SELECT
    // esqueceu a coluna foi exatamente o bug que esta tela teve por meses.
    tipo: (linha.extensao || linha.nome_arquivo?.split('.').pop() || '?').toUpperCase(),
    tamanho: formatarTamanho(linha.tamanho_bytes),
    tamanhoBytes: num(linha.tamanho_bytes),
    enviadoPor: linha.enviado_por ?? 'Sistema',
    dataEnvio: paraDataBR(linha.enviado_em),
  };
}

export function paraPastaDocumento(linha: any): PastaDocumento {
  return {
    id: Number(linha.pasta_id),
    nome: linha.pasta,
    qtdArquivos: num(linha.qtd_arquivos),
    ultimoEnvio: linha.ultimo_envio ? paraDataBR(linha.ultimo_envio) : undefined,
  };
}

export function paraHistorico(linha: any): HistoricoItem {
  return {
    id: linha.id,
    data: paraDataBR(linha.ocorrido_em),
    descricao: linha.descricao,
    usuario: linha.usuario_nome ?? 'Sistema',
  };
}

export function paraLead(linha: any, extras?: { documentos?: any[]; historico?: any[] }): Lead {
  return {
    id: linha.id,
    numero: linha.numero,
    nome: linha.nome,
    cpfCnpj: txt(linha.cpf_cnpj),
    rgInscricao: linha.rg_inscricao ?? undefined,
    telefone: txt(linha.telefone),
    email: txt(linha.email),
    cidade: cidadeComUf(linha.cidade, linha.uf),
    endereco: txt(linha.endereco),
    numeroEndereco: linha.numero_endereco ?? undefined,
    cep: linha.cep ?? undefined,
    // Coordenada resolvida por uma proposta anterior (V005; a vw_Leads só
    // passou a devolvê-la na V006). numOpc pelo mesmo motivo de paraProposta:
    // num() mandaria todo lead sem coordenada para o golfo da Guiné.
    latitude: numOpc(linha.latitude),
    longitude: numOpc(linha.longitude),
    placeId: linha.place_id ?? undefined,
    consumoKwh: num(linha.consumo_kwh),
    concessionaria: txt(linha.concessionaria),
    telhado: txt(linha.telhado),
    origem: txt(linha.origem),
    responsavel: txt(linha.responsavel),
    etapa: linha.etapa,
    valor: num(linha.valor_estimado),
    propostaVinculadaId: linha.proposta_vinculada_id ?? undefined,
    dataCriacao: paraDataBR(linha.criado_em),
    documentos: (extras?.documentos ?? []).map(paraDocumento),
    historico: (extras?.historico ?? []).map(paraHistorico),
  };
}

export function deLead(l: Partial<Lead>): Record<string, unknown> {
  const { cidade, uf } = separarCidadeUf(l.cidade);
  return {
    nome: l.nome,
    cpf_cnpj: l.cpfCnpj || null,
    rg_inscricao: l.rgInscricao || null,
    telefone: l.telefone || null,
    email: l.email || null,
    cep: l.cep || null,
    endereco: l.endereco || null,
    numero_endereco: l.numeroEndereco?.trim(),
    cidade,
    uf,
    latitude: l.latitude ?? null,
    longitude: l.longitude ?? null,
    place_id: l.placeId ?? null,
    consumo_kwh: l.consumoKwh ?? 0,
    valor_estimado: l.valor ?? 0,
    // A API aceita nome e resolve para o id da tabela de apoio.
    concessionaria: l.concessionaria || null,
    telhado: l.telhado || null,
    origem: l.origem || null,
    responsavel: l.responsavel || null,
    ...(l.etapa ? { etapa: l.etapa } : {}),
  };
}

/* ========================================================= FORNECEDOR === */

export function paraFornecedor(linha: any): Fornecedor {
  return {
    ativo: linha.ativo !== false,
    id: linha.id,
    nome: linha.nome,
    cnpj: txt(linha.cnpj),
    cidade: cidadeComUf(linha.cidade, linha.uf),
    estado: linha.uf ?? undefined,
    contato: txt(linha.contato),
    telefone: txt(linha.telefone),
    email: linha.email ?? undefined,
    site: linha.site ?? undefined,
    prazoEntrega: linha.prazo_entrega ?? undefined,
    produtosQtd: num(linha.produtos_qtd),
    produtosCount: num(linha.produtos_qtd),
  };
}

export function deFornecedor(f: Partial<Fornecedor>): Record<string, unknown> {
  const { cidade, uf } = separarCidadeUf(f.cidade);
  return {
    ativo: f.ativo,
    nome: f.nome,
    cnpj: f.cnpj || null,
    cidade,
    uf: f.estado ?? uf,
    contato: f.contato || null,
    telefone: f.telefone || null,
    email: f.email || null,
    site: f.site || null,
    prazo_entrega: f.prazoEntrega || null,
  };
}

/* ============================================================ PRODUTO === */

export function paraProduto(linha: any): Produto {
  return {
    ativo: linha.ativo !== false,
    id: linha.id,
    codigo: linha.codigo,
    nome: linha.nome,
    // O front usa tanto o slug quanto o rótulo; entregamos o rótulo, que é o
    // que aparece na tela, e o slug fica disponível via `tipoCodigo`.
    tipo: linha.tipo_label ?? linha.tipo_codigo,
    fornecedorId: linha.fornecedor_id ?? '',
    fornecedorNome: txt(linha.fornecedor_nome),
    preco: num(linha.preco),
    estoque: num(linha.estoque),
    unidade: linha.unidade ?? undefined,
    potencia: linha.potencia_wp ? `${linha.potencia_wp} Wp` : undefined,
    potenciaWp: linha.potencia_wp ?? undefined,
  };
}

/** Mapa rótulo -> slug, para o caminho inverso. */
const SLUG_POR_ROTULO: Record<string, TipoProdutoSlug> = {
  'Módulo fotovoltaico': 'modulo',
  Inversor: 'inversor',
  Estrutura: 'estrutura',
  Cabeamento: 'cabo',
  Proteção: 'protecao',
  Acessório: 'acessorio',
  Outro: 'outro',
};

/**
 * Normaliza `Produto.tipo` (que vem como rótulo da API) para o slug do banco.
 * Um valor que já seja slug passa direto; qualquer coisa fora da lista cai em
 * 'outro', que é um código válido em `SolarCosta_TiposProduto`.
 *
 * Existe para quem precisa alimentar um <select> de slugs a partir de um
 * produto carregado — ver SuppliersProductsView.
 */
export function slugDoTipoProduto(tipo: string | undefined): TipoProdutoSlug {
  if (!tipo) return 'outro';
  const porRotulo = SLUG_POR_ROTULO[tipo];
  if (porRotulo) return porRotulo;
  return SLUGS_VALIDOS.includes(tipo as TipoProdutoSlug) ? (tipo as TipoProdutoSlug) : 'outro';
}

const SLUGS_VALIDOS: TipoProdutoSlug[] = [
  'modulo', 'inversor', 'estrutura', 'cabo', 'protecao', 'acessorio', 'outro',
];

export function deProduto(p: Partial<Produto> & { estoque?: number }): Record<string, unknown> {
  const tipo = txt(p.tipo);
  return {
    codigo: p.codigo,
    nome: p.nome,
    tipo_codigo: SLUG_POR_ROTULO[tipo] ?? tipo,
    ativo: p.ativo,
    fornecedor_id: p.fornecedorId || null,
    preco: p.preco ?? 0,
    unidade: p.unidade ?? 'un',
    potencia_wp: p.potenciaWp ?? null,
    ...(p.estoque !== undefined ? { estoque: p.estoque } : {}),
  };
}

/* ================================================================ KIT === */

export function paraKit(linha: any): Kit {
  return {
    id: linha.id,
    codigo: linha.codigo,
    nome: linha.nome,
    descricao: linha.descricao ?? undefined,
    preco: num(linha.preco),
    potenciaWpTotal: num(linha.potencia_wp_total),
    // A view devolve a composição já agregada em json_agg; '[]' quando vazia.
    itens: (linha.itens ?? []).map((i: any): KitItem => ({
      id: i.id,
      produtoId: i.produto_id,
      produtoNome: txt(i.produto_nome),
      qtd: num(i.qtd),
      produtoAtivo: i.produto_ativo ?? true,
    })),
  };
}

export function deKit(k: Partial<Kit>): Record<string, unknown> {
  return {
    nome: k.nome,
    descricao: k.descricao || null,
    preco: k.preco ?? 0,
    itens: (k.itens ?? []).map((i) => ({ produto_id: i.produtoId, qtd: i.qtd })),
    ...(k.ativo !== undefined ? { ativo: k.ativo } : {}),
  };
}

/* =========================================================== PROPOSTA === */

function paraPropostaItem(linha: any): PropostaItem {
  return {
    id: linha.id,
    produtoId: linha.produto_id ?? undefined,
    tipoProduto: linha.tipo_produto == null ? undefined : slugDoTipoProduto(linha.tipo_produto),
    kitId: linha.kit_id ?? undefined,
    descricao: linha.descricao,
    qtd: num(linha.qtd),
    valorUnit: num(linha.valor_unit),
    total: num(linha.total),
  };
}

/**
 * Remonta a hierarquia kit -> componentes a partir das linhas planas da API.
 *
 * O banco guarda tudo numa tabela só, ligada por `item_pai_id` (V018), e a
 * rota devolve plano e ordenado. Aninhar aqui é o que faz a soma dos itens
 * continuar sendo um reduce sobre o topo da lista — componente tem valor 0,
 * mas somá-lo junto obrigaria todo consumidor a saber disso.
 */
function aninharItens(linhas: any[]): PropostaItem[] {
  const topo: PropostaItem[] = [];
  const porId = new Map<string, PropostaItem>();

  for (const linha of linhas) {
    const item = paraPropostaItem(linha);
    porId.set(item.id, item);

    const pai = linha.item_pai_id ? porId.get(linha.item_pai_id) : undefined;
    if (!pai) {
      topo.push(item);
      continue;
    }
    // qtdUnitaria é o que permite reescalar o componente se a quantidade do
    // kit mudar na tela; guardada aqui para o rascunho reabrir coerente.
    pai.componentes = [
      ...(pai.componentes ?? []),
      { ...item, qtdUnitaria: pai.qtd > 0 ? item.qtd / pai.qtd : item.qtd },
    ];
  }

  return topo;
}

export function paraProposta(linha: any): Proposta {
  return {
    calculoSolar: linha.calculo_solar ?? undefined,
    id: linha.id,
    numero: linha.numero,
    leadId: linha.lead_id ?? '',
    clienteNome: linha.cliente_nome,
    cpfCnpj: txt(linha.cpf_cnpj),
    telefone: txt(linha.telefone),
    email: txt(linha.email),
    endereco: txt(linha.endereco),
    cidade: txt(linha.cidade),
    concessionaria: txt(linha.concessionaria),
    telhado: txt(linha.telhado),
    consumoKwh: num(linha.consumo_kwh),
    tarifaKwh: num(linha.tarifa_kwh),
    // Despesas fixas da conta (V014). num() e não numOpc: ausente aqui é
    // proposta antiga, e 0 é exatamente o que a folha deve imprimir nela.
    iluminacaoPublicaSemSfcr: num(linha.iluminacao_publica_sem_sfcr),
    custoDisponibilidade: num(linha.custo_disponibilidade),
    iluminacaoPublicaComSfcr: num(linha.iluminacao_publica_com_sfcr),
    hsp: num(linha.hsp),
    perdasPct: num(linha.perdas_pct),
    moduloWp: num(linha.modulo_wp),
    potenciaKwp: num(linha.potencia_kwp),
    modulosQtd: num(linha.modulos_qtd),
    areaEstimadaM2: num(linha.area_estimada_m2),
    geracaoMediaKwh: num(linha.geracao_media_kwh),
    coberturaPct: num(linha.cobertura_pct),
    kitItens: aninharItens(linha.itens ?? []),
    valorTotal: num(linha.valor_total),
    // numOpc e não num: 0 é um valor negociado legítimo (brinde, bonificação),
    // e confundi-lo com "não negociado" devolveria o total para a soma.
    valorTotalAjustado: linha.valor_total_ajustado == null
      ? null
      : num(linha.valor_total_ajustado),
    economiaMensal: num(linha.economia_mensal),
    economiaAnual: num(linha.economia_anual),
    economia25Anos: num(linha.economia_25_anos),
    paybackAnos: linha.payback_anos == null ? null : num(linha.payback_anos),
    formaPagamento: linha.forma_pagamento,
    descontoAvistaPct: linha.desconto_avista_pct ?? undefined,
    exibirDescontoProposta: linha.exibir_desconto_proposta ?? true,
    pagamentoAvistaEtapas: linha.pagamento_avista_etapas ?? false,
    entradaAvistaPct: linha.entrada_avista_pct == null ? 50 : num(linha.entrada_avista_pct),
    parcelasCartao: linha.parcelas_cartao ?? undefined,
    taxaCartaoPct: linha.taxa_cartao_pct ?? undefined,
    entradaFinanciamentoValor: linha.entrada_financiamento_valor ?? undefined,
    entradaFinanciamentoPct: linha.entrada_financiamento_pct ?? undefined,
    parcelasFinanciamento: linha.parcelas_financiamento ?? undefined,
    jurosFinanciamentoMesPct: linha.juros_financiamento_mes_pct ?? undefined,
    financiamentoAjustes: linha.financiamento_ajustes ?? undefined,
    bancoFinanciamento: linha.banco_financiamento ?? undefined,
    dataProposta: paraDataISO(linha.data_proposta) ?? paraDataISO(linha.criado_em) ?? undefined,
    dataCriacao: paraDataBR(linha.criado_em),
    status: linha.status === 'recusada' || linha.status === 'expirada' ? 'enviada' : linha.status,
    observacoes: linha.observacoes ?? undefined,
    customLogoUrl: linha.logo_customizada_url ?? undefined,
    garantiasEquipamentos: linha.garantias_equipamentos ?? undefined,
    exclusoesEscopo: linha.exclusoes_escopo ?? undefined,
    // Responsável técnico da proposta (V017). Ausente continua ausente — é
    // esse undefined que faz o PDF cair no cadastro da empresa.
    responsavelTecnico: linha.responsavel_tecnico ?? undefined,
    responsavelTecnicoId: linha.responsavel_tecnico_id ?? undefined,
    conselhoProfissional: linha.conselho_profissional ?? undefined,
    crea: linha.crea ?? undefined,
    // Endereço em partes (V006). numero_endereco, não numero: este último é o
    // número da proposta e já foi mapeado lá em cima.
    cep: linha.cep ?? undefined,
    numeroEndereco: linha.numero_endereco ?? undefined,
    // Localização e layout do telhado (V005). numOpc em vez de num: o banco
    // devolve numeric como string, mas ausente aqui precisa continuar ausente
    // — num() viraria 0, que no mapa é a costa da África.
    latitude: numOpc(linha.latitude),
    longitude: numOpc(linha.longitude),
    placeId: linha.place_id ?? undefined,
    enderecoFormatado: linha.endereco_formatado ?? undefined,
    edificacaoId: linha.edificacao_id ?? undefined,
    mapaZoom: numOpc(linha.mapa_zoom),
    telhadoImagemData: linha.telhado_imagem_data ?? undefined,
    telhadoAreaM2: numOpc(linha.telhado_area_m2),
    layoutModulos: linha.layout_modulos ?? undefined,
    layoutSegmentos: linha.layout_segmentos ?? undefined,
    // V007: contexto do ajuste manual. O booleano vem do banco com DEFAULT
    // false, então proposta antiga chega como automática, que é o correto.
    layoutAjusteManual: linha.layout_ajuste_manual ?? undefined,
    layoutModulo: linha.layout_modulo ?? undefined,
    levantamentoTelhado: linha.levantamento_telhado ?? undefined,
  };
}

export function deProposta(p: Proposta): Record<string, unknown> {
  return {
    data_proposta: p.dataProposta ?? undefined,
    lead_id: p.leadId || null,
    cliente_nome: p.clienteNome,
    cpf_cnpj: p.cpfCnpj || null,
    telefone: p.telefone || null,
    email: p.email || null,
    endereco: p.endereco || null,
    cidade: p.cidade || null,
    concessionaria: p.concessionaria || null,
    telhado: p.telhado || null,
    calculo_solar: p.calculoSolar ? { entradas: p.calculoSolar.entradas } : undefined,
    consumo_kwh: p.consumoKwh,
    tarifa_kwh: p.tarifaKwh,
    iluminacao_publica_sem_sfcr: p.iluminacaoPublicaSemSfcr ?? 0,
    custo_disponibilidade: p.custoDisponibilidade ?? 0,
    iluminacao_publica_com_sfcr: p.iluminacaoPublicaComSfcr ?? 0,
    hsp: p.hsp,
    perdas_pct: p.perdasPct,
    modulo_wp: p.moduloWp,
    potencia_kwp: p.potenciaKwp,
    modulos_qtd: p.modulosQtd,
    area_estimada_m2: p.areaEstimadaM2,
    geracao_media_kwh: p.geracaoMediaKwh,
    cobertura_pct: p.coberturaPct,
    economia_mensal: p.economiaMensal,
    economia_anual: p.economiaAnual,
    economia_25_anos: p.economia25Anos,
    payback_anos: p.paybackAnos,
    forma_pagamento: p.formaPagamento,
    desconto_avista_pct: p.descontoAvistaPct ?? null,
    exibir_desconto_proposta: p.exibirDescontoProposta ?? true,
    pagamento_avista_etapas: p.pagamentoAvistaEtapas ?? false,
    entrada_avista_pct: p.entradaAvistaPct ?? 50,
    parcelas_cartao: p.parcelasCartao ?? null,
    taxa_cartao_pct: p.taxaCartaoPct ?? null,
    entrada_financiamento_valor: p.entradaFinanciamentoValor ?? null,
    entrada_financiamento_pct: p.entradaFinanciamentoPct ?? null,
    parcelas_financiamento: p.parcelasFinanciamento ?? null,
    juros_financiamento_mes_pct: p.jurosFinanciamentoMesPct ?? null,
    financiamento_ajustes: p.financiamentoAjustes ?? null,
    observacoes: p.observacoes ?? null,
    logo_customizada_url: p.customLogoUrl ?? null,
    garantias_equipamentos: p.garantiasEquipamentos ?? null,
    exclusoes_escopo: p.exclusoesEscopo ?? undefined,
    responsavel_tecnico: p.responsavelTecnico ?? null,
    responsavel_tecnico_id: p.responsavelTecnicoId ?? null,
    conselho_profissional: p.conselhoProfissional ?? null,
    crea: p.crea ?? null,
    cep: p.cep ?? null,
    numero_endereco: p.numeroEndereco ?? null,
    latitude: p.latitude ?? null,
    longitude: p.longitude ?? null,
    place_id: p.placeId ?? null,
    endereco_formatado: p.enderecoFormatado ?? null,
    edificacao_id: p.edificacaoId ?? null,
    mapa_zoom: p.mapaZoom ?? null,
    telhado_imagem_data: p.telhadoImagemData ?? null,
    telhado_area_m2: p.telhadoAreaM2 ?? null,
    layout_modulos: p.layoutModulos ?? null,
    layout_segmentos: p.layoutSegmentos ?? null,
    layout_ajuste_manual: p.layoutAjusteManual ?? false,
    layout_modulo: p.layoutModulo ?? null,
    levantamento_telhado: p.levantamentoTelhado ?? null,
    itens: p.kitItens.map((i) => ({
      produto_id: i.produtoId ?? null,
      kit_id: i.kitId ?? null,
      descricao: i.descricao,
      qtd: i.qtd,
      valor_unit: i.valorUnit,
      // Componentes vão aninhados; a rota é que os grava apontando para o pai
      // e com valor_unit 0 — o preço do kit está na linha de cima.
      //
      // O filtro não é defensivo à toa: componente sem produto_id é rejeitado
      // pelo zod da rota (lá o campo é obrigatório, porque é dele que a baixa
      // de estoque da obra depende), e o erro apareceria como "falha ao
      // salvar" genérica, depois de o PDF já ter sido gerado.
      componentes: (i.componentes ?? [])
        .filter((c) => !!c.produtoId)
        .map((c) => ({
          produto_id: c.produtoId,
          descricao: c.descricao,
          qtd: c.qtd,
        })),
    })),
    valor_total_ajustado: p.valorTotalAjustado ?? null,
  };
}

/* =========================================================== CONTRATO === */

export function paraContrato(linha: any): Contrato {
  return {
    id: linha.id,
    numero: linha.numero,
    leadId: linha.lead_id ?? '',
    clienteNome: linha.cliente_nome,
    cpfCnpj: txt(linha.cpf_cnpj),
    rgInscricao: txt(linha.rg_inscricao),
    endereco: txt(linha.endereco),
    cep: txt(linha.cep),
    telefone: txt(linha.telefone),
    potenciaKwp: num(linha.potencia_kwp),
    modulosQtd: num(linha.modulos_qtd),
    moduloModelo: txt(linha.modulo_modelo),
    inversorModelo: txt(linha.inversor_modelo),
    estrutura: txt(linha.estrutura),
    prazoExecucao: txt(linha.prazo_execucao),
    localInstalacao: txt(linha.local_instalacao),
    valorTotal: num(linha.valor_total),
    formaPagamento: txt(linha.forma_pagamento),
    entrada: txt(linha.entrada),
    parcelasInfo: txt(linha.parcelas_info),
    bancoAgente: txt(linha.banco_agente),
    primeiroVencimento: paraDataBR(linha.primeiro_vencimento),
    multaAtraso: txt(linha.multa_atraso),
    foroEleito: txt(linha.foro_eleito),
    garantias: {
      modulos: txt(linha.garantia_modulos),
      inversores: txt(linha.garantia_inversores),
      instalacao: txt(linha.garantia_instalacao),
      homologacao: txt(linha.garantia_homologacao),
    },
    responsavelTecnico: txt(linha.responsavel_tecnico),
    crea: txt(linha.crea),
    clausulas: (linha.clausulas ?? []).map((c: any) => c.titulo),
    status: linha.status === 'cancelado' ? 'aguardando' : linha.status,
    dataEmissao: paraDataBR(linha.data_emissao),
    dataAssinatura: paraDataBR(linha.data_assinatura),
    situacaoPagamento: linha.situacao_pagamento ?? null,
    propostaId: linha.proposta_id ?? '',
    // jsonb já vem em camelCase (é gravado assim pelo deContrato).
    modeloVersao: linha.modelo_versao ?? null,
    contratada: linha.contratada ?? null,
    termos: linha.termos ?? null,
  };
}

export function deContrato(c: Contrato): Record<string, unknown> {
  return {
    lead_id: c.leadId || null,
    // Sem isto todo contrato gerado a partir de proposta perdia o vínculo.
    proposta_id: c.propostaId || null,
    modelo_versao: c.modeloVersao ?? null,
    contratada: c.contratada ?? null,
    termos: c.termos ?? null,
    cliente_nome: c.clienteNome,
    cpf_cnpj: c.cpfCnpj,
    rg_inscricao: c.rgInscricao || null,
    endereco: c.endereco,
    cep: c.cep || null,
    telefone: c.telefone || null,
    potencia_kwp: c.potenciaKwp,
    modulos_qtd: c.modulosQtd,
    modulo_modelo: c.moduloModelo || null,
    inversor_modelo: c.inversorModelo || null,
    estrutura: c.estrutura || null,
    prazo_execucao: c.prazoExecucao || null,
    local_instalacao: c.localInstalacao || null,
    valor_total: c.valorTotal,
    forma_pagamento: c.formaPagamento || null,
    entrada: c.entrada || null,
    parcelas_info: c.parcelasInfo || null,
    banco_agente: c.bancoAgente || null,
    primeiro_vencimento: paraDataISO(c.primeiroVencimento),
    multa_atraso: c.multaAtraso || null,
    foro_eleito: c.foroEleito || null,
    garantia_modulos: c.garantias?.modulos || null,
    garantia_inversores: c.garantias?.inversores || null,
    garantia_instalacao: c.garantias?.instalacao || null,
    garantia_homologacao: c.garantias?.homologacao || null,
    responsavel_tecnico: c.responsavelTecnico || null,
    crea: c.crea || null,
    clausulas: c.clausulas ?? [],
  };
}

/* ======================================================== PROCURAÇÕES === */

export function paraProcuracao(linha: any): Procuracao {
  return {
    id: linha.id,
    numero: linha.numero,
    leadId: linha.lead_id ?? '',
    contratoId: linha.contrato_id ?? '',
    contratoNumero: txt(linha.contrato_numero),
    modeloVersao: num(linha.modelo_versao) || 1,
    clienteNome: txt(linha.cliente_nome),
    cpfCnpj: txt(linha.cpf_cnpj),
    rgInscricao: txt(linha.rg_inscricao),
    endereco: txt(linha.endereco),
    cep: txt(linha.cep),
    telefone: txt(linha.telefone),
    // jsonb já vem em camelCase (é gravado assim pelo deProcuracao). Campo que
    // faltar é completado por prepararProcuracao/rascunhoDeProcuracao.
    outorgados: Array.isArray(linha.outorgados) ? linha.outorgados : [],
    termos: linha.termos ?? {},
    status: linha.status === 'assinada' ? 'assinada' : 'aguardando',
    dataEmissao: paraDataBR(linha.data_emissao),
    dataAssinatura: paraDataBR(linha.data_assinatura),
  };
}

export function deProcuracao(p: Procuracao): Record<string, unknown> {
  return {
    contrato_id: p.contratoId || null,
    lead_id: p.leadId || null,
    modelo_versao: p.modeloVersao,
    cliente_nome: p.clienteNome,
    cpf_cnpj: p.cpfCnpj,
    rg_inscricao: p.rgInscricao || null,
    endereco: p.endereco,
    cep: p.cep || null,
    telefone: p.telefone || null,
    outorgados: p.outorgados,
    termos: p.termos,
  };
}

/* ========================================================= FINANCEIRO === */

export function paraBoleto(linha: any): Boleto {
  return {
    id: linha.id,
    numeroDocumento: txt(linha.numero_documento),
    linhaDigitavel: txt(linha.linha_digitavel),
    nossoNumero: linha.nosso_numero ?? undefined,
    pixQrcode: linha.pix_qrcode ?? undefined,
    codigoBarraNumerico: linha.codigo_barra_numerico ?? undefined,
    clienteNome: linha.cliente_nome,
    cpfCnpj: linha.cpf_cnpj ?? undefined,
    valor: num(linha.valor),
    parcela: txt(linha.parcela_label),
    vencimento: paraDataBR(linha.vencimento),
    situacao: linha.situacao === 'cancelado' ? 'em_aberto' : linha.situacao,
    tipo: linha.tipo === 'a_receber' ? 'A receber' : 'A pagar',
    categoria: txt(linha.categoria),
    obraRef: linha.obra_ref ?? undefined,
    dataPagamento: linha.data_pagamento ? paraDataBR(linha.data_pagamento) : undefined,
    contratoId: linha.contrato_id ?? undefined,
  };
}

export function deBoleto(b: Boleto): Record<string, unknown> {
  return {
    numero_documento: b.numeroDocumento || null,
    linha_digitavel: b.linhaDigitavel || null,
    cliente_nome: b.clienteNome,
    cpf_cnpj: b.cpfCnpj || null,
    valor: b.valor,
    parcela_label: b.parcela || null,
    vencimento: paraDataISO(b.vencimento),
    tipo: b.tipo === 'A receber' ? 'a_receber' : 'a_pagar',
    categoria: b.categoria || null,
    contrato_id: b.contratoId || null,
  };
}

export function paraLancamento(linha: any): LancamentoFinanceiro {
  return {
    id: linha.id,
    data: paraDataBR(linha.data),
    descricao: linha.descricao,
    categoria: txt(linha.categoria),
    obraRef: linha.obra_ref ?? '–',
    // O front espera despesa negativa; o banco guarda sempre positivo.
    valor: num(linha.valor_com_sinal ?? linha.valor),
    tipo: linha.tipo,
  };
}

export function deLancamento(l: LancamentoFinanceiro): Record<string, unknown> {
  return {
    data: paraDataISO(l.data) ?? new Date().toISOString().slice(0, 10),
    descricao: l.descricao,
    categoria: l.categoria || null,
    tipo: l.tipo,
    valor: Math.abs(l.valor),
  };
}

/* ========================================================= AGENDAMENTO === */

export function paraAgendamento(linha: any): Agendamento {
  return {
    id: linha.id,
    leadId: linha.lead_id ?? '',
    leadNome: linha.lead_nome,
    tipo: linha.tipo,
    titulo: linha.titulo,
    data: txt(linha.data),
    horarioInicio: paraHoraCurta(linha.horario_inicio),
    horarioFim: paraHoraCurta(linha.horario_fim),
    endereco: txt(linha.endereco),
    cidade: txt(linha.cidade),
    responsavel: txt(linha.responsavel),
    status: linha.status,
    observacoes: linha.observacoes ?? undefined,
    dataCriacao: linha.criado_em ? paraDataBR(linha.criado_em) : undefined,
  };
}

export function deAgendamento(a: Agendamento): Record<string, unknown> {
  return {
    lead_id: a.leadId || null,
    lead_nome: a.leadNome,
    tipo: a.tipo,
    titulo: a.titulo,
    data: a.data,
    horario_inicio: a.horarioInicio,
    horario_fim: a.horarioFim,
    endereco: a.endereco || null,
    cidade: a.cidade || null,
    responsavel: a.responsavel || null,
    status: a.status,
    observacoes: a.observacoes ?? null,
  };
}

/* =============================================================== OBRA === */

export function paraObra(linha: any): Obra {
  const h = linha.homologacao ?? {};
  return {
    id: linha.id,
    numero: linha.numero,
    contratoId: linha.contrato_id ?? undefined,
    leadId: linha.lead_id ?? undefined,
    propostaId: linha.proposta_id ?? undefined,
    clienteNome: linha.cliente_nome,
    cidade: txt(linha.cidade),
    endereco: txt(linha.endereco),
    concessionaria: txt(linha.concessionaria),
    potenciaKwp: num(linha.potencia_kwp),
    modulosQtd: num(linha.modulos_qtd),
    moduloModelo: txt(linha.modulo_modelo),
    inversorModelo: txt(linha.inversor_modelo),
    responsavelTecnico: txt(linha.responsavel_tecnico),
    equipeInstalacao: txt(linha.equipe_instalacao),
    etapa: linha.etapa,
    status: linha.status,
    valorObra: num(linha.valor_obra),
    dataInicio: txt(linha.data_inicio),
    previsaoConclusao: txt(linha.previsao_conclusao),
    dataConclusao: linha.data_conclusao ?? undefined,
    homologacao: {
      solicitacaoAcesso: !!h.solicitacao_acesso,
      parecerAcesso: !!h.parecer_acesso,
      vistoriaAgendada: !!h.vistoria_agendada,
      vistoriaAprovada: !!h.vistoria_aprovada,
      trocaMedidor: !!h.troca_medidor,
      relatorioConexao: !!h.relatorio_conexao,
    },
    kitItens: (linha.kit ?? []).map(paraPropostaItem),
    estoqueBaixado: !!linha.estoque_baixado,
    observacoes: linha.observacoes ?? undefined,
    historico: (linha.historico ?? []).map(paraHistorico),
  };
}

export function deObra(o: Obra): Record<string, unknown> {
  return {
    contrato_id: o.contratoId || null,
    lead_id: o.leadId || null,
    proposta_id: o.propostaId || null,
    cliente_nome: o.clienteNome,
    cidade: o.cidade || null,
    endereco: o.endereco || null,
    concessionaria: o.concessionaria || null,
    potencia_kwp: o.potenciaKwp,
    modulos_qtd: o.modulosQtd,
    modulo_modelo: o.moduloModelo || null,
    inversor_modelo: o.inversorModelo || null,
    responsavel_tecnico: o.responsavelTecnico || null,
    equipe_instalacao: o.equipeInstalacao || null,
    etapa: o.etapa,
    valor_obra: o.valorObra,
    data_inicio: o.dataInicio || null,
    previsao_conclusao: o.previsaoConclusao || null,
    observacoes: o.observacoes ?? null,
    kit: (o.kitItens ?? []).map((i) => ({
      produto_id: i.produtoId ?? null,
      descricao: i.descricao,
      qtd: i.qtd,
      valor_unit: i.valorUnit,
    })),
    // Pede ao servidor para baixar o kit na mesma transação da criação.
    // Sem isso a obra teria de existir primeiro, e uma falha no meio deixaria
    // estoque consumido sem obra (ou obra sem baixa).
    baixar_estoque: o.estoqueBaixado === true,
  };
}

/** Checklist do front -> corpo do PATCH /obras/:id/homologacao. */
export function deHomologacao(h: Obra['homologacao']): Record<string, unknown> {
  return {
    solicitacao_acesso: h.solicitacaoAcesso,
    parecer_acesso: h.parecerAcesso,
    vistoria_agendada: h.vistoriaAgendada,
    vistoria_aprovada: h.vistoriaAprovada,
    troca_medidor: h.trocaMedidor,
    relatorio_conexao: h.relatorioConexao,
  };
}

/* ========================================================== AUDITORIA === */

export function paraAuditEntry(linha: any): AuditEntry {
  return {
    id: String(linha.id),
    timestamp: linha.ocorrido_em,
    usuario: linha.usuario_nome,
    usuarioId: linha.usuario_id ?? undefined,
    acao: linha.acao,
    entidade: linha.entidade,
    entidadeId: linha.entidade_id ?? undefined,
    alvo: linha.alvo,
    detalhes: linha.detalhes ?? undefined,
  };
}
