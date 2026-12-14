/**
 * Ciclos do cliente: uma regra só para separar, somar e prever o que cada cliente deve (14/12/2026).
 *
 * O mesmo cliente pode ter, ao mesmo tempo, a mensalidade do plano, adicionais mensais (suporte, CRM,
 * e-mail, comissão) e avulsos/parcelas (pagamento único, entrada e parcelas de projeto). Antes, cada tela
 * somava do seu jeito: o cartão contava a parcela parcial pelo valor cheio e a lista pelo saldo, a virada
 * do mês sumia com o vencido do mês anterior e o "próximo mês" somava o plano mesmo com a cobrança já
 * lançada. Aqui fica a regra única, pura (sem banco, sem rede), usada pelo admin, pela ficha do cliente e
 * pelo portal.
 *
 * Regras:
 * - Grupo: a marca explícita do título precede o `type`. `extra_id` ligado a um extra único é avulso;
 *   ligado a mensal/comissão é adicional. Sem marca: renewal é mensalidade, extra é adicional, o resto é
 *   avulso. Recarga de anúncio e freela não são cobrança de serviço do cliente e ficam de fora.
 * - Saldo líquido: na cobrança (`billing`) só a linha "pending" deve (a parcial já tem o saldo numa nova
 *   linha "pending"); na parcela de projeto o saldo é `amount - paid_amount` em pending/partial.
 * - Perdoado: não deve nada, não conta como recebido além do que já tinha entrado, e sai de abertos e
 *   atrasados. O recebido anterior (parcial) continua no histórico.
 * - Virada do mês: o título mantém competência e vencimento originais. Vencido é o que tem saldo e venceu
 *   antes de hoje; mês atual e próximo mês ficam separados.
 * - Para ficar em dia: soma só os vencidos. Não antecipa previsão, não repete o saldo da parcial e não
 *   renova avulso.
 * - Previsão: só serviço ativo (plano ativo e não pausado; extra mensal ativo, a partir do início e até o
 *   encerramento), só para o mês atual e o próximo, e nunca onde já existe título do mesmo serviço e
 *   competência. Previsão não é cobrança: não grava nada e não avisa ninguém.
 *
 * Puro e compatível com Safari 11 (sem lookbehind, sem grupo nomeado).
 */

export type GrupoDoTitulo = "mensalidade" | "adicional" | "avulso";
export type OrigemDoTitulo = "cobranca" | "parcela";
export type SituacaoDoTitulo = "aberto" | "atrasado" | "pago" | "pago_em_parte" | "perdoado" | "cancelado";
export type FaixaDoTitulo = "vencido" | "mes_atual" | "proximo_mes" | "futuro" | "historico";
export type MarcaDoTitulo = "AcelerIQ" | "SiteBolt" | "AcelerIQ + SiteBolt";

export interface CobrancaBruta {
  id: string;
  client_id?: string | null;
  type?: string | null;
  status?: string | null;
  amount?: number | string | null;
  paid_amount?: number | string | null;
  due_date?: string | null;
  paid_date?: string | null;
  description?: string | null;
  competencia?: string | null;
  extra_id?: string | null;
  perdao_id?: string | null;
  currency?: string | null;
}

export interface ParcelaBruta {
  id: string;
  payment_id?: string | null;
  installment_number?: number | null;
  amount?: number | string | null;
  paid_amount?: number | string | null;
  due_date?: string | null;
  paid_date?: string | null;
  status?: string | null;
  description?: string | null;
  perdao_id?: string | null;
}

export interface ProjetoBruto {
  name?: string | null;
  project_type?: string | null;
  brand?: string | null;
}

export interface PlanoDePagamentoBruto {
  id: string;
  client_id?: string | null;
  project_id?: string | null;
  total_value?: number | string | null;
  project?: ProjetoBruto | null;
  installments?: ParcelaBruta[] | null;
}

