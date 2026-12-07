import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  ativarMontagem, CAMPOS_DO_ESTADO, desfazerNaMeta, executarNaMeta, type GrafoMeta, type ItemDaAcaoNaConta,
  MOTIVO_DA_TRAVA, paisDoAlvo, type PedidoDaTrava, type RespostaDaTrava, type TravaDeAprovacao,
} from "../../supabase/functions/mesa-ads/acoes-conta";
import { funcaoAusente, travaDaGarantia } from "../../supabase/functions/mesa-ads/trava-aprovacao";

/**
 * INF-22 (07/12/2026): a trava de aprovação do cliente em toda escrita que deixa algo ACTIVE na Meta
 * (Mesa Ads e rotina). Nasce DESLIGADA: desligada, tudo segue como hoje e só fica registrado.
 */

const raiz = resolve(__dirname, "../..");
const ler = (c: string) => readFileSync(resolve(raiz, c), "utf8");

function grafoFalso(estado: Record<string, Record<string, unknown>>) {
  const escritas: { caminho: string; params: Record<string, string> }[] = [];
  const leituras: { caminho: string; campos: string }[] = [];
  const g: GrafoMeta = {
    async ler(caminho, campos) {
      leituras.push({ caminho, campos: String(campos) });
      return estado[caminho] ? { id: caminho, ...estado[caminho] } : null;
    },
    async escrever(caminho, params) {
      escritas.push({ caminho, params });
      if (estado[caminho] && params.status) estado[caminho].status = params.status;
      if (caminho.endsWith("/adimages")) return { images: { bytes: { hash: "abc123", url: "https://x" } } };
      if (caminho.endsWith("/adcreatives")) return { id: "150000000000001" };
      if (caminho.endsWith("/ads")) return { id: "160000000000001" };
      return { success: true };
    },
  };
  return { g, escritas, leituras };
}

function travaFalsa(resposta: Partial<RespostaDaTrava>) {
  const pedidos: PedidoDaTrava[] = [];
  const noAr: Array<PedidoDaTrava & { ocorreu_em: string }> = [];
  const t: TravaDeAprovacao = {
    async verificar(p) { pedidos.push(p); return { permitido: true, teria_bloqueado: false, trava_ligada: false, motivo: "ok_do_cliente", ...resposta }; },
    async noAr(p) { noAr.push(p); },
  };
  return { t, pedidos, noAr };
}

const estadoBase = () => ({
  "140000000000001": { name: "Anúncio", status: "PAUSED", effective_status: "PAUSED", account_id: "act_9001", campaign_id: "120000000000001", adset_id: "130000000000001" },
});
const ativar = (): ItemDaAcaoNaConta => ({
  id: "a1", tipo: "ativar", na_meta: true, alvo: { ref: "n1", nivel: "anuncio", meta_id: "140000000000001", nome: "Anúncio" }, criativo: null, texto: null,
  variacao_pct: null, motivo: "teste", de: { status: "PAUSED", efetivo: "PAUSED", orcamento_diario_brl: null, nome: "Anúncio" }, para: { status: "ACTIVE" },
  limitado: false, indisponivel: null,
});
const BLOQUEIA = { permitido: false, teria_bloqueado: true, trava_ligada: true, motivo: "sem_ok_do_cliente" };

