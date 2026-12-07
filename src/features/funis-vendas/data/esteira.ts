import type { EtapaDaEsteira, TipoDeEtapa } from "../tipos";

export const COLUNAS_DA_ESTEIRA: TipoDeEtapa[] = ["entrada", "order_bump", "upsell", "downsell"];

export const ROTULO_DA_COLUNA: Record<TipoDeEtapa, string> = {
  entrada: "Entrada",
  order_bump: "Order bump",
  upsell: "Upsell",
  downsell: "Downsell",
};

export type OrdemDaEsteira = Record<TipoDeEtapa, string[]>;

export function ordemInicial(etapas: EtapaDaEsteira[]): OrdemDaEsteira {
  const ordem: OrdemDaEsteira = { entrada: [], order_bump: [], upsell: [], downsell: [] };
  const lista = [...etapas].sort((a, b) => a.ordem - b.ordem);
  for (const etapa of lista) ordem[etapa.tipo].push(etapa.id);
  return ordem;
}

function ehOrdem(valor: unknown): valor is Partial<Record<TipoDeEtapa, unknown>> {
  return !!valor && typeof valor === "object";
}

/** Junta a ordem guardada no navegador com as etapas do mapa. Etapa nova entra no fim da coluna de origem. */
export function aplicarOrdemGuardada(inicial: OrdemDaEsteira, guardada: unknown): OrdemDaEsteira {
  const ids = new Set(COLUNAS_DA_ESTEIRA.flatMap((coluna) => inicial[coluna]));
  const saida: OrdemDaEsteira = { entrada: [], order_bump: [], upsell: [], downsell: [] };
  const usados = new Set<string>();
  if (ehOrdem(guardada)) {
    for (const coluna of COLUNAS_DA_ESTEIRA) {
      const lista = guardada[coluna];
      if (!Array.isArray(lista)) continue;
      for (const id of lista) {
        if (typeof id !== "string" || !ids.has(id) || usados.has(id)) continue;
        saida[coluna].push(id);
        usados.add(id);
      }
    }
  }
  for (const coluna of COLUNAS_DA_ESTEIRA) {
    for (const id of inicial[coluna]) {
      if (usados.has(id)) continue;
      saida[coluna].push(id);
      usados.add(id);
    }
  }
  return saida;
}

export function colunaDe(ordem: OrdemDaEsteira, id: string): TipoDeEtapa | null {
  for (const coluna of COLUNAS_DA_ESTEIRA) {
    if (ordem[coluna].includes(id)) return coluna;
  }
  return null;
}

export function moverEtapa(ordem: OrdemDaEsteira, id: string, coluna: TipoDeEtapa, indice: number): OrdemDaEsteira {
  const proxima: OrdemDaEsteira = {
    entrada: ordem.entrada.filter((item) => item !== id),
    order_bump: ordem.order_bump.filter((item) => item !== id),
    upsell: ordem.upsell.filter((item) => item !== id),
    downsell: ordem.downsell.filter((item) => item !== id),
  };
  const lista = proxima[coluna];
  const limite = Math.max(0, Math.min(indice, lista.length));
  lista.splice(limite, 0, id);
  return proxima;
}

export function subirOuDescer(ordem: OrdemDaEsteira, id: string, sentido: -1 | 1): OrdemDaEsteira {
  const coluna = colunaDe(ordem, id);
  if (!coluna) return ordem;
  const indice = ordem[coluna].indexOf(id);
  const destino = indice + sentido;
  if (destino < 0 || destino >= ordem[coluna].length) return ordem;
  return moverEtapa(ordem, id, coluna, destino);
}