export interface ExtraBruto {
  id: string;
  client_id?: string | null;
  nome?: string | null;
  cobranca?: string | null;
  valor?: number | string | null;
  inicio?: string | null;
  dia_vencimento?: number | null;
  status?: string | null;
  encerrado_em?: string | null;
}

export interface ClienteBruto {
  id: string;
  ciclo_reativado_em?: string | null;
  plan_status?: string | null;
  plan_value?: number | string | null;
  plan_name?: string | null;
  plan_renewal_date?: string | null;
  client_type?: string | null;
  services_config?: unknown;
  deleted_at?: string | null;
}

export interface ServicoDoTitulo {
  chave: string;
  nome: string;
}

export interface Titulo {
  /** "cobranca:<id>" ou "parcela:<id>": único entre as duas tabelas. */
  chave: string;
  id: string;
  origem: OrigemDoTitulo;
  clientId: string | null;
  grupo: GrupoDoTitulo;
  servico: ServicoDoTitulo;
  marca: MarcaDoTitulo;
  descricao: string;
  /** AAAA-MM. */
  competencia: string;
  /** AAAA-MM-DD ou vazio. */
  vencimento: string;
  pagoEm: string;
  valor: number;
  recebido: number;
  saldo: number;
  /** Quanto deixou de ser devido por perdão (zero quando não foi perdoado). */
  perdoado: number;
  situacao: SituacaoDoTitulo;
  faixa: FaixaDoTitulo;
  statusOriginal: string;
}

export interface Previsao {
  chave: string;
  clientId: string;
  grupo: GrupoDoTitulo;
  servico: ServicoDoTitulo;
  competencia: string;
  vencimento: string;
  valor: number;
}

export const ROTULO_DO_GRUPO: Record<GrupoDoTitulo, string> = {
  mensalidade: "Mensalidades",
  adicional: "Adicionais",
  avulso: "Avulsos e parcelas",
};

export const ORDEM_DOS_GRUPOS: GrupoDoTitulo[] = ["mensalidade", "adicional", "avulso"];

const TIPOS_FORA = new Set(["ads_recharge", "freela"]);
const TIPOS_DA_MENSALIDADE = new Set(["renewal", "plan_renewal"]);
const SITEBOLT_TYPES = ["site", "landing_page", "event", "other"];
const JOINT_TYPES = ["automation"];

/* ───────────────────────── apoio ───────────────────────── */

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
export const centavos = (v: number) => Math.round(v * 100) / 100;
const dia = (v?: string | null) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : "");
const mes = (v?: string | null) => (typeof v === "string" && /^\d{4}-\d{2}/.test(v) ? v.slice(0, 7) : "");
const st = (v?: string | null) => String(v || "").toLowerCase();

/** AAAA-MM somado de `n` meses. */
export function somarMeses(competencia: string, n: number): string {
  const ano = Number(competencia.slice(0, 4));
  const m = Number(competencia.slice(5, 7)) - 1 + n;
  const a = ano + Math.floor(m / 12);
  const mm = ((m % 12) + 12) % 12;
  return `${a}-${String(mm + 1).padStart(2, "0")}`;
}

/** O dia `d` do mês `competencia`; o último dia quando o mês é mais curto. */
export function vencimentoNoMes(competencia: string, d: number): string {
  const ano = Number(competencia.slice(0, 4));
  const m = Number(competencia.slice(5, 7));
  const ultimo = new Date(Date.UTC(ano, m, 0)).getUTCDate();
  const escolhido = Math.min(Math.max(Math.trunc(d) || 1, 1), ultimo);
  return `${competencia}-${String(escolhido).padStart(2, "0")}`;
}

export const rotuloDaCompetencia = (competencia: string) =>
  /^\d{4}-\d{2}$/.test(competencia) ? `${competencia.slice(5, 7)}/${competencia.slice(0, 4)}` : "";