describe("trava de aprovação no executor da Mesa Ads", () => {
  it("sem trava passada, nada muda: lê os mesmos campos e ativa", async () => {
    const f = grafoFalso(estadoBase());
    const r = await executarNaMeta(ativar(), f.g, null, new Set(["9001"]));
    expect(r.ok).toBe(true);
    expect(f.leituras[0].campos).toBe(CAMPOS_DO_ESTADO("anuncio"));
    expect(f.escritas).toEqual([{ caminho: "140000000000001", params: { status: "ACTIVE" } }]);
  });

  it("trava desligada: pergunta com campanha e conjunto lidos da Meta, ativa e registra o ACTIVE", async () => {
    const f = grafoFalso(estadoBase());
    const tr = travaFalsa({ permitido: true, teria_bloqueado: true, motivo: "sem_ok_do_cliente" });
    const r = await executarNaMeta(ativar(), f.g, null, new Set(["9001"]), tr.t);
    expect(r.ok).toBe(true);
    expect(f.leituras[0].campos).toContain("campaign_id,adset_id");
    expect(tr.pedidos).toEqual([{ acao: "ativar", nivel: "anuncio", campanha: "120000000000001", conjunto: "130000000000001", anuncio: "140000000000001", item: "a1" }]);
    expect(tr.noAr).toHaveLength(1);
    expect(tr.noAr[0].anuncio).toBe("140000000000001");
  });

  it("trava ligada sem OK: não escreve nada e explica", async () => {
    const f = grafoFalso(estadoBase());
    const tr = travaFalsa(BLOQUEIA);
    const r = await executarNaMeta(ativar(), f.g, null, new Set(["9001"]), tr.t);
    expect(r).toEqual({ ok: false, motivo: MOTIVO_DA_TRAVA.sem_ok_do_cliente });
    expect(f.escritas).toEqual([]);
    expect(tr.noAr).toEqual([]);
  });

  it("pausar não passa pela trava", async () => {
    const estado = estadoBase();
    estado["140000000000001"].status = "ACTIVE";
    const f = grafoFalso(estado);
    const tr = travaFalsa(BLOQUEIA);
    const item = { ...ativar(), tipo: "pausar" as const, de: { status: "ACTIVE", efetivo: "ACTIVE", orcamento_diario_brl: null, nome: "Anúncio" }, para: { status: "PAUSED" as const } };
    const r = await executarNaMeta(item, f.g, null, new Set(["9001"]), tr.t);
    expect(r.ok).toBe(true);
    expect(tr.pedidos).toEqual([]);
  });

  it("desfazer uma pausa é reativar: passa pela trava; recusado, não volta", async () => {
    const f = grafoFalso(estadoBase());
    const tr = travaFalsa(BLOQUEIA);
    const pausa = { ...ativar(), tipo: "pausar" as const, de: { status: "ACTIVE", efetivo: "ACTIVE", orcamento_diario_brl: null, nome: "Anúncio" }, para: { status: "PAUSED" as const }, resultado: { ok: true } };
    const r = await desfazerNaMeta(pausa, f.g, new Set(["9001"]), tr.t);
    expect(r.ok).toBe(false);
    expect(tr.pedidos[0].acao).toBe("reativar");
    expect(f.escritas).toEqual([]);
  });

  it("trocar_anuncio (anúncio novo nasce ACTIVE): a trava ligada barra antes de subir a arte", async () => {
    const estado = { "140000000000001": { ...estadoBase()["140000000000001"], status: "ACTIVE", effective_status: "ACTIVE", creative: { id: "1", object_story_spec: { page_id: "1", link_data: { link: "https://x", message: "m" } } } } };
    const f = grafoFalso(estado);
    const tr = travaFalsa(BLOQUEIA);
    const item = { ...ativar(), tipo: "trocar_anuncio" as const, criativo: { ref: "k1", id: "11111111-1111-1111-1111-111111111111", nome: "Novo" }, de: { status: "ACTIVE", efetivo: "ACTIVE", orcamento_diario_brl: null, nome: "Anúncio" }, para: null };
    const apoio = { nome: "Novo", copy: {}, imagemBase64: async () => "AAAA" } as never;
    const r = await executarNaMeta(item, f.g, apoio, new Set(["9001"]), tr.t);
    expect(r.ok).toBe(false);
    expect(tr.pedidos[0]).toMatchObject({ acao: "criar_ativo", campanha: "120000000000001", conjunto: "130000000000001", anuncio: null });
    expect(f.escritas).toEqual([]);
  });

  it("campanha montada: trava ligada sem OK não ativa nenhuma parte", async () => {
    const f = grafoFalso({ "120000000000009": { status: "PAUSED", account_id: "act_9001" } });
    const tr = travaFalsa(BLOQUEIA);
    const item = { ...ativar(), tipo: "montar_campanha_do_plano" as const, alvo: null, resultado: { ok: true, criado: { campanha_id: "120000000000009", conjunto_id: "130000000000009", anuncio_ids: "140000000000009" } } };
    const r = await ativarMontagem(item, f.g, new Set(["9001"]), tr.t);
    expect(r.ok).toBe(false);
    expect(tr.pedidos[0]).toMatchObject({ acao: "ativar", nivel: "campanha", campanha: "120000000000009", conjunto: "130000000000009" });
    expect(f.escritas).toEqual([]);
  });

  it("paisDoAlvo só aceita id numérico da Meta", () => {
    expect(paisDoAlvo("conjunto", "130000000000001", { campaign_id: "120000000000001" })).toEqual({ campanha: "120000000000001", conjunto: "130000000000001", anuncio: null });
    expect(paisDoAlvo("anuncio", "140000000000001", { campaign_id: "x; drop", adset_id: null })).toEqual({ campanha: null, conjunto: null, anuncio: "140000000000001" });
  });
});

