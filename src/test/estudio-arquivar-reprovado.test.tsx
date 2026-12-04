import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createElement as h } from "react";
import { MemoryRouter } from "react-router-dom";

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: () => Promise.resolve({ data: null, error: null }),
    from: () => ({}),
    functions: { invoke: () => Promise.resolve({ data: null, error: null }) },
    channel: () => ({ on: () => ({ subscribe: () => ({}) }), subscribe: () => ({}) }),
    removeChannel: () => Promise.resolve("ok"),
  },
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn(), loading: vi.fn() } }));

import { estadoDoArquivo, marcadorDaRodada, trabalhoArquivado } from "../../supabase/functions/_shared/arquivo-da-reprovacao";
import {
  darBaixaNaEntrega,
  ErroDoArquivo,
  type DependenciasDaBaixa,
  type RespostaDaBaixa,
  type TrabalhoParaBaixa,
} from "../../supabase/functions/estudio-arte/modulos/baixa-da-entrega";
import { comBaixasDoEstudio } from "@/components/mesa/baixaDoEstudio";
import { situacaoDoItem } from "@/components/mesa/EstudioSituacao";
import { corpoDoArquivarReprovado, corpoDoReabrir } from "@/components/mesa/estudioUtil";
import EstudioEntrega from "@/components/mesa/EstudioEntrega";

/**
 * Revisão do PR #174 (04/12/2026): baixa da entrega reprovada em tabela própria, por trabalho e rodada.
 * Ids fictícios. O banco é simulado com a mesma regra da função SQL estudio_arquivar_entrega_reprovada;
 * a própria migration é conferida como texto no fim.
 */

const CLIENTE = "00000000-0000-4000-8000-0000000000c1";
const OUTRO = "00000000-0000-4000-8000-0000000000c2";
const REPROVADA = "00000000-0000-4000-8000-0000000000a1";
const SUBSTITUTA = "00000000-0000-4000-8000-0000000000a2";
const EQUIPE = "00000000-0000-4000-8000-0000000000e1";
const TAREFA = "00000000-0000-4000-8000-0000000000f1";
const POST = "00000000-0000-4000-8000-0000000000b1";

type Linha = Record<string, unknown> & { id: string; client_id: string; entrega_rodada: number; atualizado_em: string };

const linha = (extra: Partial<Linha> = {}): Linha => ({
  id: REPROVADA,
  client_id: CLIENTE,
  task_id: TAREFA,
  post_id: POST,
  tipo: "social",
  origem: "mesa",
  status: "pronto",
  entrega_status: "reprovado",
  entrega_rodada: 3,
  file_ids: ["f-velho"],
  direcao: { conceito: "x", cards: [{ ordem: 1 }] },
  atualizado_em: "2026-11-20T10:00:00.000Z",
  ...extra,
});

/**
 * Banco simulado: estudio_trabalhos (só leitura para a ação) e estudio_entrega_arquivos (a única escrita).
 * `chamarFuncao` reproduz a função SQL: confere cliente, tipo, origem, entrega e rodada, e grava só na tabela nova.
 */
