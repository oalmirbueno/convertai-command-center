/**
 * Tarefas (16/12/2026): arquivamento auditável e data real de conclusão.
 * Arquivar/restaurar passam pelas RPCs archive_task/restore_task (admin, motivo
 * obrigatório, histórico em task_history). Nada aqui altera status nem prazos.
 * Indicadores de prazo usam completed_at, nunca updated_at.
 *
 * Motivo e autor ficam só em task_history (leitura somente admin); a linha de
 * tasks guarda apenas archived_at. Sem a migration aplicada, o painel detecta a
 * ausência (arquivoAusente) e esconde as ações, sem quebrar a tela.
 */
export const MOTIVO_MINIMO = 3;

export type TarefaComArquivo = { archived_at?: string | null };
export type TarefaComPrazo = { status?: string | null; due_date?: string | null; completed_at?: string | null };
export type SituacaoDePrazo = "no_prazo" | "atrasada" | "sem_dado" | "aberta";
export type AcaoDoHistorico = "archive" | "restore" | "complete" | "reopen";
export type EntradaDoHistorico = { id?: string; task_id: string; action: AcaoDoHistorico | string; reason?: string | null; actor?: string | null; created_at: string };

export const CONCLUIDA = new Set(["done", "completed"]);

export const ROTULO_DA_ACAO: Record<AcaoDoHistorico, string> = {
  archive: "Arquivada",
  restore: "Restaurada",
  complete: "Concluída",
  reopen: "Reaberta",
};

export function motivoValido(motivo: string | null | undefined): boolean {
  return (motivo ?? "").trim().length >= MOTIVO_MINIMO;
}

/** Remove arquivadas das listas operacionais (Precisa de você, Execução, Esteira). */
export function semArquivadas<T extends TarefaComArquivo>(lista: T[]): T[] {
  return lista.filter((t) => !t.archived_at);
}

export function estaArquivada(t: TarefaComArquivo | null | undefined): boolean {
  return Boolean(t?.archived_at);
}

type Rpc = { rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string; code?: string } | null }> };

async function chamar(cliente: Rpc, fn: "archive_task" | "restore_task", id: string, motivo: string) {
  if (!motivoValido(motivo)) throw new Error("Informe o motivo (mínimo de 3 caracteres).");
  const { data, error } = await cliente.rpc(fn, { _task_id: id, _reason: motivo.trim() });
  if (error) {
    if (arquivoAusente(error)) throw new Error("O arquivamento ainda não está disponível neste banco.");
    throw new Error(error.message);
  }
  return data;
}

export const arquivarTarefa = (c: Rpc, id: string, motivo: string) => chamar(c, "archive_task", id, motivo);
export const restaurarTarefa = (c: Rpc, id: string, motivo: string) => chamar(c, "restore_task", id, motivo);

/**
 * O erro indica que a migration 20261216120000 não está no banco (coluna, tabela
 * ou função inexistente)? Nesse caso a tela segue sem o recurso, não quebra.
 */
export function arquivoAusente(error: { code?: string | null; message?: string | null } | null | undefined): boolean {
  if (!error) return false;
  const code = String(error.code ?? "");
  if (["42703", "42P01", "42883", "PGRST200", "PGRST202", "PGRST204", "PGRST205"].includes(code)) return true;
  const msg = String(error.message ?? "").toLowerCase();
  return /(archived_at|completed_at|task_history|archive_task|restore_task)/.test(msg)
    && /(does not exist|could not find|schema cache|não existe)/.test(msg);
}

/** Última entrada de arquivamento da tarefa (motivo, autor e data), ou null. */
export function ultimoArquivamento(historico: EntradaDoHistorico[], taskId: string): EntradaDoHistorico | null {
  let achada: EntradaDoHistorico | null = null;
  for (const h of historico) {
    if (h.task_id !== taskId || h.action !== "archive") continue;
    if (!achada || h.created_at > achada.created_at) achada = h;
  }
  return achada;
}

/** Histórico de uma tarefa, do mais recente para o mais antigo. */
export function historicoDaTarefa(historico: EntradaDoHistorico[], taskId: string): EntradaDoHistorico[] {
  return historico.filter((h) => h.task_id === taskId).sort((a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0));
}

/** Data real de conclusão; null quando não há registro (concluídas antes de 16/12). */
export function dataDeConclusao(t: TarefaComPrazo): string | null {
  return t.status && CONCLUIDA.has(t.status) ? t.completed_at ?? null : null;
}

/** Situação de prazo pela conclusão real; sem completed_at ou due_date vira "sem_dado". */
export function situacaoDePrazo(t: TarefaComPrazo): SituacaoDePrazo {
  if (!t.status || !CONCLUIDA.has(t.status)) return "aberta";
  const feita = dataDeConclusao(t);
  if (!feita || !t.due_date) return "sem_dado";
  const limite = new Date(t.due_date.length <= 10 ? `${t.due_date}T23:59:59.999` : t.due_date);
  const fim = new Date(feita);
  if (Number.isNaN(limite.getTime()) || Number.isNaN(fim.getTime())) return "sem_dado";
  return fim.getTime() <= limite.getTime() ? "no_prazo" : "atrasada";
}

/** Taxa no prazo só sobre concluídas com dado; null quando não há base (exibir "sem dado"). */
export function taxaNoPrazo(lista: TarefaComPrazo[]): number | null {
  const s = lista.map(situacaoDePrazo).filter((x) => x === "no_prazo" || x === "atrasada");
  if (s.length === 0) return null;
  return s.filter((x) => x === "no_prazo").length / s.length;
}

export type IndicadoresDeConclusao = { concluidas: number; noPrazo: number; atrasadas: number; semDado: number; taxa: number | null };

/** Números das concluídas pela data real; abertas não entram. */
export function indicadoresDeConclusao(lista: TarefaComPrazo[]): IndicadoresDeConclusao {
  const r: IndicadoresDeConclusao = { concluidas: 0, noPrazo: 0, atrasadas: 0, semDado: 0, taxa: null };
  for (const t of lista) {
    const s = situacaoDePrazo(t);
    if (s === "aberta") continue;
    r.concluidas += 1;
    if (s === "no_prazo") r.noPrazo += 1;
    else if (s === "atrasada") r.atrasadas += 1;
    else r.semDado += 1;
  }
  const base = r.noPrazo + r.atrasadas;
  r.taxa = base ? r.noPrazo / base : null;
  return r;
}

export function rotuloConclusao(t: TarefaComPrazo): string {
  const d = dataDeConclusao(t);
  if (!t.status || !CONCLUIDA.has(t.status)) return "";
  return d ? `Concluída em ${new Date(d).toLocaleDateString("pt-BR")}` : "Concluída (sem data registrada)";
}
