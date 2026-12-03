import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * INF-14 (03/12/2026): post novo de mídia aprovada nasce Story/Reel quando pedido.
 * A migração remenda o corpo vivo (pg_get_functiondef) com um bloco antes do
 * trecho de 04/11/2026; aqui se confere que a âncora existe UMA vez na definição
 * do repo e que nenhum remendo posterior a altera, e o que o bloco libera.
 */
const raiz = resolve(__dirname, "../..");
const ler = (p: string) => readFileSync(resolve(raiz, p), "utf8").replace(/\r\n/g, "\n");
const NOVA = ler("supabase/migrations/20261203210100_post_novo_nasce_story_ou_reel.sql");
const BASE = ler("supabase/migrations/20261104130000_reagendar_post_aprovado_sem_trava.sql");
const entre = (s: string, a: string, b: string) => s.slice(s.indexOf(a) + a.length, s.indexOf(b, s.indexOf(a) + a.length));
const alvo = entre(NOVA, "_alvo text := $a$", "$a$;");
const novo = entre(NOVA, "_novo text := $b$", "$b$;");

describe("INF-14: save_approved_editorial_post_unlocked respeita story/reel no post novo", () => {
  it("a âncora de 04/11/2026 aparece uma vez na definição de 20261104130000", () => {
    expect(alvo.length).toBeGreaterThan(100);
    expect(BASE.split(alvo).length - 1).toBe(1);
  });

  it("os remendos de 11/11 não tocam a âncora", () => {
    for (const f of [
      "20261111143000_reabrir_publicacao_cancelada.sql",
      "20261111150000_cancelada_so_por_pessoa_na_cadeia.sql",
      "20261111150100_cancelada_troca_de_conta_e_cadeia_longa.sql",
    ]) {
      expect(ler(`supabase/migrations/${f}`)).not.toContain("IF _post_id IS NOT NULL THEN\n    SELECT post.title");
    }
  });

  it("o bloco só vale para post novo, story (imagem ou vídeo) e reel (só vídeo); o trecho antigo segue igual", () => {
    expect(novo.endsWith(alvo)).toBe(true);
    const bloco = novo.slice(0, novo.length - alvo.length);
    expect(bloco).toContain("IF _post_id IS NULL");
    expect(bloco).toContain("IN ('story', 'reel')");
    expect(bloco).toContain("_canonical_content_type IN ('static', 'video')");
    expect(bloco).toContain("lower(p_payload->>'content_type') = 'story'\n      OR _canonical_content_type = 'video'");
    expect(bloco).not.toContain("carousel'");
  });

  it("idempotente e sem escrita de dado", () => {
    expect(NOVA).toContain("IF position('03/12/2026 (INF-14)' IN _def) > 0 THEN\n    RETURN;");
    expect(NOVA).toContain("nao encontrado uma vez");
    const semComentario = NOVA.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n");
    expect(semComentario).not.toMatch(/^\s*(UPDATE|INSERT|DELETE|ALTER|DROP)\b/m);
  });
});
