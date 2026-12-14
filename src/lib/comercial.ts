import { supabase } from "@/integrations/supabase/client";
import { lerOrigemDoClique, type OrigemDoClique } from "../../supabase/functions/_shared/origem-clique";
import { toBRDateKey } from "@/lib/dateBR";
import { naConta, tabelaDoCrm } from "./comercial/escopo";
import { montarHistorico, type Historico, type Movimento } from "./financeiro/historicoDoCaixa";
import { CHAVE_ROTA_V4_EMPRESA, mesmaIdentidadeV4, qualificacaoDoRetorno } from "./comercial/rotasV4";

/**
 * O Departamento Comercial da Aceleriq.
 *
 * Regra que organiza o módulo inteiro: **alvo é dado próprio, realizado é
 * lido do Financeiro**. A meta do mês mora em `commercial_goals`; quanto
 * entrou de verdade sai de `financial_entries` na hora de exibir. Copiar o
 * realizado para cá criaria dois números para o mesmo mês, e no primeiro
 * acerto de lançamento eles discordariam — com a tela do comercial dizendo
 * uma coisa e a do financeiro, outra.
 *
 * Nada aqui é do cliente. É gestão de dentro de casa, e o RLS já recusa
 * quem não é admin nem manager.
 */

/* ─────────────────────────────── Funil ──────────────────────────────────── */

/**
 * Os estágios, na ordem em que a conversa acontece.
 *
 * `ganho` e `perdido` são finais e ficam fora do quadro de trabalho: quadro
 * que acumula fechado vira arquivo, e a coluna de hoje some no meio.
 */
export { ESTAGIOS, ESTAGIOS_ABERTOS, rotuloDoEstagio, type EstagioId } from "./comercial/estagios";
// 25/10/2026: a Caixa do comercial, a conversa, os fatos com prova e o Mercúrio.
export * from "./comercial/mercurio";
import { ESTAGIOS, ESTAGIOS_ABERTOS, rotuloDoEstagio, type EstagioId } from "./comercial/estagios";

export const ORIGENS = [
  // 30/11/2026: o card que veio de anúncio (a regra completa mora em comercial/trafegoPago.ts).
  "trafego_pago",
  "indicacao",
  "instagram",
  "quiz",
  "prospeccao",
  "evento",
  "site",
  "manual",
  "maquina_de_leads",
  "checkout",
] as const;

export const CANAIS = [
  "meta",
  "google",
  "organico",
  "indicacao",
  "evento",
  "outbound",
  "outro",
] as const;

/* ───────────────────── Classe e qualificação ────────────────────────────── */

/**
 * As três classes de oportunidade — exatamente três, porque a primeira
 * pergunta de qualquer negócio da casa é "com quem estamos falando": quem
 * já paga, quem já paga e pode contratar mais, ou quem nunca comprou.
 *
 * `null` na coluna significa NÃO CONFIRMADO. Nunca se preenche em massa:
 * classe chutada parece resposta e mente melhor que o campo em branco.
 */
export const CLASSES_DO_LEAD = [
  {
    id: "cliente_atual",
    label: "Cliente atual",
    ajuda: "Negócio novo com quem já é cliente da casa",
  },
  {
    id: "upsell",
    label: "Upsell",
    ajuda: "Ampliar o que um cliente atual já contrata",
  },
  {
    id: "novo_prospect",
    label: "Novo prospect",
    ajuda: "Nunca comprou. É daqui que a meta de recorrentes sai",
  },
] as const;

export type ClasseDoLead = (typeof CLASSES_DO_LEAD)[number]["id"];

export const rotuloDaClasse = (id: string | null) =>
  CLASSES_DO_LEAD.find((c) => c.id === id)?.label || "não confirmado";

/**
 * Os campos de qualificação, na ordem em que se pergunta numa conversa.
 *
 * Moram num jsonb no lead: campo ausente é NÃO CONFIRMADO — nunca vira
 * "zero" nem "não existe", porque não perguntado e respondido com "nada"
 * são coisas diferentes e a segunda encerra conversa que nem começou.
 */
export const CAMPOS_DE_QUALIFICACAO = [
  {
    id: "aderencia_icp",
    label: "Aderência ao ICP",
    dica: "O quanto parece o cliente ideal, e por quê",
  },
  {
    id: "problema",
    label: "Problema identificado",
    dica: "A dor, com as palavras do próprio lead",
  },
  {
    id: "orcamento",
    label: "Orçamento",
    dica: "Quanto ele disse que pode investir por mês",
  },
  {
    id: "autoridade",
    label: "Autoridade",
    dica: "Quem decide, e se é com quem estamos falando",
  },
  {
    id: "urgencia",
    label: "Urgência",
    dica: "Para quando ele precisa disso resolvido",
  },
  {
    id: "recorrencia",
    label: "Potencial de recorrência",
    dica: "Chance de virar mensalidade, e de quanto",
  },
  {
    id: "aprovacao",
    label: "Aprovação necessária",
    dica: "O que precisa de aval do dono antes de seguir",
  },
  // Contexto que antes ia parar em "Notas" e ninguem achava depois.
  {
    id: "presenca_digital",
    label: "Presença digital hoje",
    dica: "O que ele já faz: Instagram, site, anúncios, quem cuida",
  },
  {
    id: "oferta",
    label: "O que oferecer",
    dica: "Serviço e plano que fazem sentido para este lead",
  },
  {
    id: "abordagem",
    label: "Como abordar",
    dica: "Gancho da primeira conversa e por onde chegar",
  },
  {
    id: "concorrencia",
    label: "Concorrência e fornecedor atual",
    dica: "Com quem ele trabalha hoje e o que pesa contra",
  },
] as const;

/** Só o que foi escrito de verdade entra no jsonb; vazio fica ausente. */
const qualificacaoLimpa = (valor: unknown): Record<string, string> => {
  if (!valor || typeof valor !== "object" || Array.isArray(valor)) return {};
  const limpo: Record<string, string> = {};
  for (const [chave, texto] of Object.entries(valor as Record<string, unknown>)) {
    if (typeof texto === "string" && texto.trim()) limpo[chave] = texto.trim();
  }
  return limpo;
};

/**
 * Uma oportunidade conta como QUALIFICADA quando tem classe confirmada,
 * dono único e um próximo passo agendado. É a régua da metrificação por
 * etapa: sem essas três coisas o funil é só uma lista de nomes.
 */
export const leadQualificado = (lead: Lead, temProximoPasso: boolean) =>
  Boolean(lead.classe) && Boolean(lead.owner_id) && temProximoPasso;

export interface Lead {
  /** Nota e faixa da pontuação automática (só no CRM da conta; lead que veio do formulário da Meta). */
  nota?: number | null;
  faixa?: "quente" | "morno" | "frio" | null;
  nota_motivos?: string[] | null;
  fila_desde?: string | null;
  nutricao?: boolean | null;
  /** Campos próprios da empresa cliente (só no CRM da conta). */
  campos?: Record<string, unknown> | null;
  id: string;
  name: string;
  company: string | null;
  email: string | null;
  whatsapp: string | null;
  origin: string;
  campaign_id: string | null;
  quiz_submission_id: string | null;
  stage: string;
  monthly_value: number;
  one_off_value: number;
  /** 05/11/2026: quanto da entrada já entrou. Nulo = a entrada inteira. */
  entrada_recebida?: number | null;
  /** Em quantas vezes vem o que falta da entrada. */
  entrada_parcelas?: number | null;
  /** Primeiro dia do mês da primeira mensalidade. Nulo = o mês do fechamento. */
  mensalidade_inicio?: string | null;
  owner_id: string | null;
  next_action: string | null;
  next_action_at: string | null;
  notes: string | null;
  lost_reason: string | null;
  won_client_id: string | null;
  closed_at: string | null;
  created_at: string;
  /** Quando se espera fechar. Sem isto não existe previsão, só soma. */
  expected_close_date: string | null;
  /** A ficha da empresa. O negócio termina; ela fica, com a história toda. */
  organization_id: string | null;
  contact_id: string | null;
  /** Cliente atual, upsell ou novo prospect. `null` é não confirmado. */
  classe: string | null;
  /** Campos de qualificação preenchidos. Ausente = não confirmado. */
  qualificacao: Record<string, string>;
  /**
   * De qual anúncio o lead veio (utm_* e ids da Meta do link de entrada),
   * gravado pelo formulário do site. Ausente ou null = sem link de anúncio.
   */
  origem_clique?: OrigemDoClique | null;
  /** 25/10/2026: quem atende (slug do agente, 'mercurio') e desde quando. Nulo = a equipe. */
  agente_slug?: string | null;
  agente_desde?: string | null;
  /** INF-28: produto do lead (id em funis-completos.json), marcado pelo Rafael ou pela equipe. Nulo = sem produto. */
  produto_slug?: string | null;
  /** 25/10/2026: a campanha da Meta de onde veio (tirada de origem_clique pelo banco). */
  ads_campaign_id?: string | null;
}

export interface Campanha {
  id: string;
  name: string;
  channel: string;
  status: string;
  starts_on: string | null;
  ends_on: string | null;
  budget: number;
  spent: number;
  goal: string | null;
  notes: string | null;
  /** 25/10/2026: as campanhas da Meta ligadas e se o Mercúrio atende os leads desta campanha. */
  meta_campaign_ids?: string[];
  mercurio_ativo?: boolean;
}

