import { normalizarVideoDaPauta, type DirecaoDeVideoDaPauta } from "../../../supabase/functions/_shared/video-da-pauta";
import { incluirPautasPlanejadas, type PropostaNaEsteira } from "./pautasPlanejadas";
import { FORMATOS_DE_VIDEO_NO_ESTUDIO, type ModoDaPauta } from "./modoDaPauta";
import { useCallback } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { somarMeses } from "@/lib/mesa/api";
import { filtrarPorMarca, projetosDaMarca } from "@/lib/mesa/marcas";
import { useMarcaDaMesa } from "./MesaContexto";
import type { BlocoTexto, LayoutLamina } from "@/lib/mesa/layout";
import { mediaKindFromFile } from "@/lib/fileUrls";
import { ordenarLaminasDoCarrossel } from "@/components/shared/CarouselSlider";
import { laminasLongasDoRoteiro } from "../../../supabase/functions/estudio-arte/modulos/limite-do-miolo";
import { ganchoDaDescricao, momentoDoGancho, type MomentoDoGancho } from "./momentoDoGancho";
import type { MidiaDaPeca } from "../../../supabase/functions/agente-calendario/modulos/midia-da-peca-regras";
import { normalizarVideoPronto, type VideoProntoDaPeca } from "../../../supabase/functions/agente-calendario/modulos/roteiro-de-video";
import type { MarcadorDaBaixa } from "../../../supabase/functions/_shared/arquivo-da-reprovacao";
import { comBaixasDoEstudio } from "./baixaDoEstudio";

/** Item editorial da agenda (tarefa com entrega de arte) e o trabalho do estúdio dele. */
export interface ItemDoMes {
  planejamento?: { proposta_id: string; tema_id: string };
  id: string;
  title: string;
  due_date: string | null;
  delivery_type: string;
  status: string;
  project_id: string;
  modo_estudio?: ModoDaPauta;
  video?: DirecaoDeVideoDaPauta;
  /** 23/10: a mídia pensada pelo nicho (fotos do Workspace, referência livre, roteiro com gancho). */
  midia?: MidiaDaPeca | null;
  /** 17/10: conteúdo nascido de um hype ou de um assunto em alta no nicho (o foguinho na esteira). */
  momento?: MomentoDoGancho | null;
  /** 24/10: o caminho do vídeo escolhido na preparação (gravar com roteiro ou gerar com IA); a peça abre nele. */
  caminho_video?: "gravar" | "ia" | null;
  /** 24/10: o vídeo pronto da peça de vídeo (enviado ou escolhido no Workspace): a peça fica Pronta. */
  video_pronto?: VideoProntoDaPeca | null;
  /** O gancho inteiro ("Hype: título"), para o title do foguinho. */
  gancho?: string | null;
}

export interface Verificacao {
  pendente?: boolean;
  texto_lido?: string | null;
  ortografia_ok?: boolean | null;
  faltando?: string[];
  sobrando?: string[];
  logo_presente?: boolean | null;
  logo_ok?: boolean | null;
  identidade?: number | { score?: number; nota?: number | null; escala_max?: number; nivel?: string | null; motivo?: string } | { erro: string } | null;
  erro?: string;
  conferido_em?: string;
  /** Decisão da autocorreção gravada pela conferência (estudio-arte/autocorrecao.ts). */
  autocorrecao?: { precisa: boolean; motivos: string[]; instrucao: string | null } | null;
}

export interface CardGerado {
  ordem: number;
  versao: number;
  storage_path: string;
  origem?: "gerar" | "ajuste";
  instrucao?: string | null;
  verificacao?: Verificacao | null;
  /** Versão feita pela autocorreção (corrigir_card): a rodada e os motivos. */
  autocorrecao?: { rodada: number; motivos: string[]; pedido_da_equipe?: boolean } | null;
  criado_em?: string;
  /** Como a versão nasceu (estudio-arte): normal, foto_real, foto_composta, panorama, continuo ou replicar_referencia. */
  modo?: string;
  /** Layout editável composto com texto e fotos reais, sem geração de imagem. */
  template_profile?: import("../../../supabase/functions/estudio-arte/modulos/template-profile").TemplateProfile;
  /** Replicar referência com foto: a foto do cliente foi recomposta pelo gerador (a tela pede para conferir o rosto). */
  foto_recomposta?: boolean;
  /** Referências anexadas nesta versão (ids; "g:" = banco da agência). */
  referencias?: string[];
  /** Fidelidade à referência usada no modo replicar (frente E): identica, proxima, inspirada ou criativa. */
  fidelidade_referencia?: string;
  /** O que a capa variou em relação às anteriores (frente E): pose, câmera, texto, elemento, destaque. */
  variedade?: Record<string, string> | null;
  /** Quadro da referência prancha usado nesta versão (frente E). */
  prancha?: { referencia_id: string; tipo: string | null; quadro: number; papel: string }[] | null;
}

