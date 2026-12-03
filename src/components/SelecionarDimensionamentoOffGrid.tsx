import { useEffect, useRef, useState } from 'react';
import { Plus } from 'lucide-react';
import { abrirSimulacaoOffGrid, listarSimulacoesOffGrid, type ResumoOffGrid, type SimulacaoOffGrid } from '../services/offGrid';

export function SelecionarDimensionamentoOffGrid({ onNovo, onSelecionar, onCancelar }: {
  onNovo: () => void;
  onSelecionar: (simulacao: SimulacaoOffGrid) => void;
  onCancelar?: () => void;
}) {
  const [simulacoes, setSimulacoes] = useState<ResumoOffGrid[]>();
  const [selecionada, setSelecionada] = useState('');
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState('');
  const montado = useRef(false);

  useEffect(() => {
    montado.current = true;
    return () => { montado.current = false; };
  }, []);

  const carregarLista = async () => {
    setCarregando(true);
    setErro('');
    try {
      const lista = await listarSimulacoesOffGrid();
      if (montado.current) {
        setSimulacoes(lista);
        setSelecionada('');
      }
    } catch {
      if (montado.current) setErro('Não foi possível carregar os dimensionamentos cadastrados.');
    } finally {
      if (montado.current) setCarregando(false);
    }
  };

  const carregarSelecionada = async () => {
    setCarregando(true);
    setErro('');
    try {
      const simulacao = await abrirSimulacaoOffGrid(selecionada);
      if (!montado.current) return;
      const { irradiacaoSolar, potenciaModuloWp } = simulacao.dados.config;
      if (irradiacaoSolar > 24 || !Number.isInteger(potenciaModuloWp)) {
        setErro('O dimensionamento cadastrado precisa de HSP de até 24 h/dia e potência do módulo em Wp inteiros.');
        return;
      }
      onSelecionar(simulacao);
    } catch {
      if (montado.current) setErro('Não foi possível abrir o dimensionamento selecionado.');
    } finally {
      if (montado.current) setCarregando(false);
    }
  };

  return (
    <section aria-label="Escolher dimensionamento off-grid" className="space-y-2.5 rounded-xl border border-slate-200 p-3">
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={carregando} onClick={onNovo}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#004276] px-3 py-2 text-xs font-bold text-white disabled:opacity-50">
          <Plus className="size-3.5" aria-hidden="true" /> Cadastrar novo
        </button>
        <button type="button" disabled={carregando} onClick={() => void carregarLista()}
          className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-[#004276] hover:bg-blue-50 disabled:opacity-50">
          {simulacoes ? 'Atualizar cadastrados' : 'Selecionar cadastrado'}
        </button>
        {onCancelar && <button type="button" className="px-2 py-2 text-xs font-semibold text-slate-600" onClick={onCancelar}>Cancelar</button>}
      </div>
      {carregando && <p role="status" className="text-xs text-slate-600">Carregando dimensionamento off-grid…</p>}
      {erro && <p role="alert" className="text-xs text-rose-700">{erro}</p>}
      {simulacoes?.length === 0 && <p role="status" className="text-xs text-slate-600">Nenhum dimensionamento off-grid cadastrado.</p>}
      {Boolean(simulacoes?.length) && (
        <div className="flex flex-wrap gap-2">
          <select aria-label="Dimensionamento off-grid cadastrado" value={selecionada} disabled={carregando}
            className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
            onChange={e => setSelecionada(e.target.value)}>
            <option value="">Escolha um dimensionamento</option>
            {simulacoes?.map(simulacao => <option key={simulacao.id} value={simulacao.id}>{simulacao.titulo}</option>)}
          </select>
          <button type="button" disabled={!selecionada || carregando} onClick={() => void carregarSelecionada()}
            className="rounded-lg bg-blue-50 px-3 py-2 text-xs font-bold text-[#004276] hover:bg-blue-100 disabled:opacity-50">
            Usar dimensionamento
          </button>
          <p className="w-full text-xs text-slate-600">Ao usar um cadastrado, o HSP, a potência do módulo e as perdas são preenchidos em Dimensionamento do sistema.</p>
        </div>
      )}
    </section>
  );
}