export interface Meta {
  id: string;
  period: string;
  metric: string;
  target: number;
  notes: string | null;
}

const numero = (valor: unknown) => {
  const n = Number(valor);
  return Number.isFinite(n) ? n : 0;
};

/* ──────────────────────────────── Leads ─────────────────────────────────── */

/**
 * Erro ao ler uma lista do Comercial. Antes as funções listar* engoliam o
 * erro e devolviam lista vazia: a tela mostrava "funil vazio" quando, na
 * verdade, a leitura tinha falhado. Agora o erro sobe (a consulta do
 * react-query fica em erro) e a tela mostra "Tentar de novo".
 */
export class ErroDeLeitura extends Error {
  causa: unknown;
  constructor(oQue: string, causa: unknown) {
    super(`Não foi possível ler ${oQue} do Comercial.`);
    this.name = "ErroDeLeitura";
    this.causa = causa;
  }
}

export async function listarLeads(): Promise<Lead[]> {
  const { data, error } = await supabase
    .from(tabelaDoCrm("commercial_leads") as "commercial_leads")
    .select("*")
    .is("archived_at", null)
    .order("created_at", { ascending: false });
  if (error) throw new ErroDeLeitura("os negócios", error);
  if (!data) return [];
  return (data as Array<Record<string, unknown>>).map((linha) => ({
    ...(linha as unknown as Lead),
    monthly_value: numero(linha.monthly_value),
    one_off_value: numero(linha.one_off_value),
    entrada_recebida: linha.entrada_recebida == null ? null : numero(linha.entrada_recebida),
    classe: typeof linha.classe === "string" ? linha.classe : null,
    qualificacao: qualificacaoLimpa(linha.qualificacao),
    origem_clique: lerOrigemDoClique(linha.origem_clique),
  }));
}

/** A ultima recusa do banco, em texto: a tela mostra o motivo, nao so "nao deu". */
let erroDoComercial = "";
export function ultimoErroDoComercial(): string {
  return erroDoComercial;
}

export async function salvarLead(
  lead: Partial<Lead> & { name: string },
): Promise<string | null> {
  const { data: sessao } = await supabase.auth.getUser();
  const corpo = {
    name: lead.name.trim().slice(0, 160),
    company: lead.company?.trim() || null,
    email: lead.email?.trim() || null,
    whatsapp: lead.whatsapp?.trim() || null,
    origin: lead.origin || "manual",
    campaign_id: lead.campaign_id || null,
    // 30/11/2026: a campanha de anúncio que trouxe o lead (escolhida no card quando veio pelo WhatsApp).
    ...("ads_campaign_id" in lead ? { ads_campaign_id: lead.ads_campaign_id || null } : {}),
    stage: lead.stage || "novo",
    monthly_value: numero(lead.monthly_value),
    one_off_value: numero(lead.one_off_value),
    entrada_recebida: lead.entrada_recebida ?? null,
    entrada_parcelas: lead.entrada_parcelas ?? null,
    mensalidade_inicio: lead.mensalidade_inicio ?? null,
    next_action: lead.next_action?.trim() || null,
    next_action_at: lead.next_action_at || null,
    expected_close_date: lead.expected_close_date || null,
    owner_id: lead.owner_id || null,
    organization_id: lead.organization_id || null,
    contact_id: lead.contact_id || null,
    notes: lead.notes?.trim() || null,
    classe: lead.classe || null,
    qualificacao: qualificacaoLimpa(lead.qualificacao),
    // Os campos próprios da empresa só existem no CRM da conta (crm_leads.campos).
    ...(naConta() && lead.campos && typeof lead.campos === "object" ? { campos: lead.campos } : {}),
  };
  erroDoComercial = "";
  if (lead.id) {
    // Edicao grava SO o que o chamador mandou. Antes o corpo inteiro ia junto
    // e todo campo ausente virava null: salvar o nome apagava a proxima acao,
    // a empresa e o contato ligados ao lead.
    const mandados = new Set(Object.keys(lead));
    const parcial = Object.fromEntries(Object.entries(corpo).filter(([campo]) => mandados.has(campo)));
    const { data: linhas, error } = await supabase
      .from(tabelaDoCrm("commercial_leads") as "commercial_leads")
      .update(parcial as never)
      .eq("id", lead.id)
      .select("id");
    if (error) { erroDoComercial = error.message; return null; }
    // Sem erro e sem linha = a politica de acesso recusou em silencio.
    if (!linhas || linhas.length === 0) { erroDoComercial = "Sua conta não tem permissão para editar este lead."; return null; }
    return lead.id;
  }
  const { data, error } = await supabase
    .from(tabelaDoCrm("commercial_leads") as "commercial_leads")
    .insert({
      ...corpo,
      quiz_submission_id: lead.quiz_submission_id || null,
      created_by: sessao?.user?.id || null,
    } as never)
    .select("id")
    .single();
  if (error || !data) { erroDoComercial = error?.message || "O banco não confirmou a criação."; return null; }
  return String((data as Record<string, unknown>).id);
}

/**
 * Move o lead de estágio e registra a passagem.
 *
 * O evento não é enfeite: "em que pé está" sem "como chegou aqui" vira
 * adivinhação na semana seguinte, e é o que faz o histórico do funil existir.
 * Ganho e perdido carimbam `closed_at` — é dele que sai a conta de quanto
 * tempo o funil leva para fechar.
 */
export async function moverLead(input: {
  lead: Lead;
  paraEstagio: EstagioId;
  motivo?: string;
  clienteGanho?: string | null;
  fechamento?: FechamentoDoGanho;
}): Promise<boolean> {
  const { lead, paraEstagio, motivo, clienteGanho, fechamento } = input;
  if (lead.stage === paraEstagio) return true;
  const { data: sessao } = await supabase.auth.getUser();
  const fechou = paraEstagio === "ganho" || paraEstagio === "perdido";
  erroDoComercial = "";
  const { data: linhas, error } = await supabase
    .from(tabelaDoCrm("commercial_leads") as "commercial_leads")
    .update({
      stage: paraEstagio,
      closed_at: fechou ? new Date().toISOString() : null,
      lost_reason: paraEstagio === "perdido" ? motivo?.trim() || null : null,
      won_client_id: paraEstagio === "ganho" ? clienteGanho || null : null,
      // Saiu do ganho: o que foi combinado naquele fechamento não vale mais.
      entrada_recebida: paraEstagio === "ganho" ? fechamento?.entrada_recebida ?? null : null,
      entrada_parcelas: paraEstagio === "ganho" ? fechamento?.entrada_parcelas ?? null : null,
      mensalidade_inicio: paraEstagio === "ganho" ? fechamento?.mensalidade_inicio ?? null : null,
    } as never)
    .eq("id", lead.id)
    .select("id");
  if (error) { erroDoComercial = error.message; return false; }
  // Sem erro e sem linha = a politica de acesso recusou em silencio: o cartao
  // nao pode ficar na coluna nova como se o banco tivesse aceitado.
  if (!linhas || linhas.length === 0) { erroDoComercial = "Sua conta não tem permissão para mover este lead."; return false; }
  const { error: erroDoEvento } = await supabase.from(tabelaDoCrm("commercial_lead_events") as "commercial_lead_events").insert({
    lead_id: lead.id,
    kind: "stage",
    from_stage: lead.stage,
    to_stage: paraEstagio,
    note: motivo?.trim() || null,
    created_by: sessao?.user?.id || null,
  } as never);
  // O lead ja mudou de etapa; sem o evento o historico do funil fica com um
  // buraco. A tela avisa em vez de dizer que deu tudo certo.
  if (erroDoEvento) { erroDoComercial = `O lead mudou de etapa, mas a passagem não ficou no histórico. ${erroDoEvento.message}`; return false; }
  return true;
}

/**
 * 14/12/2026: candidatos V4 da mesma empresa gravados no banco, INCLUSIVE arquivados e fechados
 * (a lista da tela não traz arquivados). Só leitura, pela chave normalizada em qualificacao.
 * Legado sem a chave não aparece aqui: a tela ainda compara pelo nome dos leads carregados.
 */
export async function buscarCandidatosV4(empresa: string): Promise<Array<Pick<Lead, "id" | "name" | "company" | "stage"> & { qualificacao: Record<string, unknown> | null; archived_at: string | null }> | null> {
  erroDoComercial = "";
  if (naConta() || !empresa) return [];
  const { data, error } = await supabase
    .from("commercial_leads")
    .select("id, name, company, stage, qualificacao, archived_at")
    .filter(`qualificacao->>${CHAVE_ROTA_V4_EMPRESA}`, "eq", empresa)
    .limit(51);
  if (error) { erroDoComercial = error.message; return null; }
  if ((data?.length ?? 0) > 50) { erroDoComercial = "Lista extensa. Revise as oportunidades da empresa."; return null; }
  return ((data || []) as Array<Record<string, unknown>>).map((l) => ({
    id: String(l.id),
    name: String(l.name || ""),
    company: typeof l.company === "string" ? l.company : null,
    stage: l.stage as Lead["stage"],
    qualificacao: l.qualificacao && typeof l.qualificacao === "object" && !Array.isArray(l.qualificacao) ? (l.qualificacao as Record<string, unknown>) : null,
    archived_at: typeof l.archived_at === "string" ? l.archived_at : null,
  }));
}

