/**
 * Rotas V4 da própria agência (Aceleriq): 6 ofertas, 12 ângulos (2 por oferta) e 3 jornadas com etapas.
 *
 * Escopo: só a agência. Vale para NOVOS funis no Lab e para NOVAS entradas no Comercial da casa.
 * Legados ficam como estão: produtos antigos por id, projetos, clientes, agrupamentos, `campaign_id`
 * e `produto_slug` (os 21 códigos de ROTULO_DO_PRODUTO) não são lidos nem regravados aqui.
 *
 * Deliberadamente sem copy de anúncio, critério, insumos ou textos internos: só ids e rótulos curtos.
 * O marcador mora num campo interno (commercial_leads.qualificacao, admin/manager pela RLS) e nunca
 * é mostrado ao cliente.
 */

export type OfertaV4Id = "intelligence" | "growth" | "performance" | "black" | "sites" | "sistemas";
export type JornadaV4Id = "diagnostico" | "recorrencia" | "projeto";

/** Preço: nunca adivinhado. Fixo só onde foi decidido; o resto fica explícito como pendente/orçamento. */
export type PrecoV4 =
  | { tipo: "fixo"; valor: number; rotulo: string }
  | { tipo: "a_definir"; decide: "Almir"; rotulo: string }
  | { tipo: "orcamento"; rotulo: string };

export interface OfertaV4 {
  id: OfertaV4Id;
  nome: string;
  jornada: JornadaV4Id;
  preco: PrecoV4;
  /** Exatamente dois ângulos por oferta. */
  angulos: readonly [AnguloV4, AnguloV4];
}

export interface AnguloV4 {
  id: string;
  rotulo: string;
}

export interface JornadaV4 {
  id: JornadaV4Id;
  nome: string;
  etapas: readonly string[];
}

export const JORNADAS_V4: Record<JornadaV4Id, JornadaV4> = {
  diagnostico: {
    id: "diagnostico",
    nome: "Diagnóstico",
    etapas: ["pergunta definida", "escopo e preço", "aceite", "cobrança", "pagamento", "entrega", "decisão do comprador"],
  },
  recorrencia: {
    id: "recorrencia",
    nome: "Recorrência",
    etapas: ["qualificação", "reunião", "capacidade validada", "proposta", "aceite", "assinaturas", "cobrança", "pagamento", "implantação", "revisão 7/15/30/60 dias"],
  },
  projeto: {
    id: "projeto",
    nome: "Projeto",
    etapas: ["problema", "requisitos", "viabilidade", "proposta", "assinaturas", "cobrança e pagamento por marco", "aceite de entrega", "suporte contratado"],
  },
};

const fixo = (valor: number): PrecoV4 => ({ tipo: "fixo", valor, rotulo: `R$ ${valor.toLocaleString("pt-BR")}` });
const ORCAMENTO_SEPARADO: PrecoV4 = { tipo: "orcamento", rotulo: "Sob orçamento separado" };

export const OFERTAS_V4: readonly OfertaV4[] = [
  {
    id: "intelligence",
    nome: "Intelligence",
    jornada: "diagnostico",
    preco: { tipo: "a_definir", decide: "Almir", rotulo: "Pago · preço a definir pelo Almir" },
    angulos: [{ id: "verba", rotulo: "Verba" }, { id: "concorrencia", rotulo: "Concorrência" }],
  },
  { id: "growth", nome: "Growth", jornada: "recorrencia", preco: fixo(997), angulos: [{ id: "cobranca", rotulo: "Cobrança" }, { id: "improviso", rotulo: "Improviso" }] },
  { id: "performance", nome: "Performance", jornada: "recorrencia", preco: fixo(2490), angulos: [{ id: "desconto", rotulo: "Desconto" }, { id: "curiosos", rotulo: "Curiosos" }] },
  { id: "black", nome: "Black", jornada: "recorrencia", preco: fixo(4990), angulos: [{ id: "direcao", rotulo: "Direção" }, { id: "prioridade", rotulo: "Prioridade" }] },
  { id: "sites", nome: "Tech · Sites", jornada: "projeto", preco: ORCAMENTO_SEPARADO, angulos: [{ id: "destino", rotulo: "Destino" }, { id: "comparacao", rotulo: "Comparação" }] },
  { id: "sistemas", nome: "Tech · Sistemas e apps", jornada: "projeto", preco: ORCAMENTO_SEPARADO, angulos: [{ id: "retrabalho", rotulo: "Retrabalho" }, { id: "aplicativo", rotulo: "Aplicativo" }] },
];