export interface CardDaDirecao {
  ordem: number;
  funcao?: string;
  texto_exato?: string;
  composicao?: string;
  ilustracao?: string;
  prompt_imagem?: string;
  /** Direção estruturada (diretor ou roteiro): texto por papel e layout da lâmina. */
  blocos?: BlocoTexto[];
  layout?: LayoutLamina;
  evitar?: string;
  /** Fotos reais do acervo (cliente_imagens) usadas como base desta lâmina. */
  imagens_ids?: string[];
  /** Referências só desta lâmina: sobrepõem as do conjunto ("g:" = banco da agência). */
  referencias_ids?: string[];
  /** Descrição da imagem da lâmina anterior (carrossel contínuo). */
  imagem_anterior?: string;
  /** Fotos reais trazidas pela equipe para compor a lâmina (contrato V5): até 1 fundo e 2 elementos. */
  fotos_livres?: FotoLivre[];
  /** Elementos reais já obtidos pelo preparo, preservados também no Profile. */
  vitrine_de_logos?: Array<{ caminho: string; nome: string }>;
  vitrine_tipo?: string;
  /** Biblioteca complementar escolhida no Diretor: não entra no gerador de imagem automaticamente. */
  fontes_reais?: Array<{ caminho: string; nome: string; fonte_url: string; licenca: string; autor: string | null; tipo: "imagem" | "logo" }>;
  /** Fidelidade à referência só desta lâmina (frente E); sem ela, o padrão do trabalho. */
  fidelidade_referencia?: string;
  /** Frente RO: uso da foto do acervo (imagens_ids). "rosto" = só a identidade, cena nova; sem o campo, exata. */
  uso_do_acervo?: "exata" | "rosto";
  /** Quem escolheu o uso da foto do acervo. */
  uso_do_acervo_por?: "equipe" | "jev" | "regra";
}

/** Foto real composta na lâmina: fica como é; o design e o texto vêm em volta ou por cima. */
export interface FotoLivre {
  /** Arquivo no bucket `mesa` em `<client_id>/estudio/fotos/<uuid>.<ext>`. */
  caminho: string;
  /** "fundo": a foto é o fundo da lâmina. "elemento": pessoa, rosto ou objeto que entra na composição. */
  papel: "fundo" | "elemento";
  /** Como usar (até 200 caracteres). */
  nota?: string;
  /** Pessoa ou produto sem fundo (modo recorte). */
  recortada?: boolean;
  /** Frente RO: "rosto" = só a identidade da pessoa, cena nova pelo gerador; sem o campo, exata (a foto intacta). */
  uso?: "exata" | "rosto";
  /** Quem escolheu o uso (equipe, Jev ou a regra do pedido). */
  uso_por?: "equipe" | "jev" | "regra";
}

export interface Trabalho {
  id: string;
  task_id: string | null;
  status: "rascunho" | "dirigido" | "gerando" | "pronto" | "entregue" | "erro";
  direcao: {
    conceito?: string;
    /** O que se repete em todas as lâminas (protagonista, cenário, luz). */
    fio_visual?: string | null;
    carrossel_infinito?: boolean;
    cards?: CardDaDirecao[];
    origem?: "diretor" | "roteiro";
    /** Referências escolhidas para o conjunto (ids de cliente_referencias; "g:" + id para o banco da agência). */
    referencias_ids?: string[];
    /** Fidelidade à referência padrão do trabalho (frente E); sem ela, Idêntica. */
    fidelidade_referencia?: string | null;
    /** Papéis dos quadros de cada referência prancha, marcados pela equipe (frente E). */
    pranchas?: Record<string, { papeis: string[] }> | null;
    /** 26/10: foto real do acervo pré-selecionada pelo Jev (lâmina) ou a linha "vai gerar com IA". */
    foto_real?: { modo: "real" | "ia"; fotos: Array<{ id: string; nome: string; nota: number }>; linha: string; lamina: number | null } | null;
  };
  modelo_imagem_id: string | null;
  qualidade: string | null;
  cards: CardGerado[];
  legenda: string | null;
  hashtags?: string[] | null;
  file_ids: string[];
  custo_usd: number;
  conversa_id: string | null;
  atualizado_em: string;
  /** Entrega (etapa 3): o banco acompanha a aprovação e o agendamento. */
  entrega_status?: EntregaStatus | null;
  entrega_aviso?: string | null;
  entrega_rodada?: number | null;
  enviado_em?: string | null;
  aprovado_em?: string | null;
  post_id?: string | null;
  agendado_para?: string | null;
  /** Frente EA (SQL EA-01): data de publicação proposta/confirmada, aviso e histórico da Agenda. */
  publicar_em?: string | null;
  publicar_em_confirmado_em?: string | null;
  publicar_ao_aprovar?: boolean | null;
  agenda_sincronizada_em?: string | null;
  agenda_aviso?: string | null;
  agenda_historico?: unknown;
  /** Pedidos de ajuste do cliente (SQL EA-01, seção 5): texto, lâmina, atendido na reentrega. */
  ajustes_do_cliente?: unknown;
  /**
   * Revisão do PR #174: baixa ativa da rodada atual (estudio_entrega_arquivos). Não é coluna do trabalho:
   * vem de leitura à parte (baixaDoEstudio.ts) e só vale com a entrega reprovada na mesma rodada.
   */
  arquivo_da_entrega?: MarcadorDaBaixa | null;
}

export type EntregaStatus =
  | "aguardando_agencia"
  | "aguardando_cliente"
  | "reprovado"
  | "aprovado"
  | "agendado"
  | "precisa_de_atencao";

/** Publicação do post criado na Agenda a partir da arte aprovada. */
export interface PublicacaoDoPost {
  /** Id da publicação (Tentar de novo e estado do motor). Cache antigo pode não ter. */
  id?: string;
  platform?: string | null;
  post_id: string;
  status: string;
  scheduled_at: string | null;
  delivery_mode: string | null;
  published_at: string | null;
  permalink: string | null;
}

