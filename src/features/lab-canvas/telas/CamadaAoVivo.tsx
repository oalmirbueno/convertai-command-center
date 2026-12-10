import { useMemo } from "react";
import { ExternalLink, Workflow } from "lucide-react";
import type { FluxoDoFunil, FunilAoVivo, LeituraDoFunil, MetricasDoFunil, PapelDoFunil, RafaelDoDia } from "../funil-ao-vivo";
import { ROTULO_DO_PAPEL, conversaoDoPapel, haQuanto, horaDaLeitura, leadsDoPapel, pct, reais } from "../funil-ao-vivo";
import { SISTEMAS, type NoDaCamada, type SaidaDaCamada, type Sistema } from "../funil-camada";

/**
 * Nós ao vivo do funil (INF-28, etapa 1), desenhados por cima do canvas. Só leitura: o clique abre a lista de
 * leads (CRM) ou o /automacoes (n8n). Nada daqui entra no mapa salvo.
 */

const CARTAO = "absolute overflow-hidden rounded-[18px] bg-[#1F2226] text-left text-[#E8EAED] shadow-[0_10px_30px_-18px_rgba(17,17,17,.45)]";
const CINZA = "text-[#B7BDC4]";

function Cabecalho({ cor, titulo, sub }: { cor: string; titulo: string; sub?: string }) {
  return (
    <span className="flex items-start gap-2">
      <span className="mt-[5px] h-3 w-3 shrink-0 rounded-full" style={{ background: cor }} aria-hidden="true" />
      <span className="block min-w-0">
        <span className="block text-[14px] font-semibold leading-[18px]">{titulo}</span>
        {sub ? <span className={`block text-[11px] leading-[14px] ${CINZA}`}>{sub}</span> : null}
      </span>
    </span>
  );
}

function Estado({ leitura, vazio }: { leitura: LeituraDoFunil<unknown> | null; vazio?: string }) {
  if (!leitura || leitura.estado === "carregando") return <span className={`mt-3 block text-[13px] ${CINZA}`}>Lendo agora…</span>;
  if (leitura.estado === "negado") return <span className="mt-3 block text-[13px] font-semibold text-[#D7A7A0]" data-estado="negado">Sem permissão para ler o CRM. Só admin e manager veem estes números.</span>;
  if (leitura.estado === "erro") return <span className={`mt-3 block text-[13px] ${CINZA}`} data-estado="erro">Não consegui ler agora. Tento de novo em 60 s.</span>;
  return vazio ? <span className={`mt-3 block text-[13px] ${CINZA}`}>{vazio}</span> : null;
}

const linhaDaConversao = (c: { de: string; para: string; alcancaramDe: number; alcancaramPara: number; taxa: number | null }, nome: (id: string) => string) =>
  c.taxa === null ? `${nome(c.de)} → ${nome(c.para)}: sem base` : `${nome(c.de)} → ${nome(c.para)}: ${pct(c.taxa)}`;
const NOME_CURTO: Record<string, string> = { novo: "novo", contato: "contato", diagnostico: "diagnóstico", proposta: "proposta", negociacao: "negociação", ganho: "ganho" };
const nomeCurto = (id: string) => NOME_CURTO[id] || id;

