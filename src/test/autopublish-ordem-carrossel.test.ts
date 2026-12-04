import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { orderEditorialCarouselFiles, type EditorialMediaFile } from "@/lib/editorialMedia";

/**
 * INF-19 (04/12/2026): o carrossel A10 saiu no Instagram como 01, 05, 04, 03, 02.
 * Sem lâminas congeladas, o motor usa o fallback de
 * social_private.autopublish_storage_paths, que não lia "(n/N)" no nome e
 * desempatava por created_at. Este contrato trava o conserto no SQL e confere
 * que a chave de ordem do SQL dá a mesma ordem da Agenda (editorialMedia.ts).
 */
const SQL = readFileSync(
  resolve(process.cwd(), "supabase/migrations/20261204130000_carrossel_na_ordem_das_laminas.sql"),
  "utf8",
);

/** Os três padrões do COALESCE, na ordem em que aparecem no SQL (ARE do Postgres ~ RegExp do JS aqui). */
function padroesDoSql(): RegExp[] {
  const achados = [...SQL.matchAll(/substring\(child\.file_name FROM '([^']+)'\)/g)].map((m) => m[1]);
  return achados.map((p) => (p.startsWith("(?i)") ? new RegExp(p.slice(4), "i") : new RegExp(p)));
}

function chaveDoSql(nome: string): number {
  for (const re of padroesDoSql()) {
    const m = re.exec(nome);
    if (m) return Number(m[1]);
  }
  return 32000;
}

const arquivo = (id: string, file_name: string, created_at: string, parent: string | null = "raiz"): EditorialMediaFile =>
  ({ id, file_name, created_at, parent_file_id: parent, storage_path: null } as unknown as EditorialMediaFile);

function ordemDoSql(filhas: EditorialMediaFile[]): string[] {
  return [...filhas]
    .sort((a, b) =>
      chaveDoSql(a.file_name) - chaveDoSql(b.file_name) ||
      Date.parse(a.created_at as string) - Date.parse(b.created_at as string) ||
      a.id.localeCompare(b.id))
    .map((f) => f.id);
}

describe("INF-19: fallback do publicador lê a posição no nome", () => {
  it("o SQL lê (n/N) antes de card/slide/página e de N- no começo", () => {
    const padroes = padroesDoSql();
    expect(padroes).toHaveLength(3);
    expect(padroes[0].source).toContain("\\((\\d{1,4})\\s*\\/\\s*\\d+\\)");
    expect(padroes[1].flags).toContain("i");
    expect(SQL).toContain("ORDER BY order_index, created_at NULLS LAST, file_id");
    expect(SQL).toContain("ORDER BY asset.position"); // a lista congelada continua mandando
  });

  it("A10: filhas criadas na ordem inversa saem 2, 3, 4, 5", () => {
    const filhas = [
      arquivo("c5", "A10-limites-04-12-v2-01 (5/5)", "2026-12-03T20:41:51.563289Z"),
      arquivo("c4", "A10-limites-04-12-v2-01 (4/5)", "2026-12-03T20:41:51.640046Z"),
      arquivo("c3", "A10-limites-04-12-v2-01 (3/5)", "2026-12-03T20:41:51.640324Z"),
      arquivo("c2", "A10-limites-04-12-v2-01 (2/5)", "2026-12-03T20:41:51.750220Z"),
    ];
    expect(ordemDoSql(filhas)).toEqual(["c2", "c3", "c4", "c5"]);
  });

  it("A2: filhas já criadas em ordem continuam na mesma ordem", () => {
    const filhas = [
      arquivo("c2", "A2-dilema-06-12-01 (2/4)", "2026-12-03T20:02:39Z"),
      arquivo("c3", "A2-dilema-06-12-01 (3/4)", "2026-12-03T20:02:41Z"),
      arquivo("c4", "A2-dilema-06-12-01 (4/4)", "2026-12-03T20:02:43Z"),
    ];
    expect(ordemDoSql(filhas)).toEqual(["c2", "c3", "c4"]);
  });

  it("empate exato de created_at desempata por id, sempre igual", () => {
    const t = "2026-01-01T00:00:01Z";
    const filhas = [arquivo("b", "X (2/3)", t), arquivo("a", "X (2/3)", t), arquivo("c", "X (3/3)", t)];
    expect(ordemDoSql(filhas)).toEqual(["a", "b", "c"]);
  });

  it("fração absurda no nome não derruba a função (cai em 32000, sem overflow de int)", () => {
    expect(chaveDoSql("Arte (2147483648/2147483649)")).toBe(32000);
    expect(chaveDoSql("Arte (12345/9)")).toBe(32000);
    expect(chaveDoSql("Arte (3/9)")).toBe(3);
  });

  it("mesma ordem da Agenda (orderEditorialCarouselFiles) para nomes de todos os tipos", () => {
    const raiz = arquivo("raiz", "Peça 01", "2026-01-01T00:00:00Z", null);
    const filhas = [
      arquivo("f3", "Peça 01 (3/5)", "2026-01-01T00:00:01Z"),
      arquivo("f5", "Peça 01 (5/5)", "2026-01-01T00:00:02Z"),
      arquivo("f2", "Peça 01 (2/5)", "2026-01-01T00:00:09Z"),
      arquivo("f4", "Peça 01 (4/5)", "2026-01-01T00:00:03Z"),
      arquivo("c7", "Card 7", "2026-01-01T00:00:04Z"),
      arquivo("p6", "4-final", "2026-01-01T00:00:05Z"),
      arquivo("zb", "solto B", "2026-01-01T00:00:08Z"),
      arquivo("za", "solto A", "2026-01-01T00:00:07Z"),
    ];
    const daAgenda = orderEditorialCarouselFiles(raiz, filhas).slice(1).map((f) => f.id);
    expect(ordemDoSql(filhas)).toEqual(daAgenda);
  });
});
