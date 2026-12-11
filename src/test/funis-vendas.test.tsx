import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { menuDoPapel } from "@/components/AppLayout";
import { aplicarOrdemGuardada, moverEtapa, ordemInicial, subirOuDescer } from "@/features/funis-vendas/data/esteira";
import { montarKpisDeAnuncio, rotuloDoKpi } from "@/features/funis-vendas/data/kpis";
import { repositorioLocalDeFunis } from "@/features/funis-vendas/data/repositorioLocal";
import { rotuloDoPreco } from "@/features/funis-vendas/data/preco";
import FunisDeVenda from "@/pages/FunisDeVenda";
import type { PontoDeAnuncio } from "@/features/funis-vendas/tipos";

const ler = (caminho: string) => readFileSync(resolve(__dirname, "..", caminho), "utf8");
const seed = JSON.parse(ler("features/funis-vendas/seed/ofertas-icps.json")) as {
  produtos: Array<{ slug_painel: string; icps?: Array<{ nome?: string }>; ofertas?: Array<{ id?: string; preco?: { valor?: string; status?: string } }> }>;
};

function precoDoArquivo(slug: string, id?: string): string {
  const produto = seed.produtos.find((item) => item.slug_painel === slug);
  const oferta = id ? produto?.ofertas?.find((item) => item.id === id) : produto?.ofertas?.[0];
  return oferta?.preco?.valor || "";
}

