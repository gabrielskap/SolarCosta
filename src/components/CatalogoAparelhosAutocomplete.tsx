import { useId, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, Loader2, Search, X } from 'lucide-react';
import type { Aparelho } from '../services/aparelhos';

const normalizar = (valor: string) => valor.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Componente de Autocomplete do Catálogo de Aparelhos */
export function CatalogoAparelhosAutocomplete({
  catalogo,
  carregando,
  catalogoErro,
  onAdicionar,
  resultadosEmFluxo = false,
}: {
  catalogo: Aparelho[];
  carregando: boolean;
  catalogoErro: string;
  onAdicionar: (aparelho: Aparelho) => void;
  resultadosEmFluxo?: boolean;
}) {
  const [aberto, setAberto] = useState(false);
  const [busca, setBusca] = useState('');
  const [ativo, setAtivo] = useState(-1);
  const listaId = useId();

  const filtrados = useMemo(() => {
    if (!busca.trim()) return catalogo.slice(0, 30);
    const termo = normalizar(busca.trim());
    return catalogo.filter((a) => normalizar(`${a.ambiente} ${a.nome}`).includes(termo)).slice(0, 40);
  }, [catalogo, busca]);

  const selecionar = (aparelho: Aparelho) => {
    onAdicionar(aparelho);
    setBusca('');
    setAberto(false);
    setAtivo(-1);
  };

  return (
    <div
      className="relative w-full"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) {
          setAberto(false);
        }
      }}
    >
      <div className="relative">
        <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
        <input
          type="search"
          role="combobox"
          aria-label="Buscar aparelho no catálogo"
          aria-expanded={aberto}
          aria-controls={aberto && !carregando && !catalogoErro && filtrados.length ? listaId : undefined}
          aria-autocomplete="list"
          aria-activedescendant={aberto && filtrados[ativo] ? listaId + "-" + ativo : undefined}
          autoComplete="off"
          className="w-full text-xs border border-slate-200 rounded-lg pl-8 pr-16 py-1.5 bg-white focus:outline-none focus:ring-1 focus:ring-[#004276] focus:border-[#004276] placeholder:text-slate-400"
          placeholder="Buscar no catálogo e adicionar aparelho..."
          value={busca}
          onFocus={() => setAberto(true)}
          onClick={() => setAberto(true)}
          onChange={(e) => {
            setBusca(e.target.value);
            setAberto(true);
            setAtivo(-1);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setAberto(true);
              setAtivo((i) => Math.min(i + 1, filtrados.length - 1));
            }
            if (e.key === 'ArrowUp') {
              e.preventDefault();
              setAtivo((i) => Math.max(i - 1, 0));
            }
            if (e.key === 'Enter' && aberto && filtrados[ativo]) {
              e.preventDefault();
              selecionar(filtrados[ativo]);
            }
            if (e.key === 'Escape' && aberto) {
              e.preventDefault();
              setAberto(false);
            }
          }}
        />

        <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1">
          {busca && (
            <button
              type="button"
              aria-label="Limpar busca"
              className="text-slate-400 hover:text-slate-600 p-0.5"
              onClick={() => {
                setBusca('');
                setAberto(false);
              }}
            >
              <X className="w-3 h-3" />
            </button>
          )}
          <button
            type="button"
            aria-label="Mostrar ou ocultar aparelhos"
            className="text-slate-400 hover:text-slate-600 p-0.5"
            onClick={() => setAberto((prev) => !prev)}
          >
            <ChevronDown className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {aberto && (
        <div className={`${resultadosEmFluxo ? "" : "absolute z-20 shadow-lg"} mt-1 w-full rounded-lg border border-slate-200 bg-white max-h-60 overflow-y-auto`}>
          {carregando ? (
            <div className="p-3 text-xs text-slate-500 flex items-center gap-2">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#004276]" />
              <span>Carregando catálogo de aparelhos...</span>
            </div>
          ) : catalogoErro ? (
            <div className="p-3 text-xs text-red-600">{catalogoErro}</div>
          ) : !filtrados.length ? (
            <div className="p-3 text-xs text-slate-500 text-center space-y-1">
              <p>Nenhum aparelho encontrado para "{busca}".</p>
              <p className="text-[10px] text-slate-400">
                Cadastre em{' '}
                <Link className="underline text-sky-700" to="/sistema/parametros/aparelhos">
                  Parâmetros → Aparelhos
                </Link>
                .
              </p>
            </div>
          ) : (
            <ul id={listaId} role="listbox" aria-label="Aparelhos cadastrados" className="divide-y divide-slate-100">
              <li className="px-2.5 py-1 text-[10px] font-bold text-slate-400 uppercase tracking-wider bg-slate-50">
                {busca.trim() ? `Resultados da busca (${filtrados.length})` : `Aparelhos disponíveis (${catalogo.length})`}
              </li>
              {filtrados.map((item, i) => (
                <li key={item.id}>
                  <button
                    type="button"
                    role="option"
                    id={listaId + "-" + i}
                    tabIndex={-1}
                    aria-selected={ativo === i}
                    className={`w-full text-left px-2.5 py-1.5 flex items-center justify-between text-xs hover:bg-sky-50 transition ${
                      ativo === i ? 'bg-sky-50' : ''
                    }`}
                    onMouseDown={(e) => e.preventDefault()}
                    onMouseEnter={() => setAtivo(i)}
                    onClick={() => selecionar(item)}
                  >
                    <div className="flex items-center gap-2 truncate">
                      {item.ambiente && (
                        <span className="text-[10px] font-medium text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded shrink-0">
                          {item.ambiente}
                        </span>
                      )}
                      <span className="font-medium text-slate-800 truncate">{item.nome}</span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0 ml-2">
                      <span className="font-mono font-semibold text-[#004276] text-xs">
                        {item.potenciaW} W
                      </span>
                      <span className="text-[10px] text-sky-700 font-semibold bg-sky-50 hover:bg-sky-100 px-1.5 py-0.5 rounded border border-sky-200">
                        + Incluir
                      </span>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
