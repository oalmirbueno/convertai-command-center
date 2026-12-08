import { supabase } from "@/integrations/supabase/client";
import { FORMATO as FORMATO_DO_MAPA, mapaDoCanvas } from "@/features/lab-canvas/persistencia";
import type { DonoDoMapa, NivelDoMapa, TipoDoMapa } from "@/features/lab-canvas/tipos";
import type { CanvasDoLab } from "@/lib/laboratorio/nos";
import { normalizarRegistro } from "./modelo";
import { FORMATO_DOS_GRUPOS, type RegistroDeGrupos } from "./tipos";

/**
 * Onde os grupos moram (INF-26, migration 20261208193628_lab_grupos.sql, DDL aprovado pelo Almir em 08/12):
 * - lab_grupos (id, nome, cor, ordem): os grupos;
 * - lab_grupo_itens (item → grupo_id): item = id do projeto do Lab ou `produto:<id do seed>`; apagar o grupo solta os itens (cascade);
 * - lab_grupo_sementes (produto_id → projeto_id): o rascunho já montado de cada produto do seed (some se o projeto for excluído).
 * RLS: a equipe lê; só admin grava (a trava é do banco, não só da tela). Grava direto por REST, linha a linha:
 * cada mudança vira o menor conjunto de upserts e deletes (diferencaDoRegistro), então dois admins mexendo em
 * coisas diferentes ao mesmo tempo não se atropelam.
 */

export const chaveDosGrupos = ["laboratorio", "grupos"] as const;

const db = () => supabase as any;

interface LinhaDoGrupo { id: string; nome: string; cor: string | null; ordem: number }
interface LinhaDoItem { item: string; grupo_id: string }
interface LinhaDaSemente { produto_id: string; projeto_id: string }

export function registroDasLinhas(grupos: LinhaDoGrupo[], itens: LinhaDoItem[], sementes: LinhaDaSemente[]): RegistroDeGrupos {
  return normalizarRegistro({
    formato: FORMATO_DOS_GRUPOS,
    grupos: (grupos || []).map((g) => ({ id: g.id, nome: g.nome, cor: g.cor, ordem: g.ordem })),
    atribuicoes: Object.fromEntries((itens || []).map((i) => [i.item, i.grupo_id])),
    sementes: Object.fromEntries((sementes || []).map((s) => [s.produto_id, s.projeto_id])),
  });
}

export async function lerRegistro(): Promise<RegistroDeGrupos> {
  const [g, i, s] = await Promise.all([
    db().from("lab_grupos").select("id, nome, cor, ordem").eq("escopo", "lab").order("ordem", { ascending: true }),
    db().from("lab_grupo_itens").select("item, grupo_id").limit(5000),
    db().from("lab_grupo_sementes").select("produto_id, projeto_id").limit(500),
  ]);
  if (g.error || i.error || s.error) throw new Error("Não consegui ler os grupos agora.");
  return registroDasLinhas(g.data || [], i.data || [], s.data || []);
}

export interface DiferencaDoRegistro {
  gruposGravar: LinhaDoGrupo[];
  gruposApagar: string[];
  itensGravar: LinhaDoItem[];
  itensSoltar: string[];
  sementesGravar: LinhaDaSemente[];
  sementesApagar: string[];
}

/** O que muda de `antes` para `depois`, linha a linha (puro). */
export function diferencaDoRegistro(antes: RegistroDeGrupos, depois: RegistroDeGrupos): DiferencaDoRegistro {
  const porId = new Map(antes.grupos.map((g) => [g.id, g]));
  const idsDepois = new Set(depois.grupos.map((g) => g.id));
  const gruposGravar = depois.grupos
    .filter((g) => {
      const a = porId.get(g.id);
      return !a || a.nome !== g.nome || (a.cor ?? null) !== (g.cor ?? null) || a.ordem !== g.ordem;
    })
    .map((g) => ({ id: g.id, nome: g.nome, cor: g.cor ?? null, ordem: g.ordem }));
  const gruposApagar = antes.grupos.filter((g) => !idsDepois.has(g.id)).map((g) => g.id);
  const itensGravar = Object.entries(depois.atribuicoes)
    .filter(([k, v]) => antes.atribuicoes[k] !== v)
    .map(([item, grupo_id]) => ({ item, grupo_id }));
  // Itens de grupo apagado saem sozinhos (cascade); aqui só os que voltaram para "Sem grupo" num grupo que continua.
  const itensSoltar = Object.keys(antes.atribuicoes).filter((k) => !(k in depois.atribuicoes) && idsDepois.has(antes.atribuicoes[k]));
  const sementesGravar = Object.entries(depois.sementes)
    .filter(([k, v]) => antes.sementes[k] !== v)
    .map(([produto_id, projeto_id]) => ({ produto_id, projeto_id }));
  const sementesApagar = Object.keys(antes.sementes).filter((k) => !(k in depois.sementes));
  return { gruposGravar, gruposApagar, itensGravar, itensSoltar, sementesGravar, sementesApagar };
}