/** Marca do projeto: a marca explícita (`projects.brand`) precede a derivada do tipo. */
export function marcaDoProjeto(projeto?: ProjetoBruto | null): MarcaDoTitulo {
  const explicita = st(projeto?.brand);
  if (explicita === "aceleriq") return "AcelerIQ";
  if (explicita === "sitebolt") return "SiteBolt";
  const tipo = projeto?.project_type || "";
  if (!tipo) return "SiteBolt";
  if (JOINT_TYPES.includes(tipo)) return "AcelerIQ + SiteBolt";
  if (SITEBOLT_TYPES.includes(tipo)) return "SiteBolt";
  return "AcelerIQ";
}

/** O projeto entra no filtro de marca? Mesma regra para cartões e listas. */
export function projetoNaMarca(projeto: ProjetoBruto | null | undefined, filtro: "all" | "aceleriq" | "sitebolt"): boolean {
  if (filtro === "all") return true;
  const marca = marcaDoProjeto(projeto);
  if (marca === "AcelerIQ + SiteBolt") return true;
  return filtro === "aceleriq" ? marca === "AcelerIQ" : marca === "SiteBolt";
}

/** Recebido de fato (mesma regra do caixa): parcial e pago pelo `paid_amount`, o resto zero. */
function recebidoDaLinha(status: string, valor: number, pago: number): number {
  if (status === "partial") return Math.min(pago, valor);
  if (status === "paid") return pago > 0 && pago < valor ? pago : valor;
  return 0;
}

export function cobrancaPerdoada(c: { status?: string | null; perdao_id?: string | null }): boolean {
  return st(c.status) === "forgiven" || !!c.perdao_id;
}

/** Saldo líquido da cobrança: só "pending" deve; perdoada e parcial não devem (o resto da parcial mora noutra linha). */
export function saldoLiquidoDaCobranca(c: CobrancaBruta): number {
  if (cobrancaPerdoada(c) || st(c.status) !== "pending") return 0;
  return Math.max(0, centavos(num(c.amount) - num(c.paid_amount)));
}

/** Saldo líquido da parcela: pending/partial devem `amount - paid_amount`; perdoada não deve. */
export function saldoLiquidoDaParcela(p: ParcelaBruta): number {
  if (cobrancaPerdoada(p)) return 0;
  const s = st(p.status);
  if (s !== "pending" && s !== "partial") return 0;
  return Math.max(0, centavos(num(p.amount) - num(p.paid_amount)));
}

/** O grupo da cobrança. Marca explícita (extra ligado) primeiro; depois o `type`. Null = fora do ciclo. */
export function grupoDaCobranca(c: CobrancaBruta, extras?: Map<string, ExtraBruto>): GrupoDoTitulo | null {
  const tipo = st(c.type);
  if (TIPOS_FORA.has(tipo)) return null;
  const extra = c.extra_id && extras ? extras.get(c.extra_id) : undefined;
  if (extra) {
    const cobranca = st(extra.cobranca);
    if (cobranca === "unico") return "avulso";
    if (cobranca === "mensal" || cobranca === "comissao") return "adicional";
  }
  if (TIPOS_DA_MENSALIDADE.has(tipo)) return "mensalidade";
  if (tipo === "extra") return "adicional";
  if (c.extra_id && tipo === "one_off") return "avulso";
  if (c.extra_id && c.competencia) return "adicional";
  return "avulso";
}

/** "Suporte · 11/2026" → "Suporte"; "Saldo restante: R$ 10" → mantém. */
function nomeAntesDoPonto(descricao?: string | null): string {
  const d = String(descricao || "").trim();
  const i = d.indexOf(" · ");
  return i > 0 ? d.slice(0, i) : d;
}