function CartaoDoCrm({ no, papel, m, leitura, produto, slug, onAbrir }: { no: NoDaCamada; papel: PapelDoFunil; m: MetricasDoFunil | null; leitura: LeituraDoFunil<MetricasDoFunil> | null; produto: string; slug: string; onAbrir: (p: PapelDoFunil) => void }) {
  const sub = papel === "entrada" ? "novo + em contato" : papel === "principal" ? "diagnóstico + proposta + negociação" : papel === "resultado" ? "ganho e perdido" : "clientes ganhos";
  const cor = papel === "resultado" ? SISTEMAS.fechamento.cor : SISTEMAS.crm.cor;
  const vazio = !!m && m.leadsTotal === 0;
  const clicavel = !!m && m.leadsTotal > 0;
  const miolo = (
    <>
      <Cabecalho cor={cor} titulo={`CRM · ${ROTULO_DO_PAPEL[papel]}`} sub={sub} />
      {!m ? <Estado leitura={leitura} /> : vazio ? (
        <span className="mt-3 block" data-estado="vazio">
          <span className="block text-[13px] font-semibold">Nenhum lead de {produto} no CRM ainda.</span>
          <span className={`mt-1 block text-[11px] leading-[15px] ${CINZA}`}>O número aparece quando entrar o primeiro lead com produto_slug = {slug}.</span>
        </span>
      ) : papel === "resultado" ? (
        <span className="mt-3 block">
          <span className="flex items-baseline gap-4">
            <span><span className="block text-[24px] font-bold leading-[28px] tabular-nums" data-numero="ganho">{m.porPapel.ganho}</span><span className={`block text-[11px] ${CINZA}`}>ganho</span></span>
            <span><span className="block text-[24px] font-bold leading-[28px] tabular-nums" data-numero="perdido">{m.porPapel.perdido}</span><span className={`block text-[11px] ${CINZA}`}>perdido</span></span>
          </span>
          <span className={`mt-2 block text-[11px] leading-[15px] ${CINZA}`}>Fechamento do CRM (ganho vira cliente).</span>
        </span>
      ) : (
        <span className="mt-3 block">
          <span className="flex items-baseline gap-1.5"><span className="text-[24px] font-bold leading-[28px] tabular-nums" data-numero="leads">{leadsDoPapel(m, papel)}</span><span className="text-[13px]">leads</span></span>
          {(papel === "entrada" || papel === "principal") ? (() => {
            const c = conversaoDoPapel(m, papel);
            return (
              <>
                <span className="mt-2 block text-[11px] leading-[14px] text-[#B7BDC4]">Conversão para a próxima etapa</span>
                <span className="block text-[18px] font-semibold leading-[22px] tabular-nums" data-numero="conversao">{c.saida ? pct(c.saida.taxa) : "sem base"}</span>
                {c.saida ? <span className={`block text-[11px] leading-[14px] ${CINZA}`}>{c.saida.alcancaramPara} de {c.saida.alcancaramDe} · {nomeCurto(c.saida.de)} → {nomeCurto(c.saida.para)}</span> : null}
                {c.dentro.length ? <span className={`block text-[11px] leading-[14px] ${CINZA}`}>{c.dentro.map((x) => linhaDaConversao(x, nomeCurto)).join(" · ")}</span> : null}
              </>
            );
          })() : <span className={`mt-2 block text-[11px] leading-[15px] ${CINZA}`}>Clientes que já fecharam (etapa Ganho do CRM).</span>}
          {papel === "entrada" ? <span className="mt-1.5 block text-[13px]" data-numero="qualificados">Qualificados: <b className="tabular-nums">{m.qualificados.total}</b></span> : null}
          {papel === "principal" ? <span className="mt-1.5 block text-[13px]" data-numero="valor">Em negociação: <b className="tabular-nums">{m.valor.leads ? `${reais(m.valor.mensal)}/mês${m.valor.avulso ? ` + ${reais(m.valor.avulso)}` : ""}` : "R$ 0"}</b></span> : null}
        </span>
      )}
    </>
  );
  const estilo = { left: no.x, top: no.y, width: no.w, height: no.h, borderColor: "rgba(255,255,255,0.08)" };
  const comum = `${CARTAO} p-3 border`;
  if (clicavel) {
    return (
      <button type="button" className={`${comum} cursor-pointer hover:shadow-[0_14px_34px_-16px_rgba(17,17,17,.55)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#00A500]`} style={estilo} onClick={() => onAbrir(papel)} onPointerDown={(e) => e.stopPropagation()} data-ao-vivo-no={no.id} data-papel={papel} aria-label={`CRM ${ROTULO_DO_PAPEL[papel]}: ver os leads`} title="Ver os leads desta etapa">
        {miolo}
        <span className="absolute bottom-2.5 left-3.5 text-[11px] font-semibold text-[#81C784]">Ver os leads →</span>
      </button>
    );
  }
  return <div className={comum} style={estilo} onPointerDown={(e) => e.stopPropagation()} data-ao-vivo-no={no.id} data-papel={papel}>{miolo}</div>;
}

