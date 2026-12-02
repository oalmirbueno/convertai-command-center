/**
 * Ponte do MCP para as mesas (regras puras, sem Deno e sem banco).
 *
 * MCP 2.3: o agente não só lê as mesas, também AGE nelas. A regra de negócio
 * continua morando em cada mesa (agente-calendario, mesa-ads, estudio-arte e
 * as RPCs do banco): o MCP chama a função da mesa pelo servidor, com a
 * identidade da PESSOA conectada, e nunca refaz a regra aqui.
 *
 * Por que a identidade da pessoa e não a chave de serviço: as mesas conferem
 * equipe e acesso ao cliente com o JWT de quem chama (can_access_client lê
 * auth.uid(), o Estúdio sobe arquivo e registra em Arquivos com esse JWT).
 * Chamar com a chave de serviço pularia exatamente essas guardas. Então:
 *
 * - Conexão OAuth (ChatGPT, Claude): o token de acesso do Supabase da pessoa
 *   já validado na entrada do MCP segue para a mesa. A mesa confere tudo de
 *   novo, como se a pessoa tivesse clicado na tela, e grava criado_por = ela.
 * - Chave de API (mcp_live_*): não tem pessoa com sessão. A ação é recusada
 *   com a explicação, e a leitura continua valendo. O caminho para chave de
 *   API está descrito em docs/cerebro/AGENTES.md (ponte de serviço), e só
 *   entra quando as mesas aceitarem essa chamada.
 *
 * Este arquivo guarda o que dá para testar sem rede: a lista fechada de
 * funções e ações que a ponte pode chamar, os prazos, e a leitura da
 * resposta com fôlego (espaços antes do JSON, erro com campo `error`).
 */

/**
 * Funções e ações que a ponte pode chamar. Qualquer outra é recusada antes da rede.
 *
 * MCP 2.12 (16/10/2026): a Mesa Ads abre o caminho da tela até o gestor
 * (plano_gerar, criativos_produzir, pacote_enviar e a fila do Estúdio,
 * enfileirar). Mexer na conta da Meta (conta_acao_executar,
 * conta_montagem_ativar, gerenciador_acao) e gerar fora da fila (gerar_card)
 * continuam fora.
 */
export const ACOES_DA_PONTE = {
  'agente-calendario': [
    'pedido_livre', 'gravar', 'campanha_criar', 'campanha_salvar',
    // MCP 2.17 (22/10/2026): as ações novas da campanha, as mesmas da tela (o agente-calendario
    // confere acesso, custo e protege peça aprovada/publicada).
    'campanha_mudanca_planejar', 'campanha_mudanca_confirmar', 'campanha_mudanca_desfazer', 'campanha_versao_voltar',
    'campanha_reorganizar', 'campanha_mercado', 'campanha_roteiro_video', 'campanha_trilha',
    // 16/11/2026: arquivar/desarquivar e editar o período (sem IA, sem custo).
    'campanha_arquivar', 'campanha_periodo',
  ],
  'mesa-ads': ['briefing_salvar', 'oferta_salvar', 'oferta_do_contexto', 'plano_gerar', 'criativos_produzir', 'pacote_enviar', 'criativos_da_campanha_mesa'],
  'estudio-arte': ['entregar', 'enfileirar'],
  // MCP 2.51 (02/12/2026): só a LEITURA da simulação da grade (aceleriq_simulacao_grade). A ação não grava,
  // não chama a Meta nem IA. Nenhuma outra ação da mesa-instagram (bio, capas, ordem, redes) entra aqui.
  'mesa-instagram': ['simulacao_grade'],
} as const;

export type FuncaoDaMesa = keyof typeof ACOES_DA_PONTE;
export type AcaoDaMesa<F extends FuncaoDaMesa = FuncaoDaMesa> = (typeof ACOES_DA_PONTE)[F][number];

/** Ações com IA ou entrega de arquivo: podem passar de 150 s (a mesa responde com fôlego). */
export const ACOES_LONGAS_DA_PONTE: ReadonlySet<string> = new Set([
  'agente-calendario:pedido_livre',
  'agente-calendario:campanha_criar',
  'estudio-arte:entregar',
  'mesa-ads:plano_gerar',
  'mesa-ads:criativos_produzir',
  'agente-calendario:campanha_mudanca_planejar',
  'agente-calendario:campanha_mudanca_confirmar',
  'agente-calendario:campanha_reorganizar',
  'agente-calendario:campanha_mercado',
  'agente-calendario:campanha_roteiro_video',
  'agente-calendario:campanha_trilha',
]);

