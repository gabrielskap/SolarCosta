import { AlertTriangle, BatteryCharging, PieChart as PieChartIcon, Sun, Zap } from 'lucide-react';
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';
import type { ConfigOffGrid, dimensionarSistema } from '../utils/offGrid';

const CORES_GRAFICO = ['#004276', '#0284c7', '#06b6d4', '#10b981', '#f59e0b', '#ec4899', '#8b5cf6', '#64748b'];

export type ResultadoOffGrid = ReturnType<typeof dimensionarSistema>;

export const numeroOffGrid = (v: number, casas = 2) =>
  v.toLocaleString('pt-BR', { maximumFractionDigits: casas });

export function DimensionamentoOffGrid({ resultado, config, erro, vazio }: {
  resultado?: ResultadoOffGrid;
  config: ConfigOffGrid;
  erro?: string;
  vazio?: string;
}) {
  const numero = numeroOffGrid;
  const dadosGrafico = (resultado?.cargas ?? [])
    .filter(carga => carga.consumoDiarioWh > 0)
    .map(carga => ({ id: carga.id, name: carga.nome, value: carga.consumoDiarioWh }))
    .sort((a, b) => b.value - a.value);

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-xs space-y-3">
      <div className="flex items-center justify-between border-b border-slate-100 pb-2">
        <div className="flex items-center gap-1.5">
          <Zap className="w-4 h-4 text-amber-500" />
          <h3 className="text-xs font-bold text-slate-800 uppercase tracking-wider">Dimensionamento Calculado</h3>
        </div>
        <span className="text-[10px] font-semibold text-slate-400">Tempo Real</span>
      </div>

      {erro ? (
        <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded-lg text-red-800 text-xs">
          {erro}
        </div>
      ) : resultado ? (
        <div className="space-y-3">
          {/* 2 Big Cards em Destaque: Baterias e Módulos */}
          <div className="grid grid-cols-2 gap-2.5">
            <div className="bg-gradient-to-br from-sky-50 to-blue-50/50 border border-sky-100 rounded-xl p-3 space-y-1">
              <div className="flex items-center justify-between text-sky-800">
                <span className="text-[11px] font-bold uppercase tracking-wider">Banco Baterias</span>
                <BatteryCharging className="w-4 h-4" />
              </div>
              <div className="break-words text-xl font-black text-[#004276]">
                {resultado.quantidadeBaterias}{' '}
                <span className="text-xs font-semibold text-sky-700">unid.</span>
              </div>
              <p className="text-[10px] text-slate-500 font-medium">
                {config.tensaoBateria}V · {config.capacidadeBateriaAh}Ah cada
              </p>
            </div>

            <div className="bg-gradient-to-br from-amber-50 to-orange-50/40 border border-amber-100 rounded-xl p-3 space-y-1">
              <div className="flex items-center justify-between text-amber-800">
                <span className="text-[11px] font-bold uppercase tracking-wider">Módulos Solares</span>
                <Sun className="w-4 h-4" />
              </div>
              <div className="break-words text-xl font-black text-amber-700">
                {resultado.quantidadeModulos}{' '}
                <span className="text-xs font-semibold text-amber-600">placas</span>
              </div>
              <p className="text-[10px] text-slate-500 font-medium">
                {numero(resultado.potenciaSistemaKWp, 2)} kWp ({config.potenciaModuloWp}Wp)
              </p>
            </div>
          </div>

          {/* Grid de 4 Cards Técnicos Secundários Compactos */}
          <div className="grid grid-cols-2 gap-2 text-xs">
            <div className="p-2 rounded-lg bg-slate-50 border border-slate-100">
              <span className="text-[10px] text-slate-500 block">Inversor Recomendado (+30%)</span>
              <span className="text-sm font-bold text-slate-800 font-mono">
                {numero(resultado.potenciaInversorRecomendadaW, 0)} W
              </span>
            </div>

            <div className="p-2 rounded-lg bg-slate-50 border border-slate-100">
              <span className="text-[10px] text-slate-500 block">Consumo Corrigido</span>
              <span className="text-sm font-bold text-slate-800 font-mono">
                {numero(resultado.consumoCorrigidoKWh, 2)} kWh/dia
              </span>
            </div>

            <div className="p-2 rounded-lg bg-slate-50 border border-slate-100">
              <span className="text-[10px] text-slate-500 block">Capacidade Mínima Banco</span>
              <span className="text-sm font-bold text-slate-800 font-mono">
                {numero(resultado.capacidadeMinimaAh, 1)} Ah
              </span>
            </div>

            <div className="p-2 rounded-lg bg-slate-50 border border-slate-100">
              <span className="text-[10px] text-slate-500 block">Energia Nominal Banco</span>
              <span className="text-sm font-bold text-slate-800 font-mono">
                {numero(resultado.energiaMinimaBancoKWh, 2)} kWh
              </span>
            </div>
          </div>

          {/* Alerta Powersafe quando mais de 10 baterias */}
          {resultado.consultarFabricante && (
            <div role="alert" className="p-2.5 rounded-lg bg-amber-100 border border-amber-200 text-amber-900 text-xs flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 text-amber-700" />
              <span className="font-semibold">
                Consultar Powersafe: Quantidade calculada ({numero(resultado.quantidadeBateriasCalculada, 2)}) é superior a 10 unidades.
              </span>
            </div>
          )}

          {/* Gráfico Compacto de Distribuição de Consumo */}
          {dadosGrafico.length > 0 && (
            <div className="pt-1 border-t border-slate-100 space-y-2">
              <div className="flex items-center justify-between text-[11px] font-semibold text-slate-700">
                <div className="flex items-center gap-1">
                  <PieChartIcon className="w-3.5 h-3.5 text-slate-500" />
                  <span>Distribuição de Consumo (Wh/dia)</span>
                </div>
                <span className="text-[10px] text-slate-400 font-normal">
                  Total: {numero(resultado.consumoDiarioKWh * 1000, 0)} Wh/dia
                </span>
              </div>

              <div className="h-36 w-full flex items-center justify-center">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={dadosGrafico}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={30}
                      outerRadius={55}
                      paddingAngle={2}
                    >
                      {dadosGrafico.map((item, index) => (
                        <Cell key={item.id} fill={CORES_GRAFICO[index % CORES_GRAFICO.length]} />
                      ))}
                    </Pie>
                    <Tooltip
                      formatter={(value: unknown) => [`${numero(Number(value), 0)} Wh/dia`, 'Consumo']}
                      contentStyle={{ fontSize: '11px', borderRadius: '8px', padding: '4px 8px' }}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>

              {/* Top 3 cargas mais pesadas */}
              <div className="space-y-1">
                {dadosGrafico.slice(0, 3).map((item, idx) => {
                  const pct = resultado.consumoDiarioKWh > 0 ? (item.value / (resultado.consumoDiarioKWh * 1000)) * 100 : 0;
                  return (
                    <div key={item.id} className="flex items-center justify-between text-[11px]">
                      <div className="flex items-center gap-1.5 truncate">
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: CORES_GRAFICO[idx % CORES_GRAFICO.length] }}
                        />
                        <span className="text-slate-700 truncate">{item.name}</span>
                      </div>
                      <span className="text-slate-500 font-mono text-[10px] shrink-0 font-medium">
                        {pct.toFixed(0)}% ({numero(item.value, 0)} Wh)
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      ) : vazio && <p role="status" className="text-xs text-slate-600">{vazio}</p>}
    </div>
  );
}