function servicoDaCobranca(c: CobrancaBruta, grupo: GrupoDoTitulo, extras?: Map<string, ExtraBruto>, nomeDoPlano?: string | null): ServicoDoTitulo {
  if (grupo === "mensalidade") return { chave: "plano", nome: (nomeDoPlano || "").trim() || "Mensalidade do plano" };
  if (c.extra_id) {
    const extra = extras?.get(c.extra_id);
    return { chave: `extra:${c.extra_id}`, nome: (extra?.nome || "").trim() || nomeAntesDoPonto(c.description) || "Adicional" };
  }
  if (grupo === "adicional") return { chave: "adicional:outros", nome: "Adicionais sem serviço ligado" };
  return { chave: "avulso:outros", nome: "Cobranças avulsas" };
}

function faixaDe(saldo: number, vencimento: string, hoje: string): FaixaDoTitulo {
  if (saldo <= 0) return "historico";
  const atual = hoje.slice(0, 7);
  if (vencimento && vencimento < hoje) return "vencido";
  const m = mes(vencimento) || atual;
  if (m <= atual) return "mes_atual";
  if (m === somarMeses(atual, 1)) return "proximo_mes";
  return "futuro";
}

/* ───────────────────────── títulos ───────────────────────── */

export interface ContextoDosTitulos {
  hoje: string;
  extras?: ExtraBruto[] | null;
  /** Nome do plano por cliente (para o serviço da mensalidade). */
  nomeDoPlano?: (clientId: string | null) => string | null | undefined;
}

export function tituloDaCobranca(c: CobrancaBruta, ctx: ContextoDosTitulos, extrasPorId?: Map<string, ExtraBruto>): Titulo | null {
  const extras = extrasPorId || new Map((ctx.extras || []).map((e) => [e.id, e]));
  const grupo = grupoDaCobranca(c, extras);
  if (!grupo) return null;
  const status = st(c.status);
  const valor = centavos(num(c.amount));
  const pago = num(c.paid_amount);
  const perdoada = cobrancaPerdoada(c);
  const saldo = saldoLiquidoDaCobranca(c);
  const vencimento = dia(c.due_date);
  const recebido = centavos(recebidoDaLinha(status, valor, pago));
  let situacao: SituacaoDoTitulo;
  if (perdoada) situacao = "perdoado";
  else if (status === "cancelled" || status === "canceled") situacao = "cancelado";
  else if (status === "paid") situacao = "pago";
  else if (status === "partial") situacao = "pago_em_parte";
  else if (saldo > 0 && vencimento && vencimento < ctx.hoje) situacao = "atrasado";
  else if (saldo > 0) situacao = "aberto";
  else situacao = "pago";
  return {
    chave: `cobranca:${c.id}`,
    id: c.id,
    origem: "cobranca",
    clientId: c.client_id || null,
    grupo,
    servico: servicoDaCobranca(c, grupo, extras, ctx.nomeDoPlano?.(c.client_id || null)),
    marca: "AcelerIQ",
    descricao: String(c.description || "").trim() || (grupo === "mensalidade" ? "Mensalidade" : grupo === "adicional" ? "Adicional" : "Cobrança avulsa"),
    competencia: mes(c.competencia) || mes(vencimento),
    vencimento,
    pagoEm: dia(c.paid_date),
    valor,
    recebido,
    saldo,
    perdoado: perdoada ? Math.max(0, centavos(valor - pago)) : 0,
    situacao,
    faixa: faixaDe(saldo, vencimento, ctx.hoje),
    statusOriginal: status,
  };
}

