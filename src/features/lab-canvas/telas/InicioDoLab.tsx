import { useLayoutEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowUp, ArrowUpRight, Brush, Building2, Clapperboard, Globe, Images, ListChecks, Palette, Presentation, Rocket, Route, ShoppingBag, Sparkles, Store, TrendingUp, Workflow, type LucideIcon } from "lucide-react";
import { chaveDosProjetos, listarProjetos } from "@/lib/laboratorio/api";
import { usd } from "@/lib/mesa/api";
import { useSemRolagemDaPagina } from "@/lib/laboratorio/semRolagemDaPagina";
import { useCreditosDoLab } from "@/components/laboratorio/CreditosDoLab";
import GaleriaDeModelos from "./GaleriaDeModelos";
import IntakeTypeform from "./IntakeTypeform";

/**
 * Início novo do Laboratório (INF-24, fase 1): fundo branco, uma caixa de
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

/** Altura que sobra da janela abaixo de onde o bloco começa: a página não rola, só as listas de dentro. */
function useAlturaQueSobra(ref: React.RefObject<HTMLElement>) {
  const [alto, setAlto] = useState<number | null>(null);
  useLayoutEffect(() => {
    const medir = () => {
      const el = ref.current;
      if (!el) return;
      const reserva = window.matchMedia("(min-width: 768px)").matches ? 36 : 72;
      setAlto(Math.max(440, Math.floor(window.innerHeight - el.getBoundingClientRect().top - reserva)));
    };
    medir();
    const t = window.setTimeout(medir, 350);
    window.addEventListener("resize", medir);
    return () => { window.clearTimeout(t); window.removeEventListener("resize", medir); };
  }, [ref]);
  return alto;
}

