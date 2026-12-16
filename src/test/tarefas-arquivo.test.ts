import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  arquivarTarefa, restaurarTarefa, semArquivadas, situacaoDePrazo, taxaNoPrazo, dataDeConclusao, rotuloConclusao,
  arquivoAusente, ultimoArquivamento, historicoDaTarefa, indicadoresDeConclusao,
} from "@/lib/tarefasArquivo";
import { exibirValor, numeroOuNulo, somaOuNulo, SEM_DADO } from "@/lib/semDado";
import { vinculoEncerrado } from "@/lib/execucaoVinculos";

describe("migration ausente não quebra a tela", () => {
  it("reconhece coluna, tabela e função inexistentes", () => {
    expect(arquivoAusente({ code: "42703", message: "column tasks.archived_at does not exist" })).toBe(true);
    expect(arquivoAusente({ code: "PGRST202", message: "Could not find the function public.archive_task" })).toBe(true);
    expect(arquivoAusente({ code: "PGRST205", message: "Could not find the table 'public.task_history' in the schema cache" })).toBe(true);
    expect(arquivoAusente({ message: 'column "completed_at" does not exist' })).toBe(true);
  });
  it("não confunde permissão ou rede com ausência", () => {
    expect(arquivoAusente({ code: "42501", message: "somente admin pode arquivar" })).toBe(false);
    expect(arquivoAusente({ message: "Failed to fetch" })).toBe(false);
    expect(arquivoAusente(null)).toBe(false);
  });
  it("RPC ausente vira mensagem clara", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: null, error: { code: "PGRST202", message: "Could not find the function public.archive_task(_reason, _task_id)" } });
    await expect(arquivarTarefa({ rpc }, "t1", "duplicada")).rejects.toThrow(/não está disponível/);
  });
});

describe("histórico do arquivo", () => {
  const h = [
    { task_id: "a", action: "archive", reason: "primeira", actor: "u1", created_at: "2026-12-10T10:00:00Z" },
    { task_id: "a", action: "restore", reason: "engano", actor: "u1", created_at: "2026-12-11T10:00:00Z" },
    { task_id: "a", action: "archive", reason: "duplicada", actor: "u2", created_at: "2026-12-12T10:00:00Z" },
    { task_id: "b", action: "archive", reason: "outra", actor: "u3", created_at: "2026-12-13T10:00:00Z" },
  ];
  it("pega o arquivamento mais recente da tarefa certa", () => {
    expect(ultimoArquivamento(h, "a")?.reason).toBe("duplicada");
    expect(ultimoArquivamento(h, "c")).toBeNull();
  });
  it("ordena do mais recente para o mais antigo, só da tarefa", () => {
    expect(historicoDaTarefa(h, "a").map((x) => x.action)).toEqual(["archive", "restore", "archive"]);
  });
});

