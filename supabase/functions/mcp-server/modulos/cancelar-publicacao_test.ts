// MCP 2.50.0 (30/11/2026): cancelar publicação da Agenda, sem banco nem rede.
import { assert, assertEquals, assertRejects } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import type { AuthContext } from '../../_shared/mcp-auth.ts';
import { DataScopeError } from '../../_shared/mcp-auth.ts';
import { MCP_VERSION } from '../../_shared/mcp-release.ts';
import {
  AVISO_DO_CANCELAMENTO,
  cancelarPublicacao,
  cancelarSchema,
  idsDoPedido,
  type DependenciasDoCancelamento,
} from './cancelar-publicacao.ts';
import { umaVezFalso } from './banco-falso-de-arquivos_test_util.ts';

const CLIENTE_A = '00000000-0000-4000-8000-0000000000aa';
const CLIENTE_B = '00000000-0000-4000-8000-0000000000bb';
const PESSOA = '00000000-0000-4000-8000-000000000001';
const P_PLAN = '10000000-0000-4000-8000-000000000001';
const P_SCHED = '10000000-0000-4000-8000-000000000002';
const P_CANC = '10000000-0000-4000-8000-000000000003';
const P_PUB = '10000000-0000-4000-8000-000000000004';
const P_FORA = '10000000-0000-4000-8000-000000000005';
const P_SUMIU = '10000000-0000-4000-8000-000000000009';

const ctx: AuthContext = {
  keyId: 'key-0001',
  keyName: 'test-key',
  scopes: ['editorial:write'],
  origin: 'test',
  correlationId: '00000000-0000-0000-0000-0000000000cc',
  dataScope: { unrestricted: false, clientIds: [CLIENTE_A], principalUserId: PESSOA, source: 'oauth' },
};

type Linha = { id: string; client_id: string; post_id: string; status: string; version: number };

function linhasBase(): Linha[] {
  return [
    { id: P_PLAN, client_id: CLIENTE_A, post_id: 'post-1', status: 'planned', version: 1 },
    { id: P_SCHED, client_id: CLIENTE_A, post_id: 'post-2', status: 'scheduled', version: 4 },
    { id: P_CANC, client_id: CLIENTE_A, post_id: 'post-3', status: 'cancelled', version: 6 },
    { id: P_PUB, client_id: CLIENTE_A, post_id: 'post-4', status: 'published', version: 9 },
    { id: P_FORA, client_id: CLIENTE_B, post_id: 'post-5', status: 'scheduled', version: 2 },
  ];
}

type Chamada = { nome: string; args: Record<string, unknown> };
type Rpc = (args: Record<string, unknown>, linhas: Linha[]) => unknown;

/** Banco falso (select/eq/in/maybeSingle) e RPC que, por padrão, cancela como a real. */
function montar(opcoes: { rpc?: Rpc; linhas?: Linha[]; erroNaReleitura?: { message: string } } = {}) {
  const linhas = opcoes.linhas ?? linhasBase();
  const chamadas: Chamada[] = [];
  const banco = {
    from(tabela: string) {
      assertEquals(tabela, 'editorial_publications');
      let filtro: (l: Linha) => boolean = () => true;
      // deno-lint-ignore no-explicit-any
      const q: any = {
        select: () => q,
        eq: (c: keyof Linha, v: unknown) => { filtro = (l) => l[c] === v; return q; },
        in: (c: keyof Linha, vs: unknown[]) => { filtro = (l) => vs.includes(l[c]); return q; },
        maybeSingle: () => opcoes.erroNaReleitura
          ? Promise.resolve({ data: null, error: opcoes.erroNaReleitura })
          : Promise.resolve({ data: linhas.filter(filtro).map((l) => ({ ...l }))[0] ?? null, error: null }),
        then: (ok: (r: unknown) => unknown, f?: (e: unknown) => unknown) =>
          Promise.resolve({ data: linhas.filter(filtro).map((l) => ({ ...l })), error: null }).then(ok, f),
      };
      return q;
    },
  };
  const padrao: Rpc = (args, ls) => {
    const l = ls.find((x) => x.id === args.p_publication_id)!;
    if (l.status === 'cancelled') return { publication_id: l.id, status: 'cancelled', version: l.version, recovered: true };
    if (l.version !== args.p_expected_version) throw new Error('mesa:rpc_recusada transition_editorial_publication: publication changed; refresh before transitioning');
    l.status = 'cancelled';
    l.version += 1;
    return { publication_id: l.id, status: 'cancelled', version: l.version, recovered: false };
  };
  const rpc = opcoes.rpc ?? padrao;
  const deps: DependenciasDoCancelamento = {
    banco,
    rpc: (nome, args) => {
      chamadas.push({ nome, args });
      try {
        return Promise.resolve(rpc(args, linhas));
      } catch (e) {
        return Promise.reject(e);
      }
    },
    umaVez: umaVezFalso(),
    agora: () => new Date('2026-11-30T15:00:00Z'),
  };
  return { deps, chamadas, linhas };
}

