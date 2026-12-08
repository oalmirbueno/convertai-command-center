import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Check, Copy, ExternalLink, Globe, Link2, Loader2, Package, Pencil, Plus, Trash2, Users, X } from "lucide-react";
import { toast } from "sonner";
import { botao, campo, juntar, texto } from "@/components/sistema/estilos";
import { useLinksDoCliente, useSalvarLinks } from "@/lib/linksDoCliente";
import {
  idNovo,
  linkDaRede,
  problemaDoLink,
  REDES,
  ROTULO_DA_REDE,
  ROTULO_DO_GRUPO,
  TIPOS_DE_GRUPO,
  tipoDoGrupoPeloLink,
  urlValida,
  type GrupoDoCliente,
  type LinksDoCliente,
  type ProdutoDoCliente,
  type Rede,
  type RedeDoCliente,
  type TipoDeGrupo,
} from "../../../supabase/functions/mcp-server/modulos/links-do-cliente";

/**
 * Links e ativos do cliente (leva C, t146u: "deixar dentro do cadastro do cliente todos os links
 * dos grupos, do WhatsApp, comunidades, além do link das landing pages dos produtos").
 * Uma lista enxuta por grupo; cada linha abre para editar ali mesmo e salva sozinha.
 * Fonte única: profiles.services_config.links. O Lab e a Mesa leem daqui.
 */

type Aberto = { tipo: "produto" | "grupo" | "rede"; id: string } | null;

// Linha de lista do sistema (sem caixa): mais leve que um cartão por link.
const linha = "flex min-w-0 items-center rounded-lg px-2 py-2 transition-colors hover:bg-muted/40";
const editor = "rounded-md bg-muted/60 p-3";
const hostDe = (l: string | null) => {
  if (!l) return "";
  try { const u = new URL(l); return `${u.hostname.replace(/^www\./, "")}${u.pathname !== "/" ? u.pathname : ""}`; } catch { return l; }
};

function LinkCurto({ href, rotulo }: { href: string | null; rotulo?: string }) {
  if (!href) return <span className={juntar(texto.auxiliar, "italic")}>sem link</span>;
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex min-w-0 max-w-full items-center text-[12px] leading-4 text-muted-foreground hover:text-foreground" title={href} data-link-do-ativo="">
      <span className="truncate">{rotulo ? `${rotulo} · ` : ""}{hostDe(href)}</span>
      <ExternalLink className="ml-1 h-3 w-3 shrink-0" aria-hidden="true" />
    </a>
  );
}

function Copiar({ valor }: { valor: string | null }) {
  if (!valor) return null;
  return (
    <button type="button" className={botao.icone} aria-label="Copiar o link" title="Copiar o link" onClick={() => { void navigator.clipboard?.writeText(valor).then(() => toast.success("Link copiado")).catch(() => toast.error("Não deu para copiar")); }}>
      <Copy className="h-4 w-4" />
    </button>
  );
}

function Campo({ rotulo, valor, onValor, placeholder, erro, largura }: { rotulo: string; valor: string; onValor: (v: string) => void; placeholder?: string; erro?: string | null; largura?: string }) {
  return (
    <label className={juntar("block min-w-0", largura)}>
      <span className={texto.rotulo}>{rotulo}</span>
      <input className={juntar(campo, "mt-1", erro ? "border-destructive" : "")} value={valor} placeholder={placeholder} onChange={(e) => onValor(e.target.value)} aria-invalid={erro ? true : undefined} />
      {erro ? <span className="mt-1 block text-[11px] leading-4 text-destructive">{erro}</span> : null}
    </label>
  );
}

function Grupo({ icone, titulo, quantos, onAdicionar, children, vazio, dado }: { icone: ReactNode; titulo: string; quantos: number; onAdicionar?: () => void; children: ReactNode; vazio: string; dado: string }) {
  return (
    <section className="min-w-0" data-grupo-de-links={dado}>
      <div className="mb-2 flex min-w-0 items-center">
        <span className="mr-2 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-muted text-foreground">{icone}</span>
        <h3 className="min-w-0 flex-1 truncate text-[15px] font-semibold leading-5 text-foreground">{titulo} <span className="font-normal text-muted-foreground">· {quantos}</span></h3>
        {onAdicionar ? (
          <button type="button" className={juntar(botao.discreto, "h-8 px-2.5 text-[12px]")} onClick={onAdicionar} data-adicionar-link={dado}>
            <Plus className="mr-1 h-4 w-4" /> Adicionar
          </button>
        ) : null}
      </div>
      <div className="-mx-2 min-w-0 divide-y divide-border/50">{quantos ? children : <p className={juntar(texto.auxiliar, "mx-2 rounded-lg border border-dashed border-border px-3 py-2.5")}>{vazio}</p>}</div>
    </section>
  );
}

