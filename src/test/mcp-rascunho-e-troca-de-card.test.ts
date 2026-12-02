// MCP 2.52.0 (02/12/2026): rascunho privado do post e troca de card do carrossel.
// Contrato da migration (só aditiva, sem RLS nova, sem tocar no que o portal lê) e a regra de
// ordem da troca conferida contra a do painel. Dados sintéticos.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { orderEditorialCarouselFiles } from "@/lib/editorialMedia";
import { planoDaTroca } from "../../supabase/functions/mcp-server/modulos/carrossel-de-arquivos";
import { projetarRascunho } from "../../supabase/functions/_shared/rascunho-editorial";
import { instanteComFuso } from "../../supabase/functions/mcp-server/modulos/rascunho-editorial-entrada";

const ler = (caminho: string) => readFileSync(resolve(process.cwd(), caminho), "utf8").replace(/\r\n/g, "\n");
const MIGRATION = "supabase/migrations/20261202170302_rascunho_editorial_e_troca_de_card.sql";
/** O SQL sem os comentários (as frases do cabeçalho citam tabelas que a migration NÃO escreve). */
const sql = ler(MIGRATION).split("\n").filter((l) => !l.trim().startsWith("--")).join("\n");

describe("MCP 2.52 migration: rascunho editorial e troca de card", () => {
  it("é aditiva: só colunas novas em editorial_post_internal e duas funções", () => {
    expect(sql).not.toMatch(/\bDROP\s+(TABLE|COLUMN|FUNCTION|POLICY|TRIGGER|CONSTRAINT)\b/i);
    expect(sql).not.toMatch(/\b(DELETE\s+FROM|TRUNCATE)\b/i);
    expect(sql.match(/ALTER TABLE/g)).toHaveLength(1);
    expect(sql).toContain("ALTER TABLE public.editorial_post_internal");
    for (const coluna of ["rascunho_titulo", "rascunho_legenda", "rascunho_planejado_em", "rascunho_versao", "rascunho_post_versao", "rascunho_atualizado_em", "rascunho_atualizado_por"]) {
      expect(sql, coluna).toContain(`ADD COLUMN IF NOT EXISTS ${coluna} `);
    }
    expect(sql).toContain("rascunho_planejado_em timestamptz");
    expect(sql.match(/CREATE OR REPLACE FUNCTION public\.\w+/g)).toEqual([
      "CREATE OR REPLACE FUNCTION public.editar_rascunho_editorial",
      "CREATE OR REPLACE FUNCTION public.trocar_card_de_carrossel",
    ]);
  });

  it("não amplia RLS nem permissão: nenhuma política, nenhum GRANT de tabela, nada para anon", () => {
    expect(sql).not.toMatch(/\b(CREATE|ALTER|DROP)\s+POLICY\b/i);
    expect(sql).not.toMatch(/ROW LEVEL SECURITY/i);
    expect(sql).not.toMatch(/GRANT\s+(SELECT|INSERT|UPDATE|DELETE|ALL)\b/i);
    expect(sql).not.toMatch(/TO\s+(anon|PUBLIC|service_role)\b/i);
    expect(sql.match(/REVOKE ALL ON FUNCTION public\.\w+\([^)]*\)\s+FROM PUBLIC, anon;/g)).toHaveLength(2);
    expect(sql.match(/GRANT EXECUTE ON FUNCTION public\.\w+\([^)]*\)\s+TO authenticated;/g)).toHaveLength(2);
    // As duas rodam como a pessoa e recusam o próprio cliente e quem não tem o cliente na carteira.
    expect(sql.match(/public\.editorial_staff_can_access_client\(/g)).toHaveLength(2);
    expect(sql.match(/client_id <> _actor/g)).toHaveLength(2);
    expect(sql).toContain("WHERE client_id = _cliente");
    expect(sql.match(/SET search_path TO ''/g)).toHaveLength(2);
  });

  it("o rascunho só escreve em editorial_post_internal: portal, publicações, eventos e aprovação intactos", () => {
    const inicio = sql.indexOf("FUNCTION public.editar_rascunho_editorial");
    const fim = sql.indexOf("FUNCTION public.trocar_card_de_carrossel");
    const rascunho = sql.slice(inicio, fim);
    expect(rascunho.match(/\bUPDATE\s+public\.\w+/g)).toEqual(["UPDATE public.editorial_post_internal"]);
    expect(rascunho).not.toMatch(/\bINSERT\s+INTO\b/i);
    expect(rascunho).not.toMatch(/approval_fingerprint\s*=/);
    for (const intocado of ["default_caption", "title =", "scheduled_at", "editorial_events", "file_approval_events", "storage."]) {
      expect(rascunho, intocado).not.toContain(intocado);
    }
    // Versão, travas e as recusas de conteúdo encaminhado.
    expect(rascunho).toContain("PERFORM public.editorial_lock_task_sync();");
    expect(rascunho).toContain("_interno.rascunho_versao IS DISTINCT FROM p_expected_version");
    expect(rascunho.match(/FOR UPDATE;/g)!.length).toBeGreaterThanOrEqual(2);
    expect(rascunho).not.toContain("_interno.approval_fingerprint IS NOT NULL");
    expect(rascunho).toContain("_arquivo.visibility IS DISTINCT FROM 'internal'");
    expect(rascunho).toContain("publication.status <> 'cancelled'");
    expect(rascunho).toContain("trabalho.entrega_status IS NOT NULL");
    expect(rascunho).toContain("(Z|[+-]\\d{2}:\\d{2})$");
  });

  it("a troca de card é uma transação só, com a raiz e os cards travados, sem apagar nem mexer em aprovação ou storage", () => {
    const troca = sql.slice(sql.indexOf("FUNCTION public.trocar_card_de_carrossel"));
    expect(troca).toMatch(/AND \(id IN \(p_root_file_id, p_card_antigo_id, p_card_novo_id\)\s+OR parent_file_id = p_root_file_id\)\s+ORDER BY id\s+FOR UPDATE/);
    expect(troca.match(/\bUPDATE\s+public\.\w+/g)).toEqual(["UPDATE public.files", "UPDATE public.files"]);
    expect(troca).not.toMatch(/\bINSERT\s+INTO\b/i);
    for (const intocado of ["visibility =", "approval_status =", "locked_at =", "storage_path =", "storage_bucket =", "file_url =", "archived_at =", "storage.objects"]) {
      expect(troca, intocado).not.toContain(intocado);
    }
    expect(troca).toContain("IF p_card_antigo_id = p_root_file_id THEN");
    expect(troca).toContain("_antigo.parent_file_id IS DISTINCT FROM _raiz.id");
    expect(troca).toContain("_novo.project_id IS DISTINCT FROM _raiz.project_id");
    expect(troca).toContain("'image/png', 'image/jpeg', 'image/jpg', 'image/webp'");
    expect(troca).toContain("O carrossel mudou desde a leitura");
  });
});