describe("Execução: arquivada sai de Precisa de você", () => {
  it("vínculo de tarefa arquivada fica encerrado, sem mudar o vínculo", () => {
    const link = Object.freeze({ kanban_task_id: "t", status: "awaiting_input" });
    expect(vinculoEncerrado(link, new Map([["t", { status: "todo", archived_at: "2026-12-16T10:00:00Z" }]]), true)).toBe(true);
    expect(vinculoEncerrado(link, new Map([["t", { status: "todo", archived_at: null }]]), true)).toBe(false);
  });
  it("a tela liga as ações às RPCs, só para admin e só com a migration", () => {
    const pagina = readFileSync(resolve(__dirname, "../pages/AdminExecucao.tsx"), "utf8");
    expect(pagina).toContain("const podeArquivar = ehAdmin && arquivoNoBanco");
    expect(pagina).toContain('arquivoNoBanco ? ", archived_at, completed_at" : ""');
    expect(pagina).toContain('consulta.is("archived_at", null)');
    expect(pagina).toContain("<JanelaDoMotivo");
    expect(pagina).toContain("<TarefasArquivadas");
    // Indicador de prazo nunca por updated_at.
    const componente = readFileSync(resolve(__dirname, "../components/execucao/ArquivoDeTarefas.tsx"), "utf8");
    expect(componente).not.toMatch(/updated_at/);
    expect(componente).toContain('gte("completed_at"');
    // Gravação só pelas RPCs: nada de update direto em archived_at no front.
    expect(componente).not.toMatch(/update\(\s*\{[^}]*archived_at/);
    expect(pagina).not.toMatch(/update\(\s*\{[^}]*archived_at/);
  });
});

describe("indicadores pela data real", () => {
  it("separa no prazo, atrasada e sem dado; ignora abertas", () => {
    const n = indicadoresDeConclusao([
      { status: "done", due_date: "2026-12-10", completed_at: "2026-12-09T10:00:00Z" },
      { status: "completed", due_date: "2026-12-10", completed_at: "2026-12-12T10:00:00Z" },
      { status: "done", due_date: "2026-12-10", completed_at: null },
      { status: "done", due_date: null, completed_at: "2026-12-09T10:00:00Z" },
      { status: "todo", due_date: "2026-12-10" },
    ]);
    expect(n).toEqual({ concluidas: 4, noPrazo: 1, atrasadas: 1, semDado: 2, taxa: 0.5 });
  });
  it("sem base com prazo, taxa é null (tela mostra sem dado)", () => {
    expect(indicadoresDeConclusao([{ status: "done", completed_at: null }]).taxa).toBeNull();
    expect(exibirValor(indicadoresDeConclusao([]).taxa)).toBe(SEM_DADO);
  });
});

describe("arquivo de tarefas", () => {
  it("exige motivo e não chama a RPC sem ele", async () => {
    const rpc = vi.fn();
    await expect(arquivarTarefa({ rpc }, "t1", "  ")).rejects.toThrow(/motivo/i);
    expect(rpc).not.toHaveBeenCalled();
  });
  it("chama archive/restore com motivo aparado e propaga erro de permissão", async () => {
    const rpc = vi.fn().mockResolvedValueOnce({ data: { id: "t1" }, error: null }).mockResolvedValueOnce({ data: null, error: { message: "somente admin pode restaurar" } });
    await arquivarTarefa({ rpc }, "t1", " duplicada ");
    expect(rpc).toHaveBeenCalledWith("archive_task", { _task_id: "t1", _reason: "duplicada" });
    await expect(restaurarTarefa({ rpc }, "t1", "voltou")).rejects.toThrow(/admin/);
  });
  it("filtra arquivadas", () => {
    expect(semArquivadas([{ id: 1, archived_at: null }, { id: 2, archived_at: "2026-12-16" }]).map((t) => t.id)).toEqual([1]);
  });
});

describe("prazo pela conclusão real", () => {
  it("usa completed_at e ignora updated_at", () => {
    const t = { status: "done", due_date: "2026-12-10", completed_at: "2026-12-09T15:00:00Z", updated_at: "2026-12-20T00:00:00Z" };
    expect(situacaoDePrazo(t)).toBe("no_prazo");
    expect(situacaoDePrazo({ ...t, completed_at: "2026-12-12T15:00:00Z" })).toBe("atrasada");
  });
  it("concluída sem data registrada é sem_dado, não no prazo", () => {
    expect(situacaoDePrazo({ status: "completed", due_date: "2026-12-10", completed_at: null })).toBe("sem_dado");
    expect(rotuloConclusao({ status: "done", completed_at: null })).toMatch(/sem data/);
  });
  it("reaberta não tem conclusão", () => {
    expect(dataDeConclusao({ status: "in_progress", completed_at: "2026-12-01" })).toBeNull();
    expect(situacaoDePrazo({ status: "todo" })).toBe("aberta");
  });
  it("taxa sem base é null", () => {
    expect(taxaNoPrazo([{ status: "done", completed_at: null, due_date: "2026-12-01" }])).toBeNull();
    expect(taxaNoPrazo([{ status: "done", completed_at: "2026-12-01T10:00:00Z", due_date: "2026-12-01" }, { status: "done", completed_at: "2026-12-05T10:00:00Z", due_date: "2026-12-01" }])).toBe(0.5);
  });
});

describe("sem dado na tela do cliente", () => {
  it("preserva zero real e marca ausência/falha", () => {
    expect(exibirValor(0)).toBe("0");
    expect(exibirValor("0")).toBe("0");
    expect(exibirValor(null)).toBe(SEM_DADO);
    expect(exibirValor(undefined)).toBe(SEM_DADO);
    expect(exibirValor("")).toBe(SEM_DADO);
    expect(exibirValor("abc")).toBe(SEM_DADO);
    expect(exibirValor(10, String, true)).toBe(SEM_DADO);
    expect(numeroOuNulo(Infinity)).toBeNull();
    expect(somaOuNulo([null, undefined])).toBeNull();
    expect(somaOuNulo([0, null])).toBe(0);
  });
});