/** Arquivo de Arquivos (files) que a Agenda usa como arte do post. */
export interface ArquivoDaAgenda {
  tipo_midia?: "image" | "video";
  id: string;
  nome: string | null;
  bucket: string | null;
  caminho: string | null;
  url: string | null;
}

/**
 * Arte que o item já tem na Agenda: post editorial ligado à tarefa, não
 * arquivado, com arquivo principal. Sem trabalho do estúdio, o item está
 * resolvido e não volta para "A fazer" (pedido do dono em 23/09: "não pode
 * repetir; eu vou acabar fazendo duas vezes").
 */
export interface ArteNaAgenda {
  post_id: string;
  titulo: string | null;
  legenda: string | null;
  status: string | null;
  capa: ArquivoDaAgenda | null;
  /** A arte do post é a que o Estúdio entregou (file_ids ou post do trabalho). */
  do_estudio: boolean;
  /**
   * De onde a arte veio: o post editorial ligado à tarefa (arquivo principal
   * ou, sem ele, o arquivo da publicação) ou uma imagem anexada à própria
   * tarefa. Anexo não tem post: post_id fica vazio.
   */
  origem?: "post" | "anexo";
}

/** Roteiro do estrategista (proposta gravada) do item. */
export interface InfoDoRoteiro {
  modo_estudio?: ModoDaPauta;
  direcao_foto?: Record<string, unknown>;
  video?: DirecaoDeVideoDaPauta;
  midia?: MidiaDaPeca | null;
  /** 24/10: o caminho do vídeo (gravar com roteiro ou gerar com IA). */
  caminho_video?: "gravar" | "ia" | null;
  /** 24/10: o vídeo pronto da peça de vídeo (item do plano, pauta_video_pronto). */
  video_pronto?: VideoProntoDaPeca | null;
  /** Lâminas detalhadas no roteiro; 0 = só o tema, a direção sai do diretor. */
  laminas: number;
  /** Contínuo pedido pelo estrategista (null = não disse). */
  continuo: boolean | null;
  /**
   * Lâminas (da 2 em diante) acima do limite de texto (frente R3): a preparação
   * as enxuga numa chamada curta, com custo; 0 ou ausente (cache antigo) = grátis.
   */
  longas?: number;
}

/**
 * O que a consulta guarda no cache: só JSON puro (objetos e listas), porque o
 * cache da Mesa é persistido no localStorage. Mapas e conjuntos são montados
 * depois, no `select`.
 */
export interface DadosDosItens {
  itens: ItemDoMes[];
  trabalhos: Record<string, Trabalho>;
  publicacoes: Record<string, PublicacaoDoPost>;
  roteiros: Record<string, InfoDoRoteiro>;
  artes: Record<string, ArteNaAgenda>;
}

/** Forma que as telas usam (Estúdio e Entrega): mapas montados do JSON do cache. */
export interface ItensDoMes {
  itens: ItemDoMes[];
  trabalhos: Map<string, Trabalho>;
  publicacoes: Map<string, PublicacaoDoPost>;
  /** Itens com roteiro detalhado do estrategista: a direção sai dele, sem custo. */
  roteiros: Set<string>;
  infoDoRoteiro: Map<string, InfoDoRoteiro>;
  artes: Map<string, ArteNaAgenda>;
}

export const ROTULO_DO_TRABALHO: Record<string, string> = {
  rascunho: "rascunho",
  dirigido: "direção pronta",
  gerando: "gerando",
  pronto: "arte pronta",
  entregue: "entregue em Arquivos",
  erro: "com erro",
};

export const FORMATOS_DE_ARTE = ["carousel", "static", "design"];
/** Formatos de uma lâmina só (sem quantidade nem contínuo). */
export const FORMATOS_POST_UNICO = ["static", "design", "google_post"];

/** Modo da lista do Estúdio: de hoje até 60 dias para frente, sem olhar o mês. */
export const PROXIMOS_DIAS = "proximos";
export const DIAS_A_FRENTE = 60;
/**
 * Nos próximos 60 dias a leitura também olha 45 dias para trás, para trazer
 * as artes que já estão na Agenda (pedido do dono em 23/09: "tem que puxar
 * da agenda as artes antigas"). Do passado só fica o item que tem arte ou
 * trabalho do estúdio; pauta vencida e vazia não volta para "A fazer".
 */
export const DIAS_ATRAS = 45;

const dois = (n: number) => (n < 10 ? `0${n}` : String(n));

/** Data local em AAAA-MM-DD (sem passar por UTC). */
export function dataLocal(d: Date): string {
  return `${d.getFullYear()}-${dois(d.getMonth() + 1)}-${dois(d.getDate())}`;
}

/**
 * Janela de datas da lista: um mês (início incluído, fim excluído) ou, no modo
 * "proximos", de hoje até hoje + 60 dias (fim excluído, então o 60º dia entra).
 */
export function janelaDaLista(mes: string, agora = new Date()): { inicio: string; fimExclusivo: string } {
  if (mes === PROXIMOS_DIAS) {
    const hoje = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate());
    const fim = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate() + DIAS_A_FRENTE + 1);
    return { inicio: dataLocal(hoje), fimExclusivo: dataLocal(fim) };
  }
  return { inicio: mes, fimExclusivo: somarMeses(mes, 1) };
}

/** O que a consulta lê: a janela da lista e, nos próximos 60 dias, também 45 dias para trás. */
export function janelaDeLeitura(mes: string, agora = new Date()): { inicio: string; fimExclusivo: string } {
  const lista = janelaDaLista(mes, agora);
  if (mes !== PROXIMOS_DIAS) return lista;
  const antes = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate() - DIAS_ATRAS);
  return { inicio: dataLocal(antes), fimExclusivo: lista.fimExclusivo };
}

