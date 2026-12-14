import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { JORNADAS_V4, ROTAS_V4, VERSAO_ROTAS_V4 } from "@/lib/comercial/rotasV4";
import { entradaV4Valida, mapaDaEntradaV4, montarNivelV4 } from "@/features/lab-canvas/entrada-v4";
import { canvasDoMapa, mapaDoCanvas, nivelValido } from "@/features/lab-canvas/persistencia";
import { produtoDaAceleriq, produtosDaAceleriq } from "@/features/lab-canvas/dono";
import { GRUPO_DO_PRODUTO } from "@/features/grupos-de-projetos/sugeridos";
import { mapaRascunhoDoProduto } from "@/features/grupos-de-projetos/semente";
import { logoDoMapa } from "@/features/lab-canvas/LogoDoMapa";
import { nomeCurtoDoFunil } from "@/features/lab-canvas/nome-do-funil";
import type { MapaDoLab } from "@/features/lab-canvas/tipos";

/** 14/12/2026: entrada V4 dos funis NOVOS da agência no Lab; legados intactos. Dados sintéticos. */

const m = vi.hoisted(() => ({ criar: vi.fn() }));
vi.mock("@/lib/laboratorio/api", async (orig) => ({ ...(await orig<typeof import("@/lib/laboratorio/api")>()), criarProjeto: m.criar }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }));

import IntakeTypeform from "@/features/lab-canvas/telas/IntakeTypeform";

afterEach(cleanup);

describe("Lab: mapa novo pelas 12 rotas", () => {
  it("cada rota monta canais → página → etapas da jornada, com setas válidas", () => {
    for (const r of ROTAS_V4) {
      const n = montarNivelV4(r.id)!;
      const etapas = JORNADAS_V4[r.jornada].etapas;
      expect(n.etapas).toHaveLength(3 + etapas.length);
      expect(n.etapas.slice(3).map((e) => e.titulo.toLowerCase())).toEqual(etapas.map((e) => e.toLowerCase()));
      // Passa pela mesma validação do salvar sem perder etapa nem seta.
      const valido = nivelValido(n)!;
      expect(valido.etapas).toHaveLength(n.etapas.length);
      expect(valido.setas).toHaveLength(n.setas.length);
      expect(n.chips!.find((c) => c.rotulo === "Jornada")!.valor).toBe(JORNADAS_V4[r.jornada].nome);
    }
    expect(montarNivelV4("nao.existe")).toBeNull();
  });

  it("o preço vem decidido ou explicitamente pendente, nunca exemplo inventado", () => {
    const precoDoPagamento = (rota: string) => montarNivelV4(rota)!.etapas.find((e) => e.titulo === "Pagamento")!;
    expect(precoDoPagamento("growth.cobranca")).toMatchObject({ preco: "R$ 997", exemplo: false });
    expect(precoDoPagamento("black.direcao").preco).toBe("R$ 4.990");
    expect(precoDoPagamento("intelligence.verba").preco).toMatch(/a definir pelo Almir/);
    expect(mapaDaEntradaV4("sites.destino")!.oferta.preco).toBe("Sob orçamento separado");
  });

  it("grava e relê a entrada V4 com versão; dono Aceleriq sem produto antigo", () => {
    for (const r of ROTAS_V4) {
      const mapa = mapaDaEntradaV4(r.id, { tipo: "funil", contexto: "contexto sintético" })!;
      expect(mapa.dono).toEqual({ tipo: "aceleriq", produtoId: null });
      const relido = mapaDoCanvas(canvasDoMapa(mapa))!;
      expect(relido.entradaV4).toEqual({ versao: VERSAO_ROTAS_V4, rota: r.id, oferta: r.oferta, angulo: r.angulo, jornada: r.jornada });
      expect(relido.modelo).toBe(`v4-${r.jornada}`);
      expect(relido.raiz.etapas).toHaveLength(mapa.raiz.etapas.length);
    }
  });

  it("entrada V4 inválida é descartada e o mapa segue como legado", () => {
    expect(entradaV4Valida({ versao: "rotas-v4/1", rota: "trafego-pago" })).toBeUndefined();
    expect(entradaV4Valida({ versao: "x", rota: "growth.cobranca" })).toBeUndefined();
    expect(entradaV4Valida(null)).toBeUndefined();
  });
});

