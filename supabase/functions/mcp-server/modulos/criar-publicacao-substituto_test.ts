// INF-14 (03/12/2026): post substituto ganha publicação nova na conta cancelada de propósito na versão anterior.
import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { criarPublicacaoSchema, FERRAMENTA_DE_CRIAR_PUBLICACAO, payloadDaCriacao, traduzirErroDaCriacao } from './criar-publicacao-de-aprovado.ts';
import type { PostExistente } from '../../estudio-arte/modulos/entrega-na-agenda.ts';

const CONTA = '16fcf42c-e783-43eb-a96a-79e43de0f16c';
const POST: PostExistente = {
  id: '2d1eb438-894b-4b7b-a0fb-ff6a94632ea9',
  version: 1,
  client_id: '4dd691a7-d481-451f-800b-5e6b6fdc8721',
  project_id: '33333333-3333-4333-8333-333333333333',
  primary_file_id: '44444444-4444-4444-8444-444444444401',
  title: 'A10 (v2)',
  content_type: 'story',
  objective: null,
  default_caption: null,
  production_status: 'ready',
  internal: { idempotency_key: null, task_id: null, responsible_id: null, internal_notes: null, revision_of_post_id: '7c780c83-0111-4251-893d-ee5b15948650' },
  publications: [],
};

Deno.test('payload da criação leva reabrir_cancelada só quando pedido', async () => {
  const sem = await payloadDaCriacao(POST, { id: CONTA, platform: 'instagram' });
  assertEquals((sem.payload.publications as Record<string, unknown>[])[0].reabrir_cancelada, undefined);
  const com = await payloadDaCriacao(POST, { id: CONTA, platform: 'instagram' }, true);
  const pub = (com.payload.publications as Record<string, unknown>[])[0];
  assertEquals(pub.reabrir_cancelada, true);
  assertEquals(pub.external_account_id, CONTA);
  assertEquals(pub.id, null);
  assertEquals('scheduled_at' in pub, false);
});

Deno.test('schema aceita reabrir_conta_cancelada e a recusa aponta o caminho', () => {
  const ok = criarPublicacaoSchema.safeParse({
    post_id: POST.id, external_account_id: CONTA, confirmar: true, idempotency_key: 'chave-de-teste-1', reabrir_conta_cancelada: true,
  });
  assertEquals(ok.success, true);
  const msg = traduzirErroDaCriacao(new Error('cancelled publication stays cancelled until an admin or manager reopens it'));
  assertEquals(msg.includes('reabrir_conta_cancelada=true'), true);
});

Deno.test('inputSchema da tool declara reabrir_conta_cancelada (additionalProperties false)', () => {
  const tool = FERRAMENTA_DE_CRIAR_PUBLICACAO[0] as unknown as { inputSchema: { properties: Record<string, { type: string }> } };
  assertEquals(tool.inputSchema.properties.reabrir_conta_cancelada.type, 'boolean');
});
