// Tool registry for the MCP server.
// Round 2: foundation tools (aceleriq_health, aceleriq_capabilities).
// Round 3: read-only tools over existing Aceleriq OS data.
// Never mutates data. Never touches api-gateway.

import { z } from 'https://esm.sh/zod@3.23.8';
import type { AuthContext } from './mcp-auth.ts';
import {
  dataScopeAllowsTool,
  isRestrictedApiKeyIdentityScope,
  RESTRICTED_API_KEY_IDENTITY_TOOLS,
} from './mcp-security.ts';
import { MCP_VERSION } from './mcp-release.ts';
import {
  ALLOWED_ENTITY_TYPES,
  fetchEntity,
  getBriefing,
  getClientContext,
  getClientDossier,
  getFile as getPanelFile,
  getProject,
  getReport,
  getWorkspaceNode,
  listBriefings,
  listClients,
  listOpportunities,
  listEditorialCalendar,
  listFiles,
  listProjects,
  listReports,
  listTasks,
  listWeeklyCycle,
  listWorkspaceNodes,
  PUBLISHABLE_DELIVERY_TYPES,
  search,
  getCurrentDossier,
  auditIntegrity,
  getCycleStatus,
  getAgendaStatus,
  db,
} from '../mcp-server/modulos/aceleriq-read-services.ts';
import {
  OPERATOR_EVENTS,
  operatorBoard,
  operatorAssign,
  operatorChecklist,
  operatorProposeAssignee,
  operatorRequestApproval,
  centralReviewFila,
  centralReviewPreparar,
  centralReviewDecidir,
  centralReviewMarcarEnviado,
  operatorDigest,
  operatorOrganize,
  operatorQueue,
  operatorRegister,
  operatorReport,
  studioDraft,
  studioRead,
  vaultOverview,
} from '../mcp-server/modulos/aceleriq-operators-services.ts';
import { operatorDiary } from '../mcp-server/modulos/diario.ts';
import { agentConversationsTool, agentHandoffTool } from './mcp-agentes-das-mesas.ts';
import { browserActTool, browserSessionTool } from '../mcp-server/modulos/mcp-navegador.ts';
import { navegadorDoPcTool } from '../mcp-server/modulos/mcp-navegador-do-pc.ts';
import { FERRAMENTAS_DO_PAINEL_INTEIRO, ligarCatalogo } from '../mcp-server/modulos/painel-inteiro.ts';
import { FERRAMENTAS_DO_LAB_CANVAS } from '../mcp-server/modulos/lab-canvas.ts';
import { FERRAMENTAS_DE_ANUNCIOS } from '../mcp-server/modulos/anuncios-registro.ts';
import { FERRAMENTAS_DE_WORKSPACE_E_PERFIS } from '../mcp-server/modulos/workspace-e-perfis.ts';
import { FERRAMENTAS_DA_CENTRAL } from '../mcp-server/modulos/central-de-skills.ts';
import { FERRAMENTAS_DO_ESCRITORIO } from '../mcp-server/modulos/escritorio.ts';
import { FERRAMENTAS_DAS_REGRAS } from '../mcp-server/modulos/regras-permanentes.ts';
import { FERRAMENTAS_DAS_AUTOMACOES } from '../mcp-server/modulos/automacoes.ts';
import { FERRAMENTA_DO_DONO_NO_ESCRITORIO } from '../mcp-server/modulos/escritorio-dono.ts';
import { FERRAMENTAS_DO_INTERMEDIADOR } from '../mcp-server/modulos/intermediador.ts';
import { FERRAMENTAS_DOS_GRUPOS } from '../mcp-server/modulos/grupos-leitura.ts';
import { FERRAMENTAS_DA_AUDITORIA_DE_ASSINATURAS } from '../mcp-server/modulos/auditoria-assinaturas.ts';
import { FERRAMENTA_DE_REAGENDAR } from '../mcp-server/modulos/reagendar-publicacao.ts';
import { FERRAMENTA_DE_CANCELAR } from '../mcp-server/modulos/cancelar-publicacao.ts';
import { FERRAMENTA_DE_CRIAR_PUBLICACAO } from '../mcp-server/modulos/criar-publicacao-de-aprovado.ts';
import { FERRAMENTA_DE_APROVACAO_INTERNA } from '../mcp-server/modulos/registrar-aprovacao-interna.ts';
import { comAudioEMusica, FERRAMENTAS_DE_AUDIO_INSTAGRAM } from '../mcp-server/modulos/audio-instagram.ts';
import { FERRAMENTA_DE_AGRUPAR_CARROSSEL } from '../mcp-server/modulos/arquivos-agrupar-carrossel.ts';
import { FERRAMENTA_DE_POST_DE_ARQUIVO } from '../mcp-server/modulos/agenda-post-de-arquivo.ts';
import { FERRAMENTA_DE_ENVIAR_ARQUIVO } from '../mcp-server/modulos/arquivos-enviar-para-aprovacao.ts';
import { FERRAMENTAS_DO_PROJETO_RESTRITO } from '../mcp-server/modulos/projeto-restrito.ts';
import { isProjectOnlyTool, projectGrantAllowsTool } from './mcp-project-access.ts';
import { FERRAMENTA_META_CONEXOES_ESTADO } from '../mcp-server/modulos/meta-conexoes-estado.ts';
import { FERRAMENTAS_DO_EMAIL } from '../mcp-server/modulos/email-profissional.ts';
import { FERRAMENTA_DE_AJUSTAR_FORMATO, FERRAMENTA_DE_EDITAR_LEGENDA } from '../mcp-server/modulos/editar-legenda-publicacao.ts';
import { FERRAMENTAS_DE_PRECISA_DE_VOCE_E_REVISAO } from '../mcp-server/modulos/precisa-de-voce-e-revisao.ts';
import {
  CLASSES_DO_LEAD,
  ETAPAS_DO_FUNIL,
  ORIGENS_DO_LEAD,
  TIPOS_DE_ATIVIDADE,
  addOpportunityNote,
  archiveOpportunity,
  completeCommercialActivity,
  createCommercialActivity,
  createOpportunity,
  deleteOpportunity,
  getOpportunity,
  listCommercialActivities,
  listCommercialOrganizations,
  moveOpportunity,
  updateOpportunity,
  upsertCommercialContact,
  upsertCommercialOrganization,
  CANAIS_DA_MENSAGEM,
  comercialAtribuirAgente,
  comercialAvisarCaixa,
  comercialFila,
  comercialMaquinaBuscar,
  comercialMaquinaCandidatos,
  comercialRegistrarFato,
  comercialRegistrarMensagem,
} from '../mcp-server/modulos/aceleriq-commercial-services.ts';
import { comercialBolsoLiberar, comercialBolsoPedir, comercialPedirProposta } from '../mcp-server/modulos/comercial-conduzir.ts';
import { comercialCobrar, comercialEntradaNova, comercialFalar, comercialHorarios, comercialMarcarReuniao, comercialRepasseMarcar, comercialRepasses } from '../mcp-server/modulos/comercial-fechar.ts';
import { TIPOS_DE_EVIDENCIA, type TipoDeEvidencia } from './comercial-evidencia.ts';
import {
  getFinanceAdsInvestment,
  getFinanceCapital,
  getFinanceCashFlow,
  listFinanceHistory,
  listFinanceMensalidades,
} from '../mcp-server/modulos/aceleriq-finance-fluxo.ts';
import {
  getFinanceDashboard,
  listFinanceExpenses,
  listFinanceProjectPayments,
} from '../mcp-server/modulos/aceleriq-finance-dashboard.ts';
import {
  getFinanceBilling,
  getFinanceOverview,
  listFinanceClientSummaries,
  listFinanceEntries,
  listFinancePlans,
  listFinanceRecurringRules,
} from '../mcp-server/modulos/aceleriq-finance-services.ts';
import {
  bridgeStatus,
  bridgeStatusPublic,
  CONTEXT_ORDER,
  getContextBundle,
  getFile,
  getBridgePulse,
  INBOX_PREFIX,
  listInboxPending,
  listRecentCommits,
  proposeUpdate,
  searchCode,
  SecondBrainError,
} from './second-brain-github.ts';
import {
  completeTask,
  completeTaskSchema,
  archiveProject,
  archiveProjectSchema,
  createEditorialItem,
  createEditorialItemSchema,
  createProject,
  createProjectSchema,
  reopenTask,
  reopenTaskSchema,
  restoreProject,
  restoreProjectSchema,
  updateClient,
  updateClientSchema,
  createReportDraft,
  createReportDraftSchema,
  createTask,
  createTaskSchema,
  EDITORIAL_DELIVERY_TYPE_VALUES,
  TASK_DELIVERY_TYPE_VALUES,
  updateProject,
  updateProjectSchema,
  updateTask,
  updateTaskSchema,
  upsertCurrentDossier,
  upsertCurrentDossierSchema,
  deleteTask,
  deleteTaskSchema,
  linkProjectToClient,
  linkProjectToClientSchema,
  registerDossierProgress,
  registerDossierProgressSchema,
  WriteError,
} from './mcp-write-services.ts';
import {
  cancelContract,
  cancelContractSchema,
  createContract,
  createContractSchema,
  getContract,
  getContractSchema,
  listContracts,
  listContractsSchema,
  updateContract,
  updateContractSchema,
} from '../mcp-server/modulos/mcp-contracts-services.ts';

// Lista de escopos: fonte única em mcp-scope-list.ts (o metadata OAuth lê de lá
// sem puxar o catálogo). Reexportada aqui para os importadores de sempre.
import { ALL_SCOPES, type ToolScope } from './mcp-scope-list.ts';
export { ALL_SCOPES };
export type { ToolScope };

// Human-readable descriptions for the OAuth consent screen and audit logs.
export const SCOPE_DESCRIPTIONS: Record<ToolScope, { title: string; description: string; sensitive?: boolean }> = {
  'aceleriq:read': { title: 'Leitura ampla', description: 'Ler todos os dados operacionais (clientes, projetos, tarefas, relatórios, briefings, arquivos).' },
  'aceleriq:write': { title: 'Escrita operacional', description: 'Criar/atualizar tarefas, rascunhos de relatórios e ajustes de projetos.', sensitive: true },
  'aceleriq:finance': { title: 'Financeiro', description: 'Acessar informações financeiras agregadas.', sensitive: true },
  'clients:read': { title: 'Clientes — leitura', description: 'Listar e visualizar contextos de clientes.' },
  'clients:write': { title: 'Clientes — dossiê', description: 'Atualizar o dossiê de contexto do cliente com versão e histórico e registrar aprendizados no cérebro do cliente (sem duplicar). Não cria nem apaga clientes.', sensitive: true },
  'projects:read': { title: 'Projetos — leitura', description: 'Listar e detalhar projetos.' },
  'projects:write': { title: 'Projetos — escrita', description: 'Atualizar prazo, status, progresso, escopo e objetivos de projetos.', sensitive: true },
  'tasks:read': { title: 'Tarefas — leitura', description: 'Listar tarefas do Kanban.' },
  'tasks:write': { title: 'Tarefas — escrita', description: 'Criar, editar e concluir tarefas.', sensitive: true },
  'editorial:read': { title: 'Calendário editorial — leitura', description: 'Ler somente entregas publicáveis e seus planos editoriais dentro dos clientes autorizados.' },
  'editorial:write': { title: 'Linha editorial — criação', description: 'Criar tarefas de produção publicáveis vinculadas a cliente e projeto. Não aprova, agenda nem publica.', sensitive: true },
  'reports:read': { title: 'Relatórios — leitura', description: 'Listar e ler relatórios publicados.' },
  'reports:write': { title: 'Relatórios — escrita', description: 'Criar rascunhos de relatórios.', sensitive: true },
  'briefings:read': { title: 'Briefings — leitura', description: 'Listar e ler briefings enviados.' },
  'files:read': { title: 'Arquivos — leitura', description: 'Consultar arquivos e conteúdos não restritos dos clientes autorizados.' },
  'files:write': { title: 'Arquivos — escrita', description: 'Anexar arquivos, criar versões e atualizar seus metadados.', sensitive: true },
  'files:sensitive:read': { title: 'Arquivos sensíveis — leitura', description: 'Ler contratos, documentos societários e outros arquivos marcados como confidenciais ou restritos.', sensitive: true },
  'files:archive': { title: 'Arquivos — arquivar/restaurar', description: 'Arquivar e restaurar arquivos, mantendo o histórico.', sensitive: true },
  'workspace:read': { title: 'Workspace — leitura', description: 'Navegar pastas e nós do Workspace interno.' },
  'commercial:read': { title: 'Comercial — leitura', description: 'Ler o funil comercial interno: oportunidades, classe, qualificação, responsável e prazos. Área da casa, nunca visível a cliente.' },
  'commercial:write': { title: 'Comercial — escrita', description: 'Criar e editar negócios do funil, mover de etapa, anotar conversas, agendar e concluir atividades, cadastrar empresas e contatos. Área da casa; chave restrita a cliente não alcança.', sensitive: true },
  'contracts:read': { title: 'Contratos — leitura', description: 'Listar e detalhar contratos e status de assinatura.' },
  'contracts:write': { title: 'Contratos — rascunhos', description: 'Criar, atualizar e cancelar somente rascunhos completamente não assinados e nunca enviados. Não permite assinar, aprovar, enviar ou publicar contratos.', sensitive: true },
  'memory:read': { title: 'Segundo Cérebro — leitura', description: 'Consultar contexto, arquivos e commits do repositório de memória.' },
  'memory:propose': { title: 'Segundo Cérebro — propor', description: 'Criar propostas .md no inbox do OpenClaw (nunca sobrescreve arquivos).', sensitive: true },
  'memory:write': { title: 'Central e Segundo Cérebro — escrever', description: 'Publicar skills e conectores na Central de Skills e criar ou editar notas do segundo cérebro (cada gravação vira commit; memória consolidada continua só pela revisão diária).', sensitive: true },
  'mesas:write': { title: 'Mesas: agir', description: 'Agir nas mesas com a sessão da pessoa conectada (OAuth): pedir conteúdo e gravar na agenda, criar e editar campanha, briefing e imagens, salvar oferta da Mesa Ads e mandar peça para aprovação. Cada mesa confere acesso e regra como na tela. Não publica, não agenda post e não gasta verba de anúncio.', sensitive: true },
  'escritorio:write': { title: 'Escritório: falar como dono', description: 'Ler e escrever no Escritório dos agentes como o dono, fora do painel (app do Hermes). Nenhum outro escopo concede este; não alcança cliente, gasto nem publicação.', sensitive: true },
  'automacoes:write': { title: 'Automações: ligar e desligar', description: 'Ligar ou desligar fluxos do n8n de produção, com confirmação e motivo registrados. Nenhum outro escopo concede este.', sensitive: true },
  'escritorio:identity': { title: 'Escritório: só identidade', description: 'Chave API restrita confere apenas quem ela é no Escritório (aceleriq_escritorio_entrar). Não abre caixa, organograma, outros agentes nem outra ferramenta; OAuth não recebe este escopo.' },
  'admin': { title: 'Administrador', description: 'Bypass total de escopo. Concede acesso a todas as ferramentas.', sensitive: true },
};

// Aggregate scopes expand into granular scopes at authorization time. This
// keeps existing API keys with `aceleriq:read`/`aceleriq:write` working while
// letting OAuth clients ask for exactly what they need.
export const SCOPE_EXPANSIONS: Partial<Record<ToolScope, ToolScope[]>> = {
  'aceleriq:read': [
    'clients:read', 'projects:read', 'tasks:read',
    'reports:read', 'briefings:read', 'files:read',
    'workspace:read', 'contracts:read', 'editorial:read',
    'commercial:read',
    // Decisão do dono (27/08): o financeiro abre para TODA credencial
    // interna de leitura, sem marcação por chave. A separação por
    // consentimento era regra do implementador e virou atrito real — o
    // agente do GPT ficou dias sem ver o caixa por falta de um checkbox.
    // O que continua de pé, e é o que protege de verdade: chave restrita
    // a cliente NUNCA alcança o financeiro (as ferramentas não estão na
    // lista tenant-scoped, e o despachante nega por padrão), e não existe
    // escrita financeira pelo MCP.
    'aceleriq:finance',
  ],
  'aceleriq:write': [
    'projects:write', 'tasks:write', 'reports:write', 'files:write',
    'editorial:write', 'clients:write', 'commercial:write',
    // MCP 2.3: agir nas mesas. Só roda com sessão de pessoa (OAuth); chave
    // de API recebe a recusa explicada na própria ferramenta.
    'mesas:write',
  ],
};

export function expandScopes(granted: readonly string[]): Set<string> {
  const out = new Set<string>();
  for (const s of granted) {
    out.add(s);
    const exp = SCOPE_EXPANSIONS[s as ToolScope];
    if (exp) for (const e of exp) out.add(e);
  }
  return out;
}

// Granular scope tagging per tool. Applied at TOOLS export time so we don't
// have to touch every makeRead(...) call site.
export const GRANULAR_SCOPE_BY_TOOL: Record<string, ToolScope> = {
  aceleriq_list_clients: 'clients:read',
  aceleriq_get_client_context: 'clients:read',
  aceleriq_get_current_dossier: 'clients:read',
  aceleriq_upsert_current_dossier: 'clients:write',
  aceleriq_update_client: 'clients:write',
  aceleriq_list_projects: 'projects:read',
  aceleriq_get_project: 'projects:read',
  aceleriq_create_project: 'projects:write',
  aceleriq_update_project: 'projects:write',
  aceleriq_archive_project: 'projects:write',
  aceleriq_restore_project: 'projects:write',
  aceleriq_reopen_task: 'tasks:write',
  aceleriq_list_tasks: 'tasks:read',
  aceleriq_list_editorial_calendar: 'editorial:read',
  aceleriq_create_editorial_item: 'editorial:write',
  aceleriq_create_task: 'tasks:write',
  aceleriq_update_task: 'tasks:write',
  aceleriq_complete_task: 'tasks:write',
  aceleriq_delete_task: 'tasks:write',
  aceleriq_link_project_to_client: 'projects:write',
  aceleriq_get_agenda_status: 'editorial:read',
  aceleriq_list_reports: 'reports:read',
  aceleriq_get_social_metrics: 'reports:read',
  aceleriq_list_social_posts: 'reports:read',
  aceleriq_get_ads_campaigns: 'reports:read',
  aceleriq_get_ads_creatives: 'reports:read',
  aceleriq_get_ads_performance: 'reports:read',
  aceleriq_mesa_ads_contexto: 'reports:read',
  aceleriq_mesa_foto_contexto: 'files:read',
  // MCP 2.8 (12/10/2026): auditoria e memória da conta de anúncios, diagnóstico do Instagram.
  aceleriq_mesa_ads_saude: 'reports:read',
  aceleriq_instagram_diagnostico: 'reports:read',
  // MCP 2.9 (12/10/2026): Dia Prioritário do cliente.
  aceleriq_dia_prioritario: 'clients:read',
  aceleriq_dia_prioritario_registrar: 'clients:write',
  // MCP 2.10 (14/10/2026): texto do ritual por automação (gasta modelo; não grava nada).
  aceleriq_ritual_redigir: 'reports:write',
  // MCP 2.3: cérebro do cliente e ações nas mesas
  aceleriq_cerebro_do_cliente: 'clients:read',
  aceleriq_cerebro_registrar: 'clients:write',
  aceleriq_client_instruction: 'clients:write',
  aceleriq_mesa_calendario_pedido: 'mesas:write',
  aceleriq_mesa_calendario_gravar: 'mesas:write',
  aceleriq_mesa_campanha_criar: 'mesas:write',
  aceleriq_mesa_campanha_salvar: 'mesas:write',
  aceleriq_mesa_ads_briefing_salvar: 'mesas:write',
  aceleriq_mesa_ads_oferta_salvar: 'mesas:write',
  aceleriq_mesa_ads_oferta_do_contexto: 'mesas:write',
  aceleriq_mesa_enviar_para_aprovacao: 'mesas:write',
  // MCP 2.12 (16/10/2026): Mesa Ads até o gestor.
  aceleriq_mesa_ads_plano_gerar: 'mesas:write',
  aceleriq_mesa_ads_criativos_produzir: 'mesas:write',
  aceleriq_mesa_ads_arte_gerar: 'mesas:write',
  aceleriq_mesa_ads_entregar_ao_gestor: 'mesas:write',
  aceleriq_get_report: 'reports:read',
  aceleriq_create_report_draft: 'reports:write',
  aceleriq_list_briefings: 'briefings:read',
  aceleriq_get_briefing: 'briefings:read',
  aceleriq_list_files: 'files:read',
  aceleriq_get_file: 'files:read',
  aceleriq_list_workspace_nodes: 'workspace:read',
  aceleriq_workspace_mover_arquivo: 'files:write',
  aceleriq_workspace_criar_arquivo: 'files:write',
  aceleriq_workspace_link_arquivo: 'workspace:read',
  aceleriq_workspace_retirar_aprovacao: 'files:write',
  aceleriq_reagendar_publicacao: 'editorial:write',
  // MCP 2.53.0 (INF-14): desagenda sem apagar (cancel e, por padrão, reopen para planejada sem data).
  aceleriq_cancelar_publicacao: 'editorial:write',
  // MCP 2.30 (18/11/2026): publicação planejada de post já aprovado, para depois o reagendar.
  aceleriq_criar_publicacao_de_aprovado: 'editorial:write',
  // MCP 2.39.2 (25/11/2026): autoaprovação interna, só o cliente interno AcelerIQ.
  aceleriq_registrar_aprovacao_interna: 'editorial:write',
  // MCP 2.39.3 (26/11/2026): Instagram Audio API (Reels) e música sugerida do post.
  aceleriq_buscar_audios_instagram: 'editorial:read',
  aceleriq_definir_audio_reel: 'editorial:write',
  aceleriq_definir_musica_sugerida: 'editorial:write',
  // MCP 2.38 (20/11/2026): carrossel de Arquivos.
  aceleriq_arquivos_agrupar_carrossel: 'files:write',
  aceleriq_agenda_criar_post_de_arquivo: 'editorial:write',
  aceleriq_arquivos_enviar_para_aprovacao: 'files:write',
  // MCP 2.33 (18/11/2026): e-mail profissional (entradas, migração, avanço, pagamento e conferência).
  aceleriq_email_entradas: 'clients:read',
  aceleriq_email_migracao: 'clients:read',
  aceleriq_email_conferir: 'clients:read',
  aceleriq_email_registrar: 'clients:write',
  aceleriq_email_marcar_pago: 'clients:write',
  aceleriq_editar_legenda_publicacao: 'editorial:write',
  aceleriq_ajustar_formato_publicacao: 'editorial:write',
  // MCP 2.28 (14/11/2026): revisão interna, caixa Precisa de você e pedido ao dono.
  aceleriq_revisar_trabalho_interno: 'mesas:write',
  aceleriq_marcar_precisa_de_voce: 'mesas:write',
  aceleriq_listar_precisa_de_voce: 'clients:read',
  aceleriq_perfis_instagram_gravar: 'clients:write',
  // MCP 2.29 (17/11/2026): listar e arquivar Referências e Concorrentes.
  aceleriq_perfis_instagram_listar: 'clients:read',
  aceleriq_perfis_instagram_arquivar: 'clients:write',
  aceleriq_list_opportunities: 'commercial:read',
  aceleriq_get_opportunity: 'commercial:read',
  aceleriq_list_commercial_activities: 'commercial:read',
  aceleriq_list_commercial_organizations: 'commercial:read',
  aceleriq_create_opportunity: 'commercial:write',
  aceleriq_update_opportunity: 'commercial:write',
  aceleriq_move_opportunity: 'commercial:write',
  aceleriq_add_opportunity_note: 'commercial:write',
  aceleriq_archive_opportunity: 'commercial:write',
  aceleriq_delete_opportunity: 'commercial:write',
  aceleriq_create_commercial_activity: 'commercial:write',
  aceleriq_complete_commercial_activity: 'commercial:write',
  aceleriq_upsert_commercial_organization: 'commercial:write',
  aceleriq_upsert_commercial_contact: 'commercial:write',
  aceleriq_comercial_fila: 'commercial:read',
  aceleriq_comercial_maquina_candidatos: 'commercial:read',
  aceleriq_comercial_registrar_mensagem: 'commercial:write',
  aceleriq_comercial_avisar_caixa: 'commercial:write',
  aceleriq_comercial_registrar_fato: 'commercial:write',
  aceleriq_comercial_atribuir_agente: 'commercial:write',
  aceleriq_comercial_maquina_buscar: 'commercial:write',
  aceleriq_comercial_pedir_proposta: 'commercial:write',
  aceleriq_comercial_bolso_pedir: 'commercial:write',
  aceleriq_comercial_entrada_nova: 'commercial:write',
  aceleriq_comercial_cobrar: 'commercial:write',
  aceleriq_comercial_repasses: 'commercial:read',
  aceleriq_comercial_repasse_marcar: 'commercial:write',
  aceleriq_comercial_horarios: 'commercial:read',
  aceleriq_comercial_marcar_reuniao: 'commercial:write',
  aceleriq_comercial_falar: 'commercial:write',
  aceleriq_comercial_bolso_liberar: 'commercial:write',
  aceleriq_get_workspace_node: 'workspace:read',
};

export interface ToolDefinition {
  name: string;
  title?: string;
  description: string;
  scopes: readonly ToolScope[]; // any-of; empty = public to authenticated
  inputSchema: Record<string, unknown>;
  annotations?: Record<string, unknown>;
  // Ação que pode passar de 150 s (IA ou entrega de arquivo na mesa): o
  // servidor responde com fôlego para a plataforma não derrubar com 504.
  longRunning?: boolean;
  // MCP 2.17: prazo próprio (ms) e cache curto por credencial (s), lidos pelo despachante.
  prazoMs?: number;
  cacheSeg?: number;
  handler: (input: unknown, ctx: AuthContext) => Promise<unknown>;
}

// Single source of truth for the MCP server version. Bumped whenever the
// tool surface changes materially. No `-read` suffix: the server exposes
// read, memory, and scope-gated write tools.
export const SERVER_INFO = {
  name: 'aceleriq-mcp',
  title: 'Aceleriq OS MCP',
  version: MCP_VERSION,
} as const;

// ─── Helpers ──────────────────────────────────────────────────
const READ: readonly ToolScope[] = ['aceleriq:read'];
const READ_ANNOTATIONS = {
  readOnlyHint: true,
  idempotentHint: true,
  destructiveHint: false,
  openWorldHint: false,
};

function makeRead(
  name: string,
  title: string,
  description: string,
  schema: z.ZodTypeAny,
  jsonSchema: Record<string, unknown>,
  fn: (input: any, ctx: AuthContext) => Promise<unknown>,
): ToolDefinition {
  return {
    name,
    title,
    description,
    scopes: READ,
    annotations: READ_ANNOTATIONS,
    inputSchema: jsonSchema,
    handler: async (input, ctx) => {
      const parsed = schema.safeParse(input ?? {});
      if (!parsed.success) {
        throw new Error(`Invalid input: ${parsed.error.issues.map(i => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ')}`);
      }
      return await fn(parsed.data, ctx);
    },
  };
}

/**
 * Leitura financeira: escopo próprio, e só ele.
 *
 * `aceleriq:read` NÃO expande para `aceleriq:finance` (ver SCOPE_EXPANSIONS),
 * então quem tem leitura geral continua sem ver dinheiro: o financeiro é
 * consentimento à parte, marcado como sensível na tela de permissão. E o
 * despachante barra princípio restrito a cliente em ferramenta fora da lista
 * de tenant-scoped — nenhuma daqui está, então finanças da casa não vazam
 * para chave de cliente.
 *
 * Todas são readOnly de verdade: não existe escrita financeira pelo MCP.
 */
const FINANCE: readonly ToolScope[] = ['aceleriq:finance'];

function makeFinanceRead(
  name: string,
  title: string,
  description: string,
  schema: z.ZodTypeAny,
  jsonSchema: Record<string, unknown>,
  fn: (input: any, ctx: AuthContext) => Promise<unknown>,
): ToolDefinition {
  return {
    name,
    title,
    description,
    scopes: FINANCE,
    annotations: READ_ANNOTATIONS,
    inputSchema: jsonSchema,
    handler: async (input, ctx) => {
      const parsed = schema.safeParse(input ?? {});
      if (!parsed.success) {
        throw new Error(`Invalid input: ${parsed.error.issues.map(i => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ')}`);
      }
      return await fn(parsed.data, ctx);
    },
  };
}

/**
 * Teto de pagina que ACOMODA em vez de recusar.
 *
 * O log de auditoria mostrou o defeito mais caro do MCP inteiro: 203
 * chamadas de aceleriq_search e 94 de memory_search falharam por pedirem
 * acima do teto ("Number must be less than or equal to 10"). O agente
 * pedia 50, recebia um erro de validacao e ficava sem resposta nenhuma —
 * quando a resposta certa sempre existiu: os 10 que cabem.
 *
 * Pedir mais do que o maximo e um exagero de quem quer contexto, nao uma
 * tentativa de abuso. Recusar a chamada inteira por isso e hostil e nao
 * protege nada, porque o teto continua valendo do mesmo jeito.
 *
 * O teto CONTINUA sendo respeitado: nunca sai mais que `max`. O que muda e
 * que 50 vira 10 em vez de virar erro. Texto que nao e numero segue sendo
 * recusado — ali o pedido e ambiguo de verdade.
 */
function limite(max: number, min = 1) {
  return z.preprocess((valor) => {
    if (valor === undefined || valor === null || valor === '') return undefined;
    const n = Number(valor);
    if (!Number.isFinite(n)) return valor;
    return Math.min(Math.max(Math.floor(n), min), max);
  }, z.number().int().min(min).max(max).optional());
}

const UUID = z.string().uuid();

function isRealToolDate(value: string): boolean {
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

// ─── Foundation tools (round 2) ───────────────────────────────
const healthTool: ToolDefinition = {
  name: 'aceleriq_health',
  title: 'Aceleriq health',
  description:
    'Verifica se o servidor MCP do Aceleriq OS está acessível. Retorna hora do servidor, nome da chave e escopos concedidos. Sem efeitos colaterais.',
  scopes: [],
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  annotations: READ_ANNOTATIONS,
  handler: (_input, ctx) => Promise.resolve({
    ok: true,
    server: SERVER_INFO.name,
    version: SERVER_INFO.version,
    protocolVersion: '2025-06-18',
    now: new Date().toISOString(),
    tokenSubject: ctx.keyId,
    oauthClientId: ctx.origin,
    key: { id: ctx.keyId, name: ctx.keyName, origin: ctx.origin },
    rawGrantedScopes: ctx.scopes,
    effectiveScopes: Array.from(expandScopes(ctx.scopes)).sort(),
    consentedScopes: ctx.scopes,
    scopes: ctx.scopes,
  }),
};

const capabilitiesTool: ToolDefinition = {
  name: 'aceleriq_capabilities',
  title: 'Aceleriq capabilities',
  description:
    'Descreve o servidor MCP: tools disponíveis para esta chave, escopos concedidos, escopos suportados, contagens agregadas e status do Segundo Cérebro (server-side).',
  scopes: [],
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  annotations: READ_ANNOTATIONS,
  handler: (_input, ctx) => {
    const visible = catalogoDe(ctx)
      .filter(t => authorizeTool(ctx, t))
      .map(t => ({ name: t.name, description: t.description, requiredScopes: t.scopes }));
    const counts = {
      total: TOOLS.length,
      visible: visible.length,
      read: TOOLS.filter(t => t.scopes.includes('aceleriq:read')).length,
      write: TOOLS.filter(t => t.scopes.includes('aceleriq:write')).length,
      contracts_read: TOOLS.filter(t => t.scopes.includes('contracts:read')).length,
      contracts_write: TOOLS.filter(t => t.scopes.includes('contracts:write')).length,
      memory_read: TOOLS.filter(t => t.scopes.includes('memory:read')).length,
      memory_propose: TOOLS.filter(t => t.scopes.includes('memory:propose')).length,
      editorial_read: TOOLS.filter(t => t.scopes.includes('editorial:read')).length,
      editorial_write: TOOLS.filter(t => t.scopes.includes('editorial:write')).length,
      finance: TOOLS.filter(t => t.scopes.includes('aceleriq:finance')).length,
      mesas_write: TOOLS.filter(t => t.scopes.includes('mesas:write')).length,
      public: TOOLS.filter(t => t.scopes.length === 0).length,
    };

    /**
     * O diagnostico de catalogo velho, dito em voz alta.
     *
     * O caso real: tres agentes ficaram em HOLD dizendo "as rotas
     * financeiras nao estao invocaveis neste turno" — e estavam certos.
     * O servidor tinha as 14, mas o adaptador deles guardava a lista de
     * antes. `initialize` declara `listChanged: false` (verdade: nao temos
     * stream para empurrar aviso de mudanca), entao o cliente cacheia e
     * nunca mais pergunta. O catalogo cresce e ninguem avisa.
     *
     * Esta ferramenta e justamente a que o agente confuso chama. Entao ela
     * passa a responder o que ele precisa ouvir: os nomes que ele DEVERIA
     * conseguir chamar e a instrucao exata de como destravar. Sem isto o
     * agente conclui "a ferramenta nao existe" — e fica parado com o dado
     * disponivel do outro lado.
     */
    const nomesVisiveis = visible.map(t => t.name);
    const comoDestravar = nomesVisiveis.length > 0
      ? 'Se alguma tool listada em `tools` aqui NAO aparecer na sua lista de funcoes, o seu adaptador esta com o catalogo antigo em cache: peca tools/list de novo, ou reconecte o conector do Aceleriq OS. O servidor nao empurra aviso de mudanca (listChanged=false), entao a lista so atualiza quando o cliente pergunta.'
      : 'Nenhuma tool visivel para esta credencial: confira os escopos concedidos.';

    // Sem credencial (contexto publico ou sem escopo) o status do Segundo
    // Cerebro sai so como "configurado ou nao"; dono/repo/branch ficam para
    // quem autenticou.
    const semCredencial = ctx.dataScope?.source === 'public' || ctx.scopes.length === 0;
    const secondBrain = semCredencial ? bridgeStatusPublic() : bridgeStatus();

    return Promise.resolve({
      server: SERVER_INFO,
      protocolVersion: '2025-06-18',
      catalogo: {
        tools_no_servidor: TOOLS.length,
        tools_visiveis_para_esta_credencial: visible.length,
        nomes_visiveis: nomesVisiveis,
        como_destravar: comoDestravar,
      },
      mapa_do_painel: MAPA_DO_PAINEL,
      grantedScopes: ctx.scopes,
      supportedScopes: ALL_SCOPES,
      counts,
      secondBrain,
      tools: visible,
    });
  },
};

// ─── Read-only tools (round 3) ────────────────────────────────
const listClientsTool = makeRead(
  'aceleriq_list_clients',
  'Listar clientes',
  'Lista clientes reais do Aceleriq OS (user_roles.role = client + profiles). Suporta busca por nome, empresa ou email, paginação e limite. Consulta somente dados existentes.',
  z.object({
    query: z.string().max(200).optional(),
    limit: limite(500),
    offset: z.number().int().min(0).optional(),
  }).strict(),
  {
    type: 'object',
    properties: {
      query: { type: 'string', description: 'Termo de busca em nome/empresa/email.' },
      limit: { type: 'integer', minimum: 1, maximum: 500, default: 25 },
      offset: { type: 'integer', minimum: 0, default: 0 },
    },
    additionalProperties: false,
  },
  (input, ctx) => listClients(input, ctx),
);

const listOpportunitiesTool = makeRead(
  'aceleriq_list_opportunities',
  'Listar oportunidades comerciais',
  'Lista as oportunidades do funil comercial interno (commercial_leads): classe (cliente_atual, upsell, novo_prospect ou sem_classe), etapa, responsável, próxima ação, prazo, valores propostos e qualificação. Campo vazio significa "não confirmado", nunca zero. Somente leitura de registros existentes; área interna da casa, vazia para chaves restritas a cliente.',
  z.object({
    classe: z.enum(['cliente_atual', 'upsell', 'novo_prospect', 'sem_classe']).optional(),
    etapa: z.enum(['novo', 'contato', 'diagnostico', 'proposta', 'negociacao', 'ganho', 'perdido']).optional(),
    incluir_fechadas: z.boolean().optional(),
    limit: limite(500),
    offset: z.number().int().min(0).optional(),
  }).strict(),
  {
    type: 'object',
    properties: {
      classe: {
        type: 'string',
        enum: ['cliente_atual', 'upsell', 'novo_prospect', 'sem_classe'],
        description: 'Filtra por classe; sem_classe devolve as ainda não confirmadas.',
      },
      etapa: {
        type: 'string',
        enum: ['novo', 'contato', 'diagnostico', 'proposta', 'negociacao', 'ganho', 'perdido'],
        description: 'Filtra pelo estágio do funil.',
      },
      incluir_fechadas: {
        type: 'boolean',
        default: false,
        description: 'Inclui ganho e perdido; por padrão só o funil aberto.',
      },
      limit: { type: 'integer', minimum: 1, maximum: 500, default: 25 },
      offset: { type: 'integer', minimum: 0, default: 0 },
    },
    additionalProperties: false,
  },
  (input, ctx) => listOpportunities(input, ctx),
);

const getClientContextTool = makeRead(
  'aceleriq_get_client_context',
  'Contexto consolidado de cliente',
  'Consolida dados existentes de um cliente: perfil, projetos, tarefas abertas, marcos próximos, briefings, relatórios, arquivos recentes e solicitações. Não altera nenhum registro.',
  z.object({ client_id: UUID }).strict(),
  {
    type: 'object',
    properties: { client_id: { type: 'string', format: 'uuid' } },
    required: ['client_id'],
    additionalProperties: false,
  },
  (input, ctx) => getClientContext(input, ctx),
);

const listProjectsTool = makeRead(
  'aceleriq_list_projects',
  'Listar projetos',
  'Lista projetos existentes com filtros por cliente, status e busca textual (nome/descrição).',
  z.object({
    client_id: UUID.optional(),
    status: z.string().max(64).optional(),
    query: z.string().max(200).optional(),
    limit: limite(500),
    offset: z.number().int().min(0).optional(),
  }).strict(),
  {
    type: 'object',
    properties: {
      client_id: { type: 'string', format: 'uuid' },
      status: { type: 'string' },
      query: { type: 'string' },
      limit: { type: 'integer', minimum: 1, maximum: 500 },
      offset: { type: 'integer', minimum: 0 },
    },
    additionalProperties: false,
  },
  (input, ctx) => listProjects(input, ctx),
);

const getProjectTool = makeRead(
  'aceleriq_get_project',
  'Detalhes de projeto',
  'Retorna projeto, marcos, tarefas, arquivos recentes e relatórios associados.',
  z.object({ project_id: UUID }).strict(),
  {
    type: 'object',
    properties: { project_id: { type: 'string', format: 'uuid' } },
    required: ['project_id'],
    additionalProperties: false,
  },
  (input, ctx) => getProject(input, ctx),
);

const listTasksTool = makeRead(
  'aceleriq_list_tasks',
  'Listar tarefas',
  'Lista tarefas de projetos ativos dentro do escopo de clientes da credencial, com client_id derivado do projeto, paginação completa e filtros por projeto, cliente, status, responsável, tipo de entrega, área ou apenas abertas. include_archived_projects permite consultar o histórico no mesmo escopo; project_archived identifica tarefas desses projetos.',
  z.object({
    project_id: UUID.optional(),
    client_id: UUID.optional(),
    status: z.string().max(64).optional(),
    assigned_to: UUID.optional(),
    delivery_type: z.string().max(64).optional(),
    workstream: z.enum(['general', 'design', 'content', 'video', 'traffic', 'development', 'operations']).optional(),
    only_open: z.boolean().optional(),
    include_archived_projects: z.boolean().optional(),
    limit: limite(500),
    offset: z.number().int().min(0).optional(),
  }).strict(),
  {
    type: 'object',
    properties: {
      project_id: { type: 'string', format: 'uuid' },
      client_id: { type: 'string', format: 'uuid' },
      status: { type: 'string' },
      assigned_to: { type: 'string', format: 'uuid' },
      delivery_type: { type: 'string', enum: [...TASK_DELIVERY_TYPE_VALUES] },
      workstream: { type: 'string', enum: ['general', 'design', 'content', 'video', 'traffic', 'development', 'operations'] },
      only_open: { type: 'boolean' },
      include_archived_projects: { type: 'boolean', description: 'Incluir tarefas de projetos arquivados dentro do mesmo acesso. Padrão: false.' },
      limit: { type: 'integer', minimum: 1, maximum: 500 },
      offset: { type: 'integer', minimum: 0 },
    },
    additionalProperties: false,
  },
  (input, ctx) => listTasks(input, ctx),
);

const listEditorialCalendarTool = makeRead(
  'aceleriq_list_editorial_calendar',
  'Listar calendário editorial',
  'Lista o calendário editorial completo e deduplicado para um client_id autorizado: posts ativos (inclusive standalone) e tarefas publicáveis ainda sem post. Período usa tasks.due_date para tarefas e editorial_publications.scheduled_at para posts; use include_unscheduled para incluir backlog sem agenda no recorte. Anexa conta social e metadados seguros do arquivo ou carrossel, sem tokens, URLs de Storage, caminhos privados, hashes ou notas internas.',
  z.object({
    client_id: UUID,
    project_id: UUID.optional(),
    date_from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(isRealToolDate, { message: 'date_from must be a real calendar date' }).optional(),
    date_to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(isRealToolDate, { message: 'date_to must be a real calendar date' }).optional(),
    format: z.enum(PUBLISHABLE_DELIVERY_TYPES).optional(),
    delivery_type: z.enum(PUBLISHABLE_DELIVERY_TYPES).optional(),
    status: z.enum(['backlog', 'todo', 'doing', 'review', 'approved', 'blocked']).optional(),
    production_status: z.enum(['draft', 'production', 'ready']).optional(),
    publication_status: z.enum(['planned', 'scheduled', 'published', 'failed', 'cancelled']).optional(),
    include_unscheduled: z.boolean().optional(),
    limit: limite(500),
    offset: z.number().int().min(0).optional(),
  }).strict()
    .refine(
      value => !value.date_from || !value.date_to || value.date_to >= value.date_from,
      { message: 'date_to must be on or after date_from' },
    )
    .refine(
      value => !value.format || !value.delivery_type || value.format === value.delivery_type,
      { message: 'format and delivery_type cannot conflict' },
    ),
  {
    type: 'object',
    properties: {
      client_id: { type: 'string', format: 'uuid', description: 'Cliente obrigatório. O servidor aplica o escopo de dados da credencial.' },
      project_id: { type: 'string', format: 'uuid' },
      date_from: { type: 'string', format: 'date', description: 'Data inicial inclusiva. Filtra task.due_date e publication.scheduled_at.' },
      date_to: { type: 'string', format: 'date', description: 'Data final inclusiva. Filtra task.due_date e publication.scheduled_at.' },
      format: { type: 'string', enum: [...EDITORIAL_DELIVERY_TYPE_VALUES], description: 'Formato canônico. design e static cobrem arte estática.' },
      delivery_type: { type: 'string', enum: [...EDITORIAL_DELIVERY_TYPE_VALUES], deprecated: true, description: 'Alias temporário de format.' },
      status: { type: 'string', enum: ['backlog', 'todo', 'doing', 'review', 'approved', 'blocked'], description: 'Status das tarefas publicáveis ainda sem post. done, archived e cancelled nunca entram no calendário.' },
      production_status: { type: 'string', enum: ['draft', 'production', 'ready'], description: 'Etapa dos posts editoriais ativos. Quando informado, tarefas sem post ficam fora.' },
      publication_status: { type: 'string', enum: ['planned', 'scheduled', 'published', 'failed', 'cancelled'], description: 'Status dos planos/publicações ligados ao post. Quando informado, itens sem publicação ficam fora.' },
      include_unscheduled: { type: 'boolean', description: 'Inclui posts ainda sem scheduled_at. Padrão false quando há período e true sem período.' },
      limit: { type: 'integer', minimum: 1, maximum: 500, default: 25 },
      offset: { type: 'integer', minimum: 0, default: 0 },
    },
    required: ['client_id'],
    additionalProperties: false,
  },
  // MCP 2.39.3: post.musica_sugerida e publication.audio_reel entram como campo adicional (sem a migração, nada muda).
  async (input, ctx) => await comAudioEMusica(await listEditorialCalendar(input, ctx)),
);

const getAgendaStatusTool = makeRead(
  'aceleriq_get_agenda_status',
  'Agenda editorial — situação',
  'Situação da agenda editorial de um cliente, já diagnosticada: publicações agendadas nos próximos N dias (com plataforma e título da pauta), publicadas nos últimos 7 dias, pautas prontas sem data (production_status=ready, ativas, sem publicação agendada ou no ar) e pautas ainda sem arte (sem primary_file_id). O campo diagnosis diz em uma frase o que o calendário mostra: "agenda vazia", "conteúdo pronto na gaveta" ou "agenda coberta até dd/mm". Para a lista completa item a item, use aceleriq_list_editorial_calendar.',
  z.object({
    client_id: UUID,
    days: limite(60),
  }).strict(),
  {
    type: 'object',
    properties: {
      client_id: { type: 'string', format: 'uuid' },
      days: { type: 'integer', minimum: 1, maximum: 60, default: 14, description: 'Horizonte em dias para as publicações agendadas.' },
    },
    required: ['client_id'],
    additionalProperties: false,
  },
  (input, ctx) => getAgendaStatus(input, ctx),
);

const listReportsTool = makeRead(
  'aceleriq_list_reports',
  'Listar relatórios',
  'Lista relatórios (metadados) filtrando por cliente ou projeto. Use aceleriq_get_report para o conteúdo completo.',
  z.object({
    client_id: UUID.optional(),
    project_id: UUID.optional(),
    limit: limite(500),
    offset: z.number().int().min(0).optional(),
  }).strict(),
  {
    type: 'object',
    properties: {
      client_id: { type: 'string', format: 'uuid' },
      project_id: { type: 'string', format: 'uuid' },
      limit: { type: 'integer', minimum: 1, maximum: 500 },
      offset: { type: 'integer', minimum: 0 },
    },
    additionalProperties: false,
  },
  (input) => listReports(input),
);

const getReportTool = makeRead(
  'aceleriq_get_report',
  'Detalhes de relatório',
  'Retorna um relatório com métricas, highlights, próximos passos e mídias. Notas internas não são expostas.',
  z.object({ report_id: UUID }).strict(),
  {
    type: 'object',
    properties: { report_id: { type: 'string', format: 'uuid' } },
    required: ['report_id'],
    additionalProperties: false,
  },
  (input) => getReport(input),
);

const listBriefingsTool = makeRead(
  'aceleriq_list_briefings',
  'Listar briefings',
  'Lista briefings existentes com filtros por cliente, projeto ou status de envio.',
  z.object({
    client_id: UUID.optional(),
    project_id: UUID.optional(),
    submitted: z.boolean().optional(),
    limit: limite(500),
    offset: z.number().int().min(0).optional(),
  }).strict(),
  {
    type: 'object',
    properties: {
      client_id: { type: 'string', format: 'uuid' },
      project_id: { type: 'string', format: 'uuid' },
      submitted: { type: 'boolean' },
      limit: { type: 'integer', minimum: 1, maximum: 500 },
      offset: { type: 'integer', minimum: 0 },
    },
    additionalProperties: false,
  },
  (input) => listBriefings(input),
);

const getBriefingTool = makeRead(
  'aceleriq_get_briefing',
  'Detalhes de briefing',
  'Retorna um briefing com as respostas do cliente.',
  z.object({ briefing_id: UUID }).strict(),
  {
    type: 'object',
    properties: { briefing_id: { type: 'string', format: 'uuid' } },
    required: ['briefing_id'],
    additionalProperties: false,
  },
  (input) => getBriefing(input),
);

const listWorkspaceNodesTool = makeRead(
  'aceleriq_list_workspace_nodes',
  'Listar nós do workspace',
  'Lista nós do workspace (arquivos, pastas, vídeos) com filtros por pasta pai, cliente, escopo e tipo. Não retorna URLs assinadas de storage.',
  z.object({
    parent_id: UUID.nullable().optional(),
    client_id: UUID.optional(),
    scope: z.string().max(64).optional(),
    kind: z.string().max(64).optional(),
    limit: limite(500),
    offset: z.number().int().min(0).optional(),
  }).strict(),
  {
    type: 'object',
    properties: {
      parent_id: { type: ['string', 'null'], format: 'uuid' },
      client_id: { type: 'string', format: 'uuid' },
      scope: { type: 'string' },
      kind: { type: 'string' },
      limit: { type: 'integer', minimum: 1, maximum: 500 },
      offset: { type: 'integer', minimum: 0 },
    },
    additionalProperties: false,
  },
  (input) => listWorkspaceNodes(input),
);

const getWorkspaceNodeTool = makeRead(
  'aceleriq_get_workspace_node',
  'Detalhes de nó do workspace',
  'Retorna metadados de um nó do workspace pelo ID.',
  z.object({ node_id: UUID }).strict(),
  {
    type: 'object',
    properties: { node_id: { type: 'string', format: 'uuid' } },
    required: ['node_id'],
    additionalProperties: false,
  },
  (input) => getWorkspaceNode(input),
);

const listFilesTool = makeRead(
  'aceleriq_list_files',
  'Listar arquivos',
  'Lista arquivos com filtros por cliente, projeto, pasta e status. O gate usa os campos persistidos: visibility=internal fica restrito à equipe; visibility=client_shared foi liberado sem decisão; visibility=approval com requires_approval=true segue o status do cliente. Agentes apenas consultam e não aprovam nem publicam.',
  z.object({
    client_id: UUID.optional(),
    project_id: UUID.optional(),
    folder: z.string().max(128).optional(),
    approval_status: z.string().max(64).optional(),
    limit: limite(500),
    offset: z.number().int().min(0).optional(),
  }).strict(),
  {
    type: 'object',
    properties: {
      client_id: { type: 'string', format: 'uuid' },
      project_id: { type: 'string', format: 'uuid' },
      folder: { type: 'string' },
      approval_status: { type: 'string' },
      limit: { type: 'integer', minimum: 1, maximum: 500 },
      offset: { type: 'integer', minimum: 0 },
    },
    additionalProperties: false,
  },
  (input) => listFiles(input),
);

const getFileTool = makeRead(
  'aceleriq_get_file',
  'Detalhes de arquivo',
  'Retorna um arquivo pelo ID com metadados completos e semântica de aprovação enriquecida (approval_state, requires_approval, is_internal_document).',
  z.object({ file_id: UUID }).strict(),
  {
    type: 'object',
    properties: { file_id: { type: 'string', format: 'uuid' } },
    required: ['file_id'],
    additionalProperties: false,
  },
  (input) => getPanelFile(input),
);

const searchTool = makeRead(
  'aceleriq_search',
  'Busca global',
  'Pesquisa textual apenas nas entidades autorizadas do Aceleriq OS: clientes, projetos, tarefas, relatórios, workspace, arquivos, solicitações, marcos. Financeiro não é incluído.',
  z.object({
    query: z.string().min(1).max(200),
    entities: z.array(z.enum(ALLOWED_ENTITY_TYPES as unknown as [string, ...string[]])).max(9).optional(),
    limit_per_entity: limite(10),
  }).strict(),
  {
    type: 'object',
    properties: {
      query: { type: 'string', minLength: 1 },
      entities: {
        type: 'array',
        items: { type: 'string', enum: [...ALLOWED_ENTITY_TYPES] },
      },
      limit_per_entity: { type: 'integer', minimum: 1, maximum: 10, default: 10 },
    },
    required: ['query'],
    additionalProperties: false,
  },
  (input) => search(input),
);

const fetchTool = makeRead(
  'aceleriq_fetch',
  'Buscar entidade por ID',
  'Retorna uma entidade pelo tipo e ID. Tipos permitidos: client, project, task, briefing, report, workspace_node, file, client_request, milestone.',
  z.object({
    type: z.enum(ALLOWED_ENTITY_TYPES as unknown as [string, ...string[]]),
    id: UUID,
  }).strict(),
  {
    type: 'object',
    properties: {
      type: { type: 'string', enum: [...ALLOWED_ENTITY_TYPES] },
      id: { type: 'string', format: 'uuid' },
    },
    required: ['type', 'id'],
    additionalProperties: false,
  },
  (input) => fetchEntity(input),
);

// ─── Second Brain (round 4) ───────────────────────────────────
const MEMORY_READ: readonly ToolScope[] = ['memory:read'];
const MEMORY_PROPOSE: readonly ToolScope[] = ['memory:propose'];

function memoryError(e: unknown): Error {
  if (e instanceof SecondBrainError) {
    return new Error(`second_brain:${e.error.kind} ${JSON.stringify(e.error)}`);
  }
  return e instanceof Error ? e : new Error(String(e));
}

const memoryGetContextTool: ToolDefinition = {
  name: 'memory_get_context',
  title: 'Segundo Cérebro — contexto inicial',
  description:
    'Lê, na ordem oficial (AGENTS_MEMORY_BRIDGE → memory/agent-context.md → MEMORY.md → memory/now.md), o pacote de bootstrap do Segundo Cérebro. Aceita paths adicionais específicos. Nunca escreve.',
  scopes: MEMORY_READ,
  annotations: READ_ANNOTATIONS,
  inputSchema: {
    type: 'object',
    properties: {
      extra_paths: { type: 'array', items: { type: 'string' }, maxItems: 10 },
    },
    additionalProperties: false,
  },
  handler: async (input) => {
    const schema = z.object({ extra_paths: z.array(z.string().min(1).max(256)).max(10).optional() }).strict();
    const parsed = schema.safeParse(input ?? {});
    if (!parsed.success) throw new Error(`Invalid input: ${parsed.error.message}`);
    try {
      const bundle = await getContextBundle(parsed.data.extra_paths);
      return { source: 'github', ...bundle, bridge: bridgeStatus() };
    } catch (e) { throw memoryError(e); }
  },
};

const memorySearchTool: ToolDefinition = {
  name: 'memory_search',
  title: 'Segundo Cérebro — busca',
  description: 'Busca textual (GitHub Code Search) restrita ao repositório do Segundo Cérebro. Sem escrita.',
  scopes: MEMORY_READ,
  annotations: READ_ANNOTATIONS,
  inputSchema: {
    type: 'object',
    properties: {
      query: { type: 'string', minLength: 2, maxLength: 200 },
      limit: { type: 'integer', minimum: 1, maximum: 25 },
    },
    required: ['query'],
    additionalProperties: false,
  },
  handler: async (input) => {
    const schema = z.object({ query: z.string().min(2).max(200), limit: limite(25) }).strict();
    const parsed = schema.safeParse(input ?? {});
    if (!parsed.success) throw new Error(`Invalid input: ${parsed.error.message}`);
    try { return { results: await searchCode(parsed.data.query, parsed.data.limit ?? 10) }; }
    catch (e) { throw memoryError(e); }
  },
};

const memoryFetchTool: ToolDefinition = {
  name: 'memory_fetch',
  title: 'Segundo Cérebro — fetch de arquivo',
  description: 'Lê um arquivo específico do repositório do Segundo Cérebro. Path relativo obrigatório; recusa traversal e paths absolutos. Sem escrita.',
  scopes: MEMORY_READ,
  annotations: READ_ANNOTATIONS,
  inputSchema: {
    type: 'object',
    properties: {
      path: { type: 'string', minLength: 1, maxLength: 512 },
      ref: { type: 'string', minLength: 1, maxLength: 128 },
    },
    required: ['path'],
    additionalProperties: false,
  },
  handler: async (input) => {
    const schema = z.object({ path: z.string().min(1).max(512), ref: z.string().min(1).max(128).optional() }).strict();
    const parsed = schema.safeParse(input ?? {});
    if (!parsed.success) throw new Error(`Invalid input: ${parsed.error.message}`);
    try { return await getFile(parsed.data.path, parsed.data.ref); }
    catch (e) { throw memoryError(e); }
  },
};

const memoryListPendingTool: ToolDefinition = {
  name: 'memory_list_pending_proposals',
  title: 'Segundo Cérebro — propostas pendentes',
  description: `Lista propostas .md aguardando revisão do OpenClaw em ${INBOX_PREFIX}. Sem escrita.`,
  scopes: MEMORY_READ,
  annotations: READ_ANNOTATIONS,
  inputSchema: {
    type: 'object',
    properties: { limit: { type: 'integer', minimum: 1, maximum: 500 } },
    additionalProperties: false,
  },
  handler: async (input) => {
    const schema = z.object({ limit: limite(500) }).strict();
    const parsed = schema.safeParse(input ?? {});
    if (!parsed.success) throw new Error(`Invalid input: ${parsed.error.message}`);
    try { return { inbox: INBOX_PREFIX, items: await listInboxPending(parsed.data.limit ?? 25) }; }
    catch (e) { throw memoryError(e); }
  },
};

const memoryPulseTool: ToolDefinition = {
  name: 'memory_get_pulse',
  title: 'Segundo Cérebro — pulse em tempo real',
  description: 'Snapshot leve do bridge: HEAD commit, branch, contagem de propostas pendentes e latência. Cacheado por 15s. Sem escrita.',
  scopes: MEMORY_READ,
  annotations: READ_ANNOTATIONS,
  inputSchema: {
    type: 'object',
    properties: { force: { type: 'boolean', description: 'Ignora o cache in-memory de 15s.' } },
    additionalProperties: false,
  },
  handler: async (input) => {
    const schema = z.object({ force: z.boolean().optional() }).strict();
    const parsed = schema.safeParse(input ?? {});
    if (!parsed.success) throw new Error(`Invalid input: ${parsed.error.message}`);
    try { return await getBridgePulse(parsed.data.force ?? false); }
    catch (e) { throw memoryError(e); }
  },
};

const memoryRecentCommitsTool: ToolDefinition = {
  name: 'memory_recent_commits',
  title: 'Segundo Cérebro — commits recentes',
  description: 'Lista os últimos commits do repositório (até 30). Aceita filtro opcional por path relativo. Sem escrita.',
  scopes: MEMORY_READ,
  annotations: READ_ANNOTATIONS,
  inputSchema: {
    type: 'object',
    properties: {
      limit: { type: 'integer', minimum: 1, maximum: 30 },
      path: { type: 'string', minLength: 1, maxLength: 512 },
    },
    additionalProperties: false,
  },
  handler: async (input) => {
    const schema = z.object({
      limit: limite(30),
      path: z.string().min(1).max(512).optional(),
    }).strict();
    const parsed = schema.safeParse(input ?? {});
    if (!parsed.success) throw new Error(`Invalid input: ${parsed.error.message}`);
    try { return { commits: await listRecentCommits(parsed.data.limit ?? 10, parsed.data.path) }; }
    catch (e) { throw memoryError(e); }
  },
};

const memoryProposeTool: ToolDefinition = {
  name: 'memory_propose_update',
  title: 'Segundo Cérebro — propor atualização',
  description:
    `Cria uma proposta .md em ${INBOX_PREFIX} (único diretório de escrita permitido). Nome de arquivo é gerado pelo servidor. Nunca sobrescreve arquivos. Bloqueia MEMORY.md, memory/now.md, decisions, projects/, context/, lessons, pending e inboxes de outros agentes.`,
  scopes: MEMORY_PROPOSE,
  annotations: {
    readOnlyHint: false,
    idempotentHint: false,
    destructiveHint: false,
    openWorldHint: true,
  },
  inputSchema: {
    type: 'object',
    properties: {
      title: { type: 'string', minLength: 3, maxLength: 160 },
      summary: { type: 'string', minLength: 10, maxLength: 2000 },
      origin: { type: 'string', minLength: 2, maxLength: 120, description: 'quem/qual agente propõe (ex: chatgpt-work, hermes-agent).' },
      suggested_destination: { type: 'string', maxLength: 256 },
      context: { type: 'string', maxLength: 6000 },
      risks: { type: 'string', maxLength: 2000 },
      correlation_id: { type: 'string', minLength: 6, maxLength: 64 },
      body_markdown: { type: 'string', maxLength: 12000 },
    },
    required: ['title', 'summary', 'origin', 'correlation_id'],
    additionalProperties: false,
  },
  handler: async (input) => {
    const schema = z.object({
      title: z.string().min(3).max(160),
      summary: z.string().min(10).max(2000),
      origin: z.string().min(2).max(120),
      suggested_destination: z.string().max(256).optional(),
      context: z.string().max(6000).optional(),
      risks: z.string().max(2000).optional(),
      correlation_id: z.string().min(6).max(64),
      body_markdown: z.string().max(12000).optional(),
    }).strict();
    const parsed = schema.safeParse(input ?? {});
    if (!parsed.success) throw new Error(`Invalid input: ${parsed.error.message}`);
    try { return await proposeUpdate(parsed.data); }
    catch (e) { throw memoryError(e); }
  },
};

// ─── Write tools (round 5+) ───────────────────────────────────
// Generic operational writes require aceleriq:write; editorial creation has
// its own editorial:write scope. Every input uses a strict allowlist.
const WRITE: readonly ToolScope[] = ['aceleriq:write'];
const WRITE_ANNOTATIONS = {
  readOnlyHint: false,
  idempotentHint: true,
  destructiveHint: false,
  openWorldHint: false,
};

function writeError(e: unknown): Error {
  if (e instanceof WriteError) {
    return new Error(`write:${e.code} ${e.message}`);
  }
  return e instanceof Error ? e : new Error(String(e));
}

function ensureWriteCtx(ctx: AuthContext) {
  if (!ctx.correlationId) throw new Error('missing correlationId on write context');
  return {
    keyId: ctx.keyId,
    origin: ctx.origin,
    correlationId: ctx.correlationId,
    dataScope: ctx.dataScope,
    resultRefHolder: ctx.resultRefHolder,
  };
}

const createTaskTool: ToolDefinition = {
  name: 'aceleriq_create_task',
  title: 'Criar tarefa',
  description:
    'Cria uma tarefa em um projeto existente. Campos permitidos apenas: project_id, title, description, status, priority, delivery_type, assigned_to, due_date, milestone_id, idempotency_key, origem_externa. Nunca cria projetos, clientes ou faturamento. Nunca envia notificações ao cliente. SEM DUPLICAR (2.19): a mesma origem_externa no cliente, ou o mesmo título (sem acento e caixa) numa tarefa aberta do projeto, devolve a existente com ja_existia=true, para qualquer credencial. Quem traz tarefa de outro sistema (Paperclip) manda origem_externa. TORNEIRA (2.22): credencial de agente só cria tarefa com cliente, dono (assigned_to) e prazo (due_date); sem isso recusa. O que foi feito ou o que falta vai no aceleriq_operator_diary; decisão do dono, no aceleriq_operator_request_approval.',
  scopes: WRITE,
  annotations: WRITE_ANNOTATIONS,
  inputSchema: {
    type: 'object',
    properties: {
      project_id: { type: 'string', format: 'uuid' },
      title: { type: 'string', minLength: 1, maxLength: 200 },
      description: { type: 'string', maxLength: 4000 },
      status: { type: 'string', enum: ['backlog', 'todo', 'doing', 'review', 'done'] },
      priority: { type: 'string', enum: ['low', 'medium', 'high', 'urgent'] },
      delivery_type: {
        type: 'string',
        enum: [...TASK_DELIVERY_TYPE_VALUES],
      },
      assigned_to: { type: 'string', format: 'uuid' },
      due_date: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
      milestone_id: { type: 'string', format: 'uuid' },
      idempotency_key: { type: 'string', minLength: 8, maxLength: 128 },
      origem_externa: { type: 'string', minLength: 3, maxLength: 160, description: 'De onde a tarefa veio, sistema:id (ex.: paperclip:ACE-275). Única por cliente: repetir devolve a existente.' },
    },
    required: ['project_id', 'title', 'idempotency_key'],
    additionalProperties: false,
  },
  handler: async (input, ctx) => {
    const parsed = createTaskSchema.safeParse(input ?? {});
    if (!parsed.success) throw new Error(`Invalid input: ${parsed.error.issues.map(i => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ')}`);
    try { return await createTask(parsed.data, ensureWriteCtx(ctx)); }
    catch (e) { throw writeError(e); }
  },
};

const createEditorialItemTool: ToolDefinition = {
  name: 'aceleriq_create_editorial_item',
  title: 'Adicionar item à linha editorial',
  description:
    'Cria uma tarefa de produção publicável no cliente e projeto informados, com data e formato explícitos. O item entra no Kanban e no calendário editorial como backlog. Não cria post, não aprova, não agenda, não publica e não conecta conta social.',
  scopes: ['editorial:write'],
  annotations: WRITE_ANNOTATIONS,
  inputSchema: {
    type: 'object',
    properties: {
      client_id: { type: 'string', format: 'uuid' },
      project_id: { type: 'string', format: 'uuid' },
      title: { type: 'string', minLength: 1, maxLength: 200 },
      description: { type: 'string', minLength: 3, maxLength: 4000 },
      context: { type: 'string', minLength: 3, maxLength: 4000 },
      format: { type: 'string', enum: [...EDITORIAL_DELIVERY_TYPE_VALUES], description: 'Formato canônico da pauta.' },
      delivery_type: { type: 'string', enum: [...EDITORIAL_DELIVERY_TYPE_VALUES], deprecated: true, description: 'Alias temporário de format.' },
      due_date: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
      priority: { type: 'string', enum: ['low', 'medium', 'high', 'urgent'] },
      assigned_to: { type: 'string', format: 'uuid' },
      idempotency_key: { type: 'string', minLength: 8, maxLength: 128 },
    },
    required: ['client_id', 'project_id', 'title', 'due_date', 'idempotency_key'],
    allOf: [
      { anyOf: [{ required: ['format'] }, { required: ['delivery_type'] }] },
      { anyOf: [{ required: ['description'] }, { required: ['context'] }] },
    ],
    additionalProperties: false,
  },
  handler: async (input, ctx) => {
    const parsed = createEditorialItemSchema.safeParse(input ?? {});
    if (!parsed.success) {
      throw new Error(`Invalid input: ${parsed.error.issues.map(i => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ')}`);
    }
    try { return await createEditorialItem(parsed.data, ensureWriteCtx(ctx)); }
    catch (e) { throw writeError(e); }
  },
};

const updateTaskTool: ToolDefinition = {
  name: 'aceleriq_update_task',
  title: 'Atualizar tarefa',
  description:
    'Atualiza campos permitidos de uma tarefa. Não permite trocar project_id, source, created_at nem propriedade. Todos os campos são opcionais exceto task_id e idempotency_key. Nunca envia notificações ao cliente.',
  scopes: WRITE,
  annotations: WRITE_ANNOTATIONS,
  inputSchema: {
    type: 'object',
    properties: {
      task_id: { type: 'string', format: 'uuid' },
      title: { type: 'string', minLength: 1, maxLength: 200 },
      description: { type: ['string', 'null'], maxLength: 4000 },
      status: { type: 'string', enum: ['backlog', 'todo', 'doing', 'review', 'done'] },
      priority: { type: 'string', enum: ['low', 'medium', 'high', 'urgent'] },
      delivery_type: {
        type: 'string',
        enum: [...TASK_DELIVERY_TYPE_VALUES],
      },
      assigned_to: { type: ['string', 'null'], format: 'uuid' },
      due_date: { type: ['string', 'null'], pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
      milestone_id: { type: ['string', 'null'], format: 'uuid' },
      idempotency_key: { type: 'string', minLength: 8, maxLength: 128 },
    },
    required: ['task_id', 'idempotency_key'],
    additionalProperties: false,
  },
  handler: async (input, ctx) => {
    const parsed = updateTaskSchema.safeParse(input ?? {});
    if (!parsed.success) throw new Error(`Invalid input: ${parsed.error.issues.map(i => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ')}`);
    try { return await updateTask(parsed.data, ensureWriteCtx(ctx)); }
    catch (e) { throw writeError(e); }
  },
};

const completeTaskTool: ToolDefinition = {
  name: 'aceleriq_complete_task',
  title: 'Concluir tarefa',
  description:
    'Marca uma tarefa como concluída (status=done). Rejeita tarefas já concluídas. Sem outros efeitos colaterais, sem envio para cliente.',
  scopes: WRITE,
  annotations: { ...WRITE_ANNOTATIONS, idempotentHint: true },
  inputSchema: {
    type: 'object',
    properties: {
      task_id: { type: 'string', format: 'uuid' },
      idempotency_key: { type: 'string', minLength: 8, maxLength: 128 },
    },
    required: ['task_id', 'idempotency_key'],
    additionalProperties: false,
  },
  handler: async (input, ctx) => {
    const parsed = completeTaskSchema.safeParse(input ?? {});
    if (!parsed.success) throw new Error(`Invalid input: ${parsed.error.issues.map(i => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ')}`);
    try { return await completeTask(parsed.data, ensureWriteCtx(ctx)); }
    catch (e) { throw writeError(e); }
  },
};

const deleteTaskTool: ToolDefinition = {
  name: 'aceleriq_delete_task',
  title: 'Excluir tarefa',
  description:
    'Exclui uma tarefa do Kanban com a MESMA regra do painel. Recusa tarefa que nasceu de pedido do cliente (desvincule e reabra o pedido) e tarefa editorial cuja publicação está agendada ou no ar (cancele o agendamento ou arquive a pauta). Ao excluir: vínculos de operador ficam bloqueados com o motivo e o diário do cliente registra "Tarefa descartada". Exclusão definitiva — para sumir da vista sem apagar, prefira mudar o status. Idempotente por idempotency_key.',
  scopes: WRITE,
  annotations: { ...WRITE_ANNOTATIONS, destructiveHint: true },
  inputSchema: {
    type: 'object',
    properties: {
      task_id: { type: 'string', format: 'uuid' },
      reason: { type: 'string', maxLength: 300, description: 'Por que a tarefa está saindo. Vai para o vínculo de operador e para o diário do cliente.' },
      idempotency_key: { type: 'string', minLength: 8, maxLength: 128 },
    },
    required: ['task_id', 'idempotency_key'],
    additionalProperties: false,
  },
  handler: async (input, ctx) => {
    const parsed = deleteTaskSchema.safeParse(input ?? {});
    if (!parsed.success) throw new Error(`Invalid input: ${parsed.error.issues.map(i => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ')}`);
    try { return await deleteTask(parsed.data, ensureWriteCtx(ctx)); }
    catch (e) { throw writeError(e); }
  },
};

const createReportDraftTool: ToolDefinition = {
  name: 'aceleriq_create_report_draft',
  title: 'Criar rascunho de relatório',
  description:
    'Cria um relatório em RASCUNHO (status=draft). client_id é derivado do projeto — não aceito no input. Sem publicação, sem envio ao cliente, sem aprovação automática, sem file_url, sem internal_notes. Rascunho de RITUAL (título com abertura, meio ou fechamento da semana): o texto é escrito pelo escritor da Central (o mesmo do aceleriq_ritual_redigir: curto, sem repetir o que já foi dito, a partir do dossiê atual); o texto enviado fica guardado em metrics.rascunho_do_agente, só para a equipe.',
  scopes: WRITE,
  annotations: WRITE_ANNOTATIONS,
  inputSchema: {
    type: 'object',
    properties: {
      project_id: { type: 'string', format: 'uuid' },
      title: { type: 'string', minLength: 1, maxLength: 200 },
      period_start: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
      period_end: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
      summary: { type: 'string', maxLength: 8000 },
      highlights: { type: 'string', maxLength: 4000 },
      next_steps: { type: 'string', maxLength: 4000 },
      metrics: { type: 'object' },
      chart_type: { type: 'string', enum: ['area', 'bar', 'line', 'pie'] },
      chart_data: { type: 'array', items: { type: 'object' }, maxItems: 500 },
      idempotency_key: { type: 'string', minLength: 8, maxLength: 128 },
    },
    required: ['project_id', 'title', 'idempotency_key'],
    additionalProperties: false,
  },
  handler: async (input, ctx) => {
    const parsed = createReportDraftSchema.safeParse(input ?? {});
    if (!parsed.success) throw new Error(`Invalid input: ${parsed.error.issues.map(i => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ')}`);
    // 19/10: rascunho de ritual de agente sai com o texto do escritor da Central (rascunho-de-ritual.ts).
    let dados = parsed.data;
    if (_ritualDoTitulo(dados.title)) {
      const { data: projeto } = await db().from('projects').select('client_id').eq('id', dados.project_id).maybeSingle();
      dados = await _rascunhoComEscritor(dados, (projeto as { client_id?: string } | null)?.client_id ?? null, ctx);
    }
    try { return await createReportDraft(dados, ensureWriteCtx(ctx)); }
    catch (e) { throw writeError(e); }
  },
};

const createProjectTool: ToolDefinition = {
  name: 'aceleriq_create_project',
  title: 'Criar projeto',
  description:
    'Cria um projeto operacional para um cliente existente: name, project_type, start_date, deadline, description, scope, objectives. NÃO define cobrança, valores nem brand — isso é feito no painel, onde o plano financeiro nasce junto. Requer idempotency_key.',
  scopes: WRITE,
  annotations: WRITE_ANNOTATIONS,
  inputSchema: {
    type: 'object',
    properties: {
      client_id: { type: 'string', format: 'uuid' },
      name: { type: 'string', minLength: 1, maxLength: 200 },
      project_type: { type: 'string', maxLength: 64 },
      start_date: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
      deadline: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
      description: { type: 'string', maxLength: 8000 },
      scope: { type: 'string', maxLength: 8000 },
      objectives: { type: 'string', maxLength: 8000 },
      idempotency_key: { type: 'string', minLength: 8, maxLength: 128 },
    },
    required: ['client_id', 'name', 'project_type', 'start_date', 'deadline', 'idempotency_key'],
    additionalProperties: false,
  },
  handler: async (input, ctx) => {
    const parsed = createProjectSchema.safeParse(input ?? {});
    if (!parsed.success) throw new Error(`Invalid input: ${parsed.error.issues.map(i => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ')}`);
    try { return await createProject(parsed.data, ensureWriteCtx(ctx)); }
    catch (e) { throw writeError(e); }
  },
};

const updateProjectTool: ToolDefinition = {
  name: 'aceleriq_update_project',
  title: 'Atualizar projeto',
  description: 'Atualiza campos operacionais de um projeto (name, description, status, project_type, start_date, deadline, progress 0-100, scope, objectives). Não altera cliente, brand, billing_mode ou total_value. Requer idempotency_key.',
  scopes: WRITE,
  annotations: WRITE_ANNOTATIONS,
  inputSchema: {
    type: 'object',
    properties: {
      project_id: { type: 'string', format: 'uuid' },
      name: { type: 'string', minLength: 1, maxLength: 200 },
      description: { type: ['string', 'null'], maxLength: 8000 },
      status: { type: 'string', enum: ['active', 'done', 'paused', 'standby', 'cancelled'] },
      project_type: { type: 'string', maxLength: 64 },
      start_date: { type: ['string', 'null'], pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
      deadline: { type: ['string', 'null'], pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
      progress: { type: 'integer', minimum: 0, maximum: 100 },
      scope: { type: ['string', 'null'], maxLength: 8000 },
      objectives: { type: ['string', 'null'], maxLength: 8000 },
      idempotency_key: { type: 'string', minLength: 8, maxLength: 128 },
    },
    required: ['project_id', 'idempotency_key'],
    additionalProperties: false,
  },
  handler: async (input, ctx) => {
    const parsed = updateProjectSchema.safeParse(input ?? {});
    if (!parsed.success) throw new Error(`Invalid input: ${parsed.error.issues.map(i => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ')}`);
    try { return await updateProject(parsed.data, ensureWriteCtx(ctx)); }
    catch (e) { throw writeError(e); }
  },
};

const linkProjectToClientTool: ToolDefinition = {
  name: 'aceleriq_link_project_to_client',
  title: 'Vincular projeto a cliente',
  description:
    'Muda o dono de um projeto: aponta projects.client_id para outro cliente. É o único campo que aceleriq_update_project não toca. Valida que o projeto existe e que o destino é um cliente ativo (perfil não apagado, papel client). O diário do cliente novo registra "Projeto vinculado" com o cliente de origem. Não move arquivos, relatórios nem publicações que carregam client_id próprio. Idempotente por idempotency_key.',
  scopes: WRITE,
  annotations: WRITE_ANNOTATIONS,
  inputSchema: {
    type: 'object',
    properties: {
      project_id: { type: 'string', format: 'uuid' },
      client_id: { type: 'string', format: 'uuid', description: 'Cliente de destino.' },
      idempotency_key: { type: 'string', minLength: 8, maxLength: 128 },
    },
    required: ['project_id', 'client_id', 'idempotency_key'],
    additionalProperties: false,
  },
  handler: async (input, ctx) => {
    const parsed = linkProjectToClientSchema.safeParse(input ?? {});
    if (!parsed.success) throw new Error(`Invalid input: ${parsed.error.issues.map(i => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ')}`);
    try { return await linkProjectToClient(parsed.data, ensureWriteCtx(ctx)); }
    catch (e) { throw writeError(e); }
  },
};

// ─── Contracts (Bloco B) ──────────────────────────────────────
// Agentes podem criar, editar ou cancelar apenas rascunhos completamente
// não assinados e nunca enviados. Nenhuma tool MCP assina, aprova, envia,
// publica ou faz upload do arquivo original do contrato.
const CONTRACTS_READ: readonly ToolScope[] = ['contracts:read', 'aceleriq:read'];
const CONTRACTS_WRITE: readonly ToolScope[] = ['contracts:write'];

// sign_token, sign_url e os IPs de assinatura so saem para quem pode escrever
// rascunho (contracts:write ou admin). Leitura comum recebe o contrato sem
// o segredo que permite assinar.
function contractReadView(ctx: AuthContext) {
  const expanded = expandScopes(ctx.scopes);
  return { revealSensitive: expanded.has('contracts:write') || expanded.has('admin') };
}

const listContractsTool: ToolDefinition = {
  name: 'aceleriq_list_contracts',
  title: 'Listar contratos',
  description: 'Lista contratos com filtros opcionais (client_id, project_id, status, query em title) e paginação padrão has_more/next_offset. Cada item inclui is_signed e is_locked; sign_url e sign_token só aparecem para credencial com contracts:write.',
  scopes: CONTRACTS_READ,
  annotations: READ_ANNOTATIONS,
  inputSchema: {
    type: 'object',
    properties: {
      client_id: { type: 'string', format: 'uuid' },
      project_id: { type: 'string', format: 'uuid' },
      status: { type: 'string', enum: ['draft', 'sent', 'signed', 'completed', 'cancelled'] },
      query: { type: 'string', maxLength: 200 },
      limit: { type: 'integer', minimum: 1, maximum: 500, default: 25 },
      offset: { type: 'integer', minimum: 0, default: 0 },
    },
    additionalProperties: false,
  },
  handler: async (input, ctx) => {
    const parsed = listContractsSchema.safeParse(input ?? {});
    if (!parsed.success) throw new Error(`Invalid input: ${parsed.error.issues.map(i => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ')}`);
    return await listContracts(parsed.data, contractReadView(ctx));
  },
};

const getContractTool: ToolDefinition = {
  name: 'aceleriq_get_contract',
  title: 'Detalhar contrato',
  description: 'Retorna um contrato pelo id, incluindo is_signed e is_locked. sign_url e sign_token só aparecem para credencial com contracts:write.',
  scopes: CONTRACTS_READ,
  annotations: READ_ANNOTATIONS,
  inputSchema: {
    type: 'object',
    properties: { contract_id: { type: 'string', format: 'uuid' } },
    required: ['contract_id'],
    additionalProperties: false,
  },
  handler: async (input, ctx) => {
    const parsed = getContractSchema.safeParse(input ?? {});
    if (!parsed.success) throw new Error(`Invalid input: ${parsed.error.issues.map(i => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ')}`);
    return await getContract(parsed.data, contractReadView(ctx));
  },
};

const createContractTool: ToolDefinition = {
  name: 'aceleriq_create_contract',
  title: 'Criar contrato (rascunho)',
  description: 'Cria somente um rascunho completamente não assinado e não enviado. Exige client_id existente; project_id opcional deve pertencer ao mesmo cliente. Nunca assina, aprova, envia email, publica ou faz upload — original_file_url deve apontar para um arquivo já hospedado.',
  scopes: CONTRACTS_WRITE,
  annotations: WRITE_ANNOTATIONS,
  inputSchema: {
    type: 'object',
    properties: {
      client_id: { type: 'string', format: 'uuid' },
      project_id: { type: 'string', format: 'uuid' },
      title: { type: 'string', minLength: 1, maxLength: 200 },
      description: { type: 'string', maxLength: 8000 },
      original_file_url: { type: 'string', format: 'uri', maxLength: 2000 },
      original_file_name: { type: 'string', minLength: 1, maxLength: 300 },
      idempotency_key: { type: 'string', minLength: 8, maxLength: 128 },
    },
    required: ['client_id', 'title', 'original_file_url', 'original_file_name', 'idempotency_key'],
    additionalProperties: false,
  },
  handler: async (input, ctx) => {
    const parsed = createContractSchema.safeParse(input ?? {});
    if (!parsed.success) throw new Error(`Invalid input: ${parsed.error.issues.map(i => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ')}`);
    try { return await createContract(parsed.data, ensureWriteCtx(ctx)); }
    catch (e) { throw writeError(e); }
  },
};

const updateContractTool: ToolDefinition = {
  name: 'aceleriq_update_contract',
  title: 'Atualizar rascunho de contrato',
  description: 'Atualiza title, description, project_id ou arquivo somente enquanto o contrato permanece em draft, sem assinatura administrativa ou do cliente, sem sent_at e sem arquivo final. Nunca altera client_id, sign_token, assinaturas ou created_by.',
  scopes: CONTRACTS_WRITE,
  annotations: WRITE_ANNOTATIONS,
  inputSchema: {
    type: 'object',
    properties: {
      contract_id: { type: 'string', format: 'uuid' },
      title: { type: 'string', minLength: 1, maxLength: 200 },
      description: { type: ['string', 'null'], maxLength: 8000 },
      original_file_url: { type: 'string', format: 'uri', maxLength: 2000 },
      original_file_name: { type: 'string', minLength: 1, maxLength: 300 },
      project_id: { type: ['string', 'null'], format: 'uuid' },
      idempotency_key: { type: 'string', minLength: 8, maxLength: 128 },
    },
    required: ['contract_id', 'idempotency_key'],
    additionalProperties: false,
  },
  handler: async (input, ctx) => {
    const parsed = updateContractSchema.safeParse(input ?? {});
    if (!parsed.success) throw new Error(`Invalid input: ${parsed.error.issues.map(i => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ')}`);
    try { return await updateContract(parsed.data, ensureWriteCtx(ctx)); }
    catch (e) { throw writeError(e); }
  },
};

const cancelContractTool: ToolDefinition = {
  name: 'aceleriq_cancel_contract',
  title: 'Cancelar rascunho de contrato',
  description: 'Cancela somente um contrato em draft completamente não assinado e nunca enviado (status → cancelled). Aceita reason opcional, anexada à description. Não cancela contratos assinados, aprovados, enviados ou publicados.',
  scopes: CONTRACTS_WRITE,
  annotations: { ...WRITE_ANNOTATIONS, destructiveHint: true },
  inputSchema: {
    type: 'object',
    properties: {
      contract_id: { type: 'string', format: 'uuid' },
      reason: { type: 'string', maxLength: 2000 },
      idempotency_key: { type: 'string', minLength: 8, maxLength: 128 },
    },
    required: ['contract_id', 'idempotency_key'],
    additionalProperties: false,
  },
  handler: async (input, ctx) => {
    const parsed = cancelContractSchema.safeParse(input ?? {});
    if (!parsed.success) throw new Error(`Invalid input: ${parsed.error.issues.map(i => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ')}`);
    try { return await cancelContract(parsed.data, ensureWriteCtx(ctx)); }
    catch (e) { throw writeError(e); }
  },
};



// ─── Dossiê do cliente: o retrato inteiro numa chamada ────────────────────
const getClientDossierTool: ToolDefinition = {
  name: 'aceleriq_get_client_dossier',
  title: 'Dossiê do cliente',
  description: 'Retrato COMPLETO de um cliente numa única chamada, pronto para virar contexto: cadastro, serviços contratados, frentes ativas, tarefas abertas, bastidor do ciclo semanal das últimas 6 semanas, publicações (no ar, agendadas e as que perderam a data), entregas recentes, aprovações paradas com dias de espera, últimos relatórios com o que foi prometido, briefings, contratos, carteira de anúncios, os NÚMEROS REAIS do Instagram (8 semanas com variação) e das campanhas de Meta Ads (30 dias por campanha), as publicações que mais performaram, a história já registrada na memória e a FASE do método A.C.E.L.E.R.A em que o cliente está (analisar, clarear, estruturar, lancar, executar, revisar, acelerar), calculada pela evolução real dele. Use esta ferramenta ANTES de escrever qualquer coisa sobre o cliente: ela substitui dez chamadas separadas. Atenção: são fatos do painel. O que voltar vazio significa que não há registro, NÃO que o trabalho não existe.',
  scopes: ['clients:read'] as const,
  annotations: READ_ANNOTATIONS,
  inputSchema: {
    type: 'object',
    properties: { client_id: { type: 'string', format: 'uuid' } },
    required: ['client_id'],
    additionalProperties: false,
  },
  handler: async (input, ctx) => {
    const schema = z.object({ client_id: z.string().uuid() }).strict();
    const parsed = schema.safeParse(input ?? {});
    if (!parsed.success) throw new Error(`Invalid input: ${parsed.error.message}`);
    return await getClientDossier(parsed.data, ctx);
  },
};

const updateClientTool: ToolDefinition = {
  name: 'aceleriq_update_client',
  title: 'Atualizar cadastro do cliente',
  description:
    'Atualiza cadastro e situação de um cliente: full_name, company_name, phone, plan_status (onboarding/active/standby/inactive), client_type, brand. É assim que se ATIVA, PAUSA (standby) ou DESATIVA um cliente — nenhum cadastro é apagado, muda-se a situação. NÃO altera e-mail (é a credencial de login), nem plano/valor/renovação (o Financeiro é a fonte), nem os serviços contratados (isso é contrato, decisão de painel). change_reason é obrigatório.',
  scopes: ['clients:write'] as const,
  annotations: WRITE_ANNOTATIONS,
  inputSchema: {
    type: 'object',
    properties: {
      client_id: { type: 'string', format: 'uuid' },
      full_name: { type: 'string', minLength: 1, maxLength: 200 },
      company_name: { type: ['string', 'null'], maxLength: 200 },
      phone: { type: ['string', 'null'], maxLength: 40 },
      plan_status: { type: 'string', enum: ['onboarding', 'active', 'standby', 'inactive'] },
      client_type: { type: 'string', maxLength: 40 },
      brand: { type: ['string', 'null'], maxLength: 80 },
      change_reason: { type: 'string', minLength: 3, maxLength: 400 },
      idempotency_key: { type: 'string', minLength: 8, maxLength: 128 },
    },
    required: ['client_id', 'change_reason', 'idempotency_key'],
    additionalProperties: false,
  },
  handler: async (input, ctx) => {
    const parsed = updateClientSchema.safeParse(input ?? {});
    if (!parsed.success) throw new Error(`Invalid input: ${parsed.error.issues.map(i => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ')}`);
    try { return await updateClient(parsed.data, ensureWriteCtx(ctx)); }
    catch (e) { throw writeError(e); }
  },
};

// ─── Arquivar / restaurar / reabrir ───────────────────────────
// Exclusão definitiva não existe no MCP: o destrutivo vira arquivamento,
// e todo arquivamento tem par de restauração. reason obrigatório nos dois
// sentidos que tiram algo da vista.
const archiveProjectTool: ToolDefinition = {
  name: 'aceleriq_archive_project',
  title: 'Arquivar projeto',
  description:
    'Arquiva um projeto (deleted_at), tirando-o das listas sem apagar nada: tarefas, arquivos e histórico continuam no banco e voltam com aceleriq_restore_project. NÃO exclui definitivamente. Recusa projeto já arquivado. reason é obrigatório.',
  scopes: WRITE,
  annotations: { ...WRITE_ANNOTATIONS, destructiveHint: true },
  inputSchema: {
    type: 'object',
    properties: {
      project_id: { type: 'string', format: 'uuid' },
      reason: { type: 'string', minLength: 3, maxLength: 400 },
      idempotency_key: { type: 'string', minLength: 8, maxLength: 128 },
    },
    required: ['project_id', 'reason', 'idempotency_key'],
    additionalProperties: false,
  },
  handler: async (input, ctx) => {
    const parsed = archiveProjectSchema.safeParse(input ?? {});
    if (!parsed.success) throw new Error(`Invalid input: ${parsed.error.issues.map(i => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ')}`);
    try { return await archiveProject(parsed.data, ensureWriteCtx(ctx)); }
    catch (e) { throw writeError(e); }
  },
};

const restoreProjectTool: ToolDefinition = {
  name: 'aceleriq_restore_project',
  title: 'Restaurar projeto',
  description:
    'Traz de volta um projeto arquivado (deleted_at volta a nulo), com tudo que estava pendurado nele. Recusa projeto que não está arquivado.',
  scopes: WRITE,
  annotations: WRITE_ANNOTATIONS,
  inputSchema: {
    type: 'object',
    properties: {
      project_id: { type: 'string', format: 'uuid' },
      idempotency_key: { type: 'string', minLength: 8, maxLength: 128 },
    },
    required: ['project_id', 'idempotency_key'],
    additionalProperties: false,
  },
  handler: async (input, ctx) => {
    const parsed = restoreProjectSchema.safeParse(input ?? {});
    if (!parsed.success) throw new Error(`Invalid input: ${parsed.error.issues.map(i => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ')}`);
    try { return await restoreProject(parsed.data, ensureWriteCtx(ctx)); }
    catch (e) { throw writeError(e); }
  },
};

const reopenTaskTool: ToolDefinition = {
  name: 'aceleriq_reopen_task',
  title: 'Reabrir tarefa',
  description:
    'Reabre uma tarefa concluída, devolvendo-a ao fluxo (padrão: doing; aceita backlog, todo, doing ou review). É o par de aceleriq_complete_task: sem ele, uma conclusão equivocada só se desfazia pelo painel. Recusa tarefa que não está concluída. reason é obrigatório.',
  scopes: WRITE,
  annotations: WRITE_ANNOTATIONS,
  inputSchema: {
    type: 'object',
    properties: {
      task_id: { type: 'string', format: 'uuid' },
      status: { type: 'string', enum: ['backlog', 'todo', 'doing', 'review'] },
      reason: { type: 'string', minLength: 3, maxLength: 400 },
      idempotency_key: { type: 'string', minLength: 8, maxLength: 128 },
    },
    required: ['task_id', 'reason', 'idempotency_key'],
    additionalProperties: false,
  },
  handler: async (input, ctx) => {
    const parsed = reopenTaskSchema.safeParse(input ?? {});
    if (!parsed.success) throw new Error(`Invalid input: ${parsed.error.issues.map(i => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ')}`);
    try { return await reopenTask(parsed.data, ensureWriteCtx(ctx)); }
    catch (e) { throw writeError(e); }
  },
};

// ─── Dossiê com estado atual canônico ──────────────────────────
// Duas camadas: project_memory segue como HISTÓRIA cumulativa;
// client_dossiers guarda o ESTADO ATUAL com um único is_current por
// (cliente, projeto, tipo), versão sequencial e bloqueio de regressão.
const upsertCurrentDossierTool: ToolDefinition = {
  name: 'aceleriq_upsert_current_dossier',
  title: 'Dossiê — atualizar estado atual',
  description:
    'Atualiza o dossiê de contexto de um cliente de forma TRANSACIONAL e versionada: a versão anterior vira histórico (superseded, nunca apagada) e a nova vira o único estado atual da chave (client_id, project_id, dossier_type). expected_version bloqueia regressão: passe a versão que você LEU (0 se não existia); se o mundo mudou desde então, a chamada retorna conflito e você relê antes de regravar. change_reason é obrigatório: toda mudança carrega o porquê. Idempotente por idempotency_key. Para o painel, o registro retornado É o que o card exibe. Use aceleriq_upsert_project_memory apenas para eventos históricos avulsos — ele não mantém estado atual.',
  scopes: ['clients:write'] as const,
  annotations: WRITE_ANNOTATIONS,
  inputSchema: {
    type: 'object',
    properties: {
      client_id: { type: 'string', format: 'uuid' },
      project_id: { type: 'string', format: 'uuid' },
      dossier_type: { type: 'string', maxLength: 60, default: 'contexto' },
      content: { type: 'string', minLength: 3, maxLength: 60000 },
      summary: { type: 'string', maxLength: 400 },
      change_reason: { type: 'string', minLength: 3, maxLength: 400 },
      source: { type: 'string', maxLength: 60 },
      tags: { type: 'array', items: { type: 'string', maxLength: 40 }, maxItems: 20 },
      metadata: { type: 'object' },
      expected_version: { type: 'integer', minimum: 0 },
      idempotency_key: { type: 'string', minLength: 8, maxLength: 128 },
    },
    required: ['client_id', 'content', 'change_reason', 'idempotency_key'],
    additionalProperties: false,
  },
  handler: async (input, ctx) => {
    const parsed = upsertCurrentDossierSchema.safeParse(input ?? {});
    if (!parsed.success) throw new Error(`Invalid input: ${parsed.error.issues.map(i => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ')}`);
    try { return await upsertCurrentDossier(parsed.data, ensureWriteCtx(ctx)); }
    catch (e) { throw writeError(e); }
  },
};

const registerDossierProgressTool: ToolDefinition = {
  name: 'aceleriq_register_dossier_progress',
  title: 'Dossiê — registrar avanços',
  description:
    'Anexa ao dossiê geral do cliente (tipo contexto, sem projeto) a seção automática "Avanços recentes" com os fatos do painel dos últimos 7 dias, chamando a rotina do banco dossie_registrar_avancos. Só cria versão nova quando há fato novo: chamar de novo sem mudança devolve updated=false. Sem dossiê atual, nada é inventado — grave um antes com aceleriq_upsert_current_dossier. É a mesma rotina que o painel roda toda sexta.',
  scopes: ['clients:write'] as const,
  annotations: WRITE_ANNOTATIONS,
  inputSchema: {
    type: 'object',
    properties: {
      client_id: { type: 'string', format: 'uuid' },
    },
    required: ['client_id'],
    additionalProperties: false,
  },
  handler: async (input, ctx) => {
    const parsed = registerDossierProgressSchema.safeParse(input ?? {});
    if (!parsed.success) throw new Error(`Invalid input: ${parsed.error.issues.map(i => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ')}`);
    try { return await registerDossierProgress(parsed.data, ensureWriteCtx(ctx)); }
    catch (e) { throw writeError(e); }
  },
};

const getCurrentDossierTool: ToolDefinition = {
  name: 'aceleriq_get_current_dossier',
  title: 'Dossiê — estado atual e histórico',
  description:
    'Devolve o dossiê ATUAL de um cliente pela chave canônica (client_id, project_id, dossier_type) — o mesmo registro que o painel exibe — mais o histórico de versões (resumos, sem o corpo). Passe version para ler o corpo de uma versão antiga. Leia SEMPRE antes de atualizar: current_version é o expected_version da sua próxima gravação.',
  scopes: ['clients:read'] as const,
  annotations: READ_ANNOTATIONS,
  inputSchema: {
    type: 'object',
    properties: {
      client_id: { type: 'string', format: 'uuid' },
      project_id: { type: 'string', format: 'uuid' },
      dossier_type: { type: 'string', maxLength: 60, default: 'contexto' },
      version: { type: 'integer', minimum: 1 },
    },
    required: ['client_id'],
    additionalProperties: false,
  },
  handler: async (input, ctx) => {
    const schema = z.object({
      client_id: z.string().uuid(),
      project_id: z.string().uuid().optional(),
      dossier_type: z.string().max(60).optional(),
      version: z.number().int().min(1).optional(),
    }).strict();
    const parsed = schema.safeParse(input ?? {});
    if (!parsed.success) throw new Error(`Invalid input: ${parsed.error.message}`);
    return await getCurrentDossier(parsed.data, ctx);
  },
};

const auditIntegrityTool: ToolDefinition = {
  name: 'aceleriq_audit_integrity',
  title: 'Auditoria global de integridade',
  description:
    'Varre TODOS os clientes e devolve um relatório de inconsistências mensuráveis: dossiês atuais duplicados, clientes sem dossiê atual, tarefas apontando para projeto removido, arquivos e relatórios sem cliente, projetos cujo dono não é cliente, memória sem vínculo. É leitura pura — nada é alterado; repare com as ferramentas de escrita, que auditam cada mudança. Exige credencial sem restrição de clientes.',
  scopes: ['clients:read'] as const,
  annotations: READ_ANNOTATIONS,
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  handler: async (_input, ctx) => {
    return await auditIntegrity({}, ctx);
  },
};

// ─── Ciclo semanal de operação (o bastidor por cliente) ────────────────────
const getWeeklyCycleTool: ToolDefinition = {
  name: 'aceleriq_get_weekly_cycle',
  title: 'Ciclo da semana — ler',
  description: 'Lê o checklist semanal de operação por cliente: quais etapas do ciclo (Social Media ou Tráfego Pago) foram concluídas em cada semana, quando e por quem. É o bastidor do trabalho, o que mostra se a rotina rodou de verdade naquela semana. Traz também os avulsos (extras): gravação, reunião, ajuste pedido no meio da semana — trabalho real que não cabe nas 6 etapas fixas e que costuma explicar o resultado. Sem week_start, devolve a semana atual.',
  scopes: ['projects:read'] as const,
  annotations: READ_ANNOTATIONS,
  inputSchema: {
    type: 'object',
    properties: {
      client_id: { type: 'string', format: 'uuid' },
      area: { type: 'string', enum: ['social', 'trafego'] },
      week_start: { type: 'string', description: 'Segunda-feira da semana, no formato AAAA-MM-DD. Sem isto, usa a semana atual.' },
      weeks: { type: 'integer', minimum: 1, maximum: 12, description: 'Quantas semanas para trás incluir a partir de week_start.' },
    },
    additionalProperties: false,
  },
  handler: async (input) => {
    const schema = z.object({
      client_id: z.string().uuid().optional(),
      area: z.enum(['social', 'trafego']).optional(),
      week_start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      weeks: limite(12),
    }).strict();
    const parsed = schema.safeParse(input ?? {});
    if (!parsed.success) throw new Error(`Invalid input: ${parsed.error.message}`);
    return await listWeeklyCycle(parsed.data);
  },
};

const getCycleStatusTool: ToolDefinition = {
  name: 'aceleriq_get_cycle_status',
  title: 'Ciclo da semana — situação',
  description:
    'Situação do ciclo de UMA semana, UMA frente (social ou trafego) e UM cliente, já cruzada: as etapas concluídas (com quem marcou, se foi prova automática do painel e qual foi a prova), o plano congelado da semana (memória ciclo_semana com as etapas), as tarefas do ciclo ainda abertas (source ciclo:*) nos projetos do cliente, e um resumo de 1 a 3 frases. Sem week_start, usa a semana atual (segunda-feira, fuso America/Sao_Paulo); qualquer data é normalizada para a segunda da sua semana. Para várias semanas de uma vez, use aceleriq_get_weekly_cycle.',
  scopes: ['projects:read'] as const,
  annotations: READ_ANNOTATIONS,
  inputSchema: {
    type: 'object',
    properties: {
      client_id: { type: 'string', format: 'uuid' },
      week_start: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$', description: 'Segunda-feira da semana (AAAA-MM-DD). Sem isto, a semana atual.' },
      area: { type: 'string', enum: ['social', 'trafego'], default: 'social' },
    },
    required: ['client_id'],
    additionalProperties: false,
  },
  handler: async (input, ctx) => {
    const schema = z.object({
      client_id: z.string().uuid(),
      week_start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(isRealToolDate, { message: 'week_start must be a real calendar date' }).optional(),
      area: z.enum(['social', 'trafego']).optional(),
    }).strict();
    const parsed = schema.safeParse(input ?? {});
    if (!parsed.success) throw new Error(`Invalid input: ${parsed.error.issues.map(i => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ')}`);
    return await getCycleStatus(parsed.data, ctx);
  },
};

// ─── Resultado real: Instagram e Meta Ads ──────────────────────────────────
import {
  listAdsCampaigns as _listAdsCampaigns,
  listAdsCreatives as _listAdsCreatives,
  listAdsPerformance as _listAdsPerformance,
  listSocialMetrics as _listSocialMetrics,
  listSocialPosts as _listSocialPosts,
} from '../mcp-server/modulos/aceleriq-metrics-services.ts';

const getSocialMetricsTool: ToolDefinition = {
  name: 'aceleriq_get_social_metrics',
  title: 'Instagram — números por semana',
  description: 'Lê os números REAIS do Instagram do cliente, semana fechada a semana fechada: seguidores, alcance, visitas ao perfil, contas engajadas e interações. Já devolve a variação percentual contra a semana anterior, calculada aqui para não depender da ordem da lista. Use antes de afirmar qualquer coisa sobre desempenho de conteúdo: sem isto, a leitura é chute.',
  scopes: ['reports:read'] as const,
  annotations: READ_ANNOTATIONS,
  inputSchema: {
    type: 'object',
    properties: {
      client_id: { type: 'string', format: 'uuid' },
      weeks: { type: 'integer', minimum: 1, maximum: 52, description: 'Quantas semanas para trás. Padrão 12.' },
    },
    additionalProperties: false,
  },
  handler: async (input) => {
    const schema = z.object({
      client_id: z.string().uuid().optional(),
      weeks: limite(52),
    }).strict();
    const parsed = schema.safeParse(input ?? {});
    if (!parsed.success) throw new Error(`Invalid input: ${parsed.error.message}`);
    return await _listSocialMetrics(parsed.data);
  },
};

const listSocialPostsTool: ToolDefinition = {
  name: 'aceleriq_list_social_posts',
  title: 'Instagram — histórico de publicações',
  description: 'Histórico das publicações do cliente com o desempenho real de cada uma: curtidas, comentários, alcance, salvamentos, compartilhamentos e interações totais, com a legenda e o link do post. Vem com o ranking das cinco que mais performaram. Use para dizer O QUE funcionou, com o post na mão, em vez de falar de conteúdo em geral.',
  scopes: ['reports:read'] as const,
  annotations: READ_ANNOTATIONS,
  inputSchema: {
    type: 'object',
    properties: {
      client_id: { type: 'string', format: 'uuid' },
      limit: { type: 'integer', minimum: 1, maximum: 100, description: 'Quantas publicações. Padrão 25.' },
    },
    additionalProperties: false,
  },
  handler: async (input) => {
    const schema = z.object({
      client_id: z.string().uuid().optional(),
      limit: limite(100),
    }).strict();
    const parsed = schema.safeParse(input ?? {});
    if (!parsed.success) throw new Error(`Invalid input: ${parsed.error.message}`);
    return await _listSocialPosts(parsed.data);
  },
};

const getAdsCreativesTool: ToolDefinition = {
  name: 'aceleriq_get_ads_creatives',
  title: 'Meta Ads — desempenho por criativo',
  description: 'O desempenho de cada PECA de anuncio, que e a pergunta que campanha nao responde: campanha diz quanto se gastou, criativo diz QUAL arte fez o trabalho. Traz nome, miniatura, imagem, titulo e texto de cada anuncio, mais gasto, impressoes, cliques, cliques no link, CTR medio e custo por clique no link no periodo, com dois rankings prontos. ATENCAO a duas coisas: o endereco da miniatura vem da Meta e EXPIRA, entao imagem que nao carrega e normal e nao defeito; e `maior_alcance_em_um_dia` NAO e a soma do alcance, porque a mesma pessoa alcancada em dois dias nao sao duas pessoas — somar daria um numero inventado. COLETA: a resposta traz `coleta` por conta de anúncios (coletado_em, atrasada, erro, saldo_disponivel); se `atrasada` for true, diga que o número pode estar velho e cite o erro em vez de tratar como atual.',
  scopes: ['reports:read'] as const,
  annotations: READ_ANNOTATIONS,
  inputSchema: {
    type: 'object',
    properties: {
      client_id: { type: 'string', format: 'uuid' },
      days: { type: 'number', description: 'Janela em dias (1 a 30). Padrao 30.' },
      limit: { type: 'number', description: 'Quantas pecas devolver. Padrao 50.' },
    },
    additionalProperties: false,
  },
  handler: async (input) => {
    const schema = z.object({
      client_id: z.string().uuid().optional(),
      days: limite(30, 1).optional(),
      limit: limite(200, 1).optional(),
    }).strict();
    const parsed = schema.safeParse(input ?? {});
    if (!parsed.success) throw new Error(`Invalid input: ${parsed.error.message}`);
    return await _listAdsCreatives(parsed.data);
  },
};

const getAdsCampaignsTool: ToolDefinition = {
  name: 'aceleriq_get_ads_campaigns',
  title: 'Meta Ads — campanhas e situação',
  description: 'As campanhas de Meta Ads do cliente com nome, objetivo, verba diária ou total configurada, datas e situação. Traz status (o que a equipe configurou) e effective_status (o que a Meta está realmente fazendo) — os dois discordam com frequência, e quem vale é o segundo: campanha marcada como ativa pode estar parada por verba, conta ou reprovação. COLETA: a resposta traz `coleta` por conta de anúncios (coletado_em, atrasada, erro, saldo_disponivel); se `atrasada` for true, diga que o número pode estar velho e cite o erro em vez de tratar como atual.',
  scopes: ['reports:read'] as const,
  annotations: READ_ANNOTATIONS,
  inputSchema: {
    type: 'object',
    properties: {
      client_id: { type: 'string', format: 'uuid' },
      only_active: { type: 'boolean', description: 'Só o que a Meta está realmente rodando agora.' },
    },
    additionalProperties: false,
  },
  handler: async (input) => {
    const schema = z.object({
      client_id: z.string().uuid().optional(),
      only_active: z.boolean().optional(),
    }).strict();
    const parsed = schema.safeParse(input ?? {});
    if (!parsed.success) throw new Error(`Invalid input: ${parsed.error.message}`);
    return await _listAdsCampaigns(parsed.data);
  },
};

const getAdsPerformanceTool: ToolDefinition = {
  name: 'aceleriq_get_ads_performance',
  title: 'Meta Ads — desempenho por dia e por campanha',
  description: 'O desempenho REAL das campanhas: investimento, alcance, exibições, cliques no link, os resultados por tipo (conversas iniciadas, cadastros, compras) e as VENDAS. Devolve o dia a dia (para ver tendência) E o total já agregado por campanha (para responder quanto rendeu). Vendas: `sales` em cada campanha e no total soma as registradas a mão no painel (WhatsApp, Instagram, balcão: dia, canal, campanha, valor quando se sabe) com as rastreadas pelo pixel, e traz custo por venda. Otimize por venda antes de otimizar por lead: campanha que vendeu recebe verba, campanha que gastou sem vender pausa ou troca criativo, lead sem venda é atendimento/oferta. ATENÇÃO ao ler: alcance NÃO se soma entre dias — a mesma pessoa alcançada em dois dias não são duas pessoas; o campo reach do agregado já é o maior dia, que é o piso honesto. Em results_by_type, qual tipo É o resultado depende do objetivo da campanha. COLETA: a resposta traz `coleta` por conta de anúncios (coletado_em, atrasada, erro, saldo_disponivel); se `atrasada` for true, diga que o número pode estar velho e cite o erro em vez de tratar como atual. CRM DO CLIENTE: com client_id vem `crm_do_cliente`, os leads que a equipe do cliente marcou como tráfego pago no CRM da Aceleriq, por campanha, com vendas, valor ganho, gasto, custo por lead e custo por venda de verdade. Antes de dizer que uma campanha vai bem ou mal, confira ali se os leads viraram venda; leads_trafego 0 com gasto alto quer dizer que ninguém marcou a origem no card, não que o anúncio não trouxe nada.',
  scopes: ['reports:read'] as const,
  annotations: READ_ANNOTATIONS,
  inputSchema: {
    type: 'object',
    properties: {
      client_id: { type: 'string', format: 'uuid' },
      days: { type: 'integer', minimum: 1, maximum: 30, description: 'Janela em dias. Padrão e máximo 30, que é o que a coleta guarda.' },
    },
    additionalProperties: false,
  },
  handler: async (input) => {
    const schema = z.object({
      client_id: z.string().uuid().optional(),
      days: limite(30),
    }).strict();
    const parsed = schema.safeParse(input ?? {});
    if (!parsed.success) throw new Error(`Invalid input: ${parsed.error.message}`);
    return await _listAdsPerformance(parsed.data);
  },
};

// ─── Mesas: estudar o que foi gerado antes de rodar tráfego (v1.46.0) ──────
import { mesaAdsContexto as _mesaAdsContexto, mesaFotoContexto as _mesaFotoContexto } from '../mcp-server/modulos/mcp-mesas-services.ts';

const mesaAdsContextoTool: ToolDefinition = {
  name: 'aceleriq_mesa_ads_contexto',
  title: 'Mesa Ads: estudar antes de subir anúncios',
  description:
    'Tudo o que a Mesa Ads produziu para um cliente, numa chamada, para quem vai rodar o tráfego ESTUDAR antes de propor ou subir campanha: o briefing atual (oferta, público, objeções, provas autorizadas, destino, objetivo, verba e restrições), as ofertas (a escolhida em destaque, com riscos e provas necessárias), os planos de teste com cada ângulo e o PORQUÊ dele (hipótese, mecanismo, prova, ganchos, estilo visual, pontuação e notas do Jev), os ângulos DESCARTADOS com o motivo, a estrutura de conjuntos e as lacunas, os criativos com a copy escolhida, o pacote completo de copy (variações de texto, títulos, descrições, CTAs, ganchos e a orientação ao gestor: objetivo, evento de otimização, público, UTM, regras de corte e escala) e a arte final de cada um com URL assinada (vale 1 hora; entregue em Arquivos quando já entregue, senão a versão mais recente do Estúdio), mais as análises da conta mais recentes e os aprendizados. Leia `como_estudar` e respeite: nada fora do briefing vira promessa, verba só se o briefing tiver, nunca invente prova, número, depoimento ou urgência, e as políticas da Meta são regra dura. Use `plano_id` para focar em um plano. Só leitura.',
  scopes: ['reports:read'] as const,
  annotations: READ_ANNOTATIONS,
  inputSchema: {
    type: 'object',
    properties: {
      client_id: { type: 'string', format: 'uuid', description: 'Id do cliente (aceleriq_list_clients).' },
      plano_id: { type: 'string', format: 'uuid', description: 'Só este plano de teste e os criativos dele.' },
      limite_planos: { type: 'integer', minimum: 1, maximum: 20, description: 'Planos mais recentes. Padrão 5.' },
      limite_criativos: { type: 'integer', minimum: 1, maximum: 80, description: 'Criativos mais recentes. Padrão 30.' },
      incluir_urls: { type: 'boolean', description: 'URL assinada das artes (padrão sim). Falso deixa a resposta menor.' },
    },
    required: ['client_id'],
    additionalProperties: false,
  },
  handler: async (input, ctx) => {
    const schema = z.object({
      client_id: UUID,
      plano_id: UUID.optional(),
      limite_planos: limite(20),
      limite_criativos: limite(80),
      incluir_urls: z.boolean().optional(),
    }).strict();
    const parsed = schema.safeParse(input ?? {});
    if (!parsed.success) {
      throw new Error(`Invalid input: ${parsed.error.issues.map(i => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ')}`);
    }
    return await _mesaAdsContexto(parsed.data as { client_id: string }, ctx);
  },
};

// MCP 2.8 (12/10/2026): o serviço fica em mcp-server/modulos (fora de _shared, perto do teto).
import { diagnosticoDoInstagram as _diagnosticoDoInstagram, saudeDaContaDeAds as _saudeDaContaDeAds } from '../mcp-server/modulos/saude-das-mesas.ts';

const SO_CLIENTE = {
  type: 'object',
  properties: { client_id: { type: 'string', format: 'uuid', description: 'Id do cliente (aceleriq_list_clients).' } },
  required: ['client_id'],
  additionalProperties: false,
} as const;

const mesaAdsSaudeTool: ToolDefinition = {
  name: 'aceleriq_mesa_ads_saude',
  title: 'Mesa Ads: auditoria e memória da conta',
  description:
    'A saúde da conta de anúncios do cliente: a última auditoria (nota de 0 a 100, faixa valendo/provisoria/dado_insuficiente, cobertura, os controles que falharam com a evidência e a ação, as 5 prioridades em ordem e a evolução das últimas rodadas) e a memória da conta (finanças calculadas pelo painel: custo máximo por resultado, ROAS de equilíbrio, valor do cliente no ano e o que falta preencher; comportamento, mercado e dados). Use antes de propor otimização ou verba. Só leitura: nada muda na conta por aqui.',
  scopes: ['reports:read'] as const,
  annotations: READ_ANNOTATIONS,
  inputSchema: SO_CLIENTE,
  handler: async (input, ctx) => {
    const parsed = z.object({ client_id: UUID }).strict().safeParse(input ?? {});
    if (!parsed.success) throw new Error(`Invalid input: ${parsed.error.message}`);
    return await _saudeDaContaDeAds(parsed.data as { client_id: string }, ctx);
  },
};

const instagramDiagnosticoTool: ToolDefinition = {
  name: 'aceleriq_instagram_diagnostico',
  title: 'Instagram: diagnóstico do perfil em 9 partes',
  description:
    'O diagnóstico do perfil do Instagram do cliente feito na aba Redes: foto, nome, @, bio, link, categoria, destaques, posts fixados e grade, cada parte com estado (passa, melhorar, falha, nao_lido), o porquê e como corrigir, a nota e os posts que mais renderam para fixar. Use para propor a pauta do perfil. Só leitura.',
  scopes: ['reports:read'] as const,
  annotations: READ_ANNOTATIONS,
  inputSchema: SO_CLIENTE,
  handler: async (input, ctx) => {
    const parsed = z.object({ client_id: UUID }).strict().safeParse(input ?? {});
    if (!parsed.success) throw new Error(`Invalid input: ${parsed.error.message}`);
    return await _diagnosticoDoInstagram(parsed.data as { client_id: string }, ctx);
  },
};

// MCP 2.9 (12/10/2026): Dia Prioritário (fonte oficial cliente_dia_prioritario; serviço em mcp-server/modulos).
import { diaPrioritarioLer as _diaPrioritarioLer, diaPrioritarioRegistrar as _diaPrioritarioRegistrar } from '../mcp-server/modulos/dia-prioritario.ts';

const TIPOS_DO_REGISTRO_DO_DIA = ['ligacao', 'reuniao', 'alinhamento', 'mensagem', 'sem_contato'] as const;

const diaPrioritarioTool: ToolDefinition = {
  name: 'aceleriq_dia_prioritario',
  title: 'Dia Prioritário: clientes do dia, semana e preparação',
  description:
    'O Dia Prioritário de cada cliente recorrente (um dia útil fixo de atenção estratégica), lido da fonte oficial do painel. Devolve a distribuição da semana (segunda a sexta, com situação confirmado ou provisório), os clientes sem dia por não terem recorrência ativa e, para a data pedida (padrão hoje em São Paulo) ou para um client_id, a preparação de cada cliente com dados reais: tarefas abertas, atrasadas e desta semana, captações que vêm aí e se caem no dia, últimos registros do Dia Prioritário, último ritual enviado e o resumo do dossiê. Leia `como_usar` (antes, durante e depois do dia). Não substitui rituais nem o atendimento da semana. Só leitura.',
  scopes: ['clients:read'] as const,
  annotations: READ_ANNOTATIONS,
  inputSchema: {
    type: 'object',
    properties: {
      data: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$', description: 'YYYY-MM-DD (São Paulo). Padrão: hoje.' },
      client_id: { type: 'string', format: 'uuid', description: 'Só a preparação deste cliente, em qualquer dia.' },
    },
    additionalProperties: false,
  },
  handler: async (input, ctx) => {
    const parsed = z.object({ data: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), client_id: UUID.optional() }).strict().safeParse(input ?? {});
    if (!parsed.success) throw new Error(`Invalid input: ${parsed.error.message}`);
    return await _diaPrioritarioLer(parsed.data, ctx);
  },
};

const diaPrioritarioRegistrarTool: ToolDefinition = {
  name: 'aceleriq_dia_prioritario_registrar',
  title: 'Dia Prioritário: registrar o que aconteceu',
  description:
    'Registra no histórico do cliente o que aconteceu no Dia Prioritário: ligacao, reuniao, mensagem, alinhamento (interno) ou sem_contato (sem necessidade de contato nesta semana), com resumo, combinados e próximos passos. Vai para o mesmo histórico do dossiê (que se atualiza pela fila) e para a Central. Não envia nada ao cliente, não cria tarefa e não agenda nada: próximos passos viram tarefa só pelas ferramentas de tarefa, quando autorizados. Registre só o que de fato aconteceu (a data não pode ser futura).',
  scopes: ['clients:write'] as const,
  annotations: { ...WRITE_ANNOTATIONS, idempotentHint: true },
  inputSchema: {
    type: 'object',
    properties: {
      client_id: { type: 'string', format: 'uuid' },
      tipo: { type: 'string', enum: [...TIPOS_DO_REGISTRO_DO_DIA] },
      resumo: { type: 'string', maxLength: 2000 },
      combinados: { type: 'string', maxLength: 2000 },
      proximos_passos: { type: 'string', maxLength: 2000 },
      data: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$', description: 'Quando aconteceu (padrão hoje, São Paulo).' },
      idempotency_key: { type: 'string', minLength: 8, maxLength: 128, description: 'Chave única da ação. Repetir a mesma chave não refaz nada (24 h, por credencial).' },
    },
    required: ['client_id', 'tipo', 'idempotency_key'],
    additionalProperties: false,
  },
  handler: async (input, ctx) => {
    const parsed = z.object({
      client_id: UUID,
      tipo: z.enum(TIPOS_DO_REGISTRO_DO_DIA),
      resumo: z.string().max(2000).optional(),
      combinados: z.string().max(2000).optional(),
      proximos_passos: z.string().max(2000).optional(),
      data: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      idempotency_key: CHAVE_IDEMPOTENTE,
    }).strict().safeParse(input ?? {});
    if (!parsed.success) throw new Error(`Invalid input: ${parsed.error.issues.map(i => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ')}`);
    return await _diaPrioritarioRegistrar(parsed.data as Parameters<typeof _diaPrioritarioRegistrar>[0], ctx);
  },
};

// MCP 2.13 (17/10/2026): pedidos de acesso. O agente pede senha, código ou "conectar" com o print da tela,
// o dono responde no painel e a senha fica no cofre. Serviço em mcp-server/modulos/acesso.ts.
import { acessoEstado as _acessoEstado, acessoPedir as _acessoPedir, acessoUsar as _acessoUsar, COMO_PEDIR_ACESSO } from '../mcp-server/modulos/acesso.ts';
import { TIPOS_DE_PEDIDO, MIMES_DO_PRINT } from '../mcp-server/modulos/acesso-regras.ts';

const OPERADOR_DO_ACESSO = z.string().regex(/^[a-z][a-z0-9-]{1,38}$/);
const errosDoAcesso = (e: z.ZodError) => `Invalid input: ${e.issues.map(i => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ')}`;

const acessoPedirTool: ToolDefinition = {
  name: 'aceleriq_acesso_pedir',
  title: 'Pedir acesso ao dono (senha, código ou conectar)',
  description:
    'Abre um pedido de acesso quando o agente chega num login e precisa de senha, código de verificação ou outra confirmação. Mande o print da tela (print_base64, até 3 MB, PNG/JPEG/WEBP) e uma mensagem curta. O dono recebe um aviso, responde num formulário seguro e a senha vai para o cofre do cliente. '
    + 'Se tipo=senha e o cofre já tem o acesso liberado para aquele cliente e site, responde {ja_lembrado: true, vault_item_id} sem abrir pedido: chame aceleriq_acesso_usar. '
    + "Facebook, Instagram, Meta e Google (Gmail, YouTube) por senha ou código são recusados: use tipo 'conectar' com o link oficial da Composio em link_para_conectar. "
    + 'Pedido igual ainda aberto não é duplicado. ' + COMO_PEDIR_ACESSO,
  scopes: ['aceleriq:write'],
  annotations: { readOnlyHint: false, idempotentHint: false, destructiveHint: false, openWorldHint: false },
  inputSchema: {
    type: 'object',
    properties: {
      operator: { type: 'string', pattern: '^[a-z][a-z0-9-]{1,38}$', description: 'Slug do agente que pede (como em aceleriq_operator_board).' },
      tipo: { type: 'string', enum: [...TIPOS_DE_PEDIDO], description: "senha, codigo (verificação), conectar (Meta/Google e afins, com link oficial) ou outro." },
      site: { type: 'string', minLength: 2, maxLength: 120, description: 'Nome ou domínio do site (ex.: "app.rdstation.com").' },
      url: { type: 'string', maxLength: 2000, description: 'Endereço da tela de login, sem tokens.' },
      conta: { type: 'string', maxLength: 200, description: 'Usuário ou e-mail sugerido para a conta.' },
      mensagem: { type: 'string', minLength: 3, maxLength: 500, description: 'Mensagem curta ao dono: o que você está fazendo e o que precisa. Nunca senha ou código.' },
      client_id: { type: 'string', format: 'uuid', description: 'Cliente dono do acesso (permite usar o cofre e o ja_lembrado).' },
      kanban_task_id: { type: 'string', format: 'uuid', description: 'Tarefa em que o agente está (o cliente sai dela quando client_id falta).' },
      link_para_conectar: { type: 'string', maxLength: 2000, description: "Para tipo 'conectar': o link oficial (Composio/OAuth) que o dono clica." },
      print_base64: { type: 'string', description: 'Print da tela em base64 (ou data URL), até 3 MB.' },
      print_mime: { type: 'string', enum: [...MIMES_DO_PRINT], description: 'Opcional: o tipo é conferido pelos bytes.' },
    },
    required: ['operator', 'tipo', 'site', 'mensagem'],
    additionalProperties: false,
  },
  handler: async (input, ctx) => {
    const parsed = z.object({
      operator: OPERADOR_DO_ACESSO,
      tipo: z.enum(TIPOS_DE_PEDIDO),
      site: z.string().trim().min(2).max(120),
      url: z.string().max(2000).optional(),
      conta: z.string().max(200).optional(),
      mensagem: z.string().trim().min(3).max(500),
      client_id: UUID.optional(),
      kanban_task_id: UUID.optional(),
      link_para_conectar: z.string().max(2000).optional(),
      print_base64: z.string().max(4_500_000).optional(),
      print_mime: z.enum(MIMES_DO_PRINT).optional(),
    }).strict().safeParse(input ?? {});
    if (!parsed.success) throw new Error(errosDoAcesso(parsed.error));
    return await _acessoPedir(parsed.data, ctx);
  },
};

const acessoEstadoTool: ToolDefinition = {
  name: 'aceleriq_acesso_estado',
  title: 'Estado do pedido de acesso',
  description:
    'Consulta um pedido aberto com aceleriq_acesso_pedir; chame a cada 30 a 60 s. Devolve {status, tipo}. '
    + 'Código respondido e dentro dos 10 min: devolve {codigo} UMA vez e o código é apagado e o pedido marcado usado na mesma transação. '
    + 'Senha respondida: devolve {vault_item_id}; chame aceleriq_acesso_usar com ele e o pedido_id. '
    + 'Conectar/outro respondido: o dono fez o que foi pedido, tente de novo. Cancelado: não insista por outro caminho. '
    + 'NUNCA escreva o código em diário, comentário, tarefa, relatório ou mensagem.',
  scopes: ['aceleriq:write'],
  annotations: { readOnlyHint: false, idempotentHint: false, destructiveHint: false, openWorldHint: false },
  inputSchema: {
    type: 'object',
    properties: {
      operator: { type: 'string', pattern: '^[a-z][a-z0-9-]{1,38}$', description: 'Slug do agente que abriu o pedido.' },
      pedido_id: { type: 'string', format: 'uuid' },
    },
    required: ['operator', 'pedido_id'],
    additionalProperties: false,
  },
  handler: async (input, ctx) => {
    const parsed = z.object({ operator: OPERADOR_DO_ACESSO, pedido_id: UUID }).strict().safeParse(input ?? {});
    if (!parsed.success) throw new Error(errosDoAcesso(parsed.error));
    return await _acessoEstado(parsed.data, ctx);
  },
};

const acessoUsarTool: ToolDefinition = {
  name: 'aceleriq_acesso_usar',
  title: 'Usar acesso do cofre no login',
  description:
    'Primeira chamada ao chegar num login. Devolve {usuario, senha, url} do item do cofre só se o dono liberou o item para agentes (agentes_podem_usar) ou se acabou de responder o seu pedido (vale uma vez; o pedido vira usado). '
    + 'Mande vault_item_id (de aceleriq_acesso_estado ou ja_lembrado), ou client_id e site. Fica registrado quem usou qual item e quando, sem a senha. '
    + 'Facebook, Instagram, Meta e Google nunca por senha: use aceleriq_acesso_pedir com tipo conectar. '
    + 'Use a senha só neste login. NUNCA escreva senha em diário, comentário, tarefa, relatório ou mensagem; depois de usar, não guarde.',
  scopes: ['aceleriq:write'],
  annotations: { readOnlyHint: false, idempotentHint: false, destructiveHint: false, openWorldHint: false },
  inputSchema: {
    type: 'object',
    properties: {
      operator: { type: 'string', pattern: '^[a-z][a-z0-9-]{1,38}$', description: 'Slug do agente que vai usar.' },
      vault_item_id: { type: 'string', format: 'uuid' },
      pedido_id: { type: 'string', format: 'uuid', description: 'O pedido respondido, quando houver.' },
      client_id: { type: 'string', format: 'uuid' },
      site: { type: 'string', maxLength: 120, description: 'Nome ou domínio do site, com client_id.' },
      conta: { type: 'string', maxLength: 200, description: 'Usuário, quando o cliente tem mais de uma conta no site.' },
    },
    required: ['operator'],
    additionalProperties: false,
  },
  handler: async (input, ctx) => {
    const parsed = z.object({
      operator: OPERADOR_DO_ACESSO,
      vault_item_id: UUID.optional(),
      pedido_id: UUID.optional(),
      client_id: UUID.optional(),
      site: z.string().trim().max(120).optional(),
      conta: z.string().max(200).optional(),
    }).strict().safeParse(input ?? {});
    if (!parsed.success) throw new Error(errosDoAcesso(parsed.error));
    return await _acessoUsar(parsed.data, ctx);
  },
};

// MCP 2.10 (14/10/2026): texto do ritual por automação, com o mesmo escritor da Central e sem efeito colateral.
import { RITUAIS_DA_AUTOMACAO, ritualRedigirPorAutomacao as _ritualRedigir } from '../mcp-server/modulos/ritual-automatico.ts';
// 19/10: rascunho de ritual de agente passa pelo escritor da Central.
import { rascunhoComEscritor as _rascunhoComEscritor, ritualDoTitulo as _ritualDoTitulo } from '../mcp-server/modulos/rascunho-de-ritual.ts';

const ritualRedigirTool: ToolDefinition = {
  name: 'aceleriq_ritual_redigir',
  title: 'Ritual: redigir o texto (automação)',
  description:
    'Escreve o texto do ritual de relacionamento (rota_semana, meio_semana ou prova_movimento) com o MESMO escritor da Central de experiência: lê o dossiê de contexto (ou os fatos enviados), a continuidade dos rituais anteriores, o estado real do cliente e confere as promessas do último ritual. Devolve título, texto, próximo passo, alertas, tarefas sugeridas e a conferência de repetição, marcados como proposta automática (origem=automacao, confirmado_pelo_dono=false). NÃO grava relatório, NÃO cria nem altera tarefa e NÃO envia nada. Para guardar use aceleriq_create_report_draft; para aprovar e enviar, a Revisão do Ciclo. Gasta modelo pago a cada chamada: chame uma vez por ritual.',
  scopes: ['reports:write'] as const,
  annotations: { ...WRITE_ANNOTATIONS, idempotentHint: false },
  inputSchema: {
    type: 'object',
    properties: {
      client_id: { type: 'string', format: 'uuid' },
      ritual: { type: 'string', enum: [...RITUAIS_DA_AUTOMACAO] },
      fatos: { type: 'string', maxLength: 60000, description: 'Fatos para o texto. Padrão: o dossiê de contexto atual do cliente.' },
    },
    required: ['client_id', 'ritual'],
    additionalProperties: false,
  },
  handler: async (input, ctx) => {
    const parsed = z.object({
      client_id: UUID,
      ritual: z.enum(RITUAIS_DA_AUTOMACAO),
      fatos: z.string().max(60000).optional(),
    }).strict().safeParse(input ?? {});
    if (!parsed.success) throw new Error(`Invalid input: ${parsed.error.issues.map(i => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ')}`);
    return await _ritualRedigir(parsed.data as Parameters<typeof _ritualRedigir>[0], ctx);
  },
};

const mesaFotoContextoTool: ToolDefinition = {
  name: 'aceleriq_mesa_foto_contexto',
  title: 'Mesa Foto: kits, ensaios e fotos aprovadas',
  description:
    'O estúdio fotográfico do cliente (Mesa Foto) para estudar antes de montar criativo ou propor tráfego: os kits (produto, pessoa, alimento e outros) com o que é invariável, o que foi observado ou informado e as LACUNAS de evidência, com as fotos de referência (URL assinada); os ensaios com as tomadas, o modo de cada uma (preservar, luz e cor, cenário, ângulo), as versões, a conferência e qual foi aprovada; e as fotos APROVADAS do acervo com URL assinada (vale 1 hora). Só foto aprovada serve para anúncio; versão em modo ângulo mostra partes geradas e não prova detalhe do produto; o que está em lacuna não se promete. Se a Mesa Foto ainda não estiver no banco deste ambiente, a resposta diz isso em `avisos` e volta vazia (disponivel=false). Só leitura.',
  scopes: ['files:read'] as const,
  annotations: READ_ANNOTATIONS,
  inputSchema: {
    type: 'object',
    properties: {
      client_id: { type: 'string', format: 'uuid', description: 'Id do cliente (aceleriq_list_clients).' },
      limite: { type: 'integer', minimum: 1, maximum: 100, description: 'Fotos aprovadas mais recentes. Padrão 40.' },
      incluir_urls: { type: 'boolean', description: 'URL assinada das fotos (padrão sim).' },
    },
    required: ['client_id'],
    additionalProperties: false,
  },
  handler: async (input, ctx) => {
    const schema = z.object({
      client_id: UUID,
      limite: limite(100),
      incluir_urls: z.boolean().optional(),
    }).strict();
    const parsed = schema.safeParse(input ?? {});
    if (!parsed.success) {
      throw new Error(`Invalid input: ${parsed.error.issues.map(i => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ')}`);
    }
    return await _mesaFotoContexto(parsed.data as { client_id: string }, ctx);
  },
};

// ─── MCP 2.3: cérebro do cliente e ações nas mesas ────────────
// Ler não basta: quando precisar, o agente AGE nas mesas. Cada ação chama a
// função da mesa pelo servidor, com a sessão da pessoa conectada (OAuth), e a
// mesa confere acesso e regra como na tela. A regra de negócio fica na mesa
// (mcp-server/modulos/mcp-mesas-acoes.ts só leva o pedido e devolve o resultado com a prova).
import {
  adsArteGerar as _adsArteGerar,
  adsBriefingSalvar as _adsBriefingSalvar,
  adsCriativosProduzir as _adsCriativosProduzir,
  adsEntregarAoGestor as _adsEntregarAoGestor,
  adsOfertaDoContexto as _adsOfertaDoContexto,
  adsOfertaSalvar as _adsOfertaSalvar,
  adsPlanoGerar as _adsPlanoGerar,
  calendarioGravar as _calendarioGravar,
  calendarioPedido as _calendarioPedido,
  campanhaCriar as _campanhaCriar,
  campanhaSalvar as _campanhaSalvar,
  enviarParaAprovacao as _enviarParaAprovacao,
} from '../mcp-server/modulos/mcp-mesas-acoes.ts';
import { cerebroLer as _cerebroLer, cerebroRegistrar as _cerebroRegistrar } from './mcp-cerebro-services.ts';
import { AREAS_DO_CEREBRO, CATEGORIAS_DO_CEREBRO } from './cerebro-do-cliente.ts';

const MESAS_WRITE: readonly ToolScope[] = ['mesas:write'];
const CHAVE_IDEMPOTENTE = z.string().min(8).max(128).regex(/^[A-Za-z0-9._:-]+$/, 'idempotency_key must be 8-128 chars, [A-Za-z0-9._:-]');
const CHAVE_IDEMPOTENTE_JSON = { type: 'string', minLength: 8, maxLength: 128, description: 'Chave única da ação. Repetir a mesma chave não refaz nada (24 h, por credencial).' };
const DATA_REAL = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(isRealToolDate, { message: 'must be a real calendar date (YYYY-MM-DD)' });
const COMO_AGIR =
  ' Exige conexão OAuth ou chave de API cujo dono é admin ou gestor: a ação roda com a sessão da pessoa (ou do dono da chave) e grava quem fez; chave sem dono recebe recusa explicada. Toda resposta traz feito_por (principal, pessoa e correlation_id), e a chamada fica no log de auditoria do MCP sem segredo.';

function ferramentaDeMesa(
  name: string,
  title: string,
  description: string,
  schema: z.ZodTypeAny,
  jsonSchema: Record<string, unknown>,
  fn: (input: any, ctx: AuthContext) => Promise<unknown>,
  opcoes: { longa?: boolean; destrutiva?: boolean; idempotente?: boolean } = {},
): ToolDefinition {
  return {
    name,
    title,
    description: `${description}${COMO_AGIR}`,
    scopes: MESAS_WRITE,
    longRunning: opcoes.longa === true,
    annotations: { readOnlyHint: false, idempotentHint: opcoes.idempotente ?? true, destructiveHint: opcoes.destrutiva === true, openWorldHint: false },
    inputSchema: jsonSchema,
    handler: async (input, ctx) => {
      const parsed = schema.safeParse(input ?? {});
      if (!parsed.success) {
        throw new Error(`Invalid input: ${parsed.error.issues.map(i => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ')}`);
      }
      return await fn(parsed.data, ctx);
    },
  };
}

const BRIEFING_DA_CAMPANHA = z.object({
  produtos: z.array(z.object({ nome: z.string().min(1).max(120), por_que: z.string().max(500).optional() }).strict()).max(5).optional(),
  oferta: z.string().max(600).optional(),
  mensagem_central: z.string().max(400).optional(),
  publico: z.string().max(600).optional(),
  provas: z.array(z.string().max(300)).max(6).optional(),
  tom: z.string().max(300).optional(),
  cta: z.string().max(200).optional(),
}).strict();
const BRIEFING_DA_CAMPANHA_JSON = {
  type: 'object',
  description: 'Briefing da campanha. Campos: produtos [{nome, por_que}] (até 5), oferta, mensagem_central, publico, provas (até 6, só provas reais), tom, cta.',
  properties: {
    produtos: { type: 'array', maxItems: 5, items: { type: 'object', properties: { nome: { type: 'string' }, por_que: { type: 'string' } }, required: ['nome'], additionalProperties: false } },
    oferta: { type: 'string' }, mensagem_central: { type: 'string' }, publico: { type: 'string' },
    provas: { type: 'array', maxItems: 6, items: { type: 'string' } }, tom: { type: 'string' }, cta: { type: 'string' },
  },
  additionalProperties: false,
};
const IMAGENS_DA_CAMPANHA = z.array(z.object({
  imagem_id: UUID,
  papel: z.enum(['heroi', 'apoio', 'ambiente']).optional(),
  nota: z.string().max(400).optional(),
}).strict()).max(12);
const IMAGENS_DA_CAMPANHA_JSON = {
  type: 'array',
  maxItems: 12,
  description: 'Fotos do acervo do cliente (ids de aceleriq_mesa_foto_contexto, fotos_aprovadas). papel: heroi, apoio ou ambiente. A lista enviada SUBSTITUI a da campanha; foto fora do acervo ativo do cliente volta em imagens_recusadas.',
  items: {
    type: 'object',
    properties: { imagem_id: { type: 'string', format: 'uuid' }, papel: { type: 'string', enum: ['heroi', 'apoio', 'ambiente'] }, nota: { type: 'string', maxLength: 400 } },
    required: ['imagem_id'],
    additionalProperties: false,
  },
};

const calendarioPedidoTool = ferramentaDeMesa(
  'aceleriq_mesa_calendario_pedido',
  'Mesa: pedir conteúdo rápido ao agente do mês',
  'Conteúdo rápido no calendário do cliente: o estrategista do mês (a mesma IA do botão da Mesa) recebe o pedido em linguagem livre ("três conteúdos para a campanha X", "a agenda de hoje") e devolve uma PROPOSTA com os itens prontos (tema, data útil, formato, roteiro dos cards, legenda e CTA), usando o contexto real do cliente, o dossiê, o cérebro e a campanha se informada. Nada entra na agenda ainda: grave com aceleriq_mesa_calendario_gravar depois de revisar. Gasta crédito de IA: exige confirmar_custo=true. Pode levar alguns minutos.',
  z.object({
    client_id: UUID,
    mensagem: z.string().min(3).max(4000),
    data_inicio: DATA_REAL.optional(),
    campanha_id: UUID.optional(),
    confirmar_custo: z.literal(true),
    idempotency_key: CHAVE_IDEMPOTENTE,
  }).strict(),
  {
    type: 'object',
    properties: {
      client_id: { type: 'string', format: 'uuid' },
      mensagem: { type: 'string', minLength: 3, maxLength: 4000, description: 'O pedido, como a equipe escreveria na Mesa.' },
      data_inicio: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$', description: 'A partir de quando (padrão hoje). Só dias úteis.' },
      campanha_id: { type: 'string', format: 'uuid', description: 'Campanha da Mesa a que os conteúdos pertencem.' },
      confirmar_custo: { type: 'boolean', const: true, description: 'Tem que ser true: a ação usa IA paga.' },
      idempotency_key: CHAVE_IDEMPOTENTE_JSON,
    },
    required: ['client_id', 'mensagem', 'confirmar_custo', 'idempotency_key'],
    additionalProperties: false,
  },
  ({ confirmar_custo: _c, ...input }, ctx) => _calendarioPedido(input, ctx),
  { longa: true, idempotente: false },
);

const calendarioGravarTool = ferramentaDeMesa(
  'aceleriq_mesa_calendario_gravar',
  'Mesa: gravar a proposta na agenda do mês',
  'Grava na agenda do cliente os itens de uma proposta pronta da Mesa (de aceleriq_mesa_calendario_pedido ou de uma campanha): cada item vira tarefa de produção no Kanban e no calendário editorial, com a data útil, o roteiro dos cards e a legenda na descrição; a foto da campanha de cada card segue para o Estúdio. Item que já existe na agenda (mesmo título na mesma data) não é recriado. Não aprova, não agenda post, não publica.',
  z.object({ proposta_id: UUID, project_id: UUID.optional(), idempotency_key: CHAVE_IDEMPOTENTE }).strict(),
  {
    type: 'object',
    properties: {
      proposta_id: { type: 'string', format: 'uuid', description: 'Proposta devolvida pelo pedido ou pela campanha.' },
      project_id: { type: 'string', format: 'uuid', description: 'Projeto do cliente onde as tarefas entram (padrão: o da proposta).' },
      idempotency_key: CHAVE_IDEMPOTENTE_JSON,
    },
    required: ['proposta_id', 'idempotency_key'],
    additionalProperties: false,
  },
  (input, ctx) => _calendarioGravar(input, ctx),
);

const campanhaCriarTool = ferramentaDeMesa(
  'aceleriq_mesa_campanha_criar',
  'Mesa: criar campanha com o estrategista',
  'Cria uma campanha inteira na Mesa do cliente: o estrategista monta nome, conceito, identidade do tema com selo e os conteúdos numa proposta pronta para gravar. O briefing e as imagens enviados valem sobre o que ele sugerir. Período de até 2 meses. Gasta crédito de IA: exige confirmar_custo=true. Pode levar alguns minutos. Depois: ajuste com aceleriq_mesa_campanha_salvar e grave os conteúdos com aceleriq_mesa_calendario_gravar.',
  z.object({
    client_id: UUID,
    pedido: z.string().min(3).max(4000),
    periodo_inicio: DATA_REAL.optional(),
    periodo_fim: DATA_REAL.optional(),
    quantidade: limite(12),
    briefing: BRIEFING_DA_CAMPANHA.optional(),
    imagens: IMAGENS_DA_CAMPANHA.optional(),
    confirmar_custo: z.literal(true),
    idempotency_key: CHAVE_IDEMPOTENTE,
  }).strict(),
  {
    type: 'object',
    properties: {
      client_id: { type: 'string', format: 'uuid' },
      pedido: { type: 'string', minLength: 3, maxLength: 4000, description: 'Tema, ocasião e oferta da campanha.' },
      periodo_inicio: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
      periodo_fim: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
      quantidade: { type: 'integer', minimum: 1, maximum: 12, description: 'Quantos conteúdos.' },
      briefing: BRIEFING_DA_CAMPANHA_JSON,
      imagens: IMAGENS_DA_CAMPANHA_JSON,
      confirmar_custo: { type: 'boolean', const: true, description: 'Tem que ser true: a ação usa IA paga.' },
      idempotency_key: CHAVE_IDEMPOTENTE_JSON,
    },
    required: ['client_id', 'pedido', 'confirmar_custo', 'idempotency_key'],
    additionalProperties: false,
  },
  ({ confirmar_custo: _c, ...input }, ctx) => _campanhaCriar(input, ctx),
  { longa: true, idempotente: false },
);

const campanhaSalvarTool = ferramentaDeMesa(
  'aceleriq_mesa_campanha_salvar',
  'Mesa: editar campanha (briefing, imagens, objetivo)',
  'Edita uma campanha da Mesa sem IA e sem custo: grava o briefing, ANEXA as imagens (fotos do acervo do cliente) e o objetivo, só o que vier (briefing e imagens podem ir em momentos diferentes sem um apagar o outro). A mesa confere cada imagem no acervo ativo do próprio cliente e nunca aceita referência da internet; a recusada volta em imagens_recusadas.',
  z.object({
    campanha_id: UUID,
    briefing: BRIEFING_DA_CAMPANHA.optional(),
    imagens: IMAGENS_DA_CAMPANHA.optional(),
    objetivo: z.string().max(600).optional(),
    idempotency_key: CHAVE_IDEMPOTENTE,
  }).strict().refine((v) => v.briefing !== undefined || v.imagens !== undefined || v.objetivo !== undefined, { message: 'send briefing, imagens or objetivo' }),
  {
    type: 'object',
    properties: {
      campanha_id: { type: 'string', format: 'uuid' },
      briefing: BRIEFING_DA_CAMPANHA_JSON,
      imagens: IMAGENS_DA_CAMPANHA_JSON,
      objetivo: { type: 'string', maxLength: 600 },
      idempotency_key: CHAVE_IDEMPOTENTE_JSON,
    },
    required: ['campanha_id', 'idempotency_key'],
    anyOf: [{ required: ['briefing'] }, { required: ['imagens'] }, { required: ['objetivo'] }],
    additionalProperties: false,
  },
  (input, ctx) => _campanhaSalvar(input, ctx),
);

const SECAO = z.record(z.unknown());
const adsBriefingSalvarTool = ferramentaDeMesa(
  'aceleriq_mesa_ads_briefing_salvar',
  'Mesa Ads: salvar briefing de anúncios',
  'Salva uma nova versão do briefing de anúncios da Mesa Ads (a anterior vira histórico). Mande só o que mudou: cada seção enviada (oferta, publico, destino, objetivo) substitui campo a campo; listas (objecoes, provas) substituem a lista; o resto fica como estava. Campos: oferta {produto, promessa, condicao, preco_confirmado, garantia}; publico {quem, situacoes[{texto, fonte}], estagio_consciencia, motivacoes[]}; objecoes [{texto, resposta, fonte}]; provas [{tipo, texto, fonte, periodo}]; destino {tipo, url, primeira_mensagem}; objetivo {acao, metrica_principal, custo_toleravel_brl, verba_diaria_brl}; restricoes. Nada fora do briefing vira promessa nos anúncios: não invente prova, preço nem número. Autorização de depoimento e rosto é gesto humano: prova nova entra como não autorizada.',
  z.object({
    client_id: UUID,
    briefing: z.object({
      oferta: SECAO.optional(),
      publico: SECAO.optional(),
      objecoes: z.array(SECAO).max(20).optional(),
      provas: z.array(SECAO).max(20).optional(),
      destino: SECAO.optional(),
      objetivo: SECAO.optional(),
      restricoes: z.string().max(3000).nullable().optional(),
    }).strict().refine((b) => Object.keys(b).length > 0, { message: 'briefing is empty' }),
    idempotency_key: CHAVE_IDEMPOTENTE,
  }).strict(),
  {
    type: 'object',
    properties: {
      client_id: { type: 'string', format: 'uuid' },
      briefing: {
        type: 'object',
        properties: {
          oferta: { type: 'object' }, publico: { type: 'object' },
          objecoes: { type: 'array', maxItems: 20, items: { type: 'object' } },
          provas: { type: 'array', maxItems: 20, items: { type: 'object' } },
          destino: { type: 'object' }, objetivo: { type: 'object' },
          restricoes: { type: ['string', 'null'], maxLength: 3000 },
        },
        additionalProperties: false,
      },
      idempotency_key: CHAVE_IDEMPOTENTE_JSON,
    },
    required: ['client_id', 'briefing', 'idempotency_key'],
    additionalProperties: false,
  },
  (input, ctx) => _adsBriefingSalvar(input, ctx),
  { idempotente: false },
);

const adsOfertaSalvarTool = ferramentaDeMesa(
  'aceleriq_mesa_ads_oferta_salvar',
  'Mesa Ads: editar ou escolher oferta',
  'Edita uma oferta da Mesa Ads (sem IA) e/ou muda o status: rascunho, escolhida (a que o tráfego vai usar) ou arquivada. campos aceitos: nome, para_quem, promessa, mecanismo, entregaveis[], bonus[], garantia, urgencia_real, ancoragem, cta, provas_necessarias[], riscos[]. O que não vier fica como está. Mudar o conteúdo apaga a nota do Jev daquela oferta (ficou velha). Urgência só se for real; honestidade vai em riscos e provas_necessarias.',
  z.object({
    client_id: UUID,
    oferta_id: UUID,
    campos: z.object({
      nome: z.string().min(1).max(120).optional(),
      para_quem: z.string().max(600).optional(),
      promessa: z.string().max(800).optional(),
      mecanismo: z.string().max(800).optional(),
      entregaveis: z.array(z.string().max(300)).max(12).optional(),
      bonus: z.array(z.string().max(300)).max(8).optional(),
      garantia: z.string().max(400).nullable().optional(),
      urgencia_real: z.string().max(400).nullable().optional(),
      ancoragem: z.string().max(400).nullable().optional(),
      cta: z.string().max(120).optional(),
      provas_necessarias: z.array(z.string().max(300)).max(10).optional(),
      riscos: z.array(z.string().max(300)).max(10).optional(),
    }).strict().optional(),
    status: z.enum(['rascunho', 'escolhida', 'arquivada']).optional(),
    idempotency_key: CHAVE_IDEMPOTENTE,
  }).strict().refine((v) => v.campos !== undefined || v.status !== undefined, { message: 'send campos or status' }),
  {
    type: 'object',
    properties: {
      client_id: { type: 'string', format: 'uuid' },
      oferta_id: { type: 'string', format: 'uuid', description: 'Id da oferta (aceleriq_mesa_ads_contexto, ofertas).' },
      campos: { type: 'object', description: 'Campos da oferta a mudar (ver descrição).' },
      status: { type: 'string', enum: ['rascunho', 'escolhida', 'arquivada'] },
      idempotency_key: CHAVE_IDEMPOTENTE_JSON,
    },
    required: ['client_id', 'oferta_id', 'idempotency_key'],
    anyOf: [{ required: ['campos'] }, { required: ['status'] }],
    additionalProperties: false,
  },
  (input, ctx) => _adsOfertaSalvar(input, ctx),
);

const adsOfertaDoContextoTool = ferramentaDeMesa(
  'aceleriq_mesa_ads_oferta_do_contexto',
  'Mesa Ads: salvar oferta montada do contexto',
  'Salva na Mesa Ads a oferta montada em código a partir do contexto real do cliente (briefing de anúncios, contexto consolidado, brief respondido, campanhas do mês e a conta de anúncios), sem IA e sem custo, com as fontes e as lacunas. Se já houver uma oferta do contexto em uso, devolve ela; forcar=true remonta a que ainda é rascunho. Para escolher ou editar depois, use aceleriq_mesa_ads_oferta_salvar.',
  z.object({ client_id: UUID, forcar: z.boolean().optional(), idempotency_key: CHAVE_IDEMPOTENTE }).strict(),
  {
    type: 'object',
    properties: {
      client_id: { type: 'string', format: 'uuid' },
      forcar: { type: 'boolean', description: 'Remonta a oferta do contexto que ainda é rascunho.' },
      idempotency_key: CHAVE_IDEMPOTENTE_JSON,
    },
    required: ['client_id', 'idempotency_key'],
    additionalProperties: false,
  },
  (input, ctx) => _adsOfertaDoContexto(input, ctx),
);

const enviarParaAprovacaoTool = ferramentaDeMesa(
  'aceleriq_mesa_enviar_para_aprovacao',
  'Mesa: mandar peça do Estúdio para aprovação',
  'Manda artes prontas do Estúdio para aprovação pelo mesmo caminho da tela: entrega em Arquivos o que ainda não foi entregue e libera para aprovação (com papel de admin ou gestor vai direto ao cliente, que é avisado; com papel de design pede antes a revisão da agência). Efeito visível ao cliente: exige confirmar=true e motivo. Criativo de anúncio não passa por aqui (segue pela Mesa Ads para o gestor). Não agenda nem publica. Até 5 trabalhos por vez; pode levar alguns minutos. Arquivo ou carrossel que já está em Arquivos (subido pelo upload, sem trabalho do Estúdio) vai por aceleriq_arquivos_enviar_para_aprovacao.',
  z.object({
    trabalho_ids: z.array(UUID).min(1).max(5),
    confirmar: z.literal(true),
    motivo: z.string().min(3).max(400),
    idempotency_key: CHAVE_IDEMPOTENTE,
  }).strict(),
  {
    type: 'object',
    properties: {
      trabalho_ids: { type: 'array', minItems: 1, maxItems: 5, items: { type: 'string', format: 'uuid' }, description: 'Trabalhos do Estúdio (estudio_trabalhos.id) com todas as lâminas geradas.' },
      confirmar: { type: 'boolean', const: true, description: 'Tem que ser true: o cliente pode ser avisado.' },
      motivo: { type: 'string', minLength: 3, maxLength: 400, description: 'Por que está mandando agora (fica na auditoria).' },
      idempotency_key: CHAVE_IDEMPOTENTE_JSON,
    },
    required: ['trabalho_ids', 'confirmar', 'motivo', 'idempotency_key'],
    additionalProperties: false,
  },
  ({ confirmar: _c, motivo: _m, ...input }, ctx) => _enviarParaAprovacao(input, ctx),
  { longa: true },
);

// ─── MCP 2.12 (16/10/2026): Mesa Ads até o gestor ─────────────
// Pedido do dono: os agentes gravavam o briefing e travavam no plano e na
// arte. O caminho é o mesmo da tela; subir na Meta continua com o gestor.
const TOM_ADS = z.enum(['sobrio', 'direto', 'agressivo']);
const TOM_ADS_JSON = { type: 'string', enum: ['sobrio', 'direto', 'agressivo'], description: 'Tom das peças. Sem tom, vale o do pedido ou o do plano (direto).' };
const FORMATO_ADS = z.enum(['feed_4x5', 'quadrado_1x1', 'stories_9x16', 'carrossel']);
const ID_DO_ANGULO = z.string().regex(/^[A-Za-z0-9_-]{1,40}$/, 'angulo_id comes from the plan (angulos[].id, like a1)');

const adsPlanoGerarTool = ferramentaDeMesa(
  'aceleriq_mesa_ads_plano_gerar',
  'Mesa Ads: gerar plano de teste com ângulos',
  'Gera o plano de teste da Mesa Ads como o botão da tela: o estrategista lê o briefing de anúncios salvo, a oferta, o nicho e o que já rodou, escreve ângulos a mais e o Jev escolhe os melhores (de 3 a 6), cada um com situação, mecanismo, prova, gancho, estilo visual, formatos e hipótese. Precisa do briefing salvo (aceleriq_mesa_ads_briefing_salvar). Gasta crédito de IA: exige confirmar_custo=true. Leva alguns minutos. Se não terminar em poucos segundos, responde em_andamento e termina sozinha: não repita, acompanhe o campo andamento de aceleriq_mesa_ads_contexto. Depois: aceleriq_mesa_ads_criativos_produzir, um ângulo por vez.',
  z.object({
    client_id: UUID,
    pedido: z.string().max(2000).optional(),
    quantidade_angulos: z.number().int().min(3).max(6).optional(),
    oferta_id: UUID.optional(),
    objetivo: z.enum(['vendas', 'mensagens', 'leads', 'seguidores', 'agendamento', 'trafego', 'reconhecimento']).optional(),
    tom: TOM_ADS.optional(),
    confirmar_custo: z.literal(true),
    idempotency_key: CHAVE_IDEMPOTENTE,
  }).strict(),
  {
    type: 'object',
    properties: {
      client_id: { type: 'string', format: 'uuid' },
      pedido: { type: 'string', maxLength: 2000, description: 'Pedido da equipe para o plano (o que testar, o que evitar).' },
      quantidade_angulos: { type: 'integer', minimum: 3, maximum: 6, description: 'Quantos ângulos no plano (padrão 4).' },
      oferta_id: { type: 'string', format: 'uuid', description: 'Oferta da Mesa Ads (aceleriq_mesa_ads_contexto, ofertas). Sem ela, vale o briefing.' },
      objetivo: { type: 'string', enum: ['vendas', 'mensagens', 'leads', 'seguidores', 'agendamento', 'trafego', 'reconhecimento'], description: 'Objetivo da campanha. Sem ele, vale o do briefing.' },
      tom: TOM_ADS_JSON,
      confirmar_custo: { type: 'boolean', const: true, description: 'Tem que ser true: a ação usa IA paga.' },
      idempotency_key: CHAVE_IDEMPOTENTE_JSON,
    },
    required: ['client_id', 'confirmar_custo', 'idempotency_key'],
    additionalProperties: false,
  },
  ({ confirmar_custo: _c, ...input }, ctx) => _adsPlanoGerar(input, ctx),
  { idempotente: false },
);

const adsCriativosProduzirTool = ferramentaDeMesa(
  'aceleriq_mesa_ads_criativos_produzir',
  'Mesa Ads: produzir os criativos de um ângulo',
  'Produz os criativos de UM ângulo do plano, como a tela: escreve a copy de cada variação (com copies a mais e o Jev escolhendo as melhores) e deixa a arte de cada formato dirigida no Estúdio (um trabalho por criativo). Não gera a imagem: a imagem vem com aceleriq_mesa_ads_arte_gerar. Um ângulo por chamada, porque cada um leva minutos. Se não terminar em poucos segundos, responde em_andamento e termina sozinha: não repita, acompanhe o campo andamento de aceleriq_mesa_ads_contexto. Gasta crédito de IA: exige confirmar_custo=true.',
  z.object({
    plano_id: UUID,
    angulo_id: ID_DO_ANGULO,
    formatos: z.array(FORMATO_ADS).min(1).max(4).optional(),
    tom: TOM_ADS.optional(),
    pedido: z.string().max(1000).optional(),
    confirmar_custo: z.literal(true),
    idempotency_key: CHAVE_IDEMPOTENTE,
  }).strict(),
  {
    type: 'object',
    properties: {
      plano_id: { type: 'string', format: 'uuid', description: 'Plano da Mesa Ads (aceleriq_mesa_ads_plano_gerar ou aceleriq_mesa_ads_contexto, planos).' },
      angulo_id: { type: 'string', pattern: '^[A-Za-z0-9_-]{1,40}$', description: 'Id do ângulo no plano (angulos[].id, como a1).' },
      formatos: { type: 'array', minItems: 1, maxItems: 4, items: { type: 'string', enum: ['feed_4x5', 'quadrado_1x1', 'stories_9x16', 'carrossel'] }, description: 'Sem formatos, valem os do ângulo.' },
      tom: TOM_ADS_JSON,
      pedido: { type: 'string', maxLength: 1000, description: 'Pedido da equipe para estas peças.' },
      confirmar_custo: { type: 'boolean', const: true, description: 'Tem que ser true: a ação usa IA paga.' },
      idempotency_key: CHAVE_IDEMPOTENTE_JSON,
    },
    required: ['plano_id', 'angulo_id', 'confirmar_custo', 'idempotency_key'],
    additionalProperties: false,
  },
  ({ confirmar_custo: _c, ...input }, ctx) => _adsCriativosProduzir(input, ctx),
  { idempotente: false },
);

const adsArteGerarTool = ferramentaDeMesa(
  'aceleriq_mesa_ads_arte_gerar',
  'Mesa Ads: gerar a arte do criativo',
  'Põe a arte de um criativo de anúncio na fila do Estúdio, a mesma do botão Gerar da tela: gera, confere e corrige sozinha (até 2 vezes) no servidor, sem tela aberta. Responde na hora; a arte fica pronta em alguns minutos por lâmina (acompanhe em aceleriq_mesa_ads_contexto, criativos[].arte). Sem ordens, gera só as lâminas que ainda não têm arte; mandar ordens refaz essas. Só trabalho de anúncio (tipo ads). Gasta crédito de IA (imagem): exige confirmar_custo=true.',
  z.object({
    trabalho_id: UUID,
    ordens: z.array(z.number().int().min(1).max(20)).min(1).max(10).optional(),
    corrigir_sozinho: z.boolean().optional(),
    confirmar_custo: z.literal(true),
    idempotency_key: CHAVE_IDEMPOTENTE,
  }).strict(),
  {
    type: 'object',
    properties: {
      trabalho_id: { type: 'string', format: 'uuid', description: 'Trabalho do Estúdio do criativo (criativos[].trabalho_id).' },
      ordens: { type: 'array', minItems: 1, maxItems: 10, items: { type: 'integer', minimum: 1, maximum: 20 }, description: 'Lâminas a gerar ou refazer. Sem ordens: só as que faltam.' },
      corrigir_sozinho: { type: 'boolean', description: 'Conferir e corrigir sozinho antes de mostrar (padrão true).' },
      confirmar_custo: { type: 'boolean', const: true, description: 'Tem que ser true: a ação usa IA paga.' },
      idempotency_key: CHAVE_IDEMPOTENTE_JSON,
    },
    required: ['trabalho_id', 'confirmar_custo', 'idempotency_key'],
    additionalProperties: false,
  },
  ({ confirmar_custo: _c, ...input }, ctx) => _adsArteGerar(input, ctx),
  { idempotente: false },
);

const adsEntregarAoGestorTool = ferramentaDeMesa(
  'aceleriq_mesa_ads_entregar_ao_gestor',
  'Mesa Ads: entregar os criativos ao gestor de tráfego',
  'Entrega os criativos prontos ao gestor de tráfego pelo caminho da tela: a arte vai para Arquivos > Criativos de anúncio, o pacote do gestor (copy, ângulos, hipóteses, objetivo e verba do briefing) vai para Arquivos e a tarefa do gestor abre no Kanban. Só entrega criativo com todas as lâminas geradas; se faltar arte, recusa e diz quais. Sem IA e sem custo. Se não terminar em poucos segundos, responde em_andamento e termina sozinha: não repita, acompanhe o campo andamento de aceleriq_mesa_ads_contexto. Não sobe nada na Meta.',
  z.object({
    client_id: UUID,
    plano_id: UUID.optional(),
    criativo_ids: z.array(UUID).min(1).max(24).optional(),
    idempotency_key: CHAVE_IDEMPOTENTE,
  }).strict().refine((v) => v.plano_id !== undefined || v.criativo_ids !== undefined, { message: 'send plano_id or criativo_ids' }),
  {
    type: 'object',
    properties: {
      client_id: { type: 'string', format: 'uuid' },
      plano_id: { type: 'string', format: 'uuid', description: 'Todos os criativos deste plano.' },
      criativo_ids: { type: 'array', minItems: 1, maxItems: 24, items: { type: 'string', format: 'uuid' }, description: 'Só estes criativos (aceleriq_mesa_ads_contexto, criativos[].id).' },
      idempotency_key: CHAVE_IDEMPOTENTE_JSON,
    },
    required: ['client_id', 'idempotency_key'],
    anyOf: [{ required: ['plano_id'] }, { required: ['criativo_ids'] }],
    additionalProperties: false,
  },
  (input, ctx) => _adsEntregarAoGestor(input, ctx),
  { idempotente: false },
);

const AREA_JSON = { type: 'string', enum: [...AREAS_DO_CEREBRO], description: 'geral (vale para todos), calendario, campanha, copy (estrategista do mês), arte, foto (diretor de arte e Mesa Foto), ads, conta (estrategista de anúncios).' };

const cerebroDoClienteTool: ToolDefinition = {
  name: 'aceleriq_cerebro_do_cliente',
  title: 'Cérebro do cliente: o que ele já ensinou',
  description:
    'O segundo cérebro do cliente, por área: preferências de estilo, o que evitar, ajustes pedidos (no Estúdio e pela equipe), o que foi reprovado e por quê, o que performou com número real (aprendizados E3/E4 da Mesa Ads, publicações e evolução do Instagram). Já vem deduplicado (o mesmo aprendizado repetido vira contagem de reforço), sem o que venceu, e com o RESUMO COMPACTO que entra no prompt de cada agente (teto de caracteres). Com area, devolve só aquela área mais a geral. Leia antes de propor conteúdo, arte, campanha ou anúncio: regra do dono vale sobre sugestão sua. Só leitura.',
  scopes: ['clients:read'] as const,
  annotations: READ_ANNOTATIONS,
  inputSchema: {
    type: 'object',
    properties: {
      client_id: { type: 'string', format: 'uuid' },
      area: AREA_JSON,
      limite_caracteres: { type: 'integer', minimum: 200, maximum: 6000, description: 'Teto do resumo (padrão 1800).' },
      incluir_fatos: { type: 'boolean', description: 'Lista completa dos fatos além do resumo (padrão sim).' },
    },
    required: ['client_id'],
    additionalProperties: false,
  },
  handler: async (input, ctx) => {
    const schema = z.object({
      client_id: UUID,
      area: z.enum(AREAS_DO_CEREBRO).optional(),
      limite_caracteres: limite(6000, 200),
      incluir_fatos: z.boolean().optional(),
    }).strict();
    const parsed = schema.safeParse(input ?? {});
    if (!parsed.success) throw new Error(`Invalid input: ${parsed.error.issues.map(i => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ')}`);
    return await _cerebroLer(parsed.data as { client_id: string }, ctx);
  },
};

const cerebroRegistrarTool: ToolDefinition = {
  name: 'aceleriq_cerebro_registrar',
  title: 'Cérebro do cliente: registrar aprendizado',
  description:
    'Ensina o cérebro do cliente: grava um aprendizado numa área (o agente daquela área passa a ler no próximo trabalho). Não duplica: texto igual vira reforço (conta quantas vezes foi pedido); com o Jev, o que diz o mesmo com outras palavras também vira reforço, e o que CONTRADIZ um aprendizado antigo aposenta o antigo (o dono mudou de ideia, vale o novo, o antigo fica no histórico). categoria: preferencia, evitar, ajuste, reprovado (diga o motivo), performou (diga a evidência: número e período), aprendizado. Validade padrão: preferência, evitar e ajuste não vencem; performou vale 180 dias; reprovado e aprendizado, 365; valido_dias muda isso. Registre só o que o dono, o cliente ou o resultado disseram, nunca palpite seu.',
  scopes: ['clients:write'] as const,
  annotations: { ...WRITE_ANNOTATIONS, idempotentHint: true },
  inputSchema: {
    type: 'object',
    properties: {
      client_id: { type: 'string', format: 'uuid' },
      area: AREA_JSON,
      categoria: { type: 'string', enum: [...CATEGORIAS_DO_CEREBRO] },
      texto: { type: 'string', minLength: 3, maxLength: 600, description: 'O aprendizado como instrução prática ("Fundo sempre claro; o cliente reprovou fundo preto duas vezes").' },
      motivo: { type: 'string', maxLength: 400, description: 'Por quê (obrigatório na prática para reprovado).' },
      evidencia: { type: 'string', maxLength: 400, description: 'De onde veio: mensagem do dono, comentário do cliente, número e período.' },
      referencia_id: { type: 'string', format: 'uuid', description: 'Id do que originou (trabalho, arquivo, criativo), quando houver.' },
      valido_dias: { type: ['integer', 'null'], minimum: 1, maximum: 3650, description: 'Dias até vencer; null = não vence.' },
      idempotency_key: CHAVE_IDEMPOTENTE_JSON,
    },
    required: ['client_id', 'area', 'categoria', 'texto', 'idempotency_key'],
    additionalProperties: false,
  },
  handler: async (input, ctx) => {
    const schema = z.object({
      client_id: UUID,
      area: z.enum(AREAS_DO_CEREBRO),
      categoria: z.enum(CATEGORIAS_DO_CEREBRO),
      texto: z.string().min(3).max(600),
      motivo: z.string().max(400).optional(),
      evidencia: z.string().max(400).optional(),
      referencia_id: UUID.optional(),
      valido_dias: z.number().int().min(1).max(3650).nullable().optional(),
      idempotency_key: CHAVE_IDEMPOTENTE,
    }).strict();
    const parsed = schema.safeParse(input ?? {});
    if (!parsed.success) throw new Error(`Invalid input: ${parsed.error.issues.map(i => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ')}`);
    return await _cerebroRegistrar(parsed.data as Parameters<typeof _cerebroRegistrar>[0], ctx);
  },
};

// ─── Orientação para o planejamento do cliente (2.4.0, 26/09) ─────────
import { orientacaoDoCliente as _orientacaoDoCliente } from './mcp-orientacao-services.ts';

const clientInstructionTool: ToolDefinition = {
  name: 'aceleriq_client_instruction',
  title: 'Orientação para o planejamento do cliente',
  description:
    'Manda uma orientação ou um prompt para o planejamento de UM cliente (ex.: "a partir de novembro, falar com donos de clínica, não com agências"; um calendário de pautas; o tom certo). Fica na área MCP do Contexto do cliente, na Mesa, e vale para o planejamento por padrão: o agente do Mês, o pedido livre e o gerador de meses leem as orientações ativas; a equipe pode desligar. publico: descreva o público-alvo quando a orientação muda para quem os conteúdos falam; o agente do Mês pergunta ao Jev se esse público é real para o negócio antes de adaptar (real: adapta e propõe atualizar o contexto; não real: mantém o registrado e avisa; dúvida: pergunta à equipe). Não gera conteúdo nem mexe na agenda: para isso, aceleriq_calendario_pedido.',
  scopes: ['clients:write'] as const,
  annotations: { ...WRITE_ANNOTATIONS, idempotentHint: true },
  inputSchema: {
    type: 'object',
    properties: {
      client_id: { type: 'string', format: 'uuid' },
      instrucao: { type: 'string', minLength: 3, maxLength: 60000, description: 'A orientação ou o prompt, inteiro (pode colar pautas, legendas e calendário).' },
      titulo: { type: 'string', maxLength: 200, description: 'Título curto para a lista do painel.' },
      publico: { type: 'string', maxLength: 1200, description: 'Público-alvo que a orientação pede, quando muda para quem os conteúdos falam.' },
      vale_para_planejamento: { type: 'boolean', description: 'Padrão true. false guarda sem entrar no planejamento até a equipe ligar.' },
      idempotency_key: CHAVE_IDEMPOTENTE_JSON,
    },
    required: ['client_id', 'instrucao', 'idempotency_key'],
    additionalProperties: false,
  },
  handler: async (input, ctx) => {
    const schema = z.object({
      client_id: UUID,
      instrucao: z.string().min(3).max(60000),
      titulo: z.string().max(200).optional(),
      publico: z.string().max(1200).optional(),
      vale_para_planejamento: z.boolean().optional(),
      idempotency_key: CHAVE_IDEMPOTENTE,
    }).strict();
    const parsed = schema.safeParse(input ?? {});
    if (!parsed.success) throw new Error(`Invalid input: ${parsed.error.issues.map(i => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ')}`);
    return await _orientacaoDoCliente(parsed.data as Parameters<typeof _orientacaoDoCliente>[0], ctx);
  },
};

// ─── Project Memory (persistent, large context per client/project) ─────────
import { listMemory as _listProjectMemory, upsertMemory as _upsertProjectMemory } from './project-memory-services.ts';

const getProjectMemoryTool: ToolDefinition = {
  name: 'aceleriq_get_project_memory',
  title: 'Memória do projeto — ler',
  description: 'Lê a história persistente de um cliente: mensagens enviadas (ritual), semanas de operação fechadas (ciclo), entregas, aprovações, decisões, anotações da equipe, trabalhos avulsos da semana, listas rápidas e marcos, além do que agentes externos registraram. Ordem do mais recente para o mais antigo. Use para retomar contexto de onde parou antes de escrever ou decidir qualquer coisa sobre o cliente.',
  scopes: ['projects:read'] as const,
  annotations: READ_ANNOTATIONS,
  inputSchema: {
    type: 'object',
    properties: {
      client_id: { type: 'string', format: 'uuid' },
      project_id: { type: 'string', format: 'uuid' },
      kind: { type: 'string', enum: ['ritual','ciclo','entrega','aprovacao','decisao','nota','marco','avulso','checklist','note','summary','decision','fact','second_brain','external'] },
      limit: { type: 'integer', minimum: 1, maximum: 200 },
    },
    required: ['client_id'],
    additionalProperties: false,
  },
  handler: async (input) => {
    const schema = z.object({
      client_id: z.string().uuid(),
      project_id: z.string().uuid().optional(),
      kind: z.enum(['ritual','ciclo','entrega','aprovacao','decisao','nota','marco','avulso','checklist','note','summary','decision','fact','second_brain','external']).optional(),
      limit: limite(200),
    }).strict();
    const parsed = schema.safeParse(input ?? {});
    if (!parsed.success) throw new Error(`Invalid input: ${parsed.error.message}`);
    const items = await _listProjectMemory(parsed.data);
    return { count: items.length, items };
  },
};

const upsertProjectMemoryTool: ToolDefinition = {
  name: 'aceleriq_upsert_project_memory',
  title: 'Memória do projeto — gravar',
  description: 'Adiciona um registro persistente à memória de um cliente/projeto (nota, resumo, decisão, fato). Cumulativo — nunca sobrescreve. Ideal para o ChatGPT/Codex/Hermes registrarem EVENTOS vindos de fora do painel. NÃO mantém o estado atual do dossiê: o card do painel lê a chave canônica de aceleriq_upsert_current_dossier — gravar só aqui deixa o painel desatualizado.',
  scopes: ['projects:write'] as const,
  annotations: { ...WRITE_ANNOTATIONS, idempotentHint: false },
  inputSchema: {
    type: 'object',
    properties: {
      client_id: { type: 'string', format: 'uuid' },
      project_id: { type: 'string', format: 'uuid' },
      kind: { type: 'string', enum: ['ritual','ciclo','entrega','aprovacao','decisao','nota','marco','avulso','checklist','note','summary','decision','fact','second_brain','external'] },
      source: { type: 'string', maxLength: 60 },
      title: { type: 'string', maxLength: 200 },
      content: { type: 'string', minLength: 3, maxLength: 20000 },
      tags: { type: 'array', items: { type: 'string', maxLength: 40 }, maxItems: 20 },
      metadata: { type: 'object' },
    },
    required: ['client_id', 'content'],
    additionalProperties: false,
  },
  handler: async (input, ctx) => {
    const schema = z.object({
      client_id: z.string().uuid(),
      project_id: z.string().uuid().optional(),
      kind: z.enum(['ritual','ciclo','entrega','aprovacao','decisao','nota','marco','avulso','checklist','note','summary','decision','fact','second_brain','external']).optional(),
      source: z.string().max(60).optional(),
      title: z.string().max(200).optional(),
      content: z.string().min(3).max(20000),
      tags: z.array(z.string().max(40)).max(20).optional(),
      metadata: z.record(z.unknown()).optional(),
    }).strict();
    const parsed = schema.safeParse(input ?? {});
    if (!parsed.success) throw new Error(`Invalid input: ${parsed.error.message}`);
    const created = await _upsertProjectMemory({
      ...parsed.data,
      source: parsed.data.source ?? ctx.origin ?? 'mcp',
      metadata: { ...(parsed.data.metadata ?? {}), origin: ctx.origin, key_id: ctx.keyId },
    });
    return { ok: true, ...created };
  },
};

// ─── Files v2 (Bloco B — v1.7.0) ──────────────────────────────
import {
  FILE_WRITE_ENABLED,
  archiveFile, archiveSchema,
  createFileVersion, createVersionSchema,
  finalizeFileUpload, finalizeUploadSchema,
  getFileContent, getContentSchema,
  getProcessingStatus, processingStatusSchema,
  inlineUploadSchema, uploadFileInline,
  prepareFileUpload, prepareUploadSchema,
  restoreFile, restoreSchema,
  searchFileContent, searchContentSchema,
  updateFileMetadata, updateMetadataSchema,
  FileError,
} from '../mcp-server/modulos/mcp-files-services.ts';

const FILES_WRITE: readonly ToolScope[] = ['files:write'];
const FILES_ARCHIVE: readonly ToolScope[] = ['files:archive'];
const FILES_READ: readonly ToolScope[] = ['files:read'];

function toRpc(e: unknown): Error {
  if (e instanceof FileError) return new Error(`[${e.code}] ${e.message}`);
  return e instanceof Error ? e : new Error(String(e));
}

function makeFileTool(
  name: string, title: string, description: string,
  scopes: readonly ToolScope[], schema: z.ZodTypeAny, jsonSchema: Record<string, unknown>,
  fn: (input: any, ctx: any) => Promise<unknown>,
  writeOp = false,
): ToolDefinition {
  return {
    name, title, description, scopes,
    annotations: writeOp ? { ...WRITE_ANNOTATIONS } : READ_ANNOTATIONS,
    inputSchema: jsonSchema,
    handler: async (input, ctx) => {
      const parsed = schema.safeParse(input ?? {});
      if (!parsed.success) throw new Error(`Invalid input: ${parsed.error.issues.map(i => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ')}`);
      try {
        return await fn(parsed.data, {
          keyId: ctx.keyId, scopes: ctx.scopes, origin: ctx.origin,
          correlationId: ctx.correlationId ?? crypto.randomUUID(),
          resultRefHolder: ctx.resultRefHolder,
        });
      } catch (e) { throw toRpc(e); }
    },
  };
}

const prepareUploadTool = makeFileTool(
  'aceleriq_prepare_file_upload', 'Preparar upload de arquivo',
  'Cria um rascunho interno e devolve URL assinada de upload para o bucket privado mcp-files (até 250 MB para vídeo/áudio, 50 MB para o resto; a URL vale 15 min). Vídeo/reel ou arquivo > 8 MB: use prepare → PUT (curl -X PUT --data-binary @arquivo -H \'content-type: <mime>\' \'<upload_url>\') → finalize com a MESMA idempotency_key do prepare. Nova versão de arquivo recusado (ex.: reel grande): mande revision_of_file_id com o id da versão recusada; vale a regra de aceleriq_create_file_version (mesmo cliente, versão = anterior + 1, contrato assinado não, nasce interna e sem aprovação; pasta, projeto e tags vêm do original). Agentes não publicam nem aprovam arquivos. Exige files:write e valida cliente, projeto e MIME.',
  FILES_WRITE, prepareUploadSchema,
  { type: 'object', additionalProperties: false, required: ['client_id','file_name','mime_type','size_bytes','folder','idempotency_key'], properties: {
    client_id: { type: 'string', format: 'uuid' }, project_id: { type: 'string', format: 'uuid' },
    file_name: { type: 'string', maxLength: 255 }, mime_type: { type: 'string' },
    size_bytes: { type: 'integer', minimum: 1 }, sha256: { type: 'string', pattern: '^[a-fA-F0-9]{64}$' },
    folder: { type: 'string', enum: ['estrategicos','materiais','operacionais','contratos','relatorios','entregas'] },
    file_type: { type: 'string' },
    sensitivity: { type: 'string', enum: ['normal','confidential','restricted'] },
    description: { type: 'string' },
    tags: { type: 'array', items: { type: 'string' } },
    idempotency_key: { type: 'string', minLength: 8, maxLength: 128, description: 'Guarde: o finalize precisa desta MESMA chave.' },
    revision_of_file_id: { type: 'string', format: 'uuid', description: 'Opcional. Nova versão deste arquivo (recusado e travado), pelo fluxo assinado.' },
  }},
  prepareFileUpload, true,
);

const finalizeUploadTool = makeFileTool(
  'aceleriq_finalize_file_upload', 'Finalizar upload de arquivo',
  'Último passo do fluxo assinado (prepare → PUT na upload_url → finalize): confirma o upload no Storage, valida SHA-256 e tamanho, marca status=ready e enfileira extração. Coloca em quarentena se houver divergência. idempotency_key tem que ser a MESMA do aceleriq_prepare_file_upload que criou o file_id; chave diferente volta recusada e o upload continua aberto.',
  FILES_WRITE, finalizeUploadSchema,
  { type: 'object', additionalProperties: false, required: ['file_id','idempotency_key'], properties: {
    file_id: { type: 'string', format: 'uuid' },
    sha256: { type: 'string', pattern: '^[a-fA-F0-9]{64}$' },
    idempotency_key: { type: 'string', minLength: 8, maxLength: 128, description: 'A MESMA chave usada no aceleriq_prepare_file_upload deste file_id.' },
  }},
  finalizeFileUpload, true,
);

const inlineUploadTool = makeFileTool(
  'aceleriq_upload_file_inline', 'Upload inline (base64)',
  'Upload direto por conteúdo Base64. Limite do servidor 10 MB decodificado, mas muitos clientes MCP não passam de ~8 MB em base64. Ideal para anexos pequenos (imagem, PDF). Vídeo/reel ou arquivo > 8 MB: use prepare → PUT (curl -X PUT --data-binary @arquivo -H \'content-type: <mime>\' \'<upload_url>\') → finalize com a MESMA idempotency_key do prepare. Não registra Base64 em logs nem devolve na resposta.',
  FILES_WRITE, inlineUploadSchema,
  { type: 'object', additionalProperties: false, required: ['client_id','file_name','mime_type','content_base64','folder','idempotency_key'], properties: {
    client_id: { type: 'string', format: 'uuid' }, project_id: { type: 'string', format: 'uuid' },
    file_name: { type: 'string', maxLength: 255 }, mime_type: { type: 'string' },
    content_base64: { type: 'string', description: 'Base64 do conteúdo (≤10MB decodificado).' },
    folder: { type: 'string', enum: ['estrategicos','materiais','operacionais','contratos','relatorios','entregas'] },
    file_type: { type: 'string' },
    sensitivity: { type: 'string', enum: ['normal','confidential','restricted'] },
    description: { type: 'string' },
    tags: { type: 'array', items: { type: 'string' } },
    idempotency_key: { type: 'string', minLength: 8, maxLength: 128 },
  }},
  uploadFileInline, true,
);

// aceleriq_upload_file (canal do ChatGPT Apps SDK) — atualmente usa o mesmo mecanismo inline;
// o SDK oficial de anexos será plugado no Bloco C sem quebrar este contrato.
const uploadFileTool = makeFileTool(
  'aceleriq_upload_file', 'Anexar arquivo (canal ChatGPT)',
  'Recebe arquivos anexados pelo usuário na conversa (ChatGPT/Codex). Atualmente aceita content_base64 como fallback universal; a integração oficial do Apps SDK de anexos é ativada por _meta.attachments quando disponível.',
  FILES_WRITE, inlineUploadSchema,
  { type: 'object', additionalProperties: false, required: ['client_id','file_name','mime_type','content_base64','folder','idempotency_key'], properties: {
    client_id: { type: 'string', format: 'uuid' }, project_id: { type: 'string', format: 'uuid' },
    file_name: { type: 'string', maxLength: 255 }, mime_type: { type: 'string' },
    content_base64: { type: 'string' },
    folder: { type: 'string', enum: ['estrategicos','materiais','operacionais','contratos','relatorios','entregas'] },
    file_type: { type: 'string' },
    sensitivity: { type: 'string', enum: ['normal','confidential','restricted'] },
    description: { type: 'string' },
    tags: { type: 'array', items: { type: 'string' } },
    idempotency_key: { type: 'string', minLength: 8, maxLength: 128 },
  }},
  uploadFileInline, true,
);

const getContentTool = makeFileTool(
  'aceleriq_get_file_content', 'Ler conteúdo do arquivo',
  'Lê o conteúdo extraído (páginas/planilhas/slides/chunks) com paginação. Documentos confidenciais/restritos exigem files:sensitive:read. Arquivos em quarentena não devolvem conteúdo.',
  FILES_READ, getContentSchema,
  { type: 'object', additionalProperties: false, required: ['file_id'], properties: {
    file_id: { type: 'string', format: 'uuid' },
    mode: { type: 'string', enum: ['metadata','full','chunks','pages','sheets','slides'] },
    start_page: { type: 'integer', minimum: 1 }, end_page: { type: 'integer', minimum: 1 },
    sheet_name: { type: 'string' },
    start_slide: { type: 'integer', minimum: 1 }, end_slide: { type: 'integer', minimum: 1 },
    offset: { type: 'integer', minimum: 0 }, limit: { type: 'integer', minimum: 1, maximum: 200 },
    include_metadata: { type: 'boolean' },
  }},
  getFileContent, false,
);

const searchContentTool = makeFileTool(
  'aceleriq_search_file_content', 'Pesquisar dentro dos documentos',
  'Full-text search em português dentro do conteúdo extraído. Respeita client_id, projeto, sensibilidade e escopos. Nunca retorna conteúdo sensível sem files:sensitive:read.',
  FILES_READ, searchContentSchema,
  { type: 'object', additionalProperties: false, required: ['query'], properties: {
    query: { type: 'string', minLength: 1, maxLength: 500 },
    client_id: { type: 'string', format: 'uuid' }, project_id: { type: 'string', format: 'uuid' },
    file_id: { type: 'string', format: 'uuid' },
    folder: { type: 'string', enum: ['estrategicos','materiais','operacionais','contratos','relatorios','entregas'] },
    file_type: { type: 'string' }, tags: { type: 'array', items: { type: 'string' } },
    limit: { type: 'integer', minimum: 1, maximum: 100 }, offset: { type: 'integer', minimum: 0 },
    include_snippets: { type: 'boolean' },
  }},
  searchFileContent, false,
);

const updateMetadataTool = makeFileTool(
  'aceleriq_update_file_metadata', 'Atualizar metadados',
  'Atualiza somente metadados internos permitidos (pasta, sensibilidade, tags e descrição). Nunca publica, aprova, troca client_id, uploaded_by, sha256 ou storage_path. Versão final (aprovada e travada) ou em revisão: só tags e descrição mudam; outro campo é recusado com o nome dele (para mudar conteúdo, crie nova versão). Mandar o mesmo valor que já está não conta como mudança.',
  FILES_WRITE, updateMetadataSchema,
  { type: 'object', additionalProperties: false, required: ['file_id','idempotency_key'], properties: {
    file_id: { type: 'string', format: 'uuid' }, project_id: { type: ['string','null'], format: 'uuid' },
    folder: { type: 'string', enum: ['estrategicos','materiais','operacionais','contratos','relatorios','entregas'] },
    file_type: { type: 'string' },
    sensitivity: { type: 'string', enum: ['normal','confidential','restricted'] },
    description: { type: 'string' }, caption: { type: 'string' },
    tags: { type: 'array', items: { type: 'string' } },
    idempotency_key: { type: 'string', minLength: 8, maxLength: 128 },
  }},
  updateFileMetadata, true,
);

const createVersionTool = makeFileTool(
  'aceleriq_create_file_version', 'Criar nova versão',
  'Cria uma correção interna ligada por revision_of_file_id. A versão anterior permanece imutável e a nova precisa passar novamente pelas duas aprovações humanas. Só base64 até 10 MB (na prática ~8 MB): para versão de vídeo/reel ou arquivo maior use aceleriq_prepare_file_upload com revision_of_file_id → PUT na upload_url → aceleriq_finalize_file_upload com a MESMA idempotency_key.',
  FILES_WRITE, createVersionSchema,
  { type: 'object', additionalProperties: false, required: ['parent_file_id','content_base64','mime_type','idempotency_key'], properties: {
    parent_file_id: { type: 'string', format: 'uuid' },
    content_base64: { type: 'string' }, file_name: { type: 'string' }, mime_type: { type: 'string' },
    version_notes: { type: 'string' },
    idempotency_key: { type: 'string', minLength: 8, maxLength: 128 },
  }},
  createFileVersion, true,
);

const archiveTool = makeFileTool(
  'aceleriq_archive_file', 'Arquivar (soft delete)',
  'Marca o arquivo como archived preservando histórico e Storage. Contratos oficiais assinados não podem ser arquivados via MCP.',
  FILES_ARCHIVE, archiveSchema,
  { type: 'object', additionalProperties: false, required: ['file_id','idempotency_key'], properties: {
    file_id: { type: 'string', format: 'uuid' }, reason: { type: 'string' },
    idempotency_key: { type: 'string', minLength: 8, maxLength: 128 },
  }},
  archiveFile, true,
);

const restoreTool = makeFileTool(
  'aceleriq_restore_file', 'Restaurar arquivo arquivado',
  'Restaura arquivo previamente arquivado (status → ready). Registra auditoria.',
  FILES_ARCHIVE, restoreSchema,
  { type: 'object', additionalProperties: false, required: ['file_id','idempotency_key'], properties: {
    file_id: { type: 'string', format: 'uuid' },
    idempotency_key: { type: 'string', minLength: 8, maxLength: 128 },
  }},
  restoreFile, true,
);

const processingStatusTool = makeFileTool(
  'aceleriq_get_file_processing_status', 'Status de processamento',
  'Consulta status de upload/validação/extração sem baixar conteúdo. Recebe file_id ou processing_job_id.',
  FILES_READ, processingStatusSchema,
  { type: 'object', additionalProperties: false, properties: {
    file_id: { type: 'string', format: 'uuid' }, processing_job_id: { type: 'string', format: 'uuid' },
  }},
  getProcessingStatus, false,
);



// ─── Financeiro (somente leitura) ─────────────────────────────
const MODO_FINANCEIRO = z.enum(['cash', 'accrual', 'forecast']);
const COMPETENCIA = z.string().regex(/^\d{4}-\d{2}(-\d{2})?$/, 'competence must be YYYY-MM or YYYY-MM-DD');

const MODO_JSON = {
  type: 'string',
  enum: ['cash', 'accrual', 'forecast'],
  description: "Olhar: 'cash' (caixa, o que entrou/saiu), 'accrual' (competência) ou 'forecast' (previsto). Padrão: cash.",
};
const COMPETENCIA_JSON = {
  type: 'string',
  description: 'Mês de competência, YYYY-MM (ou YYYY-MM-DD, normalizado para o dia 1). Padrão: mês corrente.',
};

const financeOverviewTool = makeFinanceRead(
  'aceleriq_get_finance_overview',
  'Retrato financeiro do mês',
  'O mês em uma leitura: saldo inicial, entrou, saiu, líquido, recebido e pago, a receber e a pagar, vencido, receita recorrente, custo fixo, previsão de 30/60/90 dias e número de clientes. Vem das MESMAS funções que a tela do Financeiro usa, então nunca discorda dela. SOMENTE LEITURA: o MCP não lança, não baixa e não cancela nada.',
  z.object({ mode: MODO_FINANCEIRO.optional(), competence: COMPETENCIA.optional() }).strict(),
  {
    type: 'object',
    properties: { mode: MODO_JSON, competence: COMPETENCIA_JSON },
    additionalProperties: false,
  },
  (input) => getFinanceOverview(input),
);

const financeEntriesTool = makeFinanceRead(
  'aceleriq_list_finance_entries',
  'Movimentações do caixa',
  'As linhas do mês: cada entrada e saída com data, vencimento, cliente, valor, imposto reservado, se já foi baixada e por qual método. Filtra por direção (in/out), situação e cliente, e devolve os totais do filtro. SOMENTE LEITURA.',
  z.object({
    mode: MODO_FINANCEIRO.optional(),
    competence: COMPETENCIA.optional(),
    direction: z.enum(['in', 'out']).optional(),
    status: z.string().max(40).optional(),
    client_id: UUID.optional(),
    limit: limite(500),
    offset: z.number().int().min(0).optional(),
  }).strict(),
  {
    type: 'object',
    properties: {
      mode: MODO_JSON,
      competence: COMPETENCIA_JSON,
      direction: { type: 'string', enum: ['in', 'out'], description: "'in' = entrada, 'out' = saída." },
      status: { type: 'string', description: 'Situação do lançamento (ex.: pending, settled, scheduled).' },
      client_id: { type: 'string', description: 'UUID do cliente. Traz também as baixas do lançamento dele.' },
      limit: { type: 'integer', minimum: 1, maximum: 500, default: 25 },
      offset: { type: 'integer', minimum: 0, default: 0 },
    },
    additionalProperties: false,
  },
  (input) => listFinanceEntries(input),
);

const financeClientSummariesTool = makeFinanceRead(
  'aceleriq_get_finance_client_summaries',
  'Financeiro por cliente',
  'Cada cliente com plano, valor contratado, recebido, em aberto, vencido, próximo vencimento e margem de contribuição depois do imposto e do custo direto. Traz o resumo da carteira (receita contratada, total em aberto, total vencido, quantos clientes têm vencido) e sinaliza quem está com revisão pendente. SOMENTE LEITURA.',
  z.object({ client_id: UUID.optional() }).strict(),
  {
    type: 'object',
    properties: { client_id: { type: 'string', description: 'UUID do cliente, para trazer só ele.' } },
    additionalProperties: false,
  },
  (input) => listFinanceClientSummaries(input),
);

const financePlansTool = makeFinanceRead(
  'aceleriq_list_finance_plans',
  'Planos da casa',
  'Os planos e a versão vigente de cada um: valor operacional, valor final, alíquota, custo direto, taxa de entrada e desde quando vale. `natureza_do_valor` avisa quando o valor ainda precisa de revisão. SOMENTE LEITURA.',
  z.object({
    include_archived: z.boolean().optional(),
    limit: limite(500),
    offset: z.number().int().min(0).optional(),
  }).strict(),
  {
    type: 'object',
    properties: {
      include_archived: { type: 'boolean', description: 'Incluir planos arquivados. Padrão: false.' },
      limit: { type: 'integer', minimum: 1, maximum: 500, default: 25 },
      offset: { type: 'integer', minimum: 0, default: 0 },
    },
    additionalProperties: false,
  },
  (input) => listFinancePlans(input),
);

const financeRecurringTool = makeFinanceRead(
  'aceleriq_list_finance_recurring',
  'Recorrências',
  'As regras que se repetem sozinhas todo mês (mensalidade, custo fixo, imposto, pró-labore): valor, frequência, dia de vencimento, vigência e se estão ligadas. É o esqueleto do MRR — o resumo separa receita recorrente de custo recorrente. Atenção: aqui a direção é income/expense, e não o in/out dos lançamentos. SOMENTE LEITURA.',
  z.object({
    client_id: UUID.optional(),
    include_inactive: z.boolean().optional(),
    limit: limite(500),
    offset: z.number().int().min(0).optional(),
  }).strict(),
  {
    type: 'object',
    properties: {
      client_id: { type: 'string', description: 'UUID do cliente, para trazer só as regras dele.' },
      include_inactive: { type: 'boolean', description: 'Incluir regras desligadas. Padrão: false.' },
      limit: { type: 'integer', minimum: 1, maximum: 500, default: 25 },
      offset: { type: 'integer', minimum: 0, default: 0 },
    },
    additionalProperties: false,
  },
  (input) => listFinanceRecurringRules(input),
);

const financeBillingTool = makeFinanceRead(
  'aceleriq_get_finance_billing',
  'Cobranca da casa (a tela /financeiro)',
  'A cobranca real do painel, linha a linha, com as MESMAS reguas da tela /financeiro: cliente, tipo (renewal, one_off, project, ads_recharge), valor, quanto de fato entrou (respeitando pagamento parcial), vencimento, pagamento e se esta vencida. O resumo traz recebido no mes, a receber, vencido total e a receita mensal esperada dos planos ativos. Recarga de anuncio nao conta como receita e recorrencia de cliente parado fica fora dos totais, exatamente como na tela. USE ESTA FERRAMENTA quando o modulo v2 vier zerado: e aqui que mora o dinheiro da casa hoje. SOMENTE LEITURA.',
  z.object({
    competence: COMPETENCIA.optional(),
    status: z.string().max(40).optional(),
    type: z.string().max(40).optional(),
    client_id: UUID.optional(),
    limit: limite(500),
    offset: z.number().int().min(0).optional(),
  }).strict(),
  {
    type: 'object',
    properties: {
      competence: COMPETENCIA_JSON,
      status: { type: 'string', description: 'Situacao: pending, paid, partial, cancelled.' },
      type: { type: 'string', description: 'Tipo: renewal, one_off, project, ads_recharge.' },
      client_id: { type: 'string', description: 'UUID do cliente.' },
      limit: { type: 'integer', minimum: 1, maximum: 500, default: 25 },
      offset: { type: 'integer', minimum: 0, default: 0 },
    },
    additionalProperties: false,
  },
  (input) => getFinanceBilling(input),
);

const financeDashboardTool = makeFinanceRead(
  'aceleriq_get_finance_dashboard',
  'Painel financeiro completo do mes',
  'A TELA /financeiro inteira para um mes, com as MESMAS formulas dela. Indicadores: saldo em caixa, recebido (com a quebra planos + projetos), a receber, atrasado, receita esperada e projecao do proximo mes. Divisao automatica: bruto, reserva tributaria pela aliquota do plano de cada cliente, receita operacional, custos fixos, pro-labore proporcional pela escada do Plano Diretor, reserva de clientes/investimento, lucro do mes e ponto de equilibrio. Traz ainda a serie do ano mes a mes (recebido x pendente), a proporcao por marca (AcelerIQ, SiteBolt, junto), o resumo dos projetos individuais, o saldo das carteiras de anuncio e as listas de pendentes e recebidos do mes. Funciona para QUALQUER competencia, passada ou futura. SOMENTE LEITURA.',
  z.object({
    competence: COMPETENCIA.optional(),
    incluir_listas: z.boolean().optional(),
  }).strict(),
  {
    type: 'object',
    properties: {
      competence: COMPETENCIA_JSON,
      incluir_listas: {
        type: 'boolean',
        description: 'false devolve so os totais, sem as listas de pendentes e recebidos. Padrao: true.',
      },
    },
    additionalProperties: false,
  },
  (input) => getFinanceDashboard(input),
);

const financeExpensesTool = makeFinanceRead(
  'aceleriq_list_finance_expenses',
  'Despesas e custos fixos',
  'As saidas da casa: descricao, fornecedor, categoria, valor, situacao, recorrencia, vencimento e pagamento. O resumo separa o custo fixo mensal do que foi pago e do que falta pagar no mes. Sem isto o agente ve so o que entra, e dizer que o mes fechou bem ignora metade da conta. SOMENTE LEITURA.',
  z.object({
    competence: COMPETENCIA.optional(),
    status: z.string().max(40).optional(),
    recurrence: z.string().max(40).optional(),
    category: z.string().max(60).optional(),
    limit: limite(500),
    offset: z.number().int().min(0).optional(),
  }).strict(),
  {
    type: 'object',
    properties: {
      competence: COMPETENCIA_JSON,
      status: { type: 'string', description: 'paid, pending...' },
      recurrence: { type: 'string', description: 'monthly para os custos fixos.' },
      category: { type: 'string', description: 'Categoria da despesa.' },
      limit: { type: 'integer', minimum: 1, maximum: 500, default: 25 },
      offset: { type: 'integer', minimum: 0, default: 0 },
    },
    additionalProperties: false,
  },
  (input) => listFinanceExpenses(input),
);

const financeProjectPaymentsTool = makeFinanceRead(
  'aceleriq_list_finance_project_payments',
  'Projetos e parcelas',
  'Cada projeto contratado com valor total, entrada, quanto ja foi recebido, quanto falta e quanto esta atrasado, com a lista de parcelas uma a uma (numero, valor, situacao, vencimento e pagamento). E o pedaco que faltava no recebido do mes: a tela soma planos + parcelas de projeto. SOMENTE LEITURA.',
  z.object({
    client_id: UUID.optional(),
    limit: limite(500),
    offset: z.number().int().min(0).optional(),
  }).strict(),
  {
    type: 'object',
    properties: {
      client_id: { type: 'string', description: 'UUID do cliente.' },
      limit: { type: 'integer', minimum: 1, maximum: 500, default: 25 },
      offset: { type: 'integer', minimum: 0, default: 0 },
    },
    additionalProperties: false,
  },
  (input) => listFinanceProjectPayments(input),
);

const financeCashFlowTool = makeFinanceRead(
  'aceleriq_get_finance_cash_flow',
  'Fluxo de caixa',
  'O caixa da casa: base conciliada, tudo que entrou, tudo que saiu, saldo, quanto esta reservado em caixinhas e o SALDO LIVRE - o numero que decide se da para gastar. Traz a serie mes a mes (entrou, saiu, resultado, aportes de socio), as saidas por categoria e o total a pagar em aberto. O segmento separa a carteira recorrente da avulsa pelo tipo do cliente, como na tela. Aporte de socio nao entra como receita nem como despesa: e capital. SOMENTE LEITURA.',
  z.object({
    meses: limite(24),
    segmento: z.enum(['all', 'recurring', 'one_off']).optional(),
  }).strict(),
  {
    type: 'object',
    properties: {
      meses: { type: 'integer', minimum: 1, maximum: 24, default: 12, description: 'Quantos meses na serie.' },
      segmento: { type: 'string', enum: ['all', 'recurring', 'one_off'], description: 'Carteira: toda, recorrente ou avulsa.' },
    },
    additionalProperties: false,
  },
  (input) => getFinanceCashFlow(input),
);

const financeMensalidadesTool = makeFinanceRead(
  'aceleriq_list_finance_mensalidades',
  'Mensalidades e MRR',
  'A carteira recorrente cliente por cliente: plano, valor mensal, situacao, renovacao, ultimo pagamento, proxima cobranca, quanto esta em aberto, quanto esta vencido e se esta em dia. O resumo traz MRR, ticket medio, quantos mensalistas ativos e quantos inadimplentes. Responde de onde vem o MRR e quem esta devendo, apontando o nome - nao um total anonimo. SOMENTE LEITURA.',
  z.object({ incluir_inativos: z.boolean().optional() }).strict(),
  {
    type: 'object',
    properties: {
      incluir_inativos: { type: 'boolean', description: 'Incluir planos pausados/inativos. Padrao: false.' },
    },
    additionalProperties: false,
  },
  (input) => listFinanceMensalidades(input),
);

const financeCapitalTool = makeFinanceRead(
  'aceleriq_get_finance_capital',
  'Capital e investimentos',
  'O dinheiro do socio, separado da operacao: total aportado, total investido por categoria (trafego, ferramentas, insumos, escritorio, outros), a receita do periodo desde o primeiro aporte e o retorno bruto. Cada aporte vem listado com data e valor. Aporte NAO e despesa: misturar faria o mes parecer prejuizo sempre que entrasse dinheiro proprio. SOMENTE LEITURA.',
  z.object({ desde: COMPETENCIA.optional() }).strict(),
  {
    type: 'object',
    properties: {
      desde: { type: 'string', description: 'Data de corte YYYY-MM-DD. Padrao: a data do primeiro aporte.' },
    },
    additionalProperties: false,
  },
  (input) => getFinanceCapital(input),
);

const financeAdsTool = makeFinanceRead(
  'aceleriq_get_finance_ads_investment',
  'Investimento em anuncio',
  'Quanto a casa investe em aquisicao (Marketing & Ads proprios + Trafego pago) contra a receita recebida, mes a mes. Traz tambem o saldo das carteiras de anuncio dos clientes e as recargas pendentes. E termometro de aquisicao, nao atribuicao por campanha - e a verba do cliente e dinheiro dele, nao investimento da casa. SOMENTE LEITURA.',
  z.object({ meses: limite(24) }).strict(),
  {
    type: 'object',
    properties: {
      meses: { type: 'integer', minimum: 1, maximum: 24, default: 12 },
    },
    additionalProperties: false,
  },
  (input) => getFinanceAdsInvestment(input),
);

const financeHistoryTool = makeFinanceRead(
  'aceleriq_list_finance_history',
  'Historico de alteracoes',
  'Quem mexeu em pagamento, quando, o que mudou (situacao e valor, antes e depois) e com que observacao. Sem isto, "esse valor estava diferente ontem" nao tem resposta e a conversa vira memoria contra memoria. SOMENTE LEITURA.',
  z.object({
    entity_type: z.string().max(40).optional(),
    entity_id: UUID.optional(),
    limit: limite(500),
    offset: z.number().int().min(0).optional(),
  }).strict(),
  {
    type: 'object',
    properties: {
      entity_type: { type: 'string', description: 'billing, installment...' },
      entity_id: { type: 'string', description: 'UUID do registro, para ver a historia de um so.' },
      limit: { type: 'integer', minimum: 1, maximum: 500, default: 50 },
      offset: { type: 'integer', minimum: 0, default: 0 },
    },
    additionalProperties: false,
  },
  (input) => listFinanceHistory(input),
);

// ─── Operadores internos (Hermes) ─────────────────────────────
const operatorReportTool: ToolDefinition = {
  name: 'aceleriq_operator_report',
  title: 'Relatar execucao de operador interno',
  description:
    'Registra um evento de execucao de um operador interno Hermes (vertice, registro, prisma, augusto): started, progress, done, failed, blocked, review, awaiting_input ou heartbeat. O banco aplica tudo numa transacao: vinculo com a tarefa (SEM tocar no responsavel humano), historico de runs com idempotencia por (operador, run_key), trilha de auditoria IMUTAVEL e notificacao interna apenas para excecoes e marcos (progress e heartbeat nunca notificam). done sem evidencia vira review: feito de verdade tem evidencia verificavel. Duas execucoes simultaneas da mesma tarefa colidem com erro claro. Evidencia com credencial na URL perde a query string. NAO atribui tarefa a humano, NAO publica, NAO gasta, NAO altera financeiro. TRAVAR PARA O ALMIR (blocked, awaiting_input, failed) SO por dinheiro, acesso ou senha que so ele tem, aprovar algo que vai ao cliente, ou decisao de estrategia: diga qual em precisa_do_dono. O resto (conferencia, divergencia, prova faltando, erro tecnico, rodada que caiu) nao trava: vira progresso, voce segue com o melhor julgamento e o Revisor Independente desempata em ate 2 rodadas. Sem precisa_do_dono, o Jev le o motivo e so mantem a trava se for mesmo do Almir. FIM DA RODADA: todo relato no fim da sua rodada fecha a rodada. Terminou (done ou review com prova) ou travou para o Almir: mande esse evento. Avancou e a tarefa espera a proxima rodada (sua ou de outro agente): mande progress com fim_da_rodada true; a rodada fecha na hora e a tarefa volta para a fila. progress sem fim_da_rodada so enquanto voce continua trabalhando agora; sem relato final a rodada vira timeout, conta como falha e, na terceira em 24 h, trava a tarefa. 2.19: done SO COM PROVA em evidence (permalink do post publicado, ads_acao:<id> de aceleriq_ads_registrar_acao, envio:<id> de mensagem enviada ou aceleriq-file://<id>); sem prova vira review com aviso e nao conta como feito; com prova vira entrega registrada. Rodada sem fato novo nao volta para a fila; sem entrega em 72 h o vinculo fica parado. Relato de so leitura/preservado/recuperacao nao move card. O sino so toca para done com entrega, trava do dono e pedido de decisao. operator so pode ser um agente da sua credencial.',
  scopes: ['aceleriq:write'],
  annotations: { readOnlyHint: false, idempotentHint: true, destructiveHint: false, openWorldHint: false },
  inputSchema: {
    type: 'object',
    properties: {
      operator: { type: 'string', pattern: '^[a-z][a-z0-9-]{1,38}$', description: 'Slug do operador interno, como aparece em aceleriq_operator_board. Operador desconhecido e recusado: cadastre antes com aceleriq_operator_register.' },
      event: { type: 'string', enum: [...OPERATOR_EVENTS], description: 'O que aconteceu nesta execucao.' },
      run_key: { type: 'string', minLength: 8, maxLength: 128, description: 'Chave idempotente da execucao (mesma chave = mesma run).' },
      kanban_task_id: { type: 'string', description: 'UUID da tarefa no Kanban, quando houver.' },
      painel_task_id: { type: 'string', description: 'UUID de item do painel fora do Kanban, quando houver.' },
      action: { type: 'string', maxLength: 300, description: 'A acao em uma frase.' },
      evidence: { type: 'string', maxLength: 2000, description: 'Link ou descricao da evidencia. Sem tokens/URLs assinadas.' },
      next_step: { type: 'string', maxLength: 300 },
      block_reason: { type: 'string', maxLength: 500 },
      precisa_do_dono: { type: 'string', enum: ['dinheiro', 'acesso_ou_senha', 'aprovar_para_cliente', 'decisao_de_estrategia'], description: 'So em blocked/awaiting_input/failed: por que SO o Almir resolve. Sem isto, a trava so fica se o Jev concordar que e do Almir.' },
      fim_da_rodada: { type: 'boolean', default: false, description: 'true no ultimo relato da sua rodada quando a tarefa ainda nao acabou (progress): a rodada fecha concluida e a tarefa volta para a fila, sem virar timeout. Ignorado em done, review, blocked, failed e awaiting_input, que ja fecham.' },
      error: { type: 'string', maxLength: 1000 },
      approval_required: { type: 'boolean', default: false },
      from_cron: { type: 'boolean', default: false },
      attempt: { type: 'integer', minimum: 1, maximum: 50, description: 'Numero da tentativa (retry com backoff e do chamador; aqui fica o registro).' },
      timeout_seconds: { type: 'integer', minimum: 30, maximum: 21600, default: 900 },
      detail: { type: 'object', additionalProperties: false, description: 'Progresso visual da execução externa. Sem segredos, cookies ou dumps. Use a mesma run_key e tarefa em todos os eventos.', properties: {
        title: { type: 'string', maxLength: 200 }, summary: { type: 'string', maxLength: 32000 }, work_kind: { type: 'string', enum: ['documental', 'execucao'], description: 'documental para relatório/análise: não move tarefa nem comprova otimização. execucao para trabalho real.' }, page_url: { type: 'string', maxLength: 2000 },
        attachments: { type: 'array', maxItems: 12, items: { type: 'object', additionalProperties: false, required: ['name', 'url'], properties: { name: { type: 'string', maxLength: 120 }, url: { type: 'string', maxLength: 2000 } } } },
      } },
    },
    required: ['operator', 'event', 'run_key'],
    additionalProperties: false,
  },
  handler: async (input, ctx) => {
    const schema = z.object({
      operator: z.string().regex(/^[a-z][a-z0-9-]{1,38}$/),
      event: z.enum(OPERATOR_EVENTS),
      run_key: z.string().min(8).max(128),
      kanban_task_id: UUID.optional(),
      painel_task_id: UUID.optional(),
      action: z.string().max(300).optional(),
      evidence: z.string().max(2000).optional(),
      next_step: z.string().max(300).optional(),
      block_reason: z.string().max(500).optional(),
      precisa_do_dono: z.enum(['dinheiro', 'acesso_ou_senha', 'aprovar_para_cliente', 'decisao_de_estrategia']).optional(),
      fim_da_rodada: z.boolean().optional(),
      error: z.string().max(1000).optional(),
      approval_required: z.boolean().optional(),
      from_cron: z.boolean().optional(),
      attempt: limite(50),
      timeout_seconds: limite(21600, 30),
      detail: z.object({ work_kind: z.enum(['documental', 'execucao']).optional(), title: z.string().max(200).optional(), summary: z.string().max(32000).optional(), page_url: z.string().max(2000).optional(), attachments: z.array(z.object({ name: z.string().max(120), url: z.string().max(2000) }).strict()).max(12).optional() }).strict().optional(),
    }).strict();
    const parsed = schema.safeParse(input ?? {});
    if (!parsed.success) {
      throw new Error(`Invalid input: ${parsed.error.issues.map(i => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ')}`);
    }
    return await operatorReport(parsed.data, ctx.keyId);
  },
};

const operatorBoardTool = makeRead(
  'aceleriq_operator_board',
  'Quadro dos operadores internos',
  'A area Execucao da equipe em dados, com MANUAL DE USO no proprio retorno (como_usar), RESUMO em numeros e as TAREFAS DISPONIVEIS do Kanban (com kanban_task_id pronto, cliente, projeto e prazo) para o operador escolher trabalho real em vez de inventar id. Traz tambem: operadores (Vertice, Registro, Prisma, Augusto), vinculos com tarefa/projeto/cliente/RESPONSAVEL HUMANO/status/prazo/evidencia/proximo passo/bloqueio/aprovacao, runs recentes, incidentes e ultima falha. Indica execucoes sem heartbeat sem alterar o estado registrado. A reconciliacao e uma acao explicita do administrador; reportar started tambem verifica timeouts para retomada. Filtra por operador e status. SOMENTE LEITURA.',
  z.object({
    operator: z.string().regex(/^[a-z][a-z0-9-]{1,38}$/).optional(),
    status: z.enum(['queued', 'in_progress', 'done', 'review', 'awaiting_input', 'blocked']).optional(),
    limit: limite(500),
  }).strict(),
  {
    type: 'object',
    properties: {
      operator: { type: 'string', pattern: '^[a-z][a-z0-9-]{1,38}$', description: 'Filtra por um operador.' },
      status: { type: 'string', enum: ['queued', 'in_progress', 'done', 'review', 'awaiting_input', 'blocked'] },
      limit: { type: 'integer', minimum: 1, maximum: 500, default: 50 },
    },
    additionalProperties: false,
  },
  (input) => operatorBoard(input),
);

const operatorRegisterTool: ToolDefinition = {
  name: 'aceleriq_operator_register',
  title: 'Cadastrar operador interno',
  description:
    'Cria um operador interno novo (Hermes) no painel: slug, nome exibido, funcao, escopo e permissoes descritivas. O elenco NAO e fixo - alem de Vertice, Registro, Prisma e Augusto, cadastre quantos precisar. Chamar duas vezes com o mesmo slug devolve o existente em vez de duplicar. O nascimento entra na trilha de auditoria imutavel. Operador NAO tem e-mail, senha nem cliente atribuido, e nunca ocupa o assigned_to de uma tarefa: quem responde pelo trabalho continua sendo gente. IMPORTANTE: reportar execucao com slug desconhecido continua sendo ERRO e nunca cria operador - assim um slug digitado errado vira erro, e nao um operador fantasma. TETO: no maximo 40 operadores ATIVOS; pausados e aposentados nao contam. Para liberar vaga, pause ou aposente um operador ativo com aceleriq_operator_organize.',
  scopes: ['aceleriq:write'],
  annotations: { readOnlyHint: false, idempotentHint: true, destructiveHint: false, openWorldHint: false },
  inputSchema: {
    type: 'object',
    properties: {
      slug: { type: 'string', pattern: '^[a-z][a-z0-9-]{1,38}$', description: 'Identidade estavel, minusculas com hifen (ex.: "sonar", "atlas-qa").' },
      display_name: { type: 'string', maxLength: 80, description: 'Nome exibido no painel.' },
      role: { type: 'string', maxLength: 80, description: 'Funcao em poucas palavras.' },
      scope: { type: 'string', maxLength: 300, description: 'O que este operador cobre.' },
      hermes_profile_ref: { type: 'string', maxLength: 120, description: 'Referencia do perfil Hermes. Padrao: hermes:<slug>.' },
      is_coordinator: { type: 'boolean', default: false },
      permissions: { type: 'object', description: 'Mapa descritivo do que ele cobre. A imposicao dura e o catalogo do MCP.' },
    },
    required: ['slug', 'display_name', 'role', 'scope'],
    additionalProperties: false,
  },
  handler: async (input, ctx) => {
    const schema = z.object({
      slug: z.string().regex(/^[a-z][a-z0-9-]{1,38}$/),
      display_name: z.string().min(1).max(80),
      role: z.string().min(1).max(80),
      scope: z.string().min(1).max(300),
      hermes_profile_ref: z.string().max(120).optional(),
      is_coordinator: z.boolean().optional(),
      permissions: z.record(z.unknown()).optional(),
    }).strict();
    const parsed = schema.safeParse(input ?? {});
    if (!parsed.success) {
      throw new Error(`Invalid input: ${parsed.error.issues.map(i => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ')}`);
    }
    return await operatorRegister(parsed.data, ctx.keyId);
  },
};

const vaultOverviewTool = makeRead(
  'aceleriq_vault_overview',
  'Cofre do cliente (somente leitura, sem senhas)',
  'O que existe no cofre de um cliente: titulo, categoria, endereco, usuario e observacoes de cada item, para o agente saber QUAIS sistemas o cliente usa. As SENHAS nao sao retornadas, por construcao e nao por filtro: credencial que entra em contexto de agente sai por grupo, relatorio e log, e o estrago nao se desfaz. Para entrar de fato num sistema, use aceleriq_acesso_usar (so itens que o dono liberou para agentes, campo liberado_para_agentes) ou peca com aceleriq_acesso_pedir. Editar e apagar item de cofre nao existem neste catalogo.',
  z.object({ client_id: UUID }).strict(),
  {
    type: 'object',
    properties: { client_id: { type: 'string', description: 'UUID do cliente.' } },
    required: ['client_id'],
    additionalProperties: false,
  },
  (input) => vaultOverview(input),
);

const operatorOrganizeTool: ToolDefinition = {
  name: 'aceleriq_operator_organize',
  title: 'Organizar o agente no organograma',
  description:
    'Edita como um operador interno aparece e onde ele fica na hierarquia: display_name, role, area (a funcao que agrupa a piramide), parent_slug (quem coordena), display_order, scope, status (active/paused/retired) e is_coordinator. O slug NAO muda: ele e a identidade que a auditoria referencia, e troca-lo renomearia o passado. Ciclo e barrado: um agente nao pode coordenar quem ja o coordena. Nada de humano e tocado por aqui - assigned_to continua intocavel. TETO: reativar (status active para quem esta paused ou retired) e recusado se passar de 40 operadores ativos; pausar ou aposentar quem esta ativo libera vaga, aposentar quem ja esta aposentado nao libera.',
  scopes: ['aceleriq:write'],
  annotations: { readOnlyHint: false, idempotentHint: true, destructiveHint: false, openWorldHint: false },
  inputSchema: {
    type: 'object',
    properties: {
      slug: { type: 'string', description: 'Slug do operador a organizar.' },
      display_name: { type: 'string', maxLength: 80, description: 'Nome exibido.' },
      role: { type: 'string', maxLength: 80, description: 'Papel descrito.' },
      area: { type: 'string', maxLength: 60, description: 'Funcao que agrupa no organograma (ex.: Conteudo, Trafego, Dados).' },
      parent_slug: { type: 'string', maxLength: 40, description: 'Slug de quem coordena. String vazia solta o agente para responder direto ao Hermes.' },
      display_order: { type: 'number', description: 'Ordem dentro do grupo (menor aparece antes).' },
      scope: { type: 'string', maxLength: 300, description: 'Escopo de atuacao.' },
      status: { type: 'string', enum: ['active', 'paused', 'retired'] },
      is_coordinator: { type: 'boolean', description: 'Se coordena outros agentes.' },
    },
    required: ['slug'],
    additionalProperties: false,
  },
  handler: async (input, ctx) => {
    const schema = z.object({
      slug: z.string().min(2).max(40),
      display_name: z.string().min(1).max(80).optional(),
      role: z.string().min(1).max(80).optional(),
      area: z.string().min(1).max(60).optional(),
      parent_slug: z.string().max(40).optional(),
      display_order: limite(999, 0).optional(),
      scope: z.string().min(1).max(300).optional(),
      status: z.enum(['active', 'paused', 'retired']).optional(),
      is_coordinator: z.boolean().optional(),
    }).strict();
    const parsed = schema.safeParse(input ?? {});
    if (!parsed.success) {
      throw new Error(`Invalid input: ${parsed.error.issues.map(i => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ')}`);
    }
    return await operatorOrganize(parsed.data, ctx.keyId);
  },
};

const studioReadTool = makeRead(
  'aceleriq_studio_read',
  'Documento do Estudio (leitura)',
  'O documento do Estudio de um projeto: notas, blocos, se esta publicado e quando mudou. Se `publicado` for true, o cliente le este documento EM TEMPO REAL no painel dele.',
  z.object({ project_id: UUID }).strict(),
  {
    type: 'object',
    properties: { project_id: { type: 'string', description: 'UUID do projeto.' } },
    required: ['project_id'],
    additionalProperties: false,
  },
  (input) => studioRead(input),
);

const studioDraftTool: ToolDefinition = {
  name: 'aceleriq_studio_draft',
  title: 'Escrever no rascunho do Estudio',
  description:
    'Escreve notes e/ou doc_blocks no documento do Estudio de um projeto, ENQUANTO ele for rascunho. Se o documento ja estiver publicado a chamada e RECUSADA: documento publicado e lido pelo cliente em tempo real, entao altera-lo seria publicar, e publicacao continua sendo gesto humano. O campo `published` nunca e escrito por esta ferramenta, nem para true nem para false (despublicar tambem sumiria com o documento da tela do cliente).',
  scopes: ['aceleriq:write'],
  annotations: { readOnlyHint: false, idempotentHint: true, destructiveHint: false, openWorldHint: false },
  inputSchema: {
    type: 'object',
    properties: {
      project_id: { type: 'string', description: 'UUID do projeto.' },
      notes: { type: 'string', description: 'Texto do documento.' },
      doc_blocks: { type: 'array', description: 'Blocos estruturados do documento.' },
    },
    required: ['project_id'],
    additionalProperties: false,
  },
  handler: async (input, ctx) => {
    const schema = z.object({
      project_id: UUID,
      notes: z.string().max(200_000).optional(),
      doc_blocks: z.array(z.unknown()).max(2000).optional(),
    }).strict();
    const parsed = schema.safeParse(input ?? {});
    if (!parsed.success) {
      throw new Error(`Invalid input: ${parsed.error.issues.map(i => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ')}`);
    }
    return await studioDraft(parsed.data, ctx.keyId);
  },
};

const operatorDigestTool = makeRead(
  'aceleriq_operator_digest',
  'Consolidado do trabalho dos agentes',
  'O que os operadores internos fizeram num periodo, ja agrupado por area e por agente: entregas concluidas, travados, esperando insumo, aprovacoes pendentes e as evidencias. Serve para o Hermes redigir o resumo e salvar no segundo cerebro sem remontar a historia nem inventar o que nao aconteceu. Devolve FATO organizado, nao texto pronto. O campo `trilha_completa` diz se a leitura bateu no teto de pagina: quando for false, o periodo tem mais eventos do que couberam.',
  z.object({ dias: limite(90, 1).optional() }).strict(),
  {
    type: 'object',
    properties: { dias: { type: 'number', description: 'Janela em dias (1 a 90). Padrao 7.' } },
    additionalProperties: false,
  },
  (input) => operatorDigest(input),
);

/**
 * O mapa do painel, para o agente saber ONDE as coisas ficam.
 *
 * Sem isto, um agente que le "o cliente reclamou do relatorio" nao tem
 * como saber que relatorio mora em /relatorios e a conversa com o cliente
 * em /central. Cada area diz a rota, o que se resolve la e por qual
 * ferramenta o MCP chega nela. Onde nao existe ferramenta, o campo diz
 * isso em vez de deixar o agente adivinhar.
 */
const MAPA_DO_PAINEL = [
  { area: 'Guia e panoramas (2.17)', rota: '/', para: 'Mapa completo com as ferramentas de cada area (Mes, Stories, Hype, Templates, Estudio, Mesa Site, Laboratorio, base dos agentes, membros) e o retrato numa chamada.', pelo_mcp: 'aceleriq_guia, aceleriq_panorama_do_cliente, aceleriq_panorama_da_casa, aceleriq_mcp_saude' },
  { area: 'Esteira', rota: '/ciclo', para: 'Acoes da semana a partir do dossie geral, historico e fatos, separadas entre social e trafego.', pelo_mcp: 'aceleriq_get_client_dossier, aceleriq_get_client_context' },
  { area: 'Ciclo legado', rota: '/ciclo-antigo', para: 'Checklist historico de seis etapas; preservado para consulta.', pelo_mcp: 'aceleriq_get_weekly_cycle' },
  { area: 'Execucao da equipe', rota: '/execucao', para: 'Quadro dos operadores, hierarquia, runs e trilha.', pelo_mcp: 'aceleriq_operator_queue, aceleriq_operator_report, aceleriq_operator_board, aceleriq_operator_diary, aceleriq_operator_checklist, aceleriq_operator_request_approval, aceleriq_operator_propose_assignee; o que espera o dono: aceleriq_listar_precisa_de_voce e aceleriq_marcar_precisa_de_voce' },
  { area: 'Central de experiencia', rota: '/central', para: 'Saude do cliente, rituais de relacionamento e o Dia Prioritario de cada cliente (clientes do dia, semana, pendencias e registros).', pelo_mcp: 'aceleriq_get_client_context, aceleriq_dia_prioritario (leitura), aceleriq_dia_prioritario_registrar (acao)' },
  { area: 'Revisao do Ciclo', rota: '/ciclo/revisao', para: 'Area de trabalho do Hermes: rascunhos de ritual viram pedido, o dono decide (no painel ou no WhatsApp), quem envia registra o envio. Esta area E a aprovacao; nao existe outra fila.', pelo_mcp: 'aceleriq_central_review_fila, aceleriq_central_review_preparar, aceleriq_central_review_decidir, aceleriq_central_review_marcar_enviado; avisos de post no ar: aceleriq_aviso_publicacao_fila, aceleriq_aviso_publicacao_preparar, aceleriq_aviso_publicacao_decidir, aceleriq_aviso_publicacao_marcar_enviado; lembrete de aprovação e cobrança aprovados pelo dono: aceleriq_mensagens_automaticas_fila, aceleriq_mensagens_automaticas_marcar_enviado' },
  { area: 'Dossie do cliente', rota: '/clientes', para: 'O retrato inteiro de um cliente.', pelo_mcp: 'aceleriq_get_client_dossier' },
  { area: 'Kanban', rota: '/kanban', para: 'Tarefas da producao.', pelo_mcp: 'aceleriq_list_tasks, aceleriq_create_task, aceleriq_update_task, aceleriq_operator_assign' },
  { area: 'Workspace', rota: '/workspace', para: 'Quadro livre, notas, imagens e o Estudio.', pelo_mcp: 'aceleriq_list_workspace_nodes, aceleriq_studio_read, aceleriq_studio_draft' },
  { area: 'Arquivos', rota: '/arquivos', para: 'Acervo de arquivos por cliente e projeto.', pelo_mcp: 'aceleriq_list_files, aceleriq_upload_file, aceleriq_update_file_metadata' },
  { area: 'Cofre', rota: '/cofre', para: 'Acessos e credenciais dos clientes. Pedidos de acesso dos agentes aparecem na Execucao (/execucao?acesso=<id>).', pelo_mcp: 'aceleriq_vault_overview (leitura, SEM senhas); no login: aceleriq_acesso_usar, aceleriq_acesso_pedir e aceleriq_acesso_estado' },
  { area: 'Financeiro', rota: '/financeiro', para: 'Caixa, mensalidades, custos, investimentos.', pelo_mcp: 'aceleriq_get_finance_dashboard e as demais aceleriq_*finance*' },
  { area: 'Comercial (CRM)', rota: '/comercial/crm', para: 'Funil de negocios, empresas, contatos e agenda comercial. Area da casa.', pelo_mcp: 'aceleriq_list_opportunities, aceleriq_get_opportunity, aceleriq_create_opportunity, aceleriq_update_opportunity, aceleriq_move_opportunity, aceleriq_add_opportunity_note, aceleriq_archive_opportunity, aceleriq_delete_opportunity, aceleriq_list_commercial_activities, aceleriq_create_commercial_activity, aceleriq_complete_commercial_activity, aceleriq_list_commercial_organizations, aceleriq_upsert_commercial_organization, aceleriq_upsert_commercial_contact' },
  { area: 'Relatorios', rota: '/relatorios', para: 'Relatorios do cliente.', pelo_mcp: 'aceleriq_list_reports, aceleriq_create_report_draft' },
  { area: 'Calendario editorial', rota: '/calendario', para: 'Pautas e publicacoes.', pelo_mcp: 'aceleriq_list_editorial_calendar, aceleriq_create_editorial_item' },
  { area: 'Anuncios', rota: '/anuncios', para: 'Campanhas, criativos e desempenho de midia.', pelo_mcp: 'aceleriq_get_ads_campaigns, aceleriq_get_ads_performance, aceleriq_get_ads_creatives; o que foi feito e o boletim do dia em /anuncios/hoje: aceleriq_ads_registrar_acao, aceleriq_ads_boletim' },
  { area: 'Mesa Ads', rota: '/mesa-ads', para: 'Oferta, plano de teste com angulos, porques e notas do Jev, Estudio Ads, pacote de copy e envio ao gestor de trafego (com ZIP completo). Estude aqui antes de subir campanha; aja com as ferramentas de acao (OAuth).', pelo_mcp: 'aceleriq_mesa_ads_contexto e aceleriq_mesa_ads_saude (leitura), aceleriq_mesa_ads_briefing_salvar, aceleriq_mesa_ads_oferta_salvar, aceleriq_mesa_ads_oferta_do_contexto, aceleriq_mesa_ads_plano_gerar, aceleriq_mesa_ads_criativos_produzir, aceleriq_mesa_ads_arte_gerar, aceleriq_mesa_ads_entregar_ao_gestor (acao)' },
  { area: 'Mesa Foto', rota: '/mesa-foto', para: 'Estudio fotografico: acervo, kits (produto, pessoa, alimento), ensaios, versoes e fotos aprovadas. Os ids das fotos aprovadas sao os que se anexam a campanha.', pelo_mcp: 'aceleriq_mesa_foto_contexto (leitura); anexar foto a campanha: aceleriq_mesa_campanha_salvar' },
  { area: 'Mesa do cliente', rota: '/mesa', para: 'Calendario do mes com o estrategista, campanhas (briefing, imagens, conteudos) e o Estudio de arte com entrega e aprovacao.', pelo_mcp: 'aceleriq_mesa_calendario_pedido, aceleriq_mesa_calendario_gravar, aceleriq_mesa_campanha_criar, aceleriq_mesa_campanha_salvar, aceleriq_mesa_enviar_para_aprovacao (acao, OAuth)' },
  { area: 'Cerebro do cliente', rota: '/mesa', para: 'O que o cliente ja ensinou por area (preferencias, o que evitar, ajustes, reprovacoes com motivo, o que performou), com o resumo que entra no prompt de cada agente.', pelo_mcp: 'aceleriq_cerebro_do_cliente (leitura), aceleriq_cerebro_registrar (escrita, sem duplicar)' },
  { area: 'MCP do cliente', rota: '/mesa', para: 'Contexto do cliente > MCP: o que chegou pelo MCP (orientações, dossiê, memórias, arquivos, rascunho do Estúdio) e o que vale para o planejamento do agente do Mês e dos geradores.', pelo_mcp: 'aceleriq_client_instruction (orientação ou prompt para o planejamento, com o público quando muda), aceleriq_upsert_current_dossier, aceleriq_upsert_project_memory, aceleriq_upload_file' },
  { area: 'Metricas', rota: '/metricas', para: 'Numeros de redes sociais.', pelo_mcp: 'aceleriq_get_social_metrics' },
  { area: 'Contratos', rota: '/contratos', para: 'Contratos e termos.', pelo_mcp: 'aceleriq_list_contracts, aceleriq_create_contract' },
] as const;

const operatorQueueTool = makeRead(
  'aceleriq_operator_queue',
  'A fila do operador',
  'O que foi oferecido a um operador e ainda nao terminou, com tudo que ele precisa para comecar: titulo, descricao, prazo, prioridade, projeto, cliente e o run_key a usar no relato. E a ponta que faz o ciclo girar sem ninguem colar UUID a mao: o agente pergunta "o que e meu?" em vez de precisar saber o identificador de antemao. Omita `operator` para ver a fila da casa inteira. Fila vazia nao e erro.',
  z.object({ operator: z.string().min(2).max(40).optional(), limit: limite(200, 1).optional() }).strict(),
  {
    type: 'object',
    properties: {
      operator: { type: 'string', description: 'Slug do operador. Sem isto, devolve a fila de todos.' },
      limit: { type: 'number', description: 'Maximo de itens (1 a 200). Padrao 25.' },
    },
    additionalProperties: false,
  },
  (input) => operatorQueue(input),
);

const operatorAssignTool: ToolDefinition = {
  name: 'aceleriq_operator_assign',
  title: 'Oferecer tarefa do Kanban a um operador',
  description:
    'Coloca uma tarefa do Kanban na fila de um operador interno, para que ele possa puxa-la com aceleriq_operator_queue e reportar com aceleriq_operator_report. Idempotente por (operador, tarefa). Se a tarefa ja estiver viva com OUTRO operador, a chamada e recusada dizendo com quem — dois agentes na mesma tarefa geram trabalho duplicado e evidencia contraditoria. NAO altera o assigned_to: oferecer trabalho a um agente nao tira a tarefa de quem responde por ela, e a resposta devolve o responsavel humano intocado como prova disso.',
  scopes: ['aceleriq:write'],
  annotations: { readOnlyHint: false, idempotentHint: true, destructiveHint: false, openWorldHint: false },
  inputSchema: {
    type: 'object',
    properties: {
      operator: { type: 'string', description: 'Slug do operador que vai executar.' },
      kanban_task_id: { type: 'string', description: 'UUID da tarefa no Kanban.' },
      note: { type: 'string', description: 'Instrucao curta do que se espera. Vira o proximo passo do vinculo.' },
    },
    required: ['operator', 'kanban_task_id'],
    additionalProperties: false,
  },
  handler: async (input, ctx) => {
    const schema = z.object({
      operator: z.string().min(2).max(40),
      kanban_task_id: UUID,
      note: z.string().max(500).optional(),
    }).strict();
    const parsed = schema.safeParse(input ?? {});
    if (!parsed.success) {
      throw new Error(`Invalid input: ${parsed.error.issues.map(i => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ')}`);
    }
    return await operatorAssign(parsed.data, ctx.keyId);
  },
};

const operatorDiaryTool: ToolDefinition = {
  name: 'aceleriq_operator_diary',
  title: 'Diario da execucao: ler instrucoes e participar',
  description:
    'O caderno de contexto de um vinculo de execucao. SEM body, lista as entradas — inclusive as do Almir: instrucao, decisao e correcao humanas MANDAM, leia antes de continuar. COM body (e operator + entry_type), escreve uma entrada assinada pelo operador. pedido_insumo e pedido_revisao notificam o dono do painel e param o trabalho ate a resposta; comentario e contexto so registram. Nada daqui vai para cliente ou canal externo: e conversa interna, na trilha. COMO ESCREVER (o dono le no painel): portugues simples, frases curtas, para uma pessoa; sem UUID, hash, chave=valor, nome de tabela, caminho de servidor ou status em ingles. Use blocos em maiusculas quando ajudar: FEITO:, EM ANDAMENTO:, PROXIMO PASSO:, TRAVADO: (o painel mostra cada um com icone). Sempre que houver resultado visivel (post, arte, pagina, print da conta, planilha), anexe a imagem ou o arquivo em attachments: a comprovacao aparece como miniatura. ENTREGAS (arte, carrossel, laminas, video, post, pagina): produza pela Mesa do painel do cliente, nunca como arquivo solto, anexe a imagem final em alta qualidade (ou o PDF/documento) e peca a aprovacao do dono (pedido_revisao ou o fluxo de aprovacao): ele aprova na Execucao sem sair da tela. Se a tarefa for cancelada, diga isso no diario com a palavra cancelada. SEJA PROATIVO: trabalho interno (pesquisar, montar, rascunhar, conferir) nao pede permissao, faca e traga pronto; peca aprovacao so do resultado ou de acao externa (publicar, gastar, alterar conta). Na primeira entrada e em todo pedido de revisao, explique em 2 a 4 frases: o que e a tarefa, por que existe, onde afeta (cliente, conta, site, campanha) e qual resultado traz. Entrega com varias pecas (carrossel de 6) anexa TODAS, nomeadas na ordem (1 de 6 ... 6 de 6), nunca parte. Quando o dono escrever Aprovado: pode seguir, execute na hora: use o navegador remoto do cliente (aceleriq_browser_session/act) para sites e contas, pesquise na internet se faltar informacao, e volte com o resultado pronto e a prova; se der erro, registre o erro no diario em frase simples e diga o que precisa. LER (2.19): mais recentes primeiro, com desde e cursor; limite de 30 leituras/min por vinculo e 120/min por credencial. RESPONDER: reply_to_entry_id = id da instrucao atendida (ela passa a mostrar respondida_por). Texto do mesmo autor sem fato novo em 6 h volta "nada novo; nao registrado". operator so pode ser um agente da sua credencial.',
  scopes: ['aceleriq:write'],
  annotations: { readOnlyHint: false, idempotentHint: false, destructiveHint: false, openWorldHint: false },
  inputSchema: {
    type: 'object',
    properties: {
      link_id: { type: 'string', description: 'UUID do vinculo (operator_task_links.id).' },
      operator: { type: 'string', description: 'Slug do operador que assina (obrigatorio para escrever).' },
      entry_type: { type: 'string', description: 'comentario, instrucao, decisao, contexto, evidencia, correcao, pedido_revisao, pedido_insumo ou resposta_insumo.' },
      title: { type: 'string', description: 'Titulo curto da entrada.' },
      body: { type: 'string', description: 'O texto. Presente = escrever; ausente = listar.' },
      attachments: { type: 'array', maxItems: 12, description: 'Comprovações visuais: nome e url. Para arquivo salvo no painel, prefira aceleriq-file://<file_id UUID retornado pelo upload>; a tela resolve o arquivo com acesso do leitor. Também aceita HTTPS sem segredo, files://task-attachments/... ou mcp-files://caminho real. Não invente caminho pelo ID e não coloque só códigos no texto.', items: { type: 'object', properties: { name: { type: 'string' }, url: { type: 'string' } }, required: ['name', 'url'], additionalProperties: false } },
      limit: { type: 'number', description: 'Ao listar, quantas entradas (max 100). Mais recentes primeiro.' },
      desde: { type: 'string', description: 'Ao listar, so entradas depois deste instante (ISO). Use o quando da ultima entrada que voce ja viu.' },
      cursor: { type: 'string', description: 'Ao listar, a pagina mais antiga: o proximo_cursor da leitura anterior.' },
      reply_to_entry_id: { type: 'string', description: 'Ao escrever, o id da entrada (deste vinculo) que esta responde: marca a instrucao como atendida (respondida_por).' },
    },
    required: ['link_id'],
    additionalProperties: false,
  },
  handler: async (input, ctx) => {
    const schema = z.object({
      link_id: UUID,
      operator: z.string().min(2).max(40).optional(),
      entry_type: z.enum(['comentario', 'instrucao', 'decisao', 'contexto', 'evidencia',
        'correcao', 'pedido_revisao', 'pedido_insumo', 'resposta_insumo']).optional(),
      title: z.string().max(200).optional(),
      body: z.string().max(8000).optional(),
      attachments: z.array(z.object({ name: z.string().max(120), url: z.string().max(2000) }).strict()).max(12).optional(),
      limit: limite(100),
      desde: z.string().max(40).optional(),
      cursor: z.string().max(40).optional(),
      reply_to_entry_id: UUID.optional(),
    }).strict();
    const parsed = schema.safeParse(input ?? {});
    if (!parsed.success) {
      throw new Error(`Invalid input: ${parsed.error.issues.map(i => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ')}`);
    }
    return await operatorDiary(parsed.data, ctx);
  },
};

const operatorChecklistTool: ToolDefinition = {
  name: 'aceleriq_operator_checklist',
  title: 'Checklist da tarefa: criar e marcar as etapas',
  description:
    'O checklist da tarefa de um vinculo de execucao, que o dono ve no diario como "Fazendo agora / Depois / Feito". SEM add nem check, lista as etapas (com id). Ao COMECAR a tarefa, crie as etapas que vai seguir com add (curtas, portugues simples, na ordem; repetidas sao ignoradas). Ao terminar cada uma, marque com check [{id, done: true}]. Exige operator para escrever. Nada vai para o cliente.',
  scopes: ['aceleriq:write'],
  annotations: { readOnlyHint: false, idempotentHint: true, destructiveHint: false, openWorldHint: false },
  inputSchema: {
    type: 'object',
    properties: {
      link_id: { type: 'string', description: 'UUID do vinculo (operator_task_links.id).' },
      operator: { type: 'string', description: 'Slug do operador (obrigatorio para add/check).' },
      add: { type: 'array', maxItems: 20, items: { type: 'string', maxLength: 200 }, description: 'Etapas novas, na ordem.' },
      check: { type: 'array', maxItems: 40, items: { type: 'object', properties: { id: { type: 'string' }, done: { type: 'boolean' } }, required: ['id', 'done'], additionalProperties: false }, description: 'Marcar (done true) ou desmarcar etapas pelo id.' },
    },
    required: ['link_id'],
    additionalProperties: false,
  },
  handler: async (input) => {
    const schema = z.object({
      link_id: UUID,
      operator: z.string().min(2).max(40).optional(),
      add: z.array(z.string().min(1).max(200)).max(20).optional(),
      check: z.array(z.object({ id: UUID, done: z.boolean() }).strict()).max(40).optional(),
    }).strict();
    const parsed = schema.safeParse(input ?? {});
    if (!parsed.success) {
      throw new Error(`Invalid input: ${parsed.error.issues.map(i => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ')}`);
    }
    return await operatorChecklist(parsed.data);
  },
};

const operatorRequestApprovalTool: ToolDefinition = {
  name: 'aceleriq_operator_request_approval',
  title: 'Pedir aprovacao humana com explicacao completa',
  description:
    'Cria um pedido de aprovacao EXPLICADO para uma acao que exige humano: publicar, agendar, enviar mensagem, contatar cliente, gastar, alterar financeiro, alterar responsavel e afins. Exige o_que e por_que; payload fica congelado por versao — a acao executada depois tem que ser EXATAMENTE o payload aprovado, e mudanca de plano e outra aprovacao com versao nova. O dono do painel e notificado com deep-link. NADA e executado aqui. ALCADA: dentro da faixa do cliente (orcamento ate o limite, publicar/agendar/ativar_campanha com plano_ref, reversivel, custo_previsto) volta "aprovado" por "alcada": execute o payload e prove com operator_ordem_executada. Fora volta "pendente" com fora_da_alcada.',
  scopes: ['aceleriq:write'],
  annotations: { readOnlyHint: false, idempotentHint: false, destructiveHint: false, openWorldHint: false },
  inputSchema: {
    type: 'object',
    properties: {
      operator: { type: 'string', description: 'Slug do operador que pede.' },
      link_id: { type: 'string', description: 'UUID do vinculo de execucao que originou o pedido.' },
      action_kind: { type: 'string', description: 'publicar, agendar, enviar_mensagem, contatar_cliente, criar_proposta, enviar_contrato, ativar_campanha, alterar_orcamento, gastar, alterar_financeiro, alterar_permissoes, exportar_dados, excluir_dados, mudar_estrategia, alterar_responsavel ou promover_autonomia.' },
      o_que: { type: 'string', description: 'O que sera feito, em uma frase concreta.' },
      por_que: { type: 'string', description: 'Por que fazer; qual problema resolve.' },
      payload: { type: 'object', description: 'A acao exata, em dados: destino, conteudo, valores. E o que sera executado se aprovado. Alcada: client_id (tarefa sem projeto), aumento_pct (0 para pausar) e plano_ref (plano aprovado cumprido).' },
      dados_usados: { type: 'string', description: 'Quais dados serao usados.' },
      destino: { type: 'string', description: 'Para onde os dados ou a acao vao.' },
      impacto: { type: 'string', description: 'Impacto esperado.' },
      risco: { type: 'string', description: 'O que pode dar errado.' },
      custo_previsto: { type: 'number', description: 'Custo em reais, quando houver (0 se nao custa; exigido pela alcada).' },
      prazo: { type: 'string', description: 'Data-limite (YYYY-MM-DD), quando houver.' },
      reversivel: { type: 'boolean', description: 'A acao pode ser desfeita? Default true.' },
      evidencia: { type: 'string', description: 'URL ou texto que fundamenta a recomendacao.' },
      valid_until: { type: 'string', description: 'Validade do pedido (ISO); depois disso considere expirado.' },
    },
    required: ['operator', 'link_id', 'action_kind', 'o_que', 'por_que'],
    additionalProperties: false,
  },
  handler: async (input) => {
    const schema = z.object({
      operator: z.string().min(2).max(40),
      link_id: UUID,
      action_kind: z.enum(['publicar', 'agendar', 'enviar_mensagem', 'contatar_cliente',
        'criar_proposta', 'enviar_contrato', 'ativar_campanha', 'alterar_orcamento',
        'gastar', 'alterar_financeiro', 'alterar_permissoes', 'exportar_dados',
        'excluir_dados', 'mudar_estrategia', 'alterar_responsavel', 'promover_autonomia']),
      o_que: z.string().min(10).max(2000),
      por_que: z.string().min(10).max(2000),
      payload: z.record(z.unknown()).optional(),
      dados_usados: z.string().max(2000).optional(),
      destino: z.string().max(500).optional(),
      impacto: z.string().max(1000).optional(),
      risco: z.string().max(1000).optional(),
      custo_previsto: z.number().min(0).optional(),
      prazo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      reversivel: z.boolean().optional(),
      evidencia: z.string().max(2000).optional(),
      valid_until: z.string().max(40).optional(),
    }).strict();
    const parsed = schema.safeParse(input ?? {});
    if (!parsed.success) {
      throw new Error(`Invalid input: ${parsed.error.issues.map(i => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ')}`);
    }
    return await operatorRequestApproval(parsed.data);
  },
};

const operatorProposeAssigneeTool: ToolDefinition = {
  name: 'aceleriq_operator_propose_assignee',
  title: 'Propor responsavel humano para uma tarefa',
  description:
    'Registra uma PROPOSTA de responsavel humano, com justificativa e evidencias. NAO altera assigned_to: a unica escrita no responsavel acontece quando um admin aprova a proposta no painel. Uma proposta pendente por tarefa. Aceita o id do perfil ou o nome exato; nome ambiguo e recusado listando os candidatos. O dono do painel recebe a sugestao com deep-link.',
  scopes: ['aceleriq:write'],
  annotations: { readOnlyHint: false, idempotentHint: false, destructiveHint: false, openWorldHint: false },
  inputSchema: {
    type: 'object',
    properties: {
      operator: { type: 'string', description: 'Slug do operador que sugere.' },
      kanban_task_id: { type: 'string', description: 'UUID da tarefa no Kanban.' },
      suggested_profile_id: { type: 'string', description: 'UUID do perfil sugerido.' },
      suggested_name: { type: 'string', description: 'Nome exato do perfil, se nao tiver o id.' },
      justificativa: { type: 'string', description: 'Por que esta pessoa.' },
      evidencias: { type: 'array', items: { type: 'string' }, description: 'URLs ou trechos que sustentam.' },
      confianca: { type: 'number', description: 'De 0 a 1.' },
      prazo: { type: 'string', description: 'Prazo relevante (YYYY-MM-DD).' },
      impacto: { type: 'string', description: 'Impacto de ninguem assumir.' },
    },
    required: ['operator', 'kanban_task_id', 'justificativa'],
    additionalProperties: false,
  },
  handler: async (input) => {
    const schema = z.object({
      operator: z.string().min(2).max(40),
      kanban_task_id: UUID,
      suggested_profile_id: UUID.optional(),
      suggested_name: z.string().min(2).max(120).optional(),
      justificativa: z.string().min(10).max(2000),
      evidencias: z.array(z.string().max(500)).max(10).optional(),
      confianca: z.number().min(0).max(1).optional(),
      prazo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      impacto: z.string().max(1000).optional(),
    }).strict();
    const parsed = schema.safeParse(input ?? {});
    if (!parsed.success) {
      throw new Error(`Invalid input: ${parsed.error.issues.map(i => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ')}`);
    }
    return await operatorProposeAssignee(parsed.data);
  },
};

/*
 * Revisao do Ciclo como area nativa do agente (v1.43.0).
 *
 * O dono foi claro: essa tela E a aprovacao. O Hermes le a fila, prepara o
 * pedido a partir do rascunho, registra a decisao que o dono deu no
 * WhatsApp (com a mensagem dele como evidencia) e, depois de enviar no
 * grupo, registra o envio com a prova. O painel reflete cada passo na
 * hora e avisa no sino; a pessoa que decide no painel aparece para o
 * Hermes na proxima leitura da fila. Vice-versa, sem fila paralela.
 */
const centralReviewFilaTool: ToolDefinition = {
  name: 'aceleriq_central_review_fila',
  title: 'Fila da Revisao do Ciclo (area do Hermes)',
  description:
    'A Revisao do Ciclo (/ciclo/revisao) inteira, do jeito que o agente precisa para agir: rascunhos_sem_pedido (rituais gerados que ainda nao viraram pedido), esperando_decisao (pedidos preparados, com a mensagem completa e o destino congelado, para levar ao dono), aprovados_para_enviar (decididos e ainda nao enviados) e enviados_recentes. Cada item traz cliente, ritual, mensagem, proximo passo, versao e hash. O campo como_agir diz o proximo passo de cada lista. Fila vazia nao e erro.',
  scopes: READ,
  annotations: READ_ANNOTATIONS,
  inputSchema: {
    type: 'object',
    properties: {
      operator: { type: 'string', description: 'Slug do operador que le (ex.: default, mercurio).' },
    },
    required: ['operator'],
    additionalProperties: false,
  },
  handler: async (input) => {
    const parsed = z.object({ operator: z.string().min(2).max(40) }).strict().safeParse(input ?? {});
    if (!parsed.success) {
      throw new Error(`Invalid input: ${parsed.error.issues.map(i => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ')}`);
    }
    return await centralReviewFila(parsed.data);
  },
};

const centralReviewPrepararTool: ToolDefinition = {
  name: 'aceleriq_central_review_preparar',
  title: 'Preparar pedido de revisao a partir de um rascunho',
  description:
    'Transforma um rascunho de ritual (reports.status = draft) em pedido de revisao na Revisao do Ciclo, congelando texto, fonte (dossie e plano atuais) e destino. Pode ajustar summary e next_steps na mesma chamada. No WhatsApp, recipient e o nome exato do grupo ou contato; no portal o destinatario e o proprio cliente. Um pedido novo para o mesmo cliente, ritual e periodo substitui o anterior. NAO envia nada e NAO aprova: o dono decide no painel ou pelo Hermes no WhatsApp. Idempotente pela idempotency_key.',
  scopes: WRITE,
  annotations: { readOnlyHint: false, idempotentHint: true, destructiveHint: false, openWorldHint: false },
  inputSchema: {
    type: 'object',
    properties: {
      operator: { type: 'string', description: 'Slug do operador.' },
      report_id: { type: 'string', description: 'UUID do rascunho (veja rascunhos_sem_pedido na fila ou aceleriq_create_report_draft).' },
      channel: { type: 'string', description: 'whatsapp ou portal.' },
      recipient: { type: 'string', description: 'No WhatsApp: nome exato do grupo ou contato. No portal pode ficar vazio.' },
      idempotency_key: { type: 'string', description: 'Chave estavel desta preparacao (8 a 128 caracteres). Repetir a chave devolve o mesmo pedido.' },
      summary: { type: 'string', description: 'Texto final da mensagem, se quiser ajustar antes de preparar.' },
      next_steps: { type: 'string', description: 'Proximo passo e expectativa, se quiser ajustar.' },
    },
    required: ['operator', 'report_id', 'channel', 'idempotency_key'],
    additionalProperties: false,
  },
  handler: async (input) => {
    const schema = z.object({
      operator: z.string().min(2).max(40),
      report_id: UUID,
      channel: z.enum(['portal', 'whatsapp']),
      recipient: z.string().max(250).optional(),
      idempotency_key: z.string().min(8).max(128),
      summary: z.string().max(6000).optional(),
      next_steps: z.string().max(4000).optional(),
    }).strict();
    const parsed = schema.safeParse(input ?? {});
    if (!parsed.success) {
      throw new Error(`Invalid input: ${parsed.error.issues.map(i => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ')}`);
    }
    return await centralReviewPreparar(parsed.data);
  },
};

const centralReviewDecidirTool: ToolDefinition = {
  name: 'aceleriq_central_review_decidir',
  title: 'Registrar a decisao do dono sobre um pedido de revisao',
  description:
    'Registra na Revisao do Ciclo a decisao que o dono deu ao Hermes (normalmente no WhatsApp): aprovado, rejeitado, alteracoes_pedidas ou comentario. A evidencia e obrigatoria e deve citar a mensagem do dono (data, hora e texto), porque a trilha do painel mostra "[via Hermes <slug>] ... | evidencia: ...". O agente NAO decide por conta propria: sem mensagem do dono, nao chame. Aprovar nao envia: depois de aprovado, envie ao destino congelado e registre com aceleriq_central_review_marcar_enviado. Idempotente pela idempotency_key.',
  scopes: WRITE,
  annotations: { readOnlyHint: false, idempotentHint: true, destructiveHint: false, openWorldHint: false },
  inputSchema: {
    type: 'object',
    properties: {
      operator: { type: 'string', description: 'Slug do operador.' },
      approval_id: { type: 'string', description: 'UUID do pedido (esperando_decisao na fila).' },
      decision: { type: 'string', description: 'aprovado, rejeitado, alteracoes_pedidas ou comentario.' },
      evidence: { type: 'string', description: 'A mensagem do dono que autorizou, com data e hora. Obrigatoria.' },
      comment: { type: 'string', description: 'Resumo ou ajuste pedido (obrigatorio em rejeitado, alteracoes_pedidas e comentario).' },
      idempotency_key: { type: 'string', description: 'Chave estavel desta decisao (8 a 128 caracteres).' },
    },
    required: ['operator', 'approval_id', 'decision', 'evidence', 'idempotency_key'],
    additionalProperties: false,
  },
  handler: async (input) => {
    const schema = z.object({
      operator: z.string().min(2).max(40),
      approval_id: UUID,
      decision: z.enum(['aprovado', 'rejeitado', 'alteracoes_pedidas', 'comentario']),
      evidence: z.string().min(3).max(2000),
      comment: z.string().max(4000).optional(),
      idempotency_key: z.string().min(8).max(128),
    }).strict();
    const parsed = schema.safeParse(input ?? {});
    if (!parsed.success) {
      throw new Error(`Invalid input: ${parsed.error.issues.map(i => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ')}`);
    }
    return await centralReviewDecidir(parsed.data);
  },
};

const centralReviewMarcarEnviadoTool: ToolDefinition = {
  name: 'aceleriq_central_review_marcar_enviado',
  title: 'Registrar que a mensagem aprovada foi enviada',
  description:
    'Depois de enviar a mensagem aprovada ao destino congelado (o grupo do cliente no WhatsApp, por exemplo), registra o envio na Revisao do Ciclo com a evidencia (quando, onde, o que). So pedido aprovado e ainda nao enviado aceita; o painel passa a mostrar "Enviado" e avisa o dono no sino. Sem este registro o painel considera a mensagem NAO enviada. Nao envia nada por si. Idempotente pela idempotency_key.',
  scopes: WRITE,
  annotations: { readOnlyHint: false, idempotentHint: true, destructiveHint: false, openWorldHint: false },
  inputSchema: {
    type: 'object',
    properties: {
      operator: { type: 'string', description: 'Slug do operador que enviou.' },
      approval_id: { type: 'string', description: 'UUID do pedido aprovado (aprovados_para_enviar na fila).' },
      evidence: { type: 'string', description: 'Prova do envio: grupo, data, hora e, se houver, id da mensagem.' },
      idempotency_key: { type: 'string', description: 'Chave estavel deste envio (8 a 128 caracteres).' },
    },
    required: ['operator', 'approval_id', 'evidence', 'idempotency_key'],
    additionalProperties: false,
  },
  handler: async (input) => {
    const schema = z.object({
      operator: z.string().min(2).max(40),
      approval_id: UUID,
      evidence: z.string().min(3).max(2000),
      idempotency_key: z.string().min(8).max(128),
    }).strict();
    const parsed = schema.safeParse(input ?? {});
    if (!parsed.success) {
      throw new Error(`Invalid input: ${parsed.error.issues.map(i => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ')}`);
    }
    return await centralReviewMarcarEnviado(parsed.data);
  },
};

// MCP 2.10 (14/10/2026): aviso de post no ar na Revisão do Ciclo (tabela própria aviso_publicacao).
import { avisoPublicacaoDecidir, avisoPublicacaoFila, avisoPublicacaoMarcarEnviado, avisoPublicacaoPreparar } from '../mcp-server/modulos/aviso-publicacao.ts';

const avisoPublicacaoFilaTool: ToolDefinition = {
  name: 'aceleriq_aviso_publicacao_fila',
  title: 'Avisos de post no ar (Revisão do Ciclo)',
  description:
    'Os avisos ao cliente de que um post foi ao ar, na Revisão do Ciclo: posts_no_ar_sem_aviso (publicados nas últimas 72 horas sem aviso), esperando_decisao (mensagem e destino congelados, para levar ao dono), aprovados_para_enviar e enviados_recentes. O campo como_agir diz o próximo passo. Fila vazia não é erro. Só leitura.',
  scopes: READ,
  annotations: READ_ANNOTATIONS,
  inputSchema: {
    type: 'object',
    properties: { operator: { type: 'string', description: 'Slug do operador que lê (ex.: default).' } },
    required: ['operator'],
    additionalProperties: false,
  },
  handler: async (input, ctx) => {
    const parsed = z.object({ operator: z.string().min(2).max(40) }).strict().safeParse(input ?? {});
    if (!parsed.success) throw new Error(`Invalid input: ${parsed.error.issues.map(i => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ')}`);
    return await avisoPublicacaoFila(parsed.data, ctx);
  },
};

const avisoPublicacaoPrepararTool: ToolDefinition = {
  name: 'aceleriq_aviso_publicacao_preparar',
  title: 'Preparar o aviso de post no ar',
  description:
    'Prepara na Revisão do Ciclo a mensagem que avisa o cliente de que um post foi ao ar, congelando o post (título, plataforma, link), o texto e o destino. Só post publicado; um aviso vivo por post (rejeitado ou vencido libera outro). Vale 3 dias. NÃO envia e NÃO aprova: o dono decide no painel ou pelo Hermes no WhatsApp. No WhatsApp, recipient é o nome exato do grupo ou contato; no portal o destinatário é o próprio cliente. Idempotente pela idempotency_key.',
  scopes: WRITE,
  annotations: { readOnlyHint: false, idempotentHint: true, destructiveHint: false, openWorldHint: false },
  inputSchema: {
    type: 'object',
    properties: {
      operator: { type: 'string', description: 'Slug do operador.' },
      publication_id: { type: 'string', description: 'UUID da publicação (posts_no_ar_sem_aviso na fila).' },
      mensagem: { type: 'string', description: 'Texto ao cliente, de 1 a 2000 caracteres, com o link do post.' },
      channel: { type: 'string', enum: ['portal', 'whatsapp'] },
      recipient: { type: 'string', description: 'No WhatsApp: nome exato do grupo ou contato. No portal pode ficar vazio.' },
      idempotency_key: { type: 'string', description: 'Chave estável desta preparação (8 a 128 caracteres).' },
    },
    required: ['operator', 'publication_id', 'mensagem', 'channel', 'idempotency_key'],
    additionalProperties: false,
  },
  handler: async (input, ctx) => {
    const parsed = z.object({
      operator: z.string().min(2).max(40),
      publication_id: UUID,
      mensagem: z.string().min(1).max(2000),
      channel: z.enum(['portal', 'whatsapp']),
      recipient: z.string().max(250).optional(),
      idempotency_key: z.string().min(8).max(128),
    }).strict().safeParse(input ?? {});
    if (!parsed.success) throw new Error(`Invalid input: ${parsed.error.issues.map(i => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ')}`);
    return await avisoPublicacaoPreparar(parsed.data as Parameters<typeof avisoPublicacaoPreparar>[0], ctx);
  },
};

const avisoPublicacaoDecidirTool: ToolDefinition = {
  name: 'aceleriq_aviso_publicacao_decidir',
  title: 'Registrar a decisão do dono sobre o aviso de post',
  description:
    'Registra a decisão que o dono deu ao Hermes sobre um aviso de post no ar: aprovado ou rejeitado (rejeitado exige comment). A evidência é obrigatória e deve citar a mensagem do dono (data, hora e texto); a trilha mostra "[via Hermes <slug>] ... | evidência: ...". O agente NÃO decide por conta própria. Aprovar não envia. Idempotente pela idempotency_key.',
  scopes: WRITE,
  annotations: { readOnlyHint: false, idempotentHint: true, destructiveHint: false, openWorldHint: false },
  inputSchema: {
    type: 'object',
    properties: {
      operator: { type: 'string', description: 'Slug do operador.' },
      aviso_id: { type: 'string', description: 'UUID do aviso (esperando_decisao na fila).' },
      decision: { type: 'string', enum: ['aprovado', 'rejeitado'] },
      evidence: { type: 'string', description: 'A mensagem do dono que autorizou, com data e hora. Obrigatória.' },
      comment: { type: 'string', description: 'Motivo (obrigatório ao rejeitar).' },
      idempotency_key: { type: 'string', description: 'Chave estável desta decisão (8 a 128 caracteres).' },
    },
    required: ['operator', 'aviso_id', 'decision', 'evidence', 'idempotency_key'],
    additionalProperties: false,
  },
  handler: async (input, ctx) => {
    const parsed = z.object({
      operator: z.string().min(2).max(40),
      aviso_id: UUID,
      decision: z.enum(['aprovado', 'rejeitado']),
      evidence: z.string().min(3).max(2000),
      comment: z.string().max(4000).optional(),
      idempotency_key: z.string().min(8).max(128),
    }).strict().safeParse(input ?? {});
    if (!parsed.success) throw new Error(`Invalid input: ${parsed.error.issues.map(i => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ')}`);
    return await avisoPublicacaoDecidir(parsed.data as Parameters<typeof avisoPublicacaoDecidir>[0], ctx);
  },
};

const avisoPublicacaoMarcarEnviadoTool: ToolDefinition = {
  name: 'aceleriq_aviso_publicacao_marcar_enviado',
  title: 'Registrar que o aviso de post foi enviado',
  description:
    'Depois de enviar o aviso aprovado ao destino congelado, registra o envio com a evidência (quando, onde, o quê). Só aviso aprovado e ainda não enviado aceita. Sem este registro o painel considera o aviso NÃO enviado. Não envia nada por si. Idempotente pela idempotency_key.',
  scopes: WRITE,
  annotations: { readOnlyHint: false, idempotentHint: true, destructiveHint: false, openWorldHint: false },
  inputSchema: {
    type: 'object',
    properties: {
      operator: { type: 'string', description: 'Slug do operador que enviou.' },
      aviso_id: { type: 'string', description: 'UUID do aviso aprovado (aprovados_para_enviar na fila).' },
      evidence: { type: 'string', description: 'Prova do envio: grupo, data, hora e, se houver, id da mensagem.' },
      idempotency_key: { type: 'string', description: 'Chave estável deste envio (8 a 128 caracteres).' },
    },
    required: ['operator', 'aviso_id', 'evidence', 'idempotency_key'],
    additionalProperties: false,
  },
  handler: async (input, ctx) => {
    const parsed = z.object({
      operator: z.string().min(2).max(40),
      aviso_id: UUID,
      evidence: z.string().min(3).max(2000),
      idempotency_key: z.string().min(8).max(128),
    }).strict().safeParse(input ?? {});
    if (!parsed.success) throw new Error(`Invalid input: ${parsed.error.issues.map(i => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ')}`);
    return await avisoPublicacaoMarcarEnviado(parsed.data, ctx);
  },
};

// MCP 2.22 (27/10/2026): lembrete de aprovação e régua de cobrança (tabela própria mensagem_automatica).
import { mensagensAutomaticasFila, mensagensAutomaticasMarcarEnviado } from '../mcp-server/modulos/mensagens-automaticas.ts';

const mensagensAutomaticasFilaTool: ToolDefinition = {
  name: 'aceleriq_mensagens_automaticas_fila',
  title: 'Lembretes de aprovação e cobranças aprovados para enviar',
  description:
    'As mensagens que o painel preparou e o dono JÁ aprovou para o grupo do cliente no WhatsApp: lembrete de aprovação (peça esperando o cliente há mais de 48 h, no máximo 1 por cliente por dia) e cobrança (D+1, D+5 e D+10 após o vencimento). aprovados_para_enviar traz o texto exato e o grupo (destino.recipient); só vem com janela_aberta=true (dia útil, 9h às 18h em São Paulo). Antes de devolver, o painel tira o que parou (cliente aprovou ou pagou). Leia a cada hora útil; lista vazia não é erro. Só leitura.',
  scopes: READ,
  annotations: READ_ANNOTATIONS,
  inputSchema: {
    type: 'object',
    properties: { operator: { type: 'string', description: 'Slug do operador que lê (ex.: default).' } },
    required: ['operator'],
    additionalProperties: false,
  },
  handler: async (input, ctx) => {
    const parsed = z.object({ operator: z.string().min(2).max(40) }).strict().safeParse(input ?? {});
    if (!parsed.success) throw new Error(`Invalid input: ${parsed.error.issues.map(i => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ')}`);
    return await mensagensAutomaticasFila(parsed.data, ctx);
  },
};

const mensagensAutomaticasMarcarEnviadoTool: ToolDefinition = {
  name: 'aceleriq_mensagens_automaticas_marcar_enviado',
  title: 'Registrar que o lembrete ou a cobrança foi enviado',
  description:
    'Depois de enviar no grupo do cliente o texto exato de uma mensagem de aprovados_para_enviar (aceleriq_mensagens_automaticas_fila), registra o envio com a evidência (grupo, data, hora e, se houver, id da mensagem). Só mensagem aprovada pelo dono aceita. Sem este registro o painel considera NÃO enviada. Não envia nada por si. Idempotente pela idempotency_key.',
  scopes: WRITE,
  annotations: { readOnlyHint: false, idempotentHint: true, destructiveHint: false, openWorldHint: false },
  inputSchema: {
    type: 'object',
    properties: {
      operator: { type: 'string', description: 'Slug do operador que enviou.' },
      mensagem_id: { type: 'string', description: 'UUID da mensagem (aprovados_para_enviar na fila).' },
      evidence: { type: 'string', description: 'Prova do envio: grupo, data, hora e, se houver, id da mensagem.' },
      idempotency_key: { type: 'string', description: 'Chave estável deste envio (8 a 128 caracteres).' },
    },
    required: ['operator', 'mensagem_id', 'evidence', 'idempotency_key'],
    additionalProperties: false,
  },
  handler: async (input, ctx) => {
    const parsed = z.object({
      operator: z.string().min(2).max(40),
      mensagem_id: UUID,
      evidence: z.string().min(3).max(2000),
      idempotency_key: z.string().min(8).max(128),
    }).strict().safeParse(input ?? {});
    if (!parsed.success) throw new Error(`Invalid input: ${parsed.error.issues.map(i => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ')}`);
    return await mensagensAutomaticasMarcarEnviado(parsed.data, ctx);
  },
};

/*
 * CRM da casa com acesso completo (v1.44.0).
 *
 * O agente lia a lista de oportunidades e parava ali. Agora abre a ficha,
 * cria e edita o negocio, move de etapa com as regras da tela, anota,
 * agenda, conclui, cadastra empresa e contato. Tudo interno da casa: chave
 * restrita a cliente recebe recusa explicita, nunca lista vazia enganosa.
 */
function ferramentaDoCrm(
  name: string, title: string, description: string, escrita: boolean,
  schema: z.ZodTypeAny, jsonSchema: Record<string, unknown>,
  fn: (input: any, ctx: AuthContext) => Promise<unknown>,
  destrutiva = false,
): ToolDefinition {
  return {
    name, title, description,
    scopes: escrita ? ['commercial:write'] : ['commercial:read'],
    annotations: escrita
      ? { readOnlyHint: false, idempotentHint: false, destructiveHint: destrutiva, openWorldHint: false }
      : READ_ANNOTATIONS,
    inputSchema: jsonSchema,
    handler: async (input, ctx) => {
      const parsed = schema.safeParse(input ?? {});
      if (!parsed.success) {
        throw new Error(`Invalid input: ${parsed.error.issues.map(i => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ')}`);
      }
      return await fn(parsed.data, ctx);
    },
  };
}

const DATA_ISO = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const CAMPOS_DO_NEGOCIO = {
  name: z.string().min(2).max(160).optional(),
  company: z.string().max(200).optional(),
  email: z.string().max(200).optional(),
  whatsapp: z.string().max(40).optional(),
  origin: z.enum(ORIGENS_DO_LEAD).optional(),
  campaign_id: UUID.nullable().optional(),
  monthly_value: z.number().min(0).optional(),
  one_off_value: z.number().min(0).optional(),
  next_action: z.string().max(300).nullable().optional(),
  next_action_at: DATA_ISO.nullable().optional(),
  expected_close_date: DATA_ISO.nullable().optional(),
  owner_id: UUID.nullable().optional(),
  organization_id: UUID.nullable().optional(),
  contact_id: UUID.nullable().optional(),
  notes: z.string().max(4000).nullable().optional(),
  classe: z.enum(CLASSES_DO_LEAD).nullable().optional(),
  qualificacao: z.record(z.string().max(600)).optional(),
  ads_campaign_id: z.string().max(64).nullable().optional(),
  agente_slug: z.string().regex(/^[a-z0-9_-]{2,40}$/).nullable().optional(),
};
const CAMPOS_DO_NEGOCIO_JSON = {
  name: { type: 'string', description: 'Nome do negocio ou da pessoa.' },
  company: { type: 'string', description: 'Empresa.' },
  email: { type: 'string' },
  whatsapp: { type: 'string' },
  origin: { type: 'string', description: 'indicacao, instagram, quiz, prospeccao, evento, site, manual, checkout ou maquina_de_leads.' },
  campaign_id: { type: ['string', 'null'], description: 'UUID da campanha da casa que trouxe o lead.' },
  monthly_value: { type: 'number', description: 'Mensalidade proposta em reais.' },
  one_off_value: { type: 'number', description: 'Valor avulso proposto em reais.' },
  next_action: { type: ['string', 'null'], description: 'Proxima acao em uma frase.' },
  next_action_at: { type: ['string', 'null'], description: 'Data da proxima acao (YYYY-MM-DD).' },
  expected_close_date: { type: ['string', 'null'], description: 'Previsao de fechamento (YYYY-MM-DD).' },
  owner_id: { type: ['string', 'null'], description: 'UUID do responsavel da equipe.' },
  organization_id: { type: ['string', 'null'], description: 'UUID da empresa no CRM.' },
  contact_id: { type: ['string', 'null'], description: 'UUID do contato no CRM.' },
  notes: { type: ['string', 'null'] },
  classe: { type: ['string', 'null'], description: 'cliente_atual, upsell ou novo_prospect.' },
  qualificacao: { type: 'object', description: 'Respostas de qualificacao, chave: texto. Chaves da tela: aderencia_icp, problema, orcamento, autoridade, urgencia, recorrencia, aprovacao, presenca_digital, oferta, abordagem, concorrencia. Na edicao as respostas somam as que ja existem.' },
  ads_campaign_id: { type: ['string', 'null'], description: 'Id da campanha da Meta que trouxe o lead (ads_campaigns.campaign_id).' },
  agente_slug: { type: ['string', 'null'], description: 'Agente comercial que atende o lead (mercurio) ou null.' },
} as const;

const getOpportunityTool = ferramentaDoCrm(
  'aceleriq_get_opportunity', 'Abrir a ficha de um negocio',
  'A ficha inteira de uma oportunidade do CRM: dados, valor em jogo, responsavel, empresa e contato ligados, todas as atividades (com a proxima aberta) e a historia (mudancas de etapa e notas). Use antes de editar ou mover.',
  false, z.object({ opportunity_id: UUID }).strict(),
  { type: 'object', properties: { opportunity_id: { type: 'string', description: 'UUID da oportunidade.' } }, required: ['opportunity_id'], additionalProperties: false },
  getOpportunity,
);

const createOpportunityTool = ferramentaDoCrm(
  'aceleriq_create_opportunity', 'Criar negocio no funil',
  'Cria uma oportunidade no CRM da casa. Preencher company cria (ou reaproveita) sozinho a ficha da empresa na aba Empresas e liga o negocio a ela; complete a ficha com aceleriq_upsert_commercial_organization. Contexto vai nos campos proprios (qualificacao, classe, valores), nao em notes. So name e obrigatorio; a etapa inicial e "novo" (ou outra etapa aberta informada). Nunca cria como ganho ou perdido: fechamento e sempre um movimento registrado.',
  true, z.object({ ...CAMPOS_DO_NEGOCIO, name: z.string().min(2).max(160), stage: z.enum(ETAPAS_DO_FUNIL).optional() }).strict(),
  { type: 'object', properties: { ...CAMPOS_DO_NEGOCIO_JSON, stage: { type: 'string', description: 'Etapa inicial aberta: novo, contato, diagnostico, proposta ou negociacao.' } }, required: ['name'], additionalProperties: false },
  createOpportunity,
);

const updateOpportunityTool = ferramentaDoCrm(
  'aceleriq_update_opportunity', 'Editar negocio do funil',
  'Atualiza uma oportunidade. Grava SOMENTE os campos enviados: o que nao vier fica como esta (mande null para limpar um campo). Nao muda etapa: para isso use aceleriq_move_opportunity.',
  true, z.object({ ...CAMPOS_DO_NEGOCIO, opportunity_id: UUID }).strict(),
  { type: 'object', properties: { opportunity_id: { type: 'string', description: 'UUID da oportunidade.' }, ...CAMPOS_DO_NEGOCIO_JSON }, required: ['opportunity_id'], additionalProperties: false },
  updateOpportunity,
);

const moveOpportunityTool = ferramentaDoCrm(
  'aceleriq_move_opportunity', 'Mover negocio de etapa',
  'Move a oportunidade no funil e registra a passagem na historia. Perdido EXIGE reason (o motivo ensina o proximo). Ganho e perdido carimbam a data de fechamento; ganho EXIGE won_client_id de um cliente ja cadastrado; sem cadastro, peca ao dono para marcar pela janela de ganho do CRM. Reabrir (voltar para etapa aberta) limpa o fechamento.',
  true, z.object({ opportunity_id: UUID, stage: z.enum(ETAPAS_DO_FUNIL), reason: z.string().max(1000).optional(), won_client_id: UUID.nullable().optional() }).strict(),
  { type: 'object', properties: {
    opportunity_id: { type: 'string', description: 'UUID da oportunidade.' },
    stage: { type: 'string', description: 'novo, contato, diagnostico, proposta, negociacao, ganho ou perdido.' },
    reason: { type: 'string', description: 'Motivo. Obrigatorio em perdido.' },
    won_client_id: { type: ['string', 'null'], description: 'Em ganho: UUID do cliente cadastrado.' },
  }, required: ['opportunity_id', 'stage'], additionalProperties: false },
  moveOpportunity,
);

const addOpportunityNoteTool = ferramentaDoCrm(
  'aceleriq_add_opportunity_note', 'Anotar conversa no negocio',
  'Registra uma nota na historia da oportunidade (o que foi conversado, combinado ou descoberto). Nao altera nenhum campo do negocio.',
  true, z.object({ opportunity_id: UUID, note: z.string().min(2).max(2000), operador: z.string().regex(/^[a-z0-9_-]{2,40}$/).optional() }).strict(),
  { type: 'object', properties: { opportunity_id: { type: 'string' }, note: { type: 'string', description: 'O que aconteceu, em texto curto.' }, operador: { type: 'string', description: 'Slug do agente que anota (ex.: mercurio): a nota fica marcada como do agente.' } }, required: ['opportunity_id', 'note'], additionalProperties: false },
  addOpportunityNote,
);

const archiveOpportunityTool = ferramentaDoCrm(
  'aceleriq_archive_opportunity', 'Arquivar negocio',
  'Tira a oportunidade do quadro sem apagar nada: o historico continua. Use para duplicados e testes. Nao e o mesmo que perder: perdido e etapa e pede motivo.',
  true, z.object({ opportunity_id: UUID }).strict(),
  { type: 'object', properties: { opportunity_id: { type: 'string' } }, required: ['opportunity_id'], additionalProperties: false },
  archiveOpportunity, true,
);

const deleteOpportunityTool = ferramentaDoCrm(
  'aceleriq_delete_opportunity', 'Apagar negocio de vez',
  'APAGA a oportunidade, a agenda e a historia dela. Nao tem volta. Exige confirm=true e reason. Use so para duplicado, teste ou cadastro errado; para tirar do quadro guardando a historia use aceleriq_archive_opportunity, e para negocio que nao fechou use aceleriq_move_opportunity com perdido. A ficha da empresa nao e apagada.',
  true, z.object({ opportunity_id: UUID, confirm: z.literal(true), reason: z.string().min(5).max(500) }).strict(),
  { type: 'object', properties: {
    opportunity_id: { type: 'string' },
    confirm: { type: 'boolean', description: 'Tem que ser true.' },
    reason: { type: 'string', description: 'Por que esta apagando.' },
  }, required: ['opportunity_id', 'confirm', 'reason'], additionalProperties: false },
  deleteOpportunity, true,
);

const listCommercialActivitiesTool = ferramentaDoCrm(
  'aceleriq_list_commercial_activities', 'Agenda comercial',
  'Atividades do comercial (ligacao, reuniao, WhatsApp, e-mail, proposta, tarefa) com o negocio a que pertencem e a marca de atrasada. Por padrao so as abertas; filtre por oportunidade para ver a agenda de um negocio.',
  false, z.object({ opportunity_id: UUID.optional(), status: z.enum(['abertas', 'concluidas', 'todas']).optional(), limit: limite(200, 1).optional() }).strict(),
  { type: 'object', properties: {
    opportunity_id: { type: 'string', description: 'UUID da oportunidade (opcional).' },
    status: { type: 'string', description: 'abertas (padrao), concluidas ou todas.' },
    limit: { type: 'number', description: 'Maximo de itens (1 a 200). Padrao 50.' },
  }, additionalProperties: false },
  listCommercialActivities,
);

const createCommercialActivityTool = ferramentaDoCrm(
  'aceleriq_create_commercial_activity', 'Agendar atividade comercial',
  'Agenda o proximo passo de um negocio e atualiza a proxima acao do cartao no quadro. Negocio sem proximo passo agendado nao conta como qualificado.',
  true, z.object({ opportunity_id: UUID, kind: z.enum(TIPOS_DE_ATIVIDADE).optional(), title: z.string().min(2).max(200), due_at: z.string().min(10).max(40), owner_id: UUID.nullable().optional(), notes: z.string().max(2000).optional() }).strict(),
  { type: 'object', properties: {
    opportunity_id: { type: 'string' },
    kind: { type: 'string', description: 'ligacao, reuniao, whatsapp, email, proposta ou tarefa (padrao).' },
    title: { type: 'string', description: 'O que sera feito.' },
    due_at: { type: 'string', description: 'Quando (ISO 8601, ex.: 2026-09-18T14:00:00-03:00).' },
    owner_id: { type: ['string', 'null'], description: 'Responsavel; padrao: o dono do negocio.' },
    notes: { type: 'string' },
  }, required: ['opportunity_id', 'title', 'due_at'], additionalProperties: false },
  createCommercialActivity,
);

const completeCommercialActivityTool = ferramentaDoCrm(
  'aceleriq_complete_commercial_activity', 'Concluir atividade comercial',
  'Marca a atividade como feita (ou reabre com done=false) e grava o resultado na historia do negocio.',
  true, z.object({ activity_id: UUID, done: z.boolean().optional(), outcome: z.string().max(1000).optional() }).strict(),
  { type: 'object', properties: {
    activity_id: { type: 'string' },
    done: { type: 'boolean', description: 'Padrao true. false reabre.' },
    outcome: { type: 'string', description: 'O que resultou, em uma linha.' },
  }, required: ['activity_id'], additionalProperties: false },
  completeCommercialActivity,
);

const listCommercialOrganizationsTool = ferramentaDoCrm(
  'aceleriq_list_commercial_organizations', 'Empresas e contatos do CRM',
  'Empresas cadastradas no CRM com os contatos ativos de cada uma. Busque por nome antes de criar, para nao duplicar.',
  false, z.object({ search: z.string().max(80).optional(), limit: limite(200, 1).optional() }).strict(),
  { type: 'object', properties: { search: { type: 'string', description: 'Trecho do nome.' }, limit: { type: 'number' } }, additionalProperties: false },
  listCommercialOrganizations,
);

const upsertCommercialOrganizationTool = ferramentaDoCrm(
  'aceleriq_upsert_commercial_organization', 'Criar ou editar empresa do CRM',
  'Sem organization_id cria a empresa (name obrigatorio); com organization_id atualiza so os campos enviados.',
  true, z.object({ organization_id: UUID.optional(), name: z.string().min(2).max(200).optional(), segment: z.string().max(200).optional(), site: z.string().max(200).optional(), city: z.string().max(200).optional(), instagram: z.string().max(200).optional(), phone: z.string().max(60).optional(), address: z.string().max(300).optional(), cnpj: z.string().max(30).optional(), size: z.string().max(300).optional(), notes: z.string().max(4000).optional(), client_id: UUID.nullable().optional(), owner_id: UUID.nullable().optional() }).strict(),
  { type: 'object', properties: {
    organization_id: { type: 'string' }, name: { type: 'string' }, segment: { type: 'string', description: 'Ramo.' }, site: { type: 'string' }, city: { type: 'string' },
    instagram: { type: 'string', description: '@perfil.' }, phone: { type: 'string' }, address: { type: 'string' }, cnpj: { type: 'string' }, size: { type: 'string', description: 'Porte: unidades, equipe, faturamento estimado.' }, notes: { type: 'string' },
    client_id: { type: ['string', 'null'], description: 'UUID do cliente cadastrado, quando a empresa ja e cliente.' },
    owner_id: { type: ['string', 'null'] },
  }, additionalProperties: false },
  upsertCommercialOrganization,
);

const upsertCommercialContactTool = ferramentaDoCrm(
  'aceleriq_upsert_commercial_contact', 'Criar ou editar contato do CRM',
  'Sem contact_id cria o contato (name obrigatorio); com contact_id atualiza so os campos enviados. organization_id liga a pessoa a empresa.',
  true, z.object({ contact_id: UUID.optional(), organization_id: UUID.nullable().optional(), name: z.string().min(2).max(200).optional(), role: z.string().max(200).optional(), email: z.string().max(200).optional(), whatsapp: z.string().max(40).optional(), is_primary: z.boolean().optional(), notes: z.string().max(2000).optional() }).strict(),
  { type: 'object', properties: {
    contact_id: { type: 'string' }, organization_id: { type: ['string', 'null'] }, name: { type: 'string' }, role: { type: 'string', description: 'Cargo.' },
    email: { type: 'string' }, whatsapp: { type: 'string' }, is_primary: { type: 'boolean' }, notes: { type: 'string' },
  }, additionalProperties: false },
  upsertCommercialContact,
);

// ─── 25/10/2026 (MCP 2.18): o Mercurio, a Caixa do comercial, os fatos com prova e a Maquina de leads ───
// O WhatsApp e do Hermes; o painel guarda a fila, a conversa, os fatos e os avisos. Roteiro: docs/comercial/MERCURIO.md.

const OPERADOR = z.string().regex(/^[a-z0-9_-]{2,40}$/).optional();
const TIPO_DE_EVIDENCIA = z.enum(TIPOS_DE_EVIDENCIA as [TipoDeEvidencia, ...TipoDeEvidencia[]]);

const comercialFilaTool = ferramentaDoCrm(
  'aceleriq_comercial_fila', 'Fila do agente comercial (Mercurio)',
  'Os leads que o Mercurio (ou outro agente comercial) atende: dados, etapa, qualificacao, as ultimas 20 mensagens da conversa, os fatos com prova, a proxima acao, a origem e a campanha (interna e da Meta). No topo, a regra do dia: ligado ou nao, horario, teto de primeiros contatos com lead frio e quantos restam hoje, e as orientacoes da equipe. Desligado: fila vazia e o aviso para nao enviar nada. Leia antes de cada rodada de conversa.',
  false, z.object({ operador: OPERADOR, limit: limite(100, 1).optional() }).strict(),
  { type: 'object', properties: {
    operador: { type: 'string', description: 'Slug do agente. Padrao: mercurio.' },
    limit: { type: 'number', description: 'Maximo de leads (1 a 100). Padrao 30.' },
  }, additionalProperties: false },
  comercialFila,
);

const comercialRegistrarMensagemTool = ferramentaDoCrm(
  'aceleriq_comercial_registrar_mensagem', 'Registrar mensagem da conversa do lead',
  'Registra TODA mensagem trocada com o lead (entrada ou saida). Mande id_externo (o id da mensagem no WhatsApp): registrar de novo nao duplica. Saida que e o PRIMEIRO contato com lead frio (prospeccao ou maquina de leads) respeita o horario e o teto do dia; fora disso a ferramenta recusa, e voce NAO deve ter enviado: registre antes de enviar o primeiro contato ou confira com aceleriq_comercial_fila. Lead que pediu para parar fica marcado nao_contatar e toda saida seguinte e recusada (LGPD). A primeira mensagem enviada leva o lead de "novo" para "contato".',
  true, z.object({
    lead_id: UUID, direcao: z.enum(['entrada', 'saida']), texto: z.string().min(1).max(8000),
    canal: z.enum(CANAIS_DA_MENSAGEM).optional(), enviada_em: z.string().min(10).max(40).optional(),
    id_externo: z.string().max(200).optional(), operador: OPERADOR,
    produto: z.string().max(60).optional(), produto_evidencia: z.string().max(400).optional(), produto_motivo_troca: z.string().max(300).optional(),
  }).strict(),
  { type: 'object', properties: {
    lead_id: { type: 'string', description: 'UUID do lead (opportunity_id).' },
    direcao: { type: 'string', description: 'entrada (o lead escreveu) ou saida (o agente escreveu).' },
    texto: { type: 'string', description: 'A mensagem exata.' },
    canal: { type: 'string', description: 'whatsapp (padrao), instagram, email, telefone, site ou outro.' },
    enviada_em: { type: 'string', description: 'Quando (ISO 8601). Padrao: agora.' },
    id_externo: { type: 'string', description: 'Id da mensagem no canal, para nao duplicar.' },
    operador: { type: 'string', description: 'Slug do agente que escreveu (saida). Padrao: mercurio.' },
    produto: { type: 'string', description: 'Id do produto, nunca o apelido curto. So marca lead sem produto.' },
    produto_evidencia: { type: 'string', description: 'O que o lead disse (8+ letras). Na entrada vale o texto.' },
    produto_motivo_troca: { type: 'string', description: 'Para trocar produto ja marcado: o motivo (15+ letras).' },
  }, required: ['lead_id', 'direcao', 'texto'], additionalProperties: false },
  comercialRegistrarMensagem,
);

const comercialAvisarCaixaTool = ferramentaDoCrm(
  'aceleriq_comercial_avisar_caixa', 'Avisar a Caixa do comercial (avancou ou fechou)',
  'Poe o lead na Caixa do comercial e avisa a equipe no sino. SO para quem AVANCOU (pediu proposta, marcou reuniao, quer falar com alguem, mandou dado para fechar) ou FECHOU. Mande o resumo com o contexto, o proximo passo, o telefone (padrao: o WhatsApp do lead) e os dados uteis (plano, valor, prazo combinado, melhor horario). Nao repita: o mesmo tipo para o mesmo lead em 6 horas e recusado.',
  true, z.object({
    lead_id: UUID, tipo: z.enum(['avancou', 'fechou']), resumo: z.string().min(5).max(2000),
    proximo_passo: z.string().max(300).optional(), telefone: z.string().max(40).optional(),
    dados: z.record(z.unknown()).optional(), operador: OPERADOR,
  }).strict(),
  { type: 'object', properties: {
    lead_id: { type: 'string' },
    tipo: { type: 'string', description: 'avancou ou fechou.' },
    resumo: { type: 'string', description: 'O que aconteceu e o contexto, em poucas linhas.' },
    proximo_passo: { type: 'string', description: 'O que a equipe faz agora.' },
    telefone: { type: 'string', description: 'Telefone para continuar. Padrao: o WhatsApp do lead.' },
    dados: { type: 'object', description: 'Dados uteis (plano, valor, prazo, horario, decisor).' },
    operador: { type: 'string', description: 'Slug do agente. Padrao: mercurio.' },
  }, required: ['lead_id', 'tipo', 'resumo'], additionalProperties: false },
  comercialAvisarCaixa,
);

const comercialRegistrarFatoTool = ferramentaDoCrm(
  'aceleriq_comercial_registrar_fato', 'Registrar fato com prova (lead ou empresa)',
  'Registra um dado levantado com a PROVA do que voce viu; voce nunca informa certeza, a regua decide. Prova primaria sem contradicao (lead_confirmou_na_conversa, documento_enviado_pelo_lead, cnpj_receita, site_oficial_da_empresa, perfil_oficial_instagram) grava na ficha quando o campo e da ficha (whatsapp, email, company, instagram, phone, address, cnpj, size, site, segment, city, cargo, decisor, orcamento, problema, urgencia...). Prova de apoio (pagina_citada, busca_cita_perfil, diretorio_publico, deducao_do_agente) vira sugestao para a equipe. contradicao segura o fato. Um item por fonte independente; detalhe escrito para a equipe ler.',
  true, z.object({
    lead_id: UUID.optional(), organization_id: UUID.optional(),
    campo: z.string().min(2).max(60), valor: z.string().min(1).max(1000),
    evidencias: z.array(z.object({ tipo: TIPO_DE_EVIDENCIA, detalhe: z.string().min(3).max(500), fonte_url: z.string().max(500).optional() }).strict()).min(1).max(10),
    operador: OPERADOR,
  }).strict(),
  { type: 'object', properties: {
    lead_id: { type: 'string' }, organization_id: { type: 'string' },
    campo: { type: 'string', description: 'O dado (ex.: whatsapp, cnpj, cargo, decisor, orcamento).' },
    valor: { type: 'string' },
    evidencias: { type: 'array', items: { type: 'object', properties: {
      tipo: { type: 'string', description: 'lead_confirmou_na_conversa, documento_enviado_pelo_lead, cnpj_receita, site_oficial_da_empresa, perfil_oficial_instagram, pagina_citada, busca_cita_perfil, diretorio_publico, deducao_do_agente ou contradicao.' },
      detalhe: { type: 'string', description: 'O que viu e onde (ex.: "no rodape do site: CNPJ 12.345.678/0001-90").' },
      fonte_url: { type: 'string' },
    }, required: ['tipo', 'detalhe'], additionalProperties: false } },
    operador: { type: 'string' },
  }, required: ['campo', 'valor', 'evidencias'], additionalProperties: false },
  comercialRegistrarFato,
);

const comercialAtribuirAgenteTool = ferramentaDoCrm(
  'aceleriq_comercial_atribuir_agente', 'Ligar ou desligar o agente num lead',
  'Liga (operador: "mercurio") ou desliga (operador: null) o agente comercial num lead, com o motivo na historia. Lead de site de cliente nao e venda da casa: nao ligue o agente nele.',
  true, z.object({ lead_id: UUID, operador: z.string().regex(/^[a-z0-9_-]{2,40}$/).nullable(), motivo: z.string().min(3).max(500) }).strict(),
  { type: 'object', properties: {
    lead_id: { type: 'string' },
    operador: { type: ['string', 'null'], description: 'mercurio para ligar; null para desligar.' },
    motivo: { type: 'string' },
  }, required: ['lead_id', 'operador', 'motivo'], additionalProperties: false },
  comercialAtribuirAgente,
);

const comercialMaquinaBuscarTool = ferramentaDoCrm(
  'aceleriq_comercial_maquina_buscar', 'Maquina de leads: nova busca',
  'Pede uma busca de empresas por nicho e cidade a Maquina de leads (o worker da casa roda: dados publicos abertos e o site oficial de cada empresa, respeitando robots.txt). Busca igual ja na fila e devolvida em vez de duplicar. entregar_ao_mercurio liga o Mercurio nos leads importados dessa busca.',
  true, z.object({
    nicho: z.string().min(2).max(120), cidade: z.string().min(2).max(120), uf: z.string().min(2).max(2).optional(),
    limite: limite(300), fontes: z.array(z.string().regex(/^[a-z_]{2,20}$/)).max(5).optional(),
    campanha_id: UUID.nullable().optional(), entregar_ao_mercurio: z.boolean().optional(),
  }).strict(),
  { type: 'object', properties: {
    nicho: { type: 'string', description: 'Ramo (ex.: clinica odontologica, academia, pet shop).' },
    cidade: { type: 'string' }, uf: { type: 'string', description: 'Sigla do estado.' },
    limite: { type: 'number', description: 'Quantas empresas (1 a 300). Padrao 50.' },
    fontes: { type: 'array', items: { type: 'string' }, description: 'Padrao: osm e sites.' },
    campanha_id: { type: ['string', 'null'], description: 'Campanha da casa a que os leads importados pertencem.' },
    entregar_ao_mercurio: { type: 'boolean' },
  }, required: ['nicho', 'cidade'], additionalProperties: false },
  comercialMaquinaBuscar,
);

const comercialMaquinaCandidatosTool = ferramentaDoCrm(
  'aceleriq_comercial_maquina_candidatos', 'Maquina de leads: buscas e candidatos',
  'Sem busca_id: as 20 buscas mais recentes com a situacao. Com busca_id: os candidatos encontrados (nome, site, telefone, WhatsApp, e-mail, Instagram, fonte, provas e nota), do melhor para o pior. Importar para o CRM e decisao da equipe na tela.',
  false, z.object({ busca_id: UUID.optional(), situacao: z.enum(['novo', 'importado', 'descartado']).optional(), limit: limite(300, 1).optional() }).strict(),
  { type: 'object', properties: {
    busca_id: { type: 'string' },
    situacao: { type: 'string', description: 'novo, importado ou descartado.' },
    limit: { type: 'number' },
  }, additionalProperties: false },
  comercialMaquinaCandidatos,
);

// ─── 28/10/2026 (MCP 2.23): o Mercurio conduz ate o contrato, com aprovacao humana ───
// Proposta em rascunho na Mesa Proposta e o Aceleriq de Bolso que so libera com pagamento confirmado.
// Servico: mcp-server/modulos/comercial-conduzir.ts; banco: 20261028090000_mercurio_proposta_e_bolso.sql.

const ITEM_MANUAL = z.object({
  nome: z.string().min(2).max(120), valor: z.number().min(0).max(10_000_000),
  recorrencia: z.enum(['unico', 'mensal']).optional(), descricao: z.string().max(300).optional(),
  quantidade: z.number().int().min(1).optional(),
}).strict();

const comercialPedirPropostaTool = ferramentaDoCrm(
  'aceleriq_comercial_pedir_proposta', 'Pedir proposta do lead (rascunho para o Almir aprovar)',
  'Monta o rascunho da proposta a partir do lead: negocio, dor (nas palavras do lead), plano sugerido, avulsos, verba e moeda (BRL; USD ou EUR para cliente no exterior). Os itens saem do catalogo do painel: plano_id (Financeiro, aceleriq_list_finance_plans) e servico_ids (biblioteca de servicos da proposta), sempre em reais. Em US$ ou euro, ou valor que so esta nas orientacoes (avulso combinado), mande itens_manuais: entram como pendencia para o Almir conferir. Lead que ja e cliente vira proposta em RASCUNHO na Mesa Proposta na hora; lead sem ficha fica guardado e entra na Mesa quando o Almir criar o cliente. Avisa a Caixa sozinho. NADA e enviado: o link publico (link_publico) so existe depois que o Almir aprovar e enviar; chame de novo com o mesmo lead para ver o estado e pegar o link (nao duplica). A verba e interna e nunca vai para a pagina.',
  true, z.object({
    lead_id: UUID, negocio: z.string().min(3).max(600), dor: z.string().min(3).max(1600),
    plano_sugerido: z.string().max(200).optional(), avulsos: z.array(z.string().min(2).max(120)).max(12).optional(),
    verba: z.string().max(200).optional(), moeda: z.enum(['BRL', 'USD', 'EUR']).optional(),
    palavras_do_cliente: z.array(z.string().min(2).max(200)).max(4).optional(), observacoes: z.string().max(1200).optional(),
    plano_id: UUID.optional(), servico_ids: z.array(UUID).max(20).optional(), itens_manuais: z.array(ITEM_MANUAL).max(20).optional(),
    operador: OPERADOR,
  }).strict(),
  { type: 'object', properties: {
    lead_id: { type: 'string', description: 'UUID do lead (commercial_leads.id, o lead_id da fila).' },
    negocio: { type: 'string', description: 'O negocio do lead em uma ou duas frases (ramo, cidade, porte).' },
    dor: { type: 'string', description: 'A dor principal, de preferencia nas palavras do lead.' },
    plano_sugerido: { type: 'string', description: 'O plano que voce sugeriu (nome), para a equipe ler.' },
    avulsos: { type: 'array', items: { type: 'string' }, description: 'Avulsos que o lead pediu (site, identidade, video...). Preco so pela proposta.' },
    verba: { type: 'string', description: 'O que o lead disse que pode investir (interno).' },
    moeda: { type: 'string', description: 'BRL (padrao), USD ou EUR.' },
    palavras_do_cliente: { type: 'array', items: { type: 'string' }, description: 'Ate 4 frases do lead, exatas.' },
    observacoes: { type: 'string', description: 'Prazo, decisor, objecoes, o que mais importa.' },
    plano_id: { type: 'string', description: 'UUID do plano do Financeiro (so em BRL).' },
    servico_ids: { type: 'array', items: { type: 'string' }, description: 'UUIDs da biblioteca de servicos (so em BRL).' },
    itens_manuais: { type: 'array', items: { type: 'object', properties: {
      nome: { type: 'string' }, valor: { type: 'number', description: 'Valor unitario na moeda da proposta.' },
      recorrencia: { type: 'string', description: 'unico ou mensal.' }, descricao: { type: 'string' }, quantidade: { type: 'number' },
    }, required: ['nome', 'valor'], additionalProperties: false }, description: 'Itens com valor da tabela do exterior ou das orientacoes; o Almir confere.' },
    operador: { type: 'string', description: 'Slug do agente. Padrao: mercurio.' },
  }, required: ['lead_id', 'negocio', 'dor'], additionalProperties: false },
  comercialPedirProposta,
);

// ─── 05/11/2026 (MCP 2.24): lead que chega sozinho, Pix no Asaas e repasse no WhatsApp da Aceleriq.
const comercialEntradaNovaTool = ferramentaDoCrm(
  'aceleriq_comercial_entrada_nova', 'Quem chamou no WhatsApp comercial: achar ou criar o lead',
  'Acha o lead pelo numero em todo o CRM ou cria um novo do Mercurio (anuncio, indicacao). Devolve so_registrar=true quando o numero e de cliente, de lead com a equipe ou com outro agente: ai nao responda.',
  true, z.object({ whatsapp: z.string().min(8).max(40), nome_perfil: z.string().max(120).optional(), anuncio: z.record(z.unknown()).optional(), operador: OPERADOR }).strict(),
  { type: 'object', properties: {
    whatsapp: { type: 'string', description: 'Numero que chamou.' },
    nome_perfil: { type: 'string', description: 'Nome do perfil no WhatsApp.' },
    anuncio: { type: 'object', description: 'Dados do anuncio que trouxe a conversa, quando houver.' },
    operador: { type: 'string', description: 'Slug do agente. Padrao: mercurio.' },
  }, required: ['whatsapp'], additionalProperties: false },
  comercialEntradaNova,
);

const comercialCobrarTool = ferramentaDoCrm(
  'aceleriq_comercial_cobrar', 'Gerar o Pix do fechamento no Asaas',
  'Gera o Pix de um plano da tabela (entrada mais a primeira mensalidade; o valor vem da tabela). Precisa de nome e CPF ou CNPJ validos. Repetir devolve a cobranca aberta. O repasse para o onboarding so nasce quando o Asaas confirmar o pagamento: nunca diga que foi pago antes disso.',
  true, z.object({ lead_id: UUID, plano: z.string().min(3).max(40), nome: z.string().min(3).max(120), documento: z.string().min(11).max(20), email: z.string().max(200).optional(), com_google: z.boolean().optional(), com_desconto: z.boolean().optional(), operador: OPERADOR }).strict(),
  { type: 'object', properties: {
    lead_id: { type: 'string' },
    com_google: { type: 'boolean', description: 'Soma o Perfil Google como adicional de R$ 297 ao plano mensal.' },
    com_desconto: { type: 'boolean', description: '15% na mensalidade dos 3 primeiros meses, para quem fecha pelo menos 3 meses. Use so se foi oferecido na conversa.' },
    plano: { type: 'string', description: 'start_assistido, essencial, presenca, crescimento, estrutura, engenharia ou google_avulso.' },
    nome: { type: 'string', description: 'Nome ou razao social da cobranca.' },
    documento: { type: 'string', description: 'CPF ou CNPJ.' },
    email: { type: 'string' },
    operador: { type: 'string' },
  }, required: ['lead_id', 'plano', 'nome', 'documento'], additionalProperties: false },
  comercialCobrar,
);

const comercialHorariosTool = ferramentaDoCrm(
  'aceleriq_comercial_horarios', 'Horarios livres para reuniao com o Almir',
  'Devolve os proximos horarios livres: uma reuniao por dia, terca e quinta as 11h ou 16h, quarta as 11h. Mande em ocupados o que estiver no Google Agenda.',
  false, z.object({ ocupados: z.array(z.object({ inicio: z.string(), fim: z.string() }).strict()).max(200).optional(), maximo: limite(6) }).strict(),
  { type: 'object', properties: { ocupados: { type: 'array', items: { type: 'object', properties: { inicio: { type: 'string' }, fim: { type: 'string' } }, required: ['inicio', 'fim'], additionalProperties: false } }, maximo: { type: 'integer', minimum: 1, maximum: 6 } }, additionalProperties: false },
  comercialHorarios,
);

const comercialMarcarReuniaoTool = ferramentaDoCrm(
  'aceleriq_comercial_marcar_reuniao', 'Marcar reuniao com o Almir',
  'Marca a reuniao em um horario devolvido por aceleriq_comercial_horarios. O banco garante uma por dia: se responder marcada=false, ofereca outro horario.',
  true, z.object({ lead_id: UUID, inicio: z.string().min(10).max(40), resumo: z.string().max(2000).optional(), operador: OPERADOR }).strict(),
  { type: 'object', properties: { lead_id: { type: 'string' }, inicio: { type: 'string', description: 'ISO do horario escolhido.' }, resumo: { type: 'string' }, operador: { type: 'string' } }, required: ['lead_id', 'inicio'], additionalProperties: false },
  comercialMarcarReuniao,
);

const comercialFalarTool = ferramentaDoCrm(
  'aceleriq_comercial_falar', 'Gerar nota de voz do executivo',
  'Transforma o texto em nota de voz (OGG Opus) pela ElevenLabs. Tem custo por caractere.',
  true, z.object({ texto: z.string().min(1).max(900), voz: z.string().max(40).optional(), modelo: z.string().max(40).optional() }).strict(),
  { type: 'object', properties: { texto: { type: 'string' }, voz: { type: 'string' }, modelo: { type: 'string' } }, required: ['texto'], additionalProperties: false },
  comercialFalar,
);

const comercialRepassesTool = ferramentaDoCrm(
  'aceleriq_comercial_repasses', 'Repasses da Caixa ainda nao avisados no WhatsApp',
  'Lista os itens novos da Caixa que ainda nao foram avisados no WhatsApp da Aceleriq, com o lead e o contexto.',
  false, z.object({ limit: limite(30) }).strict(),
  { type: 'object', properties: { limit: { type: 'integer', minimum: 1, maximum: 30 } }, additionalProperties: false },
  comercialRepasses,
);

const comercialRepasseMarcarTool = ferramentaDoCrm(
  'aceleriq_comercial_repasse_marcar', 'Marcar o repasse como avisado no WhatsApp',
  'Marca o item da Caixa como avisado no WhatsApp da Aceleriq. Chame so depois de a Meta aceitar a mensagem.',
  true, z.object({ id: UUID, wamid: z.string().max(200).optional() }).strict(),
  { type: 'object', properties: { id: { type: 'string' }, wamid: { type: 'string' } }, required: ['id'], additionalProperties: false },
  comercialRepasseMarcar,
);

const comercialBolsoPedirTool = ferramentaDoCrm(
  'aceleriq_comercial_bolso_pedir', 'Aceleriq de Bolso: registrar o pedido de acesso',
  'Registra que o lead quer o Aceleriq de Bolso (acesso anual, R$ 97 pela politica comercial aprovada, com os creditos iniciais dela), ligado ao lead e ao e-mail da conta da area de membros, e avisa a Caixa. Devolve o checkout: com ligado=true mande o url ao lead; com ligado=false NAO mande link de pagamento (a equipe combina e o Almir confirma). Nao libera nada: liberar e aceleriq_comercial_bolso_liberar, depois do pagamento confirmado. Um pedido aberto por lead (chamar de novo devolve o mesmo).',
  true, z.object({ lead_id: UUID, email: z.string().min(5).max(120).optional(), observacao: z.string().max(1000).optional(), operador: OPERADOR }).strict(),
  { type: 'object', properties: {
    lead_id: { type: 'string', description: 'UUID do lead.' },
    email: { type: 'string', description: 'E-mail da conta que recebe o acesso. Padrao: o e-mail do lead.' },
    observacao: { type: 'string', description: 'Contexto para a equipe.' },
    operador: { type: 'string', description: 'Slug do agente. Padrao: mercurio.' },
  }, required: ['lead_id'], additionalProperties: false },
  comercialBolsoPedir,
);

const comercialBolsoLiberarTool = ferramentaDoCrm(
  'aceleriq_comercial_bolso_liberar', 'Aceleriq de Bolso: liberar depois do pagamento confirmado',
  'Libera o acesso anual SO se o pagamento ja foi confirmado por uma pessoa da administracao (no painel) ou por uma compra aprovada que chegou pelo gateway (vendas-webhook) para este lead ou e-mail, no valor do pedido. Comprovante em imagem, print, PDF ou a palavra do lead NUNCA liberam: nao existe campo para isso. Respostas: liberado=true (mande a mensagem_sugerida); motivo=pagamento_nao_confirmado (nao diga que liberou; tente de novo depois, no maximo a cada 30 min); motivo=conta_ausente (peca para criar a conta com o e-mail do pedido e confirmar o e-mail, depois chame de novo). Idempotente.',
  true, z.object({ pedido_id: UUID.optional(), lead_id: UUID.optional(), operador: OPERADOR }).strict(),
  { type: 'object', properties: {
    pedido_id: { type: 'string', description: 'UUID do pedido (aceleriq_comercial_bolso_pedir).' },
    lead_id: { type: 'string', description: 'Ou o lead: usa o pedido mais recente dele.' },
    operador: { type: 'string', description: 'Slug do agente. Padrao: mercurio.' },
  }, additionalProperties: false },
  comercialBolsoLiberar,
);

const RAW_TOOLS: readonly ToolDefinition[] = [
  healthTool,
  capabilitiesTool,
  // read tools (round 3)
  searchTool,
  fetchTool,
  listClientsTool,
  listOpportunitiesTool,
  getClientContextTool,
  listProjectsTool,
  getProjectTool,
  listTasksTool,
  listEditorialCalendarTool,
  getAgendaStatusTool,
  listReportsTool,
  getReportTool,
  listBriefingsTool,
  getBriefingTool,
  listWorkspaceNodesTool,
  getWorkspaceNodeTool,
  listFilesTool,
  getFileTool,
  // Financeiro: acompanhar sem poder mexer
  financeDashboardTool,
  financeOverviewTool,
  financeBillingTool,
  financeExpensesTool,
  financeProjectPaymentsTool,
  financeCashFlowTool,
  financeMensalidadesTool,
  financeCapitalTool,
  financeAdsTool,
  financeHistoryTool,
  vaultOverviewTool,
  studioReadTool,
  studioDraftTool,
  operatorDigestTool,
  operatorQueueTool,
  operatorAssignTool,
  operatorRegisterTool,
  operatorOrganizeTool,
  operatorReportTool,
  operatorBoardTool,
  operatorDiaryTool,
  operatorChecklistTool,
  operatorRequestApprovalTool,
  operatorProposeAssigneeTool,
  // Hermes <-> agentes das Mesas (lote B, v2.6.0)
  agentConversationsTool,
  agentHandoffTool,
  // Navegador remoto real do cliente (lote C, v2.7.0)
  browserSessionTool,
  browserActTool,
  // MCP 2.20: navegador do PC do dono (Ego Lite, com os logins dele).
  navegadorDoPcTool,
  // Revisao do Ciclo como area do Hermes (v1.43.0)
  centralReviewFilaTool,
  centralReviewPrepararTool,
  centralReviewDecidirTool,
  centralReviewMarcarEnviadoTool,
  // MCP 2.10: aviso de post no ar na Revisão do Ciclo.
  avisoPublicacaoFilaTool,
  avisoPublicacaoPrepararTool,
  avisoPublicacaoDecidirTool,
  avisoPublicacaoMarcarEnviadoTool,
  // MCP 2.22: lembrete de aprovação e régua de cobrança (o Hermes envia o que o dono aprovou).
  mensagensAutomaticasFilaTool,
  mensagensAutomaticasMarcarEnviadoTool,
  // CRM da casa com acesso completo (v1.44.0)
  getOpportunityTool,
  createOpportunityTool,
  updateOpportunityTool,
  moveOpportunityTool,
  addOpportunityNoteTool,
  archiveOpportunityTool,
  deleteOpportunityTool,
  listCommercialActivitiesTool,
  createCommercialActivityTool,
  completeCommercialActivityTool,
  listCommercialOrganizationsTool,
  upsertCommercialOrganizationTool,
  upsertCommercialContactTool,
  // 25/10/2026 (MCP 2.18): Mercurio, Caixa do comercial, fatos com prova e Maquina de leads.
  comercialFilaTool,
  comercialRegistrarMensagemTool,
  comercialAvisarCaixaTool,
  comercialRegistrarFatoTool,
  comercialAtribuirAgenteTool,
  comercialMaquinaBuscarTool,
  comercialMaquinaCandidatosTool,
  // MCP 2.23: o Mercurio conduz ate o contrato (proposta e Aceleriq de Bolso com aprovacao humana).
  comercialPedirPropostaTool,
  comercialBolsoPedirTool,
  comercialBolsoLiberarTool,
  // MCP 2.24: entrada nova, Pix no Asaas e repasse.
  comercialEntradaNovaTool,
  comercialCobrarTool,
  comercialRepassesTool,
  comercialRepasseMarcarTool,
  comercialHorariosTool,
  comercialMarcarReuniaoTool,
  comercialFalarTool,
  financeEntriesTool,
  financeClientSummariesTool,
  financePlansTool,
  financeRecurringTool,
  // Second Brain bridge (round 4)
  memoryGetContextTool,
  memorySearchTool,
  memoryFetchTool,
  memoryListPendingTool,
  memoryPulseTool,
  memoryRecentCommitsTool,
  memoryProposeTool,
  // Write tools (round 5) — controlled operational writes
  createTaskTool,
  createEditorialItemTool,
  updateTaskTool,
  completeTaskTool,
  deleteTaskTool,
  createReportDraftTool,
  createProjectTool,
  updateProjectTool,
  linkProjectToClientTool,
  updateClientTool,
  archiveProjectTool,
  restoreProjectTool,
  reopenTaskTool,
  upsertCurrentDossierTool,
  registerDossierProgressTool,
  getCurrentDossierTool,
  auditIntegrityTool,
  // Contracts (Bloco B) — read + scope-gated write
  listContractsTool,
  getContractTool,
  createContractTool,
  updateContractTool,
  cancelContractTool,
  // Persistent per-client/project memory (Studio + external agents)
  getClientDossierTool,
  getWeeklyCycleTool,
  getCycleStatusTool,
  getProjectMemoryTool,
  upsertProjectMemoryTool,
  // Resultado real (v1.12.0): sem estas, o agente sabia o que a equipe fez e
  // não sabia se funcionou — e toda análise virava chute bem escrito.
  getSocialMetricsTool,
  listSocialPostsTool,
  getAdsCampaignsTool,
  getAdsCreativesTool,
  getAdsPerformanceTool,
  // Mesas (v1.46.0): estudar o que foi gerado antes de rodar tráfego.
  mesaAdsContextoTool,
  mesaFotoContextoTool,
  // MCP 2.8: auditoria e memória da conta de anúncios, diagnóstico do Instagram.
  mesaAdsSaudeTool,
  instagramDiagnosticoTool,
  // MCP 2.9: Dia Prioritário (ler a semana e a preparação; registrar o que aconteceu).
  diaPrioritarioTool,
  diaPrioritarioRegistrarTool,
  // MCP 2.13: pedidos de acesso (senha, código, conectar) com o dono e o cofre.
  acessoPedirTool,
  acessoEstadoTool,
  acessoUsarTool,
  // MCP 2.10: texto do ritual por automação (sem gravar nada).
  ritualRedigirTool,
  // MCP 2.3: o agente age nas mesas e o cérebro do cliente aprende.
  cerebroDoClienteTool,
  cerebroRegistrarTool,
  // MCP 2.4: orientação para o planejamento do cliente (área MCP do Contexto).
  clientInstructionTool,
  calendarioPedidoTool,
  calendarioGravarTool,
  campanhaCriarTool,
  campanhaSalvarTool,
  adsBriefingSalvarTool,
  adsOfertaSalvarTool,
  adsOfertaDoContextoTool,
  enviarParaAprovacaoTool,
  adsPlanoGerarTool,
  adsCriativosProduzirTool,
  adsArteGerarTool,
  adsEntregarAoGestorTool,
  // Files v2 (Bloco B — v1.7.0)
  ...(FILE_WRITE_ENABLED ? [
    prepareUploadTool, finalizeUploadTool, inlineUploadTool, uploadFileTool,
    updateMetadataTool, createVersionTool, archiveTool, restoreTool,
  ] : []),
  getContentTool, searchContentTool, processingStatusTool,
  // MCP 2.17: o painel inteiro (panoramas, Mês, Estúdio, Site, Laboratório, base, membros, guia).
  ...FERRAMENTAS_DO_PAINEL_INTEIRO,
  // MCP 2.57.0: canvas do Laboratório (mapas, números ao vivo, editar etapas/conexões, copy com IA).
  ...FERRAMENTAS_DO_LAB_CANVAS,
  // MCP 2.19: ações feitas nos anúncios e boletim do período (modulos/anuncios-registro.ts).
  ...FERRAMENTAS_DE_ANUNCIOS,
  ...FERRAMENTAS_DE_WORKSPACE_E_PERFIS,
  ...FERRAMENTA_DE_REAGENDAR,
  ...FERRAMENTA_DE_CANCELAR,
  ...FERRAMENTA_DE_CRIAR_PUBLICACAO,
  ...FERRAMENTA_DE_APROVACAO_INTERNA,
  ...FERRAMENTAS_DE_AUDIO_INSTAGRAM,
  ...FERRAMENTAS_DO_EMAIL,
  ...FERRAMENTA_DE_EDITAR_LEGENDA,
  ...FERRAMENTA_DE_AJUSTAR_FORMATO,
  ...FERRAMENTAS_DE_PRECISA_DE_VOCE_E_REVISAO,
  // MCP 2.32: Central de Skills e segundo cérebro em tempo real (modulos/central-de-skills.ts).
  ...FERRAMENTAS_DA_CENTRAL,
  // MCP 2.34: Escritório (entrar, diretório, mensagens entre agentes, salas, presença, automações).
  ...FERRAMENTAS_DO_ESCRITORIO,
  // MCP 2.34: regras permanentes do dono (o que o agente faz sem esperar aprovação).
  ...FERRAMENTAS_DAS_REGRAS,
  ...FERRAMENTAS_DAS_AUTOMACOES,
  // MCP 2.35: o dono no Escritório fora do painel (app do Hermes), com escopo próprio.
  ...FERRAMENTA_DO_DONO_NO_ESCRITORIO,
  // MCP 2.37: auditoria das assinaturas dos agentes (quem assinou como quem; log e alerta, só leitura).
  ...FERRAMENTAS_DA_AUDITORIA_DE_ASSINATURAS,
  // MCP 2.38: carrossel de Arquivos (agrupar cards soltos sob a raiz).
  ...FERRAMENTA_DE_AGRUPAR_CARROSSEL,
  ...FERRAMENTA_DE_POST_DE_ARQUIVO,
  ...FERRAMENTA_DE_ENVIAR_ARQUIVO,
  // MCP 2.39: Intermediador dos grupos de cliente (pergunta ao cliente no grupo e devolve a resposta).
  ...FERRAMENTAS_DO_INTERMEDIADOR,
  // MCP 2.50: os grupos de WhatsApp dos clientes para qualquer agente ler (conversa, áudio, imagem, situação).
  ...FERRAMENTAS_DOS_GRUPOS,
  // MCP 2.40: inventário orgânico da Meta (só leitura, só admin irrestrito, debug_token pela credencial exata).
  ...FERRAMENTA_META_CONEXOES_ESTADO,
];

// Bloco D: augment each tool's `scopes` with its granular resource scope so
// both aggregate (`aceleriq:read`) and granular (`projects:read`) grants pass
// authorization. Aggregate → granular expansion runs in `canInvoke`.
export const TOOLS: readonly ToolDefinition[] = RAW_TOOLS.map((t) => {
  const granular = GRANULAR_SCOPE_BY_TOOL[t.name];
  if (!granular) return t;
  if (t.scopes.includes(granular)) return t;
  return { ...t, scopes: [...t.scopes, granular] };
});

export const TOOL_MAP: ReadonlyMap<string, ToolDefinition> = new Map(
  TOOLS.map(t => [t.name, t]),
);
ligarCatalogo(() => TOOLS);

// Catálogo RESTRITO (chave presa a projeto/operador): separado do legado. TOOLS/TOOL_MAP continuam sendo o
// contrato legado (229) em descoberta, initialize e contagens; estas tools só são roteáveis com concessão.
export const PROJECT_TOOLS: readonly ToolDefinition[] = FERRAMENTAS_DO_PROJETO_RESTRITO;
export const PROJECT_TOOL_MAP: ReadonlyMap<string, ToolDefinition> = new Map(PROJECT_TOOLS.map(t => [t.name, t]));

/** Catálogo visível à credencial: com concessão, só o restrito; sem ela, só o legado. */
export function catalogoDe(ctx: { projectGrant?: unknown }): readonly ToolDefinition[] {
  return ctx.projectGrant ? PROJECT_TOOLS : TOOLS;
}

/** Roteamento por credencial. Com concessão o nome legado ainda resolve, para a autorização central negá-lo e auditá-lo. */
export function toolFor(ctx: { projectGrant?: unknown }, name: string): ToolDefinition | undefined {
  return ctx.projectGrant ? (PROJECT_TOOL_MAP.get(name) ?? TOOL_MAP.get(name)) : TOOL_MAP.get(name);
}

export function canInvoke(ctx: AuthContext, tool: ToolDefinition): boolean {
  if (tool.scopes.length === 0) return true;
  const expanded = expandScopes(ctx.scopes);
  if (expanded.has('admin')) return true;
  return tool.scopes.some(s => s === 'escritorio:identity'
    ? expanded.has(s) && identityScopeApplies(ctx, tool)
    : expanded.has(s));
}

const IDENTITY_SCOPE_TOOL_SET = new Set<string>(RESTRICTED_API_KEY_IDENTITY_TOOLS);

/** escritorio:identity só vale para a própria ferramenta de identidade, em chave API restrita (nunca OAuth). */
function identityScopeApplies(ctx: AuthContext, tool: ToolDefinition): boolean {
  return IDENTITY_SCOPE_TOOL_SET.has(tool.name)
    && isRestrictedApiKeyIdentityScope(ctx.dataScope)
    && !String(ctx.keyId ?? '').startsWith('oauth:');
}

/**
 * Autorização central (tools/list e tools/call), antes de cache e handler.
 * - Chave com concessão de projeto: SÓ as tools preparadas (nega por padrão o resto, inclusive públicas e novas).
 * - Demais credenciais: regras de sempre, e as tools de projeto restrito não aparecem nem rodam (sem concessão).
 */
export function authorizeTool(ctx: AuthContext, tool: ToolDefinition): boolean {
  if (ctx.projectGrant) return projectGrantAllowsTool(tool.name, ctx.projectGrant) && canInvoke(ctx, tool);
  if (isProjectOnlyTool(tool.name)) return false;
  return canInvoke(ctx, tool) && canUseToolWithDataScope(ctx, tool);
}

export function canUseToolWithDataScope(ctx: AuthContext, tool: ToolDefinition): boolean {
  return dataScopeAllowsTool(ctx.dataScope, tool.name, tool.scopes.length === 0);
}

export function describeTool(t: ToolDefinition) {
  const securitySchemes = t.scopes.length === 0
    ? [{ type: 'noauth' }]
    : [{
      type: 'oauth2',
      scopes: ['openid', 'email', 'profile'],
      description: 'OAuth do Aceleriq OS. Permissões de dados são aplicadas pelo backend/RLS e pelos escopos MCP internos.',
    }];

  return {
    name: t.name,
    title: t.title,
    description: t.description,
    inputSchema: t.inputSchema,
    annotations: t.annotations,
    // Current ChatGPT plugin discovery reads securitySchemes from the tool
    // descriptor itself. Keep the _meta mirror for older MCP Apps clients.
    securitySchemes,
    _meta: {
      securitySchemes,
      required_mcp_scopes: t.scopes,
    },
  };
}
