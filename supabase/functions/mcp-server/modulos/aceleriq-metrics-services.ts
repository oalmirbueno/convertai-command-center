/**
 * MÉTRICAS REAIS para o MCP — Instagram e Meta Ads.
 *
 * Até aqui o MCP conhecia o TRABALHO (projetos, tarefas, ciclo, arquivos) e não
 * conhecia o RESULTADO dele. Um agente externo conseguia dizer o que a equipe
 * fez na semana e não conseguia dizer se funcionou — o que torna qualquer
 * análise ou proposta um chute bem escrito.
 *
 * As quatro leituras aqui fecham esse buraco: perfil e publicações do
 * Instagram, campanhas e desempenho diário do Meta Ads. Todas com histórico,
 * porque a pergunta que importa quase nunca é "quanto foi ontem" e sim "está
 * melhorando ou piorando".
 *
 * Cada leitura já devolve o cálculo que o agente faria por fora e erraria:
 * variação entre semanas encerradas de cada conta (a lista vem da mais recente
 * para a mais antiga, e inverter é o erro clássico) e agregação de campanha
 * (alcance não é somável).
 */

import { db, isUuid, READ_LIMITS } from './aceleriq-read-services.ts';
import { LIMITE_DA_COBERTURA, segundaCorrente, somarDias } from '../../_shared/semana-brasilia.ts';
import { metricasPorConta, numeroOuNulo, semVariacao } from './metricas-por-conta.ts';

const numero = (valor: unknown): number => {
  const n = Number(valor ?? 0);
  return Number.isFinite(n) ? n : 0;
};

/**
 * Frescor da coleta de cada conta de anúncios (26/11/2026). Sem isto o agente
 * lia número velho como se fosse de agora: a coleta ficou parada de 24 a 26/11
 * (token pessoal caído) e nada na resposta avisava. Números da conta e das
 * campanhas atualizam a cada ~10 min; criativos a cada ~20 min.
 */
export const CADENCIA_DA_COLETA = 'Números da conta e das campanhas a cada ~10 min; criativos a cada ~20 min.';
const ATRASO_MAXIMO_MS = 40 * 60 * 1000;

export async function coletaDasContas(clientId?: string) {
  let qa = db()
    .from('external_accounts')
    .select('id, client_id, external_id, display_name')
    .eq('platform', 'meta_ads')
    .eq('status', 'active')
    .limit(READ_LIMITS.maxPageSize);
  if (clientId) qa = qa.eq('client_id', clientId);
  const { data: contasData, error } = await qa;
  if (error) throw new Error(error.message);
  const contas = (contasData || []) as Array<Record<string, unknown>>;
  if (!contas.length) return { cadencia: CADENCIA_DA_COLETA, contas: [], alguma_atrasada: false };
  const { data: fotos, error: erroFotos } = await db()
    .from('ads_account_snapshot')
    .select('external_account_id, coletado_em, tentado_em, erro, saldo_disponivel, currency, account_status')
    .in('external_account_id', contas.map((c) => String(c.id)));
  if (erroFotos) throw new Error(erroFotos.message);
  const porConta = new Map(((fotos || []) as Array<Record<string, unknown>>).map((f) => [String(f.external_account_id), f]));
  const agora = Date.now();
  const lista = contas.map((c) => {
    const f = porConta.get(String(c.id)) ?? {};
    const coletadoEm = (f.coletado_em as string | null) ?? null;
    const atrasada = !coletadoEm || agora - new Date(coletadoEm).getTime() > ATRASO_MAXIMO_MS;
    return {
      client_id: c.client_id,
      conta: c.external_id,
      nome: c.display_name ?? null,
      coletado_em: coletadoEm,
      atrasada,
      // Erro só vale como atual quando a coleta está atrasada; senão é de uma tentativa antiga já superada.
      erro: atrasada ? ((f.erro as string | null) ?? null) : null,
      saldo_disponivel: f.saldo_disponivel ?? null,
      moeda: f.currency ?? null,
      account_status: f.account_status ?? null,
    };
  });
  return { cadencia: CADENCIA_DA_COLETA, contas: lista, alguma_atrasada: lista.some((c) => c.atrasada) };
}