function CartaoDoRafael({ no, m, leituraM, rafael, produto }: { no: NoDaCamada; m: MetricasDoFunil | null; leituraM: LeituraDoFunil<MetricasDoFunil> | null; rafael: LeituraDoFunil<RafaelDoDia> | null; produto: string }) {
  const r = rafael && rafael.estado === "ok" ? rafael.dados : null;
  const vazio = !!m && m.leadsTotal === 0;
  return (
    <div className={`${CARTAO} border p-3`} style={{ left: no.x, top: no.y, width: no.w, height: no.h, borderColor: "rgba(255,255,255,0.08)" }} onPointerDown={(e) => e.stopPropagation()} data-ao-vivo-no="rafael">
      <Cabecalho cor={SISTEMAS.rafael.cor} titulo="Rafael" sub="atendimento comercial (operador mercurio)" />
      {!m ? <Estado leitura={leituraM} /> : vazio ? (
        <span className="mt-3 block" data-estado="vazio">
          <span className="block text-[13px] font-semibold">Sem conversa de {produto} para mostrar.</span>
          <span className={`mt-1 block text-[11px] leading-[15px] ${CINZA}`}>Nenhum lead deste produto no CRM ainda.</span>
        </span>
      ) : !r ? <Estado leitura={rafael} /> : (
        <span className="mt-3 block">
          <span className="flex items-baseline gap-1.5"><span className="text-[24px] font-bold leading-[28px] tabular-nums" data-numero="conversas">{r.conversasHoje}</span><span className="text-[13px]">conversas hoje</span></span>
          <span className={`block text-[11px] leading-[15px] ${CINZA}`}>{r.mensagensEnviadasHoje} enviadas · {r.respostasHoje} respostas{r.ultimaMensagem && r.conversasHoje === 0 ? ` · última mensagem ${haQuanto(r.ultimaMensagem)}` : ""}</span>
          <span className="mt-1.5 block text-[13px]" data-numero="qualificados-rafael">Qualificados: <b className="tabular-nums">{m.qualificados.total}</b></span>
          <span className="block text-[13px]" data-numero="repassados">Repassados ao Almir: <b className="tabular-nums">{r.handoffs.total}</b><span className={`text-[11px] ${CINZA}`}> ({r.handoffs.hoje} hoje{r.handoffs.abertos ? `, ${r.handoffs.abertos} em aberto` : ""})</span></span>
        </span>
      )}
    </div>
  );
}

