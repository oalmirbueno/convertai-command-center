import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import QuadroDoMapa from "@/features/lab-canvas/telas/QuadroDoMapa";
import { mapaDoCanvas } from "@/features/lab-canvas/persistencia";
import { caixaDoNivel, posicaoDa, setasVisiveis } from "@/features/lab-canvas/layout";
import { ALTURA_CRM, LARGURA_CRM, classificarEtapas, montarCamada, papelDaEtapa, type NoDaCamada } from "@/features/lab-canvas/funil-camada";
import {
  ETAPAS_DO_PAPEL, VIVO_FUNIL, conversaoDoPapel, haQuanto, inicioDoDiaSP, juntarFluxos, leadsDoPapel, normalizarLeads, normalizarMetricas, pct, reais, resumoDoRafael, useFunilAoVivo,
  type FunilAoVivo, type FluxoDoFunil, type MetricasDoFunil,
} from "@/features/lab-canvas/funil-ao-vivo";
import type { EtapaDoMapa, MapaDoLab, NivelDoMapa } from "@/features/lab-canvas/tipos";
import gmnMetricas from "./fixtures/funil-metricas-gmn-inf28.json";
import appsMetricas from "./fixtures/funil-metricas-aplicativos-inf28.json";
import gmnProjeto from "./fixtures/funil-gmn-inf28.json";
import topologiaReal from "./fixtures/lab-cinza-topologia-real.json";
import appsFixture from "./fixtures/funil-apps-inf27.json";

/**
 * INF-28, etapa 1: nós ao vivo (CRM, Rafael, n8n) no canvas do funil. SÓ LEITURA.
 * Números: cópia, só de leitura, do funil_metricas real de 08/12/2026 (GMN = 29 leads; Aplicativos = 0).
 */