/**
 * O CRM do cliente cruzado com os anúncios (public.crm_trafego_do_cliente): leads do tráfego pago por
 * campanha, vendas, valor ganho, gasto, custo por lead e por venda. Null quando a leitura falha; tem_crm
 * false quando o cliente não usa o CRM da Aceleriq. Sem contato do lead (só nome, etapa e valor).
 */
export async function crmDoCliente(clientId: string, dias = 30): Promise<Record<string, unknown> | null> {
  if (!isUuid(clientId)) return null;
  try {
    const { data, error } = await db().rpc('crm_trafego_do_cliente', { _client: clientId, _dias: dias });
    if (error) return null;
    return (data as Record<string, unknown>) ?? null;
  } catch {
    // A leitura do CRM nunca derruba o desempenho dos anúncios.
    return null;
  }
}

/** Teto de linhas semanais por chamada; ao alcançá-lo, a resposta avisa em `limits.truncated`. */
export const MAX_LINHAS_SEMANAIS = 2500;

/**
 * Semanas do Instagram, conta por conta: seguidores, alcance, interações.
 *
 * `weeks` conta semanas do calendário por conta (a corrente incluída), e não
 * linhas: o limite antigo, por linha, deixava de fora parte das contas da mesma
 * semana. A regra da comparação está em metricas-por-conta.ts.
 */
export async function listSocialMetrics(
  opts: { client_id?: string; weeks?: number },
  agora: Date = new Date(),
) {
  const semanas = Math.min(Math.max(opts.weeks ?? 12, 1), 52);
  if (opts.client_id && !isUuid(opts.client_id)) throw new Error('client_id must be a UUID');

  const corrente = segundaCorrente(agora);
  // A comparação precisa de três semanas (a corrente e duas encerradas), mesmo com `weeks` menor.
  const desde = somarDias(corrente, -7 * (Math.max(semanas, 3) - 1));
  const linhas: Array<Record<string, unknown>> = [];
  let truncado = false;

  for (let inicio = 0; ; inicio += READ_LIMITS.maxPageSize) {
    let qb = db()
      .from('social_metrics_weekly')
      .select(
        'client_id, platform, external_account_id, week_start, week_end, captured_at, followers, media_count, reach, profile_views, accounts_engaged, total_interactions',
      )
      .gte('week_start', desde)
      .lte('week_start', corrente);
    if (opts.client_id) qb = qb.eq('client_id', opts.client_id);
    // Da semana mais nova para a mais velha: se o teto cortar, corta o passado.
    const { data, error } = await qb
      .order('week_start', { ascending: false })
      .order('external_account_id', { ascending: true })
      .range(inicio, inicio + READ_LIMITS.maxPageSize - 1);
    if (error) throw new Error(error.message);
    const pagina = (data || []) as Array<Record<string, unknown>>;
    linhas.push(...pagina);
    if (pagina.length < READ_LIMITS.maxPageSize) break;
    if (linhas.length >= MAX_LINHAS_SEMANAIS) {
      // Página cheia no teto: pode haver mais, então a resposta não promete o todo.
      truncado = true;
      break;
    }
  }

  const { weeks, by_account, current_week_start, compared_weeks } = metricasPorConta(linhas, agora, semanas);
  // Com mais de uma conta, um número global misturaria perfis: fica null e o leitor usa by_account.
  const unica = by_account.length === 1 ? by_account[0] : null;

  return {
    weeks,
    latest: unica ? unica.latest : null,
    change_pct: unica ? unica.change_pct : semVariacao(),
    by_account,
    partial: weeks.some((linha) => linha.partial === true),
    current_week_start,
    compared_weeks,
    coverage_note: LIMITE_DA_COBERTURA,
    limits: { weeks_per_account: semanas, max_rows: MAX_LINHAS_SEMANAIS, truncated: truncado },
  };
}