describe("funis de venda: mapa local", () => {
  const repo = repositorioLocalDeFunis;
  const mapa = repo.lerMapa();

  it("lê o mapa pelo slug do painel, sem consórcio na prospecção", () => {
    const icpsDoArquivo = seed.produtos.reduce((total, produto) => total + (produto.icps?.length || 0), 0);
    expect(mapa.funis).toHaveLength(seed.produtos.length);
    expect(mapa.funis.reduce((total, item) => total + item.icps, 0)).toBe(icpsDoArquivo);
    expect(mapa.funis.map((item) => item.produto.slug)).toContain("trafego");
    expect(mapa.funis.map((item) => item.produto.slug)).toContain("sitebolt");
    expect(mapa.funis.map((item) => item.produto.slug)).toContain("cdv");
    expect(new Set(mapa.funis.map((item) => item.produto.slug)).size).toBe(seed.produtos.length);
    const nomes = seed.produtos.flatMap((produto) => produto.icps || []).map((icp) => icp.nome || "");
    expect(nomes.some((nome) => /cons[oó]rcio/i.test(nome))).toBe(false);
    expect(mapa.funis.every((item) => item.produto.donoClienteId === null)).toBe(true);
    expect(mapa.esteiraMestra.nos.length).toBeGreaterThan(0);
    expect(mapa.decisoesDoAlmir.length).toBeGreaterThan(0);
    expect(mapa.conflitos.length).toBeGreaterThan(0);
    expect(repo.lerFunil("trafego")?.funil.canal).toBe("trafego_pago");
    expect(repo.lerFunil("atrai")?.funil.canal).toBe("landing_page");
    expect(repo.lerFunil("atrai")?.landingUrl).toBe("https://atrai.aceleriq.com.br/lp");
    expect(repo.lerFunil("cdv")?.landingUrl).toBe("https://clientedevolta.aceleriq.com.br/lp");
    expect(repo.lerFunil("gatum")?.landingUrl).toBeNull();
  });

  it("preço em decisão do Almir ou pendente não vira número", () => {
    const ofertas = mapa.funis.flatMap((item) => repo.lerFunil(item.produto.slug)?.ofertas || []);
    const decisoes = ofertas.filter((oferta) => oferta.preco.status === "decisao_almir");
    expect(decisoes.length).toBeGreaterThan(0);
    for (const oferta of decisoes) {
      expect(rotuloDoPreco(oferta.preco)).toBe("Decisão do Almir");
      expect(rotuloDoPreco(oferta.preco)).not.toMatch(/R\$/);
    }
    expect(rotuloDoPreco({ valor: "pendente", status: "pendente", nota: null })).toBe("pendente");
    expect(rotuloDoPreco({ valor: "R$ 10", status: "pendente", nota: null })).toBe("pendente");
    expect(rotuloDoPreco({ valor: "", status: "", nota: null })).toBe("sem dado");
    expect(rotuloDoPreco(null)).toBe("sem dado");
    for (const caso of [
      ["trafego", "pulso"],
      ["sitebolt", undefined],
      ["sistemas", undefined],
    ] as const) {
      const [slug, id] = caso;
      const oferta = repo.lerFunil(slug)?.ofertas.find((item) => (id ? item.id === id : true));
      expect(oferta?.preco.status).not.toBe("decisao_almir");
      expect(rotuloDoPreco(oferta?.preco)).toBe(precoDoArquivo(slug, id));
      expect(rotuloDoPreco(oferta?.preco)).not.toBe("Decisão do Almir");
    }
  });

  it("anúncio fica sem dado, e Atrai e Cliente de Volta levam lançamento manual", () => {
    for (const item of mapa.funis) {
      const anuncio = item.kpis.filter((kpi) => kpi.fonte === "ads");
      expect(anuncio.length).toBeGreaterThan(0);
      for (const kpi of anuncio) expect(rotuloDoKpi(kpi)).toBe("sem dado");
    }
    expect(repo.lerFunil("atrai")?.kpis.find((kpi) => kpi.fonte === "ads")?.marca).toBe("lançamento manual");
    expect(repo.lerFunil("cdv")?.kpis.find((kpi) => kpi.fonte === "ads")?.marca).toBe("lançamento manual");
    expect(repo.lerFunil("trafego")?.kpis.find((kpi) => kpi.fonte === "ads")?.marca).toBeNull();
    expect(repo.lerFunil("trafego")?.funil.labProjetoId).toBeNull();
  });

  it("a interface de anúncio aceita uma série futura e, sem ela, continua sem dado", async () => {
    const consulta = { funilId: "trafego-pago", produtoSlug: "trafego", origem: "ads_creative_daily" as const };
    const vazio = await repo.lerKpisDeAnuncio(consulta);
    expect(vazio.every((kpi) => kpi.valor === null)).toBe(true);
    const serie: PontoDeAnuncio[] = [{ dia: "2026-11-25", gasto: 10, impressoes: 20, cliques: null, conversas: 3 }];
    const comSerie = await repo.lerKpisDeAnuncio(consulta, { async lerSerie() { return serie; } });
    expect(comSerie.find((kpi) => kpi.id === "ads:gasto")?.valor).toBe(10);
    expect(comSerie.find((kpi) => kpi.id === "ads:cliques")?.valor).toBeNull();
    const montados = montarKpisDeAnuncio("atrai", []);
    expect(montados[0].marca).toBe("lançamento manual");
    expect(montados[0].valor).toBeNull();
  });

  it("a ordem da esteira muda na memória e volta ao mapa", () => {
    const etapas = repo.lerFunil("trafego")?.etapas || [];
    const inicial = ordemInicial(etapas);
    expect(inicial.order_bump).toEqual([]);
    expect(inicial.upsell.length).toBeGreaterThan(1);
    const subiu = subirOuDescer(inicial, inicial.upsell[1], -1);
    expect(subiu.upsell[0]).toBe(inicial.upsell[1]);
    const movido = moverEtapa(inicial, inicial.upsell[0], "downsell", 0);
    expect(movido.downsell[0]).toBe(inicial.upsell[0]);
    expect(movido.upsell).not.toContain(inicial.upsell[0]);
    const guardada = aplicarOrdemGuardada(inicial, { upsell: [inicial.upsell[1], "id-velho"] });
    expect(guardada.upsell[0]).toBe(inicial.upsell[1]);
    expect(guardada.upsell).toContain(inicial.upsell[0]);
  });

  it("não consulta Supabase nem chama n8n ou Hermes", () => {
    const pasta = [
      "features/funis-vendas/data/repositorioLocal.ts",
      "features/funis-vendas/data/mapear.ts",
      "features/funis-vendas/data/kpis.ts",
      "features/funis-vendas/telas/AbasDeLeitura.tsx",
      "pages/FunisDeVenda.tsx",
    ];
    for (const arquivo of pasta) {
      const fonte = ler(arquivo);
      expect(fonte, arquivo).not.toMatch(/integrations\/supabase/);
      expect(fonte, arquivo).not.toMatch(/\.from\(/);
      expect(fonte, arquivo).not.toMatch(/wrangler/);
      expect(fonte, arquivo).not.toMatch(/fetch\(/);
    }
    const app = ler("App.tsx");
    expect(app).toContain('rotas.lazy(() => import("@/pages/FunisDeVenda"))');
    expect(app).toContain('path="/funis"');
    expect(app).toContain('profile?.role === "admin" ? <FunisDeVenda />');
  });
});

describe("funis de venda: telas", () => {
  function abrir(url: string) {
    return render(
      <MemoryRouter initialEntries={[url]}>
        <Routes>
          <Route path="/funis" element={<FunisDeVenda />} />
          <Route path="/funis/:slug" element={<FunisDeVenda />} />
        </Routes>
      </MemoryRouter>,
    );
  }

  it("lista os funis por grupo e mostra sem dado no anúncio", () => {
    abrir("/funis");
    expect(screen.getByRole("heading", { name: "Funis de venda" })).toBeTruthy();
    expect(screen.getByText("Esteira mestra")).toBeTruthy();
    expect(screen.getByText("Decisões do Almir")).toBeTruthy();
    expect(screen.getByText("Tráfego pago (Pulso, Ritmo e Potência)")).toBeTruthy();
    const video = screen.getByRole("link", { name: /Vídeo com IA/ });
    expect(video.textContent).toContain("Decisão do Almir");
    expect(video.textContent).not.toMatch(/R\$\s*\d/);
    expect(screen.getByRole("link", { name: /SiteBolt/ }).textContent).toContain(precoDoArquivo("sitebolt"));
    expect(screen.getByRole("link", { name: /Sistemas web/ }).textContent).toContain(precoDoArquivo("sistemas"));
    const atrai = screen.getByRole("link", { name: /Atrai/ });
    expect(atrai.textContent).toContain("lançamento manual");
    expect(atrai.textContent).toContain("sem dado");
  });

  it("a esteira reordena por botão e as outras abas leem o mapa", () => {
    abrir("/funis/trafego");
    expect(screen.getByRole("heading", { name: "Tráfego pago (Pulso, Ritmo e Potência)" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Abrir no Laboratório" })).toBeNull();
    const upsell = document.querySelector('[data-coluna-esteira="upsell"]');
    const primeiro = upsell?.querySelector("[data-etapa]")?.getAttribute("data-etapa");
    const botoes = upsell ? Array.from(upsell.querySelectorAll("button")).filter((botao) => botao.textContent === "Descer") : [];
    expect(botoes.length).toBeGreaterThan(1);
    fireEvent.click(botoes[0]);
    const depois = upsell?.querySelector("[data-etapa]")?.getAttribute("data-etapa");
    expect(depois).not.toBe(primeiro);
    fireEvent.click(screen.getByRole("tab", { name: "Copy" }));
    expect(screen.getByText("O anúncio chega no seu WhatsApp. E toda segunda você sabe quanto custou cada conversa.")).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: /ICPs/ }));
    expect(screen.getByText("Escritórios de contabilidade")).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: "KPIs" }));
    expect(screen.getAllByText("sem dado").length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("tab", { name: "Integrações" }));
    expect(screen.getByText("Rafael")).toBeTruthy();
    expect(screen.getByText("somente leitura")).toBeTruthy();
    expect(screen.getByText("planejado")).toBeTruthy();
  });

  it("o menu de funis fica só para o admin", () => {
    expect(menuDoPapel("admin").grupos.some((grupo) => grupo.label === "Funis de venda" && grupo.items.some((item) => item.url === "/funis"))).toBe(true);
    expect(menuDoPapel("manager").grupos.some((grupo) => grupo.items.some((item) => item.url === "/funis"))).toBe(false);
    expect(menuDoPapel("client").mais.some((item) => item.url === "/funis")).toBe(false);
  });
});