class RO { observe() {} disconnect() {} unobserve() {} }
(globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = (globalThis as unknown as { ResizeObserver?: unknown }).ResizeObserver || RO;

// ---------------------------------------------------------------- banco de mentira que ANOTA tudo o que é chamado
const banco = vi.hoisted(() => ({
  chamadas: [] as string[],
  rpcs: [] as string[],
  respostas: {} as Record<string, { data?: unknown; error?: { code?: string; message?: string } | null; count?: number | null }>,
  rpc: {} as Record<string, { data?: unknown; error?: { code?: string; message?: string } | null }>,
}));

vi.mock("@/integrations/supabase/client", () => {
  const cadeia = (tabela: string): unknown => {
    const alvo: unknown = new Proxy(function () {}, {
      get(_t, prop) {
        if (prop === "then") {
          const r = banco.respostas[tabela] || { data: [], error: null };
          return (ok: (v: unknown) => unknown) => ok({ data: r.data ?? [], error: r.error ?? null, count: r.count ?? null });
        }
        return (...args: unknown[]) => { banco.chamadas.push(`${tabela}.${String(prop)}${prop === "eq" || prop === "in" ? `(${args.map(String).join(",")})` : ""}`); return alvo; };
      },
    });
    return alvo;
  };
  return {
    supabase: {
      from: (t: string) => cadeia(t),
      rpc: (nome: string) => { banco.rpcs.push(nome); const r = banco.rpc[nome] || { data: null, error: null }; return Promise.resolve({ data: r.data ?? null, error: r.error ?? null }); },
    },
  };
});

const GMN_METRICAS = gmnMetricas as unknown;
const APPS_METRICAS = appsMetricas as unknown;
const gmnMapa = mapaDoCanvas(gmnProjeto.canvas as never) as MapaDoLab;
const appsMapa = appsFixture.mapa as unknown as MapaDoLab;

const PROIBIDOS = /\.(insert|update|upsert|delete)\b/;
const novoCliente = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
const Provedor = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={novoCliente()}>{children}</QueryClientProvider>;

beforeEach(() => { banco.chamadas.length = 0; banco.rpcs.length = 0; banco.respostas = {}; banco.rpc = {}; });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const FLUXO_PAINEL = (id: string, nome: string, extra: Record<string, unknown> = {}) => ({ id, nome, grupo: "Cliente de Volta", ativo: false, gatilhos: [], proxima_execucao: null, total_24h: 0, erros_24h: 0, ultima_execucao: null, qtd_nos: 3, ...extra });

describe("1. métricas reais (GMN 29 leads, Apps vazio) e mapeamento das etapas", () => {
  it("GMN: 29 leads, entrada 29, conversão novo → contato 37,9%, 2 qualificados, valor 0", () => {
    const m = normalizarMetricas(GMN_METRICAS)!;
    expect(m.produtoSlug).toBe("google-meu-negocio");
    expect(m.leadsTotal).toBe(29);
    expect(leadsDoPapel(m, "entrada")).toBe(29);
    expect(leadsDoPapel(m, "principal")).toBe(0);
    expect(leadsDoPapel(m, "resultado")).toBe(0);
    expect(m.porEtapa).toMatchObject({ novo: 18, contato: 11 });
    expect(m.qualificados.total).toBe(2);
    expect(m.valor).toEqual({ leads: 0, mensal: 0, avulso: 0 });
    const c = conversaoDoPapel(m, "entrada");
    expect(pct(c.dentro[0].taxa)).toBe("37,9%");
    expect(c.dentro[0]).toMatchObject({ alcancaramDe: 29, alcancaramPara: 11 });
    expect(c.saida).toMatchObject({ de: "contato", para: "diagnostico", alcancaramDe: 11, alcancaramPara: 0 });
    expect(pct(c.saida!.taxa)).toBe("0%");
  });

  it("principal sem base mostra 'sem base' (nunca 0% inventado) e resultado/upsell não têm conversão", () => {
    const m = normalizarMetricas(GMN_METRICAS)!;
    const p = conversaoDoPapel(m, "principal");
    expect(p.saida!.taxa).toBeNull();
    expect(pct(p.saida!.taxa)).toBe("sem base");
    expect(p.dentro.map((x) => x.taxa)).toEqual([null, null]);
    expect(conversaoDoPapel(m, "resultado")).toEqual({ saida: null, dentro: [] });
    expect(conversaoDoPapel(m, "upsell")).toEqual({ saida: null, dentro: [] });
  });

  it("mapeamento: entrada = novo/contato; principal = diagnóstico/proposta/negociação; resultado = ganho/perdido; upsell e downsell = ganho", () => {
    expect(ETAPAS_DO_PAPEL).toEqual({
      entrada: ["novo", "contato"],
      principal: ["diagnostico", "proposta", "negociacao"],
      resultado: ["ganho", "perdido"],
      upsell: ["ganho"],
      downsell: ["ganho"],
    });
  });

  it("Aplicativos: 0 leads, tudo zerado e sem taxa", () => {
    const m = normalizarMetricas(APPS_METRICAS)!;
    expect(m.leadsTotal).toBe(0);
    expect(m.fluxos).toEqual([]);
    expect(conversaoDoPapel(m, "entrada").saida!.taxa).toBeNull();
  });

  it("resposta fora do formato vira null (a tela não inventa número)", () => {
    expect(normalizarMetricas(null)).toBeNull();
    expect(normalizarMetricas({})).toBeNull();
    expect(normalizarMetricas({ produto_slug: "x", leads_total: "29" })).toBeNull();
    expect(normalizarMetricas([1, 2])).toBeNull();
  });

  it("formatação: porcentagem, reais, dia de São Paulo (UTC-3) e 'há quanto tempo'", () => {
    expect(pct(0.3793)).toBe("37,9%");
    expect(pct(1)).toBe("100%");
    expect(reais(1497)).toMatch(/^R\$ 1\.?497$/);
    expect(inicioDoDiaSP(new Date("2026-12-08T02:30:00Z"))).toBe("2026-12-07T03:00:00.000Z");
    expect(inicioDoDiaSP(new Date("2026-12-08T03:00:00Z"))).toBe("2026-12-08T03:00:00.000Z");
    expect(inicioDoDiaSP(new Date("2026-12-08T23:59:00Z"))).toBe("2026-12-08T03:00:00.000Z");
    const agora = new Date("2026-12-08T20:00:00Z");
    expect(haQuanto(null, agora)).toBe("nunca rodou");
    expect(haQuanto("2026-12-08T19:55:00Z", agora)).toBe("há 5 min");
    expect(haQuanto("2026-12-08T17:00:00Z", agora)).toBe("há 3 h");
    expect(haQuanto("2026-12-03T14:48:00Z", agora)).toBe("03/12");
  });
});


describe("2. Rafael: conversas do dia, qualificados e repassados (leitura)", () => {
  const inicio = "2026-12-08T03:00:00.000Z";
  it("conta só o que é de hoje (dia de São Paulo) e distingue enviadas de respostas", () => {
    const msgs = [
      { lead_id: "a", direcao: "saida", operador_slug: "mercurio", enviada_em: "2026-12-08T12:00:00Z" },
      { lead_id: "a", direcao: "saida", operador_slug: "mercurio", enviada_em: "2026-12-08T12:05:00Z" },
      { lead_id: "b", direcao: "saida", operador_slug: "mercurio", enviada_em: "2026-12-08T15:00:00Z" },
      { lead_id: "b", direcao: "entrada", operador_slug: null, enviada_em: "2026-12-08T15:10:00Z" },
      { lead_id: "c", direcao: "saida", operador_slug: "mercurio", enviada_em: "2026-12-08T02:59:00Z" },
    ];
    const r = resumoDoRafael(msgs, [{ repassado_em: "2026-12-08T13:00:00Z", situacao: "nova" }, { repassado_em: "2026-12-01T13:00:00Z", situacao: "concluida" }], inicio, 4, "2026-12-08T15:10:00Z");
    expect(r).toMatchObject({ conversasHoje: 2, mensagensEnviadasHoje: 3, respostasHoje: 1, enviadasHojeEmTodos: 4 });
    expect(r.handoffs).toEqual({ total: 2, hoje: 1, abertos: 1 });
  });

  it("sem mensagem hoje = zeros honestos (a última mensagem fica registrada)", () => {
    const r = resumoDoRafael([{ lead_id: "a", direcao: "saida", operador_slug: "mercurio", enviada_em: "2026-12-03T14:48:53Z" }], [], inicio, 0, "2026-12-03T14:48:53Z");
    expect(r).toMatchObject({ conversasHoje: 0, mensagensEnviadasHoje: 0, respostasHoje: 0, ultimaMensagem: "2026-12-03T14:48:53Z" });
    expect(resumoDoRafael(null, undefined, inicio, null, null).handoffs).toEqual({ total: 0, hoje: 0, abertos: 0 });
  });
});

describe("3. n8n: fluxos ligados ao produto", () => {
  it("junta automacao_fluxo_produtos com o painel (ativo, última execução, erros em 24 h) e marca o que o coletor não trouxe", () => {
    const painel = [
      { id: "f1", nome: "CDV-02 Boas-vindas", grupo: "Cliente de Volta", ativo: true, gatilhos: [], proximaExecucao: null, total24h: 10, erros24h: 2, ultima: { id: 1, status: "success", inicio: "2026-12-08T19:00:00Z", fim: null, modo: null }, qtdNos: 4, efeitoNoCliente: false, clientId: null, cliente: null },
      { id: "f0", nome: "CDV-01 Entrada", grupo: "Cliente de Volta", ativo: false, gatilhos: [], proximaExecucao: null, total24h: 0, erros24h: 0, ultima: null, qtdNos: 3, efeitoNoCliente: false, clientId: null, cliente: null },
    ];
    const r = juntarFluxos(["f1", "f0", "sumiu"], painel as never, []);
    expect(r.map((f) => f.nome)).toEqual(["CDV-01 Entrada", "CDV-02 Boas-vindas", "sumiu"]);
    expect(r[1]).toMatchObject({ ativo: true, erros24h: 2, total24h: 10, ultimaExecucao: "2026-12-08T19:00:00Z", lido: true });
    expect(r[0]).toMatchObject({ ativo: false, ultimaExecucao: null, lido: true });
    expect(r[2]).toMatchObject({ lido: false, ativo: false });
  });
  it("sem fluxos ligados não há nó de n8n", () => {
    expect(juntarFluxos([], [], [])).toEqual([]);
  });
});

describe("4. camada: classificação das etapas, nós e setas da trilha", () => {
  const etapas = gmnMapa.raiz.etapas;
  it("GMN: papéis pelo título/id, landing e anúncios; notas ficam de fora", () => {
    const c = classificarEtapas(etapas);
    expect(c.papeis.entrada.map((e) => e.id)).toEqual(["oferta_1"]);
    expect(c.papeis.principal.map((e) => e.id)).toEqual(["oferta_2"]);
    expect(c.papeis.upsell.map((e) => e.id).sort()).toEqual(["upsell_1", "upsell_2", "upsell_3"]);
    expect(c.papeis.downsell.map((e) => e.id)).toEqual(["downsell_1"]);
    expect(c.landings.map((e) => e.id)).toEqual(["landing_1"]);
    expect(c.anuncios.map((e) => e.id).sort()).toEqual(["anuncio_1", "anuncio_2", "anuncio_3"]);
    expect(papelDaEtapa({ ...etapas[0], tipo: "nota", titulo: "Entrada: x" } as EtapaDoMapa)).toBeNull();
  });

  const montar = (mapa: MapaDoLab, fluxos: string[] = [], aviso = false) => montarCamada({ etapas: mapa.raiz.etapas, caixa: caixaDoNivel(mapa.raiz), fluxos, aviso });

  it("GMN: Rafael + 3 nós de CRM + upsell e downsell, todos acima do funil, sem sobreposição", () => {
    const k = montar(gmnMapa);
    const linha = k.nos.filter((n) => n.tipo === "crm" || n.tipo === "rafael");
    expect(linha.map((n) => n.id)).toEqual(["rafael", "crm-entrada", "crm-principal", "crm-resultado", "crm-upsell", "crm-downsell"]);
    const topoDoFunil = caixaDoNivel(gmnMapa.raiz).y;
    for (const n of linha) expect(n.y + n.h).toBeLessThanOrEqual(topoDoFunil);
    for (let i = 1; i < linha.length; i++) expect(linha[i].x).toBeGreaterThanOrEqual(linha[i - 1].x + LARGURA_CRM);
    expect(linha.every((n) => n.w === LARGURA_CRM && n.h === ALTURA_CRM)).toBe(true);
  });

  it("trilha: anúncio → landing → Rafael → CRM → fechamento, cada seta com o seu sistema", () => {
    const k = montar(gmnMapa);
    const por = (s: string) => k.ligacoes.filter((l) => l.sistema === s).map((l) => `${l.de}>${l.para}`).sort();
    expect(por("anuncio")).toEqual(["etapa:anuncio_1>etapa:landing_1", "etapa:anuncio_2>etapa:landing_1", "etapa:anuncio_3>etapa:landing_1"]);
    expect(por("landing")).toEqual(["etapa:landing_1>rafael"]);
    expect(por("rafael")).toEqual(["rafael>crm-entrada"]);
    expect(por("crm")).toEqual(["crm-entrada>crm-principal"]);
    expect(por("fechamento")).toEqual(["crm-principal>crm-resultado", "crm-resultado>crm-downsell", "crm-resultado>crm-upsell"]);
    for (const l of k.ligacoes) expect(l.d).toMatch(/^M[-\d.]+,[-\d.]+ C/);
    expect(k.vinculos.map((v) => v.papel).sort()).toEqual(["downsell", "entrada", "principal", "upsell", "upsell", "upsell"]);
  });

  it("Aplicativos: upsell e downsell só existem se o mapa tem essas etapas; sem etapa de anúncio não sobra seta solta", () => {
    const k = montar(appsMapa);
    expect(k.nos.filter((n) => n.tipo === "crm").map((n) => (n as { papel: string }).papel)).toEqual(["entrada", "principal", "resultado", "upsell", "downsell"]);
    expect(k.ligacoes.filter((l) => l.sistema === "anuncio")).toEqual([]);
    expect(k.ligacoes.some((l) => l.sistema === "landing")).toBe(true);
  });

  it("um nó de n8n por fluxo, em grade acima do CRM, com título e sem encostar nos nós do CRM", () => {
    const ids = Array.from({ length: 23 }, (_, i) => `f${i}`);
    const k = montar(gmnMapa, ids);
    const n8n = k.nos.filter((n): n is Extract<NoDaCamada, { tipo: "n8n" }> => n.tipo === "n8n");
    expect(n8n).toHaveLength(23);
    expect(new Set(n8n.map((n) => n.fluxoId)).size).toBe(23);
    const topoDoCrm = Math.min(...k.nos.filter((n) => n.tipo === "crm").map((n) => n.y));
    for (const n of n8n) expect(n.y + n.h).toBeLessThanOrEqual(topoDoCrm);
    expect(k.nos.some((n) => n.tipo === "n8n-titulo")).toBe(true);
    expect(montar(gmnMapa, []).nos.some((n) => n.tipo === "n8n" || n.tipo === "n8n-titulo")).toBe(false);
    expect(k.caixa!.y).toBeLessThan(topoDoCrm);
  });

  it("aviso (sem produto) = um único nó, nenhuma seta", () => {
    const k = montar(gmnMapa, ["f1"], true);
    expect(k.nos.map((n) => n.tipo)).toEqual(["aviso"]);
    expect(k.ligacoes).toEqual([]);
    expect(k.caixa).not.toBeNull();
  });

  it("os nós acompanham o arrasto de uma etapa (posição vem das etapas passadas)", () => {
    const movidas = etapas.map((e) => (e.id === "oferta_1" ? { ...e, x: 2000, y: 600 } : e));
    const antes = montar(gmnMapa).nos.find((n) => n.id === "crm-entrada")!;
    const depois = montarCamada({ etapas: movidas, caixa: caixaDoNivel(gmnMapa.raiz), fluxos: [], aviso: false }).nos.find((n) => n.id === "crm-entrada")!;
    expect(depois.x).toBeGreaterThan(antes.x);
    expect(posicaoDa(movidas.find((e) => e.id === "oferta_1")!).cx).toBe(2000);
  });
});

// ---------------------------------------------------------------- tela
const ok = <T,>(dados: T) => ({ estado: "ok" as const, dados, atualizadoEm: new Date("2026-12-08T22:50:12Z").getTime() });
const funilDe = (p: Partial<FunilAoVivo>): FunilAoVivo => ({ produto: ok<string | null>("google-meu-negocio"), metricas: null, rafael: null, fluxos: null, atualizadoEm: new Date("2026-12-08T22:50:12Z").getTime(), ...p });
const RAFAEL_HOJE = { conversasHoje: 0, mensagensEnviadasHoje: 0, respostasHoje: 0, enviadasHojeEmTodos: 0, ultimaMensagem: "2026-12-03T14:48:53Z", handoffs: { total: 1, hoje: 0, abertos: 1 } };
const FLUXOS: FluxoDoFunil[] = [
  { fluxoId: "f1", nome: "CDV-01 Entrada do cliente", ativo: false, ultimaExecucao: null, erros24h: 0, total24h: 0, lido: true },
  { fluxoId: "f2", nome: "CDV-02 Boas-vindas", ativo: true, ultimaExecucao: new Date(Date.now() - 5 * 60000).toISOString(), erros24h: 3, total24h: 9, lido: true },
];

function Quadro({ mapa, funil, produto = "Google Meu Negócio", slug = "google-meu-negocio" }: { mapa: MapaDoLab; funil: FunilAoVivo | null; produto?: string; slug?: string | null }) {
  return (
    <Provedor>
      <div style={{ width: 1600, height: 900 }}>
        <QuadroDoMapa nivel={mapa.raiz} selecionada={null} onClicar={() => {}} onAbrirCanvas={() => {}} onFundo={() => {}} onMover={() => {}} chaveDoAjuste="" funil={funil ? { dados: funil, produtoNome: produto, slug } : undefined} />
      </div>
    </Provedor>
  );
}
const no = (id: string) => document.querySelector(`[data-ao-vivo-no="${id}"]`) as HTMLElement | null;

describe("5. nós na tela com os números reais do GMN", () => {
  const metricas = normalizarMetricas(GMN_METRICAS) as MetricasDoFunil;
  const dados = funilDe({ metricas: ok(metricas), rafael: ok(RAFAEL_HOJE), fluxos: ok(FLUXOS) });

  it("CRM entrada: 29 leads, conversão, qualificados; principal: 'sem base' e R$ 0 em negociação; resultado: 0 e 0", () => {
    render(<Quadro mapa={gmnMapa} funil={dados} />);
    const entrada = no("crm-entrada")!;
    expect(entrada.textContent).toContain("CRM · Entrada");
    expect(entrada.querySelector('[data-numero="leads"]')!.textContent).toBe("29");
    expect(entrada.textContent).toContain("novo → contato: 37,9%");
    expect(entrada.querySelector('[data-numero="conversao"]')!.textContent).toBe("0%");
    expect(entrada.querySelector('[data-numero="qualificados"]')!.textContent).toBe("Qualificados: 2");
    const principal = no("crm-principal")!;
    expect(principal.querySelector('[data-numero="leads"]')!.textContent).toBe("0");
    expect(principal.querySelector('[data-numero="conversao"]')!.textContent).toBe("sem base");
    expect(principal.querySelector('[data-numero="valor"]')!.textContent).toBe("Em negociação: R$ 0");
    const resultado = no("crm-resultado")!;
    expect(resultado.querySelector('[data-numero="ganho"]')!.textContent).toBe("0");
    expect(resultado.querySelector('[data-numero="perdido"]')!.textContent).toBe("0");
    expect(no("crm-upsell")!.textContent).toContain("clientes ganhos");
    expect(no("crm-downsell")).not.toBeNull();
  });

  it("Rafael: conversas do dia, qualificados e repassados ao Almir", () => {
    render(<Quadro mapa={gmnMapa} funil={dados} />);
    const r = no("rafael")!;
    expect(r.querySelector('[data-numero="conversas"]')!.textContent).toBe("0");
    expect(r.textContent).toContain("conversas hoje");
    expect(r.querySelector('[data-numero="qualificados-rafael"]')!.textContent).toBe("Qualificados: 2");
    expect(r.querySelector('[data-numero="repassados"]')!.textContent).toContain("Repassados ao Almir: 1");
    expect(r.textContent).toContain("1 em aberto");
    expect(r.textContent).toContain("última mensagem");
  });

  it("n8n: nome, ativo ou não, última execução e erros em 24 h, com link para /automacoes", () => {
    render(<Quadro mapa={gmnMapa} funil={dados} />);
    const f1 = no("n8n:f1")!, f2 = no("n8n:f2")!;
    expect(f1.textContent).toContain("CDV-01 Entrada do cliente");
    expect(f1.textContent).toContain("desligado");
    expect(f1.textContent).toContain("nunca rodou");
    expect(f1.textContent).toContain("Erros em 24 h: 0");
    expect(f2.textContent).toContain("ativo");
    expect(f2.textContent).toContain("há 5 min");
    expect(f2.textContent).toContain("Erros em 24 h: 3");
    expect(f1.getAttribute("href")).toBe("/automacoes");
    expect(no("n8n-titulo")!.textContent).toContain("Fluxos n8n ligados a Google Meu Negócio");
    expect(no("n8n-titulo")!.querySelector('a[href="/automacoes"]')).not.toBeNull();
  });

  it("legenda das setas por sistema, hora da leitura e as setas coloridas no SVG", () => {
    render(<Quadro mapa={gmnMapa} funil={dados} />);
    const leg = document.querySelector("[data-legenda-da-trilha]")!;
    for (const s of ["landing", "rafael", "crm", "fechamento", "n8n"]) expect(leg.querySelector(`[data-legenda="${s}"]`)).not.toBeNull();
    expect(leg.textContent).toMatch(/Lido às \d{2}:\d{2}:\d{2} · a cada 60 s/);
    const cores = new Set(Array.from(document.querySelectorAll("[data-trilha]")).map((p) => `${p.getAttribute("data-trilha")}:${p.getAttribute("stroke")}`));
    expect(cores).toContain("landing:#111111");
    expect(cores).toContain("crm:#007A00");
    expect(cores).toContain("fechamento:#00A500");
    expect(cores).not.toContain("anuncio:#6B7178");
    expect(leg.querySelector('[data-legenda="anuncio"]')).toBeNull();
  });

  it.each([false, true])("GMN real: elimina trilhas duplicadas, inclusive seta inversa=%s, sem mudar mapa ou outros sistemas", (inverter) => {
    const raiz = structuredClone(topologiaReal[0]) as NivelDoMapa;
    if (inverter) raiz.setas = raiz.setas.map((s) => s.de.startsWith("anuncio_") ? { ...s, de: s.para, para: s.de } : s);
    const mapa = { ...gmnMapa, raiz };
    const antes = structuredClone(mapa);
    const camada = montarCamada({ etapas: raiz.etapas, caixa: caixaDoNivel(raiz), fluxos: FLUXOS.map((f) => f.fluxoId), aviso: false });
    const { container } = render(<Quadro mapa={mapa} funil={dados} />);
    expect(container.querySelector('[data-camada-ao-vivo]')).not.toBeNull();
    for (const id of ["anuncio_1", "anuncio_2", "anuncio_3"]) {
      expect(container.querySelector(`[data-trilha="anuncio"][data-de="etapa:${id}"][data-para="etapa:landing_1"]`)).toBeNull();
      expect(container.querySelector(`[data-seta="${id}__landing_1"]`)).not.toBeNull();
    }
    expect(container.querySelectorAll('[data-seta]')).toHaveLength(setasVisiveis(raiz.setas).length);
    expect(container.querySelector('[data-legenda="anuncio"]')).toBeNull();
    expect(container.querySelector('#trilha-anuncio')).toBeNull();
    for (const sistema of ["landing", "rafael", "crm", "fechamento", "n8n"]) {
      expect(container.querySelectorAll(`[data-trilha="${sistema}"]`)).toHaveLength(camada.ligacoes.filter((l) => l.sistema === sistema).length);
    }
    for (const l of camada.ligacoes.filter((l) => l.sistema !== "anuncio")) {
      expect(container.querySelector(`[data-trilha="${l.sistema}"][data-de="${l.de}"][data-para="${l.para}"]`)?.getAttribute("d")).toBe(l.d);
    }
    for (const v of camada.vinculos) expect(container.querySelector(`[data-vinculo="${v.id}"]`)?.getAttribute("d")).toBe(v.d);
    expect(mapa).toEqual(antes);
    expect(camada.ligacoes.filter((l) => l.sistema === "anuncio")).toHaveLength(3);
  });

  it("mantém a trilha e legenda de anúncio quando o par não tem seta visível", () => {
    const raiz = structuredClone(topologiaReal[0]) as NivelDoMapa;
    raiz.setas = raiz.setas.filter((s) => ![s.de, s.para].includes("anuncio_1"));
    const { container } = render(<Quadro mapa={{ ...gmnMapa, raiz }} funil={dados} />);
    expect(container.querySelectorAll('[data-trilha="anuncio"]')).toHaveLength(1);
    expect(container.querySelector('[data-trilha="anuncio"][data-de="etapa:anuncio_1"][data-para="etapa:landing_1"]')).not.toBeNull();
    expect(container.querySelector('[data-legenda="anuncio"]')).not.toBeNull();
    expect(container.querySelector('#trilha-anuncio')).not.toBeNull();
  });

  it("sem landing mantém os três anúncios → Rafael", () => {
    const raiz = structuredClone(topologiaReal[0]) as NivelDoMapa;
    raiz.etapas = raiz.etapas.filter((e) => e.id !== "landing_1");
    const { container } = render(<Quadro mapa={{ ...gmnMapa, raiz }} funil={dados} />);
    expect(container.querySelectorAll('[data-trilha="anuncio"][data-para="rafael"]')).toHaveLength(3);
    expect(container.querySelector('[data-legenda="anuncio"]')).not.toBeNull();
  });

  it("o botão 'Ao vivo' liga e desliga a camada inteira (e nada vai para o mapa salvo)", () => {
    render(<Quadro mapa={gmnMapa} funil={dados} />);
    expect(document.querySelector("[data-camada-ao-vivo]")).not.toBeNull();
    fireEvent.click(document.querySelector("[data-alternar-ao-vivo]")!);
    expect(document.querySelector("[data-camada-ao-vivo]")).toBeNull();
    expect(document.querySelector("[data-legenda-da-trilha]")).toBeNull();
    fireEvent.click(document.querySelector("[data-alternar-ao-vivo]")!);
    expect(document.querySelector("[data-camada-ao-vivo]")).not.toBeNull();
  });

  it("sem a prop funil (projeto, canvas de dentro, mapa livre) não há camada nem botão", () => {
    render(<Quadro mapa={gmnMapa} funil={null} />);
    expect(document.querySelector("[data-camada-ao-vivo]")).toBeNull();
    expect(document.querySelector("[data-alternar-ao-vivo]")).toBeNull();
  });
});

describe("6. estados vazios, sem permissão e erro (nunca número inventado)", () => {
  it("mapa SEM produto: um aviso claro, nenhum nó com número", () => {
    render(<Quadro mapa={gmnMapa} funil={funilDe({ produto: ok<string | null>(null) })} slug={null} produto="" />);
    const aviso = no("aviso")!;
    expect(aviso.getAttribute("data-estado")).toBe("sem-produto");
    expect(aviso.textContent).toContain("não está ligado a um produto");
    expect(document.querySelectorAll("[data-numero]")).toHaveLength(0);
    expect(no("crm-entrada")).toBeNull();
    expect(no("rafael")).toBeNull();
    expect(document.querySelector("[data-legenda-da-trilha]")).toBeNull();
  });

  it("produto com 0 leads (Aplicativos): todos os nós dizem 'Nenhum lead' e não mostram número nem conversão", () => {
    const m = normalizarMetricas(APPS_METRICAS) as MetricasDoFunil;
    render(<Quadro mapa={appsMapa} funil={funilDe({ produto: ok<string | null>("aplicativos"), metricas: ok(m), rafael: null, fluxos: ok([]) })} produto="Aplicativos" slug="aplicativos" />);
    for (const id of ["crm-entrada", "crm-principal", "crm-resultado", "crm-upsell", "crm-downsell"]) {
      const n = no(id)!;
      expect(n.getAttribute("data-estado") || n.querySelector("[data-estado]")!.getAttribute("data-estado")).toBe("vazio");
      expect(n.textContent).toContain("Nenhum lead de Aplicativos no CRM ainda");
      expect(n.querySelector("[data-numero]")).toBeNull();
      expect(n.tagName).toBe("DIV");
    }
    expect(no("rafael")!.textContent).toContain("Sem conversa de Aplicativos");
    expect(document.querySelectorAll("[data-numero]")).toHaveLength(0);
    expect(no("n8n-titulo")).toBeNull();
  });

  it("RLS negado na métrica: cada nó diz 'Sem permissão' e não mostra número", () => {
    render(<Quadro mapa={gmnMapa} funil={funilDe({ metricas: { estado: "negado" }, rafael: null, fluxos: ok([]) })} />);
    expect(no("crm-entrada")!.querySelector('[data-estado="negado"]')!.textContent).toContain("Sem permissão");
    expect(no("rafael")!.querySelector('[data-estado="negado"]')).not.toBeNull();
    expect(document.querySelectorAll("[data-numero]")).toHaveLength(0);
  });

  it("erro de leitura e carregando: mensagem curta, sem número", () => {
    const { unmount } = render(<Quadro mapa={gmnMapa} funil={funilDe({ metricas: { estado: "erro" } })} />);
    expect(no("crm-entrada")!.textContent).toContain("Não consegui ler agora");
    unmount();
    render(<Quadro mapa={gmnMapa} funil={funilDe({ metricas: { estado: "carregando" } })} />);
    expect(no("crm-entrada")!.textContent).toContain("Lendo agora");
    expect(document.querySelectorAll("[data-numero]")).toHaveLength(0);
  });

  it("produto que ainda carrega / sem permissão na semente: aviso próprio", () => {
    const { unmount } = render(<Quadro mapa={gmnMapa} funil={funilDe({ produto: { estado: "carregando" } })} />);
    expect(no("aviso")!.getAttribute("data-estado")).toBe("carregando");
    unmount();
    render(<Quadro mapa={gmnMapa} funil={funilDe({ produto: { estado: "negado" } })} />);
    expect(no("aviso")!.textContent).toContain("Sem permissão");
  });
});

describe("7. leituras de verdade contra o banco de mentira: só SELECT/rpc de leitura", () => {
  function Sonda({ projeto }: { projeto: string }) {
    const d = useFunilAoVivo(projeto, true);
    return (
      <div data-sonda="">
        <span data-produto={d.produto.estado === "ok" ? d.produto.dados || "nenhum" : d.produto.estado} />
        <span data-metricas={d.metricas ? d.metricas.estado : "off"} data-leads={d.metricas && d.metricas.estado === "ok" ? d.metricas.dados.leadsTotal : ""} />
        <span data-rafael={d.rafael ? d.rafael.estado : "off"} />
        <span data-fluxos={d.fluxos ? d.fluxos.estado : "off"} data-n={d.fluxos && d.fluxos.estado === "ok" ? d.fluxos.dados.length : ""} />
      </div>
    );
  }
  const attr = (n: string) => document.querySelector(`[${n}]`)!.getAttribute(n);

  it("GMN: lê o produto da semente, a métrica, o Rafael e os fluxos; nenhuma escrita", async () => {
    banco.respostas.lab_grupo_sementes = { data: [{ produto_id: "google-meu-negocio" }] };
    banco.rpc.funil_metricas = { data: GMN_METRICAS };
    banco.respostas.commercial_lead_messages = { data: [], count: 0 };
    banco.respostas.commercial_handoffs = { data: [{ repassado_em: "2026-12-05T10:00:00Z", situacao: "nova" }] };
    banco.respostas.automacao_fluxo_produtos = { data: [{ fluxo_id: "f1" }] };
    banco.rpc.automacoes_painel = { data: { coleta: { coletado_em: "2026-12-08T22:00:00Z" }, fluxos: [FLUXO_PAINEL("f1", "CDV-01 Entrada")] } };
    render(<Provedor><Sonda projeto="71f04041" /></Provedor>);
    await waitFor(() => expect(attr("data-rafael")).toBe("ok"));
    await waitFor(() => expect(attr("data-fluxos")).toBe("ok"));
    expect(attr("data-produto")).toBe("google-meu-negocio");
    expect(attr("data-leads")).toBe("29");
    expect(document.querySelector("[data-fluxos]")!.getAttribute("data-n")).toBe("1");
    expect(banco.chamadas.filter((c) => PROIBIDOS.test(c))).toEqual([]);
    expect(banco.rpcs.sort()).toEqual(["automacoes_painel", "funil_metricas"]);
    expect(banco.chamadas).toContain("lab_grupo_sementes.eq(projeto_id,71f04041)");
    expect(banco.chamadas).toContain("commercial_lead_messages.eq(commercial_leads.produto_slug,google-meu-negocio)");
    expect(banco.chamadas).toContain("commercial_handoffs.eq(operador_slug,mercurio)");
  });

  it("Aplicativos (0 leads): não consulta mensagens nem repasses do Rafael", async () => {
    banco.respostas.lab_grupo_sementes = { data: [{ produto_id: "aplicativos" }] };
    banco.rpc.funil_metricas = { data: APPS_METRICAS };
    banco.respostas.automacao_fluxo_produtos = { data: [] };
    render(<Provedor><Sonda projeto="0e43ad61" /></Provedor>);
    await waitFor(() => expect(attr("data-fluxos")).toBe("ok"));
    await waitFor(() => expect(attr("data-metricas")).toBe("ok"));
    expect(attr("data-leads")).toBe("0");
    expect(attr("data-rafael")).toBe("off");
    expect(banco.chamadas.filter((c) => c.startsWith("commercial_"))).toEqual([]);
    expect(banco.rpcs).not.toContain("automacoes_painel");
  });

  it("mapa sem semente = sem produto: não chama a métrica, o Rafael nem o n8n", async () => {
    banco.respostas.lab_grupo_sementes = { data: [] };
    render(<Provedor><Sonda projeto="sem-produto" /></Provedor>);
    await waitFor(() => expect(attr("data-produto")).toBe("nenhum"));
    expect(attr("data-metricas")).toBe("off");
    expect(attr("data-fluxos")).toBe("off");
    expect(banco.rpcs).toEqual([]);
  });

  it("RLS negado (42501 na funil_metricas): estado 'negado' e o Rafael não é consultado", async () => {
    banco.respostas.lab_grupo_sementes = { data: [{ produto_id: "google-meu-negocio" }] };
    banco.rpc.funil_metricas = { error: { code: "42501", message: "permission denied for function funil_metricas" } };
    banco.respostas.automacao_fluxo_produtos = { data: [] };
    render(<Provedor><Sonda projeto="71f04041" /></Provedor>);
    await waitFor(() => expect(attr("data-metricas")).toBe("negado"));
    expect(attr("data-rafael")).toBe("off");
    expect(banco.chamadas.filter((c) => PROIBIDOS.test(c))).toEqual([]);
  });

  it("erro comum vira 'erro' (não 'negado') e a atualização é a cada 60 s com foco na aba", async () => {
    banco.respostas.lab_grupo_sementes = { data: [{ produto_id: "google-meu-negocio" }] };
    banco.rpc.funil_metricas = { error: { code: "XX000", message: "falhou" } };
    banco.respostas.automacao_fluxo_produtos = { data: [] };
    render(<Provedor><Sonda projeto="71f04041" /></Provedor>);
    await waitFor(() => expect(attr("data-metricas")).toBe("erro"));
    expect(VIVO_FUNIL).toEqual({ refetchInterval: 60_000, staleTime: 30_000, refetchOnWindowFocus: true });
  });

  it("lista de leads do nó: filtra pelo produto, só as etapas do nó, sem arquivados; sem telefone nem e-mail", () => {
    const leads = normalizarLeads([{ id: "1", name: "Ana", company: "Café", stage: "novo", monthly_value: 397, one_off_value: 0, origin: "google", updated_at: "2026-12-08T10:00:00Z", whatsapp: "5511", email: "a@b.c" }, { id: "", name: "x" }]);
    expect(leads).toEqual([{ id: "1", nome: "Ana", empresa: "Café", etapa: "novo", mensal: 397, avulso: 0, origem: "google", atualizadoEm: "2026-12-08T10:00:00Z" }]);
    expect(JSON.stringify(leads)).not.toMatch(/5511|a@b\.c/);
  });
});

describe("8. clique no nó abre a lista de leads da etapa e do produto", () => {
  const metricas = normalizarMetricas(GMN_METRICAS) as MetricasDoFunil;
  const dados = funilDe({ metricas: ok(metricas), rafael: ok(RAFAEL_HOJE), fluxos: ok([]) });

  it("entrada: lista os leads do produto nas etapas novo e contato (consulta com os filtros certos, só leitura)", async () => {
    banco.respostas.commercial_leads = { data: [
      { id: "1", name: "Padaria Sol", company: "Padaria Sol", stage: "novo", monthly_value: 0, one_off_value: 0, origin: "google", updated_at: "2026-12-08T10:00:00Z" },
      { id: "2", name: "Clínica Vida", company: "", stage: "contato", monthly_value: 397, one_off_value: 0, origin: "google", updated_at: "2026-12-07T10:00:00Z" },
    ], count: 29 };
    render(<Quadro mapa={gmnMapa} funil={dados} />);
    await act(async () => { fireEvent.click(no("crm-entrada")!); });
    await waitFor(() => expect(document.querySelector("[data-lista-de-leads] table")).not.toBeNull());
    const janela = document.querySelector('[data-janela-de-leads="entrada"]')!;
    expect(janela.textContent).toContain("Padaria Sol");
    expect(janela.textContent).toContain("Em contato");
    expect(janela.textContent).toContain("Mostrando 2 de 29");
    expect(banco.chamadas).toContain("commercial_leads.eq(produto_slug,google-meu-negocio)");
    expect(banco.chamadas).toContain(`commercial_leads.in(stage,${ETAPAS_DO_PAPEL.entrada.join(",")})`);
    expect(banco.chamadas).toContain("commercial_leads.is");
    expect(banco.chamadas.filter((c) => PROIBIDOS.test(c))).toEqual([]);
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => expect(document.querySelector("[data-janela-de-leads]")).toBeNull());
  });

  it("etapa sem lead: a janela diz 'Nenhum lead' em vez de uma tabela vazia", async () => {
    banco.respostas.commercial_leads = { data: [], count: 0 };
    render(<Quadro mapa={gmnMapa} funil={dados} />);
    await act(async () => { fireEvent.click(no("crm-principal")!); });
    await waitFor(() => expect(document.querySelector('[data-janela-de-leads] [data-estado="vazio"]')).not.toBeNull());
    expect(document.querySelector("[data-lista-de-leads] table")).toBeNull();
  });

  it("RLS negado na lista de leads: mensagem de permissão, sem linhas", async () => {
    banco.respostas.commercial_leads = { data: null, error: { code: "42501", message: "permission denied for table commercial_leads" } };
    render(<Quadro mapa={gmnMapa} funil={dados} />);
    await act(async () => { fireEvent.click(no("crm-entrada")!); });
    await waitFor(() => expect(document.querySelector('[data-janela-de-leads] [data-estado="negado"]')).not.toBeNull());
    expect(document.querySelectorAll("[data-lead]")).toHaveLength(0);
  });

  it("com 0 leads o nó nem é clicável (não abre janela vazia)", () => {
    const vazio = funilDe({ metricas: ok(normalizarMetricas(APPS_METRICAS) as MetricasDoFunil) });
    render(<Quadro mapa={appsMapa} funil={vazio} produto="Aplicativos" slug="aplicativos" />);
    fireEvent.click(no("crm-entrada")!);
    expect(document.querySelector("[data-janela-de-leads]")).toBeNull();
  });
});