/** Histórico de publicações com o desempenho real de cada uma. */
export async function listSocialPosts(opts: { client_id?: string; limit?: number }) {
  const limite = Math.min(Math.max(opts.limit ?? 25, 1), 100);
  let qb = db()
    .from('social_post_metrics')
    .select(
      'client_id, media_id, media_type, caption, permalink, posted_at, like_count, comments_count, reach, saved, shares, total_interactions, captured_at',
    )
    .order('posted_at', { ascending: false })
    .limit(limite);

  if (opts.client_id) {
    if (!isUuid(opts.client_id)) throw new Error('client_id must be a UUID');
    qb = qb.eq('client_id', opts.client_id);
  }

  const { data, error } = await qb;
  if (error) throw new Error(error.message);
  const linhas = (data || []) as Array<Record<string, unknown>>;

  // O ranking do que funcionou é sempre a pergunta seguinte à lista.
  const porInteracao = [...linhas].sort(
    (a, b) => numero(b.total_interactions) - numero(a.total_interactions),
  );

  return { posts: linhas, top_posts: porInteracao.slice(0, 5) };
}

/** Campanhas do Meta Ads: situação atual, objetivo e verba configurada. */
export async function listAdsCampaigns(opts: { client_id?: string; only_active?: boolean }) {
  let qb = db()
    .from('ads_campaigns')
    .select(
      'client_id, campaign_id, name, status, effective_status, objective, daily_budget, lifetime_budget, start_time, stop_time, updated_at',
    )
    .order('updated_at', { ascending: false })
    .limit(READ_LIMITS.maxPageSize);

  if (opts.client_id) {
    if (!isUuid(opts.client_id)) throw new Error('client_id must be a UUID');
    qb = qb.eq('client_id', opts.client_id);
  }
  // A situação que vale é a efetiva: campanha marcada como ativa pode estar
  // parada pela Meta por verba, conta ou reprovação.
  if (opts.only_active) qb = qb.eq('effective_status', 'ACTIVE');

  const { data, error } = await qb;
  if (error) throw new Error(error.message);
  return { campaigns: data || [], coleta: await coletaDasContas(opts.client_id) };
}

/**
 * Desempenho diário das campanhas, com o total do período junto.
 *
 * Devolve o dia E o agregado de propósito: o dia mostra tendência, o total
 * responde "quanto rendeu". Deixar o agente somar sozinho convida ao erro no
 * alcance, que NÃO é somável — a mesma pessoa alcançada em dois dias não são
 * duas pessoas. O maior dia também não é o alcance do período: sai à parte, em
 * maior_alcance_em_um_dia, e só com a série inteira: se a leitura bateu no teto
 * de linhas ou falta o alcance de algum dia, é null. `reach` do agregado é sempre
 * null, porque a base só guarda números diários, sem o total único da Meta.
 */
