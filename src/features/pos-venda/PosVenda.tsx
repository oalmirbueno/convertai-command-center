import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { RefreshCw, X, Sun, Wallet, Clock3, ShieldAlert, Users, CircleCheck, Info, ChevronDown, ArrowRight } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { Chip, Collapsible, StatCard, StatGrid } from "@/components/ds";
import { BarraDeControles, CampoDeBusca, Carregando, EstadoDeErro, botao, campo, juntar, texto } from "@/components/sistema";
import { CompanyAvatar, EmptyLane, columnUi, greeting, missingCardData } from "./BoardUi";
import "./board.css";
import { loadSnapshot } from "./data";
import { COLUMNS, EMPTY_FILTERS, classify, filterCards, filterOptions, firstName, kpis, money, presales, safeLabel, timeline, type Filters } from "./model";
import { dateLabel, elapsed, timestamp, SLA } from "./sla";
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
  const missing = missingCardData(card);
  const missingPayment = !Number.isFinite(timestamp(card.paidAt));
  const missingOrigin = card.origin === "origem não registrada";
  const noSla = SLA[card.originColumn ?? card.column].target === null;
  const slaLabel = noSla ? "sem SLA nesta etapa" : card.column === 8 && card.originColumn
    ? `SLA da etapa de origem: ${COLUMNS.find((column) => column.id === card.originColumn)?.title} · ${card.sla}`
    : `SLA ${card.sla}`;
  return <button type="button" onClick={onOpen} className={juntar("pv-sale block w-full min-w-0 rounded-2xl border border-border bg-card p-4 text-left text-card-foreground shadow-sm motion-safe:transition-all motion-safe:duration-150 motion-safe:hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background", card.sla === "vermelho" && "border-destructive/30")} aria-label={`Abrir ${card.company}`}>
    <span className="flex min-w-0 items-center space-x-3">
      <CompanyAvatar name={card.company} />
      <span className="block min-w-0 flex-1"><span title={card.company} className="block truncate text-sm font-semibold">{card.company}</span><span className="mt-0.5 block text-xs text-muted-foreground">{card.firstName !== "Contato não registrado" && card.firstName}</span></span>
    </span>
    {card.value !== null && <span className="mt-4 flex flex-wrap items-baseline"><span className="mr-2 text-xl font-semibold tracking-tight tabular-nums">{money(card.value)}</span>{card.valueType !== "tipo não registrado" && <span className="text-[11px] text-muted-foreground">{card.valueType}</span>}</span>}
    <span className="mt-3 flex flex-wrap [&>*]:mb-1 [&>*]:mr-1">{card.products.filter((p) => p !== "produto não registrado").map((p) => <Chip className="max-w-full whitespace-normal break-words" key={p} title={p}>{p}</Chip>)}{card.plan !== "plano não registrado" && <Chip className="max-w-full whitespace-normal break-words" title={card.plan}>{card.plan}</Chip>}</span>
    <span className="mt-2 block break-words text-xs text-muted-foreground">{[!missingPayment && `Pagamento: ${dateLabel(card.paidAt).replace(" (hora não registrada)", "")}`, !missingOrigin && card.origin, `Dono: ${card.owner}`].filter(Boolean).join(" · ")}</span>
    {card.column === 8 && card.originColumn && <span className="mt-2 block text-xs text-muted-foreground">Origem: {COLUMNS.find((c) => c.id === card.originColumn)?.title}</span>}
    {missing.length > 0 && <span className="mt-2 block text-xs text-muted-foreground" title={missing.join(", ")}>{missing.length} {missing.length === 1 ? "dado não registrado" : "dados não registrados"}</span>}
    <span className="mt-4 flex items-start gap-2 rounded-xl bg-muted/40 px-3 py-2 text-xs text-muted-foreground"><ArrowRight aria-hidden="true" className="mt-0.5 h-3 w-3 shrink-0" /><span>{card.nextAction}</span></span>
    <span className="mt-3 flex flex-wrap [&>*]:mb-1 [&>*]:mr-1">
      {(Number.isFinite(timestamp(card.since)) || card.sla !== "neutro") && <Chip tone={TONES[card.sla]} title={`${slaLabel}; referência: ${card.sinceSource}`}><span aria-hidden="true" className={juntar("mr-1.5 inline-block h-1.5 w-1.5 rounded-full", card.sla === "neutro" ? "bg-muted-foreground" : "bg-current")} />{Number.isFinite(timestamp(card.since)) ? elapsed(card.since, now) : "SLA"}{card.sla !== "neutro" && ` · ${card.sla}`}</Chip>}
      {card.risks.map((risk) => <Chip key={risk} title={risk} tone="danger">{risk}</Chip>)}
      {card.tags.map((tag) => <Chip key={tag} title={tag} tone="warning">{tag}</Chip>)}
    </span>
    {card.onboarding.length > 0 && <span className="mt-3 block border-t border-border/60 pt-3 text-xs text-muted-foreground">Onboarding: {card.progress.done}/{card.progress.total} feitos{card.progress.skipped ? ` · ${card.progress.skipped} dispensados` : ""}
      <span aria-hidden="true" className="mt-2 block h-1 overflow-hidden rounded-full bg-muted"><span className="pv-progress block h-full rounded-full" style={{ width: `${card.progress.total ? card.progress.done / card.progress.total * 100 : 0}%` }} /></span>
    </span>}
  </button>;
}