/**
 * Mantém produção pendente de fotos/vídeos mesmo depois de criar a tarefa.
 * Artes antigas continuam seguindo a regra de trabalho ou arquivo existente.
 */
export function semPassadoVazio(dados: DadosDosItens, hoje: string): DadosDosItens {
  const tem = Object.prototype.hasOwnProperty;
  return {
    ...dados,
    itens: dados.itens.filter(
      (i) => !!i.planejamento || (!!i.modo_estudio && i.modo_estudio !== "arte" && !["done", "completed", "cancelled", "archived"].includes(i.status)) || !i.due_date || i.due_date.slice(0, 10) >= hoje || tem.call(dados.trabalhos, i.id) || tem.call(dados.artes, i.id),
    ),
  };
}

/**
 * Chave da lista: cliente e janela, nunca o item aberto. Com o item aberto na
 * chave, cada clique na lista trocava a chave, a lista inteira sumia e
 * recarregava, e às vezes o clique não abria o item (bug de 23/09). A Entrega
 * usa a mesma chave por mês e divide o cache com o Estúdio.
 */
export function chaveDosItens(clientId: string, mes: string) {
  return ["mesa", "itens-do-mes", clientId, mes] as const;
}

export const chaveDoItemAvulso = (clientId: string, tarefaId: string) => ["mesa", "item-avulso", clientId, tarefaId] as const;

const COLUNAS_DA_TAREFA = "id, title, due_date, delivery_type, status, project_id";

const unicos = (lista: (string | null | undefined)[]): string[] => {
  const saida: string[] = [];
  for (const v of lista) if (v && saida.indexOf(v) < 0) saida.push(v);
  return saida;
};

const vazio = (): DadosDosItens => ({ itens: [], trabalhos: {}, publicacoes: {}, roteiros: {}, artes: {} });

interface LinhaDoArquivo {
  id: string;
  file_name: string | null;
  file_url: string | null;
  storage_bucket: string | null;
  storage_path: string | null;
  mime_type?: string | null;
  extension?: string | null;
  created_at?: string | null;
}

const COLUNAS_DO_ARQUIVO = "id, file_name, file_url, storage_bucket, storage_path, mime_type, extension, created_at";

const paraArquivo = (f: LinhaDoArquivo): ArquivoDaAgenda => ({
  tipo_midia: mediaKindFromFile(f.file_name, f.file_url, f.mime_type, f.extension) === "video" ? "video" : "image",
  id: f.id,
  nome: f.file_name || null,
  bucket: f.storage_bucket || null,
  caminho: f.storage_path || null,
  url: f.file_url || null,
});

/** Caminho e bucket para ImagemDaMesa e Ampliar (URL pronta ou files:// também servem). */
export function fonteDoArquivo(a: ArquivoDaAgenda | null | undefined): { caminho: string | null; bucket: string } {
  if (!a) return { caminho: null, bucket: "mesa" };
  if (a.caminho && a.bucket) return { caminho: a.caminho, bucket: a.bucket };
  return { caminho: a.url || null, bucket: "mesa" };
}

/** Arquivo que não é imagem (vídeo, áudio, PDF, documento) não vale como arte da lâmina. */
export function arquivoEhImagem(f: { file_name?: string | null; file_url?: string | null; mime_type?: string | null; extension?: string | null; file_type?: string | null }): boolean {
  const tipo = mediaKindFromFile(f.file_name, f.file_url, f.mime_type || f.file_type, f.extension);
  return tipo === "image" || tipo === "other";
}

interface PostDaAgenda {
  id: string;
  title: string | null;
  default_caption: string | null;
  production_status: string | null;
  primary_file_id: string | null;
}

/**
 * Artes que já estão na Agenda, por tarefa, inclusive as de antes do Estúdio
 * existir (leitura tolerante: sem permissão, some só o aviso). Vale o post
 * editorial ligado à tarefa, vivo e não revisado por outro: o arquivo
 * principal ou, sem ele, o arquivo da publicação (mesma regra da miniatura
 * da Agenda). Tarefa sem post com arte: a imagem anexada à própria tarefa.
 */