describe("Lab: legados intactos (por id, grupos e clientes)", () => {
  it("os 20 produtos antigos continuam resolvidos pelo id e cada um no seu grupo", () => {
    expect(produtosDaAceleriq()).toHaveLength(20);
    expect(Object.keys(GRUPO_DO_PRODUTO)).toHaveLength(20);
    for (const p of produtosDaAceleriq()) {
      expect(produtoDaAceleriq(p.produto.id)!.produto.id).toBe(p.produto.id);
      expect(GRUPO_DO_PRODUTO[p.produto.id]).toBeTruthy();
    }
  });

  it("mapa legado relido fica igual: sem entradaV4, mesmo dono, nome curto e logo", () => {
    const legado = mapaRascunhoDoProduto("atrai")!;
    const relido = mapaDoCanvas(canvasDoMapa(legado))!;
    expect(relido.entradaV4).toBeUndefined();
    expect(relido.dono).toEqual({ tipo: "aceleriq", produtoId: "atrai" });
    expect(nomeCurtoDoFunil("Rascunho · Atrai (mês de conteúdo pronto)", relido.dono)).toBe("Atrai");
    expect(logoDoMapa(relido.dono as never, relido.nome).tipo).toBe("produto");
  });

  it("mapa de cliente e livre não ganham entrada V4", () => {
    const base = mapaRascunhoDoProduto("atrai")!;
    const cliente: MapaDoLab = { ...base, dono: { tipo: "cliente", clienteId: "c-sintetico", nome: "Cliente Sintético" } };
    expect(mapaDoCanvas(canvasDoMapa(cliente))!.dono).toEqual(cliente.dono);
    expect(mapaDoCanvas(canvasDoMapa(cliente))!.entradaV4).toBeUndefined();
  });
});

describe("Lab: intake da agência troca a lista antiga pelas ofertas V4", () => {
  it("Aceleriq mostra 6 ofertas com 12 ângulos, a jornada, e monta o mapa V4 sem cliente", async () => {
    m.criar.mockResolvedValue({ id: "p-sintetico" });
    const pronto = vi.fn();
    render(<IntakeTypeform pedido="" modeloInicial={null} clientes={[]} onCancelar={() => {}} onPronto={pronto} />);
    fireEvent.click(screen.getByText("Aceleriq"));
    expect(await screen.findByText("Qual oferta e qual ângulo?")).toBeInTheDocument();
    expect(document.querySelectorAll("[data-oferta-v4]")).toHaveLength(6);
    expect(document.querySelectorAll("[data-rota-v4]")).toHaveLength(12);
    expect(screen.queryByText(/Tráfego pago \(Pulso/)).toBeNull();
    fireEvent.click(document.querySelector('[data-rota-v4="performance.curiosos"]') as HTMLElement);
    fireEvent.click(document.querySelector("[data-seguir]") as HTMLElement);
    expect(document.querySelector("[data-jornada-v4]")!.getAttribute("data-jornada-v4")).toBe("recorrencia");
    fireEvent.click(document.querySelector("[data-seguir]") as HTMLElement);
    fireEvent.click(document.querySelector("[data-seguir]") as HTMLElement);
    fireEvent.click(document.querySelector("[data-seguir]") as HTMLElement);
    fireEvent.click(await screen.findByText("Montar o canvas"));
    await waitFor(() => expect(pronto).toHaveBeenCalledWith("p-sintetico"));
    const corpo = m.criar.mock.calls[0][0];
    expect(corpo.client_id).toBeNull();
    const mapa = mapaDoCanvas(corpo.canvas)!;
    expect(mapa.entradaV4!.rota).toBe("performance.curiosos");
    expect(mapa.oferta.preco).toBe("R$ 2.490");
    expect(mapa.dono).toEqual({ tipo: "aceleriq", produtoId: null });
  });
});
