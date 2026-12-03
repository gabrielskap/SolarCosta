import React, { useCallback, useEffect, useId, useState } from 'react';
import { Sliders, Plus, Trash2, Download, AlertCircle, CheckCircle2, ShieldAlert, Info } from 'lucide-react';
import { entradaSolarZerada, type EntradaSolar, type CalculoSolar } from '../../server/src/domain/propostaSolar';
import { listarSimulacoesOffGrid, abrirSimulacaoOffGrid, type ResumoOffGrid, type SimulacaoOffGrid } from '../services/offGrid';
import { DicaProposta } from './DicaProposta';

const ABAS = [
  ['resultados', 'Resultados'],
  ['ucs', 'Consumo mensal'],
  ['hsp', 'HSP mensal'],
  ['parametros', 'Parâmetros'],
  ['conta', 'Conta e Fio B'],
  ['offgrid', 'Off-grid'],
] as const;
type AbaPremissas = typeof ABAS[number][0];

const MESES = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

export function PropostaPremissas({
  entrada,
  onChange,
  resultado,
  legado,
  confirmado,
  onConfirmar,
  anterior,
  dimensoesFixas = false,
  ativo,
  conta,
}: {
  entrada: EntradaSolar;
  onChange: (e: EntradaSolar) => void;
  resultado: CalculoSolar;
  legado: boolean;
  confirmado: boolean;
  onConfirmar: () => void;
  anterior?: { economiaMensal: number; potenciaKwp: number };
  dimensoesFixas?: boolean;
  ativo: boolean;
  conta: React.ReactNode;
}) {
  const idPremissas = useId();
  const [abaAtiva, setAbaAtiva] = useState<AbaPremissas>('resultados');
  const [simulacoes, setSimulacoes] = useState<ResumoOffGrid[]>([]);
  const [previa, setPrevia] = useState<SimulacaoOffGrid | null>(null);
  const [erro, setErro] = useState('');
  const [carregandoSimulacoes, setCarregandoSimulacoes] = useState(false);
  const [buscouSimulacoes, setBuscouSimulacoes] = useState(false);
  const carregarSimulacoes = useCallback(async () => {
    setErro('');
    setCarregandoSimulacoes(true);
    try { setSimulacoes(await listarSimulacoesOffGrid()); }
    catch { setErro('Não foi possível carregar as simulações. Tente atualizar a lista.'); }
    finally { setBuscouSimulacoes(true); setCarregandoSimulacoes(false); }
  }, []);
  useEffect(() => {
    if (ativo && abaAtiva === 'offgrid') void carregarSimulacoes();
  }, [ativo, abaAtiva, carregarSimulacoes]);

  const numero = (label: string, key: keyof EntradaSolar, unidade?: string, step = 'any') => (
    <div key={key}>
      <label htmlFor={`${idPremissas}-${key}`} className="block text-sm font-semibold text-slate-700 mb-1.5">
        {label} {unidade && <span className="text-slate-600 font-normal">({unidade})</span>}
      </label>
      <input
        id={`${idPremissas}-${key}`}
        aria-label={label}
        className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-semibold text-slate-800 focus:outline-none focus:border-[#004276]"
        type="number"
        min="0"
        step={step}
        value={(entrada[key] as number) ?? 0}
        disabled={dimensoesFixas && (key === 'larguraM' || key === 'alturaM')}
        title={dimensoesFixas && (key === 'larguraM' || key === 'alturaM') ? 'Altere as dimensões no levantamento do telhado.' : undefined}
        onChange={(ev) => onChange({ ...entrada, [key]: Number(ev.target.value) })}
      />
    </div>
  );

  const consumoImportado =
    previa?.dados.equipamentos.reduce((s, c) => s + (c.potenciaW * c.quantidade * c.horasDia) / 1000, 0) ?? 0;

  return (
    <section aria-labelledby={idPremissas + '-titulo'} className="@container min-w-0 space-y-2.5 border-t border-slate-200 pt-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id={idPremissas + '-titulo'} className="flex items-center gap-2 font-bold text-[#004276]">
          <Sliders className="size-4" aria-hidden="true" />
          Premissas do cálculo
          <DicaProposta assunto="a projeção" texto={'A projeção considera 25 anos, de ' + entrada.anoInicial + ' a ' + (entrada.anoInicial + 24) + '.'} />
        </h3>
        <div className="proposta-rotulo-dica proposta-modo !mb-0">
          <label htmlFor={idPremissas + '-modo'}>Modo</label>
          <DicaProposta assunto="o modo de cálculo" texto="Por demanda estima o sistema pelo consumo. Por equipamentos instalados usa os módulos registrados no kit." />
          <select id={idPremissas + '-modo'} aria-label="Modo de cálculo" className="w-full"
            value={entrada.modo} onChange={ev => onChange({ ...entrada, modo: ev.target.value as EntradaSolar['modo'] })}>
            <option value="tecnico">Equipamentos instalados</option>
            <option value="excel">Demanda de consumo</option>
          </select>
        </div>
      </div>

      {/* Alerta de legado */}
      {legado && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs space-y-2">
          <div className="flex items-center gap-1.5 text-amber-900 font-bold">
            <ShieldAlert className="w-4 h-4 text-amber-600" />
            <span>Proposta de versão anterior (legada)</span>
          </div>
          <p className="text-amber-800 leading-relaxed text-xs">
            Os resultados salvos serão preservados até que você confirme a revisão abaixo:
          </p>
          <div className="grid grid-cols-1 @min-[32rem]:grid-cols-2 gap-2 bg-amber-100/60 p-2.5 rounded-lg text-xs font-semibold text-amber-900">
            <div>Potência: {anterior?.potenciaKwp ?? 0} kWp → {resultado.potenciaKwp.toFixed(2)} kWp</div>
            <div>Economia: R$ {(anterior?.economiaMensal ?? 0).toFixed(2)} → R$ {resultado.economiaMensal.toFixed(2)}/mês</div>
          </div>
          <button
            type="button"
            disabled={confirmado}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 ${confirmado
                ? 'bg-emerald-100 text-emerald-800 border border-emerald-200 cursor-default'
                : 'bg-amber-600 hover:bg-amber-700 text-white shadow-xs'
              }`}
            onClick={onConfirmar}
          >
            {confirmado ? (
              <>
                <CheckCircle2 className="w-3.5 h-3.5" /> Revisão confirmada; use Salvar para aplicar
              </>
            ) : (
              'Confirmar revisão dos cálculos'
            )}
          </button>
        </div>
      )}

      <nav aria-label="Premissas do dimensionamento" className="proposta-abas-sistema">
        {ABAS.map(([chave, rotulo]) => (
          <button key={chave} type="button" aria-current={abaAtiva === chave ? 'true' : undefined}
            aria-controls={idPremissas + '-painel'} onClick={() => setAbaAtiva(chave)}>
            {rotulo}{chave === 'ucs' && entrada.ucs.length > 1 ? ' (' + entrada.ucs.length + ')' : ''}
          </button>
        ))}
      </nav>

      <div id={idPremissas + '-painel'} hidden={abaAtiva === 'resultados' && !resultado.completo}>
        {abaAtiva === 'conta' && conta}

        {/* Aba UCs */}
        {abaAtiva === 'ucs' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-1 text-xs font-semibold text-slate-700">
                Histórico mensal (kWh)
                <DicaProposta assunto="o consumo mensal" texto="Cada UC é uma unidade consumidora. Editar o consumo médio geral substitui o histórico por uma única UC com o mesmo valor nos 12 meses." />
              </div>
              <button
                type="button"
                className="px-2.5 py-1 text-xs font-bold text-[#004276] bg-blue-50 hover:bg-blue-100 rounded-lg flex items-center gap-1 transition"
                onClick={() =>
                  onChange({
                    ...entrada,
                    ucs: [...entrada.ucs, { ...entradaSolarZerada().ucs[0], nome: `UC ${entrada.ucs.length + 1}` }],
                  })
                }
              >
                <Plus className="w-3.5 h-3.5" /> Adicionar UC
              </button>
            </div>

            {entrada.ucs.map((uc, i) => (
              <div key={i} className="border border-slate-200 rounded-xl p-3 bg-slate-50/50 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    aria-label={`Nome UC ${i + 1}`}
                    className="px-2 py-1 bg-white border border-slate-200 rounded-lg text-xs font-bold text-slate-800 w-48 focus:outline-none focus:border-[#004276]"
                    value={uc.nome}
                    onChange={(ev) =>
                      onChange({
                        ...entrada,
                        ucs: entrada.ucs.map((u, j) => (j === i ? { ...u, nome: ev.target.value } : u)),
                      })
                    }
                  />
                  <div className="text-xs text-slate-500 font-medium ml-1">
                    Média:{' '}
                    <strong className="text-slate-800">
                      {Math.round(uc.meses.reduce((a, b) => a + b, 0) / 12)} kWh/mês
                    </strong>
                  </div>
                  {entrada.ucs.length > 1 && (
                    <button
                      type="button"
                      className="proposta-botao-icone ml-auto text-rose-700 hover:bg-rose-50 p-1 transition"
                      title="Remover UC"
                      onClick={() => onChange({ ...entrada, ucs: entrada.ucs.filter((_, j) => j !== i) })}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-3 @min-[20rem]:grid-cols-4 @min-[29rem]:grid-cols-6 @min-[54rem]:grid-cols-12 gap-1.5">
                  {MESES.map((m, j) => (
                    <div key={m} className="min-w-0 text-center">
                      <span className="block text-xs font-bold text-slate-600 uppercase">{m}</span>
                      <input
                        aria-label={`${uc.nome} ${m}`}
                        className="proposta-mes w-full text-center text-xs font-bold text-slate-800 focus:outline-none"
                        type="number"
                        min="0"
                        value={uc.meses[j]}
                        onChange={(ev) =>
                          onChange({
                            ...entrada,
                            ucs: entrada.ucs.map((u, k) =>
                              k === i
                                ? { ...u, meses: u.meses.map((v, n) => (n === j ? Number(ev.target.value) : v)) }
                                : u,
                            ),
                          })
                        }
                      />
                    </div>
                  ))}
                </div>

                <div className="grid grid-cols-1 @min-[32rem]:grid-cols-2 gap-2 pt-1 border-t border-slate-200/60">
                  {(['adicionalKwh', 'disponibilidadeKwh'] as const).map((k) => (
                    <label key={k} className="flex items-center justify-between text-xs text-slate-600">
                      <span>{k === 'adicionalKwh' ? 'Adicional (kWh/mês)' : 'Disponibilidade (kWh/mês)'}</span>
                      <input
                        className="w-24 px-2 py-1 bg-white border border-slate-200 rounded-md text-xs font-semibold text-right"
                        type="number"
                        min="0"
                        value={uc[k]}
                        onChange={(ev) =>
                          onChange({
                            ...entrada,
                            ucs: entrada.ucs.map((u, j) => (j === i ? { ...u, [k]: Number(ev.target.value) } : u)),
                          })
                        }
                      />
                    </label>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Aba HSP */}
        {abaAtiva === 'hsp' && (
          <div className="space-y-3">
            <div className="flex items-center gap-1 text-xs font-semibold text-slate-700">
              Horas de sol pleno por mês (h/dia)
              <DicaProposta assunto="o HSP mensal" texto="Editar o HSP médio aplica o mesmo valor aos 12 meses. Use os valores de irradiação da região para ajustar cada mês." />
            </div>
            <div className="grid grid-cols-3 @min-[20rem]:grid-cols-4 @min-[29rem]:grid-cols-6 @min-[54rem]:grid-cols-12 gap-1.5">
              {MESES.map((m, j) => (
                <div key={m} className="min-w-0 text-center">
                  <span className="block text-xs font-bold text-slate-600 uppercase">{m}</span>
                  <input
                    aria-label={`HSP ${m}`}
                    className="proposta-mes w-full text-center text-xs font-bold text-slate-800 bg-white border border-slate-200 rounded mt-1 p-1 focus:outline-none focus:border-[#004276]"
                    type="number"
                    min="0"
                    step="0.01"
                    value={entrada.hspMensal[j]}
                    onChange={(ev) =>
                      onChange({
                        ...entrada,
                        hspMensal: entrada.hspMensal.map((v, n) => (n === j ? Number(ev.target.value) : v)),
                      })
                    }
                  />
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Aba Parâmetros Técnicos & Financeiros */}
        {abaAtiva === 'parametros' && (
          <div className="space-y-3">
            <div className="grid grid-cols-1 gap-2.5 @min-[24rem]:grid-cols-2 @min-[42rem]:grid-cols-3">
              {numero('Largura do módulo', 'larguraM', 'm', '0.01')}
              {numero('Altura do módulo', 'alturaM', 'm', '0.01')}
              {numero('Potência nominal inversor', 'inversorKw', 'kW', '0.1')}
              {numero('Oversizing', 'oversizingPct', '%', '0.5')}
              {numero('Reajuste tarifa', 'reajustePct', '% a.a.', '0.1')}
              {numero('Degradação 1ª transição', 'degradacaoInicialPct', '%', '0.1')}
              {numero('Degradação demais anos', 'degradacaoAnualPct', '% a.a.', '0.05')}
              {numero('Manutenção anual', 'manutencaoAnual', 'R$', '10')}
              {numero('Reajuste manutenção', 'reajusteManutencaoPct', '% a.a.', '0.1')}
              {numero('Ano troca inversor', 'trocaInversorAno', '1–25; 0=desat.', '1')}
              {numero('Valor troca inversor', 'trocaInversorValor', 'R$', '100')}
              {numero('Poupança (comparativo)', 'poupancaMesPct', '% a.m.', '0.05')}
              {entrada.modo === 'excel' && numero('Geração inicial projeção', 'geracaoAnualExcel', 'kWh/ano', '10')}
            </div>
          </div>
        )}

        {/* Aba Off-Grid */}
        {abaAtiva === 'offgrid' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={carregandoSimulacoes}
                className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-lg text-xs flex items-center gap-1.5 transition"
                onClick={() => void carregarSimulacoes()}
              >
                <Download className="w-3.5 h-3.5" />
                {carregandoSimulacoes ? 'Carregando...' : 'Atualizar simulações'}
              </button>

              <a href="/sistema/dimensionamento-off-grid" target="_blank" rel="noopener noreferrer" className="text-xs font-semibold text-[#004276] underline">Criar dimensionamento off-grid</a>

              {simulacoes.length > 0 && (
                <select
                  aria-label="Simulação off-grid"
                  className="p-1.5 bg-white border border-slate-200 rounded-lg text-xs font-semibold text-slate-800"
                  defaultValue=""
                  onChange={async (ev) => {
                    if (!ev.target.value) return;
                    try {
                      setPrevia(await abrirSimulacaoOffGrid(ev.target.value));
                    } catch {
                      setErro('Não foi possível abrir a simulação.');
                    }
                  }}
                >
                  <option value="">Selecione uma simulação...</option>
                  {simulacoes.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.titulo}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {buscouSimulacoes && !carregandoSimulacoes && !erro && simulacoes.length === 0 && (
              <p role="status" className="rounded-lg border border-slate-200 bg-white p-3 text-xs text-slate-600">Nenhum dimensionamento off-grid salvo. Crie e salve um dimensionamento pelo link acima e depois clique em Atualizar simulações.</p>
            )}
            {previa && (
              <div className="border border-blue-200 bg-blue-50/60 rounded-xl p-3 text-xs space-y-2">
                <p className="font-bold text-[#004276]">
                  {previa.titulo}: {consumoImportado.toFixed(2)} kWh/dia → {(consumoImportado * 30).toFixed(2)} kWh/mês; HSP {previa.dados.config.irradiacaoSolar}; módulo {previa.dados.config.potenciaModuloWp} Wp; perdas {previa.dados.config.perdasSistema}%.
                </p>
                <p className="text-xs text-slate-600">
                  Aplicar substitui o histórico de UCs e o HSP mensal pelos dados desta simulação.
                </p>
                <button
                  type="button"
                  className="px-3 py-1.5 bg-[#004276] hover:bg-[#003159] text-white font-bold rounded-lg text-xs transition"
                  onClick={() => {
                    onChange({
                      ...entrada,
                      ucs: [
                        {
                          nome: 'UC importada',
                          meses: Array(12).fill(consumoImportado * 30),
                          adicionalKwh: 0,
                          disponibilidadeKwh: 0,
                        },
                      ],
                      hspMensal: Array(12).fill(previa.dados.config.irradiacaoSolar),
                      moduloWp: previa.dados.config.potenciaModuloWp,
                      perdasPct: previa.dados.config.perdasSistema,
                      origemOffGrid: {
                        id: previa.id,
                        titulo: previa.titulo,
                        importadoEm: new Date().toISOString(),
                      },
                    });
                    setPrevia(null);
                  }}
                >
                  Aplicar dados da simulação
                </button>
              </div>
            )}

            {entrada.origemOffGrid && (
              <p className="text-xs text-slate-500">
                Origem vinculada: <strong className="text-slate-700">{entrada.origemOffGrid.titulo}</strong> ({new Date(entrada.origemOffGrid.importadoEm).toLocaleDateString('pt-BR')})
              </p>
            )}
            {erro && <p role="alert" className="text-xs text-rose-600 font-semibold">{erro}</p>}
          </div>
        )}

        {abaAtiva === 'resultados' && resultado.completo && (
          <div className="grid grid-cols-2 gap-x-3 gap-y-2 rounded-lg bg-slate-50 px-3 py-2.5 text-xs @min-[35rem]:grid-cols-3">
            <div>
              <span className="text-slate-600 block uppercase text-xs font-bold">Sem solar</span>
              <span className="font-bold text-slate-800">R$ {resultado.contaSemSolar.toFixed(2)}/mês</span>
            </div>
            <div>
              <span className="text-slate-600 block uppercase text-xs font-bold">Com solar (sem parcelas)</span>
              <span className="font-bold text-slate-800">R$ {resultado.contaComSolar.toFixed(2)}/mês</span>
            </div>
            <div>
              <span className="text-slate-600 block uppercase text-xs font-bold">Economia operacional</span>
              <span className="font-bold text-emerald-700">R$ {resultado.economiaOperacional.toFixed(2)}/mês</span>
            </div>
            <div>
              <span className="text-slate-600 block uppercase text-xs font-bold">Economia após parcelas</span>
              <span className="font-bold text-emerald-700">R$ {resultado.economiaMensal.toFixed(2)}/mês</span>
            </div>
            <div>
              <span className="text-slate-600 block uppercase text-xs font-bold">Valor da geração</span>
              <span className="font-bold text-slate-800">R$ {resultado.valorGeracaoMensal.toFixed(2)}/mês</span>
            </div>
            <div>
              <span className="text-slate-600 block uppercase text-xs font-bold">Módulos antes de arredondar</span>
              <span className="font-bold text-slate-800">{resultado.quantidadeCalculada.toFixed(3)} un</span>
            </div>
          </div>
        )}
      </div>

      {/* Resumo ou Avisos de validação */}
      {!resultado.completo && (
        <div role="status" className="text-xs bg-amber-50 border border-amber-200 text-amber-900 rounded-xl px-3 py-2 space-y-1">
          <strong className="flex items-center gap-1 text-amber-800">
            <AlertCircle className="w-3.5 h-3.5" /> Pendente de preenchimento
          </strong>
          <ul className="grid gap-x-4 gap-y-0.5 list-disc list-inside text-xs text-amber-800 @min-[38rem]:grid-cols-2">
            {resultado.erros.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        </div>
      )}

      {/*
        Avisos de projeto: a conta fechou e a proposta pode ser emitida — o
        que está aqui é uma escolha técnica para conferir, não um campo
        faltando. Em azul, e não em âmbar, justamente para não ser lido como
        pendência. `?? []` cobre proposta gravada antes deste canal existir.
      */}
      {(resultado.avisos ?? []).length > 0 && (
        <div role="status" className="text-xs bg-sky-50 border border-sky-200 text-sky-900 rounded-xl px-3 py-2 space-y-1">
          <strong className="flex items-center gap-1 text-sky-800">
            <Info className="w-3.5 h-3.5" /> Confira o projeto
          </strong>
          <ul className="list-disc list-inside text-xs text-sky-800 space-y-0.5">
            {(resultado.avisos ?? []).map((a) => (
              <li key={a}>{a}</li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