export async function listAdsPerformance(opts: { client_id?: string; days?: number }) {
  const dias = Math.min(Math.max(opts.days ?? 30, 1), 30);
  const desde = new Date();
  desde.setUTCDate(desde.getUTCDate() - (dias - 1));

  let qb = db()
    .from('ads_campaign_daily')
    .select(
      'client_id, campaign_id, campaign_name, objective, day, spend, impressions, reach, clicks, link_clicks, ctr, cpc, cpm, frequency, actions, cost_per_action, action_values',
    )
    .gte('day', desde.toISOString().slice(0, 10))
    .order('day', { ascending: false })
    .limit(READ_LIMITS.maxPageSize);

  // Vendas registradas a mao no painel: o pixel nao ve WhatsApp nem balcao.
  let qv = db()
    .from('ads_sales')
    .select('client_id, sold_at, platform, campaign_id, campaign_name, channel, quantity, value, source, note')
    .gte('sold_at', desde.toISOString().slice(0, 10))
    .order('sold_at', { ascending: false })
    .limit(READ_LIMITS.maxPageSize);

  if (opts.client_id) {
    if (!isUuid(opts.client_id)) throw new Error('client_id must be a UUID');
    qb = qb.eq('client_id', opts.client_id);
    qv = qv.eq('client_id', opts.client_id);
  }

  const [{ data, error }, { data: vendasData, error: vendasError }] = await Promise.all([qb, qv]);
  if (error) throw new Error(error.message);
  if (vendasError) throw new Error(vendasError.message);
  const linhas = (data || []) as Array<Record<string, unknown>>;
  const vendas = (vendasData || []) as Array<Record<string, unknown>>;
  // Página cheia: pode faltar dia antigo, então nenhum pico vale como o maior.
  const diariasCortadas = linhas.length >= READ_LIMITS.maxPageSize;

  // A Meta devolve a mesma compra sob varios nomes; contamos UM, nesta ordem.
  const TIPOS_COMPRA = ['omni_purchase', 'purchase', 'offsite_conversion.fb_pixel_purchase', 'onsite_conversion.purchase'];
  const compraDe = (lista: unknown): number => {
    if (!Array.isArray(lista)) return 0;
    const porTipo = new Map<string, number>();
    for (const a of lista as Array<Record<string, unknown>>) {
      const tipo = String(a?.action_type ?? '').toLowerCase();
      if (tipo) porTipo.set(tipo, (porTipo.get(tipo) ?? 0) + numero(a?.value));
    }
    for (const t of TIPOS_COMPRA) { const v = porTipo.get(t); if (v && v > 0) return v; }
    return 0;
  };
  const vendasPorCampanha = new Map<string, { registered: number; revenue: number }>();
  for (const v of vendas) {
    const chave = String(v.campaign_id ?? '');
    const atual = vendasPorCampanha.get(chave) ?? { registered: 0, revenue: 0 };
    atual.registered += Math.max(1, numero(v.quantity));
    atual.revenue += numero(v.value);
    vendasPorCampanha.set(chave, atual);
  }

  const porCampanha = new Map<string, Array<Record<string, unknown>>>();
  for (const linha of linhas) {
    const chave = String(linha.campaign_id);
    const lista = porCampanha.get(chave) || [];
    lista.push(linha);
    porCampanha.set(chave, lista);
  }

  const resumo = [...porCampanha.entries()]
    .map(([campaignId, lista]) => {
      let investido = 0;
      let exibicoes = 0;
      let cliquesNoLink = 0;
      const alcances = lista.map((linha) => numeroOuNulo(linha.reach));
      const serieLegivel = !diariasCortadas && alcances.every((a) => a !== null);
      const maiorAlcance = serieLegivel ? Math.max(...(alcances as number[])) : null;
      let comprasRastreadas = 0;
      let valorRastreado = 0;
      const resultados = new Map<string, number>();

      for (const linha of lista) {
        investido += numero(linha.spend);
        exibicoes += numero(linha.impressions);
        cliquesNoLink += numero(linha.link_clicks);
        comprasRastreadas += compraDe(linha.actions);
        valorRastreado += compraDe(linha.action_values);
        const acoes = Array.isArray(linha.actions)
          ? (linha.actions as Array<Record<string, unknown>>)
          : [];
        for (const acao of acoes) {
          const tipo = String(acao?.action_type ?? '');
          if (!tipo) continue;
          resultados.set(tipo, (resultados.get(tipo) ?? 0) + numero(acao?.value));
        }
      }

      return {
        campaign_id: campaignId,
        campaign_name: lista.find((l) => l.campaign_name)?.campaign_name ?? null,
        objective: lista.find((l) => l.objective)?.objective ?? null,
        days: lista.length,
        spend: Number(investido.toFixed(2)),
        impressions: exibicoes,
        reach: null,
        maior_alcance_em_um_dia: maiorAlcance,
        link_clicks: cliquesNoLink,
        // Cru de propósito: qual destes tipos É o resultado depende do
        // objetivo, e essa decisão é do leitor, não desta camada.
        results_by_type: Object.fromEntries(resultados),
        // Vendas: registradas a mão no painel + rastreadas pela plataforma
        // (pixel). É o número que paga o anúncio; otimize por ele.
        sales: (() => {
          const manuais = vendasPorCampanha.get(campaignId) ?? { registered: 0, revenue: 0 };
          const total = manuais.registered + comprasRastreadas;
          return {
            registered: manuais.registered,
            tracked: comprasRastreadas,
            total,
            revenue: Number((manuais.revenue + valorRastreado).toFixed(2)),
            cost_per_sale: total > 0 ? Number((investido / total).toFixed(2)) : null,
          };
        })(),
      };
    })
    .sort((a, b) => b.spend - a.spend);

  const vendasRegistradas = vendas.reduce((t, v) => t + Math.max(1, numero(v.quantity)), 0);
  const vendasRastreadas = resumo.reduce((t, c) => t + c.sales.tracked, 0);
  const receita = vendas.reduce((t, v) => t + numero(v.value), 0)
    + resumo.reduce((t, c) => t + (c.sales.revenue - (vendasPorCampanha.get(c.campaign_id)?.revenue ?? 0)), 0);
  const porCanal = new Map<string, number>();
  for (const v of vendas) porCanal.set(String(v.channel ?? 'outro'), (porCanal.get(String(v.channel ?? 'outro')) ?? 0) + Math.max(1, numero(v.quantity)));
  const gastoTotal = Number(resumo.reduce((soma, campanha) => soma + campanha.spend, 0).toFixed(2));
  const vendasTotal = vendasRegistradas + vendasRastreadas;

  const coleta = await coletaDasContas(opts.client_id);
  // 30/11/2026: o CRM do cliente (leads que a equipe dele marcou como tráfego pago, vendas e o custo real).
  const crm_do_cliente = opts.client_id ? await crmDoCliente(opts.client_id, dias) : null;
  return {
    period_days: dias,
    since: desde.toISOString().slice(0, 10),
    coleta,
    crm_do_cliente,
    daily: linhas,
    limits: { max_daily_rows: READ_LIMITS.maxPageSize, daily_truncated: diariasCortadas },
    by_campaign: resumo,
    // Vendas do período: cada registro manual (dia, canal, campanha, valor
    // quando se sabe) e o total já somado com as rastreadas pelo pixel.
    sales: {
      registered: vendasRegistradas,
      tracked: vendasRastreadas,
      total: vendasTotal,
      revenue: Number(receita.toFixed(2)),
      cost_per_sale: vendasTotal > 0 ? Number((gastoTotal / vendasTotal).toFixed(2)) : null,
      by_channel: Object.fromEntries(porCanal),
      items: vendas,
    },
    totals: {
      spend: gastoTotal,
      campaigns: resumo.length,
    },
  };
}

