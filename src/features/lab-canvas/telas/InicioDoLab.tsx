import { useLayoutEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { textoDoErro } from "@/lib/mesa/api";
import { ArrowUp, ArrowUpRight, Brush, Building2, Clapperboard, Globe, Images, ListChecks, Palette, Presentation, Rocket, Route, ShoppingBag, Sparkles, Store, TrendingUp, Workflow, type LucideIcon } from "lucide-react";
import { chaveDosProjetos, chaveDosProjetosArquivados, desarquivarProjeto, ehProjetoDeSistema, listarProjetos, listarProjetosArquivados } from "@/lib/laboratorio/api";
import { usd } from "@/lib/mesa/api";
import { useSemRolagemDaPagina } from "@/lib/laboratorio/semRolagemDaPagina";
import { useCreditosDoLab } from "@/components/laboratorio/CreditosDoLab";
import { juntar, superficie } from "@/components/sistema/estilos";
import GaleriaDeModelos from "./GaleriaDeModelos";
import IntakeTypeform from "./IntakeTypeform";

/**
 * Início novo do Laboratório (INF-24, fase 1): painel cinza, uma caixa de
 * pedido, atalhos que já abrem o intake estilo Typeform com o modelo certo, a
 * galeria de modelos prontos e os projetos recentes. As ferramentas que ainda
 * não migraram para o canvas novo abrem no formato atual (fase 2).
 */

interface Props {
  clientes: { id: string; nome: string }[];
  onAbrirProjeto: (id: string) => void;
  onClassico: () => void;
}

const ATALHOS: { rotulo: string; modelo: string | null; icone: LucideIcon }[] = [
  { rotulo: "Funil de venda", modelo: null, icone: Route },
  { rotulo: "Produto low ticket", modelo: "low-ticket", icone: ShoppingBag },
  { rotulo: "Tripwire", modelo: "tripwire", icone: TrendingUp },
  { rotulo: "Quiz de qualificação", modelo: "quiz", icone: ListChecks },
  { rotulo: "Webinar / lançamento", modelo: "webinar", icone: Presentation },
  { rotulo: "High ticket por call", modelo: "high-ticket", icone: Rocket },
];

const NO_FORMATO_ATUAL: { rotulo: string; icone: LucideIcon }[] = [
  { rotulo: "Montar empresa", icone: Building2 },
  { rotulo: "Carrossel", icone: Images },
  { rotulo: "Criativos", icone: Sparkles },
  { rotulo: "UGC e influência", icone: Clapperboard },
  { rotulo: "Marca e logo", icone: Brush },
  { rotulo: "Identidade visual", icone: Palette },
  { rotulo: "Sites e lead page", icone: Globe },
  { rotulo: "Loja / oferta", icone: Store },
];

function quando(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const dias = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(d).setHours(0, 0, 0, 0)) / 86400000);
  return dias <= 0 ? "hoje" : dias === 1 ? "ontem" : d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
}

/**
 * Altura que sobra da janela abaixo de onde o bloco começa: a página não rola, só o bloco por dentro.
 * Mede de novo quando a página muda de tamanho ou de modo (tela cheia liga/desliga): antes a medida
 * ficava velha ao entrar na tela cheia e o bloco branco terminava na metade (t145u, 08/12).
 */
function useAlturaQueSobra(ref: React.RefObject<HTMLElement>) {
  const [alto, setAlto] = useState<number | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    let quadro = 0;
    const medir = () => {
      cancelAnimationFrame(quadro);
      quadro = requestAnimationFrame(() => {
        const atual = ref.current;
        if (!atual) return;
        const pagina = atual.closest("[data-pagina-laboratorio]") as HTMLElement | null;
        const cheia = !!pagina && pagina.hasAttribute("data-tela-cheia");
        const reserva = cheia ? 14 : window.matchMedia("(min-width: 768px)").matches ? 14 : 72;
        setAlto(Math.max(420, Math.floor(window.innerHeight - atual.getBoundingClientRect().top - reserva)));
      });
    };
    medir();
    const t = window.setTimeout(medir, 350);
    window.addEventListener("resize", medir);
    const pagina = el.closest("[data-pagina-laboratorio]");
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(medir) : null;
    if (ro) { ro.observe(document.documentElement); if (pagina) ro.observe(pagina); if (el.parentElement) ro.observe(el.parentElement); }
    const mo = pagina && typeof MutationObserver !== "undefined" ? new MutationObserver(medir) : null;
    if (mo && pagina) mo.observe(pagina, { attributes: true, attributeFilter: ["data-tela-cheia", "class"] });
    return () => { cancelAnimationFrame(quadro); window.clearTimeout(t); window.removeEventListener("resize", medir); ro?.disconnect(); mo?.disconnect(); };
  }, [ref]);
  return alto;
}

