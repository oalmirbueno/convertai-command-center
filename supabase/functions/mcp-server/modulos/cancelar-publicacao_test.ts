// INF-14 item 5 (03/12/2026): aceleriq_cancelar_publicacao. Sem banco nem rede: banco e RPC de mentira
// que seguem a regra de transition_editorial_publication (cancel/reopen) e do gatilho do motor.
import { assert, assertEquals, assertRejects, assertStringIncludes } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import type { AuthContext } from '../../_shared/mcp-auth.ts';
import { DataScopeError } from '../../_shared/mcp-auth.ts';
import { cancelarPublicacao, cancelarSchema, type DependenciasDoCancelar } from './cancelar-publicacao.ts';
import { ErroDaFerramenta } from './robustez.ts';
import { bancoFalso, type Tabelas, umaVezFalso } from './banco-falso-de-arquivos_test_util.ts';

const CLIENTE = '00000000-0000-4000-8000-0000000000aa';
const OUTRO = '00000000-0000-4000-8000-0000000000bb';
const POST = '11111111-1111-4111-8111-111111111111';
const PUB = '66666666-6666-4666-8666-666666666601';
const ctx: AuthContext = {
  keyId: '00000000-0000-0000-0000-000000000001',
  keyName: 'test-key',
  scopes: ['editorial:write'],
  origin: 'test',
  correlationId: '00000000-0000-0000-0000-0000000000cc',
  dataScope: { unrestricted: false, clientIds: [CLIENTE], principalUserId: '00000000-0000-0000-0000-000000000001', source: 'oauth' },
};
const AGORA = new Date('2026-12-03T15:00:00Z');

function tabelas(extra: Record<string, unknown> = {}): Tabelas {
  return {
    editorial_posts: [{ id: POST, client_id: CLIENTE, content_type: 'story', version: 2, archived_at: null }],
    editorial_publications: [{
      id: PUB, post_id: POST, client_id: CLIENTE, status: 'scheduled', version: 5,
      scheduled_at: '2026-12-04T13:00:00Z', permalink: null, ...extra,
    }],
  };
}

interface Opcoes {
  motor?: { stage: string; last_error: string | null } | null;
  motorFalha?: boolean;
  reopenFalha?: string;
  cancelFalha?: string;
}

function montar(t: Tabelas, o: Opcoes = {}) {
  const rpcs: Array<{ nome: string; args: Record<string, unknown> }> = [];
  let motor = o.motor ?? null;
  const deps: DependenciasDoCancelar = {
    banco: bancoFalso(t) as never,
    rpc: (nome, args) => {
      rpcs.push({ nome, args: structuredClone(args) });
      const pub = t.editorial_publications[0];
      const post = t.editorial_posts[0];
      if (pub.version !== args.p_expected_version) return Promise.reject(new Error('mesa:rpc_recusada transition_editorial_publication: publication changed; refresh before transitioning'));
      if (args.p_action === 'cancel') {
        if (o.cancelFalha) return Promise.reject(new Error(`mesa:rpc_recusada transition_editorial_publication: ${o.cancelFalha}`));
        if (pub.status === 'published') return Promise.reject(new Error('mesa:rpc_recusada transition_editorial_publication: published records cannot be cancelled'));
        pub.status = 'cancelled';
        if (motor) motor = { ...motor, stage: 'cancelled' };
      } else if (args.p_action === 'reopen') {
        if (o.reopenFalha) return Promise.reject(new Error(`mesa:rpc_recusada transition_editorial_publication: ${o.reopenFalha}`));
        pub.status = 'planned';
        pub.scheduled_at = null;
        pub.permalink = null;
      }
      pub.version = Number(pub.version) + 1;
      post.version = Number(post.version) + 1;
      return Promise.resolve({ publication_id: PUB, status: pub.status, version: pub.version, post_version: post.version, recovered: false });
    },
    motor: () => (o.motorFalha ? Promise.reject(new Error('mesa:leitura falha simulada')) : Promise.resolve(motor)),
    umaVez: umaVezFalso(),
    agora: () => AGORA,
  };
  return { deps, rpcs, lerMotor: () => motor };
}

const pedido = (extra: Record<string, unknown> = {}) => cancelarSchema.parse({
  publication_id: PUB, expected_version: 5, confirmar: true, idempotency_key: 'cancelar-0001', ...extra,
});

Deno.test('cancelar: cancel + reopen com a versão relida → planejada, sem data, nada apagado', async () => {
  const t = tabelas();
  const { deps, rpcs, lerMotor } = montar(t, { motor: { stage: 'cancelled', last_error: null } });
  const r = await cancelarPublicacao(pedido({ motivo: 'aguardando ok do Almir' }), ctx, deps) as Record<string, unknown>;
  assertEquals(rpcs.map((x) => x.args.p_action), ['cancel', 'reopen']);
  assertEquals(rpcs[0].args.p_expected_version, 5);
  assertEquals(rpcs[1].args.p_expected_version, 6, 'reopen usa a versão relida depois do cancel');
  assertEquals(rpcs[0].args.p_failure_reason, 'aguardando ok do Almir');
  assertEquals(r.estado, 'planejada');
  assertEquals(r.status, 'planned');
  assertEquals(r.scheduled_at, null);
  assertEquals(r.publication_version, 7);
  assertEquals(r.post_version, 4);
  assertEquals(r.mudou, true);
  assertEquals(r.nada_apagado, true);
  assertEquals(r.aviso, undefined);
  assertStringIncludes(String(r.proximo_passo), 'aceleriq_reagendar_publicacao');
  // Nada removido: a linha segue lá, o post também.
  assertEquals(t.editorial_publications.length, 1);
  assertEquals(t.editorial_posts.length, 1);
  assertEquals(lerMotor()?.stage, 'cancelled');
});