/**
 * 14/12/2026: retorno pela rota V4 (mesma empresa + mesma necessidade) no Comercial da casa,
 * só depois da confirmação explícita do operador. Não cria lead.
 * - Relê o lead e confere de novo a identidade (empresa + necessidade gravadas); mudou, recusa.
 * - Atualização otimista: compara updated_at sem transmitir dados da qualificação na URL. Em disputa
 *   (alguém gravou no meio), nada é sobrescrito e a tela avisa.
 * - Grava só rota_v4_ultima e rota_v4_ultima_em (ISO). rota_v4, a identidade, a etapa, o dono,
 *   a origem, arquivamento, fechamento, valores, campaign_id e produto_slug ficam como estão.
 */
export async function registrarRetornoV4(
  leadId: string,
  marcadorNovo: string,
  identidade: { empresa: string; necessidade: string },
): Promise<boolean> {
  erroDoComercial = "";
  if (naConta()) { erroDoComercial = "Rotas V4 valem só no Comercial da agência."; return false; }
  const { data: linha, error: erroDeLeitura } = await supabase
    .from("commercial_leads")
    .select("id, company, qualificacao, updated_at, archived_at, stage")
    .eq("id", leadId)
    .maybeSingle();
  if (erroDeLeitura || !linha) { erroDoComercial = erroDeLeitura?.message || "Lead não encontrado."; return false; }
  const versao = (linha as Record<string, unknown>).updated_at;
  if (typeof versao !== "string" || linha.archived_at || ["ganho","perdido"].includes(linha.stage)) {
    erroDoComercial = "Negócio fechado, arquivado ou sem versão. Revise antes de continuar.";
    return false;
  }
  const bruta = (linha as Record<string, unknown>).qualificacao;
  const atual = bruta && typeof bruta === "object" && !Array.isArray(bruta) ? (bruta as Record<string, unknown>) : null;
  const relido = { id: leadId, company: ((linha as Record<string, unknown>).company as string | null) ?? null, qualificacao: atual };
  if (!atual || !mesmaIdentidadeV4(relido, identidade)) {
    erroDoComercial = "O negócio não tem mais a mesma empresa e necessidade. Nada foi gravado; revise antes.";
    return false;
  }
  const qualificacao = qualificacaoDoRetorno(atual, marcadorNovo);
  const { data: linhas, error } = await supabase
    .from("commercial_leads")
    .update({ qualificacao } as never)
    .eq("id", leadId)
    .eq("updated_at", versao)
    .select("id");
  if (error) { erroDoComercial = error.message; return false; }
  if (!linhas || linhas.length === 0) {
    erroDoComercial = "O negócio mudou enquanto o retorno era registrado (ou sua conta não pode editá-lo). Nada foi sobrescrito; abra e confira.";
    return false;
  }
  return true;
}

export async function anotarNoLead(leadId: string, nota: string): Promise<boolean> {
  const texto = nota.trim();
  if (texto.length < 2) return false;
  const { data: sessao } = await supabase.auth.getUser();
  const { error } = await supabase.from(tabelaDoCrm("commercial_lead_events") as "commercial_lead_events").insert({
    lead_id: leadId,
    kind: "nota",
    note: texto.slice(0, 2000),
    created_by: sessao?.user?.id || null,
  } as never);
  return !error;
}

export async function historicoDoLead(leadId: string) {
  const { data, error } = await supabase
    .from(tabelaDoCrm("commercial_lead_events") as "commercial_lead_events")
    .select("id, kind, from_stage, to_stage, note, created_at")
    .eq("lead_id", leadId)
    .order("created_at", { ascending: false })
    .limit(50);
  if (error || !data) return [];
  return data as Array<{
    id: string;
    kind: string;
    from_stage: string | null;
    to_stage: string | null;
    note: string | null;
    created_at: string;
  }>;
}

export async function arquivarLead(id: string): Promise<boolean> {
  const { error } = await supabase
    .from(tabelaDoCrm("commercial_leads") as "commercial_leads")
    .update({ archived_at: new Date().toISOString() } as never)
    .eq("id", id);
  return !error;
}

/**
 * Puxa para o funil quem preencheu o diagnóstico e ainda não está lá.
 *
 * O quiz já trazia gente qualificada e o painel só sabia listá-la. Sem isto,
 * entrar no funil era recadastrar tudo na mão — e o que se digita de novo
 * se digita diferente.
 */
export async function importarLeadsDoQuiz(): Promise<number> {
  // Leitura ou gravacao que falha sobe como erro (a tela mostra "Não foi
  // possível trazer os leads."), nunca como "Nenhum diagnóstico novo".
  const { data: quiz, error: erroDoQuiz } = await supabase
    .from("quiz_submissions")
    .select("id, lead_name, lead_email, lead_whatsapp, lead_company, submitted_at")
    .order("submitted_at", { ascending: false })
    .limit(200);
  if (erroDoQuiz) throw new ErroDeLeitura("os diagnósticos", erroDoQuiz);
  if (!quiz || quiz.length === 0) return 0;

  // So os leads destes diagnosticos: ler a tabela inteira batia no teto de
  // 1.000 linhas do PostgREST, o lote levava repetidos e o indice unico
  // recusava a gravacao toda.
  const ids = (quiz as Array<{ id: unknown }>).map((linha) => String(linha.id));
  const { data: existentes, error: erroDosExistentes } = await supabase
    .from(tabelaDoCrm("commercial_leads") as "commercial_leads")
    .select("quiz_submission_id")
    .in("quiz_submission_id", ids);
  if (erroDosExistentes) throw new ErroDeLeitura("os negócios", erroDosExistentes);
  const jaTem = new Set(
    ((existentes || []) as Array<{ quiz_submission_id: string }>).map(
      (l) => l.quiz_submission_id,
    ),
  );

  const novos = (quiz as Array<Record<string, unknown>>)
    .filter((linha) => !jaTem.has(String(linha.id)))
    .map((linha) => ({
      name: String(linha.lead_name || "Sem nome").slice(0, 160),
      company: (linha.lead_company as string) || null,
      email: (linha.lead_email as string) || null,
      whatsapp: (linha.lead_whatsapp as string) || null,
      origin: "quiz",
      quiz_submission_id: String(linha.id),
      stage: "novo",
    }));
  if (novos.length === 0) return 0;

  const { data: sessao } = await supabase.auth.getUser();
  const { error } = await supabase.from(tabelaDoCrm("commercial_leads") as "commercial_leads").insert(
    novos.map((n) => ({ ...n, created_by: sessao?.user?.id || null })) as never,
  );
  if (error) throw new Error(`Não foi possível gravar os leads do diagnóstico. ${error.message}`);
  return novos.length;
}

/* ──────────────────────────────── Metas ─────────────────────────────────── */

/**
 * As métricas que a casa persegue.
 *
 * `receita` e `mrr_novo` são lidas do Financeiro; `fechamentos` e `leads`
 * saem do próprio funil. Cada uma diz de onde vem o realizado para que
 * ninguém precise adivinhar por que o número é aquele.
 */
export const METRICAS = [
  {
    id: "receita",
    label: "Receita do mês",
    fonte: "Financeiro: tudo que foi recebido no mês",
    dinheiro: true,
  },
  {
    id: "mrr_novo",
    label: "Mensalidade nova",
    fonte: "CRM: mensalidade dos leads ganhos no mês",
    dinheiro: true,
  },
  {
    id: "fechamentos",
    label: "Contratos fechados",
    fonte: "CRM: leads que entraram em Ganho no mês",
    dinheiro: false,
  },
  {
    id: "leads",
    label: "Leads novos",
    fonte: "CRM: leads criados no mês",
    dinheiro: false,
  },
  {
    id: "clientes_recorrentes",
    label: "Clientes recorrentes ativos",
    fonte: "Financeiro: clientes com mensalidade recebida no mês",
    dinheiro: false,
  },
] as const;

export const primeiroDiaDoMes = (data: Date) =>
  `${data.getFullYear()}-${String(data.getMonth() + 1).padStart(2, "0")}-01`;

export async function listarMetas(periodo: string): Promise<Meta[]> {
  const { data, error } = await supabase
    .from(tabelaDoCrm("commercial_goals") as "commercial_goals")
    .select("id, period, metric, target, notes")
    .eq("period", periodo);
  if (error) throw new ErroDeLeitura("as metas", error);
  if (!data) return [];
  return (data as Array<Record<string, unknown>>).map((linha) => ({
    ...(linha as unknown as Meta),
    target: numero(linha.target),
  }));
}

export async function salvarMeta(input: {
  periodo: string;
  metrica: string;
  alvo: number;
}): Promise<boolean> {
  const { periodo, metrica, alvo } = input;
  if (!(alvo > 0)) return false;
  const { data: sessao } = await supabase.auth.getUser();
  // onConflict na chave (period, metric): editar a meta do mês é o caso
  // comum, e sem isto o segundo salvar estouraria na chave única.
  const { error } = await supabase.from(tabelaDoCrm("commercial_goals") as "commercial_goals").upsert(
    {
      period: periodo,
      metric: metrica,
      target: alvo,
      created_by: sessao?.user?.id || null,
    } as never,
    // No CRM da empresa a meta é única por empresa, mês e métrica.
    { onConflict: naConta() ? "conta_id,period,metric" : "period,metric" },
  );
  return !error;
}

export async function apagarMeta(id: string): Promise<boolean> {
  const { error } = await supabase.from(tabelaDoCrm("commercial_goals") as "commercial_goals").delete().eq("id", id);
  return !error;
}

/* ────────────────────── A ponte com o Financeiro ────────────────────────── */

