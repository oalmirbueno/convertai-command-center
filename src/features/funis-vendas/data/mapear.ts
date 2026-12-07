import type {
  CanalDeVenda,
  CanalVinculado,
  CopyDeOferta,
  CriativoVinculado,
  DecisaoDoAlmir,
  DetalheDoFunil,
  EtapaDaEsteira,
  FaseDoPlano,
  FunilDeVenda,
  IcpDeVenda,
  IntegracaoDeVenda,
  KpiDeVenda,
  MapaDaTela,
  OfertaDeVenda,
  Preco,
  ProdutoDeVenda,
} from "../tipos";
import { lancamentoManual, montarKpisDeAnuncio, rotuloDoKpi } from "./kpis";
import { normalizarPreco } from "./preco";

type SeedPreco = { valor?: unknown; status?: unknown; nota?: unknown };
type SeedOferta = {
  id?: unknown;
  nome?: unknown;
  o_que_e?: unknown;
  preco?: SeedPreco;
  inclui?: unknown;
  nao_inclui?: unknown;
  como_paga?: unknown;
};
type SeedIcp = {
  id?: unknown;
  nome?: unknown;
  quem_decide?: unknown;
  dor?: unknown;
  gatilho?: unknown;
  objecao_principal?: unknown;
  canal_principal?: unknown;
  angulo_de_copy?: unknown;
  evidencia?: unknown;
  nivel_evidencia?: unknown;
  prioridade_teste?: unknown;
  universo_fonte?: unknown;
  faturamento_alvo?: unknown;
};
type SeedCanal = { canal?: unknown; papel?: unknown; observacao?: unknown };
type SeedCriativo = { formato?: unknown; angulo?: unknown };
type SeedProduto = {
  id?: unknown;
  nome?: unknown;
  grupo?: unknown;
  slug_painel?: unknown;
  status_produto?: unknown;
  resumo?: unknown;
  venda_tipo?: unknown;
  ofertas?: unknown;
  icps?: unknown;
  descartados_por_ora?: unknown;
  canais?: unknown;
  criativos?: unknown;
  esteira?: {
    entrada?: unknown;
    core?: unknown;
    upsell?: unknown;
    downsell?: unknown;
    recorrencia?: unknown;
    etapas?: unknown;
  };
  copy_base?: {
    headline?: unknown;
    subheadline?: unknown;
    bullets?: unknown;
    cta?: unknown;
    abertura_direct?: unknown;
    objecao_principal?: { objecao?: unknown; resposta?: unknown } | unknown;
    nao_dizer?: unknown;
  };
  plano_de_teste?: {
    metrica_primaria?: unknown;
    metrica_secundaria?: unknown;
    regra_de_decisao?: unknown;
  };
  decisoes_almir?: unknown;
  fontes?: unknown;
};
type SeedMapa = {
  meta?: { gerado_em?: unknown; versao?: unknown };
  esteira_mestra?: { nos?: unknown; arestas?: unknown };
  plano_de_teste_geral?: unknown;
  conflitos_encontrados?: unknown;
  decisoes_do_almir?: unknown;
  produtos?: unknown;
};

const PRIORIDADE: Record<string, string> = {
  "1": "testar primeiro",
  "2": "testar na rodada seguinte",
  "3": "backlog",
};

const NIVEL: Record<string, string> = {
  A: "carteira",
  B: "mercado",
  C: "hipótese",
};

function texto(valor: unknown): string | null {
  if (typeof valor !== "string") return null;
  const limpo = valor.trim();
  if (!limpo || limpo === "—" || limpo === "-" || limpo === "–") return null;
  return limpo;
}

function listaDeTexto(valor: unknown): string[] {
  if (!Array.isArray(valor)) return [];
  return valor.map(texto).filter((item): item is string => !!item);
}

function idEstavel(funilId: string, tipo: string, titulo: string): string {
  let hash = 0;
  const base = `${tipo}\0${titulo}`;
  for (let i = 0; i < base.length; i += 1) hash = (hash * 31 + base.charCodeAt(i)) >>> 0;
  return `${funilId}:${tipo}:${hash.toString(36)}`;
}