function bancoFalso(trabalhos: Linha[], opcoes: { acesso?: boolean } = {}) {
  const rows = new Map(trabalhos.map((t) => [t.id, structuredClone(t)]));
  const baixas = new Map<string, { trabalho_id: string; rodada: number; client_id: string; arquivado_em: string; arquivado_por: string; motivo: string | null; desarquivado_em: string | null; desarquivado_por: string | null }>();
  const chamadas: Array<Record<string, unknown>> = [];
  const auditoria: Array<{ desfazer: boolean; mudou: boolean; ok: boolean; codigo?: string; rodada: number }> = [];
  let relogio = 0;
  const agora = () => `2026-12-04T12:00:0${relogio++}.000Z`;

  const deps: DependenciasDaBaixa = {
    lerComAcesso: async (id) => {
      const t = rows.get(id);
      if (!t) throw new ErroDoArquivo(404, "trabalho_inexistente", "não achou");
      if (opcoes.acesso === false) throw new ErroDoArquivo(403, "sem_acesso_ao_cliente", "sem acesso");
      const legado = ((t.direcao as Record<string, Record<string, unknown>> | undefined)?.arte_rapida?.arquivada_em as string | undefined) ?? null;
      return { ...(structuredClone(t) as unknown as TrabalhoParaBaixa), arte_rapida_arquivada_em: legado };
    },
    chamarFuncao: async (a) => {
      chamadas.push(a);
      const t = rows.get(a.p_trabalho_id);
      if (!t || t.client_id !== a.p_client_id) return { ok: false, codigo: "trabalho_inexistente", mensagem: "x" };
      const legado = ((t.direcao as Record<string, Record<string, unknown>> | undefined)?.arte_rapida?.arquivada_em as string | undefined) ?? null;
      const base = { trabalho_id: t.id, client_id: t.client_id, task_id: t.task_id as string | null, post_id: t.post_id as string | null, entrega_status: t.entrega_status as string | null, entrega_rodada: t.entrega_rodada, rodada: a.p_rodada, arte_rapida_arquivada_em: legado };
      if (t.tipo !== "social") return { ...base, ok: false, codigo: "anuncio" };
      if (t.origem !== "mesa") return { ...base, ok: false, codigo: "laboratorio" };
      const chave = `${t.id}:${a.p_rodada}`;
      const atual = baixas.get(chave);
      if (a.p_desfazer) {
        if (!atual || atual.desarquivado_em) {
          if (legado) return { ...base, ok: false, codigo: "arquivo_da_arte_rapida", mensagem: "pela Arte Rápida" };
          return { ...base, ok: true, mudou: false, ja_estava: true, marcador: null };
        }
        baixas.set(chave, { ...atual, desarquivado_em: agora(), desarquivado_por: a.p_ator });
        return { ...base, ok: true, mudou: true, ja_estava: false, marcador: null };
      }
      if (t.entrega_status !== "reprovado") return { ...base, ok: false, codigo: "nao_reprovado", mensagem: "x" };
      if (t.entrega_rodada !== a.p_rodada) return { ...base, ok: false, codigo: "rodada_mudou", mensagem: "x" };
      const marcador = (b: NonNullable<typeof atual>) => ({ rodada: b.rodada, arquivado_em: b.arquivado_em, arquivado_por: b.arquivado_por, motivo: b.motivo });
      if (atual && !atual.desarquivado_em) return { ...base, ok: true, mudou: false, ja_estava: true, marcador: marcador(atual) };
      const nova = { trabalho_id: t.id, rodada: a.p_rodada, client_id: t.client_id, arquivado_em: agora(), arquivado_por: a.p_ator, motivo: a.p_motivo, desarquivado_em: null, desarquivado_por: null };
      baixas.set(chave, nova);
      return { ...base, ok: true, mudou: true, ja_estava: false, marcador: marcador(nova) } as RespostaDaBaixa;
    },
    auditar: async (r) => { auditoria.push({ desfazer: r.desfazer, mudou: r.mudou, ok: r.ok, codigo: r.codigo, rodada: r.rodada }); },
  };
  const ativas = () => [...baixas.values()].filter((b) => !b.desarquivado_em);
  /** A Agenda e os avisos escolhem a peça do post/tarefa pelo atualizado_em mais novo (o que o protótipo quebrava). */
  const escolhidaDaAgenda = () => [...rows.values()].filter((t) => t.post_id === POST).sort((x, y) => y.atualizado_em.localeCompare(x.atualizado_em))[0].id;
  return { deps, rows, baixas, ativas, chamadas, auditoria, escolhidaDaAgenda };
}

const entrada = (extra: Record<string, unknown> = {}) => ({ trabalho_id: REPROVADA, client_id: CLIENTE, rodada_esperada: 3, por: EQUIPE, ...extra });

afterEach(() => cleanup());