export function titulosDasParcelas(plano: PlanoDePagamentoBruto, ctx: ContextoDosTitulos): Titulo[] {
  const nome = (plano.project?.name || "").trim() || "Projeto";
  const marca = marcaDoProjeto(plano.project);
  const total = (plano.installments || []).length;
  return (plano.installments || []).map((p) => {
    const status = st(p.status);
    const valor = centavos(num(p.amount));
    const pago = num(p.paid_amount);
    const perdoada = cobrancaPerdoada(p);
    const saldo = saldoLiquidoDaParcela(p);
    const vencimento = dia(p.due_date);
    const recebido = centavos(recebidoDaLinha(status, valor, pago));
    let situacao: SituacaoDoTitulo;
    if (perdoada) situacao = "perdoado";
    else if (status === "paid") situacao = "pago";
    else if (saldo > 0 && vencimento && vencimento < ctx.hoje) situacao = "atrasado";
    else if (saldo > 0) situacao = "aberto";
    else situacao = "pago";
    const n = Number(p.installment_number);
    const rotulo = String(p.description || "").trim() || (n === 0 ? "Entrada" : total > 1 ? `Parcela ${n}` : "Pagamento");
    return {
      chave: `parcela:${p.id}`,
      id: p.id,
      origem: "parcela" as const,
      clientId: plano.client_id || null,
      grupo: "avulso" as const,
      servico: { chave: `projeto:${plano.project_id || plano.id}`, nome },
      marca,
      descricao: `${nome} · ${rotulo}`,
      competencia: mes(vencimento),
      vencimento,
      pagoEm: dia(p.paid_date),
      valor,
      recebido,
      saldo,
      perdoado: perdoada ? Math.max(0, centavos(valor - Math.min(pago, valor))) : 0,
      situacao,
      faixa: faixaDe(saldo, vencimento, ctx.hoje),
      statusOriginal: status,
    };
  });
}

/** Todos os títulos (cobranças + parcelas), em reais, sem recarga nem freela. */
export function montarTitulos(
  cobrancas: CobrancaBruta[] | null | undefined,
  planos: PlanoDePagamentoBruto[] | null | undefined,
  ctx: ContextoDosTitulos,
): Titulo[] {
  const extras = new Map((ctx.extras || []).map((e) => [e.id, e]));
  const saida: Titulo[] = [];
  for (const c of cobrancas || []) {
    if (!c || (c.currency && c.currency !== "BRL")) continue;
    const t = tituloDaCobranca(c, ctx, extras);
    if (t) saida.push(t);
  }
  for (const p of planos || []) saida.push(...titulosDasParcelas(p, ctx));
  return saida;
}

/* ───────────────────────── previsão do ciclo ───────────────────────── */

const ESTADOS_SEM_RECORRENCIA = new Set(["inactive", "standby", "cancelled", "canceled", "churned"]);

function empresaInterna(c: ClienteBruto): boolean {
  const cfg = c.services_config;
  if (!cfg || typeof cfg !== "object") return false;
  const v = (cfg as Record<string, unknown>).internal_company;
  return v === true || v === "true";
}

/** Por que o cliente não tem previsão (null = tem). */
export function motivoSemPrevisao(c: ClienteBruto): string | null {
  if (c.deleted_at) return "Cliente apagado";
  const estado = st(c.plan_status);
  if (estado === "standby") return "Serviço pausado";
  if (ESTADOS_SEM_RECORRENCIA.has(estado)) return "Serviço encerrado";
  if (estado !== "active") return "Serviço sem ativação";
  if (empresaInterna(c)) return "Empresa do grupo";
  return null;
}

/**
 * O que deve nascer no mês atual e no próximo e ainda não existe. Só serviço ativo; nunca avulso nem
 * comissão (variável). Deduplica por serviço e competência contra qualquer título existente (aberto, pago,
 * parcial ou perdoado), então pagar adiantado, pagar em parte ou perdoar não fazem a previsão voltar.
 */
