import { FILTRO_SEM_GRUPO, FILTRO_TODOS, FORMATO_DOS_GRUPOS, type GrupoDeProjetos, type ItemAgrupavel, type RegistroDeGrupos, type SecaoDeGrupo } from "./tipos";

/** Regras puras dos grupos: nada aqui fala com o banco nem com a tela. */

export const MAX_GRUPOS = 40;
export const MAX_NOME_DO_GRUPO = 40;
const MAX_ATRIBUICOES = 2000;

export const registroVazio = (): RegistroDeGrupos => ({ formato: FORMATO_DOS_GRUPOS, grupos: [], atribuicoes: {}, sementes: {} });

/** Sem acento, minúsculas e espaços únicos: "  Café  Bolso" = "cafe bolso". */
export function simples(v: string): string {
  return (v || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
}

export function limparNome(v: unknown): string {
  return typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, MAX_NOME_DO_GRUPO) : "";
}

const COR = /^#[0-9a-fA-F]{6}$/;

export function normalizarRegistro(bruto: unknown): RegistroDeGrupos {
  const vazio = registroVazio();
  if (!bruto || typeof bruto !== "object") return vazio;
  const o = bruto as Record<string, unknown>;
  const vistos = new Set<string>();
  const grupos: GrupoDeProjetos[] = [];
  if (Array.isArray(o.grupos)) {
    for (const g of o.grupos.slice(0, MAX_GRUPOS)) {
      if (!g || typeof g !== "object") continue;
      const x = g as Record<string, unknown>;
      const id = typeof x.id === "string" ? x.id.slice(0, 60) : "";
      const nome = limparNome(x.nome);
      if (!id || !nome || vistos.has(id)) continue;
      vistos.add(id);
      grupos.push({ id, nome, cor: typeof x.cor === "string" && COR.test(x.cor) ? x.cor : null, ordem: Number.isFinite(Number(x.ordem)) ? Number(x.ordem) : grupos.length });
    }
  }
  grupos.sort((a, b) => a.ordem - b.ordem);
  const atribuicoes: Record<string, string> = {};
  if (o.atribuicoes && typeof o.atribuicoes === "object") {
    for (const [k, v] of Object.entries(o.atribuicoes as Record<string, unknown>).slice(0, MAX_ATRIBUICOES)) {
      if (typeof v === "string" && vistos.has(v)) atribuicoes[k.slice(0, 80)] = v;
    }
  }
  const sementes: Record<string, string> = {};
  if (o.sementes && typeof o.sementes === "object") {
    for (const [k, v] of Object.entries(o.sementes as Record<string, unknown>).slice(0, 100)) if (typeof v === "string") sementes[k.slice(0, 80)] = v.slice(0, 80);
  }
  return { formato: FORMATO_DOS_GRUPOS, grupos, atribuicoes, sementes };
}

/** Id curto e estável o bastante: slug do nome + sufixo aleatório (único mesmo com dois admins ao mesmo tempo). */
export function novoIdDeGrupo(nome: string, sorteio: () => number = Math.random): string {
  const slug = simples(nome).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 24) || "grupo";
  return `${slug}-${Math.floor(sorteio() * 36 ** 4).toString(36).padStart(4, "0")}`;
}

export type ResultadoDaOperacao = { registro: RegistroDeGrupos; erro?: undefined } | { registro: RegistroDeGrupos; erro: string };

export function nomeJaExiste(r: RegistroDeGrupos, nome: string, ignorarId?: string): boolean {
  const alvo = simples(nome);
  return r.grupos.some((g) => g.id !== ignorarId && simples(g.nome) === alvo);
}

function validarNome(r: RegistroDeGrupos, nome: string, ignorarId?: string): string | null {
  if (!nome) return "Escreva o nome do grupo.";
  if (simples(nome) === "sem grupo") return "“Sem grupo” já existe: é onde ficam os projetos sem grupo.";
  if (nomeJaExiste(r, nome, ignorarId)) return "Já existe um grupo com esse nome.";
  return null;
}

export function criarGrupo(r: RegistroDeGrupos, nomeBruto: string, opcoes: { cor?: string | null; id?: string } = {}): ResultadoDaOperacao {
  const nome = limparNome(nomeBruto);
  const erro = validarNome(r, nome);
  if (erro) return { registro: r, erro };
  if (r.grupos.length >= MAX_GRUPOS) return { registro: r, erro: `O limite é de ${MAX_GRUPOS} grupos.` };
  const ordem = r.grupos.reduce((m, g) => Math.max(m, g.ordem), -1) + 1;
  const id = opcoes.id || novoIdDeGrupo(nome);
  return { registro: { ...r, grupos: [...r.grupos, { id, nome, cor: opcoes.cor && COR.test(opcoes.cor) ? opcoes.cor : null, ordem }] } };
}

export function renomearGrupo(r: RegistroDeGrupos, id: string, nomeBruto: string): ResultadoDaOperacao {
  const alvo = r.grupos.find((g) => g.id === id);
  if (!alvo) return { registro: r, erro: "Esse grupo não existe mais." };
  const nome = limparNome(nomeBruto);
  const erro = validarNome(r, nome, id);
  if (erro) return { registro: r, erro };
  return { registro: { ...r, grupos: r.grupos.map((g) => (g.id === id ? { ...g, nome } : g)) } };
}