function Acoes({ onEditar, onApagar, link, nome }: { onEditar: () => void; onApagar: () => void; link: string | null; nome: string }) {
  return (
    <div className="ml-2 flex shrink-0 items-center">
      <Copiar valor={link} />
      <button type="button" className={botao.icone} onClick={onEditar} aria-label={`Editar ${nome}`} title="Editar"><Pencil className="h-4 w-4" /></button>
      <button type="button" className={botao.icone} onClick={onApagar} aria-label={`Tirar ${nome}`} title="Tirar da lista"><Trash2 className="h-4 w-4" /></button>
    </div>
  );
}

function Rodape({ onCancelar, onSalvar, salvando, podeSalvar }: { onCancelar: () => void; onSalvar: () => void; salvando: boolean; podeSalvar: boolean }) {
  return (
    <div className="mt-2 flex items-center justify-end">
      <button type="button" className={juntar(botao.discreto, "h-8 px-3 text-[12px]")} onClick={onCancelar}><X className="mr-1 h-4 w-4" />Cancelar</button>
      <button type="button" className={juntar(botao.primario, "ml-2 h-8 px-3 text-[12px]")} onClick={onSalvar} disabled={!podeSalvar || salvando} data-salvar-link="">
        {salvando ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Check className="mr-1 h-4 w-4" />}Salvar
      </button>
    </div>
  );
}

function EditorDeProduto({ inicial, onSalvar, onCancelar, salvando }: { inicial: ProdutoDoCliente; onSalvar: (p: ProdutoDoCliente) => void; onCancelar: () => void; salvando: boolean }) {
  const [nome, setNome] = useState(inicial.nome === "Produto sem nome" ? "" : inicial.nome);
  const [landing, setLanding] = useState(inicial.landing || "");
  const [checkout, setCheckout] = useState(inicial.checkout || "");
  const [preco, setPreco] = useState(inicial.preco || "");
  const eL = problemaDoLink(landing), eC = problemaDoLink(checkout);
  const ok = !!nome.trim() && !eL && !eC;
  return (
    <div className={editor} data-editor-de-link="produto">
      <div className="grid grid-cols-12 gap-2">
        <Campo rotulo="Produto" valor={nome} onValor={setNome} placeholder="Ex.: Mentoria Pulso" largura="col-span-12 sm:col-span-8" />
        <Campo rotulo="Preço (opcional)" valor={preco} onValor={setPreco} placeholder="R$ 497" largura="col-span-12 sm:col-span-4" />
        <Campo rotulo="Landing page" valor={landing} onValor={setLanding} placeholder="https://site.com/produto" erro={eL} largura="col-span-12 sm:col-span-6" />
        <Campo rotulo="Checkout (opcional)" valor={checkout} onValor={setCheckout} placeholder="https://pay.kiwify.com.br/..." erro={eC} largura="col-span-12 sm:col-span-6" />
      </div>
      <Rodape onCancelar={onCancelar} salvando={salvando} podeSalvar={ok} onSalvar={() => onSalvar({ ...inicial, nome: nome.trim(), landing: urlValida(landing), checkout: urlValida(checkout), preco: preco.trim() || null })} />
    </div>
  );
}