async function lerArtesDaAgenda(
  taskIds: string[],
  trabalhos: Record<string, Trabalho>,
  incluirVideos = false,
): Promise<Record<string, ArteNaAgenda>> {
  const artes: Record<string, ArteNaAgenda> = {};
  if (!taskIds.length) return artes;
  const sb = supabase as any;
  const { data: vinculos, error } = await sb
    .from("editorial_post_internal")
    .select("post_id, task_id, revision_of_post_id")
    .in("task_id", taskIds);
  const linhas = (error || !vinculos ? [] : vinculos) as { post_id: string; task_id: string | null; revision_of_post_id: string | null }[];

  if (linhas.length) {
    // Post revisado por outro mais novo não vale (mesma regra do estúdio).
    const revisados = unicos(linhas.map((l) => l.revision_of_post_id));
    const { data: posts, error: erroPosts } = await sb
      .from("editorial_posts")
      .select("id, title, default_caption, production_status, primary_file_id, created_at")
      .in("id", unicos(linhas.map((l) => l.post_id)))
      .is("archived_at", null)
      .order("created_at", { ascending: false });
    const listaDePosts = ((erroPosts || !posts ? [] : posts) as PostDaAgenda[]).filter(
      (p) => revisados.indexOf(p.id) < 0 && p.production_status !== "archived",
    );

    // Post sem arquivo principal: a arte pode estar presa só na publicação.
    const semPrincipal = listaDePosts.filter((p) => !p.primary_file_id).map((p) => p.id);
    const arquivoDaPublicacao: Record<string, string> = {};
    if (semPrincipal.length) {
      const { data: pubs } = await sb
        .from("editorial_publications")
        .select("post_id, file_id, status")
        .in("post_id", semPrincipal)
        .neq("status", "cancelled");
      for (const pb of (pubs || []) as { post_id: string; file_id: string | null }[]) {
        if (pb.file_id && !arquivoDaPublicacao[pb.post_id]) arquivoDaPublicacao[pb.post_id] = pb.file_id;
      }
    }
    const arquivoDoPost = (p: PostDaAgenda) => p.primary_file_id || arquivoDaPublicacao[p.id] || null;
    const comArquivo = listaDePosts.filter((p) => !!arquivoDoPost(p));

    const arquivoPorId: Record<string, ArquivoDaAgenda> = {};
    const naoImagem: Record<string, boolean> = {};
    const ids = unicos(comArquivo.map(arquivoDoPost));
    if (ids.length) {
      const { data: arquivos } = await sb.from("staff_files_secure").select(COLUNAS_DO_ARQUIVO).in("id", ids);
      for (const f of (arquivos || []) as LinhaDoArquivo[]) {
        if (arquivoEhImagem(f) || (incluirVideos && mediaKindFromFile(f.file_name, f.file_url, f.mime_type, f.extension) === "video")) arquivoPorId[f.id] = paraArquivo(f);
        else naoImagem[f.id] = true;
      }
    }

    const tarefaDoPost: Record<string, string> = {};
    for (const l of linhas) if (l.task_id) tarefaDoPost[l.post_id] = l.task_id;
    // Mais recente primeiro: o primeiro post de cada tarefa é o que vale.
    for (const p of comArquivo) {
      const taskId = tarefaDoPost[p.id];
      const arquivoId = arquivoDoPost(p) as string;
      if (!taskId || artes[taskId] || naoImagem[arquivoId]) continue;
      const t = trabalhos[taskId];
      artes[taskId] = {
        post_id: p.id,
        titulo: p.title || null,
        legenda: p.default_caption || null,
        status: p.production_status || null,
        capa: arquivoPorId[arquivoId] || null,
        do_estudio: !!t && ((t.file_ids || []).indexOf(arquivoId) >= 0 || t.post_id === p.id),
        origem: "post",
      };
    }
  }

  // Tarefa sem post com arte: imagem anexada à própria tarefa (artes antigas).
  const faltam = taskIds.filter((id) => !artes[id]);
  if (faltam.length) {
    const { data: anexos, error: erroAnexos } = await sb
      .from("task_attachments")
      .select("id, task_id, file_name, file_url, file_type, created_at")
      .in("task_id", faltam)
      .order("created_at", { ascending: false });
    if (!erroAnexos) {
      for (const a of (anexos || []) as { id: string; task_id: string; file_name: string | null; file_url: string | null; file_type: string | null }[]) {
        if (!a.task_id || artes[a.task_id] || !a.file_url) continue;
        if (mediaKindFromFile(a.file_name, a.file_url, a.file_type) !== "image") continue;
        artes[a.task_id] = {
          post_id: "",
          titulo: a.file_name || null,
          legenda: null,
          status: null,
          capa: { id: a.id, nome: a.file_name || null, bucket: null, caminho: null, url: a.file_url },
          do_estudio: false,
          origem: "anexo",
        };
      }
    }
  }
  return artes;
}

/** Roteiros gravados pelo estrategista: quantas lâminas e se pediu contínuo. */
async function lerRoteiros(clientId: string, taskIds: string[]): Promise<Record<string, InfoDoRoteiro>> {
  const roteiros: Record<string, InfoDoRoteiro> = {};
  if (!taskIds.length) return roteiros;
  const { data, error } = await (supabase as any)
    .from("calendario_propostas")
    .select("task_ids, itens")
    .eq("client_id", clientId)
    .in("status", ["pronta", "gravada"])
    .overlaps("task_ids", taskIds)
    .order("criado_em", { ascending: false });
  if (error) return roteiros;
  for (const p of (data || []) as { task_ids: string[] | null; itens: unknown }[]) {
    const itens = Array.isArray(p.itens) ? (p.itens as Record<string, unknown>[]) : [];
    for (const id of p.task_ids || []) {
      if (taskIds.indexOf(id) < 0 || roteiros[id]) continue;
      const doItem = itens.find((i) => !!i && typeof i === "object" && i.task_id === id) || null;
      const cards = doItem && Array.isArray(doItem.cards) ? (doItem.cards as unknown[]) : [];
      const continuo = doItem && typeof doItem.carrossel_infinito === "boolean" ? (doItem.carrossel_infinito as boolean) : null;
      roteiros[id] = { laminas: cards.length, continuo, longas: laminasLongasDoRoteiro(cards).length };
      if (doItem && doItem.midia && typeof doItem.midia === "object" && !Array.isArray(doItem.midia)) roteiros[id].midia = doItem.midia as MidiaDaPeca;
      if (doItem?.formato === "foto" || doItem?.mesa === "foto") {
        roteiros[id].modo_estudio = "fotos";
        if (doItem.foto && typeof doItem.foto === "object" && !Array.isArray(doItem.foto)) roteiros[id].direcao_foto = doItem.foto as Record<string, unknown>;
      } else if (doItem && FORMATOS_DE_VIDEO_NO_ESTUDIO.includes(String(doItem.formato))) {
        roteiros[id].modo_estudio = "video";
        roteiros[id].video = normalizarVideoDaPauta(doItem.video);
        if (doItem.caminho_video === "gravar" || doItem.caminho_video === "ia") roteiros[id].caminho_video = doItem.caminho_video;
        const pronto = normalizarVideoPronto(doItem.video_pronto);
        if (pronto) roteiros[id].video_pronto = pronto;
      }
    }
  }
  return roteiros;
}

