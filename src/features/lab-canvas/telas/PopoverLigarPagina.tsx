import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { ImagePlus, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { urlValida } from "../../../../supabase/functions/mcp-server/modulos/links-do-cliente";
import { patchDaImagem, patchDoLink, removerLink, useOpcoesDeLink, type ContextoDoLink } from "../ligar-pagina";
import { linkProprioDaPagina } from "../miniaturas";
import { subirCapa } from "../subir-capa";
import type { EtapaDoMapa } from "../tipos";

function Lista({ e, contexto, salvar }: { e: EtapaDoMapa; contexto: ContextoDoLink; salvar: (p: Partial<EtapaDoMapa>) => void }) {
  const [busca, setBusca] = useState("");
  const { grupos, carregando, lendo } = useOpcoesDeLink(e, contexto, busca);
  return <section className="space-y-1">
    <p className="font-semibold">Escolher da lista</p>
    {grupos.total > 6 || busca ? <input aria-label="Buscar link" placeholder="Buscar link" value={busca} onChange={ev => setBusca(ev.target.value)} className="h-9 w-full rounded-lg border border-[#D9DDE1] px-2 focus:outline-none focus:ring-2 focus:ring-[#00A500]/50" /> : null}
    <div className="max-h-40 overflow-y-auto">
      {[...grupos.daBase, ...grupos.detectadas].map(op => <button type="button" key={op.chave} data-pop-opcao={op.chave} onClick={() => salvar({ ...patchDoLink(e, op), imagem: null })} className="block w-full rounded-lg p-2 text-left hover:bg-[#F3F5F6]">
        <span className="block truncate font-semibold">{op.rotulo}</span><span className="block truncate text-[12px] text-[#4A5057]">{op.link}</span>
      </button>)}
      {carregando || lendo ? <p>Procurando no painel…</p> : grupos.total === 0 ? <p className="text-[#4A5057]">Nenhum link encontrado.</p> : null}
    </div>
  </section>;
}

export default function PopoverLigarPagina({ e, ancora, contexto, onLigar, fechar }: {
  e: EtapaDoMapa; ancora: HTMLElement; contexto?: ContextoDoLink;
  onLigar: (p: Partial<EtapaDoMapa>) => void; fechar: () => void;
}) {
  const caixa = useRef<HTMLDivElement>(null);
  const montado = useRef(true);
  useEffect(() => { montado.current = true; return () => { montado.current = false; }; }, []);
  const atual = linkProprioDaPagina(e);
  const [colado, setColado] = useState("");
  const [enviando, setEnviando] = useState(false);
  const link = urlValida(colado);
  useEffect(() => {
    let frame: number;
    const posicionar = () => {
      const r = ancora.getBoundingClientRect();
      const el = caixa.current;
      if (el) {
        el.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - el.offsetWidth - 8))}px`;
        el.style.top = `${Math.max(8, Math.min(r.bottom + 8, window.innerHeight - el.offsetHeight - 8))}px`;
      }
      frame = requestAnimationFrame(posicionar);
    };
    posicionar();
    const fora = (ev: PointerEvent) => { if (!caixa.current?.contains(ev.target as Node) && !ancora.contains(ev.target as Node)) fechar(); };
    const esc = (ev: KeyboardEvent) => { if (ev.key === "Escape") { ev.stopPropagation(); fechar(); if (ancora.isConnected) ancora.focus({ preventScroll: true }); } };
    document.addEventListener("pointerdown", fora, true);
    document.addEventListener("keydown", esc, true);
    return () => { cancelAnimationFrame(frame); document.removeEventListener("pointerdown", fora, true); document.removeEventListener("keydown", esc, true); };
  }, [ancora, fechar]);
  const salvar = (patch: Partial<EtapaDoMapa>) => { onLigar(patch); fechar(); };
  const colar = () => { if (link) salvar({ ...patchDoLink(e, { link, origem: "colado" }), imagem: null }); };
  return createPortal(<div ref={caixa} role="dialog" aria-label="Ligar página" data-popover-ligar={e.id} data-sem-roda=""
    onPointerDown={ev => ev.stopPropagation()} onClick={ev => ev.stopPropagation()} onDoubleClick={ev => ev.stopPropagation()} onWheel={ev => ev.stopPropagation()} onContextMenu={ev => ev.stopPropagation()} onKeyDown={ev => ev.stopPropagation()}
    className="fixed z-[100] w-[300px] max-w-[calc(100vw-16px)] max-h-[calc(100dvh-16px)] space-y-3 overflow-y-auto rounded-xl border border-[#E4E7EA] bg-white p-3 text-[13px] text-[#111] shadow-xl">
    <div className="flex items-center justify-between"><span className="text-[14px] font-semibold">Ligar página</span><button type="button" aria-label="Fechar" onClick={() => { fechar(); if (ancora.isConnected) ancora.focus({ preventScroll: true }); }} className="rounded-lg p-1 text-[#4A5057] hover:bg-[#F3F5F6]" data-pop-fechar=""><X className="h-4 w-4" aria-hidden="true" /></button></div>
    {atual || e.imagem ? <div className="flex items-center gap-2"><span className="min-w-0 flex-1 truncate" title={atual || e.imagem || ""}>{atual || "Imagem ligada"}</span><button type="button" data-pop-remover="" onClick={() => salvar(removerLink(e))} className="rounded-full border border-[#F3C7C7] px-2 py-0.5 text-[12px] font-semibold text-[#B42318] hover:bg-[#FFF5F5]">Remover</button></div> : null}
    <section><label className="font-semibold" htmlFor={`colar-${e.id}`}>Colar link</label>
      <div className="mt-1 flex gap-1.5"><input autoFocus id={`colar-${e.id}`} data-pop-colar="" value={colado} onChange={ev => setColado(ev.target.value)} onKeyDown={ev => { if (ev.key === "Enter") { ev.preventDefault(); colar(); } }} placeholder="https://…" inputMode="url" className="h-10 min-w-0 flex-1 rounded-lg border border-[#D9DDE1] px-2 focus:outline-none focus:ring-2 focus:ring-[#00A500]/50" />
        <button type="button" data-pop-usar="" disabled={!link} onClick={colar} className="rounded-lg bg-[#00A500] px-3 font-semibold text-white disabled:opacity-40">Ligar</button></div>
    </section>
    {contexto ? <Lista e={e} contexto={contexto} salvar={salvar} /> : null}
    <label className="block space-y-1 font-semibold">Subir imagem
      <span className={`flex h-10 w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-dashed border-[#B8BFC6] bg-[#F6F7F8] text-[13px] font-semibold text-[#3D4247] hover:border-[#00A500] ${enviando ? "opacity-50" : ""}`} data-pop-imagem-botao="">
        <ImagePlus className="h-4 w-4" aria-hidden="true" />{enviando ? "Enviando…" : "Escolher imagem do computador"}
      </span>
      <input type="file" accept="image/*" data-pop-imagem="" disabled={enviando} className="sr-only" onChange={async ev => {
        const arquivo = ev.target.files?.[0];
        ev.target.value = "";
        if (!arquivo) return;
        setEnviando(true);
        try { const imagem = await subirCapa(supabase, arquivo, contexto?.projetoId ?? null, e.id); if (montado.current) salvar(patchDaImagem(e, imagem)); }
        catch (erro) { toast.error(erro instanceof Error ? erro.message : "Não deu para subir a imagem."); }
        finally { if (montado.current) setEnviando(false); }
      }} />
    </label>
  </div>, document.body);
}
