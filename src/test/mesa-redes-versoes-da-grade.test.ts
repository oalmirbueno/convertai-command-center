import { describe, expect, it } from "vitest";
import { semVersoesSubstituidas } from "../../supabase/functions/mesa-instagram/modulos/versoes-da-grade";

// Dados sintéticos: ids e títulos fictícios.
const item = (id: string, titulo = "Post") => ({ id, titulo, task_id: "t-comum" });

describe("grade da Mesa > Redes: versões por vínculo explícito", () => {
  it("tira o original quando a revisão explícita também está visível", () => {
    const itens = [item("rev"), item("orig"), item("solto")];
    const r = semVersoesSubstituidas(itens, [{ post_id: "rev", revision_of_post_id: "orig" }]);
    expect(r.map((i) => i.id)).toEqual(["rev", "solto"]);
  });

  it("cadeia inteira visível mostra só a ponta, na ordem existente", () => {
    const itens = [item("v1"), item("x"), item("v3"), item("v2")];
    const vinculos = [
      { post_id: "v2", revision_of_post_id: "v1" },
      { post_id: "v3", revision_of_post_id: "v2" },
    ];
    expect(semVersoesSubstituidas(itens, vinculos).map((i) => i.id)).toEqual(["x", "v3"]);
  });

  it("revisão não listável (fora dos itens) preserva a versão anterior", () => {
    const itens = [item("orig")];
    expect(semVersoesSubstituidas(itens, [{ post_id: "rev-oculta", revision_of_post_id: "orig" }]).map((i) => i.id)).toEqual(["orig"]);
  });

  it("ponta fora da grade: o intermediário visível vira a versão mostrada", () => {
    const itens = [item("v1"), item("v2")];
    const vinculos = [
      { post_id: "v2", revision_of_post_id: "v1" },
      { post_id: "v3", revision_of_post_id: "v2" },
    ];
    expect(semVersoesSubstituidas(itens, vinculos).map((i) => i.id)).toEqual(["v2"]);
  });

  it("não usa título nem task_id: peças independentes iguais ficam", () => {
    const itens = [item("a", "Mesmo título"), item("b", "Mesmo título")];
    expect(semVersoesSubstituidas(itens, [])).toEqual(itens);
    expect(semVersoesSubstituidas(itens, [{ post_id: "a", revision_of_post_id: null }]).length).toBe(2);
  });

  it("vínculo circular ou para si mesmo não esconde nada", () => {
    const itens = [item("a"), item("b")];
    const vinculos = [
      { post_id: "a", revision_of_post_id: "b" },
      { post_id: "b", revision_of_post_id: "a" },
    ];
    expect(semVersoesSubstituidas(itens, vinculos).length).toBe(2);
    expect(semVersoesSubstituidas([item("a")], [{ post_id: "a", revision_of_post_id: "a" }]).length).toBe(1);
  });
});