const entrada = (extra: Record<string, unknown>) =>
  cancelarSchema.parse({ confirmar: true, idempotency_key: 'cancelar-0001', ...extra });

// deno-lint-ignore no-explicit-any
type Resp = Record<string, any>;

Deno.test('cancelar: planned e scheduled chamam a RPC com cancel, versão lida e nota com motivo e autor', async () => {
  const { deps, chamadas } = montar();
  const r = await cancelarPublicacao(entrada({ publication_ids: [P_PLAN, P_SCHED], motivo: 'Cliente pediu para tirar' }), ctx, deps) as Resp;
  assertEquals(chamadas.length, 2);
  for (const [i, [id, v]] of ([[P_PLAN, 1], [P_SCHED, 4]] as const).entries()) {
    const a = chamadas[i];
    assertEquals(a.nome, 'transition_editorial_publication');
    assertEquals(a.args.p_publication_id, id);
    assertEquals(a.args.p_action, 'cancel');
    assertEquals(a.args.p_expected_version, v);
    assertEquals(a.args.p_timezone, null);
    assertEquals(a.args.p_scheduled_at, null);
    const nota = a.args.p_failure_reason as string;
    assert(nota.startsWith(`Cancelada via MCP ${MCP_VERSION} por`), nota);
    assert(nota.includes(PESSOA) && nota.includes('Cliente pediu para tirar'), nota);
    assert(nota.length <= 500);
  }
  assertEquals(r.ok, true);
  assertEquals([r.total, r.canceladas, r.ja_canceladas, r.recusadas], [2, 2, 0, 0]);
  assertEquals(r.itens[0], {
    publication_id: P_PLAN, resultado: 'cancelada', status: 'cancelled', version: 2,
    cancelada_por: PESSOA, cancelada_em: '2026-11-30T15:00:00.000Z',
  });
  assertEquals(r.itens[1].version, 5);
  assertEquals(r.aviso, AVISO_DO_CANCELAMENTO);
});

Deno.test('cancelar: sem pessoa na credencial, a nota leva o operador (keyId)', async () => {
  const { deps, chamadas } = montar();
  const semPessoa: AuthContext = { ...ctx, dataScope: { ...ctx.dataScope!, principalUserId: null } };
  await cancelarPublicacao(entrada({ publication_id: P_PLAN }), semPessoa, deps);
  assertEquals(chamadas[0].args.p_failure_reason, `Cancelada via MCP ${MCP_VERSION} por operador key-0001`);
});