/* ────────────────── Criativos: a peça, e como ela foi ─────────────────── */

/** Soma segura de um campo numérico numa lista de dias. */
function soma(linhas: Array<Record<string, unknown>>, campo: string) {
  return linhas.reduce((t, l) => t + numero(l[campo]), 0);
}

/**
 * Desempenho POR CRIATIVO, que é a pergunta que campanha não responde.
 *
 * Campanha diz quanto se gastou; criativo diz QUAL PEÇA fez o trabalho. É
 * a diferença entre "a campanha rendeu" e "este vídeo rendeu, aquela arte
 * não" — e só a segunda dá o que fazer na semana seguinte.
 *
 * O alcance do período NÃO é somado: a mesma pessoa alcançada em dois dias
 * não são duas pessoas. Devolvo o maior dia, que é o piso honesto, com o
 * nome do campo dizendo isso.
 */
export async function listAdsCreatives(opts: {
  client_id?: string;
  days?: number;
  limit?: number;
}) {
  const dias = Math.min(Math.max(opts.days ?? 30, 1), 30);
  const teto = Math.min(Math.max(opts.limit ?? 50, 1), READ_LIMITS.maxPageSize);
  const desde = new Date();
  desde.setUTCDate(desde.getUTCDate() - (dias - 1));
  const desdeIso = desde.toISOString().slice(0, 10);

  let fichas = db()
    .from('ads_creatives')
    .select(
      'client_id, ad_id, ad_name, campaign_id, creative_id, thumbnail_url, image_url, video_id, titulo, corpo, status, effective_status, updated_at',
    )
    .order('updated_at', { ascending: false })
    .limit(READ_LIMITS.maxPageSize);

  let numeros = db()
    .from('ads_creative_daily')
    .select(
      'client_id, ad_id, ad_name, campaign_id, day, spend, impressions, reach, clicks, link_clicks, ctr, cpc, cpm, frequency, actions',
    )
    .gte('day', desdeIso)
    .order('day', { ascending: false })
    .limit(READ_LIMITS.maxPageSize);

  if (opts.client_id) {
    if (!isUuid(opts.client_id)) throw new Error('client_id must be a UUID');
    fichas = fichas.eq('client_id', opts.client_id);
    numeros = numeros.eq('client_id', opts.client_id);
  }

  const [{ data: fichaData, error: e1 }, { data: diaData, error: e2 }] = await Promise.all([
    fichas,
    numeros,
  ]);
  if (e1) throw new Error(e1.message);
  if (e2) throw new Error(e2.message);

  const dias_por_peca = new Map<string, Array<Record<string, unknown>>>();
  for (const linha of (diaData || []) as Array<Record<string, unknown>>) {
    const chave = String(linha.ad_id);
    const lista = dias_por_peca.get(chave);
    if (lista) lista.push(linha);
    else dias_por_peca.set(chave, [linha]);
  }

  const pecas = ((fichaData || []) as Array<Record<string, unknown>>).map((f) => {
    const seus = dias_por_peca.get(String(f.ad_id)) ?? [];
    const gasto = soma(seus, 'spend');
    const impressoes = soma(seus, 'impressions');
    const cliques = soma(seus, 'clicks');
    const cliquesNoLink = soma(seus, 'link_clicks');
    return {
      ad_id: f.ad_id,
      nome: f.ad_name,
      campaign_id: f.campaign_id,
      // A miniatura EXPIRA no lado da Meta. Quem consumir isto deve tratar
      // uma imagem que não carrega como normal, não como defeito.
      miniatura: f.thumbnail_url,
      imagem: f.image_url,
      video_id: f.video_id,
      titulo: f.titulo,
      corpo: f.corpo,
      situacao: f.effective_status ?? f.status,
      dias_com_dado: seus.length,
      gasto,
      impressoes,
      cliques,
      cliques_no_link: cliquesNoLink,
      // Alcance não soma: o maior dia é o piso honesto.
      maior_alcance_em_um_dia: seus.reduce((m, l) => Math.max(m, numero(l.reach)), 0),
      ctr_medio: impressoes > 0 ? Number(((cliques / impressoes) * 100).toFixed(4)) : null,
      custo_por_clique_no_link: cliquesNoLink > 0
        ? Number((gasto / cliquesNoLink).toFixed(4))
        : null,
    };
  });

  const comGasto = pecas.filter((p) => p.gasto > 0);
  const coleta = await coletaDasContas(opts.client_id);
  return {
    periodo_dias: dias,
    coleta,
    total_de_pecas: pecas.length,
    pecas: pecas.slice(0, teto),
    // O ranking existe para responder "o que repito na semana que vem?".
    // Só entra peça que gastou: comparar custo de quem não gastou nada
    // colocaria um zero enganoso no topo.
    melhores_por_custo_no_link: [...comGasto]
      .filter((p) => p.custo_por_clique_no_link !== null)
      .sort((a, b) => (a.custo_por_clique_no_link! - b.custo_por_clique_no_link!))
      .slice(0, 5)
      .map((p) => ({ ad_id: p.ad_id, nome: p.nome, custo: p.custo_por_clique_no_link, gasto: p.gasto })),
    maiores_gastos: [...comGasto]
      .sort((a, b) => b.gasto - a.gasto)
      .slice(0, 5)
      .map((p) => ({ ad_id: p.ad_id, nome: p.nome, gasto: p.gasto, ctr: p.ctr_medio })),
    sem_dado_no_periodo: pecas.filter((p) => p.dias_com_dado === 0).length,
  };
}