export function previsoesDoCiclo(params: {
  cliente: ClienteBruto;
  extras?: ExtraBruto[] | null;
  titulos: Titulo[];
  hoje: string;
}): Previsao[] {
  const { cliente, hoje } = params;
  if (motivoSemPrevisao(cliente)) return [];
  const atual = hoje.slice(0, 7);
  const meses = [atual, somarMeses(atual, 1)];
  const existentes = new Set(
    params.titulos
      .filter((t) => t.clientId === cliente.id && t.situacao !== "cancelado")
      .map((t) => `${t.servico.chave}|${t.competencia}`),
  );
  const saida: Previsao[] = [];

  const retomada = dia(cliente.ciclo_reativado_em);
  const valorDoPlano = centavos(num(cliente.plan_value));
  const renovacao = dia(cliente.plan_renewal_date);
  if (st(cliente.client_type) !== "one_off" && valorDoPlano > 0 && renovacao) {
    const inicio = renovacao.slice(0, 7);
    const diaDoPlano = Number(renovacao.slice(8, 10));
    for (const m of meses) {
      if (vencimentoNoMes(m, diaDoPlano) < retomada || m < inicio || existentes.has(`plano|${m}`)) continue;
      saida.push({
        chave: `previsao:plano:${cliente.id}:${m}`,
        clientId: cliente.id,
        grupo: "mensalidade",
        servico: { chave: "plano", nome: (cliente.plan_name || "").trim() || "Mensalidade do plano" },
        competencia: m,
        vencimento: vencimentoNoMes(m, diaDoPlano),
        valor: valorDoPlano,
      });
    }
  }

  for (const e of params.extras || []) {
    if (e.client_id !== cliente.id || st(e.cobranca) !== "mensal" || st(e.status) !== "ativo") continue;
    const inicio = dia(e.inicio);
    const valor = centavos(num(e.valor));
    if (!inicio || valor <= 0) continue;
    const fim = dia(e.encerrado_em);
    const diaDoExtra = Number(e.dia_vencimento) || Number(inicio.slice(8, 10));
    const chave = `extra:${e.id}`;
    for (const m of meses) {
      if (m < inicio.slice(0, 7) || existentes.has(`${chave}|${m}`)) continue;
      const vencimento = m === inicio.slice(0, 7) ? inicio : vencimentoNoMes(m, diaDoExtra);
      if (vencimento < retomada || (fim && vencimento > fim)) continue;
      saida.push({
        chave: `previsao:${chave}:${m}`,
        clientId: cliente.id,
        grupo: "adicional",
        servico: { chave, nome: (e.nome || "").trim() || "Adicional" },
        competencia: m,
        vencimento,
        valor,
      });
    }
  }
  return saida;
}

/* ───────────────────────── resumo do cliente ───────────────────────── */

export interface ServicoResumido {
  servico: ServicoDoTitulo;
  titulos: Titulo[];
  previsoes: Previsao[];
  emAberto: number;
  vencido: number;
  recebido: number;
}

export interface GrupoResumido {
  grupo: GrupoDoTitulo;
  rotulo: string;
  servicos: ServicoResumido[];
  emAberto: number;
  vencido: number;
}

export interface TotaisDoCliente {
  /** Só o que já venceu: o que falta para ficar em dia. */
  paraFicarEmDia: number;
  mesAtual: number;
  proximoMes: number;
  futuro: number;
  emAberto: number;
  recebido: number;
  perdoado: number;
  /** Previsão (não é cobrança): fora de todos os outros totais. */
  previstoMesAtual: number;
  previstoProximoMes: number;
}

export interface ResumoDoCliente {
  titulos: Titulo[];
  previsoes: Previsao[];
  grupos: GrupoResumido[];
  faixas: Record<Exclude<FaixaDoTitulo, "historico">, Titulo[]>;
  totais: TotaisDoCliente;
  semPrevisao: string | null;
}

const porVencimento = (a: { vencimento: string }, b: { vencimento: string }) => a.vencimento.localeCompare(b.vencimento);
const soma = <T,>(lista: T[], f: (x: T) => number) => centavos(lista.reduce((s, x) => s + f(x), 0));