function falhou(r: { error?: unknown }) {
  if (r && r.error) {
    const e = r.error as { code?: string; message?: string };
    if (e.code === "42501") throw new Error("Só admin altera os grupos.");
    if (e.code === "23505") throw new Error("Já existe um grupo com esse nome.");
    throw new Error("Não consegui salvar os grupos agora.");
  }
}

/** Grava a diferença na ordem que respeita as chaves: grupos novos antes dos itens; grupo apagado por último. */
export async function gravarDiferenca(d: DiferencaDoRegistro): Promise<void> {
  if (d.gruposGravar.length) falhou(await db().from("lab_grupos").upsert(d.gruposGravar.map((g) => ({ ...g, escopo: "lab", atualizado_em: new Date().toISOString() })), { onConflict: "id" }));
  if (d.itensGravar.length) falhou(await db().from("lab_grupo_itens").upsert(d.itensGravar.map((i) => ({ ...i, atualizado_em: new Date().toISOString() })), { onConflict: "item" }));
  if (d.itensSoltar.length) falhou(await db().from("lab_grupo_itens").delete().in("item", d.itensSoltar));
  if (d.sementesGravar.length) falhou(await db().from("lab_grupo_sementes").upsert(d.sementesGravar, { onConflict: "produto_id" }));
  if (d.sementesApagar.length) falhou(await db().from("lab_grupo_sementes").delete().in("produto_id", d.sementesApagar));
  if (d.gruposApagar.length) falhou(await db().from("lab_grupos").delete().in("id", d.gruposApagar));
}

/** Lê o registro mais novo do banco, aplica `mudar`, grava só o que mudou e devolve o resultado. */
export async function atualizarRegistro(mudar: (atual: RegistroDeGrupos) => RegistroDeGrupos): Promise<RegistroDeGrupos> {
  const atual = await lerRegistro();
  const novo = mudar(atual);
  await gravarDiferenca(diferencaDoRegistro(atual, novo));
  return novo;
}

/** Ids dos projetos que são mapas de funil (formato do Lab canvas); null se o banco não deixou ler (a lista cai no critério dos nós). */
export async function lerIdsDosMapas(): Promise<Set<string> | null> {
  const { data, error } = await db().from("lab_projetos").select("id, formato:canvas->nos->0->dados->>formato").eq("status", "ativo").limit(1000);
  if (error || !Array.isArray(data)) return null;
  return new Set(data.filter((l: { formato?: unknown }) => l.formato === FORMATO_DO_MAPA).map((l: { id: unknown }) => String(l.id)));
}

export interface ResumoDoMapa {
  tipo: TipoDoMapa;
  /** Mapa do Lab canvas (lab-canvas-v1): etapas e setas para a miniatura real, e o dono para a logo. */
  raiz?: NivelDoMapa;
  dono?: DonoDoMapa;
  /** Projeto antigo do Laboratório (nós e ligações), para a prévia real do grafo. */
  canvasLegado?: CanvasDoLab;
}

/**
 * Tipo de cada projeto (em que aba aparece), sem DDL:
 * 1) `mapa.tipo` dentro do canvas (mapas do Lab canvas; o editor troca);
 * 2) `lab_projetos.config.tipo` (projetos antigos e arquivados; gravado pelo admin sem mexer no canvas);
 * 3) padrão: mapa = funil, projeto antigo = projeto.
 */
export function tipoDoProjeto(canvas: unknown, config: unknown): { tipo: TipoDoMapa; mapa: ReturnType<typeof mapaDoCanvas> } {
  const mapa = mapaDoCanvas(canvas as never);
  const bruto = mapa ? ((canvas as { nos: Array<{ dados?: { mapa?: { tipo?: unknown } } }> }).nos.find((n) => n?.dados?.mapa)?.dados?.mapa?.tipo) : undefined;
  const doConfig = config && typeof config === "object" ? (config as { tipo?: unknown }).tipo : undefined;
  const tipo: TipoDoMapa = bruto === "projeto" || bruto === "funil" ? bruto : doConfig === "projeto" || doConfig === "funil" ? doConfig : mapa ? "funil" : "projeto";
  return { tipo, mapa };
}

/** Leva E: tipo e desenho de cada projeto ativo. null se o banco não deixou ler. */
export async function lerResumosDosMapas(): Promise<Map<string, ResumoDoMapa> | null> {
  const { data, error } = await db().from("lab_projetos").select("id, canvas, config").eq("status", "ativo").limit(500);
  if (error || !Array.isArray(data)) return null;
  const fora = new Map<string, ResumoDoMapa>();
  for (const l of data as Array<{ id: unknown; canvas: unknown; config: unknown }>) {
    const { tipo, mapa } = tipoDoProjeto(l.canvas, l.config);
    if (mapa) fora.set(String(l.id), { tipo, raiz: mapa.raiz, dono: mapa.dono });
    else {
      const c = l.canvas as CanvasDoLab | null;
      fora.set(String(l.id), { tipo, canvasLegado: c && Array.isArray(c.nos) ? c : undefined });
    }
  }
  return fora;
}
