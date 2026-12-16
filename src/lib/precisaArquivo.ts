/**
 * "Precisa de você": arquivamento por ocorrência (16/12/2026).
 *
 * Arquivar só tira uma ocorrência da lista de quem é admin. NÃO resolve, NÃO
 * aprova, NÃO muda status de nada na origem. Cada lista ("hoje" e "esteira")
 * arquiva de forma independente. As RPCs (precisa_arquivar, precisa_restaurar,
 * precisa_arquivados) exigem admin e motivo; data e autor vêm do servidor e a
 * trilha (precisa_arquivo_eventos) é somente inserção.
 *
 * Identidade estável por ocorrência: um pedido novo nasce com chave nova e
 * aparece mesmo que um anterior da mesma origem esteja arquivado. Pedido sem
 * chave estável (índice de fallback, id literal, vínculo sem data) nunca é
 * arquivável e nunca é escondido.
 *
 * Sem a migration 20261216121000 no banco, a leitura volta "indisponível": a
 * lista fica exatamente como antes e os botões não aparecem.
 */
import type { PedidoDoDia } from "@/lib/resumoDoDia";
import type { PedidoDoDono } from "@/lib/esteiraLinha/precisaDeVoce";

export type ListaDoPrecisa = "hoje" | "esteira";
export const MOTIVO_MINIMO = 3;
export const MOTIVO_MAXIMO = 500;

/** O mesmo formato que o banco aceita (check da tabela e da RPC). */
const CHAVE_VALIDA = /^[a-z_]+:[A-Za-z0-9:@._-]+$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const chaveAceita = (c: string): string | null => (c.length >= 3 && c.length <= 300 && CHAVE_VALIDA.test(c) ? c : null);

/** Instante da ocorrência em ms (estável e só com caracteres seguros); null se não der para ler. */
function marcaDoMomento(quando: string | null | undefined): string | null {
  if (!quando) return null;
  const ms = Date.parse(quando);
  return Number.isFinite(ms) ? String(ms) : null;
}

/**
 * Tela Hoje (resumo_do_dia + decisões das mensagens). Só tipos cuja linha de
 * origem é uma ocorrência própria e com id UUID real:
 *   aprovacao/mensagem -> operator_approvals.id (ou mensagem automática), acesso
 *   -> pedidos_de_acesso.id, anuncio -> ads_rotina_acoes.id.
 * Vínculo fica de fora: o mesmo operator_task_links.id volta a pedir decisão e o
 * resumo não traz a data da ocorrência. "outro", fallback "p3" e ids literais
 * (ex.: "modelo-lembrete-aprovacao") também ficam de fora.
 */
const TIPOS_DO_DIA_ARQUIVAVEIS = new Set(["aprovacao", "mensagem", "acesso", "anuncio"]);

export function chaveDoPedidoDoDia(p: Pick<PedidoDoDia, "tipo" | "chave">): string | null {
  if (!TIPOS_DO_DIA_ARQUIVAVEIS.has(p.tipo)) return null;
  const id = String(p.chave ?? "").trim();
  if (!UUID.test(id)) return null;
  return chaveAceita(`${p.tipo}:${id.toLowerCase()}`);
}

/**
 * Caixa da Esteira. aprovacao:<id> e anuncio:<id> já são uma ocorrência por
 * linha. vinculo:<id> e rejeicao:<peça> se repetem na mesma chave, então
 * levam o instante da ocorrência (updated_at do vínculo, última rejeição da
 * peça): nova rejeição ou novo pedido do agente = chave nova = volta à lista.
 */
export function chaveDoPedidoDoDono(p: Pick<PedidoDoDono, "chave" | "quando">): string | null {
  const chave = String(p.chave ?? "").trim();
  const m = /^(aprovacao|anuncio|vinculo|rejeicao):(.+)$/.exec(chave);
  if (!m || !m[2].trim()) return null;
  if (m[1] === "aprovacao" || m[1] === "anuncio") return chaveAceita(chave);
  const marca = marcaDoMomento(p.quando);
  return marca ? chaveAceita(`${chave}@${marca}`) : null;
}

export type Arquivado = { chave: string; arquivadoEm: string; motivo: string | null; autor: string | null };
export type LeituraDoArquivo = { disponivel: boolean; itens: Arquivado[] };

