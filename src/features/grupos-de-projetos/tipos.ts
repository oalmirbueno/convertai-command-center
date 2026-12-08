/**
 * Grupos de projetos (INF-26): organizam as listas do Laboratório e dos Funis.
 * Um registro só, compartilhado pela equipe: os mesmos grupos valem nas duas listas.
 * Cada item é identificado por uma chave de texto: o id do projeto do Lab, ou
 * `produto:<id>` para um produto do seed de ofertas (tela de Funis do PR #206).
 */

export const FORMATO_DOS_GRUPOS = "lab-grupos-v1" as const;

export interface GrupoDeProjetos {
  id: string;
  nome: string;
  /** Cor de destaque (hex), opcional. */
  cor?: string | null;
  ordem: number;
}

export interface RegistroDeGrupos {
  formato: typeof FORMATO_DOS_GRUPOS;
  grupos: GrupoDeProjetos[];
  /** chave do item → id do grupo. Sem entrada = "Sem grupo". */
  atribuicoes: Record<string, string>;
  /** produto do seed (id) → projeto (rascunho) que já foi montado a partir dele. */
  sementes: Record<string, string>;
}

export interface ItemAgrupavel {
  /** Chave do item (id do projeto ou `produto:<id>`). */
  id: string;
  nome: string;
  /** Texto extra usado só na busca (cliente, dono). */
  busca?: string;
}

export interface SecaoDeGrupo<T extends ItemAgrupavel = ItemAgrupavel> {
  /** null = "Sem grupo". */
  grupo: GrupoDeProjetos | null;
  itens: T[];
}

/** Chave que significa "Sem grupo" no filtro. */
export const FILTRO_TODOS = "todos";
export const FILTRO_SEM_GRUPO = "sem-grupo";
