import { memo, useState, useEffect, useMemo, useRef, type DragEvent, type MouseEvent as EventoDeMouse, type PointerEvent as EventoDePonteiro } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useTasks, useTeamMembers, useProjects } from "@/hooks/useSupabaseData";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { notifyOpsMilestone, notifyOpsUpdate } from "@/lib/opsSync";
import { notifyOpsTaskUpdated } from "@/lib/opsTaskSync";
import { excluirTarefa } from "@/lib/taskDelete";
import { coincideComODia, diaNaOperacao, ehCaptacao, nomeDoDia } from "@/lib/diaPrioritario";
import { useDiasPrioritarios } from "@/lib/diaPrioritarioApi";
import { notifyUser } from "@/lib/notifyHelpers";
import { sendTaskAttachmentsToApproval } from "@/lib/reviewToApproval";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Plus, X, Paperclip, CalendarIcon, Trash2, MoreVertical, ArrowRight, SlidersHorizontal, Archive } from "lucide-react";
import ConfirmModal from "@/components/ui/ConfirmModal";
import { useQueryClient, useQuery } from "@tanstack/react-query";
import CreateTaskModal from "@/components/admin/CreateTaskModal";
import TaskDetailDrawer from "@/components/admin/TaskDetailDrawer";
import { toast } from "sonner";
import { MenuDeContexto, type ItemDeMenu } from "@/components/ui/menu-de-contexto";
import { JanelaDoMotivo, useArquivoDeTarefas, type PedidoDeMotivo } from "@/components/execucao/ArquivoDeTarefas";
import { useCelular } from "@/hooks/useCelular";
import { useArrastoPorToque } from "@/hooks/useArrastoPorToque";
import { format } from "date-fns";
import { cn } from "@/lib/utils";
import {
  requestIdFromTaskSource,
  syncClientRequestStatusForTask,
} from "@/lib/requestTaskWorkflow";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  canonicalTaskStatus,
  isEditorialTask,
} from "@/lib/taskWorkstreams";
import {
  TASK_DELIVERY_TYPE_LABELS,
  TASK_DELIVERY_TYPE_OPTIONS,
  type TaskDeliveryType,
} from "@/lib/taskDeliveryTypes";
import {
  AreaDeTrabalho,
  Carregando,
  EstadoVazio,
  Etapas,
  RegiaoRolavel,
  botao,
  campo,
  etiqueta,
  foco,
  juntar,
  texto,
  useEstadoDaTela,
  lerEstadoDaTela,
  gravarEstadoDaTela,
} from "@/components/sistema";
import { PageHeader, StatTrio } from "@/components/ds";

const columns = [
  { id: "backlog", title: "Backlog", dotColor: "bg-muted-foreground" },
  { id: "doing", title: "Em Andamento", dotColor: "bg-info" },
  { id: "review", title: "Revisão", dotColor: "bg-warning" },
  { id: "done", title: "Concluído", dotColor: "bg-success" },
];

/** Traço de 4 px no topo da coluna (referência de quadro): a cor é a etapa. */
const tracoDaColuna: Record<string, string> = {
  backlog: "bg-foreground/15",
  doing: "bg-foreground",
  review: "bg-amber-400",
  done: "bg-primary",
};

/** Seta dos seletores nativos (o campo perde a seta do navegador com appearance-none). */

const SETA_DO_SELETOR = {
  backgroundImage: "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='14' height='14' viewBox='0 0 24 24' fill='none' stroke='%238b9199' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E\")",
  backgroundPosition: "right 10px center",
} as const;

const priorityDotColors: Record<string, string> = {
  urgent: "bg-destructive",
  high: "bg-warning",
  medium: "bg-muted-foreground",
  low: "bg-border",
};

/**
 * Fundo do cartão no computador (polimento v4, 15/11/2026; referência de
 * quadro em pastel): a prioridade é a cor do cartão inteiro, sem selo.
 * Urgente rosa, alta âmbar, média branco, baixa cinza.
 */
const priorityCard: Record<string, string> = {
  urgent: "bg-rose-500/[0.16] dark:bg-rose-500/25",
  high: "bg-amber-400/25 dark:bg-amber-400/20",
  medium: "bg-card shadow-card",
  low: "bg-foreground/[0.06]",
};


const priorityLabels: Record<string, string> = {
  urgent: "Urgente",
  high: "Alta",
  medium: "Média",
  low: "Baixa",
};

const PRIORITY_RANK: Record<string, number> = { urgent: 0, high: 1, medium: 2, low: 3 };

const statusLabels: Record<string, string> = {
  backlog: "Backlog",
  doing: "Em Andamento",
  review: "Revisão",
  done: "Concluído",
};

interface KanbanProjectOption {
  id: string;
  name: string;
  client_id: string;
  client?: {
    full_name?: string | null;
    company_name?: string | null;
  } | null;
}

/** Filtros lembrados ao sair e voltar (docs/design/SISTEMA.md, "Estado que não se perde"). */
interface FiltrosGuardados {
  cliente: string;
  projeto: string;
  area: string;
  tipo: string;
  responsavel: string;
  prioridade: string;
  de: string;
  ate: string;
  ordem: string;
}
const ORDENS = ["manual", "title_asc", "title_desc", "due_asc", "due_desc", "priority"];
const filtrosValidos = (v: unknown) => !!v && typeof v === "object" && typeof (v as FiltrosGuardados).cliente === "string";
const dataGuardada = (iso?: string) => {
  if (!iso) return undefined;
  const d = new Date(iso);
  return isNaN(d.getTime()) ? undefined : d;
};

function taskDeliveryTypeLabel(task: {
  delivery_type?: string | null;
}): string | null {
  const deliveryType = task.delivery_type as TaskDeliveryType | null;
  if (!deliveryType || deliveryType === "unspecified") return null;
  return TASK_DELIVERY_TYPE_LABELS[deliveryType] || null;
}

/** Ações do cartão: sempre as do desenho mais recente da página, com identidade fixa. */
type AcoesDoCartao = {
  comecarArrasto: (taskId: string) => void;
  terminarArrasto: () => void;
  passarPorCima: (e: DragEvent<HTMLElement>, taskId: string) => void;
  soltar: (e: DragEvent<HTMLElement>, taskId: string, colId: string) => void;
  abrir: (task: any) => void;
  menu: (e: EventoDeMouse<HTMLElement>, task: any) => void;
  mover: (task: any, colId: string) => void;
  excluir: (task: any) => void;
  /** 16/12/2026: abre a janela do motivo; só grava no clique em "Arquivar" (RPC archive_task). */
  arquivar: (task: any) => void;
  /** Toque/caneta: segurar ~300 ms pega o cartão (useArrastoPorToque). */
  tocar: (e: EventoDePonteiro<HTMLElement>, taskId: string) => void;
  /** Um toque está esperando ou arrastando: o arrasto nativo fica de fora. */
  toqueEmAndamento: () => boolean;
};

function formatDate(d: string) {
  if (!d) return "";
  return new Date(d).toLocaleDateString("pt-BR", { day: "2-digit", month: "short" });
}

/**
 * O cartão da tarefa: o MESMO nos dois layouts (colunas no computador e
 * uma coluna por vez no celular). Arrastar, botão direito, teclado e o
 * menu de três pontos moram aqui, num lugar só.
 *
 * Com memo e props simples (EX-09, 30/09): ao arrastar, só os cartões cuja
 * linha de destino aparece ou some redesenham. Antes, cada troca da posição
 * sob o mouse redesenhava todos os cartões da página.
 */