function Gaps({ snapshot }: { snapshot?: Snapshot }) {
  const count = (value: number | null | undefined) => value == null ? "indisponível" : value;
  return <Collapsible className="pv-summary" title="Lacunas da Fase A" defaultOpen={false} summary="fontes e etapas ainda não rastreadas" card icon={<Info className="h-4 w-4" />}>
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
  return <Collapsible className="pv-summary" title="Pré-venda" defaultOpen={false} summary={`${data.waiting.length} aguardando pagamento · ${data.negotiating.length} em negociação`} card icon={<Users className="h-4 w-4" />}>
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
  return <aside aria-label="Detalhe do pós-venda" className="order-first min-w-0 space-y-4 self-start rounded-3xl border border-border bg-card p-4 shadow-sm xl:order-last">
    <div className="flex min-w-0 items-start justify-between">
      <CompanyAvatar name={card.company} /><h2 ref={heading} tabIndex={-1} className={juntar(texto.tituloSecao, "mx-3 flex-1 min-w-0 break-words focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring")}>{card.company}</h2>
      <button type="button" className={botao.icone} onClick={onClose} aria-label="Fechar detalhe"><X className="h-4 w-4" /></button>
    </div>
    <p className={texto.auxiliar}>Contato completo a partir da Fase B (com registro de acesso)</p>
    {missingCardData(card).length > 0 && <section className="rounded-2xl border border-border bg-muted/30 p-3">
      <h3 className="text-sm font-medium">Dados não registrados</h3>
      <ul className="mt-2 list-inside list-disc text-xs text-muted-foreground">{missingCardData(card).map((field) => <li key={field}>{field}</li>)}</ul>
    </section>}
    <p className={texto.auxiliar}>Tempo contado desde: {card.sinceSource}.</p>
    <div className="flex flex-wrap [&>*]:mb-2 [&>*]:mr-2">
      <button type="button" disabled className={botao.secundario}>Grupo criado · Fase B</button>
      <button type="button" disabled className={botao.secundario}>Assumi · Fase B</button>
    </div>
    <Collapsible card title="Linha do tempo">
      <ol className="divide-y divide-border/60 text-[13px]">{timeline(card, snapshot).map((event) => <li key={event.id} className="py-2 break-words">{event.label}<span className="block text-[12px] text-muted-foreground">{dateLabel(event.at)}</span></li>)}</ol>
      {!timeline(card, snapshot).length && <p className={texto.auxiliar}>Sem eventos registrados.</p>}
    </Collapsible>
    <Collapsible card title="Checklist de onboarding" count={card.onboarding.length}>
      <ul className="divide-y divide-border/60 text-[13px]">{card.onboarding.map((item) => <li key={item.id} className="py-2 break-words">
        {safeLabel(snapshot.templates.find((t) => t.id === item.template_item_id)?.label) || "Item sem descrição disponível"}
        <span className="ml-2"><Chip>{item.is_done ? "Feito" : item.is_skipped ? "Dispensado" : "Pendente"}</Chip></span>
      </li>)}</ul>
      {!card.onboarding.length && <p className={texto.auxiliar}>Sem checklist registrado.</p>}
    </Collapsible>
    <Collapsible card title="Mensagens recentes" count={messages.length}>
      <ul className="divide-y divide-border/60 text-[13px]">{messages.map((message) => <li key={message.id} className="py-2">{message.direcao === "entrada" ? "Recebida" : "Enviada"} · {safeLabel(message.canal)}<span className="block text-[12px] text-muted-foreground">{dateLabel(message.enviada_em)}</span></li>)}</ul>
      {!messages.length && <p className={texto.auxiliar}>Sem mensagens registradas.</p>}
    </Collapsible>
  </aside>;
}

