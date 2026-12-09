import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { tipoDoProjeto } from "@/features/grupos-de-projetos/repositorio";
import { canvasDoMapa, mapaDoCanvas } from "@/features/lab-canvas/persistencia";
import { MiniaturaDoMapa } from "@/features/lab-canvas/MiniaturaDoMapa";
import { logoDoMapa, monograma } from "@/features/lab-canvas/LogoDoMapa";
import type { MapaDoLab } from "@/features/lab-canvas/tipos";

const mapa = (tipo?: "funil" | "projeto"): MapaDoLab =>
  ({
    ...(tipo ? { tipo } : {}),
    modelo: "teste",
    nome: "Funil teste",
    dono: { tipo: "aceleriq", produtoId: "atrai", nome: "Atrai" },
    oferta: "Oferta",
    respostas: {},
    raiz: {
      etapas: [{"id": "oferta_1", "tipo": "pagina_vendas", "titulo": "Entrada: Raio-X da Fila (análise de 1 página) + call de 15 min com o Almir", "preco": "grátis", "exemplo": false, "coluna": 2, "linha": 0, "metricas": [{"rotulo": "Pessoas", "valor": null, "fonte": "sem fonte"}], "escolhas": {}, "imagem": null, "estado": null, "cor": null, "icone": null}, {"id": "oferta_2", "tipo": "pagina_vendas", "titulo": "Principal: Pulso", "preco": "R$ 1.497/mês", "exemplo": false, "coluna": 3, "linha": 0, "metricas": [{"rotulo": "Pessoas", "valor": null, "fonte": "sem fonte"}], "escolhas": {}, "imagem": null, "estado": null, "cor": null, "icone": null, "copy": {"headline": "O anúncio chega no seu WhatsApp. E toda segunda você sabe quanto custou cada conversa.", "bullets": ["Destino direto no WhatsApp, não na curtida", "Relatório de segunda com custo por conversa", "Nada vai ao ar sem a sua aprovação"], "cta": "Quero o Raio-X da Fila", "whatsapp": "Oi, [nome]. Aqui é da Aceleriq, de Curitiba. Vi que a [empresa] atende pelo WhatsApp. Posso te mandar uma análise de 1 página do caminho de quem procura vocês (Google, Instagram, site e WhatsApp)? É grátis e fica com você.", "em": "2026-12-08T20:30:00.000Z", "origem": "manual"}}],
      setas: [{"id": "oferta_1__oferta_2", "de": "oferta_1", "para": "oferta_2", "tom": "neutro"}],
    },
  }) as unknown as MapaDoLab;

describe("leva E: tipo do mapa sem DDL", () => {
  it("mapa.tipo manda; sem ele vale config.tipo; sem os dois, mapa é funil e projeto antigo é projeto", () => {
    expect(tipoDoProjeto(canvasDoMapa(mapa("projeto")), { tipo: "funil" }).tipo).toBe("projeto");
    expect(tipoDoProjeto(canvasDoMapa(mapa()), { tipo: "projeto" }).tipo).toBe("projeto");
    expect(tipoDoProjeto(canvasDoMapa(mapa()), {}).tipo).toBe("funil");
    expect(tipoDoProjeto({ nos: [{ id: "n1", tipo: "briefing", x: 0, y: 0, dados: {} }], ligacoes: [] }, null).tipo).toBe("projeto");
    expect(tipoDoProjeto({ nos: [], ligacoes: [] }, { tipo: "funil" }).tipo).toBe("funil");
  });
  it("o tipo sobrevive à ida e volta do canvas e não aparece quando não foi escolhido", () => {
    expect(mapaDoCanvas(canvasDoMapa(mapa("projeto")))?.tipo).toBe("projeto");
    expect(mapaDoCanvas(canvasDoMapa(mapa()))?.tipo).toBeUndefined();
  });
});

describe("leva E: miniatura e logo", () => {
  it("a miniatura desenha uma caixa por etapa e uma seta por ligação", () => {
    const { container } = render(<MiniaturaDoMapa raiz={mapa().raiz} />);
    expect(container.querySelector("svg")).not.toBeNull();
    expect(container.querySelectorAll("[data-etapa]").length + container.querySelectorAll("rect").length).toBeGreaterThanOrEqual(2);
    expect(container.querySelectorAll("path").length).toBeGreaterThanOrEqual(1);
  });
  it("logo: produto com arte própria usa a arte; sem arte usa monograma ou a logo da Aceleriq", () => {
    expect(logoDoMapa({ tipo: "aceleriq", produtoId: "atrai", nome: "Atrai" } as never, "x").tipo).toBe("produto");
    expect(monograma("GATUM Café")).toMatch(/^[A-Z]{1,2}$/);
  });
});

describe("leva E: logo do Já Limpo (aprovada 08/12 18h02)", () => {
  it("o produto ja-limpo usa o símbolo próprio", () => {
    const l = logoDoMapa({ tipo: "aceleriq", produtoId: "ja-limpo", nome: "Já Limpo" } as never, "Rascunho · Já Limpo");
    expect(l.tipo).toBe("produto");
    expect(l.src).toMatch(/ja-limpo/);
  });
});