const CartaoDaTarefa = memo(function CartaoDaTarefa({
  task,
  colId,
  isClient,
  draggable,
  arrastado,
  linhaEmCima,
  linhaEmBaixo,
  anexos,
  editorial,
  acoes,
  diaPrioritario = null,
  compacto = false,
  podeArquivar = false,
}: {
  task: any;
  colId: string;
  isClient: boolean;
  draggable: boolean;
  arrastado: boolean;
  linhaEmCima: boolean;
  linhaEmBaixo: boolean;
  anexos: number;
  editorial: boolean;
  acoes: AcoesDoCartao;
  /** 12/10/2026: o Dia Prioritário do cliente da tarefa (só para a equipe), para a captação mostrar se cai nele. */
  diaPrioritario?: number | null;
  /** 16/10/2026: celular (< 768 px) — título, uma linha de apoio e no máximo um selo. */
  compacto?: boolean;
  /** 16/12/2026: admin com a migration 20261216120000 no banco vê "Arquivar tarefa" no menu. */
  podeArquivar?: boolean;
}) {
  // Captação ou gravação com data: diz se cai no Dia Prioritário (preferência, nunca trava).
  const noDia = !isClient && task.due_date && ehCaptacao(task) ? coincideComODia(task.due_date, diaPrioritario) : null;
  const podeArrastar = draggable;
  // 16/10/2026: o menu de três pontos é o mesmo nos dois desenhos do cartão.
  const menuDeAcoes = !isClient ? (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          onClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => event.stopPropagation()}
          className={juntar(botao.icone, "ml-1 h-7 w-7")}
          aria-label={`Ações da tarefa ${task.title}`}
          title="Ações da tarefa"
        >
          <MoreVertical className="h-4 w-4" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="w-48 p-1"
        onClick={(event) => event.stopPropagation()}
      >
        <p className={juntar(texto.rotulo, "px-2 py-1.5")}>Mover para</p>
        {columns
          .filter(
            (column) =>
              column.id !== canonicalTaskStatus(task.status),
          )
          .map((column) => (
            <button
              key={column.id}
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                acoes.mover(task, column.id);
              }}
              className={juntar("flex w-full items-center rounded px-2 py-2 text-left text-[13px] text-foreground hover:bg-muted", foco)}
            >
              <span className={`mr-2 h-1.5 w-1.5 rounded-full ${column.dotColor}`} aria-hidden="true" />
              {column.title}
              <ArrowRight className="ml-auto h-3 w-3 text-muted-foreground" aria-hidden="true" />
            </button>
          ))}
        {podeArquivar && (
          <>
            <div className="my-1 border-t border-border" />
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                acoes.arquivar(task);
              }}
              className={juntar("flex w-full items-center rounded px-2 py-2 text-left text-[13px] text-foreground hover:bg-muted", foco)}
            >
              <Archive className="mr-2 h-3.5 w-3.5" aria-hidden="true" />
              Arquivar tarefa…
            </button>
          </>
        )}
        {!requestIdFromTaskSource(task.source) && (
          <>
            <div className="my-1 border-t border-border" />
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                acoes.excluir(task);
              }}
              className={juntar("flex w-full items-center rounded px-2 py-2 text-left text-[13px] text-destructive hover:bg-destructive/10", foco)}
            >
              <Trash2 className="mr-2 h-3.5 w-3.5" aria-hidden="true" />
              Excluir
            </button>
          </>
        )}
      </PopoverContent>
    </Popover>
  ) : null;
  // 16/10/2026 (celular): um selo só — bloqueada vence o tipo de entrega. Etapa,
  // Dia Prioritário, anexos e responsável ficam no detalhe (toque no cartão).
  const tipoDeEntrega = compacto ? taskDeliveryTypeLabel(task) || (editorial ? "Design e conteúdo" : null) : null;
  const seloDoCelular = !compacto
    ? null
    : task.status === "blocked"
      ? { rotulo: "Bloqueada", cor: "bg-warning-soft text-warning" }
      : tipoDeEntrega
        ? { rotulo: tipoDeEntrega, cor: "bg-info-soft text-info" }
        : null;
  const etapaDoCartao = Math.max(1, columns.findIndex((c) => c.id === colId) + 1);
  const apoioDoCelular = compacto
    ? [task.project?.name, task.due_date ? formatDate(task.due_date) : ""].filter(Boolean).join(" · ")
    : "";
  return (
      <div className="relative" data-cartao-da-tarefa={task.id}>
        {linhaEmCima && <div className="mb-1 h-0.5 rounded-full bg-primary" />}
        <div
          role="button"
          tabIndex={0}
          aria-label={`Abrir tarefa ${task.title}`}
          draggable={draggable}
          onPointerDown={podeArrastar ? (e) => acoes.tocar(e, task.id) : undefined}
          onDragStart={podeArrastar ? (e) => {
            e.stopPropagation();
            // No toque quem arrasta é o Pointer Events (o arrasto nativo do
            // iPad/Android brigaria com ele).
            if (acoes.toqueEmAndamento()) {
              e.preventDefault();
              return;
            }
            // O Firefox só começa o arrasto com algum dado no dataTransfer.
            if (e.dataTransfer) {
              e.dataTransfer.effectAllowed = "move";
              try { e.dataTransfer.setData("text/plain", task.id); } catch { /* navegador sem setData */ }
            }
            acoes.comecarArrasto(task.id);
          } : undefined}
          onDragEnd={isClient ? undefined : acoes.terminarArrasto}
          onDragOver={isClient ? undefined : (e) => acoes.passarPorCima(e, task.id)}
          onDragLeave={isClient ? undefined : (e) => {
            e.stopPropagation();
          }}
          onDrop={isClient ? undefined : (e) => acoes.soltar(e, task.id, colId)}
          onClick={() => acoes.abrir(task)}
          onContextMenu={(e) => acoes.menu(e, task)}
          onKeyDown={(event) => {
            if (event.target !== event.currentTarget) return;
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              acoes.abrir(task);
            }
          }}
          className={cn(
            "border transition-colors hover:border-foreground/25",
            compacto ? "rounded-md border-border bg-card shadow-card" : cn("rounded-md border-transparent", priorityCard[task.priority] || "bg-card shadow-card"),
            podeArrastar ? "cursor-grab select-none [-webkit-touch-callout:none] active:cursor-grabbing" : "cursor-pointer",
            arrastado && "opacity-40",
            foco,
          )}
        >
          {compacto ? (
            // 16/10/2026 (celular): cartão enxuto, texto quebra em vez de vazar.
            <div className="flex min-w-0 items-start p-4">
              <span aria-hidden="true" className={juntar("mr-3 mt-1.5 h-2 w-2 shrink-0 rounded-full", priorityDotColors[task.priority] || "bg-border")} />
              <div className="min-w-0 flex-1">
                <p className="break-words text-[15px] font-semibold leading-5 tracking-[-0.01em] text-foreground">{task.title}</p>
                {apoioDoCelular && <p className={juntar(texto.auxiliar, "mt-1 truncate tabular-nums")}>{apoioDoCelular}</p>}
                {seloDoCelular && (
                  <span className={juntar(etiqueta, "mt-2.5 h-[22px] max-w-full", seloDoCelular.cor)}>
                    <span className="truncate">{seloDoCelular.rotulo}</span>
                  </span>
                )}
              </div>
              {menuDeAcoes && <div className="-mr-1 -mt-1 flex shrink-0 items-center">{menuDeAcoes}</div>}
            </div>
          ) : (
          <div className="p-4 pb-3.5">
            {/* Passada estrutural (15/11/2026, referência de quadro): título e "…" em cima, a etapa em traços, e no pé a pessoa com o prazo. Sem pessoa, só o prazo. */}
            <div className="flex min-w-0 items-start">
              <div className="min-w-0 flex-1">
                {(task.priority === "urgent" || task.priority === "high") ? (
                  <p className="mb-1 flex items-center text-[11px] font-semibold leading-4 text-foreground/80" title={`Prioridade: ${priorityLabels[task.priority]}`}>
                    <span aria-hidden="true" className={juntar("mr-1.5 h-1.5 w-1.5 shrink-0 rounded-full", priorityDotColors[task.priority])} />
                    <span className="sr-only">Prioridade: </span>{priorityLabels[task.priority]}
                  </p>
                ) : priorityLabels[task.priority] ? <span className="sr-only">Prioridade: {priorityLabels[task.priority]}</span> : null}
                <p className="line-clamp-3 text-[13px] font-semibold leading-[18px] tracking-[-0.01em] text-foreground desk:text-[14px] desk:leading-5">{task.title}</p>
                {task.project?.name && <p className="mt-0.5 truncate text-[12px] leading-4 text-foreground/60">{task.project.name}</p>}
              </div>
              {menuDeAcoes && <div className="-mr-1.5 -mt-1 flex shrink-0 items-center">{menuDeAcoes}</div>}
            </div>
            {/* A etapa em traços: um por coluna do quadro, cheios até a coluna atual. */}
            <div className="mt-3 flex items-center" role="img" aria-label={`Etapa ${etapaDoCartao} de ${columns.length}`}>
              {columns.map((c, i) => (
                <span key={c.id} className={juntar("mr-1 h-[3px] w-7 rounded-full", i < etapaDoCartao ? "bg-foreground" : "bg-foreground/15")} />
              ))}
            </div>
            {(taskDeliveryTypeLabel(task) || editorial || task.status === "blocked" || task.milestone?.title) && (
              <div className="mt-3 flex flex-wrap">
                {taskDeliveryTypeLabel(task) ? (
                  <span className={juntar(etiqueta, "mb-1 mr-1 bg-card text-foreground")}>
                    {taskDeliveryTypeLabel(task)}
                  </span>
                ) : editorial && (
                  <span className={juntar(etiqueta, "mb-1 mr-1 bg-card text-foreground")}>
                    Design e conteúdo
                  </span>
                )}
                {task.status === "blocked" && (
                  <span className={juntar(etiqueta, "mb-1 mr-1 bg-warning-soft text-warning")}>
                    Bloqueada
                  </span>
                )}
                {task.milestone?.title && (
                  <span className={juntar(etiqueta, "mb-1 mr-1 max-w-full truncate bg-card text-foreground/80")}>
                    {task.milestone.title}
                  </span>
                )}
              </div>
            )}
            {noDia !== null && (
              <span
                className={juntar(etiqueta, "mt-1.5 inline-block", noDia ? "bg-accent-solid text-on-accent" : "bg-card text-muted-foreground")}
                title="O Dia Prioritário é a preferência para captações, não uma trava do calendário."
                data-captacao-no-dia={noDia ? "sim" : "nao"}
              >
                {noDia ? "No Dia Prioritário" : `Dia Prioritário: ${nomeDoDia(diaPrioritario)}`}
              </span>
            )}
            {(task.assignee?.full_name || task.due_date || anexos > 0) && (
              <div className="mt-3.5 flex min-w-0 items-center">
                {task.assignee?.full_name ? (
                  <>
                    <Avatar className="h-8 w-8 shrink-0" title={task.assignee.full_name}>
                      <AvatarFallback className="bg-foreground text-[11px] font-semibold text-background">
                        {task.assignee.full_name.split(" ").map((n: string) => n[0]).join("").slice(0, 2)}
                      </AvatarFallback>
                    </Avatar>
                    <span className="ml-2.5 min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-medium leading-4 text-foreground">{task.assignee.full_name.split(" ").slice(0, 2).join(" ")}</span>
                      {task.due_date && <span className="mt-0.5 block text-[11px] tabular-nums leading-4 text-foreground/60">{formatDate(task.due_date)}</span>}
                    </span>
                  </>
                ) : (
                  <span className="flex min-w-0 flex-1 items-center">
                    {task.due_date && (
                      <span className="inline-flex h-6 shrink-0 items-center rounded-full border border-foreground/15 px-2 text-[11px] font-medium tabular-nums text-foreground/80">
                        <CalendarIcon className="mr-1 h-3 w-3" aria-hidden="true" />
                        {formatDate(task.due_date)}
                      </span>
                    )}
                  </span>
                )}
                {anexos > 0 && (
                  <span className="ml-2 flex shrink-0 items-center text-[12px] tabular-nums text-foreground/60" aria-label={`${anexos} anexos`}>
                    <Paperclip className="mr-0.5 h-3 w-3" aria-hidden="true" />
                    {anexos}
                  </span>
                )}
              </div>
            )}
          </div>
          )}
        </div>
        {linhaEmBaixo && <div className="mt-1 h-0.5 rounded-full bg-primary" />}
      </div>
  );
});

