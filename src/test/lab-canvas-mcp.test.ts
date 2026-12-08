import { describe, expect, it } from "vitest";
import { ETAPAS } from "@/features/lab-canvas/catalogo";
import { modeloPorId } from "@/features/lab-canvas/templates";
import {
  aplicarOperacoes,
  canvasComMapa,
  mapaDoCanvas,
  somarVendas,
  TIPOS_DE_ETAPA,
  type Mapa,
} from "../../supabase/functions/mcp-server/modulos/lab-canvas-regras";
import { ACOES_DA_PONTE, acaoPermitida } from "../../supabase/functions/mcp-server/modulos/mcp-mesas-ponte";

const mapaDeTeste = (): Mapa => ({ formato: "lab-canvas-v1", modelo: "tripwire", nome: "Tripwire", dono: { tipo: "livre" }, oferta: {}, raiz: modeloPorId("tripwire")!.montar(null) }) as unknown as Mapa;

describe("MCP lab canvas (2.57.0)", () => {
  it("os tipos do MCP batem com ETAPAS da tela", () => {
    expect([...TIPOS_DE_ETAPA].sort()).toEqual(Object.keys(ETAPAS).sort());
  });

  it("a ponte só abre laboratorio e preencher-ia nas ações do canvas", () => {
    expect(acaoPermitida("laboratorio", "projeto_salvar")).toBe(true);
    expect(acaoPermitida("laboratorio", "executar")).toBe(false);
    expect(acaoPermitida("preencher-ia", "preencher")).toBe(true);
    expect(ACOES_DA_PONTE["mesa-ads"]).not.toContain("conta_acao_executar");
  });

  it("adiciona, liga, atualiza e desliga; recusa auto-ligação e duplicada (tudo ou nada)", () => {
    const m = mapaDeTeste();
    const primeira = m.raiz.etapas[0].id;
    const r = aplicarOperacoes(m, [{ op: "adicionar_etapa", tipo: "upsell", titulo: "Upsell VIP", ligar_de: primeira }]);
    expect(r.erros).toEqual([]);
    const novo = String(r.feitos[0].id);
    expect(r.mapa.raiz.etapas.some((e) => e.id === novo && e.titulo === "Upsell VIP")).toBe(true);
    expect(r.mapa.raiz.setas.some((s) => s.de === primeira && s.para === novo)).toBe(true);

    const dup = aplicarOperacoes(r.mapa, [{ op: "ligar", de: primeira, para: novo }]);
    expect(dup.erros[0]).toMatch(/já existe/);
    const auto = aplicarOperacoes(r.mapa, [{ op: "ligar", de: novo, para: novo }]);
    expect(auto.erros[0]).toMatch(/mesma/);

    const tudoOuNada = aplicarOperacoes(r.mapa, [{ op: "atualizar_etapa", id: novo, campos: { titulo: "Outro" } }, { op: "remover_etapa", id: "nao_existe" }]);
    expect(tudoOuNada.erros.length).toBe(1);

    const s = aplicarOperacoes(r.mapa, [{ op: "atualizar_seta", de: primeira, para: novo, rotulo: "sim", valor: "R$ 97", tom: "verde" }, { op: "aplicar_copy", id: novo, copy: { headline: "Oi", bullets: ["a", "b"] } }]);
    expect(s.erros).toEqual([]);
    const seta = s.mapa.raiz.setas.find((x) => x.de === primeira && x.para === novo)!;
    expect(seta).toMatchObject({ rotulo: "sim", valor: "R$ 97", tom: "verde" });
    expect((s.mapa.raiz.etapas.find((e) => e.id === novo) as Record<string, unknown>).copy).toMatchObject({ headline: "Oi", bullets: ["a", "b"], origem: "mcp" });

    const fim = aplicarOperacoes(s.mapa, [{ op: "remover_etapa", id: novo }]);
    expect(fim.mapa.raiz.setas.some((x) => x.de === novo || x.para === novo)).toBe(false);
  });

  it("recusa tipo e campo desconhecidos", () => {
    const m = mapaDeTeste();
    expect(aplicarOperacoes(m, [{ op: "adicionar_etapa", tipo: "inventado" }]).erros[0]).toMatch(/não existe/);
    expect(aplicarOperacoes(m, [{ op: "atualizar_etapa", id: m.raiz.etapas[0].id, campos: { coluna: 9 } }]).erros[0]).toMatch(/não é editável/);
  });

  it("lê e regrava o mapa dentro do canvas sem perder o resto", () => {
    const m = mapaDeTeste();
    const canvas = { versao: 1, nos: [{ id: "mapa_do_funil", tipo: "funil", dados: { formato: "lab-canvas-v1", mapa: m, outro: 1 } }, { id: "x", tipo: "nota" }] };
    expect(mapaDoCanvas(canvas)?.nome).toBe(m.nome);
    const novo = canvasComMapa(canvas, { ...m, nome: "Novo" }) as { nos: { dados?: Record<string, unknown> }[] };
    expect(mapaDoCanvas(novo)?.nome).toBe("Novo");
    expect(novo.nos[0].dados?.outro).toBe(1);
    expect(novo.nos.length).toBe(2);
    expect(mapaDoCanvas({ nos: [{ id: "mapa_do_funil", dados: { formato: "outro" } }] })).toBeNull();
  });

  it("soma vendas sem inventar receita", () => {
    expect(somarVendas([{ tipo: "compra_aprovada", valor: null }, { tipo: "carrinho_abandonado" }])).toMatchObject({ compras: 1, receita: null, carrinhos: 1 });
    expect(somarVendas([{ tipo: "compra_aprovada", valor: 497 }, { tipo: "reembolso" }])).toMatchObject({ compras: 1, receita: 497, reembolsos: 1 });
  });
});