Deno.test('cancelar: já cancelada volta ja_cancelada sem RPC; repetir também', async () => {
  const { deps, chamadas } = montar();
  const r1 = await cancelarPublicacao(entrada({ publication_id: P_CANC }), ctx, deps) as Resp;
  const r2 = await cancelarPublicacao(entrada({ publication_id: P_CANC, idempotency_key: 'cancelar-0002' }), ctx, deps) as Resp;
  assertEquals(chamadas.length, 0);
  for (const r of [r1, r2]) {
    assertEquals(r.ok, true);
    assertEquals(r.ja_canceladas, 1);
    assertEquals(r.itens[0].resultado, 'ja_cancelada');
    assertEquals(r.itens[0].status, 'cancelled');
  }
  // Cancelar uma e repetir com outra chave: a segunda vez é ja_cancelada (a RPC não é chamada de novo).
  const m = montar();
  await cancelarPublicacao(entrada({ publication_id: P_PLAN, idempotency_key: 'cancelar-0003' }), ctx, m.deps);
  const de_novo = await cancelarPublicacao(entrada({ publication_id: P_PLAN, idempotency_key: 'cancelar-0004' }), ctx, m.deps) as Resp;
  assertEquals(m.chamadas.length, 1);
  assertEquals(de_novo.itens[0].resultado, 'ja_cancelada');
  // Mesma chave: o umaVez não refaz.
  const replay = await cancelarPublicacao(entrada({ publication_id: P_PLAN, idempotency_key: 'cancelar-0003' }), ctx, m.deps) as Resp;
  assertEquals(replay.replay, true);
  assertEquals(m.chamadas.length, 1);
});

Deno.test('cancelar: publicada recusa ja_publicada sem RPC', async () => {
  const { deps, chamadas } = montar();
  const r = await cancelarPublicacao(entrada({ publication_id: P_PUB }), ctx, deps) as Resp;
  assertEquals(chamadas.length, 0);
  assertEquals(r.ok, false);
  assertEquals(r.recusadas, 1);
  assertEquals(r.itens[0].resultado, 'recusada');
  assertEquals(r.itens[0].motivo_recusa, 'ja_publicada');
  assertEquals(r.itens[0].status, 'published');
});

Deno.test('cancelar: 55000 do trigger vira em_andamento_no_publicador, e o lote segue', async () => {
  const { deps, chamadas } = montar({
    rpc: (args) => {
      if (args.p_publication_id === P_SCHED) {
        throw new Error('mesa:rpc_recusada transition_editorial_publication: O envio a plataforma ja foi iniciado; aguarde o resultado.');
      }
      return { publication_id: args.p_publication_id, status: 'cancelled', version: 2, recovered: false };
    },
  });
  const r = await cancelarPublicacao(entrada({ publication_ids: [P_SCHED, P_PLAN] }), ctx, deps) as Resp;
  assertEquals(chamadas.length, 2);
  assertEquals(r.ok, false);
  assertEquals([r.canceladas, r.recusadas], [1, 1]);
  assertEquals(r.itens[0].motivo_recusa, 'em_andamento_no_publicador');
  assert(r.itens[0].erro.includes('O publicador já começou a enviar'));
  assert(r.itens[0].erro.includes('nada foi cancelado'));
  assertEquals(r.itens[1].resultado, 'cancelada');
});

Deno.test('cancelar: 40001 relê a publicação e tenta uma vez; duas vezes vira versao_mudou', async () => {
  // A versão muda por fora entre a leitura e a RPC.
  let primeira = true;
  const { deps, chamadas } = montar({
    rpc: (args, ls) => {
      const l = ls.find((x) => x.id === args.p_publication_id)!;
      if (primeira) { primeira = false; l.version = 7; }
      if (l.version !== args.p_expected_version) throw new Error('mesa:rpc_recusada transition_editorial_publication: publication changed; refresh before transitioning');
      l.status = 'cancelled';
      l.version += 1;
      return { publication_id: l.id, status: 'cancelled', version: l.version, recovered: false };
    },
  });
  const r = await cancelarPublicacao(entrada({ publication_id: P_SCHED }), ctx, deps) as Resp;
  assertEquals(chamadas.map((c) => c.args.p_expected_version), [4, 7]);
  assertEquals(r.itens[0].resultado, 'cancelada');
  assertEquals(r.itens[0].version, 8);

  const sempre = montar({ rpc: () => { throw new Error('mesa:rpc_recusada transition_editorial_publication: publication changed; refresh before transitioning'); } });
  const r2 = await cancelarPublicacao(entrada({ publication_id: P_SCHED }), ctx, sempre.deps) as Resp;
  assertEquals(sempre.chamadas.length, 2, 'tenta só uma vez a mais');
  assertEquals(r2.itens[0].motivo_recusa, 'versao_mudou');
});