/**
 * O que ENTROU no mês, lido do Financeiro geral, separado por origem.
 *
 * É a mesma conta da tela do Financeiro (13/11/2026): cobrança de `billing`
 * paga ou parcial, mais parcela de projeto paga ou parcial, no mês da data
 * do pagamento (ou do vencimento, quando o pagamento ficou sem data). Antes
 * esta leitura ia em `financial_entries`, tabela que nunca recebeu receita,
 * e o Comercial mostrava R$ 0 com o caixa cheio. Régua diferente da do
 * Financeiro faria a mesma empresa ter dois "recebido de novembro".
 *
 * Fica de fora: recarga de anúncio (dinheiro do cliente para a plataforma)
 * e cobrança em dólar (o Freela tem caixa próprio).
 */
export type RecebidoDoMes = {
  /** Mensalidades (cobrança de renovação). */
  mensalidades: number;
  /** Serviço extra, avulso e qualquer outra cobrança que não é mensalidade. */
  avulsos: number;
  /** Parcelas de projeto fechado. */
  projetos: number;
  /** Assinaturas do produto CRM e E-mail pagas no Asaas (valor cheio, antes da taxa). */
  crmEmail: number;
  /** Tudo que entrou: a soma das três origens. */
  total: number;
  /** Clientes distintos com mensalidade recebida no mês. */
  clientesRecorrentes: number;
};

type LinhaRecebida = {
  amount?: unknown;
  paid_amount?: unknown;
  status?: unknown;
  type?: unknown;
  client_id?: unknown;
  currency?: unknown;
};

/** Quanto entrou de fato numa cobrança ou parcela, respeitando pagamento parcial. */
function recebidoDe(linha: LinhaRecebida): number {
  const cheio = numero(linha.amount);
  const pago = numero(linha.paid_amount);
  if (linha.status === "partial") return Math.min(pago, cheio);
  if (linha.status === "paid") return pago > 0 && pago < cheio ? pago : cheio;
  return 0;
}

/**
 * As linhas recebidas de uma tabela no mês. São duas leituras porque o mês é
 * o do pagamento e, só na falta dele, o do vencimento.
 */
async function recebidasNoMes(
  tabela: "billing" | "payment_installments",
  colunas: string,
  periodo: string,
): Promise<LinhaRecebida[]> {
  const fim = proximoMes(periodo);
  const [comData, semData] = await Promise.all([
    supabase
      .from(tabela)
      .select(colunas)
      .in("status", ["paid", "partial"])
      .gte("paid_date", periodo)
      .lt("paid_date", fim),
    supabase
      .from(tabela)
      .select(colunas)
      .in("status", ["paid", "partial"])
      .is("paid_date", null)
      .gte("due_date", periodo)
      .lt("due_date", fim),
  ]);
  // Falha nao vira "R$ 0": zero e dado, leitura que falhou e outra coisa.
  const erro = comData.error || semData.error;
  if (erro) throw new ErroDeLeitura("o recebido do Financeiro", erro);
  return [...(comData.data || []), ...(semData.data || [])] as LinhaRecebida[];
}

const centavos = (valor: number) => Math.round(valor * 100) / 100;

/**
 * O que o produto CRM e E-mail recebeu (13/11/2026): cobrança do Asaas paga,
 * pelo dia do pagamento em São Paulo. Mesma régua da função
 * produto_faturamento, que alimenta a aba "CRM e E-mail" do Financeiro.
 * Sem `desde`, soma tudo o que já foi pago.
 */
async function pagoNoProduto(desde?: string, ate?: string): Promise<Array<{ valor: unknown; valor_liquido: unknown }>> {
  // As tabelas do produto ainda não estão nos tipos gerados do banco.
  type Consulta = PromiseLike<{ data: unknown; error: { message: string } | null }> & {
    gte: (c: string, v: string) => Consulta;
    lt: (c: string, v: string) => Consulta;
  };
  const semTipo = supabase as unknown as {
    from: (t: string) => { select: (c: string) => { eq: (c: string, v: string) => Consulta } };
  };
  let q = semTipo.from("produto_cobrancas").select("valor, valor_liquido").eq("estado", "paga");
  if (desde) q = q.gte("pago_em", `${desde}T00:00:00-03:00`);
  if (ate) q = q.lt("pago_em", `${ate}T00:00:00-03:00`);
  const { data, error } = await q;
  if (error) throw new ErroDeLeitura("o recebido do CRM e E-mail", error);
  return (data || []) as unknown as Array<{ valor: unknown; valor_liquido: unknown }>;
}

export async function recebidoDoMes(periodo: string): Promise<RecebidoDoMes> {
  const [cobrancas, parcelas, doProduto] = await Promise.all([
    recebidasNoMes("billing", "amount, paid_amount, status, type, client_id, currency", periodo),
    recebidasNoMes("payment_installments", "amount, paid_amount, status", periodo),
    pagoNoProduto(periodo, proximoMes(periodo)),
  ]);
  let mensalidades = 0;
  let avulsos = 0;
  const recorrentes = new Set<string>();
  for (const c of cobrancas) {
    if (c.type === "ads_recharge" || c.currency === "USD") continue;
    const valor = recebidoDe(c);
    if (c.type === "renewal") {
      mensalidades += valor;
      if (c.client_id && valor > 0) recorrentes.add(String(c.client_id));
    } else avulsos += valor;
  }
  const projetos = parcelas.reduce((soma, p) => soma + recebidoDe(p), 0);
  const crmEmail = doProduto.reduce((soma, c) => soma + numero(c.valor), 0);
  return {
    mensalidades: centavos(mensalidades),
    avulsos: centavos(avulsos),
    projetos: centavos(projetos),
    crmEmail: centavos(crmEmail),
    total: centavos(mensalidades + avulsos + projetos + crmEmail),
    clientesRecorrentes: recorrentes.size,
  };
}

/** A receita REALIZADA do mês: o total que entrou no Financeiro geral. */
export async function receitaDoMes(periodo: string): Promise<number> {
  // No CRM da empresa não existe o Financeiro da casa: o realizado são os ganhos dela.
  if (naConta()) return (await ganhosDaContaNoMes(periodo)).receita;
  return (await recebidoDoMes(periodo)).total;
}

/**
 * Quantos clientes pagaram mensalidade no mês, lido do Financeiro geral:
 * é quem pagou de verdade, não quem o comercial acha que é recorrente. A
 * mesma régua de "alvo é dado próprio, realizado é lido do Financeiro".
 */
export async function clientesRecorrentesDoMes(periodo: string): Promise<number> {
  if (naConta()) return (await ganhosDaContaNoMes(periodo)).recorrentes;
  return (await recebidoDoMes(periodo)).clientesRecorrentes;
}

/**
 * No CRM da empresa cliente não existe o Financeiro da casa: o realizado do
 * mês é o que ela mesma marcou como ganho (entrada mais a primeira
 * mensalidade), pela data do fechamento.
 */
async function ganhosDaContaNoMes(periodo: string): Promise<{ receita: number; recorrentes: number }> {
  const { data, error } = await supabase
    .from(tabelaDoCrm("commercial_leads") as "commercial_leads")
    .select("monthly_value, one_off_value, closed_at")
    .eq("stage", "ganho")
    .is("archived_at", null)
    .gte("closed_at", `${periodo}T00:00:00-03:00`)
    .lt("closed_at", `${proximoMes(periodo)}T00:00:00-03:00`);
  if (error) throw new ErroDeLeitura("os ganhos do mês", error);
  const linhas = (data || []) as Array<{ monthly_value: unknown; one_off_value: unknown }>;
  return {
    receita: linhas.reduce((soma, l) => soma + numero(l.monthly_value) + numero(l.one_off_value), 0),
    recorrentes: linhas.filter((l) => numero(l.monthly_value) > 0).length,
  };
}

/**
 * O que SAIU no mês e o saldo em caixa de hoje, com a mesma conta do bloco
 * "Caixa da Aceleriq" no Fluxo de Caixa do Financeiro (13/11/2026):
 *
 * - Saiu: despesa paga, no mês da data do pagamento (ou do vencimento, sem
 *   data). Aporte de investidor (categoria `investidor` ou `inv_*`) é capital,
 *   não despesa, e fica de fora.
 * - Saldo: saldo inicial conciliado (`financial_settings.opening_balance`)
 *   + tudo que já entrou − tudo que já saiu. Não depende do mês escolhido.
 *   Do CRM e E-mail entra o valor líquido (o Asaas repassa já sem a taxa).
 */
export type CaixaDaCasa = { saiuNoMes: number; saldo: number };

const ehAporteDeInvestidor = (categoria: unknown) => {
  const c = typeof categoria === "string" ? categoria : "";
  return c === "investidor" || c.startsWith("inv_");
};

