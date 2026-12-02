/**
 * Projeção do rascunho editorial privado na grade da equipe.
 * Os campos ficam em editorial_post_internal (migração 20261202170302).
 * Rascunhos desatualizados ficam fora da grade. A data confirmada tem prioridade.
 */

/** O que a linha de editorial_post_internal traz do rascunho. */
export interface RascunhoLido {
  rascunho_titulo?: string | null;
  rascunho_legenda?: string | null;
  rascunho_planejado_em?: string | null;
  rascunho_versao?: number | null;
  rascunho_post_versao?: number | null;
}

/** Estado do arquivo que importa (o mesmo de file_is_editable). */
export interface ArquivoDoRascunho {
  parent_file_id?: string | null;
  archived_at?: string | null;
  visibility?: string | null;
  agency_approval_status?: string | null;
  approval_status?: string | null;
  locked_at?: string | null;
}

export interface FatosDoPost {
  production_status: string | null;
  archived_at?: string | null;
  /** editorial_posts.version atual. */
  version: number | null;
  /** O arquivo principal (a raiz). null = não lido ou não existe. */
  arquivo: ArquivoDoRascunho | null;
  /** Cards do carrossel (filhos da raiz), quando lidos. */
  cards?: readonly ArquivoDoRascunho[];
  /** Status de TODAS as publicações do post (qualquer plataforma). */
  publicacoes: readonly string[];
  /** Trabalho do Estúdio ligado ao post, se houver. */
  trabalho?: { entrega_status?: string | null; aprovado_em?: string | null } | null;
}

const interno = (f: ArquivoDoRascunho) =>
  !f.locked_at && f.visibility === 'internal' &&
  (f.agency_approval_status || 'not_requested') === 'not_requested' &&
  (f.approval_status || 'none') === 'none';

/**
 * Por que o post está fechado para o rascunho (a mesma lista da RPC
 * editar_rascunho_editorial). null = aberto. A RPC é quem decide na escrita;
 * aqui é a mesma regra para a simulação e para a projeção.
 */
export function motivoDoFechamento(r: RascunhoLido | null, p: FatosDoPost): string | null {
  if (p.archived_at || !['draft', 'production', 'ready'].includes(String(p.production_status))) {
    return 'Conteúdo indisponível (arquivado ou cancelado).';
  }
  if (!r) return 'Conteúdo sem registro interno. Abra e salve o post na Agenda antes.';
  if (!p.arquivo) return 'Este conteúdo ainda não tem arquivo principal disponível. O rascunho privado só vale para post com imagem interna.';
  if (p.arquivo.parent_file_id || p.arquivo.archived_at) return 'O arquivo principal deste conteúdo não está disponível.';
  if (!interno(p.arquivo)) {
    return 'A imagem deste conteúdo já saiu do interno (revisão da agência, cliente ou travada). O rascunho privado não vale mais.';
  }
  if ((p.cards ?? []).some((c) => !interno(c))) return 'Um card deste carrossel já saiu do interno. O rascunho privado não vale mais.';
  if (p.publicacoes.some((s) => s !== 'cancelled')) {
    return 'Este conteúdo já tem publicação (planejada, agendada ou publicada). A data e a legenda valem pela publicação: use a Agenda.';
  }
  if (p.trabalho && (p.trabalho.entrega_status || p.trabalho.aprovado_em)) {
    return 'O trabalho do Estúdio deste conteúdo já foi encaminhado. Siga pela Mesa.';
  }
  return null;
}

const temAlgo = (r: RascunhoLido) =>
  !!(r.rascunho_titulo && r.rascunho_titulo.trim()) || !!(r.rascunho_legenda && r.rascunho_legenda.trim()) || !!r.rascunho_planejado_em;

/**
 * O rascunho vale para mostrar? Só se existe, o post segue aberto (motivoDoFechamento)
 * e o post não mudou desde a última edição do rascunho (rascunho_post_versao = version).
 */
export function rascunhoVigente(r: RascunhoLido | null | undefined, p: FatosDoPost): boolean {
  if (!r || !temAlgo(r)) return false;
  if (motivoDoFechamento(r, p) !== null) return false;
  return r.rascunho_post_versao != null && p.version != null && r.rascunho_post_versao === p.version;
}

export interface BaseDaGrade {
  titulo: string;
  legenda: string;
  /** Data real: publicação agendada ou data do Estúdio. null = sem data. */
  data: string | null;
  data_confirmada: boolean;
}

export interface ProjecaoDaGrade extends BaseDaGrade {
  /** O que veio do rascunho privado nesta projeção. null = nada. */
  rascunho: { titulo: boolean; legenda: boolean; data: boolean; versao: number } | null;
}

/**
 * Projeta o rascunho por cima do item da grade. Rascunho não vigente devolve a
 * base intacta. Título e legenda do rascunho substituem os do post; a data do
 * rascunho só entra quando NÃO há data real, e nunca conta como confirmada.
 */
export function projetarRascunho(base: BaseDaGrade, r: RascunhoLido | null | undefined, p: FatosDoPost): ProjecaoDaGrade {
  if (!r || !rascunhoVigente(r, p)) return { ...base, rascunho: null };
  const titulo = (r.rascunho_titulo || '').trim();
  const legenda = (r.rascunho_legenda || '').trim();
  const usaData = !base.data && !!r.rascunho_planejado_em;
  return {
    titulo: titulo || base.titulo,
    legenda: legenda || base.legenda,
    data: usaData ? String(r.rascunho_planejado_em) : base.data,
    data_confirmada: base.data_confirmada,
    rascunho: { titulo: !!titulo, legenda: !!legenda, data: usaData, versao: Number(r.rascunho_versao || 0) },
  };
}
