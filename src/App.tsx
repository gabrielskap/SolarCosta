import React, { useState, useEffect, useMemo, useCallback, Suspense, lazy } from 'react';
import { Routes, Route, Navigate, useNavigate, useParams, useSearchParams, useMatch } from 'react-router-dom';
import { Api, Auth, carregarTudo, type ConfigApp } from './services/api';
import { aoExpirarSessao, ErroApi } from './services/http';
import {
  Lead, Proposta, Contrato, Procuracao, Boleto, LancamentoFinanceiro, Produto, Fornecedor,
  Kit, User, LeadStage, Agendamento, AuditEntry, Obra, AppNotification,
} from './types';

/** O que o PDFModal sabe desenhar. */
type TipoDocumentoPDF = 'proposta' | 'contrato' | 'procuracao' | 'boleto';
import { Sidebar } from './components/Sidebar';
import { PlacasView } from './components/PlacasView';
import { AparelhosView } from './components/AparelhosView';
import { TrocaSenhaObrigatoria } from './components/TrocaSenhaObrigatoria';
import { LoginView } from './components/LoginView';
import { NotificationCenter } from './components/NotificationCenter';
import { ToastContainer, ToastMessage } from './components/Toast';

/*
 * ------------------------------------------------------------------ rotas ---
 *
 * Cada tela do CRM é um chunk próprio, baixado quando a rota é aberta.
 *
 * O que estava em jogo: `recharts` pesa ~400 kB e só o Dashboard, o Relatórios
 * e o PDFModal usam gráfico. Com tudo importado de forma estática, quem abria
 * a Agenda no celular baixava os gráficos do mesmo jeito. Agora `/sistema/agenda`
 * não toca em `recharts`.
 *
 * Ficam de fora (carregam junto com a casca, porque aparecem sempre): Sidebar,
 * LoginView, NotificationCenter e Toast.
 */
const DashboardView = lazy(() => import('./components/DashboardView').then((m) => ({ default: m.DashboardView })));
const InteractiveCalendar = lazy(() => import('./components/InteractiveCalendar').then((m) => ({ default: m.InteractiveCalendar })));
const LeadsView = lazy(() => import('./components/leads/LeadsView').then((m) => ({ default: m.LeadsView })));
const LeadDetailView = lazy(() => import('./components/LeadDetailView').then((m) => ({ default: m.LeadDetailView })));
const ProposalCalculatorView = lazy(() => import('./components/ProposalCalculatorView').then((m) => ({ default: m.ProposalCalculatorView })));
const OffGridView = lazy(() => import('./components/OffGridView').then(m => ({default:m.OffGridView})));
const ProposalsListView = lazy(() => import('./components/ProposalsListView').then((m) => ({ default: m.ProposalsListView })));
const ContractsView = lazy(() => import('./components/ContractsView').then((m) => ({ default: m.ContractsView })));
const FinancialView = lazy(() => import('./components/FinancialView').then((m) => ({ default: m.FinancialView })));
const SuppliersProductsView = lazy(() => import('./components/SuppliersProductsView').then((m) => ({ default: m.SuppliersProductsView })));
const UsersView = lazy(() => import('./components/UsersView').then((m) => ({ default: m.UsersView })));
const ObrasView = lazy(() => import('./components/ObrasView').then((m) => ({ default: m.ObrasView })));
const ReportsView = lazy(() => import('./components/ReportsView').then((m) => ({ default: m.ReportsView })));
const AuditTrailView = lazy(() => import('./components/AuditTrailView').then((m) => ({ default: m.AuditTrailView })));
const SiteConfigView = lazy(() => import('./components/site/SiteConfigView').then((m) => ({ default: m.SiteConfigView })));
const EditorVisual = lazy(() => import('./components/site/EditorVisual').then((m) => ({ default: m.EditorVisual })));
const WhatsAppView = lazy(() => import('./components/whatsapp/WhatsAppView').then((m) => ({ default: m.WhatsAppView })));
import { Menu, Loader2, WifiOff } from 'lucide-react';
import logoFull from './assets/logo-full.png';

/**
 * O documento (proposta/contrato/boleto) sai do bundle principal: são 1.100
 * linhas que arrastam o `recharts` junto (gráficos de produção mensal), e a
 * maioria das sessões nunca abre um PDF. Chega sob demanda, no clique.
 */
const PDFModal = lazy(() =>
  import('./components/PDFModal').then((m) => ({ default: m.PDFModal })),
);

interface LeadDetailRouteProps {
  leads: Lead[];
  users: User[];
  propostas: Proposta[];
  contratos: Contrato[];
  boletos: Boleto[];
  currentUser: User;
  showToast: (title: string, type: 'success' | 'error' | 'info', description?: string) => void;
  onUpdateLeadStage: (leadId: string, newStage: LeadStage) => void;
  onUpdateLead: (updatedLead: Lead) => void;
  onDeleteLead: (id: string) => void;
  onOpenPDF: (type: 'proposta' | 'contrato' | 'boleto', data: any) => void;
  onFetchDetalhe: (leadId: string) => void;
}