/**
 * Tudo o que a tela precisa dos itens: o trabalho mais recente do estúdio,
 * a arte que já está na Agenda, o roteiro do estrategista e a publicação dos
 * posts. Devolve JSON puro (vai para o cache persistido).
 */
export async function lerDetalhesDosItens(clientId: string, itens: ItemDoMes[], incluirVideos = false): Promise<DadosDosItens> {
  const dados = vazio();
  dados.itens = itens;
  if (!itens.length) return dados;
  const ids = itens.map((i) => i.id);
  const sb = supabase as any;

  const [trabalhosRes, roteiros] = await Promise.all([
    sb
      .from("estudio_trabalhos")
      .select("*")
      .eq("client_id", clientId)
      .in("task_id", ids)
      .order("criado_em", { ascending: false }),
    lerRoteiros(clientId, ids).catch(() => ({} as Record<string, InfoDoRoteiro>)),
  ]);
  if (trabalhosRes.error) throw trabalhosRes.error;
  for (const t of (trabalhosRes.data || []) as Trabalho[]) {
    if (t.task_id && !dados.trabalhos[t.task_id]) dados.trabalhos[t.task_id] = t;
  }
  // Revisão do PR #174: a baixa da entrega reprovada mora em tabela própria; junta a da rodada atual.
  const comBaixa = await comBaixasDoEstudio(Object.values(dados.trabalhos));
  for (const t of comBaixa) if (t.task_id) dados.trabalhos[t.task_id] = t;
  dados.roteiros = roteiros;
  dados.artes = await lerArtesDaAgenda(ids, dados.trabalhos, incluirVideos).catch(() => ({} as Record<string, ArteNaAgenda>));
  dados.itens = itens.map((item) => {
    const modo = dados.artes[item.id]?.capa?.tipo_midia === "video" ? "video" : roteiros[item.id]?.modo_estudio;
    return modo ? { ...item, modo_estudio: modo, ...(roteiros[item.id]?.video ? { video: roteiros[item.id].video } : {}), ...(roteiros[item.id]?.midia ? { midia: roteiros[item.id].midia } : {}), ...(roteiros[item.id]?.caminho_video ? { caminho_video: roteiros[item.id].caminho_video } : {}), ...(roteiros[item.id]?.video_pronto ? { video_pronto: roteiros[item.id].video_pronto } : {}) } : item;
  });

  // Estado da publicação na Agenda (agendado, publicado, falhou) dos posts
  // que nasceram das artes aprovadas e dos que já tinham arte na Agenda.
  const postIds = unicos(
    Object.keys(dados.trabalhos).map((k) => dados.trabalhos[k].post_id).concat(Object.keys(dados.artes).map((k) => dados.artes[k].post_id)),
  );
  if (postIds.length) {
    const { data } = await sb
      .from("editorial_publications")
      .select("id, platform, post_id, status, scheduled_at, delivery_mode, published_at, permalink")
      .in("post_id", postIds)
      .neq("status", "cancelled")
      .order("scheduled_at", { ascending: true });
    // A do Instagram vale (é a que o motor publica); sem ela, a primeira viva.
    for (const p of (data || []) as PublicacaoDoPost[]) {
      const atual = dados.publicacoes[p.post_id];
      if (!atual || (atual.platform !== "instagram" && p.platform === "instagram")) dados.publicacoes[p.post_id] = p;
    }
  }
  return dados;
}

/** Monta os mapas a partir do JSON do cache. Função fixa: o React Query memoriza o resultado. */
export function paraMapas(d: DadosDosItens): ItensDoMes {
  const mapa = <T,>(r: Record<string, T> | undefined) => {
    const m = new Map<string, T>();
    const o = r || {};
    for (const k of Object.keys(o)) m.set(k, o[k]);
    return m;
  };
  const infoDoRoteiro = mapa(d.roteiros);
  const roteiros = new Set<string>();
  infoDoRoteiro.forEach((info, id) => {
    const fotoPreparada = info.modo_estudio === "fotos" && Object.values(info.direcao_foto || {}).some((v) => typeof v === "string" ? !!v.trim() : Array.isArray(v) && v.length > 0);
    const videoPreparado = info.modo_estudio === "video" && !!info.video?.prompt?.trim();
    if (info.laminas > 0 || fotoPreparada || videoPreparado) roteiros.add(id);
  });
  return {
    itens: d.itens || [],
    trabalhos: mapa(d.trabalhos),
    publicacoes: mapa(d.publicacoes),
    roteiros,
    infoDoRoteiro,
    artes: mapa(d.artes),
  };
}

/**
 * 17/10 (dono: "marca com o foguinho do hype na esteira do Estúdio"): lê só a descrição das tarefas que têm a linha
 * "Gancho do momento:" (em pedaços de 80 ids) e marca hype ou nicho. Falhar não esconde a esteira: fica sem foguinho.
 */