export async function caixaDaCasa(periodo: string): Promise<CaixaDaCasa> {
  const fim = proximoMes(periodo);
  const [ajuste, cobrancas, parcelas, despesas, doProduto] = await Promise.all([
    supabase.from("financial_settings").select("opening_balance").eq("settings_key", "default").maybeSingle(),
    supabase.from("billing").select("amount, paid_amount, status, type, currency").in("status", ["paid", "partial"]),
    supabase.from("payment_installments").select("amount, paid_amount, status").in("status", ["paid", "partial"]),
    supabase.from("expenses").select("amount, category, paid_date, due_date").eq("status", "paid"),
    pagoNoProduto(),
  ]);
  const erro = ajuste.error || cobrancas.error || parcelas.error || despesas.error;
  if (erro) throw new ErroDeLeitura("o caixa do Financeiro", erro);

  const entrou =
    ((cobrancas.data || []) as LinhaRecebida[])
      .filter((c) => c.type !== "ads_recharge" && c.currency !== "USD")
      .reduce((soma, c) => soma + recebidoDe(c), 0) +
    ((parcelas.data || []) as LinhaRecebida[]).reduce((soma, p) => soma + recebidoDe(p), 0) +
    doProduto.reduce((soma, c) => soma + numero(c.valor_liquido ?? c.valor), 0);

  let saiu = 0;
  let saiuNoMes = 0;
  for (const d of (despesas.data || []) as Array<{ amount: unknown; category: unknown; paid_date: string | null; due_date: string | null }>) {
    if (ehAporteDeInvestidor(d.category)) continue;
    const valor = numero(d.amount);
    saiu += valor;
    const dia = d.paid_date || d.due_date || "";
    if (dia >= periodo && dia < fim) saiuNoMes += valor;
  }
  const abertura = numero((ajuste.data as { opening_balance?: unknown } | null)?.opening_balance);
  return { saiuNoMes: centavos(saiuNoMes), saldo: centavos(abertura + entrou - saiu) };
}

export function proximoMes(periodo: string): string {
  const [ano, mes] = periodo.split("-").map(Number);
  return mes === 12
    ? `${ano + 1}-01-01`
    : `${ano}-${String(mes + 1).padStart(2, "0")}-01`;
}

/**
 * O dia de São Paulo de um instante do banco (timestamptz em UTC).
 *
 * Comparar o texto UTC com o mês jogava o ganho de 31/10 às 22h30 (já
 * 01/11 em UTC) para novembro. Data pura ("AAAA-MM-DD") já é o dia e passa
 * como está; texto que não é data devolve null.
 */
export function diaEmSaoPaulo(iso: string | null | undefined): string | null {
  if (!iso) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const instante = new Date(iso);
  if (isNaN(instante.getTime())) return null;
  return toBRDateKey(instante);
}

/* ──────────────────────── Como o ganho foi de verdade ───────────────────── */

export type FechamentoDoGanho = Pick<Lead, "entrada_recebida" | "entrada_parcelas" | "mensalidade_inicio">;

/** O que a tela do ganho edita. Texto, como os campos do formulário. */
export interface EstadoDoGanho {
  entrada: "avista" | "parcelada";
  recebido: string;
  parcelas: string;
  inicio: "este" | "proximo";
}

type ValoresDoGanho = Pick<Lead, "one_off_value"> & Partial<FechamentoDoGanho>;

/** Quanto da entrada já entrou; sem dado, a entrada inteira (como era antes). */
export const entradaRecebida = (lead: ValoresDoGanho) =>
  lead.entrada_recebida == null ? lead.one_off_value : Math.min(lead.entrada_recebida, lead.one_off_value);

export const faltaDaEntrada = (lead: ValoresDoGanho) => Math.max(0, lead.one_off_value - entradaRecebida(lead));

/** O mês de referência das opções: o do fechamento, ou o de hoje para quem ainda vai fechar. */
const mesDe = (dia: string) => `${dia.slice(0, 7)}-01`;

export function mesDoGanho(lead: Pick<Lead, "stage" | "closed_at">, hoje: string): string {
  const fechado = lead.stage === "ganho" ? diaEmSaoPaulo(lead.closed_at) : null;
  return mesDe(fechado || hoje);
}

export function estadoDoGanho(lead: ValoresDoGanho, mes: string): EstadoDoGanho {
  const parcelada = faltaDaEntrada(lead) > 0;
  const recebido = entradaRecebida(lead);
  return {
    entrada: parcelada ? "parcelada" : "avista",
    recebido: String(parcelada ? recebido : Math.round((lead.one_off_value / 2) * 100) / 100),
    // Na tela é o total de vezes (entrada + o que falta), que é como se combina com o cliente.
    parcelas: String(parcelada ? (lead.entrada_parcelas || 1) + (recebido > 0 ? 1 : 0) : 2),
    inicio: lead.mensalidade_inicio && lead.mensalidade_inicio >= proximoMes(mes) ? "proximo" : "este",
  };
}

/** Do que a tela preencheu para o que o banco guarda; { erro } quando não fecha a conta. */
export function fechamentoDoEstado(
  lead: Pick<Lead, "one_off_value" | "monthly_value">,
  estado: EstadoDoGanho,
  mes: string,
): FechamentoDoGanho | { erro: string } {
  const mensalidade_inicio = lead.monthly_value > 0 ? (estado.inicio === "proximo" ? proximoMes(mes) : mes) : null;
  if (!(lead.one_off_value > 0) || estado.entrada === "avista") {
    return { entrada_recebida: null, entrada_parcelas: null, mensalidade_inicio };
  }
  const recebido = Number(String(estado.recebido).replace(",", "."));
  const vezes = Number(estado.parcelas);
  if (!Number.isFinite(recebido) || recebido < 0) return { erro: "Informe quanto já entrou." };
  if (recebido >= lead.one_off_value) return { erro: "Se já pagou tudo, marque À vista." };
  if (!Number.isInteger(vezes) || vezes < 1 || vezes > 36) return { erro: "Parcelado vai de 1 a 36 vezes." };
  const faltam = recebido > 0 ? vezes - 1 : vezes;
  if (faltam < 1) return { erro: "Com entrada e resto a receber, são pelo menos 2 vezes." };
  return { entrada_recebida: recebido, entrada_parcelas: faltam, mensalidade_inicio };
}

export const ganhoRecusado = (f: FechamentoDoGanho | { erro: string }): f is { erro: string } => "erro" in f;

/** Mês curto ("nov") de uma data "AAAA-MM-01". */
export const nomeDoMes = (mes: string) =>
  new Date(`${mes.slice(0, 10)}T12:00:00Z`).toLocaleDateString("pt-BR", { month: "short", timeZone: "UTC" }).replace(".", "");

const dentroDoMes = (iso: string | null, periodo: string) => {
  const dia = diaEmSaoPaulo(iso);
  if (!dia) return false;
  return dia >= periodo && dia < proximoMes(periodo);
};

/**
 * O realizado de cada métrica, montado a partir das duas fontes.
 *
 * Recebe os leads já carregados em vez de consultar de novo: a tela já os
 * tem na mão, e uma segunda consulta abriria espaço para as duas listas
 * discordarem na mesma tela.
 */
export function realizadoDoMes(input: {
  metrica: string;
  leads: Lead[];
  periodo: string;
  receitaFinanceiro: number;
  /** Contagem já lida do Financeiro. Só a métrica de recorrentes usa. */
  clientesRecorrentes?: number;
}): number {
  const { metrica, leads, periodo, receitaFinanceiro } = input;
  if (metrica === "receita") return receitaFinanceiro;
  if (metrica === "clientes_recorrentes") return input.clientesRecorrentes ?? 0;
  const ganhosDoMes = leads.filter(
    (lead) => lead.stage === "ganho" && dentroDoMes(lead.closed_at, periodo),
  );
  if (metrica === "mrr_novo") {
    // 05/11/2026: conta no mês em que a mensalidade começa; sem essa data, no mês do fechamento.
    return leads
      .filter((lead) => lead.stage === "ganho" && (lead.mensalidade_inicio
        ? lead.mensalidade_inicio >= periodo && lead.mensalidade_inicio < proximoMes(periodo)
        : dentroDoMes(lead.closed_at, periodo)))
      .reduce((soma, lead) => soma + lead.monthly_value, 0);
  }
  if (metrica === "fechamentos") return ganhosDoMes.length;
  if (metrica === "leads") {
    return leads.filter((lead) => dentroDoMes(lead.created_at, periodo)).length;
  }
  return 0;
}

/**
 * As linhas de meta do mês (alvo e realizado), como a Visão geral mostra.
 *
 * `clientesRecorrentes` é obrigatório de propósito: a Visão geral esquecia
 * de passar a contagem do Financeiro e "Clientes recorrentes ativos" ficava
 * sempre em 0, enquanto a aba Metas mostrava o número certo.
 */
export function linhasDeMetaDoMes(input: {
  metas: Array<{ metric: string; target: number }>;
  leads: Lead[];
  periodo: string;
  receitaFinanceiro: number;
  clientesRecorrentes: number;
}) {
  const { metas, leads, periodo, receitaFinanceiro, clientesRecorrentes } = input;
  return METRICAS.map((metrica) => ({
    ...metrica,
    alvo: metas.find((m) => m.metric === metrica.id)?.target || 0,
    feito: realizadoDoMes({ metrica: metrica.id, leads, periodo, receitaFinanceiro, clientesRecorrentes }),
  }));
}

/* ────────────────────────────── Campanhas ───────────────────────────────── */

export async function listarCampanhas(): Promise<Campanha[]> {
  const { data, error } = await supabase
    .from(tabelaDoCrm("commercial_campaigns") as "commercial_campaigns")
    .select("*")
    .is("archived_at", null)
    .order("created_at", { ascending: false });
  if (error) throw new ErroDeLeitura("as campanhas", error);
  if (!data) return [];
  return (data as Array<Record<string, unknown>>).map((linha) => ({
    ...(linha as unknown as Campanha),
    budget: numero(linha.budget),
    spent: numero(linha.spent),
  }));
}

