import { useState } from "react";
import { ArrowUpRight, CalendarPlus, Check, ClipboardCopy, Loader2, Lock, Mail, Megaphone, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import type { EtapaDoMapa, MapaDoLab } from "../tipos";

/**
 * "Rodar conforme o funil" (v4, leva B): cada etapa dispara uma ação que o painel JÁ tem, e tudo
 * nasce RASCUNHO / aguardando aprovação. Daqui nada publica anúncio, mexe em verba, envia WhatsApp ou
 * e-mail para cliente, nem liga nada.
 * - Mesa Ads: leva a copy do nó para o fluxo da Mesa Ads (o rascunho nasce lá e passa pela trava de
 *   aprovação de anúncio que já existe). Nenhuma chamada de escrita sai desta tela.
 * - Agenda: cria um post em RASCUNHO (production_status "draft", sem publicação e sem data) pelo
 *   mesmo RPC que a Agenda usa (save_editorial_post). Desfazer arquiva (archive_editorial_post).
 * - E-mail / recuperação: a sequência fica como rascunho no próprio nó (copy). O envio não é ligado
 *   aqui (fica "conectar").
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

const ADS = ["anuncio", "facebook", "campanha", "conjunto", "criativo", "remarketing", "publico"];
const POST = ["organico", "instagram", "tiktok", "youtube", "linkedin", "criativo"];
const SEQUENCIA = ["email_pos", "email_remarketing", "lista_email", "email_canal", "whatsapp_recuperacao", "whatsapp_grupo"];

function textoDaCopy(e: EtapaDoMapa): string {
  const c = e.copy || {};
  return [c.headline, c.anuncio, (c.bullets || []).map((b) => `• ${b}`).join("\n"), c.cta ? `CTA: ${c.cta}` : "", c.email, c.whatsapp].filter(Boolean).join("\n\n");
}

async function criarRascunhoNaAgenda(clienteId: string, e: EtapaDoMapa, mapa: MapaDoLab): Promise<{ post_id: string; version: number }> {
  const proj = await db.from("projects").select("id").eq("client_id", clienteId).order("created_at", { ascending: false }).limit(1);
  const projeto = !proj.error && Array.isArray(proj.data) && proj.data[0] ? String(proj.data[0].id) : null;
  if (!projeto) throw new Error("Este dono não tem projeto no painel; crie o post pela Agenda.");
  const legenda = textoDaCopy(e) || e.legenda || "";
  const { data, error } = await db.rpc("save_editorial_post", {
    p_payload: {
      id: null,
      idempotency_key: crypto.randomUUID(),
      mutation_id: crypto.randomUUID(),
      client_id: clienteId,
      project_id: projeto,
      primary_file_id: null,
      title: `${e.titulo} · ${mapa.nome}`.slice(0, 140),
      content_type: e.tipo === "youtube" ? "video" : e.tipo === "tiktok" ? "short" : "static",
      objective: mapa.oferta && mapa.oferta.objetivo ? String(mapa.oferta.objetivo).slice(0, 300) : null,
      default_caption: legenda.slice(0, 2200) || null,
      production_status: "draft",
      task_id: null,
      responsible_id: null,
      internal_notes: "Rascunho criado pelo Laboratório (canvas). Sem data e sem publicação: segue o fluxo de aprovação da Agenda.",
      revision_of_post_id: null,
      publications: [],
    },
    p_expected_version: null,
  });
  if (error || !data) throw new Error((error && error.message) || "A Agenda não aceitou o rascunho.");
  return data as { post_id: string; version: number };
}

interface Props {
  etapa: EtapaDoMapa;
  mapa: MapaDoLab;
  clienteId: string | null;
  mesaAds: string;
  onMudar: (p: Partial<EtapaDoMapa>) => void;
  onIrParaCopy: () => void;
}

export default function AcoesDoFunil({ etapa: e, mapa, clienteId, mesaAds, onMudar, onIrParaCopy }: Props) {
  const [confirmar, setConfirmar] = useState(false);
  const [indo, setIndo] = useState(false);
  const temCopy = !!textoDaCopy(e);
  const postId = e.escolhas && e.escolhas.rascunho_agenda;
  const versao = Number((e.escolhas && e.escolhas.rascunho_agenda_versao) || 0);

  const levarParaMesa = async () => {
    const t = textoDaCopy(e);
    if (t) { try { await navigator.clipboard.writeText(t); toast.success("Copy copiada: cole no plano da Mesa Ads."); } catch { toast.message("Abra a Mesa Ads e cole a copy do nó."); } }
    window.open(`${mesaAds}${mesaAds.includes("?") ? "&" : "?"}etapa=plano`, "_blank", "noopener");
  };

  const agenda = async () => {
    if (!clienteId) return;
    setIndo(true);
    try {
      const r = await criarRascunhoNaAgenda(clienteId, e, mapa);
      onMudar({ escolhas: { ...(e.escolhas || {}), rascunho_agenda: r.post_id, rascunho_agenda_versao: String(r.version || 1), post: r.post_id } });
      toast.success("Rascunho criado na Agenda (sem data, sem publicação).");
      setConfirmar(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Não consegui criar o rascunho.");
    } finally {
      setIndo(false);
    }
  };

  const desfazerAgenda = async () => {
    if (!postId) return;
    setIndo(true);
    const { error } = await db.rpc("archive_editorial_post", { p_post_id: postId, p_expected_version: versao || 1 });
    setIndo(false);
    if (error) { toast.error(error.message || "Não consegui desfazer: arquive pela Agenda."); return; }
    const escolhas = { ...(e.escolhas || {}) };
    delete escolhas.rascunho_agenda; delete escolhas.rascunho_agenda_versao;
    onMudar({ escolhas });
    toast.success("Rascunho arquivado na Agenda.");
  };

  const CARTAO = "rounded-2xl border border-[#E4E7EA] bg-white/85 p-4";
  const SELO = <span className="inline-flex items-center gap-1 rounded-full bg-[#FFF3CC] px-2 py-0.5 text-[11.5px] font-semibold text-[#7A5600]"><Lock className="h-3 w-3" aria-hidden="true" />Rascunho · aguarda aprovação</span>;
  const nada = !ADS.includes(e.tipo) && !POST.includes(e.tipo) && !SEQUENCIA.includes(e.tipo);

  return (
    <div className="grid grid-cols-12 gap-4" data-acoes-do-funil="">
      <p className="col-span-12 rounded-2xl bg-[#F1FBF1] px-4 py-3 text-[13.5px] leading-relaxed text-[#1E5E1E]">
        Rodar conforme o funil: cada ação usa um fluxo que o painel já tem e <b>nasce como rascunho</b>. Nada publica anúncio, mexe em verba, envia WhatsApp ou e-mail para cliente.
      </p>
      {!temCopy ? (
        <button type="button" onClick={onIrParaCopy} className="col-span-12 rounded-2xl border border-dashed border-[#B9A8EE] bg-[#F7F4FF] px-4 py-3 text-left text-[13.5px] text-[#3D2A8A] hover:bg-[#F1ECFF]">Este nó ainda não tem copy. Gere em “Copy com IA” para levar o texto junto.</button>
      ) : null}

      {ADS.includes(e.tipo) ? (
        <section className={`col-span-12 md:col-span-6 ${CARTAO}`} data-acao="mesa-ads">
          <div className="mb-1 flex items-center justify-between"><p className="flex items-center gap-2 text-[15px] font-semibold text-[#111]"><Megaphone className="h-4 w-4" aria-hidden="true" />Rascunho de campanha na Mesa Ads</p>{SELO}</div>
          <p className="mb-3 text-[13px] text-[#4A5057]">Abre o plano da Mesa Ads com a copy do nó na área de transferência. O rascunho nasce lá e passa pela trava de aprovação de anúncio que já existe.</p>
          <button type="button" onClick={levarParaMesa} className="flex h-10 items-center gap-2 rounded-full bg-[#111] px-4 text-[13.5px] font-semibold text-white hover:bg-[#2B2F33]" data-levar-mesa-ads="">
            {temCopy ? <ClipboardCopy className="h-4 w-4" aria-hidden="true" /> : null}Abrir na Mesa Ads<ArrowUpRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </section>
      ) : null}

      {POST.includes(e.tipo) ? (
        <section className={`col-span-12 md:col-span-6 ${CARTAO}`} data-acao="agenda">
          <div className="mb-1 flex items-center justify-between"><p className="flex items-center gap-2 text-[15px] font-semibold text-[#111]"><CalendarPlus className="h-4 w-4" aria-hidden="true" />Post na Agenda</p>{SELO}</div>
          <p className="mb-3 text-[13px] text-[#4A5057]">Cria um post em <b>rascunho</b> na Agenda (sem data e sem publicação), com a copy do nó na legenda. Agendar e aprovar continuam na Agenda.</p>
          {!clienteId ? <p className="text-[13px] text-[#4A5057]">Escolha o dono do mapa (cliente ou Aceleriq) para usar a Agenda.</p>
            : postId ? (
              <div className="flex flex-wrap items-center gap-2">
                <span className="flex items-center gap-1.5 text-[13.5px] font-medium text-[#007A00]"><Check className="h-4 w-4" aria-hidden="true" />Rascunho criado</span>
                <a href="/calendario" className="flex h-9 items-center gap-1.5 rounded-full border border-[#E4E7EA] px-3 text-[13px] font-medium text-[#111] hover:bg-[#F6F7F8]">Abrir a Agenda<ArrowUpRight className="h-4 w-4" aria-hidden="true" /></a>
                <button type="button" onClick={desfazerAgenda} disabled={indo} className="flex h-9 items-center gap-1.5 rounded-full px-3 text-[13px] text-[#4A5057] hover:bg-[#F1F3F5]"><Undo2 className="h-4 w-4" aria-hidden="true" />Desfazer</button>
              </div>
            ) : confirmar ? (
              <div className="flex flex-wrap items-center gap-2 rounded-xl bg-[#FFF8E1] p-2.5">
                <span className="text-[13px] text-[#5C4300]">Criar o rascunho na Agenda real deste dono?</span>
                <button type="button" onClick={agenda} disabled={indo} className="flex h-9 items-center gap-1.5 rounded-full bg-[#111] px-3.5 text-[13px] font-semibold text-white" data-confirmar-agenda="">{indo ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}Criar rascunho</button>
                <button type="button" onClick={() => setConfirmar(false)} className="h-9 rounded-full px-3 text-[13px] text-[#4A5057]">Cancelar</button>
              </div>
            ) : (
              <button type="button" onClick={() => setConfirmar(true)} className="flex h-10 items-center gap-2 rounded-full bg-[#111] px-4 text-[13.5px] font-semibold text-white hover:bg-[#2B2F33]" data-criar-rascunho-agenda="">
                <CalendarPlus className="h-4 w-4" aria-hidden="true" />Criar rascunho na Agenda
              </button>
            )}
        </section>
      ) : null}

      {SEQUENCIA.includes(e.tipo) ? (
        <section className={`col-span-12 md:col-span-6 ${CARTAO}`} data-acao="sequencia">
          <div className="mb-1 flex items-center justify-between"><p className="flex items-center gap-2 text-[15px] font-semibold text-[#111]"><Mail className="h-4 w-4" aria-hidden="true" />Sequência de {e.tipo.startsWith("whatsapp") ? "recuperação" : "e-mail"}</p>{SELO}</div>
          <p className="mb-3 text-[13px] text-[#4A5057]">A sequência fica como rascunho neste nó (copy). O disparo para cliente não é ligado daqui: <b>conectar</b> o envio é um passo à parte, com aprovação.</p>
          <button type="button" onClick={onIrParaCopy} className="flex h-10 items-center gap-2 rounded-full border border-[#E4E7EA] px-4 text-[13.5px] font-semibold text-[#111] hover:bg-[#F6F7F8]">{temCopy ? "Editar o rascunho" : "Escrever a sequência com IA"}</button>
        </section>
      ) : null}

      {nada ? <p className="col-span-12 rounded-2xl border border-dashed border-[#C9CED4] p-5 text-center text-[13.5px] text-[#4A5057]">Esta etapa não tem ação no painel. Ela entra no fluxo pelas conexões.</p> : null}
    </div>
  );
}
