import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  arquivarPedido, arquivoDoPrecisaAusente, chaveDoPedidoDoDia, chaveDoPedidoDoDono, lerArquivados, motivoValido,
  restaurarPedido, separarArquivados, type ClienteRpc, type LeituraDoArquivo,
} from "@/lib/precisaArquivo";

const U1 = "11111111-1111-4111-8111-111111111111";
const U2 = "22222222-2222-4222-8222-222222222222";

describe("identidade por ocorrência: tela Hoje", () => {
  it("usa tipo + id UUID da linha de origem", () => {
    expect(chaveDoPedidoDoDia({ tipo: "aprovacao", chave: U1 })).toBe(`aprovacao:${U1}`);
    expect(chaveDoPedidoDoDia({ tipo: "mensagem", chave: U1.toUpperCase() })).toBe(`mensagem:${U1}`);
    expect(chaveDoPedidoDoDia({ tipo: "acesso", chave: U2 })).toBe(`acesso:${U2}`);
    expect(chaveDoPedidoDoDia({ tipo: "anuncio", chave: U2 })).toBe(`anuncio:${U2}`);
  });

  it("sem chave estável não é arquivável: fallback de índice, id literal, vínculo e outro", () => {
    expect(chaveDoPedidoDoDia({ tipo: "aprovacao", chave: "p3" })).toBeNull();
    expect(chaveDoPedidoDoDia({ tipo: "mensagem", chave: "modelo-lembrete-aprovacao" })).toBeNull();
    expect(chaveDoPedidoDoDia({ tipo: "vinculo", chave: U1 })).toBeNull();
    expect(chaveDoPedidoDoDia({ tipo: "outro", chave: U1 })).toBeNull();
    expect(chaveDoPedidoDoDia({ tipo: "aprovacao", chave: "" })).toBeNull();
  });
});

describe("identidade por ocorrência: caixa da Esteira", () => {
  it("aprovação e anúncio: uma linha por ocorrência", () => {
    expect(chaveDoPedidoDoDono({ chave: `aprovacao:${U1}`, quando: null })).toBe(`aprovacao:${U1}`);
    expect(chaveDoPedidoDoDono({ chave: `anuncio:${U2}`, quando: "2026-12-16T10:00:00Z" })).toBe(`anuncio:${U2}`);
  });

  it("vínculo e rejeição levam o instante: nova ocorrência = chave nova", () => {
    const a = chaveDoPedidoDoDono({ chave: `rejeicao:trabalho:${U1}`, quando: "2026-12-15T10:00:00.000Z" });
    const b = chaveDoPedidoDoDono({ chave: `rejeicao:trabalho:${U1}`, quando: "2026-12-16T09:00:00.000Z" });
    expect(a).toBe(`rejeicao:trabalho:${U1}@${Date.parse("2026-12-15T10:00:00.000Z")}`);
    expect(b).not.toBe(a);
    // O mesmo instante em outro formato dá a mesma chave (estável).
    expect(chaveDoPedidoDoDono({ chave: `rejeicao:trabalho:${U1}`, quando: "2026-12-15T07:00:00-03:00" })).toBe(a);
    expect(chaveDoPedidoDoDono({ chave: `vinculo:${U2}`, quando: "2026-12-16T09:00:00Z" })).toMatch(/^vinculo:.+@\d+$/);
  });

  it("vínculo ou rejeição sem data, prefixo desconhecido ou caractere inválido: não arquivável", () => {
    expect(chaveDoPedidoDoDono({ chave: `vinculo:${U2}`, quando: null })).toBeNull();
    expect(chaveDoPedidoDoDono({ chave: `rejeicao:arquivo:${U1}`, quando: "ontem" })).toBeNull();
    expect(chaveDoPedidoDoDono({ chave: `outra:${U1}`, quando: null })).toBeNull();
    expect(chaveDoPedidoDoDono({ chave: "aprovacao:", quando: null })).toBeNull();
    expect(chaveDoPedidoDoDono({ chave: "aprovacao:a b", quando: null })).toBeNull();
  });
});

describe("separarArquivados", () => {
  const pedidos = [
    { chave: U1, tipo: "aprovacao" as const },
    { chave: "p1", tipo: "aprovacao" as const },
    { chave: U2, tipo: "aprovacao" as const },
  ];
  const leitura = (chaves: string[]): LeituraDoArquivo => ({ disponivel: true, itens: chaves.map((c) => ({ chave: c, arquivadoEm: "2026-12-16T12:00:00Z", motivo: "ok", autor: null })) });

  it("esconde só a ocorrência arquivada e mantém a ordem", () => {
    const s = separarArquivados(pedidos, chaveDoPedidoDoDia, leitura([`aprovacao:${U1}`]));
    expect(s.visiveis.map((p) => p.chave)).toEqual(["p1", U2]);
    expect(s.arquivados.map((a) => a.chave)).toEqual([`aprovacao:${U1}`]);
  });

  it("nunca esconde pedido sem chave, nem com o arquivo indisponível", () => {
    expect(separarArquivados(pedidos, chaveDoPedidoDoDia, leitura(["p1", "aprovacao:p1"])).visiveis).toHaveLength(3);
    expect(separarArquivados(pedidos, chaveDoPedidoDoDia, { disponivel: false, itens: leitura([`aprovacao:${U1}`]).itens }).visiveis).toHaveLength(3);
    expect(separarArquivados(pedidos, chaveDoPedidoDoDia, null).visiveis).toBe(pedidos);
  });

  it("pedido novo (outra ocorrência) aparece mesmo com o anterior arquivado", () => {
    const antiga = chaveDoPedidoDoDono({ chave: `vinculo:${U1}`, quando: "2026-12-15T10:00:00Z" })!;
    const s = separarArquivados([{ chave: `vinculo:${U1}`, quando: "2026-12-16T10:00:00Z" }], chaveDoPedidoDoDono, leitura([antiga]));
    expect(s.visiveis).toHaveLength(1);
    expect(s.arquivados).toHaveLength(0);
  });
});