export default function InicioDoLab({ clientes, onAbrirProjeto, onClassico }: Props) {
  useSemRolagemDaPagina(true);
  const bloco = useRef<HTMLDivElement>(null);
  const alto = useAlturaQueSobra(bloco);
  const [pedido, setPedido] = useState("");
  const [intake, setIntake] = useState<{ pedido: string; modelo: string | null } | null>(null);
  const [verArquivados, setVerArquivados] = useState(false);
  const cliente = useQueryClient();
  const projetos = useQuery({ queryKey: chaveDosProjetos, queryFn: listarProjetos, staleTime: 30_000 });
  const arquivados = useQuery({ queryKey: chaveDosProjetosArquivados, queryFn: listarProjetosArquivados, staleTime: 30_000, enabled: verArquivados });
  // Arquivados ficam de fora por padrão (e nunca entram os projetos de sistema, como os grupos).
  const recentes = (projetos.data || []).filter((p) => p.status === "ativo" && !ehProjetoDeSistema(p.nome));
  const desarquivar = async (id: string) => {
    try {
      await desarquivarProjeto(id);
      toast.success("Projeto desarquivado");
      void cliente.invalidateQueries({ queryKey: chaveDosProjetos });
      void cliente.invalidateQueries({ queryKey: chaveDosProjetosArquivados });
    } catch (e) {
      toast.error("Não deu para desarquivar", { description: textoDoErro(e) });
    }
  };
  const creditos = useCreditosDoLab();

  return (
    <div ref={bloco} className="overflow-y-auto overscroll-contain rounded-[28px] border border-[#D2D6DA] bg-[#DDE0E3] px-4 py-3 text-[#111] shadow-[0_1px_2px_rgba(17,17,17,.04),0_20px_60px_-40px_rgba(17,17,17,.35)] sm:px-8 sm:py-4" style={alto ? { height: alto } : undefined} data-inicio-novo-do-lab="" data-rolagem-do-inicio="">
      <div className="grid gap-3 pb-4 min-[1400px]:grid-cols-[minmax(0,1fr)_360px] min-[1400px]:pb-5" data-topo-do-inicio="">
      <section className="mx-auto flex w-full max-w-4xl flex-col justify-center text-center">
        <h2 className="text-[28px] font-semibold leading-tight tracking-[-0.02em] min-[1400px]:text-[36px]">O que vamos criar hoje?</h2>
        <form
          className={juntar(superficie.painel, "mx-auto mt-3 min-[1400px]:mt-4 flex w-full items-center gap-3 rounded-[28px] p-2 pl-6 text-left text-foreground focus-within:border-ring")}
          onSubmit={(e) => { e.preventDefault(); setIntake({ pedido, modelo: null }); }}
        >
          <textarea
            rows={1}
            value={pedido}
            onChange={(e) => setPedido(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); setIntake({ pedido, modelo: null }); } }}
            placeholder="Ex.: funil de entrada para o Pulso, com tráfego no Instagram e recuperação no WhatsApp"
            className="min-h-[52px] flex-1 resize-none bg-transparent py-3 text-[17px] sm:text-[18px] outline-none placeholder:text-muted-foreground"
            aria-label="O que vamos criar"
            data-pedido-novo=""
          />
          <button type="submit" className="flex h-[52px] w-[52px] shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground hover:brightness-95" aria-label="Começar">
            <ArrowUp className="h-6 w-6" />
          </button>
        </form>
        <div className="mt-3 flex flex-wrap justify-center gap-2 max-[1399px]:flex-nowrap max-[1399px]:justify-start max-[1399px]:overflow-x-auto max-[1399px]:pb-1">
          {ATALHOS.map((a) => (
            <button key={a.rotulo} type="button" onClick={() => setIntake({ pedido, modelo: a.modelo })} className="inline-flex h-10 shrink-0 items-center gap-2 whitespace-nowrap rounded-full border border-border bg-card shadow-card text-foreground px-4 text-[15px] font-medium transition-transform hover:-translate-y-0.5 hover:border-ring" data-atalho-novo={a.modelo || "funil"}>
              <a.icone className="h-[18px] w-[18px]" aria-hidden="true" /> {a.rotulo}
            </button>
          ))}
        </div>
      </section>

      <aside className="grid gap-3 sm:grid-cols-[240px_minmax(0,1fr)] min-[1400px]:flex min-[1400px]:flex-col" data-faixa-de-projetos="">
        <div className={juntar(superficie.painel, superficie.tinta, "flex items-center justify-between gap-3 rounded-[22px] px-5 py-2.5 min-[1400px]:py-3")}>
          <div>
            <p className="text-[12.5px] uppercase tracking-[0.08em] text-muted-foreground">Saldo do Laboratório</p>
            <p className="text-[13px] text-muted-foreground">Montar pelo modelo não gasta crédito.</p>
          </div>
          <p className="text-[26px] font-semibold tabular-nums text-primary">{creditos.data && creditos.data.disponivel ? usd(creditos.data.saldo_usd) : "—"}</p>
        </div>
        <div className={juntar(superficie.painel, "flex min-h-0 min-w-0 flex-1 items-center gap-3 rounded-[22px] px-4 py-2 text-foreground min-[1400px]:flex-col min-[1400px]:items-stretch min-[1400px]:gap-2 min-[1400px]:py-3")}>
          <div className="flex shrink-0 items-center justify-between gap-2">
            <p className="text-[15px] font-semibold">{verArquivados ? "Arquivados" : "Projetos recentes"}</p>
            <button type="button" aria-pressed={verArquivados} onClick={() => setVerArquivados((v) => !v)} className={`inline-flex h-7 items-center rounded-full border px-3 text-[12px] font-medium ${verArquivados ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-foreground hover:border-ring"}`} data-filtro-arquivados="">
              Arquivados
            </button>
          </div>
          <ul className="flex min-w-0 flex-1 gap-2 overflow-x-auto min-[1400px]:max-h-[112px] min-[1400px]:flex-col min-[1400px]:gap-1.5 min-[1400px]:overflow-y-auto min-[1400px]:overflow-x-hidden" data-lista-de-recentes={verArquivados ? "arquivados" : "ativos"}>
            {verArquivados
              ? (arquivados.data || []).map((p) => (
                <li key={p.id} className="min-w-0 max-w-[280px] shrink-0 min-[1400px]:max-w-none">
                  <div className={juntar(superficie.painel, "flex w-full items-center gap-2.5 rounded-[16px] px-3 py-1.5 text-foreground")}>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] font-medium text-muted-foreground">{p.nome}</span>
                      <span className="block truncate text-[12px] text-muted-foreground">{p.cliente_nome || "Livre"} · arquivado</span>
                    </span>
                    <button type="button" onClick={() => void desarquivar(p.id)} className="shrink-0 rounded-full border border-border bg-card shadow-card text-foreground px-3 py-1 text-[12px] font-medium hover:border-ring" data-desarquivar={p.id}>Desarquivar</button>
                  </div>
                </li>
              ))
              : recentes.slice(0, 8).map((p) => (
              <li key={p.id} className="min-w-0 max-w-[280px] shrink-0 min-[1400px]:max-w-none">
                <button type="button" onClick={() => onAbrirProjeto(p.id)} className={juntar(superficie.painel, "flex w-full items-center gap-2.5 rounded-2xl px-3 py-1.5 text-left text-foreground transition-transform hover:-translate-y-0.5")}>
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-muted/60"><Workflow className="h-[18px] w-[18px] text-primary" aria-hidden="true" /></span>
                  <span className="min-w-0">
                    <span className="block truncate text-[14.5px] font-medium">{p.nome}</span>
                    <span className="block truncate text-[12.5px] text-muted-foreground">{p.cliente_nome || "Livre"} · {quando(p.updated_at)}</span>
                  </span>
                </button>
              </li>
            ))}
            {verArquivados && arquivados.data && !arquivados.data.length ? <li className="text-[14px] text-muted-foreground">Nenhum projeto arquivado.</li> : null}
            {!verArquivados && projetos.data && !recentes.length ? <li className="text-[14px] text-muted-foreground">Nenhum projeto ainda.</li> : null}
          </ul>
        </div>
      </aside>
      </div>

      <section>
        <div className="mb-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h3 className="text-[22px] font-semibold">Funis prontos</h3>
          <p className="text-[15px] text-[#3D4247]">Pela escada de valor: gratuito, entrada, transição e valor agregado.</p>
        </div>
        <GaleriaDeModelos superficie="sistema" onEscolher={(m) => setIntake({ pedido, modelo: m.id })} />

        <div className="mb-3 mt-8 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h3 className="text-[22px] font-semibold">Outras criações</h3>
            <p className="text-[15px] text-[#3D4247]">Ainda no formato atual do Laboratório; passam para o canvas novo na próxima fase.</p>
          </div>
          <button type="button" onClick={onClassico} className="flex items-center gap-1.5 rounded-full border border-border bg-card shadow-card px-4 py-2 text-[14px] text-foreground transition-transform hover:-translate-y-0.5">
            Abrir o Início no formato atual <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {NO_FORMATO_ATUAL.map((f) => (
            <button key={f.rotulo} type="button" onClick={onClassico} className={juntar(superficie.painel, "flex items-center gap-3 rounded-2xl p-4 text-left text-[15px] font-medium text-foreground transition-transform hover:-translate-y-0.5")}>
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-muted/60 shadow-sm"><f.icone className="h-5 w-5" aria-hidden="true" /></span>
              {f.rotulo}
            </button>
          ))}
        </div>
      </section>

      {intake ? (
        <IntakeTypeform pedido={intake.pedido} modeloInicial={intake.modelo} clientes={clientes} onCancelar={() => setIntake(null)} onPronto={(id) => { setIntake(null); onAbrirProjeto(id); }} />
      ) : null}
    </div>
  );
}