function classificarCanal(vendaTipo: string | null, canais: CanalVinculado[]): { canal: CanalDeVenda; rotulo: string } {
  const venda = (vendaTipo || "").toLowerCase();
  const comTexto = canais.map((canal) => ({
    rotulo: canal.canal,
    nome: canal.canal.toLowerCase(),
  }));
  const achar = (regra: RegExp) => comTexto.find((canal) => regra.test(canal.nome));
  const landing = achar(/\blp\b|landing|checkout|aceleriq\.(?:com\.br|online|com)|p[aá]gina\s+\//);
  const vendaPorLanding = /autosservi/.test(venda) || (/checkout/.test(venda) && !/sem checkout/.test(venda));
  if (landing || vendaPorLanding) return { canal: "landing_page", rotulo: landing?.rotulo || canais[0]?.canal || vendaTipo || "sem dado" };
  const resposta = achar(/resposta direta/);
  if (resposta || /resposta direta/.test(venda)) return { canal: "resposta_direta", rotulo: resposta?.rotulo || vendaTipo || "sem dado" };
  const anuncio = achar(/an[uú]ncio|tr[aá]fego pago|verba/);
  if (anuncio) return { canal: "trafego_pago", rotulo: anuncio.rotulo };
  const whatsapp = achar(/whatsapp/);
  if (whatsapp) return { canal: "whatsapp", rotulo: whatsapp.rotulo };
  const direct = achar(/direct/);
  if (direct) return { canal: "direct", rotulo: direct.rotulo };
  return { canal: "direct", rotulo: canais[0]?.canal || vendaTipo || "sem dado" };
}

function landingDe(canais: CanalVinculado[]): { url: string | null; rotulo: string | null } {
  for (const canal of canais) {
    const textoCanal = canal.canal;
    const host = textoCanal.match(/\b((?:[a-z0-9-]+\.)?aceleriq\.(?:com\.br|online|com)(?:\/[a-z0-9/_-]*)?)/i);
    if (host) return { url: `https://${host[1]}`, rotulo: textoCanal };
    if (/^p[aá]gina\s+\//i.test(textoCanal)) return { url: null, rotulo: textoCanal };
  }
  return { url: null, rotulo: null };
}

function copyDe(bruto: SeedProduto["copy_base"]): CopyDeOferta {
  const objecao = bruto && bruto.objecao_principal && typeof bruto.objecao_principal === "object"
    ? bruto.objecao_principal as { objecao?: unknown; resposta?: unknown }
    : null;
  return {
    headline: texto(bruto?.headline),
    subheadline: texto(bruto?.subheadline),
    bullets: listaDeTexto(bruto?.bullets),
    cta: texto(bruto?.cta),
    aberturaDirect: texto(bruto?.abertura_direct),
    objecao: texto(objecao?.objecao),
    resposta: texto(objecao?.resposta),
    naoDizer: listaDeTexto(bruto?.nao_dizer),
  };
}

function ofertaDe(bruto: SeedOferta, copy: CopyDeOferta, indice: number): OfertaDeVenda {
  const nome = texto(bruto.nome) || `Oferta ${indice + 1}`;
  return {
    id: texto(bruto.id) || `oferta-${indice + 1}`,
    nome,
    oQueE: texto(bruto.o_que_e),
    preco: normalizarPreco(bruto.preco),
    inclui: listaDeTexto(bruto.inclui),
    naoInclui: listaDeTexto(bruto.nao_inclui),
    comoPaga: texto(bruto.como_paga),
    copy,
  };
}

function precoDaOfertaCitada(titulo: string, ofertas: OfertaDeVenda[]): { ofertaId: string | null; preco: Preco | null } {
  const baixo = titulo.toLowerCase();
  const citadas = ofertas.filter((oferta) => oferta.nome && baixo.includes(oferta.nome.toLowerCase()));
  if (citadas.length !== 1) return { ofertaId: null, preco: null };
  return { ofertaId: citadas[0].id, preco: citadas[0].preco };
}

function etapasDe(funilId: string, produto: SeedProduto, ofertas: OfertaDeVenda[]): EtapaDaEsteira[] {
  const esteira = produto.esteira || {};
  const itens: Array<{ tipo: EtapaDaEsteira["tipo"]; titulo: string }> = [];
  const entrada = texto(esteira.entrada);
  if (entrada) itens.push({ tipo: "entrada", titulo: entrada });
  for (const etapa of listaDeTexto(esteira.etapas)) itens.push({ tipo: "entrada", titulo: etapa });
  for (const etapa of listaDeTexto(esteira.upsell)) itens.push({ tipo: "upsell", titulo: etapa });
  for (const etapa of listaDeTexto(esteira.downsell)) itens.push({ tipo: "downsell", titulo: etapa });
  const ordemPorTipo: Record<EtapaDaEsteira["tipo"], number> = { entrada: 0, order_bump: 0, upsell: 0, downsell: 0 };
  return itens.map((item) => {
    const ordem = ordemPorTipo[item.tipo];
    ordemPorTipo[item.tipo] += 1;
    const vinculo = precoDaOfertaCitada(item.titulo, ofertas);
    return {
      id: idEstavel(funilId, item.tipo, item.titulo),
      tipo: item.tipo,
      ordem,
      titulo: item.titulo,
      ofertaId: vinculo.ofertaId,
      preco: vinculo.preco,
    };
  });
}

function icpDe(bruto: SeedIcp, indice: number): IcpDeVenda {
  const nivel = texto(bruto.nivel_evidencia);
  const prioridade = typeof bruto.prioridade_teste === "number" ? bruto.prioridade_teste : null;
  const angulo = texto(bruto.angulo_de_copy);
  return {
    id: texto(bruto.id) || `icp-${indice + 1}`,
    nome: texto(bruto.nome) || "ICP sem nome",
    hipotese: angulo,
    statusTeste: prioridade !== null ? PRIORIDADE[String(prioridade)] || "sem dado" : "sem dado",
    nivelEvidencia: nivel ? NIVEL[nivel] || nivel : null,
    prioridade,
    canal: texto(bruto.canal_principal),
    dor: texto(bruto.dor),
    gatilho: texto(bruto.gatilho),
    objecao: texto(bruto.objecao_principal),
    quemDecide: texto(bruto.quem_decide),
    evidencia: texto(bruto.evidencia),
    angulo,
    faturamentoAlvo: texto(bruto.faturamento_alvo),
  };
}

function integracoesDe(produto: SeedProduto, canais: CanalVinculado[]): IntegracaoDeVenda[] {
  const hermes: IntegracaoDeVenda = {
    tipo: "hermes",
    nome: "Rafael",
    modo: "somente leitura",
    detalhe: "Persona Hermes. A tela não chama o Hermes nem envia mensagem.",
  };
  const observacao = canais.map((c) => c.observacao || "").find((item) => /n8n/i.test(item)) || null;
  const nomeFluxo = observacao && /Acq14/.test(observacao)
    ? "Acq14"
    : produto.id === "automacao-sob-medida"
      ? "Automação n8n por fluxo"
      : "n8n";
  const n8n: IntegracaoDeVenda = {
    tipo: "n8n",
    nome: nomeFluxo,
    modo: "planejado",
    detalhe: observacao,
  };
  return [hermes, n8n];
}

function kpisDoProduto(produtoId: string, plano: SeedProduto["plano_de_teste"]): KpiDeVenda[] {
  const marca = lancamentoManual(produtoId) ? "lançamento manual" as const : null;
  const anuncio = montarKpisDeAnuncio(produtoId, []).map((kpi) => ({ ...kpi, marca }));
  const manuais: KpiDeVenda[] = [];
  const primaria = texto(plano?.metrica_primaria);
  const secundaria = texto(plano?.metrica_secundaria);
  if (primaria) manuais.push({ id: "manual:primaria", nome: primaria, valor: null, fonte: "manual", marca: null });
  if (secundaria) manuais.push({ id: "manual:secundaria", nome: secundaria, valor: null, fonte: "manual", marca: null });
  return [...anuncio, ...manuais];
}

function produtoDe(bruto: SeedProduto): ProdutoDeVenda {
  const id = texto(bruto.id) || "sem-id";
  return {
    id,
    nome: texto(bruto.nome) || id,
    slug: texto(bruto.slug_painel) || id,
    grupo: texto(bruto.grupo) || "Sem grupo",
    status: texto(bruto.status_produto) || "sem dado",
    resumo: texto(bruto.resumo) || "",
    donoClienteId: null,
  };
}

export function detalheDoProduto(bruto: SeedProduto): DetalheDoFunil {
  const produto = produtoDe(bruto);
  const canais: CanalVinculado[] = Array.isArray(bruto.canais)
    ? bruto.canais.flatMap((item) => {
      const canal = item as SeedCanal;
      const nome = texto(canal.canal);
      if (!nome) return [];
      return [{ canal: nome, papel: texto(canal.papel), observacao: texto(canal.observacao) }];
    })
    : [];
  const canal = classificarCanal(texto(bruto.venda_tipo), canais);
  const funil: FunilDeVenda = {
    id: produto.id,
    produtoId: produto.id,
    nome: produto.nome,
    canal: canal.canal,
    canalRotulo: canal.rotulo,
    status: produto.status,
    labProjetoId: null,
  };
  const copy = copyDe(bruto.copy_base);
  const ofertas = Array.isArray(bruto.ofertas)
    ? (bruto.ofertas as SeedOferta[]).map((oferta, indice) => ofertaDe(oferta, copy, indice))
    : [];
  const landing = landingDe(canais);
  const plano = bruto.plano_de_teste;
  return {
    produto,
    funil,
    ofertas,
    copy,
    etapas: etapasDe(funil.id, bruto, ofertas),
    entrada: texto(bruto.esteira?.entrada),
    core: texto(bruto.esteira?.core),
    recorrencia: texto(bruto.esteira?.recorrencia),
    icps: Array.isArray(bruto.icps) ? (bruto.icps as SeedIcp[]).map(icpDe) : [],
    descartados: listaDeTexto(bruto.descartados_por_ora),
    canais,
    criativos: Array.isArray(bruto.criativos)
      ? (bruto.criativos as SeedCriativo[]).flatMap((item) => {
        const formato = texto(item.formato);
        if (!formato) return [];
        return [{ formato, angulo: texto(item.angulo) }];
      })
      : [],
    landingUrl: landing.url,
    landingRotulo: landing.rotulo,
    kpis: kpisDoProduto(produto.id, plano),
    integracoes: integracoesDe(bruto, canais),
    decisoes: listaDeTexto(bruto.decisoes_almir),
    fontes: listaDeTexto(bruto.fontes),
    metricaPrimaria: texto(plano?.metrica_primaria),
    metricaSecundaria: texto(plano?.metrica_secundaria),
    regraDeDecisao: texto(plano?.regra_de_decisao),
  };
}

function decisoesDe(bruto: unknown): DecisaoDoAlmir[] {
  if (!Array.isArray(bruto)) return [];
  return bruto.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const decisao = item as { tipo?: unknown; decisao?: unknown; produto?: unknown };
    const textoDecisao = texto(decisao.decisao);
    if (!textoDecisao) return [];
    return [{
      tipo: texto(decisao.tipo) || "decisão",
      decisao: textoDecisao,
      produtoId: texto(decisao.produto),
    }];
  });
}

