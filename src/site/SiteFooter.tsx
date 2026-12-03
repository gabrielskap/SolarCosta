// Rodapé do site.
//
// Os dados institucionais (CNPJ, endereço, responsável técnico, CREA) saem de
// SolarCosta_Empresa via /api/publico/config. Editar em Configurações do CRM
// muda o rodapé — nada aqui é texto chumbado que envelhece sozinho.

import React from 'react';
import { Link } from 'react-router-dom';
import { MapPin, Phone, Mail, ShieldCheck, ExternalLink } from 'lucide-react';
import logoFull from '../assets/logo-full.png';
import { useConfigPublica, useMenu } from './contexto';
import { CONTATO_PADRAO, enderecoCompleto, linkWhatsApp } from '../services/publico';

export const SiteFooter: React.FC = () => {
  const { config } = useConfigPublica();
  const empresa = config?.empresa ?? null;
  const navegacao = useMenu('rodape_navegacao');
  const servicos = useMenu('rodape_servicos');

  const telefone = empresa?.telefone || CONTATO_PADRAO.telefone;
  const email = empresa?.email || CONTATO_PADRAO.email;
  const cep = empresa?.cep || CONTATO_PADRAO.cep;
  const endereco = enderecoCompleto(empresa);
  const mapa = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${endereco} ${cep}`)}`;

  return (
    <footer className="bg-marca-profundo text-blue-100">
      <div className="mx-auto grid max-w-7xl grid-cols-2 gap-x-4 gap-y-6 px-4 py-7 sm:gap-x-8 sm:px-6 lg:grid-cols-4 lg:py-8">
        <div className="col-span-2 space-y-2.5 md:col-span-1">
          <img src={logoFull} alt="Solar Costa Energia Solar" className="h-11 w-auto" />
          <p className="text-sm leading-relaxed text-blue-200/90">
            Projeto, instalação e homologação de sistemas fotovoltaicos em Belo Horizonte e região
            metropolitana. Da visita técnica ao monitoramento da geração.
          </p>
        </div>

        <div>
          <h3 className="mb-2 text-[11px] font-bold tracking-wider text-blue-300 uppercase">
            Navegação
          </h3>
          <ul className="space-y-1.5 text-sm">
            {navegacao.map((l) => (
              <li key={l.id}>
                <Link to={l.destino} className="hover:text-solar transition">
                  {l.rotulo}
                </Link>
              </li>
            ))}
          </ul>
        </div>

        <div>
          <h3 className="mb-2 text-[11px] font-bold tracking-wider text-blue-300 uppercase">
            Serviços
          </h3>
          <ul className="space-y-1.5 text-sm text-blue-200/90">
            {servicos.map((l) => (
              <li key={l.id}>
                <Link to={l.destino} className="hover:text-solar transition">
                  {l.rotulo}
                </Link>
              </li>
            ))}
          </ul>
        </div>

        <div className="col-span-2 md:col-span-1">
          <h3 className="mb-2 text-[11px] font-bold tracking-wider text-blue-300 uppercase">
            Contato
          </h3>
          <ul className="space-y-2 text-sm">
            <li>
              <a
                href={mapa}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-start gap-2 hover:text-solar transition"
              >
                <MapPin className="w-4 h-4 mt-0.5 shrink-0 text-solar" />
                <span>
                  {endereco}
                  <br />
                  CEP {cep}
                  <ExternalLink className="w-3 h-3 inline ml-1 opacity-60" />
                </span>
              </a>
            </li>
            <li>
              <a
                href={`tel:${telefone.replace(/\D+/g, '')}`}
                className="flex items-center gap-2 hover:text-solar transition"
              >
                <Phone className="w-4 h-4 shrink-0 text-solar" />
                {telefone}
              </a>
            </li>
            <li>
              <a
                href={`mailto:${email}`}
                className="flex items-center gap-2 hover:text-solar transition break-all"
              >
                <Mail className="w-4 h-4 shrink-0 text-solar" />
                {email}
              </a>
            </li>
          </ul>

          <a
            href={linkWhatsApp(empresa, 'Olá! Vim pelo site e gostaria de falar sobre energia solar.')}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-3 inline-flex min-h-10 items-center rounded-lg bg-emerald-600 px-4 py-2 text-sm font-bold text-white transition hover:bg-emerald-500"
          >
            Falar no WhatsApp
          </a>
        </div>
      </div>

      {/* Credenciais: é o que dá lastro técnico ao site, então fica visível. */}
      <div className="border-t border-blue-900/60">
        <div className="mx-auto flex max-w-7xl flex-col gap-x-5 gap-y-1.5 px-4 py-3 font-mono text-[11px] text-blue-300/80 sm:px-6 lg:flex-row lg:flex-wrap lg:items-center lg:justify-between">
          <p>
            {empresa?.razao_social || 'Solar Costa Energia Solar LTDA'}
            {empresa?.cnpj ? ` · CNPJ ${empresa.cnpj}` : ''}
          </p>
          {(empresa?.responsavel_tecnico || empresa?.crea) && (
            <p className="flex items-center gap-1.5">
              <ShieldCheck className="size-3.5 shrink-0 text-emerald-400" />
              Responsável técnico: {empresa?.responsavel_tecnico}
              {empresa?.crea ? ` · CREA ${empresa.crea}` : ''}
            </p>
          )}
          <p>© {new Date().getFullYear()} Solar Costa. Todos os direitos reservados.</p>
        </div>
      </div>
    </footer>
  );
};
