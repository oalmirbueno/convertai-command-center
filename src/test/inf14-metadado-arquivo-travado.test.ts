import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * INF-14 (03/12/2026): tags e descrição editáveis em arquivo travado.
 * Sem Postgres local, o contrato é conferido no texto: a guarda nova é a de
 * 20260911230000 com UM bloco a mais no ramo UPDATE, e o bloco só libera
 * quando a diferença está em tags, description ou updated_at.
 */
const raiz = resolve(__dirname, "../..");
const ler = (p: string) => readFileSync(resolve(raiz, p), "utf8");
const NOVA = "supabase/migrations/20261203225926_metadado_de_arquivo_travado.sql";
const ANTIGA = "supabase/migrations/20260911230000_guarda_de_arquivos_le_pelo_definidor.sql";

function guarda(sql: string): string {
  const inicio = sql.indexOf("CREATE OR REPLACE FUNCTION public.files_secure_guard()");
  expect(inicio).toBeGreaterThanOrEqual(0);
  const fim = sql.indexOf("$function$;", inicio);
  return sql.slice(inicio, fim + "$function$;".length);
}

function bloco(fn: string): string {
  const inicio = fn.indexOf("  -- 03/12/2026 (INF-14)");
  const fim = fn.indexOf("  END IF;\n", inicio) + "  END IF;\n\n".length;
  expect(inicio).toBeGreaterThan(0);
  return fn.slice(inicio, fim);
}

describe("INF-14: files_secure_guard libera só metadado interno", () => {
  const nova = guarda(ler(NOVA));
  const antiga = guarda(ler(ANTIGA));

  it("é a definição de 20260911230000 mais um único bloco", () => {
    expect(nova.replace(bloco(nova), "")).toBe(antiga);
  });

  it("nenhuma migração depois de 20260911230000 redefine a guarda (fora esta)", () => {
    const posteriores = readdirSync(resolve(raiz, "supabase/migrations"))
      .filter((n: string) => n.slice(0, 14) > "20260911230000" && n.endsWith(".sql"))
      .filter((n: string) => ler(`supabase/migrations/${n}`).includes("FUNCTION public.files_secure_guard()"));
    expect(posteriores).toEqual(["20261203225926_metadado_de_arquivo_travado.sql"]);
  });

  it("libera só tags, description e updated_at, e nunca contrato assinado", () => {
    const b = bloco(nova);
    const listas = [...b.matchAll(/ARRAY\[([^\]]+)\]::text\[\]/g)].map((m) => m[1].replace(/\s/g, ""));
    expect(listas).toEqual(["'tags','description','updated_at'", "'tags','description','updated_at'"]);
    expect(b).toContain("to_jsonb(NEW) -");
    expect(b).toContain("to_jsonb(OLD) -");
    expect(b).toContain("COALESCE(OLD.source, '') <> 'contract-public'");
    expect(b).toMatch(/RETURN NEW;/);
    for (const proibida of ["caption", "file_name", "storage_", "sha256", "mime", "size_bytes", "version", "locked", "visibility", "approval", "parent", "revision", "client_id", "project_id", "folder"]) {
      expect(b.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n")).not.toContain(proibida);
    }
  });

  it("o bloco fica no ramo UPDATE, depois do DELETE e antes das recusas de travado e em revisão", () => {
    const iBloco = nova.indexOf("-- 03/12/2026 (INF-14)");
    const iDelete = nova.indexOf("IF TG_OP = 'DELETE' THEN");
    const iUltimaTravada = nova.lastIndexOf("RAISE EXCEPTION 'terminal file versions are immutable'");
    const iUltimaRevisao = nova.lastIndexOf("RAISE EXCEPTION 'file versions under review or released are immutable'");
    const iEstado = nova.lastIndexOf("RAISE EXCEPTION 'approval state can only change through guarded functions'");
    expect(iDelete).toBeLessThan(iBloco);
    expect(iBloco).toBeLessThan(iUltimaTravada);
    expect(iBloco).toBeLessThan(iUltimaRevisao);
    expect(iBloco).toBeLessThan(iEstado);
  });

  it("tags e description não entram na impressão digital da aprovação", () => {
    const sql = ler("supabase/migrations/20260731175633_meta_oauth_foundation.sql");
    const inicio = sql.indexOf("CREATE OR REPLACE FUNCTION public.editorial_compute_approval_fingerprint(");
    const fim = sql.indexOf("$$;", inicio);
    const fp = sql.slice(inicio, fim);
    expect(fp).not.toMatch(/\btags\b/);
    expect(fp).not.toMatch(/\bdescription\b/);
    expect(fp).not.toMatch(/public\.files\b/);
  });

  it("não escreve dado ao aplicar (só CREATE OR REPLACE da guarda)", () => {
    const semComentario = ler(NOVA).split("\n").filter((l) => !l.trim().startsWith("--")).join("\n");
    expect(semComentario).not.toMatch(/^\s*(UPDATE|INSERT|DELETE|ALTER|DROP)\b/m);
    expect((semComentario.match(/CREATE OR REPLACE FUNCTION/g) ?? []).length).toBe(1);
  });
});