export function motivoValido(motivo: string | null | undefined): boolean {
  const t = (motivo ?? "").trim();
  return t.length >= MOTIVO_MINIMO && t.length <= MOTIVO_MAXIMO;
}

/** A migration ainda não está no banco (função ou tabela inexistente)? */
export function arquivoDoPrecisaAusente(error: { code?: string | null; message?: string | null } | null | undefined): boolean {
  if (!error) return false;
  const code = String(error.code ?? "");
  if (["42P01", "42883", "PGRST202", "PGRST205"].includes(code)) return true;
  const msg = String(error.message ?? "").toLowerCase();
  return /(precisa_arquiv)/.test(msg) && /(does not exist|could not find|schema cache|não existe)/.test(msg);
}

type Resposta = { data: unknown; error: { message: string; code?: string } | null };
export type ClienteRpc = { rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<Resposta> };

/**
 * Lê as ocorrências arquivadas da lista. Qualquer falha (migration ausente,
 * rede, permissão) devolve "indisponível": nada é escondido e as ações somem.
 */
export async function lerArquivados(cliente: ClienteRpc, lista: ListaDoPrecisa): Promise<LeituraDoArquivo> {
  try {
    const { data, error } = await cliente.rpc("precisa_arquivados", { _lista: lista });
    if (error || !Array.isArray(data)) return { disponivel: false, itens: [] };
    const itens: Arquivado[] = [];
    for (const linha of data as Array<Record<string, unknown>>) {
      const chave = typeof linha?.chave === "string" ? linha.chave : "";
      const em = typeof linha?.archived_at === "string" ? linha.archived_at : "";
      if (!chave || !em) continue;
      itens.push({ chave, arquivadoEm: em, motivo: typeof linha.reason === "string" ? linha.reason : null, autor: typeof linha.actor === "string" ? linha.actor : null });
    }
    return { disponivel: true, itens };
  } catch {
    return { disponivel: false, itens: [] };
  }
}

async function registrar(cliente: ClienteRpc, fn: "precisa_arquivar" | "precisa_restaurar", lista: ListaDoPrecisa, chave: string, motivo: string) {
  if (!chaveAceita(chave)) throw new Error("Este item não tem identidade estável e não pode ser arquivado.");
  if (!motivoValido(motivo)) throw new Error(`Informe o motivo (de ${MOTIVO_MINIMO} a ${MOTIVO_MAXIMO} caracteres).`);
  const { data, error } = await cliente.rpc(fn, { _lista: lista, _chave: chave, _reason: motivo.trim() });
  if (error) {
    if (arquivoDoPrecisaAusente(error)) throw new Error("O arquivamento ainda não está disponível neste banco.");
    throw new Error(error.message);
  }
  return data;
}

export const arquivarPedido = (c: ClienteRpc, lista: ListaDoPrecisa, chave: string, motivo: string) => registrar(c, "precisa_arquivar", lista, chave, motivo);
export const restaurarPedido = (c: ClienteRpc, lista: ListaDoPrecisa, chave: string, motivo: string) => registrar(c, "precisa_restaurar", lista, chave, motivo);

export type Separacao<T> = { visiveis: T[]; arquivados: Array<{ pedido: T; chave: string; info: Arquivado }> };

/**
 * Separa a lista em visíveis e arquivados. Só sai da lista o pedido cuja chave
 * de ocorrência está arquivada agora; sem chave estável ou com o arquivo
 * indisponível, tudo continua visível, na mesma ordem.
 */
export function separarArquivados<T>(pedidos: T[], chaveDe: (p: T) => string | null, leitura: LeituraDoArquivo | null | undefined): Separacao<T> {
  if (!leitura?.disponivel || leitura.itens.length === 0) return { visiveis: pedidos, arquivados: [] };
  const mapa = new Map(leitura.itens.map((i) => [i.chave, i]));
  const visiveis: T[] = [];
  const arquivados: Separacao<T>["arquivados"] = [];
  for (const p of pedidos) {
    const chave = chaveDe(p);
    const info = chave ? mapa.get(chave) : undefined;
    if (chave && info) arquivados.push({ pedido: p, chave, info });
    else visiveis.push(p);
  }
  return { visiveis, arquivados };
}

export function quandoArquivado(iso: string): string {
  const d = new Date(iso);
  return Number.isFinite(d.getTime()) ? d.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "";
}
