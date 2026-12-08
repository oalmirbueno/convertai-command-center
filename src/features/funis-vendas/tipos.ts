/**
 * Funis de venda (área /funis). Não é o funil do CRM nem o nó funil do Laboratório.
 * As telas falam só com estes tipos. A Fase B troca o repositório local pelo
 * Supabase sem mudar a forma daqui.
 */

export type CanalDeVenda = "trafego_pago" | "resposta_direta" | "direct" | "whatsapp" | "landing_page";

export type TipoDeEtapa = "entrada" | "order_bump" | "upsell" | "downsell";

export type FonteDeKpi = "manual" | "ads" | "vendas";

export type Preco = {
  valor: string | null;
  status: string;
  nota: string | null;
};

export type ProdutoDeVenda = {
  id: string;
  nome: string;
  /** slug_painel do mapa. Vira o trecho da URL /funis/:slug. */
  slug: string;
  grupo: string;
  status: string;
  resumo: string;
  /** Reservado para um cliente dono. No mapa atual fica vazio: tudo é da Aceleriq. */
  donoClienteId: string | null;
};

export type FunilDeVenda = {
  id: string;
  produtoId: string;
  nome: string;
  canal: CanalDeVenda;
  /** Texto do mapa (canal ou forma de venda). A tela mostra isto, não um rótulo inventado. */
  canalRotulo: string;
  status: string;
  labProjetoId: string | null;
};

export type CopyDeOferta = {
  headline: string | null;
  subheadline: string | null;
  bullets: string[];
  cta: string | null;
  aberturaDirect: string | null;
  objecao: string | null;
  resposta: string | null;
  naoDizer: string[];
};

export type OfertaDeVenda = {
  id: string;
  nome: string;
  oQueE: string | null;
  preco: Preco;
  inclui: string[];
  naoInclui: string[];
  comoPaga: string | null;
  copy: CopyDeOferta;
};

export type EtapaDaEsteira = {
  id: string;
  tipo: TipoDeEtapa;
  ordem: number;
  titulo: string;
  ofertaId: string | null;
  preco: Preco | null;
};

export type IcpDeVenda = {
  id: string;
  nome: string;
  hipotese: string | null;
  statusTeste: string;
  nivelEvidencia: string | null;
  prioridade: number | null;
  canal: string | null;
  dor: string | null;
  gatilho: string | null;
  objecao: string | null;
  quemDecide: string | null;
  evidencia: string | null;
  angulo: string | null;
  faturamentoAlvo: string | null;
};

export type CanalVinculado = {
  canal: string;
  papel: string | null;
  observacao: string | null;
};

export type CriativoVinculado = {
  formato: string;
  angulo: string | null;
};

export type KpiDeVenda = {
  id: string;
  nome: string;
  valor: number | string | null;
  fonte: FonteDeKpi;
  /** "lançamento manual" em Atrai e Cliente de Volta. O valor de anúncio continua null. */
  marca: "lançamento manual" | null;
};

export type IntegracaoDeVenda = {
  tipo: "hermes" | "n8n";
  nome: string;
  modo: "somente leitura" | "planejado";
  detalhe: string | null;
};

export type NoDaEsteiraMestra = { id: string; nome: string };

export type ArestaDaEsteiraMestra = {
  de: string;
  para: string;
  tipo: string;
  condicao: string;
};

export type DecisaoDoAlmir = {
  tipo: string;
  decisao: string;
  produtoId: string | null;
};

export type FaseDoPlano = {
  fase: string;
  oQue: string;
  porQue: string;
};

export type ItemDaLista = {
  produto: ProdutoDeVenda;
  funil: FunilDeVenda;
  icps: number;
  precoPrincipal: Preco | null;
  kpis: KpiDeVenda[];
};

export type MapaDaTela = {
  geradoEm: string | null;
  versao: string | null;
  funis: ItemDaLista[];
  esteiraMestra: { nos: NoDaEsteiraMestra[]; arestas: ArestaDaEsteiraMestra[] };
  decisoesDoAlmir: DecisaoDoAlmir[];
  conflitos: string[];
  planoDeTeste: FaseDoPlano[];
};

export type DetalheDoFunil = {
  produto: ProdutoDeVenda;
  funil: FunilDeVenda;
  ofertas: OfertaDeVenda[];
  copy: CopyDeOferta;
  etapas: EtapaDaEsteira[];
  entrada: string | null;
  core: string | null;
  recorrencia: string | null;
  icps: IcpDeVenda[];
  descartados: string[];
  canais: CanalVinculado[];
  criativos: CriativoVinculado[];
  landingUrl: string | null;
  landingRotulo: string | null;
  kpis: KpiDeVenda[];
  integracoes: IntegracaoDeVenda[];
  decisoes: string[];
  fontes: string[];
  metricaPrimaria: string | null;
  metricaSecundaria: string | null;
  regraDeDecisao: string | null;
};

/**
 * Fase B: a conta Meta da Aceleriq está em external_accounts e a série diária
 * em ads_creative_daily (há linha até 2026-11-25). Esta fase não consulta o banco.
 */
export type ConsultaDeKpiDeAnuncio = {
  funilId: string;
  produtoSlug: string;
  origem: "ads_creative_daily";
};

export type PontoDeAnuncio = {
  dia: string;
  gasto: number | null;
  impressoes: number | null;
  cliques: number | null;
  conversas: number | null;
};

export interface LeitorDeAnuncios {
  lerSerie(consulta: ConsultaDeKpiDeAnuncio): Promise<PontoDeAnuncio[]>;
}

export interface RepositorioDeFunisDeVenda {
  lerMapa(): MapaDaTela;
  lerFunil(slug: string): DetalheDoFunil | null;
  lerKpis(funilId: string): KpiDeVenda[];
  /**
   * Sem leitor, devolve anúncio como "sem dado".
   * A Fase B passa um leitor de external_accounts + ads_creative_daily.
   */
  lerKpisDeAnuncio(consulta: ConsultaDeKpiDeAnuncio, leitor?: LeitorDeAnuncios): Promise<KpiDeVenda[]>;
}
