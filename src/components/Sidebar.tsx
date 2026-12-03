import React, { useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import {
  LayoutDashboard, Users, FileText, FileCheck, DollarSign, Package, UserCheck, LogOut, X, Calendar, BarChart3, History, HardHat, Globe, MessageCircle,
  Truck, Boxes, Sun, SlidersHorizontal, ChevronDown, PanelLeftClose, PanelLeftOpen
} from 'lucide-react';
import { User, UserPermissions } from '../types';
import logoFull from '../assets/logo-full.png';

interface SidebarProps {
  currentUser: User;
  onLogout: () => void;
  isOpenMobile?: boolean;
  setIsOpenMobile?: (open: boolean) => void;
}

const sectionHeadingClass = 'mb-1 px-2.5 text-[10px] font-semibold uppercase tracking-wider text-blue-200';
const iconButtonClass = 'size-10 shrink-0 place-items-center rounded-md text-blue-200 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-solar md:size-8';

export const Sidebar: React.FC<SidebarProps> = ({
  currentUser,
  onLogout,
  isOpenMobile = false,
  setIsOpenMobile = (_open: boolean) => { },
}) => {
  const location = useLocation();
  const [recolhida, setRecolhida] = useState(false);
  const rotuloAlternancia = recolhida ? 'Expandir menu' : 'Recolher menu';
  const IconeAlternancia = recolhida ? PanelLeftOpen : PanelLeftClose;
  const rotuloItemClass = recolhida ? 'md:sr-only' : undefined;
  const menuRowClass = `flex min-h-10 w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-[13px] leading-4 font-medium transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-solar md:min-h-8 ${
    recolhida ? 'md:justify-center md:px-0' : ''
  }`;
  const menuLinkClass = ({ isActive }: { isActive: boolean }) =>
    `${menuRowClass} border-l-2 ${recolhida ? 'md:border-r-2 md:border-r-transparent' : ''} ${isActive
      ? 'border-solar bg-marca-profundo font-semibold text-white'
      : 'border-transparent text-blue-100 hover:bg-white/10 hover:text-white'}`;

  const getInitials = (name: string) => {
    const parts = name.trim().split(/\s+/);
    if (parts.length >= 2) {
      return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
    }
    return name.slice(0, 2).toUpperCase();
  };

  const navItems = [
    {
      section: 'VISÃO GERAL', items: [
        { to: '/sistema/dashboard', label: 'Dashboard', icon: LayoutDashboard },
        { to: '/sistema/agenda', label: 'Agenda & Visitas', icon: Calendar },
      ]
    },
    {
      section: 'OPERAÇÃO', items: [
        { to: '/sistema/leads', label: 'Leads', icon: Users },
        { to: '/sistema/propostas', label: 'Propostas de orçamento', icon: FileText },
        { to: '/sistema/dimensionamento-off-grid', label: 'Dimensionamento OFF-Grid', icon: Sun },
        { to: '/sistema/contratos', label: 'Contratos e Procurações', icon: FileCheck },
        { to: '/sistema/obras', label: 'Obras & Instalação', icon: HardHat },
        { to: '/sistema/whatsapp', label: 'WhatsApp', icon: MessageCircle, permissao: 'usarWhatsapp' as keyof UserPermissions },
      ]
    },
    {
      section: 'GESTÃO', items: [
        { to: '/sistema/financeiro', label: 'Financeiro', icon: DollarSign },
        { to: '/sistema/relatorios', label: 'Relatórios', icon: BarChart3 },
        { to: '/sistema/fornecedores', label: 'Fornecedores', icon: Truck },
        { to: '/sistema/usuarios', label: 'Usuários', icon: UserCheck },
        { to: '/sistema/auditoria', label: 'Auditoria', icon: History },
        { to: '/sistema/site', label: 'Configuração do Site', icon: Globe, permissao: 'gerenciarSite' as keyof UserPermissions },
      ]
    }
  ];

  const parametrosItems = [
    { to: '/sistema/parametros/produtos', label: 'Produtos', icon: Package },
    { to: '/sistema/parametros/kits', label: 'Kits', icon: Boxes },
    { to: '/sistema/parametros/placas', label: 'Placas', icon: Sun },
    { to: '/sistema/parametros/aparelhos', label: 'Aparelhos', icon: SlidersHorizontal },
  ];

  /** Item sem `permissao` vale para todo mundo. */
  const podeVer = (item: { permissao?: keyof UserPermissions }) =>
    !item.permissao || currentUser.cargo === 'Administrador' || !!currentUser.permissoes?.[item.permissao];

  const isParametrosActive = location.pathname.startsWith('/sistema/parametros');

  return (
    <>
      {/* Mobile backdrop */}
      {isOpenMobile && (
        <div
          className="fixed inset-0 z-40 bg-slate-900/60 backdrop-blur-xs md:hidden"
          onClick={() => setIsOpenMobile(false)}
        />
      )}

      {/*
        Sidebar com cabeçalho e rodapé fixos. A área central de navegação
        possui rolagem independente (flex-1 min-h-0 overflow-y-auto), mantendo
        o perfil do usuário e botão de logout sempre visíveis.
      */}
      <aside
        id="menu-principal"
        className={`altura-viewport fixed inset-y-0 left-0 z-40 flex w-64 max-w-[calc(100vw-2rem)] shrink-0 select-none flex-col overflow-hidden bg-marca text-white transition-[transform,visibility] duration-300 ease-in-out md:relative md:max-w-none ${recolhida ? 'md:w-16' : ''} ${
          isOpenMobile ? 'visible translate-x-0' : 'invisible -translate-x-full md:visible md:translate-x-0'
        }`}
      >
        {/* Brand Header — fixo no topo */}
        <div className={`flex min-h-14 shrink-0 items-center justify-between border-b border-white/10 px-4 py-1.5 ${recolhida ? 'md:justify-center md:px-0' : ''}`}>
          <img src={logoFull} alt="Solar Costa" className={`h-8 w-auto object-contain ${recolhida ? 'md:hidden' : ''}`} />
          <button
            type="button"
            onClick={() => setRecolhida((valor) => !valor)}
            aria-expanded={!recolhida}
            aria-controls="navegacao-principal"
            aria-label={rotuloAlternancia}
            title={rotuloAlternancia}
            className={`${iconButtonClass} hidden md:grid`}
          >
            <IconeAlternancia className="size-4" />
          </button>
          <button
            onClick={() => setIsOpenMobile(false)}
            aria-label="Fechar menu"
            className={`${iconButtonClass} grid md:hidden`}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav id="navegacao-principal" aria-label="Menu principal" className="sidebar-scrollbar min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-2.5 py-2.5">
          {navItems.map((group) => {
            const itensVisiveis = group.items.filter(podeVer);
            if (itensVisiveis.length === 0) return null;

            return (
              <div key={group.section} className={recolhida ? 'md:border-b md:border-white/10 md:pb-2' : undefined}>
                <h3 className={`${sectionHeadingClass} ${rotuloItemClass ?? ''}`}>
                  {group.section}
                </h3>
                <div className="space-y-0.5">
                  {itensVisiveis.map((item) => {
                    const Icon = item.icon;
                    return (
                      <NavLink
                        key={item.to}
                        to={item.to}
                        onClick={() => setIsOpenMobile(false)}
                        title={item.label}
                        className={menuLinkClass}
                      >
                        {({ isActive }) => (
                          <>
                            <Icon className={`size-4 shrink-0 ${isActive ? 'text-solar' : 'text-blue-200'}`} />
                            <span className={rotuloItemClass}>{item.label}</span>
                          </>
                        )}
                      </NavLink>
                    );
                  })}
                </div>
              </div>
            );
          })}

          {/* Seção Parâmetros (Accordion estilizado) */}
          <div>
            <h3 className={`${sectionHeadingClass} ${rotuloItemClass ?? ''}`}>
              SISTEMA
            </h3>
            <details open className="group/parametros">
              <summary title="Parâmetros" className={`${menuRowClass} cursor-pointer list-none border-l-2 border-transparent [&::-webkit-details-marker]:hidden ${recolhida ? 'md:border-r-2' : ''} ${
                isParametrosActive
                  ? 'bg-white/10 text-white font-semibold'
                  : 'text-blue-100 hover:bg-white/10 hover:text-white'
              }`}>
                <SlidersHorizontal className={`size-4 shrink-0 ${isParametrosActive ? 'text-solar' : 'text-blue-200'}`} />
                <span className={rotuloItemClass}>Parâmetros</span>
                <ChevronDown className={`ml-auto size-3.5 shrink-0 text-blue-200 transition-transform group-open/parametros:rotate-180 ${recolhida ? 'md:hidden' : ''}`} />
              </summary>
              <div className={`ml-4 space-y-0.5 border-l border-white/15 pl-2 pt-0.5 ${recolhida ? 'md:ml-0 md:border-l-0 md:pl-0' : ''}`}>
                {parametrosItems.map((item) => {
                  const SubIcon = item.icon;
                  return (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      onClick={() => setIsOpenMobile(false)}
                      title={item.label}
                      className={menuLinkClass}
                    >
                      {({ isActive }) => (
                        <>
                          <SubIcon className={`size-4 shrink-0 ${isActive ? 'text-solar' : 'text-blue-200'}`} />
                          <span className={rotuloItemClass}>{item.label}</span>
                        </>
                      )}
                    </NavLink>
                  );
                })}
              </div>
            </details>
          </div>
        </nav>

        {/* Footer User Profile — fixo no rodapé */}
        <div className={`flex shrink-0 items-center justify-between gap-2 border-t border-white/10 bg-marca-escuro px-3 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom,0px))] ${recolhida ? 'md:flex-col md:gap-1' : ''}`}>
          <div className="flex items-center gap-2.5 min-w-0">
            <div title={currentUser.nome} aria-hidden="true" className="flex size-8 shrink-0 items-center justify-center rounded-full bg-solar text-xs font-bold text-marca">
              {getInitials(currentUser.nome)}
            </div>
            <div className={`min-w-0 ${rotuloItemClass ?? ''}`}>
              <p className="truncate text-xs leading-4 font-semibold text-white" title={currentUser.nome}>
                {currentUser.nome}
              </p>
              <p className="truncate text-[11px] leading-4 text-blue-200" title={currentUser.cargo || currentUser.perfil}>
                {currentUser.cargo || currentUser.perfil}
              </p>
            </div>
          </div>
          <button
            onClick={onLogout}
            title="Sair do sistema"
            aria-label="Sair do sistema"
            className={`${iconButtonClass} grid`}
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </aside>
    </>
  );
};
