import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { RefreshCw, X } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { Chip, Collapsible, StatCard, StatGrid } from "@/components/ds";
import { BarraDeControles, CampoDeBusca, Carregando, EstadoDeErro, EstadoVazio, botao, campo, classesDoCartao, juntar, texto } from "@/components/sistema";
import { loadSnapshot } from "./data";
import { COLUMNS, EMPTY_FILTERS, classify, filterCards, filterOptions, firstName, kpis, money, presales, safeLabel, timeline, type Filters } from "./model";
import { dateLabel, elapsed, timestamp } from "./sla";
import type { Card, Snapshot } from "./types";

export default function PosVenda() {
  const { user, profile } = useAuth();
  const query = useQuery({ queryKey: ["pos-venda-fase-a", user?.id, profile?.role], queryFn: loadSnapshot, enabled: !!user && (profile?.role === "admin" || profile?.role === "manager"),
    staleTime: 30_000, refetchInterval: 60_000, retry: 1, meta: { persist: false } });
  const [now, setNow] = useState(Date.now);
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 60_000); return () => window.clearInterval(timer); }, []);
  return <PosVendaBoard snapshot={query.data} loading={query.isLoading} error={query.isError} refreshing={query.isFetching} limitedScope={profile?.role !== "admin"}
    onRetry={() => { setNow(Date.now()); void query.refetch(); }} now={now} />;
}

const TONES = { neutro: "neutral", amarelo: "warning", vermelho: "danger" } as const;

function SaleCard({ card, now, onOpen }: { card: Card; now: number; onOpen: () => void }) {
  return <button type="button" onClick={onOpen} className={juntar(classesDoCartao(false, card.sla === "amarelo"), "cursor-pointer active:cursor-pointer", card.sla === "vermelho" && "border-destructive/50")} aria-label={`Abrir ${card.company}`}>
    <span className="block break-words text-[14px] font-semibold">{card.company}</span>
    <span className="mt-1 block text-[12px] text-muted-foreground">{card.firstName}</span>
    <span className="mt-3 flex flex-wrap [&>*]:mb-1 [&>*]:mr-1">{card.products.map((p) => <Chip key={p}>{p}</Chip>)}<Chip>{card.plan}</Chip></span>
    <span className="mt-2 block text-[14px] font-medium tabular-nums">{card.value === null ? "Valor não registrado" : money(card.value)}</span>
    <span className="block text-[11px] text-muted-foreground">{card.valueType}</span>
    <span className="mt-2 block text-[12px] text-muted-foreground">Pagamento: {dateLabel(card.paidAt)}</span>
    <span className="mt-1 block break-words text-[12px] text-muted-foreground">{card.origin} · {card.owner}</span>
    {card.column === 8 && <span className="mt-2 block text-[12px]">Origem: {COLUMNS.find((c) => c.id === card.originColumn)?.title || "sem etapa anterior registrada"}</span>}
    <span className="mt-3 block text-[13px]">{card.nextAction}</span>
    <span className="mt-2 flex flex-wrap [&>*]:mb-1 [&>*]:mr-1">
      <Chip tone={TONES[card.sla]} title={`SLA ${card.sla}; referência: ${card.sinceSource}`}>{elapsed(card.since, now)} · {card.sla}</Chip>
      {card.risks.map((risk) => <Chip key={risk} tone="danger">{risk}</Chip>)}
      {card.tags.map((tag) => <Chip key={tag} tone="warning">{tag}</Chip>)}
    </span>
    {card.onboarding.length > 0 && <span className="mt-2 block text-[12px] text-muted-foreground">Onboarding: {card.progress.done}/{card.progress.total} feitos{card.progress.skipped ? ` · ${card.progress.skipped} dispensados` : ""}</span>}
  </button>;
}