function planoDe(bruto: unknown): FaseDoPlano[] {
  if (!Array.isArray(bruto)) return [];
  return bruto.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const fase = item as { fase?: unknown; o_que?: unknown; por_que?: unknown };
    const nome = texto(fase.fase);
    if (!nome) return [];
    return [{ fase: nome, oQue: texto(fase.o_que) || "sem dado", porQue: texto(fase.por_que) || "sem dado" }];
  });
}

function esteiraMestraDe(bruto: SeedMapa["esteira_mestra"]): MapaDaTela["esteiraMestra"] {
  const nos = Array.isArray(bruto?.nos)
    ? bruto.nos.flatMap((item) => {
      if (!item || typeof item !== "object") return [];
      const no = item as { id?: unknown; nome?: unknown };
      const id = texto(no.id);
      const nome = texto(no.nome);
      if (!id || !nome) return [];
      return [{ id, nome }];
    })
    : [];
  const arestas = Array.isArray(bruto?.arestas)
    ? bruto.arestas.flatMap((item) => {
      if (!item || typeof item !== "object") return [];
      const aresta = item as { de?: unknown; para?: unknown; tipo?: unknown; condicao?: unknown };
      const de = texto(aresta.de);
      const para = texto(aresta.para);
      if (!de || !para) return [];
      return [{ de, para, tipo: texto(aresta.tipo) || "sem dado", condicao: texto(aresta.condicao) || "sem dado" }];
    })
    : [];
  return { nos, arestas };
}