describe("leitura do estado arquivado (uma regra para servidor, MCP e tela)", () => {
  it("o marcador legado da arte rápida vale em qualquer situação, pela direção ou pelo atalho", () => {
    expect(estadoDoArquivo({ entrega_status: "aprovado", direcao: { arte_rapida: { arquivada_em: "2026-10-01T00:00:00Z" } } })).toMatchObject({ arquivado: true, origem: "arte_rapida" });
    expect(estadoDoArquivo({ entrega_status: null, arte_rapida_arquivada_em: "2026-10-01T00:00:00Z" })).toMatchObject({ arquivado: true, origem: "arte_rapida" });
  });

  it("a baixa vale só na mesma rodada e com a entrega reprovada; a antiga não volta", () => {
    const m = { rodada: 3, arquivado_em: "2026-12-04T12:00:00Z" };
    expect(estadoDoArquivo({ entrega_status: "reprovado", entrega_rodada: 3, arquivo_da_entrega: m })).toMatchObject({ arquivado: true, origem: "baixa" });
    expect(estadoDoArquivo({ entrega_status: "reprovado", entrega_rodada: 4, arquivo_da_entrega: m })).toMatchObject({ arquivado: false, marcador_antigo: true });
    expect(trabalhoArquivado({ entrega_status: "aprovado", entrega_rodada: 3, arquivo_da_entrega: m })).toBe(false);
    expect(trabalhoArquivado({ entrega_status: "reprovado", entrega_rodada: 3 })).toBe(false);
    expect(trabalhoArquivado({ entrega_status: "reprovado", direcao: { arquivo_da_reprovacao: { arquivado_em: "x", rodada: 1 } } })).toBe(false);
  });

  it("das linhas ativas, só a da rodada atual vira marcador", () => {
    const linhas = [{ trabalho_id: "a", rodada: 2, arquivado_em: "x" }, { trabalho_id: "a", rodada: 3, arquivado_em: "y" }];
    expect(marcadorDaRodada(linhas, { id: "a", entrega_rodada: 3 })).toMatchObject({ rodada: 3, arquivado_em: "y" });
    expect(marcadorDaRodada(linhas, { id: "a", entrega_rodada: 4 })).toBeNull();
    expect(marcadorDaRodada(linhas, { id: "b", entrega_rodada: 3 })).toBeNull();
  });
});

