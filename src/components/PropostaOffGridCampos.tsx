import { useEffect, useRef, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { listarAparelhos, type Aparelho } from '../services/aparelhos';
import { MAX_CARGAS_OFF_GRID, TENSAO_PADRAO_CARGA_OFF_GRID, type CargaOffGrid, type EntradasOffGridProposta } from '../utils/offGrid';
import { CatalogoAparelhosAutocomplete } from './CatalogoAparelhosAutocomplete';
import { ModalCabecalho } from './comuns/ModalCabecalho';

const classeCampo = 'w-full min-w-0 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#004276] focus:outline-none';
const classeBotao = 'inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold disabled:opacity-50';

const CAMPOS_CARGA = [
  { chave: 'tensaoV', rotulo: 'Tensão (V)', step: 'any', min: 0 },
  { chave: 'potenciaW', rotulo: 'Potência (W)', step: 'any', min: 0 },
  { chave: 'quantidade', rotulo: 'Quantidade', step: 1, min: 0 },
  { chave: 'horasDia', rotulo: 'Horas de uso por dia', step: 'any', min: 0, max: 24 },
] as const;

const PARAMETROS: [keyof EntradasOffGridProposta['config'], string][] = [
  ['eficienciaInversor', 'Eficiência do inversor (%)'],
  ['profundidadeDescarga', 'Profundidade de descarga (%)'],
  ['eficienciaCarga', 'Eficiência de carga (%)'],
  ['tensaoBateria', 'Tensão da bateria (V)'],
  ['capacidadeBateriaAh', 'Capacidade da bateria (Ah)'],
  ['fatorDias', 'Fator de dias'],
];

function ModalEquipamentoOffGrid({ onAdicionar, onFechar }: {
  onAdicionar: (aparelho?: Aparelho) => void;
  onFechar: () => void;
}) {
  const dialogo = useRef<HTMLDialogElement>(null);
  const [catalogo, setCatalogo] = useState<Aparelho[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState('');

  useEffect(() => {
    const elemento = dialogo.current;
    if (!elemento) return;
    elemento.showModal();
    elemento.querySelector<HTMLInputElement>('input')?.focus();
    let ativo = true;
    listarAparelhos()
      .then(aparelhos => { if (ativo) setCatalogo(aparelhos); })
      .catch(() => { if (ativo) setErro('Não foi possível carregar o catálogo de aparelhos.'); })
      .finally(() => { if (ativo) setCarregando(false); });
    return () => {
      ativo = false;
      elemento.close();
    };
  }, []);

  return (
    <dialog ref={dialogo} aria-label="Adicionar equipamento" aria-modal="true"
      className="m-auto w-[calc(100%-2rem)] max-w-lg overflow-auto rounded-2xl bg-white p-0 shadow-xl backdrop:bg-slate-950/55"
      onCancel={e => { e.preventDefault(); onFechar(); }}>
      <ModalCabecalho icone={Plus} titulo="Adicionar equipamento" onFechar={onFechar} />
      <div className="space-y-3 p-4">
        <CatalogoAparelhosAutocomplete catalogo={catalogo} carregando={carregando} catalogoErro={erro}
          resultadosEmFluxo onAdicionar={onAdicionar} />
        <button type="button" className={classeBotao + ' border border-slate-200 text-[#004276] hover:bg-blue-50'}
          onClick={() => onAdicionar()}>
          Adicionar manualmente
        </button>
      </div>
    </dialog>
  );
}

export function PropostaOffGridCampos({
  dados, onChange, onAplicar, erro, impedimentoAplicar, onCadastrar, impedimentoCadastro, cadastrando,
}: {
  dados: EntradasOffGridProposta;
  onChange: (dados: EntradasOffGridProposta) => void;
  onAplicar: () => void;
  erro?: string;
  impedimentoAplicar?: string;
  onCadastrar?: (titulo: string) => void;
  impedimentoCadastro?: string;
  cadastrando?: boolean;
}) {
  const [modalAberto, setModalAberto] = useState(false);
  const [titulo, setTitulo] = useState('');
  const { equipamentos, config } = dados;
  const alterarCarga = (id: string, patch: Partial<CargaOffGrid>) =>
    onChange({ ...dados, equipamentos: equipamentos.map(carga => carga.id === id ? { ...carga, ...patch } : carga) });
  const adicionarEquipamento = (aparelho?: Aparelho) => {
    onChange({
      ...dados,
      equipamentos: [...equipamentos, {
        id: crypto.randomUUID(),
        nome: aparelho?.nome ?? '',
        tensaoV: TENSAO_PADRAO_CARGA_OFF_GRID,
        potenciaW: aparelho?.potenciaW ?? 0,
        quantidade: 1,
        horasDia: 0,
      }],
    });
    setModalAberto(false);
  };

  return (
    <div className="space-y-3">
      <section className="space-y-2 rounded-xl border border-slate-200 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-sm font-bold text-slate-800">Cargas Críticas</h4>
          <button type="button" className={classeBotao + ' bg-blue-50 text-[#004276] hover:bg-blue-100'}
            disabled={equipamentos.length >= MAX_CARGAS_OFF_GRID}
            aria-haspopup="dialog" onClick={() => setModalAberto(true)}>
            <Plus className="size-3.5" aria-hidden="true" /> Adicionar equipamento
          </button>
        </div>
        {equipamentos.length > 0 && (
          <p className="text-xs text-slate-600">Informe a potência, a quantidade e quantas horas por dia cada equipamento fica ligado.</p>
        )}
        <div className="@container" role="region" aria-label="Grade de equipamentos">
          <table className="block w-full text-left text-xs @min-[39rem]:table">
            <thead className="hidden bg-slate-50 text-slate-700 @min-[39rem]:table-header-group">
              <tr>
                <th scope="col" className="px-2 py-2">Equipamento</th>
                {CAMPOS_CARGA.map(({ chave, rotulo }) => <th key={chave} scope="col" className="whitespace-nowrap px-2 py-2">{rotulo}</th>)}
                <th scope="col"><span className="sr-only">Remover</span></th>
              </tr>
            </thead>
            <tbody className="block @min-[39rem]:table-row-group">
              {equipamentos.map((carga, i) => (
                <tr key={carga.id} className="grid grid-cols-2 gap-x-2.5 border-t border-slate-100 py-2 @min-[39rem]:table-row">
                  <td className="col-span-2 min-w-0 px-1 py-1.5 @min-[39rem]:min-w-36">
                    <span className="mb-1 block font-semibold @min-[39rem]:hidden" aria-hidden="true">Equipamento</span>
                    <input className={classeCampo} aria-label={`Equipamento ${i + 1}`} maxLength={160}
                      value={carga.nome} onChange={e => alterarCarga(carga.id, { nome: e.target.value })} />
                  </td>
                  {CAMPOS_CARGA.map(({ chave, rotulo, ...limites }) => (
                    <td key={chave} className="min-w-0 px-1 py-1.5 @min-[39rem]:w-24">
                      <span className="mb-1 block font-semibold @min-[39rem]:hidden" aria-hidden="true">{rotulo}</span>
                      <input className={classeCampo} type="number" {...limites} aria-label={`${rotulo} do equipamento ${i + 1}`}
                        value={chave === 'horasDia' && carga.horasDia === 0 ? '' : carga[chave] ?? ''}
                        placeholder={chave === 'horasDia' ? 'Ex.: 5' : undefined}
                        onBlur={chave === 'tensaoV' && carga.tensaoV === undefined
                          ? () => alterarCarga(carga.id, { tensaoV: TENSAO_PADRAO_CARGA_OFF_GRID }) : undefined}
                        onChange={e => alterarCarga(carga.id, {
                          [chave]: e.target.value === '' && chave === 'tensaoV' ? undefined : Number(e.target.value),
                        })} />
                    </td>
                  ))}
                  <td className="col-span-2 px-1.5 text-right">
                    <button type="button" className="rounded-lg p-2 text-rose-700 hover:bg-rose-50"
                      aria-label={`Remover equipamento ${i + 1}`}
                      onClick={() => onChange({ ...dados, equipamentos: equipamentos.filter(item => item.id !== carga.id) })}>
                      <Trash2 className="size-3.5" aria-hidden="true" />
                    </button>
                  </td>
                </tr>
              ))}
              {equipamentos.length === 0 && (
                <tr><td colSpan={6} className="px-2 py-3 text-slate-600">Nenhum equipamento adicionado.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="space-y-2.5 rounded-xl border border-slate-200 p-3">
        <h4 className="text-sm font-bold text-slate-800">Parâmetros Técnicos</h4>
        <div className="grid grid-cols-1 gap-2 @min-[22rem]:grid-cols-2 @min-[38rem]:grid-cols-3">
          {PARAMETROS.map(([chave, rotulo]) => (
            <label key={chave} className="space-y-1 text-xs font-medium text-slate-700">
              <span className="block">{rotulo}</span>
              <input className={classeCampo} type="number" min={0} step="any" value={config[chave]}
                onChange={e => onChange({ ...dados, config: { ...config, [chave]: Number(e.target.value) } })} />
            </label>
          ))}
        </div>
        <p className="text-xs text-slate-600">HSP, potência do módulo e perdas vêm de Dimensionamento do sistema.</p>
      </section>

      {erro && <p role="alert" className="text-xs font-semibold text-rose-700">{erro}</p>}
      {impedimentoAplicar && <p className="text-xs text-slate-600">{impedimentoAplicar}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={classeBotao + ' bg-[#004276] text-white enabled:hover:bg-[#003159]'}
          disabled={Boolean(erro || impedimentoAplicar)} onClick={onAplicar}>
          Aplicar às premissas da proposta
        </button>
        <p className="text-xs text-slate-600">Substitui o histórico de consumo pelo consumo das cargas críticas.</p>
      </div>
      {onCadastrar && (
        <details className="rounded-xl border border-slate-200 p-3">
          <summary className="cursor-pointer text-xs font-bold text-[#004276]">Cadastrar no catálogo off-grid</summary>
          <div className="mt-2 space-y-2">
            <label className="block space-y-1 text-xs font-medium text-slate-700">
              <span className="block">Título do dimensionamento</span>
              <input className={classeCampo} value={titulo} maxLength={200} onChange={e => setTitulo(e.target.value)} />
            </label>
            {impedimentoCadastro && <p className="text-xs text-slate-600">{impedimentoCadastro}</p>}
            <button type="button" className={classeBotao + ' bg-blue-50 text-[#004276] enabled:hover:bg-blue-100'}
              disabled={cadastrando || !titulo.trim() || Boolean(impedimentoCadastro)}
              onClick={() => onCadastrar(titulo.trim())}>
              {cadastrando ? 'Cadastrando…' : 'Salvar no catálogo'}
            </button>
          </div>
        </details>
      )}
      {modalAberto && <ModalEquipamentoOffGrid onAdicionar={adicionarEquipamento} onFechar={() => setModalAberto(false)} />}
    </div>
  );
}