Deno.test('cancelar: na releitura do 40001, se virou cancelada ou publicada, não chama de novo', async () => {
  const { deps, chamadas } = montar({
    rpc: (_args, ls) => {
      ls.find((x) => x.id === P_SCHED)!.status = 'published';
      throw new Error('mesa:rpc_recusada transition_editorial_publication: publication changed; refresh before transitioning');
    },
  });
  const r = await cancelarPublicacao(entrada({ publication_id: P_SCHED }), ctx, deps) as Resp;
  assertEquals(chamadas.length, 1);
  assertEquals(r.itens[0].motivo_recusa, 'ja_publicada');

  const c = montar({
    rpc: (_args, ls) => {
      ls.find((x) => x.id === P_PLAN)!.status = 'cancelled';
      throw new Error('mesa:rpc_recusada transition_editorial_publication: publication changed; refresh before transitioning');
    },
  });
  const r2 = await cancelarPublicacao(entrada({ publication_id: P_PLAN, idempotency_key: 'cancelar-0005' }), ctx, c.deps) as Resp;
  assertEquals(c.chamadas.length, 1);
  assertEquals(r2.itens[0].resultado, 'ja_cancelada');
  assertEquals(r2.itens[0].status, 'cancelled');
});

Deno.test('cancelar: falha na releitura do 40001 recusa o item e o lote segue', async () => {
  const { deps, chamadas } = montar({
    erroNaReleitura: { message: 'timeout' },
    rpc: (args) => {
      if (args.p_publication_id === P_SCHED) {
        throw new Error('mesa:rpc_recusada transition_editorial_publication: publication changed; refresh before transitioning');
      }
      return { publication_id: args.p_publication_id, status: 'cancelled', version: 2, recovered: false };
    },
  });
  const r = await cancelarPublicacao(entrada({ publication_ids: [P_SCHED, P_PLAN] }), ctx, deps) as Resp;
  assertEquals(chamadas.length, 2, 'uma RPC recusada no primeiro e uma no segundo; sem segunda tentativa no primeiro');
  assertEquals(chamadas[0].args.p_publication_id, P_SCHED);
  assertEquals(chamadas[1].args.p_publication_id, P_PLAN);
  assertEquals(r.itens[0].resultado, 'recusada');
  assertEquals(r.itens[0].motivo_recusa, 'erro_da_agenda');
  assert(r.itens[0].erro.includes('timeout'));
  assert(r.itens[0].erro.includes('nada foi cancelado neste item'));
  assertEquals(r.itens[1].resultado, 'cancelada');
  assertEquals(r.ok, false);
});

Deno.test('cancelar: fora do escopo com 1 id lança DataScopeError sem RPC; em lote vira item fora_do_escopo', async () => {
  const a = montar();
  await assertRejects(() => cancelarPublicacao(entrada({ publication_id: P_FORA }), ctx, a.deps), DataScopeError);
  assertEquals(a.chamadas.length, 0);

  const b = montar();
  const r = await cancelarPublicacao(entrada({ publication_ids: [P_FORA, P_PLAN, P_SUMIU] }), ctx, b.deps) as Resp;
  assertEquals(b.chamadas.length, 1);
  assertEquals(b.chamadas[0].args.p_publication_id, P_PLAN);
  assertEquals(r.itens.map((i: Resp) => i.motivo_recusa ?? i.resultado), ['fora_do_escopo', 'cancelada', 'nao_encontrada']);
  assertEquals(r.ok, false);
  assertEquals(r.recusadas, 2);
});