export async function salvarCampanha(
  campanha: Partial<Campanha> & { name: string },
): Promise<boolean> {
  const { data: sessao } = await supabase.auth.getUser();
  const corpo = {
    name: campanha.name.trim().slice(0, 160),
    channel: campanha.channel || "outro",
    status: campanha.status || "ativa",
    starts_on: campanha.starts_on || null,
    ends_on: campanha.ends_on || null,
    budget: numero(campanha.budget),
    spent: numero(campanha.spent),
    goal: campanha.goal?.trim() || null,
    notes: campanha.notes?.trim() || null,
    // 25/10/2026: as campanhas da Meta ligadas e a chave do Mercúrio (só quando a tela manda).
    ...(Array.isArray(campanha.meta_campaign_ids)
      ? { meta_campaign_ids: Array.from(new Set(campanha.meta_campaign_ids.map((x) => String(x).trim()).filter(Boolean))).slice(0, 100) }
      : {}),
    ...(typeof campanha.mercurio_ativo === "boolean" ? { mercurio_ativo: campanha.mercurio_ativo } : {}),
  };
  if (campanha.id) {
    const { error } = await supabase
      .from(tabelaDoCrm("commercial_campaigns") as "commercial_campaigns")
      .update(corpo as never)
      .eq("id", campanha.id);
    return !error;
  }
  const { error } = await supabase
    .from(tabelaDoCrm("commercial_campaigns") as "commercial_campaigns")
    .insert({ ...corpo, created_by: sessao?.user?.id || null } as never);
  return !error;
}

export async function arquivarCampanha(id: string): Promise<boolean> {
  const { error } = await supabase
    .from(tabelaDoCrm("commercial_campaigns") as "commercial_campaigns")
    .update({ archived_at: new Date().toISOString() } as never)
    .eq("id", id);
  return !error;
}

export interface KpiDaCampanha {
  leads: number;
  ganhos: number;
  investido: number;
  mrrGanho: number;
  entradaGanha: number;
  /** Custo por lead. `null` quando ainda não houve lead — divisão sem sentido. */
  custoPorLead: number | null;
  /** Custo de aquisição por cliente fechado. */
  custoPorCliente: number | null;
  /**
   * Quanto a campanha devolve no primeiro ano, por real investido.
   *
   * Mensalidade × 12 + entrada: campanha se paga em contrato que dura, e
   * medir só o primeiro mês faria toda campanha parecer prejuízo.
   */
  retornoAnual: number | null;
}

export function kpisDaCampanha(campanha: Campanha, leads: Lead[]): KpiDaCampanha {
  const daCampanha = leads.filter((lead) => lead.campaign_id === campanha.id);
  const ganhos = daCampanha.filter((lead) => lead.stage === "ganho");
  const investido = campanha.spent > 0 ? campanha.spent : 0;
  const mrrGanho = ganhos.reduce((soma, lead) => soma + lead.monthly_value, 0);
  const entradaGanha = ganhos.reduce((soma, lead) => soma + entradaRecebida(lead), 0);
  const retorno = mrrGanho * 12 + entradaGanha;
  return {
    leads: daCampanha.length,
    ganhos: ganhos.length,
    investido,
    mrrGanho,
    entradaGanha,
    custoPorLead: daCampanha.length > 0 && investido > 0 ? investido / daCampanha.length : null,
    custoPorCliente: ganhos.length > 0 && investido > 0 ? investido / ganhos.length : null,
    retornoAnual: investido > 0 ? retorno / investido : null,
  };
}

/* ──────────────────────────── Saúde do funil ────────────────────────────── */

export interface ResumoDoFunil {
  abertos: number;
  valorEmJogo: number;
  ganhosNoMes: number;
  perdidosNoMes: number;
  taxaDeGanho: number | null;
  semProximoPasso: number;
  atrasados: number;
}

/**
 * O retrato do funil hoje.
 *
 * `valorEmJogo` soma mensalidade × 12 + entrada dos leads abertos: é o que
 * está em disputa no ano, e é a leitura que faz um lead de mensalidade
 * pequena e um projeto grande caberem na mesma conta.
 *
 * `semProximoPasso` e `atrasados` existem porque funil não morre de proposta
 * recusada — morre de lead esquecido. Os dois saem da AGENDA, não de um
 * campo de texto: compromisso com data é fato, anotação livre é intenção —
 * e a intenção nunca era atualizada quando o combinado mudava.
 */
export function resumoDoFunil(
  leads: Lead[],
  periodo: string,
  agoraIso: string,
  atividades: Atividade[] = [],
): ResumoDoFunil {
  const abertos = leads.filter((lead) => ESTAGIOS_ABERTOS.includes(lead.stage as EstagioId));
  const ganhos = leads.filter(
    (lead) => lead.stage === "ganho" && dentroDoMes(lead.closed_at, periodo),
  );
  const perdidos = leads.filter(
    (lead) => lead.stage === "perdido" && dentroDoMes(lead.closed_at, periodo),
  );
  const fechados = ganhos.length + perdidos.length;
  return {
    abertos: abertos.length,
    valorEmJogo: abertos.reduce(
      (soma, lead) => soma + lead.monthly_value * 12 + lead.one_off_value,
      0,
    ),
    ganhosNoMes: ganhos.length,
    perdidosNoMes: perdidos.length,
    taxaDeGanho: fechados > 0 ? ganhos.length / fechados : null,
    semProximoPasso: abertos.filter(
      (lead) => agendaDoLead(atividades, lead.id, agoraIso).abertas === 0,
    ).length,
    atrasados: abertos.filter(
      (lead) => agendaDoLead(atividades, lead.id, agoraIso).atrasadas > 0,
    ).length,
  };
}

export const dinheiro = (valor: number) =>
  valor.toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
    minimumFractionDigits: Number.isInteger(valor) ? 0 : 2,
    maximumFractionDigits: 2,
  });

/* ────────────────────────────── Atividades ──────────────────────────────── */

/**
 * O que um comercial faz entre uma coluna e outra.
 *
 * O lead tinha um único `next_action` em texto livre, e um comercial não tem
 * "um próximo passo": tem a ligação de terça, a reunião de quinta e a
 * proposta para sexta. Com um campo só, marcar a ligação como feita apagava
 * a reunião.
 */
export const TIPOS_DE_ATIVIDADE = [
  { id: "ligacao", label: "Ligação" },
  { id: "reuniao", label: "Reunião" },
  { id: "whatsapp", label: "WhatsApp" },
  { id: "email", label: "E-mail" },
  { id: "proposta", label: "Proposta" },
  { id: "tarefa", label: "Tarefa" },
] as const;

export const rotuloDaAtividade = (id: string) =>
  TIPOS_DE_ATIVIDADE.find((t) => t.id === id)?.label || id;

export interface Atividade {
  id: string;
  /**
   * Nulo quando o compromisso e proprio: reuniao de planejamento, bloco
   * para escrever proposta, almoco com quem ainda nao virou lead. Sem isto
   * a agenda do painel seria metade da verdade, e nao daria para confiar
   * nela para saber se o dia esta cheio.
   */
  lead_id: string | null;
  kind: string;
  title: string;
  due_at: string;
  done_at: string | null;
  owner_id: string | null;
  notes: string | null;
}

const COLUNAS_DA_ATIVIDADE = "id, lead_id, kind, title, due_at, done_at, owner_id, notes";

/**
 * Todas as atividades abertas, de todos os leads, mais as concluídas mais recentes: a agenda do comercial.
 *
 * Antes era uma leitura só, em ordem crescente com limite de 500: passando de 500 linhas (contando as
 * concluídas), vinham as MAIS ANTIGAS e as de hoje e do futuro sumiam da Agenda, do funil ("sem próximo passo")
 * e da ficha do lead. Agora as abertas vêm todas e as concluídas vêm das mais novas para trás.
 */
export async function listarAtividades(): Promise<Atividade[]> {
  const [abertas, feitas] = await Promise.all([
    supabase
      .from(tabelaDoCrm("commercial_activities") as "commercial_activities")
      .select(COLUNAS_DA_ATIVIDADE)
      .is("done_at", null)
      .order("due_at", { ascending: true })
      .limit(1000),
    supabase
      .from(tabelaDoCrm("commercial_activities") as "commercial_activities")
      .select(COLUNAS_DA_ATIVIDADE)
      .not("done_at", "is", null)
      .order("due_at", { ascending: false })
      .limit(500),
  ]);
  if (abertas.error) throw new ErroDeLeitura("as atividades", abertas.error);
  if (feitas.error) throw new ErroDeLeitura("as atividades", feitas.error);
  const todas = [...(abertas.data || []), ...(feitas.data || [])] as unknown as Atividade[];
  return todas.sort((a, b) => (a.due_at < b.due_at ? -1 : a.due_at > b.due_at ? 1 : 0));
}