export function resumirCliente(params: {
  cliente: ClienteBruto;
  cobrancas?: CobrancaBruta[] | null;
  planos?: PlanoDePagamentoBruto[] | null;
  extras?: ExtraBruto[] | null;
  hoje: string;
}): ResumoDoCliente {
  const { cliente, hoje } = params;
  const ctx: ContextoDosTitulos = { hoje, extras: params.extras, nomeDoPlano: () => cliente.plan_name };
  const titulos = montarTitulos(
    (params.cobrancas || []).filter((c) => !c.client_id || c.client_id === cliente.id),
    (params.planos || []).filter((p) => !p.client_id || p.client_id === cliente.id),
    ctx,
  ).map((t) => (t.clientId ? t : { ...t, clientId: cliente.id }));
  const previsoes = previsoesDoCiclo({ cliente, extras: params.extras, titulos, hoje });

  const grupos: GrupoResumido[] = [];
  for (const g of ORDEM_DOS_GRUPOS) {
    const doGrupo = titulos.filter((t) => t.grupo === g);
    const prevDoGrupo = previsoes.filter((p) => p.grupo === g);
    if (!doGrupo.length && !prevDoGrupo.length) continue;
    const chaves: string[] = [];
    const nomes = new Map<string, ServicoDoTitulo>();
    for (const t of doGrupo) if (!nomes.has(t.servico.chave)) { nomes.set(t.servico.chave, t.servico); chaves.push(t.servico.chave); }
    for (const p of prevDoGrupo) if (!nomes.has(p.servico.chave)) { nomes.set(p.servico.chave, p.servico); chaves.push(p.servico.chave); }
    const servicos = chaves.map((k) => {
      const ts = doGrupo.filter((t) => t.servico.chave === k).sort((a, b) => b.vencimento.localeCompare(a.vencimento));
      return {
        servico: nomes.get(k)!,
        titulos: ts,
        previsoes: prevDoGrupo.filter((p) => p.servico.chave === k).sort(porVencimento),
        emAberto: soma(ts, (t) => t.saldo),
        vencido: soma(ts.filter((t) => t.faixa === "vencido"), (t) => t.saldo),
        recebido: soma(ts, (t) => t.recebido),
      };
    });
    grupos.push({
      grupo: g,
      rotulo: ROTULO_DO_GRUPO[g],
      servicos,
      emAberto: soma(servicos, (s) => s.emAberto),
      vencido: soma(servicos, (s) => s.vencido),
    });
  }

  const faixa = (f: FaixaDoTitulo) => titulos.filter((t) => t.faixa === f).sort(porVencimento);
  const faixas = { vencido: faixa("vencido"), mes_atual: faixa("mes_atual"), proximo_mes: faixa("proximo_mes"), futuro: faixa("futuro") };
  const atual = hoje.slice(0, 7);
  const proximo = somarMeses(atual, 1);
  return {
    titulos,
    previsoes,
    grupos,
    faixas,
    totais: {
      paraFicarEmDia: soma(faixas.vencido, (t) => t.saldo),
      mesAtual: soma(faixas.mes_atual, (t) => t.saldo),
      proximoMes: soma(faixas.proximo_mes, (t) => t.saldo),
      futuro: soma(faixas.futuro, (t) => t.saldo),
      emAberto: soma(titulos, (t) => t.saldo),
      recebido: soma(titulos, (t) => t.recebido),
      perdoado: soma(titulos, (t) => t.perdoado),
      previstoMesAtual: soma(previsoes.filter((p) => p.competencia === atual), (p) => p.valor),
      previstoProximoMes: soma(previsoes.filter((p) => p.competencia === proximo), (p) => p.valor),
    },
    semPrevisao: motivoSemPrevisao(cliente),
  };
}

/* ───────────────────────── histórico e filtros ───────────────────────── */

export type FiltroDeSituacao = "todas" | "abertos" | "atrasados" | "pagos" | "perdoados";

export const FILTROS_DE_SITUACAO: Array<{ valor: FiltroDeSituacao; rotulo: string }> = [
  { valor: "todas", rotulo: "Todos" },
  { valor: "abertos", rotulo: "Em aberto" },
  { valor: "atrasados", rotulo: "Vencidos" },
  { valor: "pagos", rotulo: "Pagos" },
  { valor: "perdoados", rotulo: "Perdoados" },
];