function Gaps({ snapshot }: { snapshot?: Snapshot }) {
  const count = (value: number | null | undefined) => value == null ? "indisponível" : value;
  return <Collapsible title="Lacunas da Fase A" defaultOpen={false} summary="fontes e etapas ainda não rastreadas" divider>
    <ul className="space-y-2 text-[12px] text-muted-foreground">
      <li>Kiwify: {count(snapshot?.counts.events)} eventos e {count(snapshot?.counts.integrations)} integrações lidos. No levantamento de 09/12/2026, as vendas não chegavam ao painel; webhooks do CdV/Atrai apontavam para outro Supabase.</li>
      <li>Asaas ignora pagamentos sem cobrança comercial. Link SiteBolt c3ygiy08ojibcow9 inativo no levantamento de 09/12/2026.</li>
      <li>Cadastro automático só na Fase B: crm_ganho_cadastrar exige auth.uid() de admin.</li>
      <li>Sem estado de pós-venda no banco: as colunas são derivadas. SLA em horas corridas, com datas aproximadas; prazos sugeridos.</li>
      <li>Aviso ao Almir por WhatsApp depende de modelo Meta aprovado.</li>
      <li>ACQ-07 ligado desde 09/12/2026 às 9h17: Rafael responde leads.</li>
      <li>Pagos soma registros das cobranças comerciais e do financeiro; não há conciliação entre as fontes. Valores dos cards representam a cobrança de referência, não saldo devedor.</li>
      {snapshot?.warnings.map((warning) => <li key={warning}>{warning}</li>)}
    </ul>
  </Collapsible>;
}

function Presales({ snapshot }: { snapshot: Snapshot }) {
  const data = presales(snapshot);
  return <Collapsible title="Pré-venda" defaultOpen={false} summary={`${data.waiting.length} aguardando pagamento · ${data.negotiating.length} em negociação`} divider>
    <div className="grid min-w-0 gap-4 md:grid-cols-2">
      <section className="min-w-0" aria-label="Aguardando pagamento">
        <h3 className={texto.tituloSecao}>P1 · Aguardando pagamento ({data.waiting.length})</h3>
        <ul className="mt-2 divide-y divide-border/60 text-[13px]">{data.waiting.map((charge) => {
          const lead = snapshot.leads.find((l) => l.id === charge.lead_id);
          return <li key={charge.id} className="py-2 break-words">{safeLabel(lead?.company) || "Empresa não registrada"} · {firstName(lead?.name || charge.nome)}<span className="block text-[12px] text-muted-foreground">{money(Number(charge.valor))} · {safeLabel(charge.plano_nome)}{!lead ? " · sem lead" : ""}</span></li>;
        })}</ul>
        {!data.waiting.length && <p className={texto.auxiliar}>Nenhuma cobrança aguardando.</p>}
      </section>
      <section className="min-w-0" aria-label="Em negociação">
        <h3 className={texto.tituloSecao}>P2 · Em negociação ({data.negotiating.length})</h3>
        <ul className="mt-2 divide-y divide-border/60 text-[13px]">{data.negotiating.map((lead) => <li key={lead.id} className="py-2 break-words">{safeLabel(lead.company) || "Empresa não registrada"} · {firstName(lead.name)}<span className="block text-[12px] text-muted-foreground">{lead.stage === "proposta" ? "Proposta" : "Negociação"}</span></li>)}</ul>
        {!data.negotiating.length && <p className={texto.auxiliar}>Nenhum lead em negociação.</p>}
      </section>
    </div>
    <Link to="/comercial/crm" className={juntar(botao.discreto, "mt-3")}>CRM · {data.newCount} novos · {data.contactCount} em contato</Link>
  </Collapsible>;
}