describe("MCP 2.52 regras", () => {
  const base = {
    client_id: "c", project_id: "p", parent_file_id: null as string | null, revision_of_file_id: null, file_type: "carrossel", folder: "materiais",
    mime_type: "image/png", status: "ready", archived_at: null, visibility: "internal",
    agency_approval_status: "not_requested", approval_status: "none", locked_at: null,
  };

  it("a ordem depois da troca é a que o painel mostra (orderEditorialCarouselFiles)", () => {
    const raiz = { ...base, id: "r", file_name: "Black", storage_path: "c/r/v1/arte.png", created_at: "2026-11-19T10:00:00Z" };
    const filhos = [2, 3, 4, 5].map((n) => ({
      ...base, id: `f${n}`, parent_file_id: "r", file_name: `Black (${n}/5)`, storage_path: `c/f${n}/v1/arte.png`, created_at: `2026-11-19T10:0${9 - n}:00Z`,
    }));
    const novo = { ...base, id: "n", file_type: null, folder: "entregas", file_name: "card novo.png", storage_path: "c/n/v1/arte.png", created_at: "2026-12-01T10:00:00Z" };
    const plano = planoDaTroca("r", "f4", "n", raiz, filhos, filhos[2], novo, false, () => true);
    expect(plano.problemas).toEqual([]);
    expect(plano.posicao).toBe(4);
    expect(plano.total).toBe(5);
    expect(plano.ordem_confere).toBe(true);
    const depois = filhos.map((f) => (f.id === "f4" ? { ...novo, parent_file_id: "r", file_name: plano.nome_do_novo! } : f));
    expect(orderEditorialCarouselFiles(raiz, depois).map((f) => f.id)).toEqual(["r", "f2", "f3", "n", "f5"]);
    expect(plano.ordem_depois).toEqual(["r", "f2", "f3", "n", "f5"]);
    // O nome com que o antigo sai não vira número de ordem se ele for reagrupado.
    expect(plano.nome_do_antigo).toBe("Black · substituído (era a posição 4)");
    // A capa não troca.
    expect(planoDaTroca("r", "r", "n", raiz, filhos, raiz, novo, false, () => true).problemas[0]).toContain("a capa é a raiz do carrossel");
  });

  it("data com fuso explícito e projeção só de rascunho vigente", () => {
    expect(instanteComFuso("2026-12-10T09:30:00-03:00")).toBe(Date.parse("2026-12-10T12:30:00Z"));
    expect(instanteComFuso("2026-12-10T09:30:00")).toBeNull();
    const r = { rascunho_titulo: "Novo", rascunho_legenda: "L1\nL2", rascunho_planejado_em: "2026-12-10T12:30:00+00:00", rascunho_versao: 1, rascunho_post_versao: 7, approval_fingerprint: null };
    const arquivo = { parent_file_id: null, archived_at: null, visibility: "internal", agency_approval_status: "not_requested", approval_status: "none", locked_at: null };
    const fatos = { production_status: "ready", version: 7, arquivo, cards: [], publicacoes: [] as string[], trabalho: null };
    const semData = { titulo: "Do post", legenda: "Do post", data: null, data_confirmada: false };
    expect(projetarRascunho(semData, r, fatos)).toMatchObject({ titulo: "Novo", legenda: "L1\nL2", data: "2026-12-10T12:30:00+00:00", data_confirmada: false });
    expect(projetarRascunho(semData, r, { ...fatos, publicacoes: ["planned"] })).toEqual({ ...semData, rascunho: null });
    expect(projetarRascunho(semData, r, { ...fatos, version: 8 })).toEqual({ ...semData, rascunho: null });
  });

  it("a grade de Redes projeta o rascunho e mantém a precedência da data real", () => {
    const grade = ler("supabase/functions/mesa-instagram/index.ts");
    expect(grade).toContain('from "../_shared/rascunho-editorial.ts"');
    expect(grade).toContain("const rascunhos = await rascunhosDosPosts(clientId, posts, trabPorPost);");
    expect(grade).toContain("const data = (pub && (pub.scheduled_at as string)) || (t && (t.publicar_em as string)) || null;");
    expect(grade).toContain("projetarRascunho(");
    // Sem a migration (ou com erro de leitura), a grade segue sem rascunho.
    expect(grade).toContain("if (error) return {};");
  });
});