Deno.test('cancelar: reopen recusado deixa cancelada, com aviso claro e estado cancelada', async () => {
  const t = tabelas();
  const { deps, rpcs } = montar(t, { reopenFalha: 'this cancelled plan was not approved; create a revision' });
  const r = await cancelarPublicacao(pedido(), ctx, deps) as Record<string, unknown>;
  assertEquals(rpcs.map((x) => x.args.p_action), ['cancel', 'reopen']);
  assertEquals(r.estado, 'cancelada');
  assertEquals(r.status, 'cancelled');
  assertEquals(r.publication_version, 6);
  assertStringIncludes(String(r.aviso), 'fica cancelada: fora da Agenda, nada apagado');
  assertStringIncludes(String(r.aviso), 'pede revisão');
  assertStringIncludes(String(r.proximo_passo), 'Reagendar');
  assertEquals(t.editorial_publications.length, 1);
});

Deno.test('cancelar: voltar_para_planejado=false só cancela', async () => {
  const t = tabelas();
  const { deps, rpcs } = montar(t);
  const r = await cancelarPublicacao(pedido({ voltar_para_planejado: false }), ctx, deps) as Record<string, unknown>;
  assertEquals(rpcs.map((x) => x.args.p_action), ['cancel']);
  assertEquals(r.estado, 'cancelada');
  assertEquals(r.aviso, undefined);
});

Deno.test('cancelar: publicada é recusada antes de qualquer RPC', async () => {
  const t = tabelas({ status: 'published', permalink: 'https://instagram.com/p/x' });
  const { deps, rpcs } = montar(t);
  const e = await assertRejects(() => cancelarPublicacao(pedido(), ctx, deps), ErroDaFerramenta);
  assertEquals(e.codigo, 'publicada');
  assertStringIncludes(e.message, 'já foi publicada');
  assertEquals(rpcs.length, 0);
  assertEquals(t.editorial_publications[0].status, 'published');
});

Deno.test('cancelar: envio em andamento (motor fora de done/failed/cancelled) é recusado sem RPC', async () => {
  for (const stage of ['publish', 'processing', 'sign', 'verify']) {
    const t = tabelas();
    const { deps, rpcs } = montar(t, { motor: { stage, last_error: null } });
    const e = await assertRejects(() => cancelarPublicacao(pedido(), ctx, deps), ErroDaFerramenta);
    assertEquals(e.codigo, 'envio_em_andamento');
    assertStringIncludes(e.message, `etapa ${stage}`);
    assertEquals(e.detalhes, { etapa: stage });
    assertEquals(rpcs.length, 0);
    assertEquals(t.editorial_publications[0].status, 'scheduled');
  }
  // queued com hora já chegada também é envio começando.
  const t = tabelas({ scheduled_at: '2026-12-03T14:00:00Z' });
  const { deps, rpcs } = montar(t, { motor: { stage: 'queued', last_error: null } });
  await assertRejects(() => cancelarPublicacao(pedido(), ctx, deps), ErroDaFerramenta, 'etapa queued');
  assertEquals(rpcs.length, 0);
});

Deno.test('cancelar: job queued de reagendada com hora no futuro e job terminado não bloqueiam', async () => {
  for (const stage of ['queued', 'done', 'failed', 'cancelled']) {
    const t = tabelas();
    const { deps, rpcs } = montar(t, { motor: { stage, last_error: null } });
    const r = await cancelarPublicacao(pedido(), ctx, deps) as Record<string, unknown>;
    assertEquals(r.estado, 'planejada', stage);
    assertEquals(rpcs.length, 2);
  }
});

Deno.test('cancelar: motor ilegível não arrisca (transitório, sem RPC)', async () => {
  const t = tabelas();
  const { deps, rpcs } = montar(t, { motorFalha: true });
  const e = await assertRejects(() => cancelarPublicacao(pedido(), ctx, deps), ErroDaFerramenta);
  assertEquals(e.codigo, 'indisponivel');
  assert(e.transitorio);
  assertEquals(rpcs.length, 0);
});