describe("a ação: só a tabela nova muda", () => {
  it("arquivar e desfazer com tarefa e post compartilhados: as linhas do trabalho ficam idênticas e a Agenda segue na substituta", async () => {
    const reprovada = linha();
    const substituta = linha({ id: SUBSTITUTA, entrega_status: "aprovado", status: "entregue", entrega_rodada: 1, atualizado_em: "2026-11-25T10:00:00.000Z" });
    const b = bancoFalso([reprovada, substituta]);
    const antes = structuredClone([...b.rows.values()]);
    expect(b.escolhidaDaAgenda()).toBe(SUBSTITUTA);

    const r = await darBaixaNaEntrega(b.deps, entrada({ motivo: "  cliente desistiu  " }));
    expect(r).toMatchObject({ arquivado: true, ja_estava: false, estado: { origem: "baixa" } });
    expect(r.trabalho).toMatchObject({ id: REPROVADA, task_id: TAREFA, post_id: POST, entrega_rodada: 3, arquivo_da_entrega: { rodada: 3, motivo: "cliente desistiu" } });
    expect([...b.rows.values()]).toEqual(antes);
    expect(b.escolhidaDaAgenda()).toBe(SUBSTITUTA);
    expect(b.ativas()).toMatchObject([{ trabalho_id: REPROVADA, rodada: 3, client_id: CLIENTE, arquivado_por: EQUIPE }]);

    const volta = await darBaixaNaEntrega(b.deps, entrada({ desfazer: true }));
    expect(volta).toMatchObject({ arquivado: false, ja_estava: false });
    expect(volta.trabalho.arquivo_da_entrega).toBeNull();
    expect([...b.rows.values()]).toEqual(antes);
    expect(b.escolhidaDaAgenda()).toBe(SUBSTITUTA);
    // A trilha fica: desfazer não apaga a linha.
    expect(b.baixas.size).toBe(1);
    expect(b.ativas()).toEqual([]);
    expect(b.auditoria.map((a) => [a.desfazer, a.mudou, a.ok, a.rodada])).toEqual([[false, true, true, 3], [true, true, true, 3]]);
  });

  it("idempotente: arquivar de novo não grava; desfazer de novo não grava; arquivar outra vez reaproveita a linha", async () => {
    const b = bancoFalso([linha()]);
    await darBaixaNaEntrega(b.deps, entrada());
    expect((await darBaixaNaEntrega(b.deps, entrada())).ja_estava).toBe(true);
    await darBaixaNaEntrega(b.deps, entrada({ desfazer: true }));
    expect((await darBaixaNaEntrega(b.deps, entrada({ desfazer: true }))).ja_estava).toBe(true);
    const de_novo = await darBaixaNaEntrega(b.deps, entrada());
    expect(de_novo).toMatchObject({ arquivado: true, ja_estava: false });
    expect(b.baixas.size).toBe(1);
    expect(b.auditoria.map((a) => a.mudou)).toEqual([true, false, true, false, true]);
  });

  it("rodada mudada (reaberta ou rejeitada de novo): recusa sem gravar; a baixa antiga não vale para a rodada nova", async () => {
    const b = bancoFalso([linha({ entrega_rodada: 4 })]);
    await expect(darBaixaNaEntrega(b.deps, entrada())).rejects.toMatchObject({ status: 409, codigo: "rodada_mudou" });
    expect(b.ativas()).toEqual([]);

    const c = bancoFalso([linha()]);
    await darBaixaNaEntrega(c.deps, entrada());
    c.rows.set(REPROVADA, { ...c.rows.get(REPROVADA)!, entrega_rodada: 4 });
    const ativas = c.ativas().map((x) => ({ trabalho_id: x.trabalho_id, rodada: x.rodada, arquivado_em: x.arquivado_em }));
    expect(marcadorDaRodada(ativas, { id: REPROVADA, entrega_rodada: 4 })).toBeNull();
  });

  it("sem rodada (chamada por id, entrega antiga fora da janela): usa a rodada lida agora", async () => {
    const b = bancoFalso([linha({ entrega_rodada: 7, atualizado_em: "2025-06-01T00:00:00.000Z" })]);
    const r = await darBaixaNaEntrega(b.deps, { trabalho_id: REPROVADA, por: EQUIPE });
    expect(r.arquivado).toBe(true);
    expect(b.chamadas[0]).toMatchObject({ p_rodada: 7, p_client_id: CLIENTE, p_ator: EQUIPE, p_desfazer: false });
  });

  it("escopo: outro cliente na sessão, sem acesso ou id inválido não chegam à função", async () => {
    const b = bancoFalso([linha()]);
    await expect(darBaixaNaEntrega(b.deps, entrada({ client_id: OUTRO }))).rejects.toMatchObject({ status: 409, codigo: "cliente_diferente" });
    const sem = bancoFalso([linha()], { acesso: false });
    await expect(darBaixaNaEntrega(sem.deps, entrada())).rejects.toMatchObject({ status: 403 });
    await expect(darBaixaNaEntrega(b.deps, entrada({ trabalho_id: "abc" }))).rejects.toMatchObject({ status: 400 });
    expect(b.chamadas).toHaveLength(0);
    expect(sem.chamadas).toHaveLength(0);
  });

  it("não reprovado, anúncio e Laboratório: 409 sem gravar", async () => {
    for (const [extra, codigo] of [[{ entrega_status: "aprovado" }, "nao_reprovado"], [{ entrega_status: "aguardando_cliente" }, "nao_reprovado"], [{ tipo: "ads" }, "anuncio"], [{ origem: "laboratorio" }, "laboratorio"]] as const) {
      const b = bancoFalso([linha(extra as Partial<Linha>)]);
      await expect(darBaixaNaEntrega(b.deps, entrada())).rejects.toMatchObject({ status: 409, codigo });
      expect(b.ativas()).toEqual([]);
      expect(b.auditoria[0]).toMatchObject({ ok: false, codigo });
    }
  });

  it("corrida: a função (sob lock) vê a entrega já aprovada e recusa, mesmo depois da pré-checagem", async () => {
    const b = bancoFalso([linha()]);
    const chamar = b.deps.chamarFuncao;
    b.deps.chamarFuncao = async (a) => {
      b.rows.set(REPROVADA, { ...b.rows.get(REPROVADA)!, entrega_status: "aprovado" });
      return chamar(a);
    };
    await expect(darBaixaNaEntrega(b.deps, entrada())).rejects.toMatchObject({ codigo: "nao_reprovado" });
    expect(b.ativas()).toEqual([]);
  });

  it("arte rápida com o marcador legado: reconhece, não grava por cima e não desfaz por aqui", async () => {
    const t = linha({ task_id: null, direcao: { cards: [], arte_rapida: { pedido: "p", arquivada_em: "2026-10-01T00:00:00Z" } } });
    const b = bancoFalso([t]);
    const antes = structuredClone(t);
    await expect(darBaixaNaEntrega(b.deps, entrada({ desfazer: true }))).rejects.toMatchObject({ codigo: "arquivo_da_arte_rapida" });
    expect(b.rows.get(REPROVADA)).toEqual(antes);
  });
});