export function PosVendaBoard({ snapshot, loading, error, refreshing = false, limitedScope = false, onRetry, now }: {
  snapshot?: Snapshot; loading: boolean; error: boolean; refreshing?: boolean; limitedScope?: boolean; onRetry: () => void; now: number;
}) {
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const boardRef = useRef<HTMLDivElement>(null);
  const boardId = useId();
  const pendingFocus = useRef<number | null>(null);
  const [expandedEmpty, setExpandedEmpty] = useState<number[]>([]);
  useEffect(() => {
    if (pendingFocus.current === null) return;
    boardRef.current?.querySelector<HTMLButtonElement>(`[data-pos-venda-column="${pendingFocus.current}"] button[aria-expanded]`)?.focus();
    pendingFocus.current = null;
  }, [expandedEmpty]);
  const [selected, setSelected] = useState<string | null>(null);
  const cards = useMemo(() => snapshot ? classify(snapshot, now) : [], [snapshot, now]);
  const visible = filterCards(cards, filters);
  const emptyColumns = !loading && snapshot ? COLUMNS.filter((column) => !visible.some((card) => card.column === column.id)) : [];
  const columnGroups: (typeof COLUMNS[number])[][] = [];
  for (const column of COLUMNS) {
    const collapsed = emptyColumns.some((item) => item.id === column.id) && !expandedEmpty.includes(column.id);
    const previous = columnGroups[columnGroups.length - 1];
    if (collapsed && previous?.every((item) => emptyColumns.some((empty) => empty.id === item.id) && !expandedEmpty.includes(item.id))) previous.push(column);
    else columnGroups.push([column]);
  }
  const allEmptyExpanded = emptyColumns.length > 0 && emptyColumns.every((column) => expandedEmpty.includes(column.id));
  const toggleEmpty = (id: number) => {
    pendingFocus.current = id;
    setExpandedEmpty((previous) => previous.includes(id) ? previous.filter((value) => value !== id) : [...previous, id]);
  };
  const options = filterOptions(cards);
  const totals = snapshot ? kpis(snapshot, cards, now) : null;
  const opened = cards.find((c) => c.id === selected);
  const updateFilter = <K extends keyof Filters,>(key: K, value: Filters[K]) => setFilters((previous) => ({ ...previous, [key]: value }));
  const filterCount = Object.values(filters).filter(Boolean).length;
  return <div ref={boardRef} className="pv-board min-w-0 space-y-5" data-pos-venda="fase-a">
    <header className="rounded-3xl border border-success/15 bg-card p-5 shadow-sm sm:p-6 pv-welcome">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 items-center space-x-4">
          <span className="hidden h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-success-soft text-success sm:flex"><Sun aria-hidden="true" className="h-7 w-7" /></span>
          <div><p className="text-xs font-medium text-muted-foreground">PÓS-VENDA · {new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "numeric", month: "long" }).format(now)}</p>
            <h2 className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">{greeting(now)}, Almir</h2>
            <p className="mt-2 text-sm text-muted-foreground">{totals ? `${cards.length} cards · ${totals.aboveSla} acima do SLA · ${cards.filter((card) => card.column === 8).length} em risco` : "Aguardando leitura dos indicadores."}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3"><Chip>Só leitura · Fase A</Chip>
          <button type="button" onClick={onRetry} disabled={refreshing} className={botao.secundario}><RefreshCw className="mr-2 h-4 w-4" aria-hidden="true" />{refreshing ? "Atualizando" : "Atualizar"}</button>
        </div>
      </div>
    </header>
    {limitedScope && <div role="note" className="rounded-md bg-warning-soft p-3 text-[13px] text-warning">Visão limitada pelas suas permissões. Totais podem estar incompletos; “Ativo” não confirma ausência de dívida. A conferência financeira completa exige acesso de admin.</div>}
    {error && <EstadoDeErro titulo="Não foi possível atualizar o pós-venda." descricao={snapshot ? "Exibindo a última leitura completa." : "Tente novamente para carregar as colunas."} acao={<button type="button" onClick={onRetry} className={botao.secundario}>Tentar de novo</button>} />}
    {totals && <StatGrid className="pv-kpis" cols={5} label="Indicadores do pós-venda">
      <StatCard className="pv-kpi" icon={<Wallet className="h-5 w-5 text-success" />} label="Pagos em 30 dias" value={totals.paid30.count} hint={money(totals.paid30.value)} size="lg" help="Registros pagos nas cobranças comerciais e no financeiro. As fontes ainda não são conciliadas." />
      <StatCard className="pv-kpi" icon={<Clock3 className="h-5 w-5 text-warning" />} label="Acima do SLA" value={totals.aboveSla} hint="amarelo ou vermelho" size="lg" />
      <StatCard className="pv-kpi" icon={<ShieldAlert className="h-5 w-5 text-destructive" />} label="Valor em risco" value={money(totals.atRisk)} hint="valor dos cards" size="lg" />
      <StatCard className="pv-kpi" icon={<Users className="h-5 w-5 text-muted-foreground" />} label="Pagamento → grupo" value="—" hint={totals.groupTime} size="lg" />
      <StatCard className="pv-kpi" icon={<CircleCheck className="h-5 w-5 text-success" />} label="Pagos hoje" value={totals.paidToday.count} hint={money(totals.paidToday.value)} size="lg" />
    </StatGrid>}
    {loading && <Carregando forma="grade" linhas={5} rotulo="Carregando indicadores" />}
    <div className="grid min-w-0 gap-3 lg:grid-cols-2"><Gaps snapshot={snapshot} />{snapshot && <Presales snapshot={snapshot} />}</div>
    <BarraDeControles className="pv-filters rounded-2xl border border-border bg-card p-4 shadow-sm" rotulo="Filtros do pós-venda" inicio={<CampoDeBusca valor={filters.search} onMudar={(value) => updateFilter("search", value)} rotulo="Buscar empresa ou primeiro nome" placeholder="Empresa ou primeiro nome" />} filtrosAtivos={filterCount} aoLimparFiltros={() => setFilters(EMPTY_FILTERS)} filtros={<>
      {([['product', 'Produto'], ['owner', 'Dono'], ['origin', 'Origem']] as const).map(([key, label]) => <label key={key} className="block min-w-0 text-[12px] text-muted-foreground">{label}<select className={juntar(campo, "mt-1 w-full min-h-10")} value={filters[key]} onChange={(e) => updateFilter(key, e.target.value)}><option value="">Todos</option>{options[key].map((value) => <option key={value} value={value}>{value}</option>)}</select></label>)}
      <label className="flex min-h-10 cursor-pointer items-center whitespace-nowrap text-[13px]"><input type="checkbox" checked={filters.late} onChange={(e) => updateFilter("late", e.target.checked)} className="mr-2 h-4 w-4 accent-current focus-visible:ring-2 focus-visible:ring-ring" />Só atrasados</label>
      <label className="flex min-h-10 cursor-pointer items-center whitespace-nowrap text-[13px]"><input type="checkbox" checked={filters.withoutLead} onChange={(e) => updateFilter("withoutLead", e.target.checked)} className="mr-2 h-4 w-4 accent-current focus-visible:ring-2 focus-visible:ring-ring" />Só sem lead</label>
    </>} />
    {emptyColumns.length > 0 && <div className="flex flex-wrap items-center gap-x-4 text-xs text-muted-foreground">
      <span>{emptyColumns.length} etapas sem cards</span>
      <button type="button" className={botao.discreto} aria-expanded={allEmptyExpanded} onClick={() => setExpandedEmpty(allEmptyExpanded ? [] : emptyColumns.map((column) => column.id))}>{allEmptyExpanded ? "Recolher etapas vazias" : "Expandir etapas vazias"}</button>
    </div>}
    <div className={juntar("grid min-w-0 gap-5", opened && "xl:grid-cols-[minmax(0,1fr)_360px]")}>
      <div className="min-w-0 space-y-4 md:flex md:items-stretch md:space-y-0 md:overflow-x-auto md:overscroll-x-contain motion-safe:md:scroll-smooth md:pb-3 md:[&>*+*]:ml-3" aria-label="Colunas do pós-venda">
        {columnGroups.map((group) => {
          const grouped = emptyColumns.some((item) => item.id === group[0].id) && !expandedEmpty.includes(group[0].id);
          const lanes = group.map((column) => {
          const list = visible.filter((card) => card.column === column.id);
          const sum = list.reduce((total, card) => total + (card.value ?? 0), 0);
          const empty = emptyColumns.some((item) => item.id === column.id);
          const collapsed = empty && !expandedEmpty.includes(column.id);
          const contentId = `${boardId}-column-${column.id}`;
          return <section key={column.id} aria-label={column.title} data-pos-venda-column={column.id} data-collapsed={collapsed} className="pv-lane min-w-0 overflow-hidden rounded-3xl border border-border md:shrink-0">
            {collapsed && <button type="button" className="pv-rail relative flex w-full items-center gap-3 p-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring" aria-expanded={false} aria-controls={contentId} aria-label={`Expandir ${column.title}: ${columnUi[column.id].description}`} title={`${column.title}: ${columnUi[column.id].description}`} onClick={() => toggleEmpty(column.id)}>
              <span aria-hidden="true" className={juntar("pv-lane-accent", columnUi[column.id].tone)} />
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-border bg-card text-xs font-semibold">{column.id}</span>
              <span className="pv-rail-title min-w-0 flex-1 text-sm font-semibold" title={column.title}>{column.title}</span>
              <span className="rounded-full bg-foreground px-2 py-1 text-xs text-background">0</span>
              {(column.id === 3 || column.id === 5) && <span className="whitespace-nowrap rounded-full bg-muted px-1.5 py-1 text-[10px] text-muted-foreground">Fase B</span>}
              <ChevronDown aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" />
            </button>}
            <div id={contentId} hidden={collapsed} className="pv-lane-scroll">
            <div className="sticky top-0 z-10 border-b border-border bg-muted px-4 pb-4 pt-5">
              <span aria-hidden="true" className={juntar("pv-lane-accent", columnUi[column.id].tone)} />
              <div className="flex items-start space-x-2.5"><span aria-hidden="true" className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-border bg-card text-xs font-semibold tabular-nums">{column.id}</span>
                <h2 className="min-w-0 flex-1 text-sm font-semibold leading-5"><span className="sr-only">{column.id}. </span>{column.title}</h2>
                <span className="flex h-7 min-w-7 shrink-0 items-center justify-center rounded-full bg-foreground px-2 text-xs font-semibold tabular-nums text-background">{snapshot ? list.length : "—"}</span>
              </div>
              {empty && !collapsed && <button type="button" className={juntar(botao.discreto, "mt-2 w-full text-xs")} aria-expanded={true} aria-controls={contentId} aria-label={`Recolher ${column.title}`} onClick={() => toggleEmpty(column.id)}>Recolher etapa <ChevronDown aria-hidden="true" className="ml-2 h-4 w-4 rotate-180" /></button>}
              <p className="mt-2 pl-10 text-xs tabular-nums text-muted-foreground">{snapshot ? money(sum) : "—"}</p>
            </div>
            <div className="pv-cards grid gap-3 p-3">
              {loading ? <Carregando forma="lista" linhas={2} rotulo={`Carregando ${column.title}`} /> : !snapshot && error ? <EstadoDeErro titulo="Dados indisponíveis" acao={<button type="button" onClick={onRetry} className={botao.discreto}>Tentar de novo</button>} />
                : !list.length ? <EmptyLane column={column.id} filtered={filterCount > 0} />
                : list.map((card) => <SaleCard key={card.id} card={card} now={now} onOpen={() => setSelected(card.id)} />)}
            </div>
            {column.id === 4 && <p className="px-4 pb-4 text-xs text-muted-foreground">{snapshot ? snapshot.handoffs.filter((h) => h.tipo !== "fechou").length : "—"} repasses de outro tipo</p>}
            {list.some((card) => card.value === null) && <p className="px-4 pb-4 text-xs text-muted-foreground">{list.filter((card) => card.value === null).length} sem valor registrado</p>}
            </div>
          </section>;
          });
          return grouped ? <div key={group[0].id} className="pv-empty-group">{lanes}</div> : lanes;
        })}
      </div>
      {opened && snapshot && <Detail card={opened} snapshot={snapshot} onClose={() => setSelected(null)} />}
    </div>
  </div>;
}