export default function InicioDoLab({ clientes, onAbrirProjeto, onClassico }: Props) {
  useSemRolagemDaPagina(true);
  const bloco = useRef<HTMLDivElement>(null);
  const alto = useAlturaQueSobra(bloco);
  const [pedido, setPedido] = useState("");
  const [intake, setIntake] = useState<{ pedido: string; modelo: string | null } | null>(null);
  const projetos = useQuery({ queryKey: chaveDosProjetos, queryFn: listarProjetos, staleTime: 30_000 });
  const creditos = useCreditosDoLab();

  return (
    <div ref={bloco} className="flex flex-col overflow-hidden rounded-[32px] bg-white px-4 pt-4 text-[#111] shadow-[0_1px_2px_rgba(17,17,17,.04),0_20px_60px_-40px_rgba(17,17,17,.35)] sm:px-8 sm:pt-6" style={alto ? { height: alto } : undefined} data-inicio-novo-do-lab="">
      <section className="mx-auto w-full max-w-3xl shrink-0 pb-4 text-center">
        <h2 className="text-[28px] font-semibold leading-tight tracking-[-0.02em] sm:text-[36px]">O que vamos criar hoje?</h2>
        <form
          className="mx-auto mt-4 flex items-end gap-2 rounded-[28px] border border-[#E4E7EA] bg-white p-2 pl-5 text-left shadow-[0_12px_40px_-24px_rgba(17,17,17,.35)] focus-within:border-[#111]"
          onSubmit={(e) => { e.preventDefault(); setIntake({ pedido, modelo: null }); }}
        >
          <textarea
            rows={1}
            value={pedido}
            onChange={(e) => setPedido(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); setIntake({ pedido, modelo: null }); } }}
            placeholder="Ex.: funil de entrada para o Pulso, com tráfego no Instagram e recuperação no WhatsApp"
            className="min-h-[48px] flex-1 resize-none bg-transparent py-3 text-[16px] outline-none placeholder:text-[#9AA0A6]"
            aria-label="O que vamos criar"
            data-pedido-novo=""
          />
          <button type="submit" className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#00A500] text-white hover:brightness-95" aria-label="Começar">
            <ArrowUp className="h-5 w-5" />
          </button>
        </form>
        <div className="mt-3 flex flex-wrap justify-center gap-2">
          {ATALHOS.map((a) => (
            <button key={a.rotulo} type="button" onClick={() => setIntake({ pedido, modelo: a.modelo })} className="inline-flex h-10 items-center gap-2 rounded-full border border-[#E4E7EA] bg-white px-4 text-[13.5px] font-medium text-[#2B2F33] hover:border-[#111]" data-atalho-novo={a.modelo || "funil"}>
              <a.icone className="h-4 w-4" aria-hidden="true" /> {a.rotulo}
            </button>
          ))}
        </div>
      </section>

      <div className="grid min-h-0 flex-1 gap-6 lg:grid-cols-[1fr_300px]">
        <section className="min-h-0 overflow-y-auto overscroll-contain pb-6 pr-1" data-rolagem-da-galeria="">
          <div className="mb-3 flex items-end justify-between">
            <div>
              <h3 className="text-[20px] font-semibold">Funis prontos</h3>
              <p className="text-[13.5px] text-[#6B7178]">Pela escada de valor: gratuito, entrada, transição e valor agregado.</p>
            </div>
          </div>
          <GaleriaDeModelos onEscolher={(m) => setIntake({ pedido, modelo: m.id })} />

          <h3 className="mb-1 mt-8 text-[20px] font-semibold">Outras criações</h3>
          <p className="mb-3 text-[13.5px] text-[#6B7178]">Ainda no formato atual do Laboratório; passam para o canvas novo na próxima fase.</p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {NO_FORMATO_ATUAL.map((f) => (
              <button key={f.rotulo} type="button" onClick={onClassico} className="flex items-center gap-2.5 rounded-2xl border border-[#E9ECEF] bg-[#FAFAFB] p-3 text-left text-[13.5px] font-medium text-[#2B2F33] hover:border-[#B0B6BC]">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white shadow-sm"><f.icone className="h-4 w-4" aria-hidden="true" /></span>
                {f.rotulo}
              </button>
            ))}
          </div>
        </section>

        <aside className="min-h-0 space-y-4 overflow-y-auto overscroll-contain pb-6" data-rolagem-lateral-do-inicio="">
          <div className="rounded-[24px] bg-[#111] p-4 text-white">
            <p className="text-[12px] uppercase tracking-[0.08em] text-white/60">Saldo do Laboratório</p>
            <p className="mt-1 text-[28px] font-semibold tabular-nums text-[#00A500]">{creditos.data && creditos.data.disponivel ? usd(creditos.data.saldo_usd) : "—"}</p>
            <p className="text-[12px] text-white/60">Montar pelo modelo não gasta crédito.</p>
          </div>
          <div className="rounded-[24px] border border-[#E9ECEF] p-4">
            <p className="mb-2 text-[15px] font-semibold">Projetos recentes</p>
            <ul className="space-y-1">
              {(projetos.data || []).slice(0, 8).map((p) => (
                <li key={p.id}>
                  <button type="button" onClick={() => onAbrirProjeto(p.id)} className="flex w-full items-center gap-2.5 rounded-xl px-2 py-2 text-left hover:bg-[#F6F7F8]">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#F1FBF1]"><Workflow className="h-4 w-4 text-[#007A00]" aria-hidden="true" /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13.5px] font-medium">{p.nome}</span>
                      <span className="block truncate text-[12px] text-[#6B7178]">{p.cliente_nome || "Livre"}</span>
                    </span>
                    <span className="text-[11.5px] text-[#9AA0A6]">{quando(p.updated_at)}</span>
                  </button>
                </li>
              ))}
              {projetos.data && !projetos.data.length ? <li className="text-[13px] text-[#9AA0A6]">Nenhum projeto ainda.</li> : null}
            </ul>
          </div>
          <button type="button" onClick={onClassico} className="flex w-full items-center justify-between rounded-2xl border border-[#E9ECEF] px-4 py-3 text-[13px] text-[#3D4247] hover:bg-[#F6F7F8]">
            Abrir o Início no formato atual <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </aside>
      </div>

      {intake ? (
        <IntakeTypeform pedido={intake.pedido} modeloInicial={intake.modelo} clientes={clientes} onCancelar={() => setIntake(null)} onPronto={(id) => { setIntake(null); onAbrirProjeto(id); }} />
      ) : null}
    </div>
  );
}