export interface RotaV4 {
  /** `<oferta>.<angulo>`, estável: é o que vai gravado. */
  id: string;
  oferta: OfertaV4Id;
  angulo: string;
  jornada: JornadaV4Id;
  rotulo: string;
}

export const ROTAS_V4: readonly RotaV4[] = OFERTAS_V4.flatMap((o) =>
  o.angulos.map((a) => ({ id: `${o.id}.${a.id}`, oferta: o.id, angulo: a.id, jornada: o.jornada, rotulo: `${o.nome} · ${a.rotulo}` })),
);

export const ofertaV4 = (id: string | null | undefined): OfertaV4 | null => OFERTAS_V4.find((o) => o.id === id) || null;
export const rotaV4 = (id: string | null | undefined): RotaV4 | null => ROTAS_V4.find((r) => r.id === id) || null;
export const jornadaV4 = (id: string | null | undefined): JornadaV4 | null =>
  id && Object.prototype.hasOwnProperty.call(JORNADAS_V4, id) ? JORNADAS_V4[id as JornadaV4Id] : null;

/* ─────────────────────────── Marcador versionado ─────────────────────────── */

/** Versão do catálogo de rotas. Mudou o catálogo, muda a versão; marcadores antigos seguem legíveis. */
export const VERSAO_ROTAS_V4 = "rotas-v4/1";
/** Chaves internas em commercial_leads.qualificacao (texto, como o campo já aceita). */
export const CHAVE_ROTA_V4 = "rota_v4";
export const CHAVE_ROTA_V4_ULTIMA = "rota_v4_ultima";
/** Identidade da oportunidade V4: empresa e necessidade normalizadas, gravadas na criação e imutáveis. */
export const CHAVE_ROTA_V4_EMPRESA = "rota_v4_empresa";
export const CHAVE_ROTA_V4_NECESSIDADE = "rota_v4_necessidade";
/** Horário ISO (UTC) da última interação registrada como retorno. */
export const CHAVE_ROTA_V4_ULTIMA_EM = "rota_v4_ultima_em";
/** Chaves que, uma vez gravadas, nunca são sobrescritas. */
const CHAVES_IMUTAVEIS_V4 = [CHAVE_ROTA_V4, CHAVE_ROTA_V4_EMPRESA, CHAVE_ROTA_V4_NECESSIDADE] as const;

export interface MarcadorV4 {
  versao: string;
  /** A origem do lead no momento da gravação (ex.: manual, indicacao). */
  origem: string;
  rota: string;
  oferta: OfertaV4Id;
  angulo: string;
  jornada: JornadaV4Id;
  /** Dia da gravação em São Paulo (AAAA-MM-DD): a vigência da rota naquele registro. */
  vigencia: string;
}

/** Dia em São Paulo, sem depender do fuso da máquina. */
export function diaEmSaoPauloV4(agora: Date): string {
  const partes = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(agora);
  return partes.slice(0, 10);
}

const origemLimpa = (origem: string | null | undefined) => (String(origem || "manual").trim().toLowerCase().replace(/[^a-z0-9_-]/g, "") || "manual").slice(0, 40);

export function montarMarcadorV4(rotaId: string, origem: string | null | undefined, agora: Date = new Date()): string | null {
  const r = rotaV4(rotaId);
  if (!r) return null;
  return [VERSAO_ROTAS_V4, `origem=${origemLimpa(origem)}`, `rota=${r.id}`, `jornada=${r.jornada}`, `vigencia=${diaEmSaoPauloV4(agora)}`].join("|");
}

/** Lê o marcador. Qualquer coisa fora do formato (ou rota desconhecida) volta null: nunca chuta. */
export function lerMarcadorV4(valor: unknown): MarcadorV4 | null {
  if (typeof valor !== "string") return null;
  const [versao, ...pares] = valor.split("|");
  if (!versao || !/^rotas-v4\/\d+$/.test(versao)) return null;
  const campos: Record<string, string> = {};
  for (const p of pares) {
    const i = p.indexOf("=");
    if (i > 0) campos[p.slice(0, i)] = p.slice(i + 1);
  }
  const r = rotaV4(campos.rota);
  if (!r || campos.jornada !== r.jornada || !/^\d{4}-\d{2}-\d{2}$/.test(campos.vigencia || "") || !campos.origem) return null;
  return { versao, origem: campos.origem, rota: r.id, oferta: r.oferta, angulo: r.angulo, jornada: r.jornada, vigencia: campos.vigencia };
}