function EditorDeGrupo({ inicial, onSalvar, onCancelar, salvando }: { inicial: GrupoDoCliente; onSalvar: (g: GrupoDoCliente) => void; onCancelar: () => void; salvando: boolean }) {
  const [tipo, setTipo] = useState<TipoDeGrupo>(inicial.tipo);
  const [nome, setNome] = useState(inicial.nome);
  const [link, setLink] = useState(inicial.link);
  const erro = link.trim() ? problemaDoLink(link) : "Cole o link de convite.";
  const mudarLink = (v: string) => { setLink(v); const u = urlValida(v); if (u && tipo === "comunidade") setTipo(tipoDoGrupoPeloLink(u)); };
  return (
    <div className={editor} data-editor-de-link="grupo">
      <div className="grid grid-cols-12 gap-2">
        <label className="col-span-12 block min-w-0 sm:col-span-4">
          <span className={texto.rotulo}>Tipo</span>
          <select className={juntar(campo, "mt-1")} value={tipo} onChange={(e) => setTipo(e.target.value as TipoDeGrupo)}>
            {TIPOS_DE_GRUPO.map((t) => <option key={t} value={t}>{ROTULO_DO_GRUPO[t]}</option>)}
          </select>
        </label>
        <Campo rotulo="Nome" valor={nome} onValor={setNome} placeholder="Ex.: Alunos Pulso" largura="col-span-12 sm:col-span-8" />
        <Campo rotulo="Link de convite" valor={link} onValor={mudarLink} placeholder="https://chat.whatsapp.com/..." erro={link.trim() ? erro : null} largura="col-span-12" />
      </div>
      <Rodape onCancelar={onCancelar} salvando={salvando} podeSalvar={!erro} onSalvar={() => onSalvar({ ...inicial, tipo, nome: nome.trim() || ROTULO_DO_GRUPO[tipo], link: urlValida(link) as string })} />
    </div>
  );
}

function EditorDeRede({ inicial, onSalvar, onCancelar, salvando }: { inicial: RedeDoCliente; onSalvar: (r: RedeDoCliente) => void; onCancelar: () => void; salvando: boolean }) {
  const [rede, setRede] = useState<Rede>(inicial.rede);
  const [entrada, setEntrada] = useState(inicial.link ? (inicial.usuario ? `@${inicial.usuario}` : inicial.link) : "");
  const r = linkDaRede(rede, entrada);
  const erro = entrada.trim() && !r ? "Use @usuario ou o link completo." : null;
  return (
    <div className={editor} data-editor-de-link="rede">
      <div className="grid grid-cols-12 gap-2">
        <label className="col-span-12 block min-w-0 sm:col-span-4">
          <span className={texto.rotulo}>Rede</span>
          <select className={juntar(campo, "mt-1")} value={rede} onChange={(e) => setRede(e.target.value as Rede)}>
            {REDES.map((x) => <option key={x} value={x}>{ROTULO_DA_REDE[x]}</option>)}
          </select>
        </label>
        <Campo rotulo="@usuario ou link" valor={entrada} onValor={setEntrada} placeholder="@marca ou https://..." erro={erro} largura="col-span-12 sm:col-span-8" />
      </div>
      {r ? <p className={juntar(texto.auxiliar, "mt-1.5 truncate")}>Vai ficar: {r.link}</p> : null}
      <Rodape onCancelar={onCancelar} salvando={salvando} podeSalvar={!!r} onSalvar={() => r && onSalvar({ id: inicial.id, rede, link: r.link, usuario: r.usuario })} />
    </div>
  );
}

