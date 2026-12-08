import type { ConsultaDeKpiDeAnuncio, KpiDeVenda, LeitorDeAnuncios, PontoDeAnuncio } from "../tipos";

/** Produtos que o pedido marcou como lançamento manual. O anúncio segue "sem dado". */
const LANCAMENTO_MANUAL = new Set(["atrai", "cliente-de-volta"]);

export function lancamentoManual(produtoId: string): boolean {
  return LANCAMENTO_MANUAL.has(produtoId);
}

const CAMPOS_DE_ANUNCIO: Array<{ id: string; nome: string; campo: keyof Omit<PontoDeAnuncio, "dia"> }> = [
  { id: "gasto", nome: "Gasto em anúncio", campo: "gasto" },
  { id: "impressoes", nome: "Impressões", campo: "impressoes" },
  { id: "cliques", nome: "Cliques", campo: "cliques" },
  { id: "conversas", nome: "Conversas", campo: "conversas" },
];

function somar(serie: PontoDeAnuncio[], campo: keyof Omit<PontoDeAnuncio, "dia">): number | null {
  let total = 0;
  let algum = false;
  for (const ponto of serie) {
    const valor = ponto[campo];
    if (typeof valor !== "number" || !Number.isFinite(valor)) continue;
    total += valor;
    algum = true;
  }
  return algum ? total : null;
}

export function montarKpisDeAnuncio(produtoId: string, serie: PontoDeAnuncio[]): KpiDeVenda[] {
  const marca = lancamentoManual(produtoId) ? "lançamento manual" : null;
  return CAMPOS_DE_ANUNCIO.map((campo) => ({
    id: `ads:${campo.id}`,
    nome: campo.nome,
    valor: somar(serie, campo.campo),
    fonte: "ads" as const,
    marca,
  }));
}

export const leitorDeAnunciosVazio: LeitorDeAnuncios = {
  async lerSerie() {
    return [];
  },
};

export async function lerKpisDeAnuncio(
  consulta: ConsultaDeKpiDeAnuncio,
  produtoId: string,
  leitor: LeitorDeAnuncios = leitorDeAnunciosVazio,
): Promise<KpiDeVenda[]> {
  const serie = await leitor.lerSerie(consulta);
  return montarKpisDeAnuncio(produtoId, serie);
}

export function rotuloDoKpi(kpi: KpiDeVenda): string {
  if (kpi.valor === null || kpi.valor === "") return "sem dado";
  return String(kpi.valor);
}