/** RPCs do banco que a ponte pode chamar como a pessoa. */
export const RPCS_DA_PONTE = [
  'mesa_enviar_para_aprovacao',
  'transition_editorial_publication',
  'withdraw_file_client_approval',
  'editar_legenda_publicacao_aprovada',
  'ajustar_formato_publicacao_aprovada',
  // MCP 2.28: revisão interna da peça e pedido ao dono. Nenhuma das duas aprova pelo cliente, agenda ou publica.
  'revisar_trabalho_interno',
  'marcar_precisa_do_dono',
  // MCP 2.30: cria a publicação planejada (sem data) de post já aprovado. O banco confere aprovação, conta e projeto; não agenda nem publica.
  'save_editorial_post',
  // MCP 2.38: envio de arquivo ou carrossel de Arquivos pela raiz, a mesma regra de mesa_enviar_para_aprovacao
  // (admin/gestor libera ao cliente; design/tráfego pede a revisão da agência). Não agenda nem publica.
  'admin_release_file_now',
  'request_file_agency_review',
  // MCP 2.39.2: autoaprovação interna (só o cliente interno, decidido no código do MCP). O mesmo caminho do
  // painel quando o admin aprova pelo cliente: a RPC exige admin/gestor e acesso ao cliente. Não agenda nem publica.
  'aprovar_pelo_cliente',
  // MCP 2.39.3: áudio do Reel e música sugerida (migração 20261126153016, aplicada em 26/11). Cada RPC confere a permissão
  // da pessoa no cliente; áudio só em Reel do Instagram. Não aprova, não agenda e não publica.
  'editorial_reel_audio_definir',
  'editorial_reel_audio_remover',
  'editorial_post_musica_definir',
  'editorial_post_musica_remover',
  // MCP 2.52.0 (migração 20261202170302): rascunho privado do post (só editorial_post_internal) e troca de um
  // card de carrossel numa transação. As duas exigem equipe com o cliente na carteira e recusam o próprio cliente.
  // Nenhuma aprova, envia ao cliente, cria publicação, agenda ou publica.
  'editar_rascunho_editorial',
  'trocar_card_de_carrossel',
] as const;
export type RpcDaPonte = (typeof RPCS_DA_PONTE)[number];

export function acaoPermitida(funcao: string, acao: string): funcao is FuncaoDaMesa {
  const lista = (ACOES_DA_PONTE as Record<string, readonly string[]>)[funcao];
  return Array.isArray(lista) && lista.includes(acao);
}

/**
 * Prazo da chamada à mesa. A longa espera até 340 s: as mesas dão até 300 s
 * para a IA e respondem com fôlego; o MCP também responde com fôlego (ver
 * mcp-server/index.ts), então nenhuma ponta morre no corte de 150 s.
 */
export function prazoDaAcao(funcao: string, acao: string): number {
  return ACOES_LONGAS_DA_PONTE.has(`${funcao}:${acao}`) ? 340_000 : 60_000;
}

export type RespostaDaMesa =
  | { ok: true; dados: Record<string, unknown> }
  | { ok: false; codigo: string; mensagem: string; status: number; detalhes: Record<string, unknown> | null };

/**
 * Lê a resposta de uma mesa.
 *
 * A resposta com fôlego chega com 200 e espaços antes do JSON; o erro real
 * vem no corpo, com `error` (código) e `status_http`. A resposta curta usa o
 * status HTTP de verdade. As duas formas caem aqui.
 */
export function lerRespostaDaMesa(texto: string, status: number): RespostaDaMesa {
  let corpo: unknown = null;
  try {
    corpo = JSON.parse(String(texto ?? '').trim() || 'null');
  } catch {
    return { ok: false, codigo: 'resposta_invalida', mensagem: 'A mesa respondeu algo que não é JSON.', status: status || 502, detalhes: null };
  }
  const obj = corpo && typeof corpo === 'object' && !Array.isArray(corpo) ? (corpo as Record<string, unknown>) : null;
  const codigo = obj && typeof obj.error === 'string' ? obj.error : null;
  if (status >= 400 || codigo) {
    const statusReal = typeof obj?.status_http === 'number' ? obj.status_http : (status >= 400 ? status : 500);
    const mensagem = typeof obj?.mensagem === 'string' ? obj.mensagem
      : typeof obj?.message === 'string' ? obj.message
      : 'A mesa recusou o pedido.';
    const detalhes: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj ?? {})) {
      if (!['error', 'mensagem', 'message', 'status_http'].includes(k)) detalhes[k] = v;
    }
    return { ok: false, codigo: codigo ?? `http_${statusReal}`, mensagem, status: statusReal, detalhes: Object.keys(detalhes).length ? detalhes : null };
  }
  if (!obj) return { ok: false, codigo: 'resposta_vazia', mensagem: 'A mesa não devolveu dados.', status: status || 502, detalhes: null };
  return { ok: true, dados: obj };
}