export async function salvarAtividade(input: {
  id?: string;
  leadId?: string | null;
  kind: string;
  title: string;
  dueAt: string;
  ownerId?: string | null;
  notes?: string | null;
}): Promise<boolean> {
  const titulo = input.title.trim();
  if (titulo.length < 2 || !input.dueAt) return false;
  // Data invalida derruba a tela inteira: `new Date("2026-08-21T")` vira
  // Invalid Date, e toISOString() nele LANCA. Basta o campo de hora ficar
  // vazio para o formulario explodir em vez de recusar.
  const quando = new Date(input.dueAt);
  if (Number.isNaN(quando.getTime())) return false;
  const { data: sessao } = await supabase.auth.getUser();
  const corpo = {
    lead_id: input.leadId || null,
    kind: input.kind || "tarefa",
    title: titulo.slice(0, 200),
    due_at: quando.toISOString(),
    owner_id: input.ownerId || null,
    notes: input.notes?.trim() || null,
  };
  if (input.id) {
    const { error } = await supabase
      .from(tabelaDoCrm("commercial_activities") as "commercial_activities")
      .update(corpo as never)
      .eq("id", input.id);
    return !error;
  }
  const { error } = await supabase
    .from(tabelaDoCrm("commercial_activities") as "commercial_activities")
    .insert({ ...corpo, created_by: sessao?.user?.id || null } as never);
  return !error;
}

/**
 * Concluir e reabrir.
 *
 * Concluir também registra na história do lead: a atividade feita é o que
 * aconteceu de verdade, e é ela que responde "o que já foi tentado aqui"
 * quando alguém pega o lead na semana seguinte.
 */
export async function concluirAtividade(
  atividade: Atividade,
  concluir: boolean,
): Promise<boolean> {
  const { data: sessao } = await supabase.auth.getUser();
  const { error } = await supabase
    .from(tabelaDoCrm("commercial_activities") as "commercial_activities")
    .update({ done_at: concluir ? new Date().toISOString() : null } as never)
    .eq("id", atividade.id);
  if (error) return false;
  // So o compromisso ligado a um lead vira linha na historia dele; o
  // proprio nao tem onde ser registrado, nem precisa.
  if (concluir && atividade.lead_id) {
    await supabase.from(tabelaDoCrm("commercial_lead_events") as "commercial_lead_events").insert({
      lead_id: atividade.lead_id,
      kind: "atividade",
      note: `${rotuloDaAtividade(atividade.kind)}: ${atividade.title}`,
      created_by: sessao?.user?.id || null,
    } as never);
  }
  return true;
}

export async function apagarAtividade(id: string): Promise<boolean> {
  const { error } = await supabase.from(tabelaDoCrm("commercial_activities") as "commercial_activities").delete().eq("id", id);
  return !error;
}

export interface AgendaDoLead {
  proxima: Atividade | null;
  atrasadas: number;
  abertas: number;
}

/**
 * O estado da agenda de um lead, para o cartão do funil.
 *
 * Substitui o `next_action` de texto livre: a próxima atividade em aberto é
 * um fato com data, não uma anotação que ninguém atualiza.
 */
export function agendaDoLead(
  atividades: Atividade[],
  leadId: string,
  agoraIso: string,
): AgendaDoLead {
  const abertas = atividades
    .filter((a) => a.lead_id === leadId && !a.done_at)
    .sort((a, b) => a.due_at.localeCompare(b.due_at));
  return {
    proxima: abertas[0] || null,
    atrasadas: abertas.filter((a) => a.due_at < agoraIso).length,
    abertas: abertas.length,
  };
}

/* ─────────────────────────── Previsão de receita ────────────────────────── */

/**
 * A chance de fechar, por estágio.
 *
 * Números da casa, não de manual: servem para ordenar a previsão, e é por
 * isso que existem. Uma previsão que trata proposta enviada e primeiro
 * contato como a mesma coisa não é previsão — é soma.
 */
export const CHANCE_POR_ESTAGIO: Record<string, number> = {
  novo: 0.1,
  contato: 0.2,
  diagnostico: 0.4,
  proposta: 0.6,
  negociacao: 0.8,
  ganho: 1,
  perdido: 0,
};

/** O valor de um lead no primeiro ano: mensalidade × 12 + entrada. */
export const valorDoLead = (lead: Lead) => lead.monthly_value * 12 + lead.one_off_value;

export interface Previsao {
  /** Soma bruta do que tem data de fechamento no mês. */
  bruto: number;
  /** A mesma soma, cada lead pesado pela chance do estágio dele. */
  ponderado: number;
  /** Quantos leads entram na conta. */
  leads: number;
  /** Em aberto sem data prevista — o que a previsão NÃO consegue ver. */
  semData: number;
}

/**
 * Quanto deve entrar no mês, e o que a conta não enxerga.
 *
 * `semData` é tão importante quanto o número: previsão feita só sobre quem
 * tem data parece precisa e esconde metade do funil. Dizer quantos ficaram
 * de fora é o que impede a conta de virar promessa.
 */
export function previsaoDoMes(leads: Lead[], periodo: string): Previsao {
  const fim = proximoMes(periodo);
  const abertos = leads.filter((lead) =>
    ESTAGIOS_ABERTOS.includes(lead.stage as EstagioId),
  );
  const noMes = abertos.filter(
    (lead) =>
      lead.expected_close_date != null &&
      lead.expected_close_date >= periodo &&
      lead.expected_close_date < fim,
  );
  return {
    bruto: noMes.reduce((soma, lead) => soma + valorDoLead(lead), 0),
    ponderado: noMes.reduce(
      (soma, lead) => soma + valorDoLead(lead) * (CHANCE_POR_ESTAGIO[lead.stage] ?? 0),
      0,
    ),
    leads: noMes.length,
    semData: abertos.filter((lead) => !lead.expected_close_date).length,
  };
}

/* ─────────────────────── Empresas e contatos (o CRM) ────────────────────── */

/**
 * A ficha da empresa e a das pessoas dela.
 *
 * O negocio termina; a empresa e o contato ficam. E o que faz a segunda
 * conversa com a mesma empresa comecar de onde a primeira parou, em vez de
 * um cadastro novo do zero com o historico orfao no negocio antigo.
 */
export interface Empresa {
  id: string;
  name: string;
  segment: string | null;
  site: string | null;
  city: string | null;
  notes: string | null;
  client_id: string | null;
  owner_id: string | null;
  /** Ficha rica: o contexto mora em campo proprio, nao em "Notas". */
  instagram?: string | null;
  phone?: string | null;
  address?: string | null;
  cnpj?: string | null;
  size?: string | null;
}

/** Os campos de texto da ficha, na ordem em que a tela os mostra. */
export const CAMPOS_DA_EMPRESA = [
  { id: "segment", label: "Ramo", dica: "Ex.: odontologia, energia solar, escola" },
  { id: "city", label: "Cidade", dica: "Cidade e bairro" },
  { id: "site", label: "Site", dica: "https://…" },
  { id: "instagram", label: "Instagram", dica: "@perfil" },
  { id: "phone", label: "Telefone", dica: "Fixo ou WhatsApp comercial" },
  { id: "size", label: "Porte", dica: "Unidades, equipe, faturamento estimado" },
  { id: "cnpj", label: "CNPJ", dica: "Opcional" },
  { id: "address", label: "Endereço", dica: "Rua, número" },
] as const;
export type CampoDaEmpresa = (typeof CAMPOS_DA_EMPRESA)[number]["id"];

export interface Contato {
  id: string;
  organization_id: string | null;
  name: string;
  role: string | null;
  email: string | null;
  whatsapp: string | null;
  is_primary: boolean;
  notes: string | null;
}

export async function listarEmpresas(): Promise<Empresa[]> {
  const { data, error } = await supabase
    .from(tabelaDoCrm("commercial_organizations") as "commercial_organizations")
    .select("id, name, segment, site, city, notes, client_id, owner_id, instagram, phone, address, cnpj, size")
    .is("archived_at", null)
    .order("name");
  if (error) throw new ErroDeLeitura("as empresas", error);
  if (!data) return [];
  return data as unknown as Empresa[];
}

export async function listarContatos(): Promise<Contato[]> {
  const { data, error } = await supabase
    .from(tabelaDoCrm("commercial_contacts") as "commercial_contacts")
    .select("id, organization_id, name, role, email, whatsapp, is_primary, notes")
    .is("archived_at", null)
    .order("name");
  if (error) throw new ErroDeLeitura("os contatos", error);
  if (!data) return [];
  return data as unknown as Contato[];
}

export async function salvarEmpresa(
  empresa: Partial<Empresa> & { name: string },
): Promise<string | null> {
  const nome = empresa.name.trim();
  erroDoComercial = "";
  if (nome.length < 2) { erroDoComercial = "A empresa precisa de um nome."; return null; }
  const { data: sessao } = await supabase.auth.getUser();
  const limpo = (v: string | null | undefined) => v?.trim() || null;
  const corpo = {
    name: nome.slice(0, 160),
    segment: limpo(empresa.segment),
    site: limpo(empresa.site),
    city: limpo(empresa.city),
    notes: limpo(empresa.notes),
    client_id: empresa.client_id || null,
    owner_id: empresa.owner_id || null,
    instagram: limpo(empresa.instagram),
    phone: limpo(empresa.phone),
    address: limpo(empresa.address),
    cnpj: limpo(empresa.cnpj),
    size: limpo(empresa.size),
  };
  if (empresa.id) {
    // So o que foi mandado: editar o ramo nao apaga o cliente ligado nem o dono.
    const mandados = new Set(Object.keys(empresa));
    const parcial = Object.fromEntries(Object.entries(corpo).filter(([campo]) => mandados.has(campo)));
    const { data: linhas, error } = await supabase
      .from(tabelaDoCrm("commercial_organizations") as "commercial_organizations")
      .update(parcial as never)
      .eq("id", empresa.id)
      .select("id");
    if (error) { erroDoComercial = error.message; return null; }
    if (!linhas || linhas.length === 0) { erroDoComercial = "Sua conta não tem permissão para editar esta empresa."; return null; }
    return empresa.id;
  }
  // Mesmo nome = mesma ficha: criar de novo abriria duas historias para a mesma empresa.
  const { data: existente } = await supabase
    .from(tabelaDoCrm("commercial_organizations") as "commercial_organizations")
    .select("id")
    .ilike("name", nome.replace(/[%_]/g, ""))
    .is("archived_at", null)
    .limit(1);
  if (existente && existente.length > 0) {
    erroDoComercial = "Já existe uma ficha com este nome. Abra a ficha e edite.";
    return null;
  }
  const { data, error } = await supabase
    .from(tabelaDoCrm("commercial_organizations") as "commercial_organizations")
    .insert({ ...corpo, created_by: sessao?.user?.id || null } as never)
    .select("id")
    .single();
  if (error || !data) { erroDoComercial = error?.message || "O banco não confirmou a criação."; return null; }
  return String((data as Record<string, unknown>).id);
}