Deno.test('cancelar: versão errada é recusada antes da RPC, com versao_atual', async () => {
  const t = tabelas();
  const { deps, rpcs } = montar(t);
  const e = await assertRejects(() => cancelarPublicacao(pedido({ expected_version: 2 }), ctx, deps), ErroDaFerramenta);
  assertEquals(e.codigo, 'versao_desatualizada');
  assertEquals(e.detalhes, { versao_atual: 5, versao_enviada: 2 });
  assertStringIncludes(e.message, 'A versão atual da publicação é 5');
  assertStringIncludes(String(e.dica), 'não a versão do post');
  assertEquals(rpcs.length, 0);
});

Deno.test('cancelar: replay da mesma chave não cancela de novo', async () => {
  const t = tabelas();
  const { deps, rpcs } = montar(t);
  await cancelarPublicacao(pedido(), ctx, deps);
  const r = await cancelarPublicacao(pedido(), ctx, deps) as Record<string, unknown>;
  assertEquals(r.replay, true);
  assertEquals(rpcs.length, 2, 'só o cancel e o reopen da primeira chamada');
});

Deno.test('cancelar: cliente fora do escopo é recusado antes de ler status ou chamar RPC', async () => {
  const t = tabelas({ client_id: OUTRO, status: 'published' });
  const { deps, rpcs } = montar(t);
  await assertRejects(() => cancelarPublicacao(pedido(), ctx, deps), DataScopeError);
  assertEquals(rpcs.length, 0);
});

Deno.test('cancelar: já cancelada ou planejada sem data não muda nada', async () => {
  for (const [extra, estado] of [[{ status: 'cancelled' }, 'cancelada'], [{ status: 'planned', scheduled_at: null }, 'planejada']] as const) {
    const t = tabelas(extra);
    const { deps, rpcs } = montar(t);
    const r = await cancelarPublicacao(pedido(), ctx, deps) as Record<string, unknown>;
    assertEquals(r.mudou, false);
    assertEquals(r.estado, estado);
    assertStringIncludes(String(r.aviso), 'Nada foi alterado');
    assertEquals(rpcs.length, 0);
  }
  // Planejada COM data (o robô poderia agendar): sai da Agenda.
  const t = tabelas({ status: 'planned' });
  const { deps, rpcs } = montar(t);
  const r = await cancelarPublicacao(pedido(), ctx, deps) as Record<string, unknown>;
  assertEquals(rpcs.map((x) => x.args.p_action), ['cancel', 'reopen']);
  assertEquals(r.scheduled_at, null);
});

Deno.test('cancelar (revisão Codex): planejada sem data com voltar_para_planejado=false é cancelada de fato', async () => {
  const t = tabelas({ status: 'planned', scheduled_at: null });
  const { deps, rpcs } = montar(t);
  const r = await cancelarPublicacao(pedido({ voltar_para_planejado: false, motivo: 'substituir pelo post novo' }), ctx, deps) as Record<string, unknown>;
  assertEquals(rpcs.map((x) => x.args.p_action), ['cancel'], 'só o cancel, sem reopen');
  assertEquals(rpcs[0].args.p_expected_version, 5);
  assertEquals(rpcs[0].args.p_failure_reason, 'substituir pelo post novo');
  assertEquals(r.mudou, true);
  assertEquals(r.estado, 'cancelada');
  assertEquals(r.status, 'cancelled');
  assertEquals(r.publication_version, 6);
  assertEquals(r.aviso, undefined);
  assertEquals(t.editorial_publications[0].status, 'cancelled');
  assertEquals(t.editorial_publications.length, 1, 'nada apagado');
});

Deno.test('cancelar: recusas do banco viram frase clara e nada muda', async () => {
  const casos: Array<[string, string]> = [
    ['cannot cancel a plan while its approval is in progress; create a revision', 'aprovacao_em_andamento'],
    ['editorial approval snapshot changed; refresh before cancelling', 'aprovacao_mudou'],
    ['O envio a plataforma ja foi iniciado. Confira o resultado antes de cancelar; o painel nao garante interromper esta publicacao.', 'envio_em_andamento'],
    ['publication not found or transition access denied', 'sem_permissao'],
  ];
  for (const [msg, codigo] of casos) {
    const t = tabelas();
    const { deps, rpcs } = montar(t, { cancelFalha: msg });
    const e = await assertRejects(() => cancelarPublicacao(pedido(), ctx, deps), ErroDaFerramenta);
    assertEquals(e.codigo, codigo, msg);
    assertStringIncludes(e.message, 'Nada foi alterado');
    assertEquals(rpcs.length, 1);
    assertEquals(t.editorial_publications[0].status, 'scheduled');
  }
});

Deno.test('cancelar: schema fechado, confirmar obrigatório, motivo curto, voltar_para_planejado padrão true', () => {
  assertEquals(pedido().voltar_para_planejado, true);
  assert(!cancelarSchema.safeParse({ publication_id: PUB, expected_version: 5, idempotency_key: 'cancelar-0001' }).success);
  assert(!cancelarSchema.safeParse({ publication_id: PUB, expected_version: 5, confirmar: true, idempotency_key: 'cancelar-0001', motivo: 'x'.repeat(201) }).success);
  assert(!cancelarSchema.safeParse({ publication_id: PUB, expected_version: 5, confirmar: true, idempotency_key: 'cancelar-0001', apagar: true }).success);
});