describe("travaDaGarantia (o banco por trás da trava)", () => {
  const pedido: PedidoDaTrava = { acao: "ativar", nivel: "anuncio", campanha: "1200", conjunto: "1300", anuncio: "1400", item: "a1" };

  it("chama ads_trava_verificar com uma chave por tentativa e devolve a decisão", async () => {
    const chamadas: Array<{ fn: string; args: Record<string, unknown> }> = [];
    let n = 0;
    const t = travaDaGarantia(async (fn, args) => { chamadas.push({ fn, args }); return { data: { permitido: true, teria_bloqueado: true, trava_ligada: false, motivo: "sem_ok_do_cliente" }, error: null }; },
      { clientId: "c1", origem: "rotina", prefixo: "rotina:r1", novoId: () => `id${++n}` });
    expect(await t.verificar(pedido)).toEqual({ permitido: true, teria_bloqueado: true, trava_ligada: false, motivo: "sem_ok_do_cliente" });
    await t.verificar(pedido);
    expect(chamadas[0].fn).toBe("ads_trava_verificar");
    expect(chamadas[0].args).toMatchObject({ p_client_id: "c1", p_acao: "ativar", p_origem: "rotina", p_nivel: "anuncio", p_meta_campaign_id: "1200", p_meta_adset_id: "1300", p_meta_ad_id: "1400" });
    expect(chamadas[0].args.p_idempotency_key).not.toBe(chamadas[1].args.p_idempotency_key);
  });

  it("sem a DDL no banco segue como hoje; com erro só recusa se a trava estiver comprovadamente ligada", async () => {
    expect(funcaoAusente({ code: "PGRST202" })).toBe(true);
    const ausente = travaDaGarantia(async () => ({ data: null, error: { code: "PGRST202" } }), { clientId: "c1", origem: "equipe", prefixo: "p" });
    expect((await ausente.verificar(pedido)).permitido).toBe(true);
    const caiuDesligada = travaDaGarantia(async () => ({ data: null, error: { code: "57014" } }), { clientId: "c1", origem: "equipe", prefixo: "p", lerTravaLigada: async () => false });
    expect((await caiuDesligada.verificar(pedido)).permitido).toBe(true);
    const caiuSemSaber = travaDaGarantia(async () => { throw new Error("rede"); }, { clientId: "c1", origem: "equipe", prefixo: "p", lerTravaLigada: async () => null });
    expect((await caiuSemSaber.verificar(pedido)).permitido).toBe(true);
    const caiuLigada = travaDaGarantia(async () => ({ data: null, error: { code: "57014" } }), { clientId: "c1", origem: "equipe", prefixo: "p", lerTravaLigada: async () => true });
    expect(await caiuLigada.verificar(pedido)).toMatchObject({ permitido: false, motivo: "trava_indisponivel" });
  });

  it("noAr grava anuncio_ativo com a origem do evento e nunca lança", async () => {
    const chamadas: Array<{ fn: string; args: Record<string, unknown> }> = [];
    const t = travaDaGarantia(async (fn, args) => { chamadas.push({ fn, args }); return { data: null, error: { code: "XX000", message: "caiu" } }; },
      { clientId: "c1", origem: "rotina", prefixo: "rotina:r1" });
    await expect(t.noAr({ ...pedido, ocorreu_em: "2026-12-07T10:00:00.000Z" })).resolves.toBeUndefined();
    expect(chamadas[0]).toMatchObject({ fn: "garantia_registrar_evento", args: { p_tipo: "anuncio_ativo", p_origem: "rotina", p_meta_ad_id: "1400" } });
  });
});

describe("ligação no servidor da Mesa Ads", () => {
  const index = ler("supabase/functions/mesa-ads/index.ts");
  const rotina = ler("supabase/functions/mesa-ads/rotina-rodada.ts");

  it("toda chamada que pode deixar algo ACTIVE leva a trava (equipe, sozinho, Gerenciador, montagem, desfazer, rotina)", () => {
    for (const chamada of index.match(/await (executarNaMeta|desfazerNaMeta|ativarMontagem)\([^\n]*\)/g) ?? []) {
      expect(chamada, chamada).toMatch(/travaDaMesa\(/);
    }
    expect((index.match(/travaDaMesa\(servico/g) ?? []).length).toBeGreaterThanOrEqual(7);
    expect(index).toMatch(/trava: \(rodadaId: string\) => travaDaMesa\(servico, clientId, "rotina"/);
    expect(rotina).toMatch(/executarNaMeta\(item, grafo, null, contas, deps\.trava \? deps\.trava\(rodadaId\) : null\)/);
  });

  it("o servidor não liga a trava nem escreve em garantia_config", () => {
    expect(index).not.toMatch(/trava_ligada\s*:\s*true/);
    expect(index).not.toMatch(/from\("garantia_config"\)\.(update|insert|upsert)/);
    expect(index).not.toMatch(/garantia_config_alterar/);
  });
});
