/**
 * Arquivo de tarefas na Execução (16/12/2026), somente admin.
 *
 * - useArquivoDeTarefas: descobre se a migration 20261216120000 está no banco.
 *   Sem ela, nada aqui aparece e as leituras da tela seguem como antes.
 * - JanelaDoMotivo: arquivar/restaurar sempre com motivo, pelas RPCs.
 * - TarefasArquivadas: lista com filtros, motivo, autor, data, histórico e restauração.
 * - IndicadoresDeConclusao: prazo pela data real de conclusão (completed_at).
 *
 * O histórico (task_history) é lido só por admin (RLS); falha de leitura vira
 * "sem dado", nunca "sem motivo".
 */
import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Archive, ArchiveRestore, History } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import {
  ROTULO_DA_ACAO, arquivarTarefa, arquivoAusente, historicoDaTarefa, indicadoresDeConclusao,
  motivoValido, restaurarTarefa, rotuloConclusao, ultimoArquivamento,
  type AcaoDoHistorico, type EntradaDoHistorico,
} from "@/lib/tarefasArquivo";
import { SEM_DADO, exibirValor } from "@/lib/semDado";
import {
  CampoDeBusca, EstadoDeErro, EstadoVazio, FaixaDeNumeros, JanelaCentral, SeletorCompacto,
  botao, campoTexto, juntar, superficie, texto,
} from "@/components/sistema";

const db = supabase as any;

/** Leituras que mudam quando uma tarefa é arquivada ou restaurada. */
export const LEITURAS_DO_ARQUIVO = ["operador-tarefas", "operador-tarefas-disponiveis", "tarefas-arquivadas", "tarefas-historico", "tarefas-indicadores", "tasks"] as const;

const FORMATO = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
const dataHora = (iso?: string | null) => {
  if (!iso) return SEM_DADO;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? SEM_DADO : FORMATO.format(d);
};

/**
 * A migration está aplicada? Lê uma linha pedindo as colunas novas: coluna
 * inexistente = recurso ausente (false). Erro transitório também desliga o
 * recurso nesta leitura (nada de ação que o banco recusaria), e tenta de novo depois.
 */
export function useArquivoDeTarefas(ativo = true) {
  const q = useQuery({
    queryKey: ["tarefas-arquivo-disponivel"],
    queryFn: async () => {
      const { error } = await db.from("tasks").select("id, archived_at, completed_at").limit(1);
      if (!error) return true;
      if (arquivoAusente(error)) return false;
      throw new Error(error.message);
    },
    enabled: ativo,
    staleTime: 10 * 60_000,
    // Sem nova tentativa: as leituras do quadro esperam esta resposta (erro libera na hora, sem as colunas).
    retry: false,
  });
  return { disponivel: q.data === true, lido: q.isFetched || q.isError || !ativo };
}

export type PedidoDeMotivo = { tipo: "arquivar" | "restaurar"; taskId: string; titulo?: string | null };