async function comMomentoDoGancho(itens: ItemDoMes[]): Promise<ItemDoMes[]> {
  const ids = itens.map((i) => i.id).filter((id) => id.indexOf("plano:") !== 0);
  const ganchos: Record<string, string> = {};
  try {
    for (let i = 0; i < ids.length; i += 80) {
      const { data, error } = await (supabase as any).from("tasks").select("id, description").in("id", ids.slice(i, i + 80)).ilike("description", "%Gancho do momento:%");
      if (error) throw error;
      for (const t of (data || []) as { id: string; description: string | null }[]) {
        const g = ganchoDaDescricao(t.description);
        if (g) ganchos[t.id] = g;
      }
    }
  } catch {
    return itens;
  }
  return itens.map((i) => (ganchos[i.id] ? { ...i, momento: momentoDoGancho(ganchos[i.id]), gancho: ganchos[i.id] } : i));
}

async function lerItensDaJanela(clientId: string, mes: string, incluirVideos = false): Promise<DadosDosItens> {
  const { data: projetos, error: erroProjetos } = await (supabase as any)
    .from("projects")
    .select("id")
    .eq("client_id", clientId)
    .is("deleted_at", null);
  if (erroProjetos) throw erroProjetos;
  const ids = ((projetos || []) as { id: string }[]).map((p) => p.id);
  if (!ids.length) return vazio();
  const agora = new Date();
  const janela = janelaDeLeitura(mes, agora);
  const { data, error } = await (supabase as any)
    .from("tasks")
    .select(COLUNAS_DA_TAREFA)
    .in("project_id", ids)
    .in("delivery_type", incluirVideos ? [...FORMATOS_DE_ARTE, ...FORMATOS_DE_VIDEO_NO_ESTUDIO, "story", "google_post"] : FORMATOS_DE_ARTE)
    .is("deleted_at", null)
    .gte("due_date", janela.inicio)
    .lt("due_date", janela.fimExclusivo)
    .order("due_date", { ascending: true });
  if (error) throw error;
  let itens = (data || []) as ItemDoMes[];
  if (incluirVideos) {
    // A data editorial pode mudar sem alterar o vencimento da tarefa. Leia também
    // os vínculos publicados/agendados na janela, sempre no cliente e projetos atuais.
    const sb = supabase as any;
    const { data: publicacoes, error: erroPublicacoes } = await sb.from("editorial_publications")
      .select("post_id, scheduled_at").eq("client_id", clientId).in("project_id", ids)
      .neq("status", "cancelled").gte("scheduled_at", janela.inicio).lt("scheduled_at", janela.fimExclusivo);
    if (erroPublicacoes) throw erroPublicacoes;
    const postsIds = unicos((publicacoes || []).map((p: { post_id: string }) => p.post_id));
    if (postsIds.length) {
      const { data: posts, error: erroPosts } = await sb.from("editorial_posts").select("id")
        .eq("client_id", clientId).in("id", postsIds).is("archived_at", null);
      if (erroPosts) throw erroPosts;
      const vivos = (posts || []).map((p: { id: string }) => p.id);
      if (vivos.length) {
        const { data: vinculos, error: erroVinculos } = await sb.from("editorial_post_internal").select("post_id, task_id").in("post_id", vivos);
        if (erroVinculos) throw erroVinculos;
        const fora = unicos((vinculos || []).map((v: { task_id: string }) => v.task_id)).filter((id) => !itens.some((i) => i.id === id));
        if (fora.length) {
          const { data: tarefas, error: erroTarefas } = await sb.from("tasks").select(COLUNAS_DA_TAREFA).in("id", fora).in("project_id", ids).is("deleted_at", null)
            .in("delivery_type", [...FORMATOS_DE_ARTE, ...FORMATOS_DE_VIDEO_NO_ESTUDIO, "story", "google_post"]);
          if (erroTarefas) throw erroTarefas;
          itens = itens.concat((tarefas || []).map((i: ItemDoMes) => {
            const post = vinculos.find((v: { task_id: string }) => v.task_id === i.id)?.post_id;
            const dia = publicacoes.find((p: { post_id: string }) => p.post_id === post)?.scheduled_at;
            return { ...i, due_date: dia?.slice(0, 10) || i.due_date };
          }));
        }
      }
    }
  }
  itens = await comMomentoDoGancho(itens);
  const dados = await lerDetalhesDosItens(clientId, itens, incluirVideos);
  if (incluirVideos) {
    const { data: propostas, error: erro } = await (supabase as any).from("calendario_propostas")
      .select("id, project_id, status, itens").eq("client_id", clientId)
      .in("status", ["pronta", "gravada"]).lt("periodo_inicio", janela.fimExclusivo).gte("periodo_fim", janela.inicio);
    if (erro) throw erro;
    incluirPautasPlanejadas(dados, (propostas || []) as PropostaNaEsteira[], ids, janela.inicio, janela.fimExclusivo);
  }
  return mes === PROXIMOS_DIAS ? semPassadoVazio(dados, dataLocal(agora)) : dados;
}

/**
 * Itens da agenda com arte (carrossel e estático) dos projetos do cliente,
 * com o trabalho mais recente do estúdio de cada um e a arte que já está na
 * Agenda. `mes` é o primeiro dia do mês (AAAA-MM-01) ou "proximos" (hoje até
 * 60 dias). Trocar a janela mantém a lista anterior na tela até a nova chegar.
 */
