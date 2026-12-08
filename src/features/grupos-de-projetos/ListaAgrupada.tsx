import { useMemo, useState, type DragEvent, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ChevronDown, ChevronRight, FolderMinus, FolderInput, Pencil, Plus, Rocket, Sparkles, Trash2, Lock } from "lucide-react";
import { MenuMais, juntar, useEstadoDaTela, type ItemDoMenu } from "@/components/sistema";
import { chaveDosProjetos } from "@/lib/laboratorio/api";
import { textoDoErro } from "@/lib/mesa/api";
import { JanelaDeApagar, JanelaDoNome, JanelaDoSeed, type ItemDoSeed } from "./JanelasDosGrupos";
import { agruparItens, contagens, sugeridosQueFaltam } from "./modelo";
import { montarRascunhoDoSeed, produtosDoSeed } from "./semente";
import { GRUPOS_SUGERIDOS, produtosDoGrupo, type ProdutoDoSeed } from "./sugeridos";
import { FILTRO_SEM_GRUPO, FILTRO_TODOS, type GrupoDeProjetos, type ItemAgrupavel } from "./tipos";
import { useGrupos } from "./usarGrupos";

/**
 * Lista com grupos (INF-26), a mesma para o Laboratório (Projetos) e para os Funis:
 * fichas de filtro com a contagem, um bloco por grupo que recolhe e expande, arrastar o cartão
 * para outro bloco e "Mover para" no menu do cartão. Só admin altera; os outros veem tudo.
 * Sem nenhum grupo criado a lista é uma só, igual a antes. Recolhido e filtro ficam neste navegador.
 */

const TIPO_ARRASTO = "application/x-lab-item";

export interface ContextoDoItem {
  /** Itens de menu "Mover para…" para somar às ações do cartão (vazio para quem não é admin). */
  itensDeMover: ItemDoMenu[];
}

interface Props<T extends ItemAgrupavel> {
  /** Nome da vista ("projetos" ou "funis"): separa o filtro e o recolhido guardados. */
  vista: string;
  itens: T[];
  busca?: string;
  renderItem: (item: T, ctx: ContextoDoItem) => ReactNode;
  /** Classes da grade de cartões de cada bloco. */
  classeDaGrade: string;
  /** Oferece "Montar funil a partir do seed" em cada grupo (só na vista de Funis). */
  oferecerSeed?: boolean;
  onAbrirProjeto?: (id: string) => void;
  /** Mostra quando a lista (sem grupos) está vazia. */
  vazio?: ReactNode;
}