/** Marcador da primeira entrada do lead (a origem preservada). */
export const marcadorDoLead = (lead: { qualificacao?: Record<string, unknown> | null }): MarcadorV4 | null =>
  lerMarcadorV4(lead.qualificacao ? lead.qualificacao[CHAVE_ROTA_V4] : null);

/**
 * Qualificação da NOVA entrada: acrescenta o marcador e a identidade (empresa + necessidade,
 * já normalizadas). Não toca em nenhum outro campo e não sobrescreve chave V4 que já exista
 * (a primeira origem e a identidade são imutáveis).
 */
export function qualificacaoComRotaV4(
  qualificacao: Record<string, string>,
  marcador: string,
  identidade?: { empresa: string; necessidade: string },
): Record<string, string> {
  const novos: Record<string, string> = { [CHAVE_ROTA_V4]: marcador };
  if (identidade) {
    novos[CHAVE_ROTA_V4_EMPRESA] = identidade.empresa;
    novos[CHAVE_ROTA_V4_NECESSIDADE] = identidade.necessidade;
  }
  const q = { ...qualificacao };
  for (const [k, v] of Object.entries(novos)) if (!q[k]) q[k] = v;
  return q;
}

/* ─────────────────────── Retorno: mesma empresa + necessidade ─────────────────────── */

const semAcento = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "");