export function useItensDoMes(clientId: string, mes: string, incluirVideos = false) {
  // Marca por projeto (Acerbi e CME): só os itens da marca aberta (filtro na tela,
  // a leitura e o cache são os mesmos). Sem marca, paraMapas como antes.
  const { marca, marcas } = useMarcaDaMesa();
  const filtro = projetosDaMarca(marca, marcas);
  const chaveDoFiltro = filtro ? JSON.stringify(filtro) : "";
  const daMarca = useCallback(
    (d: DadosDosItens) => paraMapas({ ...d, itens: filtrarPorMarca(d.itens || [], filtro) }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [chaveDoFiltro],
  );
  return useQuery({
    queryKey: incluirVideos ? [...chaveDosItens(clientId, mes), "todos-os-formatos"] : chaveDosItens(clientId, mes),
    enabled: !!clientId,
    placeholderData: (previous, query) => query?.queryKey[2] === clientId ? keepPreviousData(previous) : undefined,
    refetchOnWindowFocus: true,
    staleTime: incluirVideos ? 10_000 : undefined,
    refetchInterval: incluirVideos ? 30_000 : false,
    queryFn: () => lerItensDaJanela(clientId, mes, incluirVideos),
    select: filtro ? daMarca : paraMapas,
  });
}

/**
 * Item aberto pela URL que está fora da janela da lista: consulta pequena, à
 * parte, só quando ele não veio na lista. Mesma forma de dados da lista.
 */
export function useItemAvulso(clientId: string, tarefaId: string | null, ativo: boolean) {
  return useQuery({
    queryKey: chaveDoItemAvulso(clientId, tarefaId || ""),
    enabled: ativo && !!clientId && !!tarefaId,
    queryFn: async (): Promise<DadosDosItens> => {
      const { data, error } = await (supabase as any)
        .from("tasks")
        .select(COLUNAS_DA_TAREFA)
        .eq("id", tarefaId)
        .is("deleted_at", null)
        .maybeSingle();
      if (error) throw error;
      if (!data) return vazio();
      const { data: projeto } = await (supabase as any)
        .from("projects")
        .select("id")
        .eq("id", (data as ItemDoMes).project_id)
        .eq("client_id", clientId)
        .is("deleted_at", null)
        .maybeSingle();
      if (!projeto) return vazio();
      return lerDetalhesDosItens(clientId, await comMomentoDoGancho([data as ItemDoMes]), true);
    },
    select: paraMapas,
  });
}

interface LaminaDoCarrossel {
  id: string;
  file_name: string;
  file_url: string;
  storage_bucket: string | null;
  storage_path: string | null;
  mime_type: string | null;
  extension: string | null;
  created_at: string | null;
}

/**
 * Ordem das lâminas da arte da Agenda: a capa e as filhas pela ordem real do
 * carrossel (a mesma do slider da Agenda: ordenarLaminasDoCarrossel). Anexo
 * sem caminho no Storage é uma lâmina só.
 */
export function laminasNaOrdem(capa: ArquivoDaAgenda, filhas: LinhaDoArquivo[]): ArquivoDaAgenda[] {
  const paraLamina = (f: LinhaDoArquivo): LaminaDoCarrossel => ({
    id: f.id,
    file_name: f.file_name || "",
    file_url: f.file_url || "",
    storage_bucket: f.storage_bucket || null,
    storage_path: f.storage_path || null,
    mime_type: f.mime_type || null,
    extension: f.extension || null,
    created_at: f.created_at || null,
  });
  const raiz = paraLamina({ id: capa.id, file_name: capa.nome, file_url: capa.url, storage_bucket: capa.bucket, storage_path: capa.caminho });
  const ordenadas = ordenarLaminasDoCarrossel<LaminaDoCarrossel>(raiz, filhas.filter(arquivoEhImagem).map(paraLamina));
  const saida = ordenadas.map((f) =>
    f.id === capa.id
      ? capa
      : paraArquivo({ id: f.id, file_name: f.file_name || null, file_url: f.file_url || null, storage_bucket: f.storage_bucket, storage_path: f.storage_path }),
  );
  return saida.length ? saida : [capa];
}

/**
 * Lâminas da arte que já está na Agenda: o arquivo principal e os filhos do
 * carrossel (files.parent_file_id), na ordem do carrossel da Agenda.
 */
export function useLaminasDaAgenda(capa: ArquivoDaAgenda | null) {
  return useQuery({
    queryKey: ["mesa", "laminas-da-agenda", capa ? capa.id : ""],
    enabled: !!capa,
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<ArquivoDaAgenda[]> => {
      if (!capa) return [];
      // Anexo da tarefa (sem arquivo em Arquivos): não tem filhas.
      if (!capa.caminho && !capa.bucket) return [capa];
      const { data, error } = await (supabase as any)
        .from("staff_files_secure")
        .select(COLUNAS_DO_ARQUIVO)
        .eq("parent_file_id", capa.id)
        .is("archived_at", null);
      if (error) throw error;
      return laminasNaOrdem(capa, (data || []) as LinhaDoArquivo[]);
    },
  });
}

/** Versão mais recente de cada card, na ordem. */
export function ultimasVersoes(cards: CardGerado[] = []): Map<number, CardGerado> {
  const m = new Map<number, CardGerado>();
  for (const c of cards) {
    const atual = m.get(c.ordem);
    if (!atual || c.versao > atual.versao) m.set(c.ordem, c);
  }
  return m;
}
