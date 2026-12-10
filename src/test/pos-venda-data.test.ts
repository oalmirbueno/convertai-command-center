import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { loadSnapshot, readPages } from "@/features/pos-venda/data";

const calls = vi.hoisted(() => [] as { table: string; columns: string }[]);
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: (table: string) => ({ select: (columns: string, options: { head?: boolean }) => {
  calls.push({ table, columns });
  const result = { data: [], count: 0, error: null };
  const builder = { is: () => builder, order: () => builder, range: async () => result };
  return options.head ? Promise.resolve(result) : builder;
} }) } }));

describe("leitura mínima e paginada", () => {
  it("lê todas as fontes com campos explícitos, sem contatos nem texto das mensagens", async () => {
    calls.length = 0;
    const data = await loadSnapshot();
    expect(data.counts).toEqual({ events: 0, integrations: 0 });
    expect(calls).toHaveLength(12);
    for (const call of calls) {
      expect(call.columns).not.toContain("*");
      for (const forbidden of ["email", "email_cobranca", "whatsapp", "telefone", "phone", "portal_password", "first_access_token", "texto"]) expect(call.columns.split(",")).not.toContain(forbidden);
    }
    expect(calls.find((c) => c.table === "profiles")?.columns).toContain("plan_status");
    const grant = readFileSync(resolve(__dirname, "../../supabase/migrations/20260809044000_profile_select_allowlist.sql"), "utf8").split("GRANT SELECT (")[1].split(") ON")[0].split(",").map((field) => field.trim());
    for (const field of calls.find((c) => c.table === "profiles")!.columns.split(",")) expect(grant).toContain(field);
    expect(calls.find((c) => c.table === "commercial_lead_messages")?.columns).toBe("id,lead_id,direcao,canal,enviada_em");
  });
  it("continua quando o servidor impõe teto inferior à página pedida", async () => {
    const rows = Array.from({ length: 1101 }, (_, id) => ({ id }));
    const page = vi.fn(async (from: number, to: number) => ({ data: rows.slice(from, Math.min(to + 1, from + 200)), error: null, count: rows.length }));
    expect(await readPages("teste", page)).toEqual(rows);
    expect(page).toHaveBeenCalledTimes(6);
  });
  it("falha explicitamente ao invés de mostrar vazio ou total parcial", async () => {
    await expect(readPages("perfis", async () => ({ data: null, error: new Error("negado"), count: null }))).rejects.toThrow("Não foi possível ler perfis");
    await expect(readPages("perfis", async () => ({ data: [], error: null, count: 2 }))).rejects.toThrow("Leitura incompleta");
  });
});

describe("contrato Fase A sem escrita", () => {
  const root = resolve(__dirname, "../features/pos-venda");
  const files = readdirSync(root, { recursive: true }).map(String).filter((name) => /\.tsx?$/.test(name));
  it.each(files)("%s não contém credencial nem operação de escrita", (file) => {
    const source = readFileSync(resolve(root, file), "utf8");
    for (const forbidden of ["portal_password", "first_access_token", ".insert(", ".update(", ".upsert(", ".delete(", "functions.invoke"]) expect(source, file).not.toContain(forbidden);
    expect(source, file).not.toMatch(/\.(insert|update|upsert|delete|rpc)\s*\(/);
  });
  it("a montagem do pós-venda antecede os hooks do CRM e não existe no produto", () => {
    const source = readFileSync(resolve(__dirname, "../pages/AdminComercial.tsx"), "utf8");
    const wrapper = source.split("export default function AdminComercial()")[1].split("function AdminComercialLegado()")[0];
    expect(wrapper).toContain('aba === "pos-venda" && !naConta()');
    expect(wrapper.indexOf("<PosVenda")).toBeLessThan(wrapper.indexOf("<AdminComercialLegado"));
    expect(wrapper).not.toMatch(/useClients|useCaixaDoComercial|listarLeads/);
    expect(source).toContain('const AREAS_FORA_DA_CONTA: Aba[] = ["pos-venda",');
  });
});