Deno.test('cancelar: outros erros da RPC em pt-BR curto; infraestrutura sobe intacta', async () => {
  const casos: Array<[string, string]> = [
    ['editorial approval snapshot changed; refresh before cancelling', 'aprovacao_mudou'],
    ['cannot cancel a plan while its approval is in progress; create a revision', 'aprovacao_em_andamento'],
    ['editorial post is unavailable', 'post_indisponivel'],
    ['publication not found or transition access denied', 'sem_permissao'],
    ['algo inesperado', 'erro_da_agenda'],
  ];
  for (const [msg, motivo] of casos) {
    const { deps } = montar({ rpc: () => { throw new Error(`mesa:rpc_recusada transition_editorial_publication: ${msg}`); } });
    const r = await cancelarPublicacao(entrada({ publication_id: P_PLAN }), ctx, deps) as Resp;
    assertEquals(r.itens[0].motivo_recusa, motivo, msg);
    assert(!/^mesa:/.test(r.itens[0].erro));
  }
  for (const codigo of ['dono_da_chave', 'exige_oauth', 'configuracao']) {
    const { deps } = montar({ rpc: () => { throw new Error(`mesa:${codigo} sem sessão`); } });
    await assertRejects(() => cancelarPublicacao(entrada({ publication_ids: [P_PLAN, P_SCHED] }), ctx, deps), Error, `mesa:${codigo} sem sessão`);
  }
});

Deno.test('cancelar: entrada (lote 1..50, dedupe, exatamente um dos dois, confirmar true, strict)', () => {
  const ids = (n: number) => Array.from({ length: n }, (_, i) => `20000000-0000-4000-8000-${String(i).padStart(12, '0')}`);
  const ok = (v: Record<string, unknown>) => cancelarSchema.safeParse({ confirmar: true, idempotency_key: 'cancelar-0001', ...v }).success;
  assert(ok({ publication_ids: ids(50) }));
  assert(!ok({ publication_ids: ids(51) }), '51 ids');
  assert(!ok({ publication_ids: [] }), 'lista vazia');
  assert(!ok({ publication_id: P_PLAN, publication_ids: [P_SCHED] }), 'os dois juntos');
  assert(!ok({}), 'nenhum');
  assert(!ok({ publication_id: 'nao-e-uuid' }));
  assert(!ok({ publication_id: P_PLAN, extra: 1 }), 'strict');
  assert(!ok({ publication_id: P_PLAN, motivo: 'abc' }), 'motivo curto');
  assert(!ok({ publication_id: P_PLAN, motivo: 'x'.repeat(301) }), 'motivo longo');
  assert(!ok({ publication_id: P_PLAN, idempotency_key: 'curta' }));
  assert(!cancelarSchema.safeParse({ publication_id: P_PLAN, idempotency_key: 'cancelar-0001' }).success, 'sem confirmar');
  assert(!cancelarSchema.safeParse({ publication_id: P_PLAN, confirmar: false, idempotency_key: 'cancelar-0001' }).success, 'confirmar false');
  assertEquals(idsDoPedido(entrada({ publication_ids: [P_PLAN, P_SCHED, P_PLAN, P_PLAN.toUpperCase()] })), [P_PLAN, P_SCHED]);
});

Deno.test('cancelar: ids repetidos contam uma vez (uma RPC só)', async () => {
  const { deps, chamadas } = montar();
  const r = await cancelarPublicacao(entrada({ publication_ids: [P_PLAN, P_PLAN] }), ctx, deps) as Resp;
  assertEquals(chamadas.length, 1);
  assertEquals(r.total, 1);
});
