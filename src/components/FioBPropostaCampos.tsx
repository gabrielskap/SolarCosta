import React, { useId } from 'react';
import { FIO_B_PADRAO, type CobrancaFioB, type PremissasFioB } from '../../server/src/domain/fioB';
import { DicaProposta } from './DicaProposta';

export function FioBPropostaCampos({ valor, cobranca, onChange }: {
  valor?: PremissasFioB;
  cobranca?: CobrancaFioB;
  onChange: (valor: PremissasFioB) => void;
}) {
  const id = useId();
  const moeda = (v: number, casas = 2) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: casas, maximumFractionDigits: casas });
  const numero = (v: number) => v.toLocaleString('pt-BR', { maximumFractionDigits: 2 });
  const valido = valor && Object.values(valor).every(v => Number.isFinite(v) && v >= 0 && v <= 100);
  return <fieldset className="min-w-0 space-y-2 rounded-lg border border-slate-200 bg-slate-50/60 px-3 pb-3">
    <legend className="px-1 text-sm font-bold text-[#004276]">
      <span className="inline-flex items-center gap-1">
        Fio B e consumo simultâneo
        <DicaProposta assunto="o Fio B" texto="A energia compensada pela rede recebe a cobrança do Fio B. A projeção usa o balanço anual e mantém os percentuais informados; a tarifa acompanha o reajuste." />
      </span>
    </legend>
    {!valor ? <>
      <p className="text-sm leading-relaxed text-slate-600">Esta proposta mantém o cálculo anterior. Aplique a nova premissa para considerar a cobrança do Fio B.</p>
      <button type="button" onClick={() => onChange({ ...FIO_B_PADRAO })}
        className="min-h-11 rounded-xl border border-blue-200 bg-white px-4 py-2.5 text-sm font-bold text-[#004276] hover:bg-blue-50">Usar cálculo do Fio B nesta proposta</button>
    </> : <>
      <div className="grid grid-cols-1 items-start gap-2.5 @min-[24rem]:grid-cols-2 @min-[40rem]:grid-cols-3">
        {([
          ['componenteTarifaPct', 'Fio B na tarifa (%)', 'Parcela do Fio B no valor do kWh. Ex.: 30% da tarifa.'],
          ['cobrancaPct', 'Cobrança do Fio B (%)', 'Percentual aplicado sobre o Fio B integral. Ex.: 60%.'],
          ['consumoSimultaneoPct', 'Consumo simultâneo (%)', 'Parcela atendida pela usina no momento da geração, sem uso da rede. Ex.: 40% do consumo.'],
        ] as const).map(([chave, rotulo, ajuda]) => {
          const invalido = !Number.isFinite(valor[chave]) || valor[chave] < 0 || valor[chave] > 100;
          return <div key={chave} className="min-w-0">
            <div className="proposta-rotulo-dica">
              <label htmlFor={`${id}-${chave}`}>{rotulo}</label>
              <DicaProposta assunto={rotulo} texto={ajuda} />
            </div>
            <input id={`${id}-${chave}`} type="number" min="0" max="100" step="0.01"
              value={valor[chave]} onChange={e => onChange({ ...valor, [chave]: Number(e.target.value) })}
              aria-invalid={invalido} aria-describedby={invalido ? `${id}-${chave}-erro` : undefined} className="w-full" />
            {invalido && <p id={`${id}-${chave}-erro`} className="mt-1 text-xs text-rose-700">Informe um percentual entre 0 e 100.</p>}
          </div>;
        })}
      </div>
      {valido && cobranca && <div className="space-y-1 rounded-lg border border-blue-100 bg-white px-3 py-2 text-xs text-[#004276]" aria-live="polite">
        <p><strong>Consumo simultâneo:</strong> {numero(cobranca.consumoSimultaneoKwh)} kWh/mês · <strong>Compensação pela rede:</strong> {numero(cobranca.energiaCompensadaKwh)} kWh/mês</p>
        <p>Fio B aplicado: <strong>{moeda(cobranca.tarifaAplicada, 4)}/kWh</strong> · Custo mensal estimado: <strong>{moeda(cobranca.valorFioB)}</strong></p>
        {cobranca.energiaNaoAtendidaKwh > 0 && <p className="text-xs text-slate-600">Consumo além da geração: {numero(cobranca.energiaNaoAtendidaKwh)} kWh/mês ({moeda(cobranca.valorEnergiaNaoAtendida)}), cobrado separadamente pela tarifa integral.</p>}
      </div>}
    </>}
  </fieldset>;
}
