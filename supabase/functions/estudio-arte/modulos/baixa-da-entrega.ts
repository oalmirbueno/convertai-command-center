/**
 * A ação de baixa da entrega reprovada (estudio-arte). Separada do _shared para respeitar o limite de
 * tamanho da suíte do MCP; as regras puras de leitura seguem em _shared/arquivo-da-reprovacao.ts.
 */
import { estadoDoArquivo, rodadaDe, type EstadoDoArquivo, type MarcadorDaBaixa } from "../../_shared/arquivo-da-reprovacao.ts";

/** O que a ação lê do trabalho antes de chamar a função SQL. */
export interface TrabalhoParaBaixa {
  id: string;
  client_id: string;
  task_id?: string | null;
  post_id?: string | null;
  tipo?: string | null;
  origem?: string | null;
  entrega_status?: string | null;
  entrega_rodada?: number | null;
  arte_rapida_arquivada_em?: string | null;
}

/** Resposta da função SQL estudio_arquivar_entrega_reprovada. */
export interface RespostaDaBaixa {
  ok: boolean;
  codigo?: string;
  mensagem?: string;
  mudou?: boolean;
  ja_estava?: boolean;
  trabalho_id?: string;
  client_id?: string;
  task_id?: string | null;
  post_id?: string | null;
  entrega_status?: string | null;
  entrega_rodada?: number | null;
  rodada?: number;
  arte_rapida_arquivada_em?: string | null;
  marcador?: MarcadorDaBaixa | null;
}

export class ErroDoArquivo extends Error {
  status: number;
  codigo: string;
  constructor(status: number, codigo: string, mensagem: string) {
    super(mensagem);
    this.status = status;
    this.codigo = codigo;
  }
}

/** Status HTTP de cada recusa da função SQL. */
const STATUS_DA_RECUSA: Record<string, number> = {
  trabalho_inexistente: 404,
  anuncio: 409,
  laboratorio: 409,
  nao_reprovado: 409,
  rodada_mudou: 409,
  arquivo_da_arte_rapida: 409,
  cliente_diferente: 409,
};

export interface EntradaDaBaixa {
  trabalho_id: string;
  /** O cliente que a tela tem aberto. Se vier e não bater, recusa sem gravar. */
  client_id?: string | null;
  /** A rodada que a tela viu. Sem ela (chamada por id, da infraestrutura), vale a rodada lida agora. */
  rodada_esperada?: number | null;
  desfazer?: boolean;
  motivo?: string | null;
  /** Quem pediu (auth.uid() conferido pela estudio-arte). */
  por: string;
}

export interface DependenciasDaBaixa {
  /** Lê o trabalho por id (404 se não existe) e confere o acesso de quem chama ao cliente dele. */
  lerComAcesso: (id: string) => Promise<TrabalhoParaBaixa>;
  /** Chama a função SQL (service_role). Lança em erro de banco. */
  chamarFuncao: (args: {
    p_trabalho_id: string;
    p_client_id: string;
    p_rodada: number;
    p_ator: string;
    p_desfazer: boolean;
    p_motivo: string | null;
  }) => Promise<RespostaDaBaixa>;
  /** Trilha (mcp_audit_log). Falha na trilha não derruba a ação. */
  auditar?: (r: { trabalho: TrabalhoParaBaixa; desfazer: boolean; mudou: boolean; ok: boolean; codigo?: string; rodada: number }) => Promise<void>;
}

export interface ResultadoDaBaixa {
  /** Campos do trabalho para o cache da tela (nenhum outro campo do trabalho muda). */
  trabalho: {
    id: string;
    client_id: string;
    task_id: string | null;
    post_id: string | null;
    entrega_status: string | null;
    entrega_rodada: number | null;
    arquivo_da_entrega: MarcadorDaBaixa | null;
  };
  arquivado: boolean;
  ja_estava: boolean;
  estado: EstadoDoArquivo;
}