/** Casca de rota: resolve `:leadId` da URL, busca o detalhe completo e traduz "voltar"/"nova proposta" em navegação. */
const LeadDetailRoute: React.FC<LeadDetailRouteProps> = ({ leads, onFetchDetalhe, ...rest }) => {
  const { leadId = '' } = useParams<{ leadId: string }>();
  const navigate = useNavigate();
  const lead = leads.find((l) => l.id === leadId);

  useEffect(() => {
    if (leadId) onFetchDetalhe(leadId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leadId]);

  // Link direto para um lead inexistente (ou já excluído): volta para a listagem.
  useEffect(() => {
    if (!lead && leads.length > 0) navigate('/sistema/leads', { replace: true });
  }, [lead, leads.length, navigate]);

  if (!lead) return null;

  return (
    <LeadDetailView
      lead={lead}
      onBack={() => navigate('/sistema/leads')}
      onNavigateToProposal={(id) => navigate(`/sistema/propostas/nova?leadId=${encodeURIComponent(id)}`)}
      onNavigateToContract={() => navigate('/sistema/contratos')}
      // Documento e interação são gravados pela própria tela, direto na API, e
      // não passam pelo estado de leads daqui. Isto é como ela pede a releitura.
      onReloadLead={() => onFetchDetalhe(leadId)}
      {...rest}
    />
  );
};

interface NovaPropostaRouteProps {
  propostas: Proposta[];
  produtos: Produto[];
  kits: Kit[];
  leads: Lead[];
  config: ConfigApp | null;
  onSaveProposal: (proposta: Proposta) => Promise<Proposta | undefined>;
  onOpenPDF: (type: 'proposta' | 'contrato' | 'boleto', data: any) => void;
  currentUser: User;
  showToast: (title: string, type: 'success' | 'error' | 'info', description?: string) => void;
}

/** Casca de rota: lê `?leadId=` (opcional, vindo do detalhe do lead) para pré-vincular a proposta. */
const NovaPropostaRoute: React.FC<NovaPropostaRouteProps> = (props) => {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  return (
    <ProposalCalculatorView
      {...props}
      currentLeadId={searchParams.get('leadId') || undefined}
      onSaveProposal={async (proposta) => {
        const salva = await props.onSaveProposal(proposta);
        if (salva) navigate(`/sistema/propostas/${salva.id}/editar`, { replace: true });
        return salva;
      }}
      onBack={() => navigate('/sistema/propostas')}
    />
  );
};

/**
 * Casca de rota: resolve `:propostaId` e devolve o rascunho ao formulário.
 *
 * A lista já vem completa (getPropostas busca o detalhe de cada proposta), então
 * não há segunda requisição aqui — o que o formulário precisa já está em memória.
 */
const EditarPropostaRoute: React.FC<NovaPropostaRouteProps> = (props) => {
  const { propostaId = '' } = useParams<{ propostaId: string }>();
  const navigate = useNavigate();
  const proposta = props.propostas.find((p) => p.id === propostaId);

  /*
   * Link direto para proposta inexistente, ou para uma já aceita — que o
   * servidor recusa alterar (409, "proposta_fechada"). Melhor barrar aqui do
   * que deixar o consultor preencher a tela inteira para levar o erro no fim.
   *
   * O `propostas.length > 0` é a espera da carga inicial: no F5 a lista chega
   * depois da rota, e sem isso todo deep link cairia na listagem.
   */
  const editavel = proposta && proposta.status !== 'aceita';
  useEffect(() => {
    if (editavel || props.propostas.length === 0) return;
    if (proposta) {
      props.showToast('Proposta já aceita', 'info', 'Uma proposta aceita não pode mais ser alterada.');
    }
    navigate('/sistema/propostas', { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editavel, props.propostas.length]);

  if (!proposta || !editavel) return null;

  return (
    <ProposalCalculatorView
      {...props}
      // Amarra o estado do formulário à proposta: ele lê `propostaExistente`
      // só na montagem, então trocar de rascunho sem remontar deixaria os
      // campos do anterior na tela. Salvar não remonta — o id não muda.
      key={proposta.id}
      propostaExistente={proposta}
      onBack={() => navigate('/sistema/propostas')}
    />
  );
};

export default function App() {
  const isLeadsPage = useMatch('/sistema/leads');
  // Authentication State
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [verificandoSessao, setVerificandoSessao] = useState(true);

  // Navigation State
  const navigate = useNavigate();
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);

  // Data Collections State (carregadas da API)
  const [leads, setLeads] = useState<Lead[]>([]);
  const [propostas, setPropostas] = useState<Proposta[]>([]);
  const [contratos, setContratos] = useState<Contrato[]>([]);
  const [procuracoes, setProcuracoes] = useState<Procuracao[]>([]);
  const [boletos, setBoletos] = useState<Boleto[]>([]);
  const [lancamentos, setLancamentos] = useState<LancamentoFinanceiro[]>([]);
  const [agendamentos, setAgendamentos] = useState<Agendamento[]>([]);
  const [produtos, setProdutos] = useState<Produto[]>([]);
  const [fornecedores, setFornecedores] = useState<Fornecedor[]>([]);
  const [kits, setKits] = useState<Kit[]>([]);
  const [usuarios, setUsuarios] = useState<User[]>([]);
  const [obras, setObras] = useState<Obra[]>([]);
  const [auditLog, setAuditLog] = useState<AuditEntry[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [config, setConfig] = useState<ConfigApp | null>(null);

  // Estado de carga da aplicação
  const [carregando, setCarregando] = useState(false);
  const [erroCarga, setErroCarga] = useState<string | null>(null);

  // PDF Modal State
  const [pdfModal, setPdfModal] = useState<{
    isOpen: boolean;
    type: TipoDocumentoPDF;
    data: any;
  }>({ isOpen: false, type: 'proposta', data: null });

  // Toasts State
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const showToast = useCallback(
    (title: string, type: 'success' | 'error' | 'info', description?: string) => {
      setToasts((prev) => [
        ...prev,
        { id: `toast-${Date.now()}-${Math.random()}`, title, description, type },
      ]);
    },
    [],
  );

  const removeToast = (id: string) => setToasts((prev) => prev.filter((t) => t.id !== id));

  /** Traduz a falha da API num toast legível e devolve `false` para o chamador. */
  const tratarErro = useCallback(
    (erro: unknown, acao: string): false => {
      const mensagem =
        erro instanceof ErroApi ? erro.mensagemCompleta : 'Erro inesperado. Tente de novo.';
      showToast(acao, 'error', mensagem);
      return false;
    },
    [showToast],
  );

  /* ----------------------------------------------------------- sessão -- */

  // Tenta reaproveitar a sessão salva (sobrevive ao F5).
  useEffect(() => {
    let ativo = true;
    Auth.restaurar()
      .then((user) => {
        if (ativo && user) setCurrentUser(user);
      })
      .finally(() => {
        if (ativo) setVerificandoSessao(false);
      });
    return () => {
      ativo = false;
    };
  }, []);

  // O cliente HTTP avisa quando o refresh token morre de vez.
  useEffect(
    () =>
      aoExpirarSessao(() => {
        setCurrentUser(null);
        showToast('Sessão expirada', 'info', 'Entre novamente para continuar.');
      }),
    [showToast],
  );

  /* ------------------------------------------------------ carga inicial -- */

  const recarregarNotificacoes = useCallback(async () => {
    try {
      const r = await Api.getNotificacoes();
      setNotifications(
        (r.notificacoes ?? []).map((n: any) => ({
          id: n.chave,
          categoria: n.categoria,
          prioridade: n.prioridade,
          titulo: n.titulo,
          descricao: n.descricao,
          meta: n.meta ?? undefined,
          destinoTab: n.destino_tab ?? undefined,
          leadId: n.lead_id ?? undefined,
        })),
      );
    } catch {
      // Notificação é acessório: falhar aqui não pode atrapalhar o resto.
    }
  }, []);

  const carregarDados = useCallback(async () => {
    setCarregando(true);
    setErroCarga(null);
    try {
      const dados = await carregarTudo();
      setLeads(dados.leads);
      setPropostas(dados.propostas);
      setContratos(dados.contratos);
      setProcuracoes(dados.procuracoes);
      setBoletos(dados.boletos);
      setLancamentos(dados.lancamentos);
      setAgendamentos(dados.agendamentos);
      setProdutos(dados.produtos);
      setFornecedores(dados.fornecedores);
      setKits(dados.kits);
      setUsuarios(dados.usuarios);
      setObras(dados.obras);
      setAuditLog(dados.auditoria);
      setConfig(dados.config);
      await recarregarNotificacoes();
    } catch (erro) {
      setErroCarga(
        erro instanceof ErroApi ? erro.mensagemCompleta : 'Não foi possível carregar os dados.',
      );
    } finally {
      setCarregando(false);
    }
  }, [recarregarNotificacoes]);

  useEffect(() => {
    if (currentUser && !currentUser.trocarSenha) void carregarDados();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser?.id, currentUser?.trocarSenha]);

  /** Recarrega a trilha depois de cada escrita — quem audita agora é o banco. */
  const atualizarAuditoria = useCallback(async () => {
    try {
      setAuditLog(await Api.getAuditoria());
    } catch {
      // Usuário sem permissão de auditoria: silêncio é o certo aqui.
    }
    void recarregarNotificacoes();
  }, [recarregarNotificacoes]);

  const notifCounts = useMemo(
    () =>
      notifications.reduce(
        (acc, n) => {
          acc.total += 1;
          acc[n.categoria] += 1;
          return acc;
        },
        { total: 0, boleto_vencido: 0, lead_sem_contato: 0, visita_hoje: 0 },
      ),
    [notifications],
  );

  /* ------------------------------------------------------------- auth -- */

  const handleLogin = (user: User) => {
    setCurrentUser(user);
    navigate('/sistema/leads');
    showToast('Acesso realizado', 'success', `Bem-vindo(a) ao CRM Solar Costa, ${user.nome}!`);
  };

  const handleLogout = async () => {
    await Auth.logout();
    setCurrentUser(null);
    setLeads([]);
    setPropostas([]);
    setContratos([]);
    setProcuracoes([]);
    setBoletos([]);
    setLancamentos([]);
    setAgendamentos([]);
    setProdutos([]);
    setFornecedores([]);
    setObras([]);
    setAuditLog([]);
    setNotifications([]);
    showToast('Sessão encerrada', 'info', 'Você desconectou da plataforma.');
  };

  /* ------------------------------------------------------------ leads -- */

  const handleUpdateLeadStage = async (leadId: string, newStage: LeadStage) => {
    try {
      setLeads(await Api.updateLeadStage(leadId, newStage));
      void atualizarAuditoria();
    } catch (erro) {
      tratarErro(erro, 'Não foi possível mover o lead');
      void carregarDados();
    }
  };

  const handleUpdateLead = async (updatedLead: Lead) => {
    try {
      setLeads(await Api.saveLead(updatedLead));
      showToast('Lead atualizado', 'success', updatedLead.nome);
      void atualizarAuditoria();
    } catch (erro) {
      tratarErro(erro, 'Não foi possível salvar o lead');
    }
  };

  const handleCreateLead = async (newLead: Lead) => {
    try {
      setLeads(await Api.saveLead({ ...newLead, id: '' }));
      showToast('Novo Lead cadastrado', 'success', `Lead "${newLead.nome}" inserido com sucesso.`);
      void atualizarAuditoria();
    } catch (erro) {
      tratarErro(erro, 'Não foi possível cadastrar o lead');
    }
  };

  const handleDeleteLead = async (id: string) => {
    try {
      setLeads(await Api.deleteLead(id));
      void atualizarAuditoria();
    } catch (erro) {
      tratarErro(erro, 'Não foi possível excluir o lead');
    }
  };

  /* -------------------------------------------------------- propostas -- */

  const handleSaveProposal = async (proposta: Proposta): Promise<Proposta | undefined> => {
    try {
      const salva = await Api.persistProposta(proposta);
      setPropostas(anteriores => [salva, ...anteriores.filter(p => p.id !== salva.id)]);
      void Api.getLeads().then(setLeads).catch(erro => tratarErro(erro, 'Erro ao atualizar leads'));
      void atualizarAuditoria();
      return salva;
    } catch (erro) {
      tratarErro(erro, 'Erro ao salvar proposta');
    }
  };

  const handleDeleteProposal = async (id: string) => {
    try {
      await Api.deleteProposta(id);
      setPropostas((anteriores) => anteriores.filter((p) => p.id !== id));
      showToast('Proposta excluída', 'success', 'Proposta removida com sucesso.');
      void atualizarAuditoria();
    } catch (erro) {
      tratarErro(erro, 'Não foi possível excluir a proposta');
    }
  };

  /* -------------------------------------------------------- contratos -- */

  /**
   * Devolve o contrato como o banco gravou: o editor precisa do id e do
   * número para que o próximo "Salvar" vire PUT e o PDF saia numerado. O
   * aviso de sucesso fica com o editor; o de erro, aqui — e o erro é
   * relançado para o editor não seguir para o PDF de um contrato não salvo.
   */
  const handleSalvarContrato = async (contrato: Contrato): Promise<Contrato> => {
    try {
      const r = await Api.salvarContrato(contrato);
      setContratos(r.contratos);
      setLeads(await Api.getLeads());
      void atualizarAuditoria();
      return r.contrato;
    } catch (erro) {
      tratarErro(erro, 'Não foi possível salvar o contrato');
      throw erro;
    }
  };

  const handleAssinarContrato = async (id: string, data: string): Promise<void> => {
    try {
      const r = await Api.assinarContrato(id, data);
      setContratos(r.contratos);
      // Contrato assinado fecha o lead (contratos.routes.ts).
      setLeads(await Api.getLeads());
      showToast('Contrato assinado', 'success', `Contrato nº ${r.contrato.numero} travado para edição.`);
      void atualizarAuditoria();
    } catch (erro) {
      tratarErro(erro, 'Não foi possível marcar o contrato como assinado');
      throw erro;
    }
  };

  const handleDeleteContract = async (id: string) => {
    try {
      await Api.deleteContrato(id);
      setContratos((anteriores) => anteriores.filter((c) => c.id !== id));
      showToast('Contrato excluído', 'success', 'Contrato removido com sucesso.');
      void atualizarAuditoria();
    } catch (erro) {
      tratarErro(erro, 'Não foi possível excluir o contrato');
    }
  };

  /* ------------------------------------------------------ procurações -- */

  /** Mesmo contrato do handleSalvarContrato: devolve o que o banco gravou e relança o erro. */
  const handleSalvarProcuracao = async (procuracao: Procuracao): Promise<Procuracao> => {
    try {
      const r = await Api.salvarProcuracao(procuracao);
      setProcuracoes(r.procuracoes);
      void atualizarAuditoria();
      return r.procuracao;
    } catch (erro) {
      tratarErro(erro, 'Não foi possível salvar a procuração');
      throw erro;
    }
  };

  const handleAssinarProcuracao = async (id: string, data: string): Promise<void> => {
    try {
      const r = await Api.assinarProcuracao(id, data);
      setProcuracoes(r.procuracoes);
      showToast('Procuração assinada', 'success', `Procuração nº ${r.procuracao.numero} travada para edição.`);
      void atualizarAuditoria();
    } catch (erro) {
      tratarErro(erro, 'Não foi possível marcar a procuração como assinada');
      throw erro;
    }
  };

  const handleDeleteProcuracao = async (id: string): Promise<void> => {
    try {
      await Api.deleteProcuracao(id);
      setProcuracoes((anteriores) => anteriores.filter((p) => p.id !== id));
      showToast('Procuração excluída', 'success', 'Procuração removida com sucesso.');
      void atualizarAuditoria();
    } catch (erro) {
      tratarErro(erro, 'Não foi possível excluir a procuração');
      throw erro;
    }
  };

  /* ------------------------------------------------------- financeiro -- */

  const handleSaveBoleto = async (boleto: Boleto) => {
    try {
      setBoletos(await Api.saveBoleto(boleto));
      // A baixa do boleto gera lançamento no banco: recarrega o caixa.
      setLancamentos(await Api.getLancamentos());
      void atualizarAuditoria();
    } catch (erro) {
      tratarErro(erro, 'Não foi possível salvar o boleto');
    }
  };

  const handleDeleteBoleto = async (id: string) => {
    try {
      setBoletos(await Api.deleteBoleto(id));
      void atualizarAuditoria();
    } catch (erro) {
      tratarErro(erro, 'Não foi possível excluir o boleto');
    }
  };

  // Ao contrário dos outros handlers de financeiro, devolve o boleto emitido
  // (ou null no erro): o modal "Emitir Boleto Banco do Brasil" precisa mostrar
  // a linha digitável/Pix retornados antes de fechar, em vez de fechar na hora
  // como o resto das telas faz.
  const handleEmitirBoletoBB = async (boleto: Boleto, aceitarPix: boolean): Promise<Boleto | null> => {
    try {
      const { boletos: lista, emitido } = await Api.emitirBoletoBB(boleto, aceitarPix);
      setBoletos(lista);
      void atualizarAuditoria();
      showToast('Boleto emitido', 'success', `Boleto Banco do Brasil gerado para ${boleto.clienteNome}.`);
      return emitido;
    } catch (erro) {
      tratarErro(erro, 'Não foi possível emitir o boleto pelo Banco do Brasil');
      return null;
    }
  };

  const handleAddLancamento = async (lancamento: LancamentoFinanceiro) => {
    try {
      setLancamentos(await Api.saveLancamento(lancamento));
      void atualizarAuditoria();
    } catch (erro) {
      tratarErro(erro, 'Não foi possível registrar o lançamento');
    }
  };

  /* --------------------------------------------- produtos e fornecedores -- */

  const handleSaveProduto = async (produto: Produto) => {
    try {
      const novo = !produto.id || produto.id.startsWith('novo-');
      setProdutos(await Api.saveProduto(produto));
      showToast(novo ? 'Produto cadastrado' : 'Produto atualizado', 'success', `${produto.nome} gravado no catálogo.`);
      void atualizarAuditoria();
      return true;
    } catch (erro) {
      tratarErro(erro, 'Não foi possível salvar o produto');
      return false;
    }
  };

  const handleDeleteProduto = async (id: string) => {
    try {
      setProdutos(await Api.deleteProduto(id));
      showToast('Produto excluído', 'success');
      void atualizarAuditoria();
    } catch (erro) {
      tratarErro(erro, 'Não foi possível excluir o produto');
    }
  };

  const handleSaveFornecedor = async (fornecedor: Fornecedor) => {
    try {
      const novo = !fornecedor.id || fornecedor.id.startsWith('novo-');
      setFornecedores(await Api.saveFornecedor(fornecedor));
      showToast(novo ? 'Fornecedor cadastrado' : 'Fornecedor atualizado', 'success', `${fornecedor.nome} adicionado aos parceiros.`);
      void atualizarAuditoria();
    } catch (erro) {
      tratarErro(erro, 'Não foi possível salvar o fornecedor');
    }
  };

  const handleDeleteFornecedor = async (id: string) => {
    try {
      setFornecedores(await Api.deleteFornecedor(id));
      showToast('Fornecedor removido', 'success');
      void atualizarAuditoria();
    } catch (erro) {
      tratarErro(erro, 'Não foi possível excluir o fornecedor');
    }
  };

  const handleSaveKit = async (kit: Kit) => {
    try {
      const novo = !kit.id || kit.id.startsWith('novo-');
      setKits(await Api.saveKit(kit));
      showToast(novo ? 'Kit cadastrado' : 'Kit atualizado', 'success', `${kit.nome} gravado no catálogo.`);
      void atualizarAuditoria();
    } catch (erro) {
      tratarErro(erro, 'Não foi possível salvar o kit');
    }
  };

  const handleDeleteKit = async (id: string) => {
    try {
      setKits(await Api.deleteKit(id));
      void atualizarAuditoria();
    } catch (erro) {
      tratarErro(erro, 'Não foi possível excluir o kit');
    }
  };

  /* --------------------------------------------------------- usuários -- */

  const handleSaveUser = async (user: User) => {
    try {
      setUsuarios(await Api.saveUsuario(user));
      void atualizarAuditoria();
    } catch (erro) {
      tratarErro(erro, 'Não foi possível salvar o usuário');
    }
  };

  const handleDeleteUser = async (id: string) => {
    try {
      setUsuarios(await Api.deleteUsuario(id));
      void atualizarAuditoria();
    } catch (erro) {
      tratarErro(erro, 'Não foi possível excluir o usuário');
    }
  };

  /* ------------------------------------------------------------ obras -- */

  const handleSaveObra = async (obra: Obra) => {
    try {
      setObras(await Api.saveObra(obra));
      void atualizarAuditoria();
    } catch (erro) {
      tratarErro(erro, 'Não foi possível salvar a obra');
    }
  };

  const handleDeleteObra = async (id: string) => {
    try {
      setObras(await Api.deleteObra(id));
      void atualizarAuditoria();
    } catch (erro) {
      tratarErro(erro, 'Não foi possível excluir a obra');
    }
  };

  /**
   * Baixa do kit no estoque. A regra mora no banco: a função é idempotente e
   * recusa deixar saldo negativo, devolvendo a mensagem que aparece no toast.
   */
  const handleBaixarEstoque = async (obraId: string) => {
    try {
      const { produtos: atualizados, itens } = await Api.baixarEstoqueObra(obraId);
      setProdutos(atualizados);
      setObras(await Api.getObras());
      showToast(
        itens > 0 ? 'Estoque baixado' : 'Estoque já havia sido baixado',
        itens > 0 ? 'success' : 'info',
        itens > 0 ? `${itens} produto(s) do catálogo consumidos.` : undefined,
      );
      void atualizarAuditoria();
    } catch (erro) {
      tratarErro(erro, 'Não foi possível baixar o estoque');
    }
  };

  /* ----------------------------------------------------- agendamentos -- */

  const handleSaveAgendamento = async (agendamento: Agendamento) => {
    try {
      setAgendamentos(await Api.saveAgendamento(agendamento));
      void atualizarAuditoria();
    } catch (erro) {
      tratarErro(erro, 'Não foi possível salvar o agendamento');
    }
  };

  const handleDeleteAgendamento = async (id: string) => {
    try {
      setAgendamentos(await Api.deleteAgendamento(id));
      void atualizarAuditoria();
    } catch (erro) {
      tratarErro(erro, 'Não foi possível excluir o agendamento');
    }
  };

  /* ------------------------------------------------------- navegação -- */

  // Ao abrir o detalhe, busca documentos e timeline (a listagem não os traz).
  const fetchLeadDetalhe = useCallback(async (leadId: string) => {
    try {
      const completo = await Api.getLeadDetalhe(leadId);
      setLeads((prev) => prev.map((l) => (l.id === leadId ? completo : l)));
    } catch (erro) {
      tratarErro(erro, 'Não foi possível abrir o lead');
    }
  }, [tratarErro]);

  const handleSelectLeadDetail = (leadId: string) => {
    navigate(`/sistema/leads/${leadId}`);
    void fetchLeadDetalhe(leadId);
  };

  const handleNotificationNavigate = (tab: string, leadId?: string) => {
    if (tab === 'detalhe_lead' && leadId) {
      handleSelectLeadDetail(leadId);
    } else {
      navigate(`/sistema/${tab}`);
    }
  };

  const handleNavigateToProposal = (leadId: string) => {
    navigate(`/sistema/propostas/nova?leadId=${encodeURIComponent(leadId)}`);
  };

  const handleOpenNewProposal = () => {
    navigate('/sistema/propostas/nova');
  };

  /** "Continuar preenchendo": reabre o rascunho no mesmo formulário. */
  const handleContinuarProposta = (propostaId: string) => {
    navigate(`/sistema/propostas/${propostaId}/editar`);
  };

  const handleNavigateToContract = (_leadId: string) => {
    navigate('/sistema/contratos');
  };

  const handleOpenPDF = (type: TipoDocumentoPDF, data: any) => {
    setPdfModal({ isOpen: true, type, data });
  };

  /* ----------------------------------------------------------- render -- */

  // Verificando se existe sessão salva antes de decidir entre login e app.
  if (verificandoSessao) {
    return (
      <div className="altura-viewport w-full flex items-center justify-center bg-[#f4f6fa]">
        <div className="flex flex-col items-center gap-3">
          <Loader2 className="w-8 h-8 text-[#004276] animate-spin" />
          <p className="text-sm font-semibold text-slate-500">Carregando…</p>
        </div>
      </div>
    );
  }

  if (currentUser?.trocarSenha) {
    return <TrocaSenhaObrigatoria onSair={() => void handleLogout()} />;
  }

  if (!currentUser) {
    return (
      <>
        <LoginView onLoginSuccess={handleLogin} showToast={showToast} />
        <ToastContainer toasts={toasts} onClose={removeToast} />
      </>
    );
  }

  if (erroCarga) {
    return (
      <div className="altura-viewport w-full flex items-center justify-center bg-[#f4f6fa] p-6">
        <div className="max-w-md text-center bg-white border border-slate-200 rounded-xl p-8 shadow-sm">
          <WifiOff className="w-10 h-10 text-red-500 mx-auto mb-4" />
          <h2 className="font-extrabold text-lg text-slate-900 mb-2">Falha ao carregar os dados</h2>
          <p className="text-sm text-slate-600 mb-6">{erroCarga}</p>
          <div className="flex gap-2 justify-center">
            <button
              onClick={() => void carregarDados()}
              className="px-4 py-2 rounded-lg bg-[#004276] text-white text-sm font-bold hover:bg-[#003158]"
            >
              Tentar novamente
            </button>
            <button
              onClick={() => void handleLogout()}
              className="px-4 py-2 rounded-lg border border-slate-300 text-slate-700 text-sm font-bold hover:bg-slate-50"
            >
              Sair
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (carregando && leads.length === 0) {
    return (
      <div className="altura-viewport w-full flex items-center justify-center bg-[#f4f6fa]">
        <div className="flex flex-col items-center gap-3">
          <Loader2 className="w-8 h-8 text-[#004276] animate-spin" />
          <p className="text-sm font-semibold text-slate-500">Carregando o CRM…</p>
        </div>
      </div>
    );
  }

  return (
    <div className="altura-viewport w-full overflow-hidden bg-[#f4f6fa] text-slate-800 flex flex-col font-sans antialiased">
      {/* Mobile Top Header Navigation */}
      <header className="md:hidden bg-[#004276] text-white p-4 flex items-center justify-between border-b border-blue-900 sticky top-0 z-30 shadow-md shrink-0">
        <div className="flex items-center gap-2">
          <button
            onClick={() => setIsMobileSidebarOpen(!isMobileSidebarOpen)}
            aria-label={isMobileSidebarOpen ? 'Fechar menu' : 'Abrir menu'}
            aria-expanded={isMobileSidebarOpen}
            aria-controls="menu-principal"
            className="p-1.5 hover:bg-blue-900/60 rounded-lg text-white"
          >
            <Menu className="w-6 h-6" />
          </button>
          <div className="flex items-center gap-2">
            <img src={logoFull} alt="Solar Costa" className="h-6 w-auto" />
          </div>
        </div>

        <div className="flex items-center gap-1">
          <NotificationCenter
            notifications={notifications}
            counts={notifCounts}
            onNavigate={handleNotificationNavigate}
            tone="onDark"
          />
          <div className="text-right">
            <p className="text-xs font-bold leading-none">{currentUser.nome ? currentUser.nome.split(' ')[0] : 'Usuário'}</p>
            <span className="text-[10px] text-[#FFD100] font-semibold">{currentUser.cargo || currentUser.perfil}</span>
          </div>
        </div>
      </header>

      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        <Sidebar
          currentUser={currentUser}
          onLogout={() => void handleLogout()}
          isOpenMobile={isMobileSidebarOpen}
          setIsOpenMobile={setIsMobileSidebarOpen}
        />

        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          <header className="hidden md:flex items-center justify-between gap-3 bg-white border-b border-slate-200 px-6 py-2.5 shrink-0 z-10">
            <span className="text-xs font-semibold text-slate-500 first-letter:uppercase">
              {new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' })}
            </span>
            <div className="flex items-center gap-3">
              {carregando && <Loader2 className="w-4 h-4 text-slate-400 animate-spin" />}
              <NotificationCenter
                notifications={notifications}
                counts={notifCounts}
                onNavigate={handleNotificationNavigate}
                tone="onLight"
              />
              <div className="flex items-center gap-2 pl-3 border-l border-slate-200">
                <div className="w-8 h-8 rounded-full bg-[#004276] text-white text-[11px] font-bold flex items-center justify-center">
                  {currentUser.nome.split(' ').map((p) => p[0]).slice(0, 2).join('').toUpperCase()}
                </div>
                <div className="leading-tight">
                  <p className="text-xs font-bold text-slate-800">{currentUser.nome}</p>
                  <p className="text-[10px] text-slate-400">{currentUser.cargo || currentUser.perfil}</p>
                </div>
              </div>
            </div>
          </header>

          {/*
            `overflow-x-hidden` é deliberado, não decoração.

            Declarar só `overflow-y-auto` faz o outro eixo virar `auto` pela
            especificação — ou seja, o <main> era um contêiner de rolagem
            HORIZONTAL. E como ele fica FORA de <Routes>, é o mesmo nó DOM em
            todas as rotas: o `scrollLeft` não zerava ao navegar, então bastava
            passar por uma tela que estourasse para todas as seguintes
            aparecerem deslocadas e cortadas à direita.

            Travar aqui transforma "a página inteira desliza" em "o componente
            rola". Os que legitimamente rolam de lado — abas do lead, quadro
            kanban, passos da calculadora — têm `overflow-x-auto` próprio e não
            dependem deste elemento.
          */}
          <main className={`flex-1 ${isLeadsPage ? 'overflow-hidden' : 'overflow-y-auto overflow-x-hidden'} px-4 sm:px-6 lg:px-8 py-6 w-full min-h-0`}>
            <div className={`max-w-[1920px] mx-auto w-full ${isLeadsPage ? 'h-full min-h-0' : ''}`}>
              <Suspense
                fallback={
                  <div className="flex items-center justify-center py-24">
                    <Loader2 className="w-7 h-7 text-[#004276] animate-spin" />
                  </div>
                }
              >
              <Routes>
                <Route index element={<Navigate to="/sistema/dashboard" replace />} />

                <Route
                  path="dashboard"
                  element={
                    <DashboardView
                      leads={leads || []}
                      contratos={contratos || []}
                      propostas={propostas || []}
                      lancamentos={lancamentos || []}
                      usuarios={usuarios || []}
                      agendamentos={agendamentos || []}
                      onSaveAgendamento={handleSaveAgendamento}
                      onDeleteAgendamento={handleDeleteAgendamento}
                      onSelectLead={handleSelectLeadDetail}
                      showToast={showToast}
                      onNavigateTab={(tab) => navigate(`/sistema/${tab}`)}
                    />
                  }
                />

                <Route
                  path="agenda"
                  element={
                    <InteractiveCalendar
                      agendamentos={agendamentos || []}
                      leads={leads || []}
                      users={usuarios || []}
                      onSaveAgendamento={handleSaveAgendamento}
                      onDeleteAgendamento={handleDeleteAgendamento}
                      onSelectLead={handleSelectLeadDetail}
                      showToast={showToast}
                    />
                  }
                />

                <Route
                  path="leads"
                  element={
                    <LeadsView
                      leads={leads || []}
                      users={usuarios || []}
                      onSelectLead={(lead) => handleSelectLeadDetail(lead.id)}
                      onUpdateLeadStage={handleUpdateLeadStage}
                      onCreateLead={handleCreateLead}
                      onUpdateLead={handleUpdateLead}
                      onDeleteLead={handleDeleteLead}
                      currentUser={currentUser}
                      showToast={showToast}
                    />
                  }
                />

                <Route
                  path="leads/:leadId"
                  element={
                    <LeadDetailRoute
                      leads={leads}
                      users={usuarios || []}
                      propostas={propostas}
                      contratos={contratos}
                      boletos={boletos}
                      currentUser={currentUser}
                      showToast={showToast}
                      onUpdateLeadStage={handleUpdateLeadStage}
                      onUpdateLead={handleUpdateLead}
                      onDeleteLead={handleDeleteLead}
                      onOpenPDF={handleOpenPDF}
                      onFetchDetalhe={fetchLeadDetalhe}
                    />
                  }
                />

                <Route
                  path="propostas"
                  element={
                    <ProposalsListView
                      propostas={propostas}
                      onNovaProposta={handleOpenNewProposal}
                      onContinuarProposta={handleContinuarProposta}
                      onDeleteProposta={handleDeleteProposal}
                      onOpenPDF={handleOpenPDF}
                      currentUser={currentUser}
                      showToast={showToast}
                    />
                  }
                />

                <Route
                  path="propostas/nova"
                  element={
                    <NovaPropostaRoute
                      propostas={propostas}
                      produtos={produtos}
                      kits={kits}
                      leads={leads}
                      config={config}
                      onSaveProposal={handleSaveProposal}
                      onOpenPDF={handleOpenPDF}
                      currentUser={currentUser}
                      showToast={showToast}
                    />
                  }
                />

                <Route
                  path="propostas/:propostaId/editar"
                  element={
                    <EditarPropostaRoute
                      propostas={propostas}
                      produtos={produtos}
                      kits={kits}
                      leads={leads}
                      config={config}
                      onSaveProposal={handleSaveProposal}
                      onOpenPDF={handleOpenPDF}
                      currentUser={currentUser}
                      showToast={showToast}
                    />
                  }
                />

                <Route
                  path="contratos"
                  element={
                    <ContractsView
                      contratos={contratos}
                      procuracoes={procuracoes}
                      leads={leads}
                      propostas={propostas}
                      onSalvarContrato={handleSalvarContrato}
                      onAssinarContrato={handleAssinarContrato}
                      onDeleteContract={handleDeleteContract}
                      onSalvarProcuracao={handleSalvarProcuracao}
                      onAssinarProcuracao={handleAssinarProcuracao}
                      onDeleteProcuracao={handleDeleteProcuracao}
                      config={config}
                      onConfigAlterada={setConfig}
                      onOpenPDF={handleOpenPDF}
                      currentUser={currentUser}
                      showToast={showToast}
                    />
                  }
                />

                <Route
                  path="financeiro"
                  element={
                    <FinancialView
                      boletos={boletos}
                      lancamentos={lancamentos}
                      contratos={contratos}
                      onSaveBoleto={handleSaveBoleto}
                      onDeleteBoleto={handleDeleteBoleto}
                      onAddLancamento={handleAddLancamento}
                      onEmitirBoletoBB={handleEmitirBoletoBB}
                      onOpenPDF={handleOpenPDF}
                      currentUser={currentUser}
                      showToast={showToast}
                    />
                  }
                />

                <Route
                  path="parametros/placas" element={<PlacasView />} />
                <Route path="parametros/aparelhos" element={<AparelhosView />} />
                <Route path="dimensionamento-off-grid" element={<OffGridView podeSalvar={currentUser.cargo==='Administrador'||!!currentUser.permissoes?.emitirPropostas} />} />
                <Route
                  path="parametros/produtos"
                  element={
                    <SuppliersProductsView
                      mode="produtos"
                      produtos={produtos}
                      fornecedores={fornecedores}
                      kits={kits}
                      onSaveProduto={handleSaveProduto}
                      onDeleteProduto={handleDeleteProduto}
                      onSaveFornecedor={handleSaveFornecedor}
                      onDeleteFornecedor={handleDeleteFornecedor}
                      onSaveKit={handleSaveKit}
                      onDeleteKit={handleDeleteKit}
                      currentUser={currentUser}
                      showToast={showToast}
                    />
                  }
                />
                <Route
                  path="parametros/kits"
                  element={
                    <SuppliersProductsView
                      mode="kits"
                      produtos={produtos}
                      fornecedores={fornecedores}
                      kits={kits}
                      onSaveProduto={handleSaveProduto}
                      onDeleteProduto={handleDeleteProduto}
                      onSaveFornecedor={handleSaveFornecedor}
                      onDeleteFornecedor={handleDeleteFornecedor}
                      onSaveKit={handleSaveKit}
                      onDeleteKit={handleDeleteKit}
                      currentUser={currentUser}
                      showToast={showToast}
                    />
                  }
                />
                <Route
                  path="produtos"
                  element={<Navigate to="/sistema/parametros/produtos" replace />}
                />
                <Route
                  path="kits"
                  element={<Navigate to="/sistema/parametros/kits" replace />}
                />
                <Route
                  path="fornecedores"
                  element={
                    <SuppliersProductsView
                      mode="fornecedores"
                      produtos={produtos}
                      fornecedores={fornecedores}
                      kits={kits}
                      onSaveProduto={handleSaveProduto}
                      onDeleteProduto={handleDeleteProduto}
                      onSaveFornecedor={handleSaveFornecedor}
                      onDeleteFornecedor={handleDeleteFornecedor}
                      onSaveKit={handleSaveKit}
                      onDeleteKit={handleDeleteKit}
                      currentUser={currentUser}
                      showToast={showToast}
                    />
                  }
                />

                <Route
                  path="usuarios"
                  element={
                    <UsersView
                      usuarios={usuarios}
                      onSaveUser={handleSaveUser}
                      onDeleteUser={handleDeleteUser}
                      currentUser={currentUser}
                      showToast={showToast}
                    />
                  }
                />

                <Route
                  path="obras"
                  element={
                    <ObrasView
                      obras={obras || []}
                      contratos={contratos || []}
                      propostas={propostas || []}
                      produtos={produtos || []}
                      users={usuarios || []}
                      currentUser={currentUser}
                      onSaveObra={handleSaveObra}
                      onDeleteObra={handleDeleteObra}
                      onBaixarEstoque={handleBaixarEstoque}
                      showToast={showToast}
                    />
                  }
                />

                <Route
                  path="relatorios"
                  element={
                    <ReportsView
                      leads={leads || []}
                      contratos={contratos || []}
                      propostas={propostas || []}
                      boletos={boletos || []}
                      lancamentos={lancamentos || []}
                      usuarios={usuarios || []}
                      currentUser={currentUser}
                      showToast={showToast}
                    />
                  }
                />

                <Route
                  path="auditoria"
                  element={
                    <AuditTrailView
                      audit={auditLog}
                      usuarios={usuarios || []}
                      currentUser={currentUser}
                      onClear={() => showToast('Trilha imutável', 'info', 'A auditoria é append-only e não pode ser apagada pelo sistema.')}
                      showToast={showToast}
                    />
                  }
                />

                {/* O servidor barra de qualquer jeito (exigirPermissao no
                    /api/site); isto é só para o link direto não abrir uma tela
                    que vai falhar em toda ação. */}
                <Route
                  path="site"
                  element={
                    currentUser.cargo === 'Administrador' || currentUser.permissoes?.gerenciarSite ? (
                      <SiteConfigView currentUser={currentUser} showToast={showToast} />
                    ) : (
                      <Navigate to="/sistema/dashboard" replace />
                    )
                  }
                />

                {/* Editor visual. Rota irmã, e não aninhada em "site", porque
                    ele ocupa o viewport inteiro (pinta fixed inset-0) em vez
                    de viver dentro do painel — mesma escolha do EditorTelhado. */}
                <Route
                  path="site/editor"
                  element={
                    currentUser.cargo === 'Administrador' || currentUser.permissoes?.gerenciarSite ? (
                      <EditorVisual currentUser={currentUser} showToast={showToast} />
                    ) : (
                      <Navigate to="/sistema/dashboard" replace />
                    )
                  }
                />

                {/* Mesmo raciocínio do /sistema/site acima: o servidor barra
                    de qualquer jeito, isto só evita abrir uma tela que vai
                    falhar em toda ação. */}
                <Route
                  path="whatsapp"
                  element={
                    currentUser.cargo === 'Administrador' || currentUser.permissoes?.usarWhatsapp ? (
                      <WhatsAppView
                        currentUser={currentUser}
                        showToast={showToast}
                        leads={leads}
                        propostas={propostas}
                        contratos={contratos}
                        procuracoes={procuracoes}
                        envioProcuracaoAtivo={!!config?.procuracao_envio_ativo}
                      />
                    ) : (
                      <Navigate to="/sistema/dashboard" replace />
                    )
                  }
                />

                <Route path="*" element={<Navigate to="/sistema/dashboard" replace />} />
              </Routes>
              </Suspense>
            </div>
          </main>
        </div>
      </div>

      {pdfModal.isOpen && (
        <Suspense
          fallback={
            <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center">
              <Loader2 className="w-8 h-8 text-white animate-spin" />
            </div>
          }
        >
          <PDFModal
            type={pdfModal.type}
            data={pdfModal.data}
            empresa={config?.empresa}
            onSalvarGarantias={pdfModal.type === 'proposta' ? async (garantiasEquipamentos, observacoes) => {
              const salva = await handleSaveProposal({ ...(pdfModal.data as Proposta), garantiasEquipamentos, observacoes });
              if (!salva) return false;
              setPdfModal(atual => ({ ...atual, data: salva }));
              return true;
            } : undefined}
            onClose={() => setPdfModal({ isOpen: false, type: 'proposta', data: null })}
          />
        </Suspense>
      )}

      <ToastContainer toasts={toasts} onClose={removeToast} />
    </div>
  );
}
