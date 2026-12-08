import { supabase } from "@/integrations/supabase/client";
import { arquivarProjeto, criarProjeto, ehConflitoDeVersao, salvarProjeto } from "@/lib/laboratorio/api";
import type { CanvasDoLab } from "@/lib/laboratorio/nos";
import { FORMATO as FORMATO_DO_MAPA } from "@/features/lab-canvas/persistencia";
import { normalizarRegistro, registroVazio } from "./modelo";
import { FORMATO_DOS_GRUPOS, type RegistroDeGrupos } from "./tipos";

/**
 * Onde os grupos moram (INF-26), sem DDL e sem publicar função:
 * um projeto "de sistema" em lab_projetos (status arquivado, para não aparecer em nenhuma lista),
 * com um nó só (`funil`, id `grupos_do_lab`) e `dados.registro` = { grupos, atribuicoes, sementes }.
 * Leitura: direto por REST (a RLS deixa a equipe ler). Escrita: pela função `laboratorio`
 * (projeto_criar, projeto_arquivar, projeto_salvar com trava por versão), a mesma porta de todo o Lab.
 * Quem pode alterar é decidido na tela (só admin); a função não distingue admin aqui.
 * Para a trava no servidor existe a proposta de tabela em docs/laboratorio/GRUPOS.md (não aplicada).
 */

export const NOME_DO_REGISTRO = "[sistema] Grupos do Laboratório e dos Funis (não apagar)";
export const ID_DO_NO_DOS_GRUPOS = "grupos_do_lab";
export const chaveDosGrupos = ["laboratorio", "grupos"] as const;

export function canvasDosGrupos(registro: RegistroDeGrupos): CanvasDoLab {
  return {
    nos: [{ id: ID_DO_NO_DOS_GRUPOS, tipo: "funil" as CanvasDoLab["nos"][number]["tipo"], x: 0, y: 0, dados: { formato: FORMATO_DOS_GRUPOS, texto: "Grupos", registro } }],
    ligacoes: [],
    viewport: { x: 0, y: 0, zoom: 1 },
  };
}

export function registroDoCanvas(canvas: unknown): RegistroDeGrupos {
  const nos = canvas && typeof canvas === "object" ? (canvas as { nos?: unknown }).nos : null;
  if (!Array.isArray(nos)) return registroVazio();
  const no = nos.find((n) => n && typeof n === "object" && (n as { id?: unknown }).id === ID_DO_NO_DOS_GRUPOS) as { dados?: Record<string, unknown> } | undefined;
  if (!no || !no.dados || no.dados.formato !== FORMATO_DOS_GRUPOS) return registroVazio();
  return normalizarRegistro(no.dados.registro);
}

export interface LinhaDoRegistro {
  id: string;
  versao: number;
  registro: RegistroDeGrupos;
}

export async function lerLinhaDoRegistro(): Promise<LinhaDoRegistro | null> {
  const { data, error } = await (supabase as any)
    .from("lab_projetos")
    .select("id, versao, canvas, created_at")
    .eq("nome", NOME_DO_REGISTRO)
    .is("client_id", null)
    .order("created_at", { ascending: true })
    .limit(1);
  if (error) throw new Error("Não consegui ler os grupos agora.");
  const linha = Array.isArray(data) ? data[0] : null;
  if (!linha) return null;
  return { id: String(linha.id), versao: Number(linha.versao) || 1, registro: registroDoCanvas(linha.canvas) };
}

export async function lerRegistro(): Promise<RegistroDeGrupos> {
  return (await lerLinhaDoRegistro())?.registro ?? registroVazio();
}

/**
 * Aplica `mudar` ao registro mais novo e grava. Conflito de versão (outro admin salvou antes):
 * lê de novo e reaplica a mesma mudança (até 3 vezes). Sem registro ainda, cria o projeto de sistema e o arquiva.
 */
export async function atualizarRegistro(mudar: (atual: RegistroDeGrupos) => RegistroDeGrupos): Promise<RegistroDeGrupos> {
  for (let tentativa = 0; tentativa < 3; tentativa++) {
    const linha = await lerLinhaDoRegistro();
    const novo = mudar(linha?.registro ?? registroVazio());
    try {
      if (!linha) {
        const p = await criarProjeto({ nome: NOME_DO_REGISTRO, client_id: null, canvas: canvasDosGrupos(novo) });
        await arquivarProjeto(p.id);
        return novo;
      }
      await salvarProjeto({ id: linha.id, nome: NOME_DO_REGISTRO, canvas: canvasDosGrupos(novo), versao: linha.versao });
      return novo;
    } catch (e) {
      if (ehConflitoDeVersao(e) && tentativa < 2) continue;
      throw e;
    }
  }
  throw new Error("Outra pessoa mexeu nos grupos ao mesmo tempo. Tente de novo.");
}

/** Ids dos projetos que são mapas de funil (formato do Lab canvas); null se o banco não deixou ler (a lista cai no critério dos nós). */
export async function lerIdsDosMapas(): Promise<Set<string> | null> {
  const { data, error } = await (supabase as any).from("lab_projetos").select("id, formato:canvas->nos->0->dados->>formato").eq("status", "ativo").limit(1000);
  if (error || !Array.isArray(data)) return null;
  return new Set(data.filter((l: { formato?: unknown }) => l.formato === FORMATO_DO_MAPA).map((l: { id: unknown }) => String(l.id)));
}