export default function ListaAgrupada<T extends ItemAgrupavel>({ vista, itens, busca = "", renderItem, classeDaGrade, oferecerSeed, onAbrirProjeto, vazio }: Props<T>) {
  const g = useGrupos();
  const cliente = useQueryClient();
  const [filtroBruto, setFiltro] = useEstadoDaTela<string>(`laboratorio:grupos:${vista}:filtro`, FILTRO_TODOS, { validar: (v) => typeof v === "string" });
  const [recolhidos, setRecolhidos] = useEstadoDaTela<string[]>(`laboratorio:grupos:${vista}:recolhidos`, [], { validar: (v) => Array.isArray(v) });
  const [arrastando, setArrastando] = useState<string | null>(null);
  const [sobre, setSobre] = useState<string | null>(null);
  const [novo, setNovo] = useState(false);
  const [renomear, setRenomear] = useState<GrupoDeProjetos | null>(null);
  const [apagar, setApagar] = useState<GrupoDeProjetos | null>(null);
  const [seedDe, setSeedDe] = useState<GrupoDeProjetos | null>(null);

  const { registro, podeEditar } = g;
  const fichas = useMemo(() => contagens(registro, itens), [registro, itens]);
  // Filtro guardado de um grupo que não existe mais volta para Todos.
  const filtro = fichas.some((f) => f.id === filtroBruto) ? filtroBruto : FILTRO_TODOS;
  const secoes = useMemo(() => agruparItens(registro, itens, filtro, busca), [registro, itens, filtro, busca]);
  const faltam = sugeridosQueFaltam(registro, GRUPOS_SUGERIDOS);
  const temGrupos = registro.grupos.length > 0;
  const idsExistentes = useMemo(() => new Set(itens.map((i) => i.id)), [itens]);

  const alternar = (id: string) => setRecolhidos((r) => (r.includes(id) ? r.filter((x) => x !== id) : [...r, id]));
  const idDaSecao = (s: { grupo: GrupoDeProjetos | null }) => (s.grupo ? s.grupo.id : FILTRO_SEM_GRUPO);

  const mover = async (itemId: string, destino: string | null) => {
    if (!podeEditar) return;
    const atual = registro.atribuicoes[itemId] || null;
    const valido = atual && registro.grupos.some((x) => x.id === atual) ? atual : null;
    if (valido === destino) return;
    await g.mover([itemId], destino);
  };

  const menuDeMover = (item: T): ItemDoMenu[] => {
    if (!podeEditar || !temGrupos) return [];
    const atual = registro.atribuicoes[item.id] || null;
    const itensDoMenu: ItemDoMenu[] = registro.grupos
      .filter((x) => x.id !== atual)
      .map((x, i) => ({ rotulo: `Mover para ${x.nome}`, icone: <FolderInput className="h-4 w-4" />, aoEscolher: () => void mover(item.id, x.id), separadorAntes: i === 0 }));
    if (atual && registro.grupos.some((x) => x.id === atual)) itensDoMenu.push({ rotulo: "Tirar do grupo", icone: <FolderMinus className="h-4 w-4" />, aoEscolher: () => void mover(item.id, null) });
    return itensDoMenu;
  };

  const aoSoltar = (e: DragEvent, destino: string | null) => {
    const id = e.dataTransfer.getData(TIPO_ARRASTO) || arrastando;
    setSobre(null);
    setArrastando(null);
    if (!id || !podeEditar) return;
    e.preventDefault();
    void mover(id, destino);
  };

  const aoPassar = (e: DragEvent, alvo: string) => {
    if (!podeEditar || !arrastando) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    if (sobre !== alvo) setSobre(alvo);
  };

  // ---- seed
  const produtos = useMemo(() => (oferecerSeed ? produtosDoSeed() : []), [oferecerSeed]);
  const itensDoSeed = (lista: ProdutoDoSeed[]): ItemDoSeed[] =>
    lista.map((p) => {
      const proj = registro.sementes[p.id];
      return { ...p, projetoId: proj && idsExistentes.has(proj) ? proj : null };
    });
  const sugeridosDoSeed = seedDe ? produtosDoGrupo(seedDe.nome, produtos) : [];
  const outrosDoSeed = produtos.filter((p) => !sugeridosDoSeed.some((s) => s.id === p.id));
  const montar = async (produto: ProdutoDoSeed, grupo: GrupoDeProjetos) => {
    try {
      const { projetoId, nome } = await montarRascunhoDoSeed(produto.id);
      const erro = await g.registrarSemente(produto.id, projetoId, grupo.id);
      await cliente.invalidateQueries({ queryKey: chaveDosProjetos });
      if (!erro) toast.success(`Rascunho montado em ${grupo.nome}`, { description: nome });
    } catch (e) {
      toast.error("Não deu para montar o rascunho", { description: textoDoErro(e, "Tente de novo.") });
    }
  };

  const secaoVazia = (s: { grupo: GrupoDeProjetos | null }) =>
    podeEditar && s.grupo ? "Arraste um projeto para cá ou use “Mover para” no menu do cartão." : "Nenhum projeto aqui.";

  const grade = (lista: T[]) => (
    <div className={classeDaGrade} data-grade-do-grupo="" data-grade-de-projetos={vista === "projetos" ? "" : undefined}>
      {lista.map((item) => (
        <div
          key={item.id}
          className={juntar("min-w-0 transition-opacity", arrastando === item.id && "opacity-40")}
          draggable={podeEditar}
          onDragStart={(e) => { if (!podeEditar) return; e.dataTransfer.setData(TIPO_ARRASTO, item.id); e.dataTransfer.setData("text/plain", item.nome); e.dataTransfer.effectAllowed = "move"; setArrastando(item.id); }}
          onDragEnd={() => { setArrastando(null); setSobre(null); }}
          data-item-arrastavel={item.id}
        >
          {renderItem(item, { itensDeMover: menuDeMover(item) })}
        </div>
      ))}
    </div>
  );

  const mostrarBarra = temGrupos || podeEditar;
  const listaUnica = !temGrupos && filtro === FILTRO_TODOS;

  return (
    <div className="min-w-0 space-y-3" data-lista-agrupada={vista}>
      {mostrarBarra ? (
        <div className="flex min-w-0 flex-wrap items-center gap-2" data-barra-de-grupos="">
          {temGrupos ? (
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5" role="group" aria-label="Filtrar por grupo" data-fichas-de-grupo="">
              {fichas.filter((f) => f.total > 0 || f.id === FILTRO_TODOS || f.id === filtro).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  aria-pressed={filtro === f.id}
                  onClick={() => setFiltro(f.id)}
                  className={juntar("inline-flex h-9 items-center gap-2 rounded-full border px-3.5 text-[14px] font-medium transition-colors", filtro === f.id ? "border-[#111] bg-[#111] text-white" : "border-[#E4E7EA] bg-white text-[#2B2F33] hover:border-[#111]")}
                  data-filtro-de-grupo={f.id}
                >
                  {f.rotulo}
                  <span className={juntar("rounded-full px-1.5 text-[12px] tabular-nums", filtro === f.id ? "bg-white/20" : "bg-[#F1F3F5] text-[#5B6168]")} data-contagem-do-grupo={f.id}>{f.total}</span>
                </button>
              ))}
            </div>
          ) : (
            <p className="min-w-0 flex-1 text-[14px] text-[#6B7178]">Organize os projetos em grupos (por frente, produto ou cliente).</p>
          )}
          <div className="ml-auto flex shrink-0 flex-wrap items-center gap-2">
            {temGrupos ? (
              <button type="button" className="inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-[14px] text-[#5B6168] hover:bg-[#F1F3F5]" onClick={() => setRecolhidos(recolhidos.length >= secoes.length ? [] : secoes.map(idDaSecao))} data-recolher-todos="">
                {recolhidos.length >= secoes.length ? "Expandir todos" : "Recolher todos"}
              </button>
            ) : null}
            {podeEditar && faltam.length ? (
              <button type="button" className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#CFE8CF] bg-[#F1FAF1] px-3.5 text-[14px] font-medium text-[#007A00] hover:bg-[#E6F5E6]" onClick={() => void g.criarSugeridos(GRUPOS_SUGERIDOS)} data-criar-grupos-sugeridos="" title={`Cria: ${faltam.map((f) => f.nome).join(", ")}`}>
                <Sparkles className="h-4 w-4" aria-hidden="true" /> Criar grupos sugeridos
              </button>
            ) : null}
            {podeEditar ? (
              <button type="button" className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[#00A500] px-3.5 text-[14px] font-semibold text-white hover:brightness-95" onClick={() => setNovo(true)} data-novo-grupo="">
                <Plus className="h-4 w-4" aria-hidden="true" /> Novo grupo
              </button>
            ) : (
              <span className="inline-flex items-center gap-1 text-[12px] text-[#8A9097]" data-so-admin-altera=""><Lock className="h-3.5 w-3.5" aria-hidden="true" /> Só admin altera os grupos</span>
            )}
          </div>
        </div>
      ) : null}

      {g.erro ? <p className="rounded-[16px] bg-[#FFF4E5] px-4 py-2 text-[14px] text-[#8A5A00]" role="status" data-erro-ao-ler-grupos="">{g.erro} A lista aparece sem grupos. <button type="button" className="underline" onClick={g.recarregar}>Tentar de novo</button></p> : null}

      {listaUnica ? (
        secoes[0] && secoes[0].itens.length ? grade(secoes[0].itens) : (vazio ?? null)
      ) : (
        // Leva E: grupo vazio nesta aba não aparece (Projetos e Funis dividem os grupos); ao arrastar, todos viram alvo.
        secoes.filter((s) => s.itens.length > 0 || !!arrastando || (!!oferecerSeed && podeEditar && !!s.grupo) || (filtro !== FILTRO_TODOS && filtro === idDaSecao(s))).map((s) => {
          const id = idDaSecao(s);
          const fechado = recolhidos.includes(id);
          const alvo = s.grupo ? s.grupo.id : FILTRO_SEM_GRUPO;
          const doSeed = !!(oferecerSeed && podeEditar && s.grupo);
          return (
            <section
              key={id}
              className={juntar("min-w-0 rounded-[22px] border bg-white/70 p-2 transition-colors", sobre === alvo ? "border-[#00A500] bg-[#F1FAF1]" : "border-[#E9ECEF]")}
              onDragOver={(e) => aoPassar(e, alvo)}
              onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setSobre((x) => (x === alvo ? null : x)); }}
              onDrop={(e) => aoSoltar(e, s.grupo ? s.grupo.id : null)}
              data-secao-de-grupo={id}
              data-recolhida={fechado ? "" : undefined}
            >
              <header className="flex min-w-0 items-center gap-2 px-1.5 py-1">
                <button type="button" className="flex min-w-0 flex-1 items-center gap-2 rounded-xl px-1.5 py-1.5 text-left hover:bg-[#F6F7F8]" aria-expanded={!fechado} onClick={() => alternar(id)} data-alternar-grupo={id}>
                  {fechado ? <ChevronRight className="h-4 w-4 shrink-0 text-[#6B7178]" aria-hidden="true" /> : <ChevronDown className="h-4 w-4 shrink-0 text-[#6B7178]" aria-hidden="true" />}
                  <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: s.grupo?.cor || "#C3C8CD" }} aria-hidden="true" />
                  <span className="min-w-0 truncate text-[15px] font-semibold text-[#111]" data-nome-do-grupo="">{s.grupo ? s.grupo.nome : "Sem grupo"}</span>
                  <span className="rounded-full bg-[#F1F3F5] px-2 text-[12px] tabular-nums text-[#5B6168]" data-total-da-secao={id}>{s.itens.length}</span>
                </button>
                {doSeed ? (
                  <button type="button" className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-[#E4E7EA] bg-white px-3 text-[13px] font-medium text-[#2B2F33] hover:border-[#111]" onClick={() => setSeedDe(s.grupo)} data-montar-do-seed-do-grupo={id}>
                    <Rocket className="h-3.5 w-3.5" aria-hidden="true" /> Montar funil do seed
                  </button>
                ) : null}
                {podeEditar && s.grupo ? (
                  <MenuMais
                    rotulo={`Ações do grupo ${s.grupo.nome}`}
                    itens={[
                      { rotulo: "Renomear", icone: <Pencil className="h-4 w-4" />, aoEscolher: () => setRenomear(s.grupo) },
                      { rotulo: "Apagar grupo", icone: <Trash2 className="h-4 w-4" />, perigo: true, aoEscolher: () => setApagar(s.grupo) },
                    ]}
                  />
                ) : null}
              </header>
              {fechado ? null : s.itens.length ? <div className="px-1.5 pb-1.5 pt-1 lg:max-h-[640px] lg:overflow-y-auto lg:overscroll-contain" data-rolagem-do-grupo={id}>{grade(s.itens)}</div> : <p className="px-3 pb-3 pt-1 text-[14px] text-[#8A9097]" data-secao-vazia="">{busca ? "Nada neste grupo com essa busca." : secaoVazia(s)}</p>}
            </section>
          );
        })
      )}

      <JanelaDoNome aberta={novo} inicial="" titulo="Novo grupo" rotuloDoBotao="Criar grupo" onSalvar={(nome) => g.criar(nome)} onFechar={() => setNovo(false)} />
      <JanelaDoNome aberta={!!renomear} inicial={renomear?.nome || ""} titulo="Renomear grupo" rotuloDoBotao="Salvar nome" onSalvar={(nome) => (renomear ? g.renomear(renomear.id, nome) : Promise.resolve(null))} onFechar={() => setRenomear(null)} />
      <JanelaDeApagar grupo={apagar} total={apagar ? itens.filter((i) => registro.atribuicoes[i.id] === apagar.id).length : 0} onApagar={(id) => g.apagar(id)} onFechar={() => setApagar(null)} />
      <JanelaDoSeed grupo={seedDe} sugeridos={itensDoSeed(sugeridosDoSeed)} outros={itensDoSeed(outrosDoSeed)} onMontar={montar} onAbrir={(id) => { setSeedDe(null); onAbrirProjeto?.(id); }} onFechar={() => setSeedDe(null)} />
    </div>
  );
}
