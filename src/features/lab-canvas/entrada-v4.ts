import { ETAPAS } from "./catalogo";
import { JORNADAS_V4, OFERTAS_V4, VERSAO_ROTAS_V4, jornadaV4, ofertaV4, rotaV4, type JornadaV4Id, type OfertaV4Id } from "@/lib/comercial/rotasV4";
import type { EntradaV4DoMapa, EtapaDoMapa, MapaDoLab, NivelDoMapa, OfertaDoMapa, SetaDoMapa, TipoDeEtapa, TipoDoMapa } from "./tipos";

/**
 * Entrada V4 dos NOVOS funis da própria agência no Lab: no lugar da lista antiga de produtos,
 * a pessoa escolhe uma das 6 ofertas, um dos 12 ângulos e o canvas nasce com a jornada
 * (diagnóstico, recorrência ou projeto) e as etapas dela.
 *
 * Legados não passam por aqui: mapas com `dono.produtoId` seguem lidos pelo id do produto antigo
 * (dono.ts), com logo, nome curto e agrupamento como estavam. Clientes e "livre" não mudam.
 */

export const MODELO_V4_PREFIXO = "v4-";
export const modeloDaJornadaV4 = (j: JornadaV4Id) => `${MODELO_V4_PREFIXO}${j}`;

function tipoDaEtapaDaJornada(nome: string): TipoDeEtapa {
  const n = nome.toLowerCase();
  if (/pagamento|cobran/.test(n)) return "checkout";
  if (/reuni|qualifica|pergunta|problema/.test(n)) return "call";
  if (/implanta|entrega|suporte/.test(n)) return "membros";
  if (/revis/.test(n)) return "espera";
  return "aplicacao";
}

function etapa(id: string, tipo: TipoDeEtapa, coluna: number, linha: number, extra: Partial<EtapaDoMapa> = {}): EtapaDoMapa {
  const def = ETAPAS[tipo];
  return { id, tipo, coluna, linha, titulo: def.rotulo, canal: def.canal, ferramenta: def.ferramenta, motor: def.motor, metricas: [{ rotulo: "Pessoas", valor: null, fonte: "sem fonte" }], ...extra };
}

/** A oferta do mapa com o preço como foi decidido (fixo, a definir pelo Almir ou orçamento separado). */
export function ofertaDoMapaV4(oferta: OfertaV4Id): OfertaDoMapa | null {
  const o = ofertaV4(oferta);
  if (!o) return null;
  return { objetivo: `Jornada de ${JORNADAS_V4[o.jornada].nome.toLowerCase()}`, produto: o.nome, preco: o.preco.rotulo, entregas: [] };
}

/** Monta o canvas da rota: canais → página da rota → etapas da jornada, em linha. */
export function montarNivelV4(rotaId: string): NivelDoMapa | null {
  const r = rotaV4(rotaId);
  const o = r && ofertaV4(r.oferta);
  if (!r || !o) return null;
  const j = JORNADAS_V4[r.jornada];
  const etapas: EtapaDoMapa[] = [
    etapa("anuncio", "anuncio", 0, 0, { legenda: `Ângulo: ${r.rotulo.split(" · ").pop()}` }),
    etapa("organico", "organico", 0, 2),
    etapa("pagina", "landing", 1, 1, { titulo: r.rotulo, legenda: "Página da rota" }),
  ];
  const setas: SetaDoMapa[] = [
    { id: "anuncio__pagina", de: "anuncio", para: "pagina", rotulo: "clique", tom: "neutro" },
    { id: "organico__pagina", de: "organico", para: "pagina", rotulo: "clique", tom: "neutro" },
  ];
  let anterior = "pagina";
  j.etapas.forEach((nome, i) => {
    const id = `j${i + 1}`;
    const tipo = tipoDaEtapaDaJornada(nome);
    const preco = /pagamento/.test(nome) ? o.preco.rotulo : undefined;
    etapas.push(etapa(id, tipo, i + 2, 1, { titulo: nome.charAt(0).toUpperCase() + nome.slice(1), legenda: `${j.nome} · etapa ${i + 1} de ${j.etapas.length}`, ...(preco ? { preco, exemplo: false } : {}) }));
    setas.push({ id: `${anterior}__${id}`, de: anterior, para: id, tom: "neutro" });
    anterior = id;
  });
  return {
    id: "raiz",
    titulo: `${o.nome} · jornada de ${j.nome.toLowerCase()}`,
    etapas,
    setas,
    chips: [
      { rotulo: "Oferta", valor: o.nome, fonte: VERSAO_ROTAS_V4 },
      { rotulo: "Preço", valor: o.preco.rotulo, fonte: VERSAO_ROTAS_V4 },
      { rotulo: "Jornada", valor: j.nome, fonte: VERSAO_ROTAS_V4 },
    ],
  };
}

/** Mapa novo da agência pela rota V4. Dono Aceleriq sem produto antigo (produtoId null): não entra em grupo de legado. */
export function mapaDaEntradaV4(rotaId: string, opcoes: { tipo?: TipoDoMapa; contexto?: string } = {}): MapaDoLab | null {
  const r = rotaV4(rotaId);
  const raiz = montarNivelV4(rotaId);
  const oferta = r ? ofertaDoMapaV4(r.oferta) : null;
  if (!r || !raiz || !oferta) return null;
  return {
    formato: "lab-canvas-v1",
    tipo: opcoes.tipo || "funil",
    modelo: modeloDaJornadaV4(r.jornada),
    nome: `${r.rotulo} · ${JORNADAS_V4[r.jornada].nome}`.slice(0, 110),
    dono: { tipo: "aceleriq", produtoId: null },
    oferta,
    respostas: { contexto: (opcoes.contexto || "").slice(0, 2000) },
    entradaV4: { versao: VERSAO_ROTAS_V4, rota: r.id, oferta: r.oferta, angulo: r.angulo, jornada: r.jornada },
    raiz,
  };
}

/** Lê a entrada V4 salva no mapa; qualquer coisa fora do catálogo volta undefined (mapa segue legado). */
export function entradaV4Valida(v: unknown): EntradaV4DoMapa | undefined {
  if (!v || typeof v !== "object") return undefined;
  const o = v as Record<string, unknown>;
  const r = rotaV4(typeof o.rota === "string" ? o.rota : null);
  if (!r || typeof o.versao !== "string" || !/^rotas-v4\/\d+$/.test(o.versao) || !jornadaV4(r.jornada)) return undefined;
  return { versao: o.versao, rota: r.id, oferta: r.oferta, angulo: r.angulo, jornada: r.jornada };
}

/** As 6 ofertas para a tela, cada uma com seus 2 ângulos. */
export const OFERTAS_DA_ENTRADA_V4 = OFERTAS_V4;