/** Recusas que dá para decidir antes de chamar o banco (a função SQL confere tudo de novo sob lock). */
export function recusaDaBaixa(t: TrabalhoParaBaixa, desfazer: boolean): { codigo: string; mensagem: string } | null {
  if (t.tipo && t.tipo !== "social") return { codigo: "anuncio", mensagem: "Criativo de anúncio segue pela Mesa Ads; não recebe baixa por aqui." };
  if (t.origem && t.origem !== "mesa") return { codigo: "laboratorio", mensagem: "Trabalho do Laboratório não passa por aprovação." };
  if (!desfazer && t.entrega_status !== "reprovado") {
    return { codigo: "nao_reprovado", mensagem: "Só a entrega reprovada recebe baixa. Atualize a tela: a situação pode ter mudado." };
  }
  return null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A ação inteira: valida, confere acesso, chama a função transacional e audita. */
export async function darBaixaNaEntrega(deps: DependenciasDaBaixa, entrada: EntradaDaBaixa): Promise<ResultadoDaBaixa> {
  const desfazer = entrada.desfazer === true;
  if (!UUID.test(String(entrada.trabalho_id || ""))) throw new ErroDoArquivo(400, "trabalho_invalido", "Trabalho inválido.");
  if (entrada.client_id && !UUID.test(entrada.client_id)) throw new ErroDoArquivo(400, "cliente_invalido", "Cliente inválido.");
  const t = await deps.lerComAcesso(entrada.trabalho_id);
  const rodada = entrada.rodada_esperada == null ? rodadaDe(t.entrega_rodada) : Number(entrada.rodada_esperada);
  if (!Number.isInteger(rodada) || rodada < 1) throw new ErroDoArquivo(400, "rodada_invalida", "Rodada inválida.");

  const falhar = async (codigo: string, mensagem: string, status = STATUS_DA_RECUSA[codigo] ?? 409): Promise<never> => {
    await deps.auditar?.({ trabalho: t, desfazer, mudou: false, ok: false, codigo, rodada }).catch(() => undefined);
    throw new ErroDoArquivo(status, codigo, mensagem);
  };

  // O cliente da sessão precisa ser o do trabalho (a tela nunca dá baixa em peça de outro cliente).
  if (entrada.client_id && entrada.client_id !== t.client_id) {
    return await falhar("cliente_diferente", "Esta peça não é do cliente aberto. Atualize a tela.");
  }
  const recusa = recusaDaBaixa(t, desfazer);
  if (recusa) return await falhar(recusa.codigo, recusa.mensagem);

  const r = await deps.chamarFuncao({
    p_trabalho_id: t.id,
    p_client_id: t.client_id,
    p_rodada: rodada,
    p_ator: entrada.por,
    p_desfazer: desfazer,
    p_motivo: entrada.motivo ? String(entrada.motivo).trim().slice(0, 500) || null : null,
  });
  if (!r || r.ok !== true) {
    const codigo = (r && r.codigo) || "baixa_recusada";
    return await falhar(codigo, (r && r.mensagem) || "A baixa não foi aceita. Atualize e tente de novo.");
  }

  const trabalho = {
    id: t.id,
    client_id: t.client_id,
    task_id: r.task_id ?? t.task_id ?? null,
    post_id: r.post_id ?? t.post_id ?? null,
    entrega_status: r.entrega_status ?? t.entrega_status ?? null,
    entrega_rodada: r.entrega_rodada ?? t.entrega_rodada ?? null,
    arquivo_da_entrega: r.marcador ? { ...r.marcador, rodada: rodadaDe(r.marcador.rodada) } : null,
  };
  const estado = estadoDoArquivo({ ...trabalho, arte_rapida_arquivada_em: r.arte_rapida_arquivada_em ?? t.arte_rapida_arquivada_em ?? null });
  await deps.auditar?.({ trabalho: t, desfazer, mudou: r.mudou === true, ok: true, rodada }).catch(() => undefined);
  return { trabalho, arquivado: estado.arquivado, ja_estava: r.ja_estava === true, estado };
}
