import React from 'react';
import type { LucideIcon } from 'lucide-react';

export function CabecalhoSecaoProposta({ id, titulo, descricao, icone: Icone, acao }: {
  id: string;
  titulo: string;
  descricao?: string;
  icone: LucideIcon;
  acao?: React.ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-200 pb-2.5">
      <div className="flex min-w-0 flex-[1_1_18rem] items-center gap-2.5">
        <span aria-hidden="true" className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-[#004276]">
          <Icone className="size-4" />
        </span>
        <div className="min-w-0">
          <h2 id={id} className="text-base font-bold leading-snug text-slate-900">{titulo}</h2>
          {descricao && <p className="text-xs leading-relaxed text-slate-600">{descricao}</p>}
        </div>
      </div>
      {acao && <div className="flex max-w-full shrink-0 flex-wrap items-center gap-2 has-[.proposta-modo]:ml-auto">{acao}</div>}
    </header>
  );
}