export interface FiltroDoHistorico {
  grupo?: GrupoDoTitulo | "todos";
  situacao?: FiltroDeSituacao;
  servico?: string | "todos";
  /** AAAA-MM inclusive, pela competência. */
  de?: string;
  ate?: string;
}

export function passaNoFiltro(t: Titulo, f: FiltroDoHistorico): boolean {
  if (f.grupo && f.grupo !== "todos" && t.grupo !== f.grupo) return false;
  if (f.servico && f.servico !== "todos" && t.servico.chave !== f.servico) return false;
  if (f.de && t.competencia && t.competencia < f.de) return false;
  if (f.ate && t.competencia && t.competencia > f.ate) return false;
  switch (f.situacao || "todas") {
    case "abertos":
      return t.saldo > 0;
    case "atrasados":
      return t.saldo > 0 && t.faixa === "vencido";
    case "pagos":
      return t.situacao === "pago" || t.situacao === "pago_em_parte";
    case "perdoados":
      return t.situacao === "perdoado";
    default:
      return true;
  }
}

/** Histórico do mais recente ao mais antigo (vencimento; empate pela chave, para ficar estável). */
export function filtrarHistorico(titulos: Titulo[], f: FiltroDoHistorico): Titulo[] {
  return titulos
    .filter((t) => passaNoFiltro(t, f))
    .sort((a, b) => b.vencimento.localeCompare(a.vencimento) || a.chave.localeCompare(b.chave));
}

export const ROTULO_DA_SITUACAO: Record<SituacaoDoTitulo, string> = {
  aberto: "Em aberto",
  atrasado: "Vencido",
  pago: "Pago",
  pago_em_parte: "Pago em parte",
  perdoado: "Perdoado",
  cancelado: "Cancelado",
};

/** No portal o cliente não vê termos internos: perdoado aparece como "Dispensado". */
export const ROTULO_DA_SITUACAO_NO_PORTAL: Record<SituacaoDoTitulo, string> = {
  ...ROTULO_DA_SITUACAO,
  perdoado: "Dispensado",
};

/* ───────────────────────── visão global (admin) ───────────────────────── */

export interface RecorteDoMes {
  /** Saldo vencido de meses anteriores ao escolhido (competência e vencimento originais). */
  vencidosAntes: Titulo[];
  /** Saldo com vencimento no mês escolhido. */
  doMes: Titulo[];
  /** Saldo com vencimento depois do mês escolhido (não entra nos totais do mês). */
  depois: Titulo[];
  totais: { vencidosAntes: number; doMes: number; atrasadoNoMes: number; atrasado: number; depois: number };
}

/**
 * Recorte de um mês para a visão geral. Cartões e listas leem o mesmo recorte: o cartão "Atrasado" é a soma
 * da lista de vencidos anteriores mais os atrasados do mês; "A receber" é a soma da lista do mês.
 */
export function recortarMes(titulos: Titulo[], competencia: string, hoje: string): RecorteDoMes {
  const abertos = titulos.filter((t) => t.saldo > 0);
  const m = (t: Titulo) => mes(t.vencimento) || t.competencia || hoje.slice(0, 7);
  const vencidosAntes = abertos.filter((t) => m(t) < competencia && !!t.vencimento && t.vencimento < hoje).sort(porVencimento);
  const doMes = abertos.filter((t) => m(t) === competencia).sort(porVencimento);
  const depois = abertos.filter((t) => m(t) > competencia).sort(porVencimento);
  const atrasadoNoMes = soma(doMes.filter((t) => !!t.vencimento && t.vencimento < hoje), (t) => t.saldo);
  const totalAntes = soma(vencidosAntes, (t) => t.saldo);
  return {
    vencidosAntes,
    doMes,
    depois,
    totais: {
      vencidosAntes: totalAntes,
      doMes: soma(doMes, (t) => t.saldo),
      atrasadoNoMes,
      atrasado: centavos(totalAntes + atrasadoNoMes),
      depois: soma(depois, (t) => t.saldo),
    },
  };
}