describe("leitura da tela", () => {
  const dbFalso = (resposta: { data?: unknown[]; error?: { code?: string; message?: string } }) => {
    const passos: unknown[][] = [];
    const q: Record<string, unknown> = {};
    for (const m of ["select", "in", "is"]) q[m] = (...a: unknown[]) => { passos.push([m, ...a]); return q; };
    q.then = (ok: (r: unknown) => unknown) => Promise.resolve({ data: resposta.data ?? null, error: resposta.error ?? null }).then(ok);
    return { db: { from: (t: string) => { passos.push(["from", t]); return q; } }, passos };
  };

  it("junta só a baixa ativa da rodada atual e devolve o mesmo objeto para quem não tem", async () => {
    const a = { id: "a", entrega_rodada: 3 };
    const b = { id: "b", entrega_rodada: 2 };
    const { db, passos } = dbFalso({ data: [{ trabalho_id: "a", rodada: 3, arquivado_em: "x", arquivado_por: null, motivo: null }, { trabalho_id: "b", rodada: 1, arquivado_em: "y", arquivado_por: null, motivo: null }] });
    const r = await comBaixasDoEstudio([a, b], db);
    expect(r[0]).toMatchObject({ id: "a", arquivo_da_entrega: { rodada: 3 } });
    expect(r[1]).toBe(b);
    expect(passos).toContainEqual(["from", "estudio_entrega_arquivos"]);
    expect(passos).toContainEqual(["is", "desarquivado_em", null]);
  });

  it("sem a tabela (banco antes da migration) segue sem baixa; outro erro sobe", async () => {
    const lista = [{ id: "a", entrega_rodada: 1 }];
    expect(await comBaixasDoEstudio(lista, dbFalso({ error: { code: "42P01", message: "relation does not exist" } }).db)).toBe(lista);
    await expect(comBaixasDoEstudio(lista, dbFalso({ error: { code: "42501", message: "permission denied" } }).db)).rejects.toMatchObject({ code: "42501" });
  });
});