export function mapaDoSeed(bruto: unknown): { mapa: MapaDaTela; detalhes: DetalheDoFunil[] } {
  const seed = (bruto && typeof bruto === "object" ? bruto : {}) as SeedMapa;
  const produtos = Array.isArray(seed.produtos) ? seed.produtos as SeedProduto[] : [];
  const detalhes = produtos.map(detalheDoProduto);
  const mapa: MapaDaTela = {
    geradoEm: texto(seed.meta?.gerado_em),
    versao: texto(seed.meta?.versao),
    funis: detalhes.map((detalhe) => ({
      produto: detalhe.produto,
      funil: detalhe.funil,
      icps: detalhe.icps.length,
      precoPrincipal: detalhe.ofertas[0]?.preco || null,
      kpis: detalhe.kpis.filter((kpi) => kpi.fonte === "ads"),
    })),
    esteiraMestra: esteiraMestraDe(seed.esteira_mestra),
    decisoesDoAlmir: decisoesDe(seed.decisoes_do_almir),
    conflitos: listaDeTexto(seed.conflitos_encontrados),
    planoDeTeste: planoDe(seed.plano_de_teste_geral),
  };
  return { mapa, detalhes };
}

export function rotuloPrincipalDoKpi(kpis: KpiDeVenda[]): string {
  const anuncio = kpis.find((kpi) => kpi.fonte === "ads") || kpis[0];
  if (!anuncio) return "sem dado";
  const valor = rotuloDoKpi(anuncio);
  return anuncio.marca ? `${valor} · ${anuncio.marca}` : valor;
}
