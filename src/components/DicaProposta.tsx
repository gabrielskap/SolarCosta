import React, { useId, useRef } from 'react';
import { Info } from 'lucide-react';

export function DicaProposta({ assunto, texto }: { assunto: string; texto: string }) {
  const id = useId();
  const dica = useRef<HTMLSpanElement>(null);

  const posicionar = (event: React.MouseEvent<HTMLButtonElement>) => {
    const painel = dica.current;
    if (!painel) return;
    const botao = event.currentTarget.getBoundingClientRect();
    const largura = Math.min(272, window.innerWidth - 16);
    const acima = botao.bottom > window.innerHeight / 2;
    painel.style.left = Math.max(8, Math.min(botao.left, window.innerWidth - largura - 8)) + 'px';
    painel.style.top = acima ? 'auto' : botao.bottom + 4 + 'px';
    painel.style.bottom = acima ? window.innerHeight - botao.top + 4 + 'px' : 'auto';
  };

  return (
    <>
      <button
        type="button"
        className="proposta-botao-icone proposta-dica"
        aria-label={`Ajuda sobre ${assunto}`}
        aria-describedby={id}
        title={texto}
        popoverTarget={id}
        onClick={posicionar}
      >
        <Info className="size-3.5" aria-hidden="true" />
      </button>
      <span id={id} ref={dica} popover="auto" role="tooltip" className="proposta-dica-texto">{texto}</span>
    </>
  );
}