export default function Kanban() {
  const { data: tasks, isLoading } = useTasks();
  const { data: teamMembers } = useTeamMembers();
  const { data: projects } = useProjects();
  const { profile } = useAuth();
  const [draggedTask, setDraggedTask] = useState<string | null>(null);
  const draggedTaskRef = useRef<string | null>(null);
  const suppressRealtimeUntilRef = useRef<number>(0);
  const dropInFlightRef = useRef(false);
  const [dropSaving, setDropSaving] = useState(false);
  // Coluna aberta no celular: lembrada ao sair e voltar.
  const [mobileTab, setMobileTab] = useEstadoDaTela("coluna", "backlog", {
    validar: (v) => columns.some((c) => c.id === v),
  });
  const queryClient = useQueryClient();
  const isMobile = useCelular();

  const isClient = profile?.role === "client";
  const navigate = useNavigate();
  /*
   * 16/12/2026 (arquivo de tarefas): a migration 20261216120000 pode não estar no banco.
   * Sem ela, o quadro segue como antes (nada é filtrado e "Arquivar" não aparece).
   * Arquivar é só de admin (o banco também recusa os outros) e só grava no clique em
   * "Arquivar" da JanelaDoMotivo, que invalida ["tasks"]: o quadro relê e o cartão sai.
   */
  const isAdmin = profile?.role === "admin";
  const { disponivel: arquivoNoBanco } = useArquivoDeTarefas();
  const podeArquivar = isAdmin && arquivoNoBanco;
  const [pedidoDeMotivo, setPedidoDeMotivo] = useState<PedidoDeMotivo | null>(null);
  const pedirArquivamento = (task: any) => {
    if (!podeArquivar || !task?.id || task.archived_at) return;
    setPedidoDeMotivo({ tipo: "arquivar", taskId: String(task.id), titulo: task.title });
  };
  // Execução > Trabalho > Arquivadas: guarda só a aba e a visão da tela (navegador), nada no banco.
  const abrirArquivadas = () => {
    gravarEstadoDaTela("execucao:aba:v2", "trabalho", "/execucao");
    gravarEstadoDaTela("execucao:visao:v2", "arquivadas", "/execucao");
    navigate("/execucao");
  };

  // ── Realtime subscription (Ops pull is server-side only) ────────────────
  useEffect(() => {
    // A rede de segurança é o refetchInterval de 15 s do useTasks. Um
    // setInterval de 30 s aqui invalidava ["tasks"] de novo e dobrava as
    // releituras da lista inteira (frente PERF-banco, B09).

    // Realtime: any change on tasks table refreshes the board instantly
    const channel = supabase
      .channel("kanban-tasks-realtime")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "tasks" },
        () => {
          if (Date.now() < suppressRealtimeUntilRef.current) return;
          queryClient.invalidateQueries({ queryKey: ["tasks"] });
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [queryClient]);

  // Fetch attachment counts per task
  const { data: attachmentCounts } = useQuery({
    queryKey: ["task-attachment-counts"],
    queryFn: async () => {
      const { data } = await supabase.from("task_attachments").select("task_id");
      const counts: Record<string, number> = {};
      (data || []).forEach((a: any) => { counts[a.task_id] = (counts[a.task_id] || 0) + 1; });
      return counts;
    },
  });

  // Modals & drawer
  const [createStatus, setCreateStatus] = useState<string | null>(null);
  const [detailTask, setDetailTask] = useState<any>(null);
  const [deleteTask, setDeleteTask] = useState<any>(null);

  // Um caminho só para excluir (guardas + limpeza + aviso ao Ops): o mesmo
  // da Timeline, do modal de edição e do detalhe da tarefa.
  const handleDeleteTask = async () => {
    if (!deleteTask) return;
    const r = await excluirTarefa(deleteTask);
    if (!r.ok) {
      toast.error(r.mensagem);
      setDeleteTask(null);
      return;
    }
    toast.success("Tarefa excluída");
    setDeleteTask(null);
    queryClient.invalidateQueries({ queryKey: ["tasks"] });
    queryClient.invalidateQueries({ queryKey: ["ciclo-situacao"] });
  };

  // Filters
  const [searchParams] = useSearchParams();
  const openedTaskParamRef = useRef<string | null>(null);
  // Link com filtro (?client, ?project, ?area, ?type) manda; sem ele, volta o
  // que a pessoa tinha escolhido da última vez.
  const [guardado] = useState<FiltrosGuardados | null>(() =>
    ["client", "project", "area", "type", "task"].some((k) => searchParams.get(k))
      ? null
      : lerEstadoDaTela<FiltrosGuardados | null>("filtros", null, filtrosValidos),
  );
  const [filterClient, setFilterClient] = useState(searchParams.get("client") || guardado?.cliente || "");
  const [filterProject, setFilterProject] = useState(searchParams.get("project") || guardado?.projeto || "");
  const [filterArea, setFilterArea] = useState(searchParams.get("area") || guardado?.area || "");
  const [filterDeliveryType, setFilterDeliveryType] = useState(
    searchParams.get("type") || guardado?.tipo || "",
  );
  const [filterAssignee, setFilterAssignee] = useState(guardado?.responsavel || "");
  const [filterPriority, setFilterPriority] = useState(guardado?.prioridade || "");
  const [filterDateFrom, setFilterDateFrom] = useState<Date | undefined>(dataGuardada(guardado?.de));
  const [filterDateTo, setFilterDateTo] = useState<Date | undefined>(dataGuardada(guardado?.ate));
  const [sortBy, setSortBy] = useState<"manual" | "title_asc" | "title_desc" | "due_asc" | "due_desc" | "priority">(
    guardado && ORDENS.indexOf(guardado.ordem) >= 0 ? (guardado.ordem as "manual") : "manual",
  );
  useEffect(() => {
    gravarEstadoDaTela<FiltrosGuardados>("filtros", {
      cliente: filterClient,
      projeto: filterProject,
      area: filterArea,
      tipo: filterDeliveryType,
      responsavel: filterAssignee,
      prioridade: filterPriority,
      de: filterDateFrom ? filterDateFrom.toISOString() : "",
      ate: filterDateTo ? filterDateTo.toISOString() : "",
      ordem: sortBy,
    });
  }, [filterClient, filterProject, filterArea, filterDeliveryType, filterAssignee, filterPriority, filterDateFrom, filterDateTo, sortBy]);

  useEffect(() => {
    const requestedTaskId = searchParams.get("task");
    if (!requestedTaskId) {
      openedTaskParamRef.current = null;
      return;
    }
    if (openedTaskParamRef.current === requestedTaskId || !tasks) {
      return;
    }

    const requestedTask = tasks.find(
      (task: any) => task.id === requestedTaskId,
    );
    if (!requestedTask) return;

    openedTaskParamRef.current = requestedTaskId;
    setFilterProject(requestedTask.project_id || "");
    setDetailTask(requestedTask);
  }, [searchParams, tasks]);

  const projectRows = useMemo(
    () => (projects || []) as KanbanProjectOption[],
    [projects],
  );
  const clientOptions = useMemo(
    () =>
      Array.from(
        new Map(
          projectRows.map((project) => [
            project.client_id,
            project.client?.company_name ||
              project.client?.full_name ||
              "Cliente",
          ]),
        ),
      )
        .map(([id, name]) => ({ id, name }))
        .sort((left, right) =>
          left.name.localeCompare(right.name, "pt-BR"),
        ),
    [projectRows],
  );
  const visibleProjectOptions = filterClient
    ? projectRows.filter((project) => project.client_id === filterClient)
    : projectRows;
  const projectClientById = useMemo(
    () => new Map(projectRows.map((project) => [project.id, project.client_id])),
    [projectRows],
  );
  // 12/10/2026: Dia Prioritário de cada cliente (só a equipe lê), para o selo das captações.
  const { data: diasPrioritarios } = useDiasPrioritarios(!isClient);
  const diaDoClientePorId = useMemo(
    () => new Map((diasPrioritarios || []).map((d) => [d.client_id, diaNaOperacao(d)])),
    [diasPrioritarios],
  );
  const hasFilters = filterClient || filterProject || filterArea || filterDeliveryType || filterAssignee || filterPriority || filterDateFrom || filterDateTo || sortBy !== "manual";
  const dragBlockedByFilters = Boolean(
    filterClient ||
      filterProject ||
      filterArea ||
      filterDeliveryType ||
      filterAssignee ||
      filterPriority ||
      filterDateFrom ||
      filterDateTo ||
      sortBy !== "manual",
  );
  const designMemberIds = useMemo(
    () =>
      new Set(
        (teamMembers || [])
          .filter(
            (member: { role?: string | null }) =>
              member.role === "design",
          )
          .map((member: { id: string }) => member.id),
      ),
    [teamMembers],
  );

  // Refiltrar 1.290 tarefas só quando a lista ou um filtro muda (e não a
  // cada troca da posição sob o mouse durante o arrasto).
  const filteredTasks = useMemo(() => (tasks || []).filter((t: any) => {
    // 16/12: arquivada sai do quadro (só com a migration no banco; sem ela, archived_at nem existe).
    if (arquivoNoBanco && t.archived_at) return false;
    if (
      filterClient &&
      projectClientById.get(t.project_id) !== filterClient
    ) {
      return false;
    }
    if (filterProject && t.project_id !== filterProject) return false;
    if (
      filterDeliveryType
      && t.delivery_type !== filterDeliveryType
    ) {
      return false;
    }
    if (
      filterArea === "editorial" &&
      !isEditorialTask(t, designMemberIds)
    ) {
      return false;
    }
    if (
      filterArea &&
      filterArea !== "editorial" &&
      t.workstream !== filterArea
    ) {
      return false;
    }
    if (filterAssignee && t.assigned_to !== filterAssignee) return false;
    if (filterPriority && t.priority !== filterPriority) return false;
    if (filterDateFrom && t.due_date) {
      if (new Date(t.due_date) < filterDateFrom) return false;
    }
    if (filterDateTo && t.due_date) {
      if (new Date(t.due_date) > filterDateTo) return false;
    }
    if ((filterDateFrom || filterDateTo) && !t.due_date) return false;
    return true;
  }).sort((a: any, b: any) => {
    if (sortBy === "title_asc") return (a.title || "").localeCompare(b.title || "", "pt-BR");
    if (sortBy === "title_desc") return (b.title || "").localeCompare(a.title || "", "pt-BR");
    if (sortBy === "due_asc" || sortBy === "due_desc") {
      const av = a.due_date ? new Date(a.due_date).getTime() : Number.MAX_SAFE_INTEGER;
      const bv = b.due_date ? new Date(b.due_date).getTime() : Number.MAX_SAFE_INTEGER;
      return sortBy === "due_asc" ? av - bv : bv - av;
    }
    if (sortBy === "priority") {
      return (PRIORITY_RANK[a.priority] ?? 99) - (PRIORITY_RANK[b.priority] ?? 99);
    }
    // manual: task_order then due_date
    const ao = a.task_order ?? Number.MAX_SAFE_INTEGER;
    const bo = b.task_order ?? Number.MAX_SAFE_INTEGER;
    if (ao !== bo) return ao - bo;
    if (!a.due_date && !b.due_date) return 0;
    if (!a.due_date) return 1;
    if (!b.due_date) return -1;
    return new Date(a.due_date).getTime() - new Date(b.due_date).getTime();
  }), [tasks, arquivoNoBanco, filterClient, filterProject, filterDeliveryType, filterArea, filterAssignee, filterPriority, filterDateFrom, filterDateTo, sortBy, projectClientById, designMemberIds]);

  // Drag-over indicator: which task and which side
  const [dragOver, setDragOver] = useState<{ id: string; position: "top" | "bottom" } | null>(null);
  const acoesRef = useRef<AcoesDoCartao | null>(null);
  const acoesDoCartao = useMemo<AcoesDoCartao>(
    () => ({
      comecarArrasto: (taskId) => acoesRef.current?.comecarArrasto(taskId),
      terminarArrasto: () => acoesRef.current?.terminarArrasto(),
      passarPorCima: (e, taskId) => acoesRef.current?.passarPorCima(e, taskId),
      soltar: (e, taskId, colId) => acoesRef.current?.soltar(e, taskId, colId),
      abrir: (task) => acoesRef.current?.abrir(task),
      menu: (e, task) => acoesRef.current?.menu(e, task),
      mover: (task, colId) => acoesRef.current?.mover(task, colId),
      excluir: (task) => acoesRef.current?.excluir(task),
      arquivar: (task) => acoesRef.current?.arquivar(task),
      tocar: (e, taskId) => acoesRef.current?.tocar(e, taskId),
      toqueEmAndamento: () => Boolean(acoesRef.current?.toqueEmAndamento()),
    }),
    [],
  );

  const persistColumnOrder = async (
    columnId: string,
    orderedIds: string[],
    statusOverrides: Record<string, string> = {},
  ) => {
    const taskStatusById = new Map(
      (tasks || []).map(
        (task: { id: string; status: string }) => [
          task.id,
          task.status,
        ],
      ),
    );
    const results = await Promise.all(
      orderedIds.map(async (id, i) => {
        const expectedStatus =
          statusOverrides[id] || taskStatusById.get(id);
        if (
          !expectedStatus ||
          canonicalTaskStatus(expectedStatus) !== columnId
        ) {
          throw new Error(
            "A coluna da tarefa mudou em outra sessão. Atualize o Kanban.",
          );
        }
        return supabase
          .from("tasks")
          .update({ task_order: (i + 1) * 10 })
          .eq("id", id)
          .eq("status", expectedStatus)
          .select("id")
          .maybeSingle();
      }),
    );
    const failed = results.find((result) => result.error || !result.data);
    if (failed?.error) throw failed.error;
    if (failed && !failed.data) {
      throw new Error("Uma tarefa não foi encontrada ou não pode ser alterada.");
    }
  };

  const persistTaskStatus = async (
    taskId: string,
    taskStatus: string,
    nextStatus: string,
    taskOrder: number | null | undefined,
  ) => {
    const { data, error } = await supabase
      .from("tasks")
      .update({
        status: nextStatus,
        task_order: taskOrder ?? null,
      })
      .eq("id", taskId)
      .eq("status", taskStatus)
      .select("id")
      .maybeSingle();
    if (error) throw error;
    if (!data) {
      throw new Error(
        "A tarefa mudou em outra sessão. Atualize o Kanban antes de continuar.",
      );
    }
  };

  const syncLinkedRequest = async (
    task: any,
    taskStatus: string,
  ) => {
    try {
      const result = await syncClientRequestStatusForTask({
        taskId: task.id,
        projectId: task.project_id,
        source: task.source,
        taskStatus,
      });
      if (result.synced) {
        queryClient.invalidateQueries({ queryKey: ["client-requests"] });
      }
      return true;
    } catch (error) {
      console.error("Client request sync failed", error);
      return false;
    }
  };

  const handleDragStart = (taskId: string) => {
    if (isClient) return;
    if (dropInFlightRef.current) {
      toast.info("Aguarde a movimentação anterior terminar.");
      return;
    }
    draggedTaskRef.current = taskId;
    setDraggedTask(taskId);
  };

  const handleDrop = async (column: string, dropIndex?: number) => {
    const activeDragId = draggedTaskRef.current || draggedTask;
    if (isClient || !activeDragId) return;
    const task = (tasks || []).find((t: any) => t.id === activeDragId);
    if (!task) return;
    const previousStatus = task.status;
    const previousColumn = canonicalTaskStatus(previousStatus);
    const movedAcrossColumns = previousColumn !== column;
    // 16/10/2026 (dono): "clicar no card e arrastar, igual no Notion". Com
    // filtro ou outra ordem o arrasto continua valendo para TROCAR DE COLUNA
    // (a tarefa entra no fim da coluna inteira); só a ordem dentro da coluna
    // pede os filtros limpos e a ordem manual (a lista filtrada não enxerga
    // as tarefas escondidas).
    const soMudaColuna = dragBlockedByFilters;
    if (dropInFlightRef.current || (soMudaColuna && !movedAcrossColumns)) {
      if (soMudaColuna && !movedAcrossColumns && !dropInFlightRef.current) {
        toast.info("Para mudar a ordem dentro da coluna, limpe os filtros e use a ordem manual.");
      }
      setDragOver(null);
      setDraggedTask(null);
      draggedTaskRef.current = null;
      return;
    }
    dropInFlightRef.current = true;
    setDropSaving(true);
    const originalSourceIds = filteredTasks
      .filter(
        (candidate: any) =>
          canonicalTaskStatus(candidate.status) === previousColumn,
      )
      .map((candidate: any) => candidate.id);
    const originalDestinationIds = !movedAcrossColumns
      ? originalSourceIds
      : filteredTasks
        .filter(
          (candidate: any) =>
            canonicalTaskStatus(candidate.status) === column,
        )
        .map((candidate: any) => candidate.id);
    const linkedRequestId = requestIdFromTaskSource(task.source);

    // Rebuild destination column ordering
    const destTasks = filteredTasks.filter(
      (t: any) =>
        canonicalTaskStatus(t.status) === column &&
        t.id !== activeDragId,
    );
    const insertAt = dropIndex == null ? destTasks.length : Math.min(Math.max(dropIndex, 0), destTasks.length);
    const newDestIds = [
      ...destTasks.slice(0, insertAt).map((t: any) => t.id),
      activeDragId,
      ...destTasks.slice(insertAt).map((t: any) => t.id),
    ];
    const srcIds = filteredTasks
      .filter(
        (t: any) =>
          canonicalTaskStatus(t.status) === previousColumn &&
          t.id !== activeDragId,
      )
      .map((t: any) => t.id);
    // Com filtro: a tarefa vai para o fim da coluna de destino inteira (não só da parte visível).
    const ordemNoFimDaColuna =
      (tasks || []).reduce((maior: number, t: any) => {
        if (t.id === activeDragId || canonicalTaskStatus(t.status) !== column) return maior;
        return typeof t.task_order === "number" && t.task_order > maior ? t.task_order : maior;
      }, 0) + 10;
    const restoreOriginalColumnOrders = async () => {
      if (soMudaColuna) {
        await persistTaskStatus(activeDragId, column, previousStatus, task.task_order);
        return;
      }
      if (movedAcrossColumns) {
        await persistTaskStatus(
          activeDragId,
          column,
          previousStatus,
          task.task_order,
        );
      }
      await persistColumnOrder(previousColumn, originalSourceIds);
      if (movedAcrossColumns) {
        await persistColumnOrder(column, originalDestinationIds);
      }
    };

    setDragOver(null);
    setDraggedTask(null);
    draggedTaskRef.current = null;

    // ── Optimistic update: reorder the cache immediately so UI is instant ──
    const destOrder: Record<string, number> = {};
    const srcOrder: Record<string, number> = {};
    if (soMudaColuna) {
      destOrder[activeDragId] = ordemNoFimDaColuna;
    } else {
      newDestIds.forEach((id, i) => { destOrder[id] = (i + 1) * 10; });
      srcIds.forEach((id, i) => { srcOrder[id] = (i + 1) * 10; });
    }

    queryClient.setQueriesData({ queryKey: ["tasks"] }, (old: any) => {
      if (!Array.isArray(old)) return old;
      return old.map((t: any) => {
        if (t.id === activeDragId) {
          return {
            ...t,
            status: movedAcrossColumns ? column : t.status,
            task_order: destOrder[t.id],
          };
        }
        if (destOrder[t.id] != null) return { ...t, task_order: destOrder[t.id] };
        if (movedAcrossColumns && srcOrder[t.id] != null) return { ...t, task_order: srcOrder[t.id] };
        return t;
      });
    });

    // ── Persist in background (fire-and-forget) ──
    suppressRealtimeUntilRef.current = Date.now() + 2500;
    (async () => {
      try {
        let rollbackNeeded = !movedAcrossColumns;
        try {
          if (soMudaColuna) {
            await persistTaskStatus(
              activeDragId,
              previousStatus,
              column,
              ordemNoFimDaColuna,
            );
            rollbackNeeded = true;
          } else if (!movedAcrossColumns) {
            await persistColumnOrder(column, newDestIds);
          } else {
            await persistTaskStatus(
              activeDragId,
              previousStatus,
              column,
              destOrder[activeDragId],
            );
            rollbackNeeded = true;
            await persistColumnOrder(column, newDestIds, {
              [activeDragId]: column,
            });
            await persistColumnOrder(previousColumn, srcIds);
          }

          if (movedAcrossColumns) {
            const requestSyncOk = await syncLinkedRequest(task, column);
            if (!requestSyncOk) {
              throw new Error("REQUEST_SYNC_FAILED");
            }
          }
        } catch (coreError) {
          console.error("Drop persist failed", coreError);
          let taskRollbackSucceeded = !rollbackNeeded;
          if (rollbackNeeded) {
            try {
              await restoreOriginalColumnOrders();
              taskRollbackSucceeded = true;
              toast.error(
                coreError instanceof Error
                  && coreError.message === "REQUEST_SYNC_FAILED"
                  ? "O pedido não pôde ser sincronizado; a movimentação da tarefa foi revertida."
                  : "Erro ao salvar; a movimentação foi revertida.",
              );
            } catch (rollbackError) {
              console.error("Drop rollback failed", rollbackError);
              toast.error(
                "Falha crítica ao salvar e reverter a movimentação. Atualize a tela.",
              );
            }
          } else {
            toast.error(
              coreError instanceof Error
                ? coreError.message
                : "Não foi possível salvar a movimentação.",
            );
          }
          if (
            taskRollbackSucceeded
            && linkedRequestId
            && movedAcrossColumns
          ) {
            try {
              await syncClientRequestStatusForTask({
                taskId: task.id,
                projectId: task.project_id,
                source: task.source,
                taskStatus: previousStatus,
              });
              queryClient.invalidateQueries({ queryKey: ["client-requests"] });
            } catch (requestRollbackError) {
              console.error("Client request rollback failed", requestRollbackError);
              toast.error(
                "A tarefa voltou, mas o pedido precisa ser reconciliado. Atualize a tela antes de continuar.",
              );
            }
          }
          queryClient.invalidateQueries({ queryKey: ["tasks"] });
          return;
        }

        try {
          if (!linkedRequestId) {
            notifyOpsTaskUpdated(activeDragId);
          }

          const { data: { user: authUser } } = await supabase.auth.getUser();

          if (["review", "done"].includes(column) && task.project_id && authUser && movedAcrossColumns) {
            await sendTaskAttachmentsToApproval(task.id, task.project_id, task.title, authUser.id);
            queryClient.invalidateQueries({ queryKey: ["all-files"] });
            queryClient.invalidateQueries({ queryKey: ["files"] });
          }

          if (column === "done" && movedAcrossColumns && task.project_id) {
            if (authUser) {
              const { data: upd } = await supabase.from("updates").insert({
                project_id: task.project_id, author_id: authUser.id,
                message: `"${task.title}" concluída`, update_type: "task",
              }).select().single();
              if (!linkedRequestId) notifyOpsUpdate(upd);
            }
            if (task.assigned_to && authUser && task.assigned_to !== authUser.id) {
              await notifyUser(task.assigned_to, `Tarefa "${task.title}" marcada como concluída`, "task", "/kanban");
            }
            const { notifyAdmin } = await import("@/lib/notifyHelpers");
            if (authUser) {
              await notifyAdmin(`Tarefa "${task.title}" concluída por ${profile?.full_name || "equipe"}`, "task", "/kanban");
            }
          }

          if (movedAcrossColumns && column !== "done") {
            const { notifyAdmin } = await import("@/lib/notifyHelpers");
            if (authUser && !profile?.role?.includes("admin")) {
              await notifyAdmin(`${profile?.full_name || "Membro"} moveu "${task.title}" para ${columns.find(c => c.id === column)?.title || column}`, "task", "/kanban");
            }
          }

          if (task.assigned_to && authUser && task.assigned_to !== authUser.id && movedAcrossColumns) {
            await notifyUser(task.assigned_to, `Tarefa "${task.title}" movida para ${columns.find(c => c.id === column)?.title || column}`, "task", "/kanban");
          }

          if (movedAcrossColumns) {
            queryClient.invalidateQueries({ queryKey: ["milestones"] });
            queryClient.invalidateQueries({ queryKey: ["milestones-all"] });
            queryClient.invalidateQueries({ queryKey: ["projects"] });
          }
        } catch (sideEffectError) {
          console.error("Post-move side effects failed", sideEffectError);
          toast.error(
            "A tarefa foi movida, mas uma etapa auxiliar falhou. Atualize a tela antes de repetir qualquer ação.",
          );
        }
      } finally {
        dropInFlightRef.current = false;
        setDropSaving(false);
      }
    })();
  };



  /**
   * Botão direito no cartão: as MESMAS ações do menu de três pontos, mais
   * o copiar. Mover chama changeStatus e excluir passa pela mesma
   * confirmação — menu paralelo com lógica própria divergiria do
   * principal no primeiro conserto.
   */
  const [menuTarefa, setMenuTarefa] = useState<{ x: number; y: number; task: any } | null>(null);

  function itensDaTarefa(task: any): ItemDeMenu[] {
    const itens: ItemDeMenu[] = [
      { rotulo: "Abrir tarefa", acao: () => handleCardClick(task) },
      {
        rotulo: "Copiar título",
        acao: () => {
          void navigator.clipboard
            .writeText([task.title, task.project?.name].filter(Boolean).join(" — "))
            .then(() => toast.success("Título copiado."))
            .catch(() => toast.error("Não foi possível copiar."));
        },
      },
    ];
    if (!isClient) {
      itens.push({ separador: true });
      for (const c of columns) {
        if (c.id === canonicalTaskStatus(task.status)) continue;
        itens.push({ rotulo: `Mover para ${c.title}`, acao: () => void changeStatus(task, c.id) });
      }
      if (podeArquivar && !task.archived_at) {
        itens.push({ separador: true });
        itens.push({ rotulo: "Arquivar tarefa…", acao: () => pedirArquivamento(task) });
      }
      if (!requestIdFromTaskSource(task.source)) {
        itens.push({ separador: true });
        itens.push({ rotulo: "Excluir", destrutivo: true, acao: () => setDeleteTask(task) });
      }
    }
    return itens;
  }

  const handleCardClick = (task: any) => {
    setDetailTask(task);
  };

  const changeStatus = async (task: any, newStatus: string) => {
    if (canonicalTaskStatus(task.status) === newStatus) return;
    if (dropInFlightRef.current) {
      toast.info("Aguarde a movimentação anterior terminar.");
      return;
    }
    dropInFlightRef.current = true;
    setDropSaving(true);
    try {
      const { data: updatedTask, error } = await supabase
        .from("tasks")
        .update({ status: newStatus })
        .eq("id", task.id)
        .eq("status", task.status)
        .select("id")
        .maybeSingle();
      if (error) throw error;
      if (!updatedTask) {
        throw new Error("A tarefa não foi encontrada ou não pode ser alterada.");
      }
      const requestSyncOk = await syncLinkedRequest(
        task,
        newStatus,
      );
      suppressRealtimeUntilRef.current = Date.now() + 2000;
      queryClient.invalidateQueries({ queryKey: ["tasks"] });
      if (requestSyncOk) {
        toast.success(`Movido para ${statusLabels[newStatus] || newStatus}`);
      } else {
        try {
          await persistTaskStatus(
            task.id,
            newStatus,
            task.status,
            task.task_order,
          );
          queryClient.invalidateQueries({ queryKey: ["tasks"] });
          toast.error(
            "O pedido não pôde ser sincronizado; a movimentação da tarefa foi revertida.",
          );
        } catch (rollbackError) {
          console.error("Task status rollback failed", rollbackError);
          toast.error(
            "Falha crítica ao sincronizar o pedido e reverter a tarefa. Atualize a tela antes de continuar.",
          );
        }
      }
    } catch (e) {
      console.error(e);
      toast.error("Erro ao mover tarefa");
    } finally {
      dropInFlightRef.current = false;
      setDropSaving(false);
    }
  };

  // Celular: uma coluna por vez (Etapas no topo) e a página rola normal. O
  // deslize para o lado troca de coluna, como no carrossel antigo, sem caixa
  // com rolagem própria prendendo o dedo.
  const toqueInicial = useRef<{ x: number; y: number } | null>(null);
  // 16/10/2026: trocar de aba com a página rolada volta ao começo da coluna
  // nova (logo abaixo das abas grudadas), em vez de cair no meio dela.
  const abasDoCelular = useRef<HTMLDivElement>(null);
  const colunaDoCelular = useRef<HTMLDivElement>(null);
  const abaAnterior = useRef(mobileTab);
  useEffect(() => {
    if (abaAnterior.current === mobileTab) return;
    abaAnterior.current = mobileTab;
    const abas = abasDoCelular.current;
    const coluna = colunaDoCelular.current;
    if (!abas || !coluna) return;
    const fimDasAbas = abas.getBoundingClientRect().bottom;
    const inicioDaColuna = coluna.getBoundingClientRect().top;
    if (inicioDaColuna >= fimDasAbas) return;
    const rolagem = (abas.closest('[data-casca="conteudo"]') as HTMLElement | null) || (document.scrollingElement as HTMLElement | null);
    if (rolagem) rolagem.scrollTop -= fimDasAbas - inicioDaColuna + 12;
  }, [mobileTab]);
  const stepMobileColumn = (dir: -1 | 1) => {
    const idx = Math.max(0, columns.findIndex(c => c.id === mobileTab));
    const next = columns[Math.min(columns.length - 1, Math.max(0, idx + dir))];
    if (next) setMobileTab(next.id);
  };

  const tarefasPorColuna = useMemo(() => {
    const porColuna: Record<string, any[]> = {};
    filteredTasks.forEach((t: any) => {
      const colId = canonicalTaskStatus(t.status);
      (porColuna[colId] = porColuna[colId] || []).push(t);
    });
    return porColuna;
  }, [filteredTasks]);
  const tarefasDaColuna = (colId: string): any[] => tarefasPorColuna[colId] || [];

  const Modals = (
    <>
      {detailTask && (
        <TaskDetailDrawer
          task={detailTask}
          onClose={() => setDetailTask(null)}
          teamMembers={teamMembers || []}
          projects={projects || []}
          readOnly={isClient}
        />
      )}
      {!isClient && (
        <CreateTaskModal
          open={!!createStatus}
          onClose={() => setCreateStatus(null)}
          defaultStatus={createStatus || "backlog"}
          teamMembers={teamMembers || []}
        />
      )}
      {menuTarefa && (
        <MenuDeContexto
          x={menuTarefa.x}
          y={menuTarefa.y}
          itens={itensDaTarefa(menuTarefa.task)}
          aoFechar={() => setMenuTarefa(null)}
        />
      )}
      {podeArquivar && <JanelaDoMotivo pedido={pedidoDeMotivo} aoFechar={() => setPedidoDeMotivo(null)} />}
      <ConfirmModal
        open={!!deleteTask}
        title="Excluir tarefa"
        description={`Tem certeza que deseja excluir "${deleteTask?.title}"? Esta ação removerá comentários, checklists e anexos vinculados.`}
        onConfirm={handleDeleteTask}
        onCancel={() => setDeleteTask(null)}
      />
    </>
  );

  const limparFiltros = () => {
    setFilterClient(""); setFilterProject(""); setFilterArea(""); setFilterDeliveryType(""); setFilterAssignee(""); setFilterPriority(""); setFilterDateFrom(undefined); setFilterDateTo(undefined); setSortBy("manual");
  };
  const filtrosExtras = [filterArea, filterDeliveryType, filterAssignee, filterPriority, filterDateFrom, filterDateTo, sortBy !== "manual" ? sortBy : ""].filter(Boolean).length;
  const campoDoFiltro = juntar(campo, "h-9 cursor-pointer appearance-none bg-no-repeat pr-8");

  // Filtros: cliente e projeto à vista; o resto num seletor "Filtros" (mais de 4 opções vira seletor).
  // 16/10/2026 (celular): cliente e projeto entram no seletor "Filtros" e o
  // cabeçalho fica numa linha só (título, filtros e nova tarefa).
  const filtrosNoBotao = filtrosExtras + (isMobile ? [filterClient, filterProject].filter(Boolean).length : 0);
  const seletorCliente = (classe: string) => (
      <select
        aria-label="Cliente"
        value={filterClient}
        onChange={(e) => {
          const nextClientId = e.target.value;
          setFilterClient(nextClientId);
          if (
            filterProject &&
            projectClientById.get(filterProject) !== nextClientId
          ) {
            setFilterProject("");
          }
        }}
        className={classe}
        style={SETA_DO_SELETOR}
      >
        <option value="">Clientes</option>
        {clientOptions.map((client) => (
          <option key={client.id} value={client.id}>
            {client.name}
          </option>
        ))}
      </select>
  );
  const seletorProjeto = (classe: string) => (
      <select
        aria-label="Projeto"
        value={filterProject}
        onChange={(e) => setFilterProject(e.target.value)}
        className={classe}
        style={SETA_DO_SELETOR}
      >
        <option value="">Projetos</option>
        {visibleProjectOptions.map((project) => (
          <option key={project.id} value={project.id}>
            {project.name}
          </option>
        ))}
      </select>
  );
  const FiltersBar = (
    <div className="flex min-w-0 items-center" role="group" aria-label="Filtros do Kanban">
      {!isMobile && seletorCliente(juntar(campoDoFiltro, "mr-2 min-w-0 flex-1 rounded-full pl-3.5 sm:w-[148px] sm:flex-none"))}
      {!isMobile && seletorProjeto(juntar(campoDoFiltro, "mr-2 min-w-0 flex-1 rounded-full pl-3.5 sm:w-[148px] sm:flex-none"))}
      <Popover>
        <PopoverTrigger asChild>
          <button
            type="button"
            className={juntar(botao.secundario, "px-3.5")}
            aria-label={`Mais filtros, ${filtrosNoBotao} ${filtrosNoBotao === 1 ? "ativo" : "ativos"}`}
          >
            <SlidersHorizontal className="h-4 w-4 sm:mr-1.5" aria-hidden="true" />
            <span className="hidden sm:inline">Filtros</span>
            {filtrosNoBotao > 0 && (
              <span className="ml-1.5 inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-accent-solid px-1 text-[11px] font-semibold tabular-nums text-on-accent">
                {filtrosNoBotao}
              </span>
            )}
          </button>
        </PopoverTrigger>
        <PopoverContent
          align="end"
          // 16/10/2026: no celular a lista é maior (cliente e projeto entram aqui) e rola dentro da janela.
          className={juntar("w-[calc(100vw-24px)] max-w-[380px] rounded-lg p-5", isMobile && "max-h-[var(--radix-popover-content-available-height)] overflow-y-auto overscroll-contain")}
        >
          <div className="mb-4 flex items-center justify-between">
            <p className={texto.tituloSecao}>Filtros</p>
            <button type="button" onClick={limparFiltros} disabled={!hasFilters} className={juntar(botao.discreto, "h-8 px-2 text-[12px]")}>
              <X className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Limpar
            </button>
          </div>
          <div className="grid grid-cols-2 gap-3">
            {isMobile && (
              <label className="col-span-2 block min-w-0">
                <span className={juntar(texto.rotulo, "mb-1 block")}>Cliente</span>
                {seletorCliente(campoDoFiltro)}
              </label>
            )}
            {isMobile && (
              <label className="col-span-2 block min-w-0">
                <span className={juntar(texto.rotulo, "mb-1 block")}>Projeto</span>
                {seletorProjeto(campoDoFiltro)}
              </label>
            )}
            {!isClient && (
              <label className="col-span-2 block min-w-0 sm:col-span-1">
                <span className={juntar(texto.rotulo, "mb-1 block")}>Área</span>
                <select
                  value={filterArea}
                  onChange={(e) => setFilterArea(e.target.value)}
                  className={campoDoFiltro}
                  style={SETA_DO_SELETOR}
                  title="Filtrar por área"
                >
                  <option value="">Todas as áreas</option>
                  <option value="editorial">Design e conteúdo</option>
                  <option value="traffic">Tráfego</option>
                  <option value="development">Desenvolvimento</option>
                  <option value="operations">Operações</option>
                  <option value="general">Geral</option>
                </select>
              </label>
            )}
            {!isClient && (
              <label className="col-span-2 block min-w-0 sm:col-span-1">
                <span className={juntar(texto.rotulo, "mb-1 block")}>Tipo de entrega</span>
                <select
                  value={filterDeliveryType}
                  onChange={(event) => setFilterDeliveryType(event.target.value)}
                  className={campoDoFiltro}
                  style={SETA_DO_SELETOR}
                  title="Filtrar por tipo de entrega"
                >
                  <option value="">Todos os tipos</option>
                  {TASK_DELIVERY_TYPE_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {!isClient && (
              <label className="col-span-2 block min-w-0 sm:col-span-1">
                <span className={juntar(texto.rotulo, "mb-1 block")}>Responsável</span>
                <select value={filterAssignee} onChange={(e) => setFilterAssignee(e.target.value)} className={campoDoFiltro} style={SETA_DO_SELETOR}>
                  <option value="">Todos os responsáveis</option>
                  {(teamMembers || []).map((m: any) => (<option key={m.id} value={m.id}>{m.full_name}</option>))}
                </select>
              </label>
            )}
            <label className="col-span-2 block min-w-0 sm:col-span-1">
              <span className={juntar(texto.rotulo, "mb-1 block")}>Prioridade</span>
              <select value={filterPriority} onChange={(e) => setFilterPriority(e.target.value)} className={campoDoFiltro} style={SETA_DO_SELETOR}>
                <option value="">Todas prioridades</option>
                <option value="urgent">Urgente</option>
                <option value="high">Alta</option>
                <option value="medium">Média</option>
                <option value="low">Baixa</option>
              </select>
            </label>
            <div className="min-w-0">
              <span className={juntar(texto.rotulo, "mb-1 block")}>Prazo de</span>
              <Popover>
                <PopoverTrigger asChild>
                  <button type="button" className={juntar(campo, "flex items-center text-left", !filterDateFrom && "text-muted-foreground")}>
                    <CalendarIcon className="mr-1.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    {filterDateFrom ? format(filterDateFrom, "dd/MM") : "De"}
                  </button>
                </PopoverTrigger>
                <PopoverContent className="w-auto p-0" align="start">
                  <Calendar mode="single" selected={filterDateFrom} onSelect={setFilterDateFrom} className={cn("p-3 pointer-events-auto")} />
                </PopoverContent>
              </Popover>
            </div>
            <div className="min-w-0">
              <span className={juntar(texto.rotulo, "mb-1 block")}>até</span>
              <Popover>
                <PopoverTrigger asChild>
                  <button type="button" className={juntar(campo, "flex items-center text-left", !filterDateTo && "text-muted-foreground")}>
                    <CalendarIcon className="mr-1.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    {filterDateTo ? format(filterDateTo, "dd/MM") : "Até"}
                  </button>
                </PopoverTrigger>
                <PopoverContent className="w-auto p-0" align="start">
                  <Calendar mode="single" selected={filterDateTo} onSelect={setFilterDateTo} className={cn("p-3 pointer-events-auto")} />
                </PopoverContent>
              </Popover>
            </div>
            <label className="col-span-2 block min-w-0">
              <span className={juntar(texto.rotulo, "mb-1 block")}>Ordem</span>
              <select value={sortBy} onChange={(e) => setSortBy(e.target.value as any)} className={campoDoFiltro} style={SETA_DO_SELETOR} title="Ordenar">
                <option value="manual">Ordem manual</option>
                <option value="title_asc">Título A-Z</option>
                <option value="title_desc">Título Z-A</option>
                <option value="due_asc">Prazo ↑</option>
                <option value="due_desc">Prazo ↓</option>
                <option value="priority">Prioridade</option>
              </select>
            </label>
          </div>
        </PopoverContent>
      </Popover>
      {/* 16/10/2026: no celular o "Limpar" fica dentro do seletor de filtros. */}
      {hasFilters && !isMobile && (
        <button type="button" onClick={limparFiltros} className={juntar(botao.icone, "ml-1")} aria-label="Limpar filtros" title="Limpar filtros">
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
  );

  /** O cartão (CartaoDaTarefa, fora da página) com as props que mudam o desenho dele. */
  const renderCartao = (task: any, col: (typeof columns)[number], colTasks: any[]) => (
    <CartaoDaTarefa
      key={task.id}
      task={task}
      colId={col.id}
      isClient={isClient}
      draggable={!isClient && !dropSaving}
      arrastado={draggedTask === task.id}
      linhaEmCima={dragOver?.id === task.id && dragOver.position === "top"}
      linhaEmBaixo={dragOver?.id === task.id && dragOver.position === "bottom"}
      anexos={(attachmentCounts || {})[task.id] || 0}
      editorial={isEditorialTask(task, designMemberIds)}
      acoes={acoesDoCartao}
      diaPrioritario={diaDoClientePorId.get(projectClientById.get(task.project_id) || "") ?? null}
      compacto={isMobile}
      podeArquivar={podeArquivar && !task.archived_at}
    />
  );

  // Arrasto nativo (mouse) e por toque usam as MESMAS duas funções: a linha
  // de posição sobre um cartão e o soltar sobre um cartão. Soltar na coluna
  // (fora de cartão) é handleDrop(coluna), nos dois.
  const terminarArrasto = () => { setDraggedTask(null); draggedTaskRef.current = null; setDragOver(null); };
  const marcarPosicao = (taskId: string, el: HTMLElement, clientY: number) => {
    const active = draggedTaskRef.current || draggedTask;
    if (!active || active === taskId) return;
    // Com filtro só muda de coluna: sem linha de posição (a ordem não muda).
    if (dragBlockedByFilters) return;
    const rect = el.getBoundingClientRect();
    const position = clientY < rect.top + rect.height / 2 ? "top" : "bottom";
    setDragOver((prev) => (prev?.id === taskId && prev.position === position ? prev : { id: taskId, position }));
  };
  const soltarNoCartao = (taskId: string, colId: string, position: "top" | "bottom") => {
    const others = tarefasDaColuna(colId).filter((t: any) => t.id !== (draggedTaskRef.current || draggedTask));
    const targetIdx = others.findIndex((t: any) => t.id === taskId);
    const insertAt = position === "top" ? targetIdx : targetIdx + 1;
    handleDrop(colId, insertAt);
  };

  // Toque (celular e tablet): o que está sob o dedo, pelos mesmos data-atributos
  // do soltar nativo (data-cartao-da-tarefa e a coluna em data-coluna-kanban).
  const [colunaDoToque, setColunaDoToque] = useState<string | null>(null);
  const alvoSobODedo = (x: number, y: number) => {
    if (typeof document.elementFromPoint !== "function") return null;
    const sob = document.elementFromPoint(x, y);
    const coluna = sob ? sob.closest("[data-coluna-kanban]") : null;
    const colId = coluna ? coluna.getAttribute("data-coluna-kanban") : null;
    if (!sob || !coluna || !colId) return null;
    const cartao = sob.closest("[data-cartao-da-tarefa]");
    if (!cartao || !coluna.contains(cartao)) return { colId, taskId: null, el: null };
    const el = (cartao.querySelector('[role="button"]') || cartao) as HTMLElement;
    return { colId, taskId: cartao.getAttribute("data-cartao-da-tarefa"), el };
  };
  const toque = useArrastoPorToque({
    podeComecar: () => !isClient && !dropInFlightRef.current,
    aoPegar: (taskId) => {
      handleDragStart(taskId);
      return draggedTaskRef.current === taskId;
    },
    aoMover: (x, y) => {
      const alvo = alvoSobODedo(x, y);
      const proxima = alvo ? alvo.colId : null;
      setColunaDoToque((atual) => (atual === proxima ? atual : proxima));
      if (alvo && alvo.taskId && alvo.el) marcarPosicao(alvo.taskId, alvo.el, y);
      else setDragOver((prev) => (prev === null ? prev : null));
    },
    aoSoltar: (x, y) => {
      setColunaDoToque(null);
      const alvo = alvoSobODedo(x, y);
      const active = draggedTaskRef.current;
      // Fora do quadro ou de volta no próprio cartão: não muda nada.
      if (!alvo || !active || alvo.taskId === active) {
        terminarArrasto();
        return;
      }
      if (alvo.taskId && alvo.el) {
        const rect = alvo.el.getBoundingClientRect();
        soltarNoCartao(alvo.taskId, alvo.colId, y < rect.top + rect.height / 2 ? "top" : "bottom");
      } else {
        handleDrop(alvo.colId);
      }
    },
    aoCancelar: () => {
      setColunaDoToque(null);
      terminarArrasto();
    },
  });

  // Refeitas a cada desenho (enxergam o estado atual); o cartão chama por
  // acoesDoCartao, que não muda, e por isso não redesenha à toa.
  acoesRef.current = {
    comecarArrasto: (taskId) => handleDragStart(taskId),
    terminarArrasto,
    passarPorCima: (e, taskId) => {
      e.preventDefault();
      marcarPosicao(taskId, e.currentTarget as HTMLElement, e.clientY);
    },
    soltar: (e, taskId, colId) => {
      e.preventDefault();
      e.stopPropagation();
      soltarNoCartao(taskId, colId, dragOver?.id === taskId ? dragOver.position : "bottom");
    },
    abrir: (task) => {
      if (toque.ignorarClique()) return;
      handleCardClick(task);
    },
    menu: (e, task) => {
      e.preventDefault();
      // Toque longo no Android também dispara o menu: no toque, segurar é arrastar.
      if (toque.emAndamento() || toque.ignorarClique()) return;
      setMenuTarefa({ x: e.clientX, y: e.clientY, task });
    },
    mover: (task, colId) => void changeStatus(task, colId),
    excluir: (task) => setDeleteTask(task),
    arquivar: (task) => pedirArquivamento(task),
    tocar: (e, taskId) => toque.tocar(e, taskId),
    toqueEmAndamento: () => toque.emAndamento(),
  };

  // Números do cabeçalho (referência de quadro: trio sem cartão). Só o que a tela já leu.
  const hojeIso = new Date().toISOString().slice(0, 10);
  const abertas = filteredTasks.filter((t: any) => canonicalTaskStatus(t.status) !== "done");
  const numeros = !isLoading && !isMobile && (tasks || []).length > 0 ? (
    <StatTrio
      label="Kanban em números"
      items={[
        { label: hasFilters ? "Tarefas no filtro" : "Tarefas", value: filteredTasks.length, hint: dropSaving ? "salvando" : undefined },
        { label: "Em revisão", value: tarefasDaColuna("review").length },
        { label: "Atrasadas", value: abertas.filter((t: any) => t.due_date && String(t.due_date).slice(0, 10) < hojeIso).length },
        !isClient && { label: "Sem responsável", value: abertas.filter((t: any) => !t.assignee?.full_name).length },
      ]}
    />
  ) : null;

  const cabecalho = (
    <PageHeader
      eyebrow={isMobile ? undefined : "Operação da semana"}
      title="Kanban"
      help="Todas as tarefas da equipe por etapa. Clique no cartão para abrir; segure e arraste o cartão para mudar de coluna (com os filtros limpos e a ordem manual, também muda a ordem). No celular e no tablet, segure o dedo no cartão um instante e arraste; no celular, solte numa aba de coluna para mandar para ela. Botão direito ou o menu do cartão também movem."
      beside={numeros ? <div className="ml-6 hidden min-w-0 desk:block">{numeros}</div> : undefined}
      stats={numeros ? <div className="desk:hidden">{numeros}</div> : undefined}
      actions={
        // Os filtros ficam na linha do título. 16/10/2026: no celular também,
        // só o botão "Filtros" (cliente e projeto dentro dele).
        <>
          {FiltersBar}
          {/* 16/12: arquivadas saem do quadro; ver e restaurar fica em Execução > Trabalho > Arquivadas. */}
          {podeArquivar && (
            <button
              type="button"
              onClick={abrirArquivadas}
              className={juntar(botao.discreto, "mr-2 h-9 px-2.5 text-[13px]")}
              aria-label="Ver tarefas arquivadas (Execução > Trabalho > Arquivadas)"
              title="Ver tarefas arquivadas (Execução > Trabalho > Arquivadas)"
            >
              <Archive className="h-4 w-4 sm:mr-1.5" aria-hidden="true" />
              <span className="hidden sm:inline">Arquivadas</span>
            </button>
          )}
          {!isClient && (
            <button
              type="button"
              data-tour="kanban-create-btn"
              onClick={() => setCreateStatus(isMobile ? mobileTab : "backlog")}
              className={juntar(botao.primario, "font-semibold")}
              aria-label="Nova tarefa"
            >
              <Plus className="h-4 w-4 sm:mr-1.5" aria-hidden="true" />
              <span className="hidden sm:inline">Nova tarefa</span>
            </button>
          )}
        </>
      }
    />
  );

  // ═══ CELULAR: uma coluna por vez, a página rola normal ═══
  if (isMobile) {
    const col = columns.find((c) => c.id === mobileTab) || columns[0];
    const colTasks = tarefasDaColuna(col.id);
    return (
      <div className="min-w-0" ref={toque.ligarQuadro}>
        {cabecalho}
        {/* 16/10/2026: abas grudadas no topo da área ao rolar; a faixa rola para o lado por dentro e cada aba tem 44 px de altura. */}
        <div ref={abasDoCelular} className="sticky top-0 z-20 -mx-4 mt-2 bg-background px-4">
          <Etapas
            className="border-b border-border [&_[data-etapa]]:h-11 [&_[data-alvo-do-toque]]:bg-primary/15 [&_[data-alvo-do-toque]]:text-foreground"
            rotulo="Colunas do Kanban"
            itens={columns.map((c) => ({
              valor: c.id,
              rotulo: c.title,
              contador: isLoading ? null : tarefasDaColuna(c.id).length,
              // Arrastando com o dedo: soltar na aba manda o cartão para o fim daquela coluna.
              dados: colunaDoToque === c.id ? { "data-coluna-kanban": c.id, "data-alvo-do-toque": "" } : { "data-coluna-kanban": c.id },
            }))}
            valor={col.id}
            onEscolher={setMobileTab}
            depois={dropSaving ? <span className="ml-2 shrink-0 text-[11px] text-muted-foreground">Salvando…</span> : undefined}
          />
        </div>
        <div
          ref={colunaDoCelular}
          data-coluna-kanban={col.id}
          className={juntar("mt-4 min-h-[50vh] space-y-3 rounded-md pb-4", colunaDoToque === col.id && "bg-primary/5")}
          onTouchStart={(e) => {
            const t = e.touches[0];
            toqueInicial.current = t ? { x: t.clientX, y: t.clientY } : null;
          }}
          onTouchEnd={(e) => {
            const inicio = toqueInicial.current;
            const t = e.changedTouches[0];
            toqueInicial.current = null;
            // Arrastou o cartão com o dedo: não é o deslize de trocar de coluna.
            if (!inicio || !t || toque.gestoArrastou()) return;
            const dx = t.clientX - inicio.x;
            const dy = t.clientY - inicio.y;
            if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) stepMobileColumn(dx < 0 ? 1 : -1);
          }}
          onDragOver={isClient ? undefined : (e) => e.preventDefault()}
          onDrop={isClient ? undefined : () => handleDrop(col.id)}
        >
          {isLoading ? (
            <Carregando rotulo="Carregando tarefas" linhas={4} />
          ) : colTasks.length === 0 ? (
            <EstadoVazio
              compacto
              titulo="Sem tarefas nesta coluna."
              acao={!isClient ? (
                <button type="button" onClick={() => setCreateStatus(col.id)} className={botao.discreto} aria-label={`Nova tarefa em ${col.title}`}>
                  <Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Nova
                </button>
              ) : undefined}
            />
          ) : (
            colTasks.map((task: any) => renderCartao(task, col, colTasks))
          )}
        </div>
        {Modals}
      </div>
    );
  }

  // ═══ COMPUTADOR: quatro colunas; cada uma rola sozinha de 1024 px para cima ═══
  return (
    <div className="min-w-0" ref={toque.ligarQuadro}>
      {cabecalho}

      <AreaDeTrabalho principalRolavel={false} className="mt-6">
        {!isLoading && (tasks || []).length === 0 ? (
          <EstadoVazio
            titulo="Nenhuma tarefa ainda."
            acao={!isClient ? (
              <button type="button" onClick={() => setCreateStatus("backlog")} className={botao.primario}>Nova tarefa</button>
            ) : undefined}
          />
        ) : (
          <div
            className="grid min-w-0 gap-3 md:grid-cols-2 lg:h-full lg:min-h-0 lg:grid-cols-4 lg:grid-rows-[minmax(0,1fr)]"
            data-tour="kanban-board"
          >
            {columns.map((col) => {
              const colTasks = tarefasDaColuna(col.id);
              return (
                <section
                  key={col.id}
                  aria-label={col.title}
                  data-coluna-kanban={col.id}
                  className={juntar("flex min-w-0 flex-col rounded-lg lg:min-h-0", colunaDoToque === col.id && "bg-primary/5 ring-2 ring-primary/30")}
                  onDragOver={isClient ? undefined : (e) => e.preventDefault()}
                  onDrop={isClient ? undefined : () => handleDrop(col.id)}
                >
                  {/* Cabeçalho da coluna (passada estrutural, referência de quadro): só o traço de cor da etapa, o nome, a contagem em círculo e o "+". Sem cartão. */}
                  <div className="mb-3 shrink-0" data-cabecalho-da-coluna={col.id}>
                    <span aria-hidden="true" className={juntar("block h-1 rounded-full", tracoDaColuna[col.id] || "bg-foreground/15")} />
                    <div className="mt-3 flex h-8 min-w-0 items-center px-1">
                      <h2 className="min-w-0 truncate text-[14px] font-semibold leading-5 tracking-[-0.01em] text-foreground">{col.title}</h2>
                      <span className={juntar("ml-2 inline-flex h-[22px] min-w-[22px] shrink-0 items-center justify-center rounded-full px-1.5 text-[11px] font-semibold tabular-nums", col.id === "doing" ? "bg-foreground text-background" : "bg-foreground/[0.08] text-foreground")} title={!isLoading && filteredTasks.length > 0 ? `${col.title}: ${colTasks.length} de ${filteredTasks.length} tarefas` : undefined}>
                        {isLoading ? "" : colTasks.length}
                      </span>
                      {!isClient && (
                        <button
                          type="button"
                          onClick={() => setCreateStatus(col.id)}
                          className={juntar(botao.icone, "ml-auto h-8 w-8")}
                          aria-label={`Nova tarefa em ${col.title}`}
                          title={`Nova tarefa em ${col.title}`}
                        >
                          <Plus className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </div>
                  <RegiaoRolavel
                    rotulo={`Tarefas em ${col.title}`}
                    memoria={`kanban:coluna:${col.id}`}
                    className="min-h-[120px] space-y-2 pb-16"
                  >
                    {isLoading ? (
                      <Carregando rotulo={`Carregando ${col.title}`} linhas={3} />
                    ) : colTasks.length === 0 ? (
                      <div className="ds-hatch flex h-32 flex-col items-center justify-center rounded-md px-3 text-center">
                        {!isClient && (
                          <button type="button" onClick={() => setCreateStatus(col.id)} className={juntar("mb-2 inline-flex h-10 w-10 items-center justify-center rounded-full bg-card text-foreground shadow-card transition-transform hover:scale-105", foco)} aria-label={`Criar tarefa em ${col.title}`} title="Nova tarefa">
                            <Plus className="h-4 w-4" aria-hidden="true" />
                          </button>
                        )}
                        <p className={juntar(texto.auxiliar, "font-medium")}>{isClient ? "Sem tarefas." : "Arraste para cá"}</p>
                      </div>
                    ) : (
                      colTasks.map((task: any) => renderCartao(task, col, colTasks))
                    )}
                  </RegiaoRolavel>
                </section>
              );
            })}
          </div>
        )}
      </AreaDeTrabalho>

      {Modals}
    </div>
  );
}