/**
 * Lâminas de um trabalho do Estúdio: as da direção, as que já têm arte (alguma
 * versão com imagem gravada) e as que faltam gerar. Sem direção, nada.
 */
export function laminasDoTrabalho(trabalho: unknown): { ordens: number[]; com_arte: number[]; sem_arte: number[] } {
  const obj = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
  const ordemDe = (v: unknown) => {
    const n = Number(obj(v).ordem);
    return Number.isInteger(n) ? n : null;
  };
  const t = obj(trabalho);
  const cardsDaDirecao = obj(t.direcao).cards;
  const ordens = [...new Set((Array.isArray(cardsDaDirecao) ? cardsDaDirecao : []).map(ordemDe).filter((n): n is number => n !== null))]
    .sort((a, b) => a - b);
  const geradas = new Set(
    (Array.isArray(t.cards) ? t.cards : [])
      .filter((c) => typeof obj(c).storage_path === 'string' && String(obj(c).storage_path).trim() !== '')
      .map(ordemDe)
      .filter((n): n is number => n !== null),
  );
  return {
    ordens,
    com_arte: ordens.filter((o) => geradas.has(o)),
    sem_arte: ordens.filter((o) => !geradas.has(o)),
  };
}

/** Mensagem para quem conecta com chave de API e tenta agir. */
export const AVISO_ACAO_SO_COM_PESSOA =
  'Agir nas mesas pelo MCP exige a sessão de uma pessoa: conexão OAuth (ChatGPT, Claude ou Paperclip com a conta da pessoa) ou chave de API cujo dono da chave é admin ou gestor da equipe (a ação sai em nome do dono). A mesa confere equipe e acesso ao cliente com essa sessão e grava quem fez. Chave sem dono só lê as mesas. Peça para a pessoa conectar pelo OAuth ou faça a ação no painel.';

/** Prova de quem fez, devolvida em toda ação (o log de auditoria do MCP guarda o resto). */
export function feitoPor(ctx: { keyId: string; origin: string | null; correlationId?: string; dataScope?: { principalUserId: string | null } }) {
  return {
    via: 'mcp',
    principal: ctx.keyId,
    pessoa: ctx.dataScope?.principalUserId ?? null,
    correlation_id: ctx.correlationId ?? null,
    registro: 'mcp_audit_log (entrada sem segredo) e criado_por na mesa',
  };
}

/**
 * Junta o briefing de anúncios novo com o atual, seção por seção.
 *
 * briefing_salvar da Mesa Ads grava uma VERSÃO NOVA inteira: o que não vier
 * vira vazio. Pela tela isso é certo (o formulário manda tudo); pelo MCP o
 * agente costuma mandar só a parte que mudou. Então o que vier substitui a
 * seção (objeto: campo a campo; lista: a lista inteira) e o resto fica como
 * estava.
 *
 * Autorização de depoimento e rosto (provas[].autorizado) é gesto humano: o
 * agente não marca. Prova nova entra como não autorizada; prova que já
 * existia com o mesmo texto mantém a marca que tinha.
 */
export function juntarBriefingDeAds(atual: Record<string, unknown> | null, novo: Record<string, unknown>): Record<string, unknown> {
  const base = atual ?? {};
  const obj = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
  const saida: Record<string, unknown> = {
    oferta: obj(base.oferta),
    publico: obj(base.publico),
    objecoes: Array.isArray(base.objecoes) ? base.objecoes : [],
    provas: Array.isArray(base.provas) ? base.provas : [],
    destino: obj(base.destino),
    objetivo: obj(base.objetivo),
    restricoes: typeof base.restricoes === 'string' ? base.restricoes : null,
  };
  for (const secao of ['oferta', 'publico', 'destino', 'objetivo'] as const) {
    if (novo[secao] && typeof novo[secao] === 'object' && !Array.isArray(novo[secao])) {
      saida[secao] = { ...obj(saida[secao]), ...obj(novo[secao]) };
    }
  }
  if (Array.isArray(novo.objecoes)) saida.objecoes = novo.objecoes;
  if (Array.isArray(novo.provas)) {
    const autorizadas = new Set(
      (Array.isArray(base.provas) ? base.provas : [])
        .filter((p) => obj(p).autorizado === true)
        .map((p) => String(obj(p).texto ?? '').trim().toLowerCase()),
    );
    saida.provas = novo.provas.map((p) => {
      const o = obj(p);
      return { ...o, autorizado: autorizadas.has(String(o.texto ?? '').trim().toLowerCase()) };
    });
  }
  if (typeof novo.restricoes === 'string' || novo.restricoes === null) saida.restricoes = novo.restricoes;
  return saida;
}