export function JanelaDoMotivo({ pedido, aoFechar }: { pedido: PedidoDeMotivo | null; aoFechar: () => void }) {
  const queryClient = useQueryClient();
  const [motivo, setMotivo] = useState("");
  const [salvando, setSalvando] = useState(false);
  const arquivar = pedido?.tipo === "arquivar";
  const fechar = () => { if (salvando) return; setMotivo(""); aoFechar(); };

  const confirmar = async () => {
    if (!pedido || !motivoValido(motivo)) return;
    setSalvando(true);
    try {
      await (arquivar ? arquivarTarefa : restaurarTarefa)(db, pedido.taskId, motivo);
      toast.success(arquivar ? "Tarefa arquivada. Ela saiu das listas e pode ser restaurada em Trabalho > Arquivadas." : "Tarefa restaurada. Ela volta às listas com o mesmo status e prazo.");
      for (const chave of LEITURAS_DO_ARQUIVO) void queryClient.invalidateQueries({ queryKey: [chave] });
      setMotivo("");
      aoFechar();
    } catch (e) {
      toast.error(arquivar ? "Não foi possível arquivar" : "Não foi possível restaurar", { description: e instanceof Error ? e.message : String(e) });
    } finally {
      setSalvando(false);
    }
  };

  return (
    <JanelaCentral
      aberta={Boolean(pedido)}
      onMudar={(a) => { if (!a) fechar(); }}
      titulo={arquivar ? "Arquivar tarefa" : "Restaurar tarefa"}
      descricao={pedido?.titulo || undefined}
      ajuda={arquivar
        ? "Arquivar tira a tarefa de Precisa de você, do quadro e das filas. Status, prazo e vínculos não mudam. O motivo fica no histórico, visível só para admin."
        : "Restaurar devolve a tarefa às listas com o mesmo status e prazo. O motivo fica no histórico."}
      largura="sm"
      rodape={
        <div className="flex flex-wrap items-center justify-end gap-2">
          <button type="button" className={botao.discreto} disabled={salvando} onClick={fechar}>Cancelar</button>
          <button type="button" className={arquivar ? botao.perigo : botao.primario} disabled={salvando || !motivoValido(motivo)} onClick={() => void confirmar()}>
            {salvando ? "Salvando…" : arquivar ? "Arquivar" : "Restaurar"}
          </button>
        </div>
      }
    >
      <label className="block space-y-1.5">
        <span className={texto.rotulo}>Motivo (obrigatório)</span>
        <textarea
          className={campoTexto}
          value={motivo}
          maxLength={500}
          autoFocus
          disabled={salvando}
          onChange={(e) => setMotivo(e.target.value)}
          placeholder={arquivar ? "Ex.: duplicada da pauta de 12/12" : "Ex.: arquivada por engano"}
          aria-invalid={motivo.length > 0 && !motivoValido(motivo)}
        />
        {motivo.length > 0 && !motivoValido(motivo) && <span className="text-[12px] text-destructive">Escreva pelo menos 3 caracteres.</span>}
      </label>
    </JanelaCentral>
  );
}

type TarefaArquivada = {
  id: string; title: string; status: string; due_date: string | null; completed_at: string | null; archived_at: string;
  project?: { name?: string | null; client?: { id?: string; full_name?: string | null; company_name?: string | null } | null } | null;
};

const PERIODOS = [
  { valor: "todos", rotulo: "Qualquer data" },
  { valor: "7", rotulo: "7 dias" },
  { valor: "30", rotulo: "30 dias" },
] as const;