function CartaoDoFluxo({ no, f }: { no: NoDaCamada; f: FluxoDoFunil | null }) {
  const cor = SISTEMAS.n8n.cor;
  return (
    <a href="/automacoes" target="_blank" rel="noreferrer" className={`${CARTAO} flex flex-col justify-between border border-dashed p-3 hover:shadow-[0_14px_34px_-16px_rgba(17,17,17,.55)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#00A500]`} style={{ left: no.x, top: no.y, width: no.w, height: no.h, borderColor: "rgba(255,255,255,0.08)" }} onPointerDown={(e) => e.stopPropagation()} data-ao-vivo-no={no.id} title="Abrir a Central de Automações">
      <span className="flex items-start justify-between gap-2">
        <span className="line-clamp-2 text-[13px] font-semibold leading-[16px]">{f ? f.nome : "Fluxo"}</span>
        <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${f && f.lido && f.ativo ? "bg-[#25372A] text-[#A4C6AB]" : "bg-[#292D33] text-[#B7BDC4]"}`} data-situacao="">{!f || !f.lido ? "sem leitura" : f.ativo ? "ativo" : "desligado"}</span>
      </span>
      <span className={`block text-[11px] leading-[15px] ${CINZA}`}>
        {f && f.lido ? <>Última execução: {haQuanto(f.ultimaExecucao)}<br /><span className={f.erros24h > 0 ? "font-semibold text-[#D7A7A0]" : ""}>Erros em 24 h: {f.erros24h}</span> · execuções: {f.total24h}</> : "O coletor do painel ainda não trouxe este fluxo."}
      </span>
    </a>
  );
}

interface Props {
  foco?: string | null;
  selecionados?: string[];
  onFoco?: (id: string | null) => void;
  camada: SaidaDaCamada;
  dados: FunilAoVivo;
  produtoNome: string;
  slug: string | null;
  onAbrirLeads: (papel: PapelDoFunil) => void;
}

export default function CamadaAoVivo({ camada, dados, produtoNome, slug, onAbrirLeads, foco, selecionados = [], onFoco }: Props) {
  const m = dados.metricas && dados.metricas.estado === "ok" ? dados.metricas.dados : null;
  const fluxos = useMemo(() => {
    const mapa = new Map<string, FluxoDoFunil>();
    if (dados.fluxos && dados.fluxos.estado === "ok") for (const f of dados.fluxos.dados) mapa.set(f.fluxoId, f);
    return mapa;
  }, [dados.fluxos]);
  const usados = new Set<Sistema>(camada.ligacoes.map((l) => l.sistema));

  return (
    <div data-camada-ao-vivo="" className="absolute left-0 top-0">
      <svg className="pointer-events-none absolute left-0 top-0 overflow-visible" width={1} height={1} aria-hidden="true">
        <defs>
          {(Object.keys(SISTEMAS) as Sistema[]).filter((s) => usados.has(s)).map((s) => (
            <marker key={s} id={`trilha-${s}`} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill={SISTEMAS[s].cor} fillOpacity={0.75} /></marker>
          ))}
        </defs>
        {camada.vinculos.map((v) => {
          const realce = [v.etapaId, `crm-${v.papel}`].some(id => foco === id || selecionados.includes(id));
          return <path key={v.id} d={v.d} fill="none" stroke="#AEB7C1" strokeOpacity={realce ? 0.9 : 0.28} strokeWidth={realce ? 1.5 : 1} strokeDasharray="3 4" strokeLinecap="round" data-vinculo={v.id} />;
        })}
        {camada.ligacoes.filter((l) => !(l.de.startsWith("etapa:") && l.para.startsWith("etapa:"))).map((l) => {
          const s = SISTEMAS[l.sistema];
          return <path key={l.id} d={l.d} fill="none" stroke={s.cor} strokeOpacity={0.5} strokeWidth={1} strokeDasharray="4 6" strokeLinecap="round"  data-trilha={l.sistema} data-de={l.de} data-para={l.para} />;
        })}
      </svg>
      {camada.nos.map((no) => {
        if (no.tipo === "aviso") {
          const texto = !dados.produto || dados.produto.estado === "carregando"
            ? "Lendo o produto deste mapa…"
            : dados.produto.estado === "negado"
              ? "Sem permissão para ler o produto deste mapa."
              : dados.produto.estado === "erro"
                ? "Não consegui ler o produto deste mapa agora. Tento de novo ao voltar para a aba."
                : "Este mapa não está ligado a um produto, então não há número do CRM, do Rafael nem do n8n para mostrar.";
          const ligado = !!dados.produto && dados.produto.estado === "ok";
          return (
            <div key={no.id} className={`${CARTAO} border border-dashed border-[#8F969D] p-4`} style={{ left: no.x, top: no.y, width: no.w, height: no.h }} onPointerDown={(e) => e.stopPropagation()} data-ao-vivo-no="aviso" data-estado={ligado ? "sem-produto" : dados.produto ? dados.produto.estado : "carregando"}>
              <span className="block text-[14px] font-semibold">CRM, Rafael e n8n ao vivo</span>
              <span className={`mt-1 block text-[13px] leading-[18px] ${CINZA}`}>{texto}{ligado ? " O vínculo é feito na semente do grupo (lab_grupo_sementes)." : ""}</span>
            </div>
          );
        }
        if (no.tipo === "crm") return <div key={no.id} onPointerEnter={() => onFoco?.(no.id)} onPointerLeave={() => onFoco?.(null)} onFocus={() => onFoco?.(no.id)} onBlur={() => onFoco?.(null)}><CartaoDoCrm no={no} papel={no.papel} m={m} leitura={dados.metricas} produto={produtoNome} slug={slug || ""} onAbrir={onAbrirLeads} /></div>;
        if (no.tipo === "rafael") return <CartaoDoRafael key={no.id} no={no} m={m} leituraM={dados.metricas} rafael={dados.rafael} produto={produtoNome} />;
        if (no.tipo === "n8n-titulo") {
          return (
            <div key={no.id} className="absolute flex items-center justify-between gap-3" style={{ left: no.x, top: no.y, width: no.w, height: no.h }} onPointerDown={(e) => e.stopPropagation()} data-ao-vivo-no="n8n-titulo">
              <span className="flex items-center gap-2 text-[14px] font-semibold"><Workflow className="h-4 w-4 text-[#B7BDC4]" aria-hidden="true" />Fluxos n8n ligados a {produtoNome}</span>
              <a href="/automacoes" target="_blank" rel="noreferrer" className="flex items-center gap-1 text-[13px] font-semibold text-[#81C784] hover:underline">Abrir Automações <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" /></a>
            </div>
          );
        }
        return <CartaoDoFluxo key={no.id} no={no} f={fluxos.get(no.fluxoId) || null} />;
      })}
    </div>
  );
}