/** Apaga só o grupo: os projetos dele passam para "Sem grupo". Nada de projeto é tocado. */
export function apagarGrupo(r: RegistroDeGrupos, id: string): ResultadoDaOperacao {
  if (!r.grupos.some((g) => g.id === id)) return { registro: r, erro: "Esse grupo não existe mais." };
  const atribuicoes: Record<string, string> = {};
  for (const [k, v] of Object.entries(r.atribuicoes)) if (v !== id) atribuicoes[k] = v;
  return { registro: { ...r, grupos: r.grupos.filter((g) => g.id !== id), atribuicoes } };
}

/** `grupoId` null = "Sem grupo". */
export function moverItem(r: RegistroDeGrupos, itemId: string, grupoId: string | null): ResultadoDaOperacao {
  if (!itemId) return { registro: r, erro: "Item inválido." };
  if (grupoId !== null && !r.grupos.some((g) => g.id === grupoId)) return { registro: r, erro: "Esse grupo não existe mais." };
  const atribuicoes = { ...r.atribuicoes };
  if (grupoId === null) delete atribuicoes[itemId];
  else atribuicoes[itemId] = grupoId;
  return { registro: { ...r, atribuicoes } };
}

export function moverVarios(r: RegistroDeGrupos, itens: string[], grupoId: string | null): ResultadoDaOperacao {
  let atual = r;
  for (const id of itens) {
    const res = moverItem(atual, id, grupoId);
    if (res.erro) return res;
    atual = res.registro;
  }
  return { registro: atual };
}

export function registrarSemente(r: RegistroDeGrupos, produtoId: string, projetoId: string): RegistroDeGrupos {
  return { ...r, sementes: { ...r.sementes, [produtoId]: projetoId } };
}

export interface GrupoSugerido {
  nome: string;
  cor: string;
  descricao: string;
}

/** Quais dos sugeridos ainda não existem (pelo nome, sem acento nem maiúscula). */
export function sugeridosQueFaltam(r: RegistroDeGrupos, sugeridos: GrupoSugerido[]): GrupoSugerido[] {
  return sugeridos.filter((s) => !nomeJaExiste(r, s.nome));
}

/** Cria os que faltam; os que já existem ficam como estão. */
export function criarSugeridos(r: RegistroDeGrupos, sugeridos: GrupoSugerido[], gerarId: (nome: string) => string = novoIdDeGrupo): RegistroDeGrupos {
  let atual = r;
  for (const s of sugeridosQueFaltam(r, sugeridos)) {
    const res = criarGrupo(atual, s.nome, { cor: s.cor, id: gerarId(s.nome) });
    if (!res.erro) atual = res.registro;
  }
  return atual;
}

export function grupoDoItem(r: RegistroDeGrupos, itemId: string): GrupoDeProjetos | null {
  const id = r.atribuicoes[itemId];
  return (id && r.grupos.find((g) => g.id === id)) || null;
}

/**
 * Seções da lista: um bloco por grupo (mesmo vazio, para dar para soltar um projeto nele)
 * e o "Sem grupo" no fim. `filtro`: "todos", "sem-grupo" ou o id de um grupo. A busca é pelo nome e pelo texto extra.
 */
export function agruparItens<T extends ItemAgrupavel>(r: RegistroDeGrupos, itens: T[], filtro: string = FILTRO_TODOS, busca = ""): SecaoDeGrupo<T>[] {
  const termo = simples(busca);
  const visiveis = termo ? itens.filter((i) => simples(`${i.nome} ${i.busca || ""}`).includes(termo)) : itens;
  const idsDosGrupos = new Set(r.grupos.map((g) => g.id));
  const doGrupo = (id: string | null) => visiveis.filter((i) => (id === null ? !(r.atribuicoes[i.id] && idsDosGrupos.has(r.atribuicoes[i.id])) : r.atribuicoes[i.id] === id));
  const secoes: SecaoDeGrupo<T>[] = [];
  const querSem = filtro === FILTRO_TODOS || filtro === FILTRO_SEM_GRUPO;
  for (const g of r.grupos) if (filtro === FILTRO_TODOS || filtro === g.id) secoes.push({ grupo: g, itens: doGrupo(g.id) });
  if (querSem) {
    const sem = doGrupo(null);
    // Sem grupo nenhum criado, a lista é uma só (como era antes dos grupos).
    if (sem.length || filtro === FILTRO_SEM_GRUPO || r.grupos.length) secoes.push({ grupo: null, itens: sem });
  }
  return secoes;
}

export interface ContagemDoGrupo {
  id: string;
  rotulo: string;
  total: number;
}

/** Fichas do filtro: Todos, cada grupo e Sem grupo, com a contagem do que a lista tem. */
export function contagens<T extends ItemAgrupavel>(r: RegistroDeGrupos, itens: T[]): ContagemDoGrupo[] {
  const idsDosGrupos = new Set(r.grupos.map((g) => g.id));
  const porGrupo = (id: string) => itens.filter((i) => r.atribuicoes[i.id] === id).length;
  const sem = itens.filter((i) => !(r.atribuicoes[i.id] && idsDosGrupos.has(r.atribuicoes[i.id]))).length;
  return [
    { id: FILTRO_TODOS, rotulo: "Todos", total: itens.length },
    ...r.grupos.map((g) => ({ id: g.id, rotulo: g.nome, total: porGrupo(g.id) })),
    { id: FILTRO_SEM_GRUPO, rotulo: "Sem grupo", total: sem },
  ];
}