export function TarefasArquivadas({ busca: buscaDaTela = "", filtroCliente = "", aoRestaurar }: {
  busca?: string; filtroCliente?: string; aoRestaurar: (p: PedidoDeMotivo) => void;
}) {
  const [busca, setBusca] = useState("");
  const [periodo, setPeriodo] = useState<(typeof PERIODOS)[number]["valor"]>("todos");
  const [aberto, setAberto] = useState<string | null>(null);

  const arquivadas = useQuery({
    queryKey: ["tarefas-arquivadas"],
    queryFn: async () => {
      const { data, error } = await db.from("tasks")
        .select("id, title, status, due_date, completed_at, archived_at, project:projects!tasks_project_id_fkey(name, client:profiles!projects_client_id_fkey(id, full_name, company_name))")
        .not("archived_at", "is", null)
        .is("deleted_at", null)
        .order("archived_at", { ascending: false })
        .limit(200);
      if (error) throw new Error(error.message);
      return (data || []) as TarefaArquivada[];
    },
  });
  const ids = useMemo(() => (arquivadas.data ?? []).map((t) => t.id), [arquivadas.data]);

  const historico = useQuery({
    queryKey: ["tarefas-historico", ids.join(",")],
    enabled: ids.length > 0,
    queryFn: async () => {
      const linhas: EntradaDoHistorico[] = [];
      for (let i = 0; i < ids.length; i += 100) {
        const { data, error } = await db.from("task_history")
          .select("id, task_id, action, reason, actor, created_at")
          .in("task_id", ids.slice(i, i + 100))
          .order("created_at", { ascending: false })
          .limit(1000);
        if (error) throw new Error(error.message);
        linhas.push(...((data || []) as EntradaDoHistorico[]));
      }
      return linhas;
    },
  });

  const atores = useMemo(() => [...new Set((historico.data ?? []).map((h) => h.actor).filter(Boolean) as string[])].sort(), [historico.data]);
  const nomes = useQuery({
    queryKey: ["tarefas-historico-autores", atores.join(",")],
    enabled: atores.length > 0,
    queryFn: async () => {
      const { data, error } = await db.from("profiles").select("id, full_name").in("id", atores);
      if (error) throw new Error(error.message);
      return new Map<string, string>((data || []).map((p: any) => [String(p.id), p.full_name || "(sem nome)"]));
    },
  });
  const autor = (id?: string | null) => (id ? nomes.data?.get(id) ?? "alguém da equipe" : "sistema");

  const termo = `${buscaDaTela} ${busca}`.trim().toLowerCase();
  const visiveis = useMemo(() => {
    const limite = periodo === "todos" ? null : Date.now() - Number(periodo) * 86_400_000;
    return (arquivadas.data ?? []).filter((t) => {
      const cliente = t.project?.client ? (t.project.client.company_name || t.project.client.full_name || "") : "";
      if (filtroCliente && cliente !== filtroCliente) return false;
      if (limite !== null && new Date(t.archived_at).getTime() < limite) return false;
      if (!termo) return true;
      const motivo = ultimoArquivamento(historico.data ?? [], t.id)?.reason ?? "";
      return [t.title, cliente, t.project?.name, motivo].filter(Boolean).join(" ").toLowerCase().includes(termo);
    });
  }, [arquivadas.data, historico.data, filtroCliente, periodo, termo]);

  if (arquivadas.isError) {
    return <EstadoDeErro titulo="Não foi possível ler as tarefas arquivadas." descricao={SEM_DADO} acao={<button type="button" className={juntar(botao.secundario, "h-8 px-3 text-[12px]")} onClick={() => void arquivadas.refetch()}>Tentar de novo</button>} />;
  }

  return (
    <section aria-label="Tarefas arquivadas" className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <CampoDeBusca valor={busca} onMudar={setBusca} placeholder="Buscar por título, cliente ou motivo" rotulo="Buscar nas arquivadas por título, cliente, projeto ou motivo" className="sm:max-w-[300px]" />
        <SeletorCompacto rotulo="Arquivada em" valor={periodo} onEscolher={(v) => setPeriodo(v as typeof periodo)} modo="segmentado" opcoes={PERIODOS.map((p) => ({ ...p }))} />
        <span className={juntar(texto.auxiliar, "ml-auto")}>{arquivadas.isLoading ? "Carregando…" : `${visiveis.length} de ${arquivadas.data?.length ?? 0}`}</span>
      </div>
      {historico.isError && <p className="text-[12px] text-warning">Histórico indisponível agora: motivo e autor aparecem como "{SEM_DADO}".</p>}
      {arquivadas.isLoading ? null : visiveis.length === 0 ? (
        <EstadoVazio compacto icone={<Archive className="h-5 w-5" />} titulo={arquivadas.data?.length ? "Nenhuma arquivada neste recorte." : "Nenhuma tarefa arquivada."} />
      ) : (
        <ul className={juntar(superficie.painel, "divide-y divide-border overflow-hidden")}>
          {visiveis.map((t) => {
            const cliente = t.project?.client ? (t.project.client.company_name || t.project.client.full_name) : null;
            const ultimo = ultimoArquivamento(historico.data ?? [], t.id);
            const semHistorico = historico.isError || historico.isLoading;
            const conclusao = rotuloConclusao(t);
            const linhas = historicoDaTarefa(historico.data ?? [], t.id);
            return (
              <li key={t.id} className="px-3.5 py-3">
                <div className="flex min-w-0 flex-wrap items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-medium text-foreground">{t.title}</p>
                    <p className={juntar(texto.auxiliar, "truncate")}>
                      {[cliente, t.project?.name].filter(Boolean).join(" · ") || "sem projeto"}
                      {t.due_date ? ` · prazo ${t.due_date.split("-").reverse().join("/")}` : ""}
                      {conclusao ? ` · ${conclusao}` : ""}
                    </p>
                    <p className="mt-1 text-[12px] leading-4 text-muted-foreground">
                      Arquivada em <span className="text-foreground">{dataHora(t.archived_at)}</span>
                      {" "}por <span className="text-foreground">{semHistorico ? SEM_DADO : ultimo ? autor(ultimo.actor) : SEM_DADO}</span>
                    </p>
                    <p className="mt-0.5 text-[12px] leading-4 text-muted-foreground">
                      Motivo: <span className="text-foreground">{semHistorico ? SEM_DADO : ultimo?.reason || SEM_DADO}</span>
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button type="button" className={juntar(botao.discreto, "h-8 px-2.5 text-[12px]")} aria-expanded={aberto === t.id} onClick={() => setAberto(aberto === t.id ? null : t.id)}>
                      <History className="mr-1 h-3.5 w-3.5" aria-hidden="true" />Histórico
                    </button>
                    <button type="button" className={juntar(botao.secundario, "h-8 px-2.5 text-[12px] text-primary")} onClick={() => aoRestaurar({ tipo: "restaurar", taskId: t.id, titulo: t.title })}>
                      <ArchiveRestore className="mr-1 h-3.5 w-3.5" aria-hidden="true" />Restaurar
                    </button>
                  </div>
                </div>
                {aberto === t.id && (
                  <ol className="mt-2 space-y-1 border-l border-border pl-3" aria-label={`Histórico de ${t.title}`}>
                    {semHistorico ? <li className={texto.auxiliar}>{historico.isLoading ? "Carregando…" : SEM_DADO}</li>
                      : linhas.length === 0 ? <li className={texto.auxiliar}>Sem registros.</li>
                        : linhas.map((h, i) => (
                          <li key={h.id ?? `${h.action}-${h.created_at}-${i}`} className="text-[12px] leading-4 text-muted-foreground">
                            <span className="font-medium text-foreground">{ROTULO_DA_ACAO[h.action as AcaoDoHistorico] ?? h.action}</span>
                            {" "}em {dataHora(h.created_at)} por {autor(h.actor)}
                            {h.reason ? <> · motivo: <span className="text-foreground">{h.reason}</span></> : null}
                          </li>
                        ))}
                  </ol>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

const pct = (n: number) => `${Math.round(n * 100)}%`;

/** Prazo pela data REAL de conclusão (últimos 30 dias). Sem base, "sem dado". */
export function IndicadoresDeConclusao({ filtroCliente = "" }: { filtroCliente?: string }) {
  const q = useQuery({
    queryKey: ["tarefas-indicadores"],
    queryFn: async () => {
      const desde = new Date(Date.now() - 30 * 86_400_000).toISOString();
      const [comData, semData] = await Promise.all([
        db.from("tasks")
          .select("id, status, due_date, completed_at, project:projects!tasks_project_id_fkey(client:profiles!projects_client_id_fkey(full_name, company_name))")
          .in("status", ["done", "completed"]).gte("completed_at", desde)
          .is("deleted_at", null).is("archived_at", null)
          .limit(2000),
        db.from("tasks").select("id", { count: "exact", head: true })
          .in("status", ["done", "completed"]).is("completed_at", null)
          .is("deleted_at", null).is("archived_at", null),
      ]);
      if (comData.error) throw new Error(comData.error.message);
      return { linhas: (comData.data || []) as any[], semDataTotal: semData.error ? null : (semData.count ?? null) as number | null };
    },
    staleTime: 60_000,
  });
  const linhas = useMemo(() => (q.data?.linhas ?? []).filter((t) => {
    if (!filtroCliente) return true;
    const c = t.project?.client;
    return (c ? c.company_name || c.full_name : "") === filtroCliente;
  }), [q.data, filtroCliente]);
  const n = indicadoresDeConclusao(linhas);
  const falhou = q.isError;

  return (
    <FaixaDeNumeros
      rotulo="Conclusão pela data real (30 dias)"
      tamanho="compacto"
      itens={[
        { rotulo: "Concluídas (30 dias)", valor: q.isLoading ? "…" : exibirValor(n.concluidas, String, falhou), apoio: "pela data real de conclusão" },
        { rotulo: "No prazo", valor: q.isLoading ? "…" : exibirValor(n.taxa, pct, falhou), apoio: falhou || n.taxa === null ? "sem base com prazo" : `${n.noPrazo} de ${n.noPrazo + n.atrasadas}`, ponto: "verde" },
        { rotulo: "Atrasadas", valor: q.isLoading ? "…" : exibirValor(n.atrasadas, String, falhou), ponto: n.atrasadas > 0 ? "alerta" : "neutro" },
        { rotulo: "Concluídas sem data registrada", valor: q.isLoading ? "…" : exibirValor(filtroCliente ? null : q.data?.semDataTotal, String, falhou), apoio: filtroCliente ? "total geral, sem recorte por cliente" : "antes de 16/12 ou sem registro", ponto: "neutro" },
      ]}
    />
  );
}