describe("tela", () => {
  it("o corpo leva o cliente aberto e a rodada vista; não é o reabrir", () => {
    expect(corpoDoArquivarReprovado({ id: REPROVADA, entrega_rodada: 3 }, CLIENTE)).toEqual({ acao: "reprovado_arquivar", trabalho_id: REPROVADA, desfazer: false, client_id: CLIENTE, rodada: 3 });
    expect(corpoDoArquivarReprovado({ id: REPROVADA }, null, true)).toEqual({ acao: "reprovado_arquivar", trabalho_id: REPROVADA, desfazer: true });
    expect(corpoDoReabrir(REPROVADA)).toEqual({ acao: "reabrir", trabalho_id: REPROVADA });
  });

  it("selo do item: reprovada arquivada só na rodada da baixa", () => {
    const t = { ...linha({ cards: [] }), task_id: "k" };
    expect(situacaoDoItem(t as never, null, false).rotulo).toBe("ajuste pedido");
    const comBaixa = { ...t, arquivo_da_entrega: { rodada: 3, arquivado_em: "x" } };
    expect(situacaoDoItem(comBaixa as never, null, false)).toEqual({ rotulo: "reprovada, arquivada", tom: "neutro" });
    expect(situacaoDoItem({ ...comBaixa, entrega_rodada: 4 } as never, null, false).rotulo).toBe("ajuste pedido");
  });

  const props = (trabalho: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({
    trabalho: { cards: [], legenda: null, custo_usd: 0, modelo_imagem_id: null, qualidade: null, ...trabalho } as never,
    laminasFeitas: 1,
    laminasTotal: 1,
    legendaEscrita: true,
    ehDesign: false,
    entregando: false,
    enviando: false,
    ocupado: false,
    erroDoEnvio: null,
    linkArquivos: "/arquivos",
    linkAgenda: null,
    onEntregar: vi.fn(),
    onEnviar: vi.fn(),
    ...extra,
  });
  const montar = (p: Record<string, unknown>) => render(h(MemoryRouter, null, h(EstudioEntrega, p as never)));

  it("reprovada: arquiva; com baixa: desarquiva; legado da arte rápida: sem botão; sem reprovação ou sem a ação: nada", () => {
    const onArquivarReprovado = vi.fn();
    montar(props(linha(), { onArquivarReprovado }));
    fireEvent.click(screen.getByRole("button", { name: /Arquivar reprovada/ }));
    expect(onArquivarReprovado).toHaveBeenCalledWith(false);
    cleanup();

    montar(props({ ...linha(), arquivo_da_entrega: { rodada: 3, arquivado_em: "x" } }, { onArquivarReprovado }));
    fireEvent.click(screen.getByRole("button", { name: /Desarquivar/ }));
    expect(onArquivarReprovado).toHaveBeenLastCalledWith(true);
    cleanup();

    montar(props(linha({ direcao: { cards: [], arte_rapida: { arquivada_em: "2026-10-01T00:00:00Z" } } }), { onArquivarReprovado }));
    expect(screen.getByText(/Arquivada pela Arte Rápida/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Desarquivar|Arquivar reprovada/ })).toBeNull();
    cleanup();

    montar(props(linha({ entrega_status: "aprovado", status: "entregue" }), { onArquivarReprovado }));
    expect(screen.queryByRole("button", { name: /Arquivar reprovada/ })).toBeNull();
    cleanup();

    montar(props(linha()));
    expect(screen.queryByRole("button", { name: /Arquivar reprovada/ })).toBeNull();
  });

  it("gerando: o botão fica desligado", () => {
    montar(props(linha(), { onArquivarReprovado: vi.fn(), ocupado: true }));
    expect((screen.getByRole("button", { name: /Arquivar reprovada/ }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("migration 20261204151519 (lida como texto)", () => {
  const sql = readFileSync("supabase/migrations/20261204151519_estudio_arquivo_de_entregas.sql", "utf8");
  const codigo = sql.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n");

  it("escreve só na tabela nova, com lock na linha do trabalho, e nunca toca as tabelas existentes", () => {
    expect(codigo).toMatch(/FROM public\.estudio_trabalhos t\s+WHERE t\.id = p_trabalho_id\s+FOR UPDATE/);
    const escritas = [...codigo.matchAll(/\b(INSERT\s+INTO|UPDATE|DELETE\s+FROM)\s+(public\.[a-z_]+)/gi)].map((m) => m[2]);
    expect(new Set(escritas)).toEqual(new Set(["public.estudio_entrega_arquivos"]));
    expect(codigo).not.toMatch(/ALTER TABLE public\.(estudio_trabalhos|tasks|editorial_posts|editorial_publications|files)\b/i);
    expect(codigo).not.toMatch(/storage\.|TRUNCATE|DROP TABLE|INSERT INTO [^\n]*SELECT/i);
    expect(codigo).not.toMatch(/CREATE TRIGGER/i);
  });

  it("menor exposição: leitura da equipe por RLS, escrita só pela função de service_role, view só para service_role", () => {
    expect(codigo).toMatch(/REVOKE ALL ON TABLE public\.estudio_entrega_arquivos FROM PUBLIC, anon, authenticated, service_role/);
    expect(codigo).toMatch(/GRANT SELECT ON TABLE public\.estudio_entrega_arquivos TO authenticated, service_role/);
    expect(codigo).not.toMatch(/GRANT (INSERT|UPDATE|DELETE|ALL)[^;]*estudio_entrega_arquivos/i);
    expect(codigo).toMatch(/FOR SELECT TO authenticated\s+USING \(\s+public\.is_staff\(\(select auth\.uid\(\)\)\)\s+AND public\.can_access_client\(client_id\)/);
    expect(codigo).toMatch(/SECURITY DEFINER\s+SET search_path TO ''/);
    expect(codigo).toMatch(/REVOKE ALL ON FUNCTION public\.estudio_arquivar_entrega_reprovada\([^)]*\)\s+FROM PUBLIC, anon, authenticated;/);
    expect(codigo).toMatch(/GRANT EXECUTE ON FUNCTION public\.estudio_arquivar_entrega_reprovada\([^)]*\)\s+TO service_role;/);
    expect(codigo).toMatch(/WITH \(security_invoker = true\)/);
    expect(codigo).toMatch(/GRANT SELECT ON TABLE public\.estudio_trabalhos_com_baixa TO service_role;/);
    expect(codigo).toMatch(/public\.is_staff\(p_ator\)/);
  });

  it("confere cliente, tipo, origem, entrega e rodada; sem ids reais", () => {
    for (const trecho of ["_t.client_id IS DISTINCT FROM p_client_id", "_t.tipo IS DISTINCT FROM 'social'", "_t.origem IS DISTINCT FROM 'mesa'", "_t.entrega_status IS DISTINCT FROM 'reprovado'", "_t.entrega_rodada IS DISTINCT FROM p_rodada"]) {
      expect(codigo).toContain(trecho);
    }
    expect(sql).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
  });
});