function Detail({ card, snapshot, onClose }: { card: Card; snapshot: Snapshot; onClose: () => void }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, [card.id]);
  const messages = snapshot.messages.filter((m) => card.leadIds.includes(m.lead_id)).sort((a, b) => timestamp(b.enviada_em) - timestamp(a.enviada_em)).slice(0, 10);
  return <aside aria-label="Detalhe do pós-venda" className="order-first min-w-0 space-y-5 border-b border-border pb-4 xl:order-last xl:border-b-0 xl:border-l xl:pl-5">
    <div className="flex min-w-0 items-start justify-between">
      <h2 ref={heading} tabIndex={-1} className={juntar(texto.tituloSecao, "min-w-0 break-words")}>{card.company}</h2>
      <button type="button" className={botao.icone} onClick={onClose} aria-label="Fechar detalhe"><X className="h-4 w-4" /></button>
    </div>
    <p className={texto.auxiliar}>Contato completo a partir da Fase B (com registro de acesso)</p>
    <p className={texto.auxiliar}>Tempo contado desde: {card.sinceSource}.</p>
    <div className="flex flex-wrap [&>*]:mb-2 [&>*]:mr-2">
      <button type="button" disabled className={botao.secundario}>Grupo criado · Fase B</button>
      <button type="button" disabled className={botao.secundario}>Assumi · Fase B</button>
    </div>
    <Collapsible title="Linha do tempo">
      <ol className="divide-y divide-border/60 text-[13px]">{timeline(card, snapshot).map((event) => <li key={event.id} className="py-2 break-words">{event.label}<span className="block text-[12px] text-muted-foreground">{dateLabel(event.at)}</span></li>)}</ol>
      {!timeline(card, snapshot).length && <p className={texto.auxiliar}>Sem eventos registrados.</p>}
    </Collapsible>
    <Collapsible title="Checklist de onboarding" count={card.onboarding.length}>
      <ul className="divide-y divide-border/60 text-[13px]">{card.onboarding.map((item) => <li key={item.id} className="py-2 break-words">
        {safeLabel(snapshot.templates.find((t) => t.id === item.template_item_id)?.label) || "Item sem descrição disponível"}
        <span className="ml-2"><Chip>{item.is_done ? "Feito" : item.is_skipped ? "Dispensado" : "Pendente"}</Chip></span>
      </li>)}</ul>
      {!card.onboarding.length && <p className={texto.auxiliar}>Sem checklist registrado.</p>}
    </Collapsible>
    <Collapsible title="Mensagens recentes" count={messages.length}>
      <ul className="divide-y divide-border/60 text-[13px]">{messages.map((message) => <li key={message.id} className="py-2">{message.direcao === "entrada" ? "Recebida" : "Enviada"} · {safeLabel(message.canal)}<span className="block text-[12px] text-muted-foreground">{dateLabel(message.enviada_em)}</span></li>)}</ul>
      {!messages.length && <p className={texto.auxiliar}>Sem mensagens registradas.</p>}
    </Collapsible>
  </aside>;
}