/** Empresa normalizada: sem acento, caixa, pontuação nem sufixo societário. Vazio = sem empresa. */
export function empresaNormalizada(nome: string | null | undefined): string {
  return semAcento(String(nome || ""))
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\b(ltda|me|epp|eireli|s a|sa|mei|cia)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Nome como foi escrito, só sem acento/caixa/pontuação (mantém sufixo): detecta nomes que colidem na chave. */
const nomeEscrito = (nome: string | null | undefined) => semAcento(String(nome || "")).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Termos que são catálogo (oferta, ângulo, rota, jornada), não necessidade do cliente. */
const TERMOS_DO_CATALOGO = new Set(
  [
    ...OFERTAS_V4.flatMap((o) => [o.id, o.nome, ...o.angulos.flatMap((a) => [a.id, a.rotulo, `${o.nome} ${a.rotulo}`])]),
    ...Object.values(JORNADAS_V4).flatMap((j) => [j.id, j.nome]),
    "tech", "sites", "sistemas", "sistemas e apps", "oferta", "rota", "angulo", "produto", "plano",
  ].map((t) => nomeEscrito(t)),
);

/**
 * Necessidade normalizada: o texto explícito do problema do cliente (sem acento, caixa, pontuação).
 * Vazio quando falta, é curto demais ou é só nome de oferta/ângulo/rota (oferta não é necessidade).
 */
export function necessidadeNormalizada(texto: string | null | undefined): string {
  const n = nomeEscrito(texto).replace(/\s+/g, " ").slice(0, 160).trim();
  if (n.replace(/\s/g, "").length < 4) return "";
  if (TERMOS_DO_CATALOGO.has(n)) return "";
  return n;
}

export interface LeadParaRetorno {
  id: string;
  company: string | null;
  qualificacao?: Record<string, unknown> | null;
}

export type MotivoDaRevisaoV4 = "rota_invalida" | "sem_empresa" | "sem_necessidade" | "varias_correspondencias" | "legado" | "nomes_colidentes";

export type ClassificacaoDaEntrada<L extends LeadParaRetorno = LeadParaRetorno> =
  /** Ninguém desta empresa (ou só outras necessidades): oportunidade nova. */
  | { tipo: "nova"; empresa: string; necessidade: string }
  /** Mesma empresa e mesma necessidade, uma só oportunidade: retorno, só com confirmação do operador. */
  | { tipo: "retorno"; lead: L; empresa: string; necessidade: string }
  /** Não cria nem funde: a pessoa revisa. */
  | { tipo: "revisao"; motivo: MotivoDaRevisaoV4; leads: L[] };

const textoDe = (q: Record<string, unknown> | null | undefined, chave: string) => {
  const v = q ? q[chave] : null;
  return typeof v === "string" ? v : "";
};

/** Identidade V4 gravada no lead (só quando o marcador e as duas chaves são válidos). */
export function identidadeDoLeadV4(lead: LeadParaRetorno): { empresa: string; necessidade: string } | null {
  const q = lead.qualificacao;
  if (!lerMarcadorV4(q ? q[CHAVE_ROTA_V4] : null)) return null;
  const empresa = textoDe(q, CHAVE_ROTA_V4_EMPRESA);
  const necessidade = textoDe(q, CHAVE_ROTA_V4_NECESSIDADE);
  return empresa && necessidade ? { empresa, necessidade } : null;
}

/**
 * Classifica a entrada V4 pela identidade empresa + necessidade (texto explícito, nunca a oferta).
 * - Sem empresa, sem necessidade ou rota inválida: revisão (nunca nova).
 * - Mesma empresa com lead legado (sem identidade V4) ou nomes que colidem na chave: revisão.
 * - Mesma empresa + mesma necessidade: 1 = retorno (qualquer rota, ângulo ou oferta); 2+ = revisão.
 * - Mesma empresa com necessidades diferentes (mesmo na mesma oferta): nova.
 * Os leads devem incluir arquivados e fechados quando disponíveis: eles também contam.
 */
export function classificarEntradaV4<L extends LeadParaRetorno>(
  /** Outros campos da entrada (telefone, ângulo, origem) são aceitos e ignorados: não identificam a oportunidade. */
  entrada: { company: string | null | undefined; necessidade: string | null | undefined; rota: string; [outro: string]: unknown },
  leads: readonly L[],
): ClassificacaoDaEntrada<L> {
  if (!rotaV4(entrada.rota)) return { tipo: "revisao", motivo: "rota_invalida", leads: [] };
  const empresa = empresaNormalizada(entrada.company);
  if (!empresa) return { tipo: "revisao", motivo: "sem_empresa", leads: [] };
  const necessidade = necessidadeNormalizada(entrada.necessidade);
  if (!necessidade) return { tipo: "revisao", motivo: "sem_necessidade", leads: [] };
  const vistos = new Set<string>();
  const daEmpresa = leads.filter((l) => {
    if (vistos.has(l.id)) return false;
    const mesma = empresaNormalizada(l.company) === empresa || textoDe(l.qualificacao, CHAVE_ROTA_V4_EMPRESA) === empresa;
    if (mesma) vistos.add(l.id);
    return mesma;
  });
  if (!daEmpresa.length) return { tipo: "nova", empresa, necessidade };
  const legados = daEmpresa.filter((l) => !identidadeDoLeadV4(l));
  if (legados.length) return { tipo: "revisao", motivo: "legado", leads: legados };
  if (new Set(daEmpresa.map((l) => nomeEscrito(l.company))).size > 1) return { tipo: "revisao", motivo: "nomes_colidentes", leads: daEmpresa };
  const mesmaNecessidade = daEmpresa.filter((l) => identidadeDoLeadV4(l)!.necessidade === necessidade);
  if (mesmaNecessidade.length === 1) return { tipo: "retorno", lead: mesmaNecessidade[0], empresa, necessidade };
  if (mesmaNecessidade.length > 1) return { tipo: "revisao", motivo: "varias_correspondencias", leads: mesmaNecessidade };
  return { tipo: "nova", empresa, necessidade };
}

/**
 * Confirmação explícita do operador para registrar o retorno: amarra o lead à identidade digitada.
 * Mudou empresa ou necessidade, a chave muda e a confirmação deixa de valer.
 */
export const chaveDaConfirmacaoV4 = (leadId: string, empresa: string, necessidade: string) => `${leadId}|${empresa}|${necessidade}`;

/** O lead relido do banco ainda é a mesma oportunidade (mesma empresa + necessidade)? */
export function mesmaIdentidadeV4(lead: LeadParaRetorno, identidade: { empresa: string; necessidade: string }): boolean {
  const atual = identidadeDoLeadV4(lead);
  return !!atual && atual.empresa === identidade.empresa && atual.necessidade === identidade.necessidade;
}

/**
 * Qualificação do lead que RETORNOU: `rota_v4`, `rota_v4_empresa` e `rota_v4_necessidade` ficam
 * intactos; só a última interação (marcador + horário ISO) é registrada. Recebe o jsonb cru
 * (preserva chaves que não são texto, como o quiz).
 */
export function qualificacaoDoRetorno(atual: Record<string, unknown> | null | undefined, marcadorNovo: string, agora: Date = new Date()): Record<string, unknown> {
  const base = { ...(atual || {}) };
  const q: Record<string, unknown> = { ...base, [CHAVE_ROTA_V4_ULTIMA]: marcadorNovo, [CHAVE_ROTA_V4_ULTIMA_EM]: agora.toISOString() };
  for (const k of CHAVES_IMUTAVEIS_V4) if (k in base) q[k] = base[k];
  return q;
}

/* ─────────────────────────────── Regras ─────────────────────────────── */

/** Entrada única: tudo passa pela mesma fila (Rafael/Mercúrio). A rota não cria fila nem troca dono. */
export const FILA_UNICA_V4 = "rafael-mercurio" as const;

/** Quem decide preço, negociação e exceções. */
export const DECIDE_EXCECOES_V4 = "Almir" as const;

/**
 * Regras de pagamento V4 (só leitura/indicador: nada aqui dá baixa, libera, cobra ou aplica desconto).
 * - Contrato assinado = `admin_signed_at` E `client_signed_at` preenchidos. Contrato não comprova pagamento.
 * - Baixa de repasse: só pelo Asaas.
 * - Outros fluxos: baixa autorizada pelo Almir ou pelo gateway aplicável àquele fluxo.
 * - Saldo "confere" é só indicador de conferência: sozinho não é pagamento, não dá baixa nem libera.
 * - Baixa válida sem conferência do Saldo = recebido, pendente de conferência (ainda não confirmado).
 * Exceções e descontos: o Almir decide caso a caso, fora desta função.
 */
export interface ContratoV4 {
  admin_signed_at?: string | null;
  client_signed_at?: string | null;
}

export type BaixaV4 = { por: "almir" } | { por: "gateway"; gateway: string };
export type FluxoDePagamentoV4 = { tipo: "repasse" } | { tipo: "outro"; gateway?: string | null };

export interface FatosDoPagamentoV4 {
  contrato?: ContratoV4 | null;
  fluxo: FluxoDePagamentoV4;
  baixa?: BaixaV4 | null;
  /** Indicador do Saldo: a conferência bateu. Só indicador. */
  saldoConfere?: boolean | null;
}

export type SituacaoDoPagamentoV4 = "sem_baixa" | "baixa_nao_autorizada" | "recebido_pendente_conferencia" | "confirmado";

const assinado = (v: string | null | undefined) => typeof v === "string" && v.trim() !== "" && !Number.isNaN(Date.parse(v));

/** Contrato só vale com as duas assinaturas (agência e cliente). */
export const contratoAssinadoV4 = (c: ContratoV4 | null | undefined): boolean => !!c && assinado(c.admin_signed_at) && assinado(c.client_signed_at);

const gatewayLimpo = (g: string | null | undefined) => String(g || "").trim().toLowerCase();

/** A baixa vale para o fluxo? Repasse: só Asaas. Outros: Almir ou o gateway aplicável ao fluxo. */
export function baixaAutorizadaV4(fluxo: FluxoDePagamentoV4, baixa: BaixaV4 | null | undefined): boolean {
  if (!baixa) return false;
  if (fluxo.tipo === "repasse") return baixa.por === "gateway" && gatewayLimpo(baixa.gateway) === "asaas";
  if (baixa.por === "almir") return true;
  const aplicavel = gatewayLimpo(fluxo.gateway);
  return !!aplicavel && gatewayLimpo(baixa.gateway) === aplicavel;
}

export function situacaoDoPagamentoV4(f: FatosDoPagamentoV4): SituacaoDoPagamentoV4 {
  if (!f.baixa) return "sem_baixa";
  if (!baixaAutorizadaV4(f.fluxo, f.baixa)) return "baixa_nao_autorizada";
  return f.saldoConfere === true ? "confirmado" : "recebido_pendente_conferencia";
}

/** Pago e conferido: baixa autorizada para o fluxo + Saldo confere. Saldo sozinho, contrato ou baixa sem conferência: falso. */
export const pagamentoConfirmadoV4 = (f: FatosDoPagamentoV4): boolean => situacaoDoPagamentoV4(f) === "confirmado";

export const ROTULO_DA_SITUACAO_V4: Record<SituacaoDoPagamentoV4, string> = {
  sem_baixa: "Não pago (sem baixa)",
  baixa_nao_autorizada: "Baixa não vale para este fluxo",
  recebido_pendente_conferencia: "Recebido, pendente de conferência",
  confirmado: "Pago e conferido",
};

/** Texto da UI informativa (sem ação): o que comprova pagamento na rota V4. */
export const REGRA_DE_PAGAMENTO_V4 =
  "Contrato vale com as duas assinaturas (agência e cliente) e não comprova pagamento. Repasse: baixa só pelo Asaas. Outros fluxos: baixa autorizada pelo Almir ou pelo gateway do fluxo. O Saldo só confere (não dá baixa nem libera); baixa sem conferência fica como recebida, pendente de conferência. Exceções e descontos: o Almir decide caso a caso.";

/** Preço como rótulo, sem inventar: fixo, a definir (Almir) ou orçamento separado. */
export const rotuloDoPrecoV4 = (oferta: OfertaV4Id): string => ofertaV4(oferta)?.preco.rotulo || "sem dado";