/**
 * Os dados da empresa editados de dentro do lead. A ficha nasce sozinha no
 * banco quando o lead tem "Empresa" preenchida; aqui so se completa o resto.
 */
export async function salvarDadosDaEmpresaDoLead(
  leadId: string,
  campos: Partial<Record<CampoDaEmpresa, string>>,
): Promise<boolean> {
  const preenchidos = Object.entries(campos).filter(([, v]) => typeof v === "string");
  if (preenchidos.length === 0) return true;
  erroDoComercial = "";
  const { data, error } = await supabase.from(tabelaDoCrm("commercial_leads") as "commercial_leads").select("organization_id").eq("id", leadId).maybeSingle();
  // Leitura que falhou nao e "lead sem ficha": devolver true dizia "salvo" sem gravar nada.
  if (error) { erroDoComercial = error.message; return false; }
  const linha = data as { organization_id?: string | null } | null;
  if (!linha?.organization_id) return true;
  // Sem `name`: a ficha da empresa tem nome proprio, e mandar o texto do lead
  // (ou "Empresa" quando vazio) renomeava a ficha a cada dado completado.
  const limpo = (v: string) => v.trim() || null;
  const { data: linhas, error: erroDaEmpresa } = await supabase
    .from(tabelaDoCrm("commercial_organizations") as "commercial_organizations")
    .update(Object.fromEntries(preenchidos.map(([campo, v]) => [campo, limpo(String(v))])) as never)
    .eq("id", linha.organization_id)
    .select("id");
  if (erroDaEmpresa) { erroDoComercial = erroDaEmpresa.message; return false; }
  if (!linhas || linhas.length === 0) { erroDoComercial = "Sua conta não tem permissão para editar esta empresa."; return false; }
  return true;
}

/**
 * Apagar de verdade. Arquivar tira do quadro e guarda a historia; apagar some
 * com o lead, as atividades e a historia dele (cascata do banco). A ficha da
 * empresa fica: outra conversa com ela pode existir.
 */
export async function apagarLead(id: string): Promise<boolean> {
  erroDoComercial = "";
  const { data, error } = await supabase.from(tabelaDoCrm("commercial_leads") as "commercial_leads").delete().eq("id", id).select("id");
  if (error) { erroDoComercial = error.message; return false; }
  if (!data || data.length === 0) { erroDoComercial = "Sua conta não tem permissão para apagar este lead."; return false; }
  return true;
}

export async function salvarContato(
  contato: Partial<Contato> & { name: string },
): Promise<string | null> {
  const nome = contato.name.trim();
  if (nome.length < 2) return null;
  const { data: sessao } = await supabase.auth.getUser();
  const corpo = {
    organization_id: contato.organization_id || null,
    name: nome.slice(0, 160),
    role: contato.role?.trim() || null,
    email: contato.email?.trim() || null,
    whatsapp: contato.whatsapp?.trim() || null,
    is_primary: contato.is_primary === true,
    notes: contato.notes?.trim() || null,
  };
  if (contato.id) {
    const { error } = await supabase
      .from(tabelaDoCrm("commercial_contacts") as "commercial_contacts")
      .update(corpo as never)
      .eq("id", contato.id);
    return error ? null : contato.id;
  }
  const { data, error } = await supabase
    .from(tabelaDoCrm("commercial_contacts") as "commercial_contacts")
    .insert({ ...corpo, created_by: sessao?.user?.id || null } as never)
    .select("id")
    .single();
  if (error || !data) return null;
  return String((data as Record<string, unknown>).id);
}

export async function arquivarEmpresa(id: string): Promise<boolean> {
  const { error } = await supabase
    .from(tabelaDoCrm("commercial_organizations") as "commercial_organizations")
    .update({ archived_at: new Date().toISOString() } as never)
    .eq("id", id);
  return !error;
}

export interface FichaDaEmpresa {
  empresa: Empresa;
  contatos: Contato[];
  negocios: Lead[];
  /** Fechado alguma vez, some do funil mas continua na historia da empresa. */
  ganhos: number;
  perdidos: number;
  abertos: number;
  /** Quanto essa empresa ja rendeu em mensalidade nova, somando os ganhos. */
  mrrGanho: number;
}

/**
 * Tudo o que se sabe de uma empresa, junto.
 *
 * E a tela que a planilha nunca teve: quantas vezes a casa conversou com
 * aquela empresa, quem sao as pessoas, o que fechou e o que nao fechou.
 */
export function fichaDaEmpresa(
  empresa: Empresa,
  contatos: Contato[],
  leads: Lead[],
): FichaDaEmpresa {
  const negocios = leads.filter((lead) => lead.organization_id === empresa.id);
  const ganhos = negocios.filter((lead) => lead.stage === "ganho");
  return {
    empresa,
    contatos: contatos
      .filter((c) => c.organization_id === empresa.id)
      .sort((a, b) => Number(b.is_primary) - Number(a.is_primary)),
    negocios,
    ganhos: ganhos.length,
    perdidos: negocios.filter((lead) => lead.stage === "perdido").length,
    abertos: negocios.filter((lead) =>
      ESTAGIOS_ABERTOS.includes(lead.stage as EstagioId),
    ).length,
    mrrGanho: ganhos.reduce((soma, lead) => soma + lead.monthly_value, 0),
  };
}

/**
 * Resultado mês a mês do Financeiro (16/11/2026): o que entrou, o que saiu, o lucro e o caixa no fim de
 * cada mês, até o mês escolhido. Mesmas réguas do "Entrou no mês" e do "Saldo em caixa".
 */
export async function historicoDoCaixa(periodo: string, quantos = 12): Promise<Historico> {
  type Consulta = PromiseLike<{ data: unknown; error: { message: string } | null }>;
  const semTipo = supabase as unknown as { from: (t: string) => { select: (c: string) => { eq: (c: string, v: string) => Consulta } } };
  const [ajuste, cobrancas, parcelas, despesas, produto] = await Promise.all([
    supabase.from("financial_settings").select("opening_balance").eq("settings_key", "default").maybeSingle(),
    supabase.from("billing").select("amount, paid_amount, status, type, currency, paid_date, due_date").in("status", ["paid", "partial"]),
    supabase.from("payment_installments").select("amount, paid_amount, status, paid_date, due_date").in("status", ["paid", "partial"]),
    supabase.from("expenses").select("amount, category, paid_date, due_date").eq("status", "paid"),
    semTipo.from("produto_cobrancas").select("valor, valor_liquido, pago_em").eq("estado", "paga"),
  ]);
  const erro = ajuste.error || cobrancas.error || parcelas.error || despesas.error || produto.error;
  if (erro) throw new ErroDeLeitura("o histórico do Financeiro", erro);

  type ComData = LinhaRecebida & { paid_date?: string | null; due_date?: string | null };
  const entradas: Movimento[] = [];
  const entradasDoCaixa: Movimento[] = [];
  for (const c of (cobrancas.data || []) as ComData[]) {
    if (c.type === "ads_recharge" || c.currency === "USD") continue;
    const m = { dia: String(c.paid_date || c.due_date || ""), valor: recebidoDe(c) };
    entradas.push(m);
    entradasDoCaixa.push(m);
  }
  for (const p of (parcelas.data || []) as ComData[]) {
    const m = { dia: String(p.paid_date || p.due_date || ""), valor: recebidoDe(p) };
    entradas.push(m);
    entradasDoCaixa.push(m);
  }
  for (const c of (produto.data || []) as Array<{ valor: unknown; valor_liquido: unknown; pago_em: string | null }>) {
    const dia = diaEmSaoPaulo(c.pago_em) || "";
    entradas.push({ dia, valor: numero(c.valor) });
    entradasDoCaixa.push({ dia, valor: numero(c.valor_liquido ?? c.valor) });
  }
  const saidas: Movimento[] = [];
  for (const d of (despesas.data || []) as Array<{ amount: unknown; category: unknown; paid_date: string | null; due_date: string | null }>) {
    if (ehAporteDeInvestidor(d.category)) continue;
    saidas.push({ dia: String(d.paid_date || d.due_date || ""), valor: numero(d.amount) });
  }
  const abertura = numero((ajuste.data as { opening_balance?: unknown } | null)?.opening_balance);
  const saldoHoje = abertura + entradasDoCaixa.reduce((s, m) => s + m.valor, 0) - saidas.reduce((s, m) => s + m.valor, 0);
  return montarHistorico({ entradas, entradasDoCaixa, saidas, saldoHoje, ate: periodo.slice(0, 7), quantos });
}