/** Faixa fixa no alto da tela: legenda das setas por sistema e a hora da última leitura. */
export function LegendaDaTrilha({ dados, comFluxos }: { dados: FunilAoVivo; comFluxos: boolean }) {
  const itens: Sistema[] = ["anuncio", "landing", "rafael", "crm", "fechamento"];
  return (
    <div className="pointer-events-auto absolute left-1/2 top-2 z-20 flex w-max max-w-[calc(100%-24px)] -translate-x-1/2 items-center gap-2 overflow-x-auto whitespace-nowrap rounded-xl border border-white/[0.08] bg-[#1F2226] px-2.5 py-1 shadow-[0_8px_30px_-14px_rgba(17,17,17,.35)]" onPointerDown={(e) => e.stopPropagation()} data-legenda-da-trilha="">
      <span className="text-[11px] font-semibold text-[#E8EAED]">Trilha ao vivo</span>
      {itens.map((s) => (
        <span key={s} className="flex items-center gap-1 rounded-full bg-[#292D33] px-1.5 py-0.5 text-[11px] text-[#B7BDC4]" data-legenda={s}>
          <span className="h-1.5 w-1.5 rounded-full opacity-60" style={{ background: SISTEMAS[s].cor }} aria-hidden="true" />
          {SISTEMAS[s].rotulo}
        </span>
      ))}
      {comFluxos ? <span className="flex items-center gap-1 rounded-full bg-[#292D33] px-1.5 py-0.5 text-[11px] text-[#B7BDC4]" data-legenda="n8n"><span className="h-3 w-5 rounded-[4px] border border-dashed" style={{ borderColor: SISTEMAS.n8n.cor }} aria-hidden="true" />Fluxo n8n</span> : null}
      <span className="text-[11px] text-[#B7BDC4]" data-leitura-ao-vivo="">{dados.atualizadoEm ? `Lido às ${horaDaLeitura(dados.atualizadoEm)} · a cada 60 s` : "Lendo…"}</span>
    </div>
  );
}