export default function LinksEAtivos({ clientId, titulo = true }: { clientId: string; titulo?: boolean }) {
  const { links, redes, carregando, erro } = useLinksDoCliente(clientId);
  const salvar = useSalvarLinks(clientId);
  const [aberto, setAberto] = useState<Aberto>(null);
  const [rascunho, setRascunho] = useState<LinksDoCliente>(links);
  const [salvando, setSalvando] = useState(false);
  useEffect(() => { if (!aberto) setRascunho(links); }, [links, aberto]);

  const daConexao = useMemo(() => redes.filter((r) => r.origem === "conexao"), [redes]);

  const gravar = async (proximo: LinksDoCliente, msg: string) => {
    setSalvando(true);
    try {
      const salvo = await salvar(proximo);
      setRascunho(salvo);
      setAberto(null);
      toast.success(msg);
    } catch (e) {
      toast.error((e as Error)?.message || "Não deu para salvar agora.");
    } finally {
      setSalvando(false);
    }
  };
  const trocar = <K extends "produtos" | "grupos" | "redes">(k: K, item: LinksDoCliente[K][number]) => {
    const atual = rascunho[k] as LinksDoCliente[K][number][];
    const existe = atual.some((x) => x.id === item.id);
    return { ...rascunho, [k]: existe ? atual.map((x) => (x.id === item.id ? item : x)) : [...atual, item] } as LinksDoCliente;
  };
  const tirar = (k: "produtos" | "grupos" | "redes", id: string, nome: string) => {
    if (!window.confirm(`Tirar "${nome}" dos links do cliente?`)) return;
    void gravar({ ...rascunho, [k]: (rascunho[k] as { id: string }[]).filter((x) => x.id !== id) } as LinksDoCliente, "Tirado da lista");
  };

  if (carregando) return <p className={texto.auxiliar} role="status">Lendo os links do cliente…</p>;
  if (erro) return <p className={juntar(texto.auxiliar, "text-destructive")}>Não deu para ler os links agora.</p>;

  const novoProduto: ProdutoDoCliente = { id: idNovo("prod"), nome: "", landing: null, checkout: null, preco: null };
  const novoGrupo: GrupoDoCliente = { id: idNovo("grp"), tipo: "whatsapp_grupo", nome: "", link: "" };
  const novaRede: RedeDoCliente = { id: idNovo("rede"), rede: "instagram", link: "", usuario: null };
  const produtoAberto = aberto?.tipo === "produto" ? rascunho.produtos.find((p) => p.id === aberto.id) || (aberto.id.startsWith("prod") ? { ...novoProduto, id: aberto.id } : null) : null;
  const grupoAberto = aberto?.tipo === "grupo" ? rascunho.grupos.find((p) => p.id === aberto.id) || { ...novoGrupo, id: aberto.id } : null;
  const redeAberta = aberto?.tipo === "rede" ? rascunho.redes.find((p) => p.id === aberto.id) || { ...novaRede, id: aberto.id } : null;
  const novos = (t: "produto" | "grupo" | "rede", lista: { id: string }[]) => (aberto?.tipo === t && !lista.some((x) => x.id === aberto.id) ? 1 : 0);

  return (
    <div className="min-w-0 space-y-5" data-links-e-ativos="">
      {titulo ? (
        <div className="flex min-w-0 items-center">
          <Link2 className="mr-2 h-5 w-5 shrink-0 text-foreground" aria-hidden="true" />
          <div className="min-w-0">
            <h2 className={texto.tituloSecao}>Links e ativos</h2>
            <p className={texto.auxiliar}>Lab, Mesa e agentes puxam daqui. Mudou aqui, muda em todo lugar.</p>
          </div>
        </div>
      ) : null}

      <Grupo icone={<Package className="h-4 w-4" />} titulo="Produtos e páginas" quantos={rascunho.produtos.length + novos("produto", rascunho.produtos)} onAdicionar={aberto ? undefined : () => setAberto({ tipo: "produto", id: novoProduto.id })} vazio="Nenhum produto ainda. Adicione o nome, a landing page e o checkout." dado="produtos">
        {rascunho.produtos.map((p) => aberto?.tipo === "produto" && aberto.id === p.id ? (
          <EditorDeProduto key={p.id} inicial={p} salvando={salvando} onCancelar={() => setAberto(null)} onSalvar={(x) => void gravar(trocar("produtos", x), "Produto salvo")} />
        ) : (
          <div key={p.id} className={linha} data-link-produto={p.id}>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-medium leading-5 text-foreground">{p.nome}{p.preco ? <span className="ml-1.5 font-normal text-muted-foreground">{p.preco}</span> : null}</p>
              <div className="flex min-w-0 flex-wrap items-center">
                <span className="mr-3 min-w-0 max-w-full"><LinkCurto href={p.landing} rotulo="Página" /></span>
                {p.checkout ? <span className="min-w-0 max-w-full"><LinkCurto href={p.checkout} rotulo="Checkout" /></span> : null}
              </div>
            </div>
            <Acoes nome={p.nome} link={p.landing || p.checkout} onEditar={() => setAberto({ tipo: "produto", id: p.id })} onApagar={() => tirar("produtos", p.id, p.nome)} />
          </div>
        ))}
        {produtoAberto && !rascunho.produtos.some((p) => p.id === produtoAberto.id) ? (
          <EditorDeProduto inicial={produtoAberto} salvando={salvando} onCancelar={() => setAberto(null)} onSalvar={(x) => void gravar(trocar("produtos", x), "Produto salvo")} />
        ) : null}
      </Grupo>

      <Grupo icone={<Users className="h-4 w-4" />} titulo="Grupos e comunidades" quantos={rascunho.grupos.length + novos("grupo", rascunho.grupos)} onAdicionar={aberto ? undefined : () => setAberto({ tipo: "grupo", id: novoGrupo.id })} vazio="Nenhum grupo ainda. Cole o link de convite do WhatsApp, da comunidade ou do canal." dado="grupos">
        {rascunho.grupos.map((g) => aberto?.tipo === "grupo" && aberto.id === g.id ? (
          <EditorDeGrupo key={g.id} inicial={g} salvando={salvando} onCancelar={() => setAberto(null)} onSalvar={(x) => void gravar(trocar("grupos", x), "Grupo salvo")} />
        ) : (
          <div key={g.id} className={linha} data-link-grupo={g.id}>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-medium leading-5 text-foreground">{g.nome} <span className="font-normal text-muted-foreground">· {ROTULO_DO_GRUPO[g.tipo]}</span></p>
              <LinkCurto href={g.link} />
            </div>
            <Acoes nome={g.nome} link={g.link} onEditar={() => setAberto({ tipo: "grupo", id: g.id })} onApagar={() => tirar("grupos", g.id, g.nome)} />
          </div>
        ))}
        {grupoAberto && !rascunho.grupos.some((g) => g.id === grupoAberto.id) ? (
          <EditorDeGrupo inicial={grupoAberto} salvando={salvando} onCancelar={() => setAberto(null)} onSalvar={(x) => void gravar(trocar("grupos", x), "Grupo salvo")} />
        ) : null}
      </Grupo>

      <Grupo icone={<Globe className="h-4 w-4" />} titulo="Instagram, redes e site" quantos={rascunho.redes.length + daConexao.length + novos("rede", rascunho.redes)} onAdicionar={aberto ? undefined : () => setAberto({ tipo: "rede", id: novaRede.id })} vazio="Nenhuma rede ainda. Digite o @ ou cole o link." dado="redes">
        {rascunho.redes.map((r) => aberto?.tipo === "rede" && aberto.id === r.id ? (
          <EditorDeRede key={r.id} inicial={r} salvando={salvando} onCancelar={() => setAberto(null)} onSalvar={(x) => void gravar(trocar("redes", x), "Rede salva")} />
        ) : (
          <div key={r.id} className={linha} data-link-rede={r.id}>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-medium leading-5 text-foreground">{ROTULO_DA_REDE[r.rede]}{r.usuario ? <span className="ml-1.5 font-normal text-muted-foreground">@{r.usuario}</span> : null}</p>
              <LinkCurto href={r.link} />
            </div>
            <Acoes nome={ROTULO_DA_REDE[r.rede]} link={r.link} onEditar={() => setAberto({ tipo: "rede", id: r.id })} onApagar={() => tirar("redes", r.id, ROTULO_DA_REDE[r.rede])} />
          </div>
        ))}
        {redeAberta && !rascunho.redes.some((r) => r.id === redeAberta.id) ? (
          <EditorDeRede inicial={redeAberta} salvando={salvando} onCancelar={() => setAberto(null)} onSalvar={(x) => void gravar(trocar("redes", x), "Rede salva")} />
        ) : null}
        {daConexao.map((r) => (
          <div key={r.id} className={juntar(linha, "bg-muted/40")} data-link-rede-conexao={r.id}>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-medium leading-5 text-foreground">{ROTULO_DA_REDE[r.rede]}{r.usuario ? <span className="ml-1.5 font-normal text-muted-foreground">@{r.usuario}</span> : null}<span className="ml-2 rounded-full bg-card px-2 py-0.5 text-[11px] font-medium text-muted-foreground">da conexão</span></p>
              <LinkCurto href={r.link} />
            </div>
            <div className="ml-2 flex shrink-0 items-center"><Copiar valor={r.link} /></div>
          </div>
        ))}
      </Grupo>
    </div>
  );
}