export function PosVendaBoard({ snapshot, loading, error, refreshing = false, limitedScope = false, onRetry, now }: {
  snapshot?: Snapshot; loading: boolean; error: boolean; refreshing?: boolean; limitedScope?: boolean; onRetry: () => void; now: number;
}) {
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const [selected, setSelected] = useState<string | null>(null);
  const cards = useMemo(() => snapshot ? classify(snapshot, now) : [], [snapshot, now]);
  const visible = filterCards(cards, filters);
  const options = filterOptions(cards);
  const totals = snapshot ? kpis(snapshot, cards, now) : null;
  const opened = cards.find((c) => c.id === selected);
  const updateFilter = <K extends keyof Filters,>(key: K, value: Filters[K]) => setFilters((previous) => ({ ...previous, [key]: value }));
  const filterCount = Object.values(filters).filter(Boolean).length;
  return <div className="min-w-0 space-y-5" data-pos-venda="fase-a">
    <div className="flex min-w-0 items-center justify-between">
      <Chip>Só leitura · Fase A</Chip>
      <button type="button" onClick={onRetry} disabled={refreshing} className={botao.discreto}><RefreshCw className="mr-2 h-4 w-4" aria-hidden="true" />{refreshing ? "Atualizando" : "Atualizar"}</button>
    </div>
    {limitedScope && <div role="note" className="rounded-md bg-warning-soft p-3 text-[13px] text-warning">Visão limitada pelas suas permissões. Totais podem estar incompletos; “Ativo” não confirma ausência de dívida. A conferência financeira completa exige acesso de admin.</div>}
    <Gaps snapshot={snapshot} />
    {error && <EstadoDeErro titulo="Não foi possível atualizar o pós-venda." descricao={snapshot ? "Exibindo a última leitura completa." : "Tente novamente para carregar as colunas."} acao={<button type="button" onClick={onRetry} className={botao.secundario}>Tentar de novo</button>} />}
    {totals && <StatGrid cols={5} label="Indicadores do pós-venda">
      <StatCard label="Pagos em 30 dias" value={totals.paid30.count} hint={money(totals.paid30.value)} size="md" help="Registros pagos nas cobranças comerciais e no financeiro. As fontes ainda não são conciliadas." />
      <StatCard label="Acima do SLA" value={totals.aboveSla} hint="amarelo ou vermelho" size="md" />
      <StatCard label="Valor em risco" value={money(totals.atRisk)} hint="valor dos cards" size="md" />
      <StatCard label="Pagamento → grupo" value="—" hint={totals.groupTime} size="md" />
      <StatCard label="Pagos hoje" value={totals.paidToday.count} hint={money(totals.paidToday.value)} size="md" />
    </StatGrid>}
    {loading && <Carregando forma="grade" linhas={5} rotulo="Carregando indicadores" />}
    {snapshot && <Presales snapshot={snapshot} />}
    <BarraDeControles rotulo="Filtros do pós-venda" inicio={<CampoDeBusca valor={filters.search} onMudar={(value) => updateFilter("search", value)} rotulo="Buscar empresa ou primeiro nome" placeholder="Empresa ou primeiro nome" />} filtrosAtivos={filterCount} aoLimparFiltros={() => setFilters(EMPTY_FILTERS)} filtros={<>
      {([['product', 'Produto'], ['owner', 'Dono'], ['origin', 'Origem']] as const).map(([key, label]) => <label key={key} className="block min-w-0 text-[12px] text-muted-foreground">{label}<select className={juntar(campo, "mt-1 w-full")} value={filters[key]} onChange={(e) => updateFilter(key, e.target.value)}><option value="">Todos</option>{options[key].map((value) => <option key={value} value={value}>{value}</option>)}</select></label>)}
      <label className="flex items-center whitespace-nowrap text-[13px]"><input type="checkbox" checked={filters.late} onChange={(e) => updateFilter("late", e.target.checked)} className="mr-2" />Só atrasados</label>
      <label className="flex items-center whitespace-nowrap text-[13px]"><input type="checkbox" checked={filters.withoutLead} onChange={(e) => updateFilter("withoutLead", e.target.checked)} className="mr-2" />Só sem lead</label>
    </>} />
    <div className={juntar("grid min-w-0 gap-5", opened && "xl:grid-cols-[minmax(0,1fr)_360px]")}>
      <div className="min-w-0 space-y-4 md:flex md:space-y-0 md:overflow-x-auto md:pb-3 md:[&>*+*]:ml-3" aria-label="Colunas do pós-venda">
        {COLUMNS.map((column) => {
          const list = visible.filter((card) => card.column === column.id);
          const sum = list.reduce((total, card) => total + (card.value ?? 0), 0);
          return <section key={column.id} aria-label={column.title} data-pos-venda-column={column.id} className="min-w-0 rounded-lg bg-muted p-3 md:w-[300px] md:shrink-0">
            <h2 className="text-[13px] font-semibold">{column.id}. {column.title}</h2>
            <div className="my-3 flex items-center justify-between text-[12px] tabular-nums"><Chip>{snapshot ? list.length : "—"}</Chip><span>{snapshot ? money(sum) : "—"}</span></div>
            <div className="space-y-3 lg:max-h-[560px] lg:overflow-y-auto lg:overscroll-contain">
              {loading ? <Carregando forma="lista" linhas={2} rotulo={`Carregando ${column.title}`} /> : !snapshot && error ? <EstadoDeErro titulo="Dados indisponíveis" acao={<button type="button" onClick={onRetry} className={botao.discreto}>Tentar de novo</button>} />
                : column.id === 3 || column.id === 5 ? <EstadoVazio compacto titulo="Rastreada a partir da Fase B" />
                : !list.length ? <EstadoVazio compacto titulo={filterCount ? "Nenhum card com estes filtros" : "Nenhum card nesta etapa"} />
                : list.map((card) => <SaleCard key={card.id} card={card} now={now} onOpen={() => setSelected(card.id)} />)}
            </div>
            {column.id === 4 && <p className="mt-3 text-[12px] text-muted-foreground">{snapshot ? snapshot.handoffs.filter((h) => h.tipo !== "fechou").length : "—"} repasses de outro tipo</p>}
            {list.some((card) => card.value === null) && <p className="mt-2 text-[12px] text-muted-foreground">{list.filter((card) => card.value === null).length} sem valor registrado</p>}
          </section>;
        })}
      </div>
      {opened && snapshot && <Detail card={opened} snapshot={snapshot} onClose={() => setSelected(null)} />}
    </div>
  </div>;
}