describe("leitura e gravação", () => {
  it("motivo obrigatório (3 a 500)", () => {
    expect(motivoValido("  ")).toBe(false);
    expect(motivoValido("ok")).toBe(false);
    expect(motivoValido("feito")).toBe(true);
    expect(motivoValido("x".repeat(501))).toBe(false);
  });

  it("migration ausente: indisponível, sem lançar", async () => {
    const c: ClienteRpc = { rpc: async () => ({ data: null, error: { code: "PGRST202", message: "Could not find the function public.precisa_arquivados" } }) };
    expect(await lerArquivados(c, "hoje")).toEqual({ disponivel: false, itens: [] });
    expect(arquivoDoPrecisaAusente({ code: "42883", message: "x" })).toBe(true);
    expect(arquivoDoPrecisaAusente({ message: "function public.precisa_arquivados(text) does not exist" })).toBe(true);
    expect(arquivoDoPrecisaAusente({ code: "42501", message: "somente admin" })).toBe(false);
  });

  it("falha de rede ou permissão também não esconde nada", async () => {
    const quebra: ClienteRpc = { rpc: async () => { throw new Error("rede"); } };
    expect((await lerArquivados(quebra, "esteira")).disponivel).toBe(false);
    const negado: ClienteRpc = { rpc: async () => ({ data: null, error: { code: "42501", message: "somente admin" } }) };
    expect((await lerArquivados(negado, "esteira")).disponivel).toBe(false);
  });

  it("lê as ocorrências arquivadas da lista pedida", async () => {
    const rpc = vi.fn(async () => ({ data: [{ chave: `aprovacao:${U1}`, archived_at: "2026-12-16T12:00:00Z", reason: "tratado", actor: U2 }, { chave: "", archived_at: "x" }], error: null }));
    const r = await lerArquivados({ rpc }, "esteira");
    expect(rpc).toHaveBeenCalledWith("precisa_arquivados", { _lista: "esteira" });
    expect(r).toEqual({ disponivel: true, itens: [{ chave: `aprovacao:${U1}`, arquivadoEm: "2026-12-16T12:00:00Z", motivo: "tratado", autor: U2 }] });
  });

  it("arquivar/restaurar chamam a RPC com lista, chave e motivo aparado; nada é enviado sem motivo", async () => {
    const rpc = vi.fn(async () => ({ data: {}, error: null }));
    await arquivarPedido({ rpc }, "hoje", `aprovacao:${U1}`, "  já tratado  ");
    await restaurarPedido({ rpc }, "hoje", `aprovacao:${U1}`, "voltou");
    expect(rpc.mock.calls).toEqual([
      ["precisa_arquivar", { _lista: "hoje", _chave: `aprovacao:${U1}`, _reason: "já tratado" }],
      ["precisa_restaurar", { _lista: "hoje", _chave: `aprovacao:${U1}`, _reason: "voltou" }],
    ]);
    await expect(arquivarPedido({ rpc }, "hoje", `aprovacao:${U1}`, " ")).rejects.toThrow(/motivo/);
    await expect(arquivarPedido({ rpc }, "hoje", "sem chave", "motivo ok")).rejects.toThrow(/identidade/);
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it("erro do servidor chega à tela", async () => {
    const rpc = vi.fn(async () => ({ data: null, error: { code: "P0002", message: "item já arquivado" } }));
    await expect(arquivarPedido({ rpc }, "hoje", `aprovacao:${U1}`, "duplicado")).rejects.toThrow("item já arquivado");
  });
});

describe("contrato com o SQL", () => {
  const sql = readFileSync(resolve(__dirname, "../../supabase/migrations/20261216121000_precisa_arquivo.sql"), "utf8");
  it("o formato de chave do painel é o mesmo do banco", () => {
    expect(sql).toContain("'^[a-z_]+:[A-Za-z0-9:@._-]+$'");
  });
  it("não toca nas tabelas de origem nem resolve/aprova nada", () => {
    const semComentarios = sql.replace(/--.*$/gm, "");
    expect(semComentarios).not.toMatch(/\b(update|delete from|alter table)\s+public\.(operator_approvals|operator_task_links|ads_rotina_acoes|pedidos_de_acesso|tasks|editorial_files)\b/i);
    expect(semComentarios).not.toMatch(/resumo_do_dia/);
  });
});
