/**
 * INF-20: financial_client_summaries_v2 com service role (auth.uid() nulo)
 * devolve lista vazia. A tool precisa chamar a RPC como a pessoa.
 */
import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { listFinanceClientSummaries } from './aceleriq-finance-services.ts';
import type { AuthContext } from '../../_shared/mcp-auth.ts';

const ctx = { keyId: 'k', keyName: 'teste', scopes: [], origin: 'mcp', dataScope: { unrestricted: true, source: 'oauth', clientIds: [] } } as unknown as AuthContext;

const linha = {
  client_id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  client_name: 'Cliente Teste',
  plan_name: 'Essencial',
  pricing_mode: 'operational',
  billing_period: 'monthly',
  final_plan_amount: 1379.79,
  operational_amount: 1297,
  tax_reserve: 82.79,
  direct_cost: 275,
  direct_cost_estimated: true,
  contribution_margin_percent: 78.8,
  settled_amount: 0,
  open_amount: 1379.79,
  overdue_amount: 100,
  next_due_date: '2026-12-10',
  due_day: 10,
  billing_status: 'overdue',
  review_required: false,
  upcoming_plan_name: null,
  upcoming_final_amount: null,
  upcoming_starts_on: null,
};

Deno.test('INF-20: o resumo usa o retorno da RPC chamada como a pessoa, não uma lista vazia', async () => {
  const chamadas: Array<{ nome: string; args: Record<string, unknown> }> = [];
  const rpc = async (nome: string, args: Record<string, unknown>, recebido: AuthContext) => {
    chamadas.push({ nome, args });
    assertEquals(recebido, ctx);
    return [linha];
  };
  const saida = await listFinanceClientSummaries({}, ctx, rpc);
  assertEquals(chamadas, [{ nome: 'financial_client_summaries_v2', args: {} }]);
  assertEquals(saida.total, 1);
  assertEquals(saida.resumo.clientes, 1);
  assertEquals(saida.resumo.clientes_com_vencido, 1);
  assertEquals(saida.resumo.vencido, 100);
  assertEquals(saida.items[0].cliente, 'Cliente Teste');
  assertEquals(saida.items[0].plano, 'Essencial');
  assertEquals(saida.items[0].valor_do_plano, 1379.79);
});

Deno.test('INF-20: client_id filtra depois da RPC, e RPC vazia (o bug da service role) aparece como total 0', async () => {
  const outro = await listFinanceClientSummaries(
    { client_id: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb' },
    ctx,
    async () => [linha],
  );
  assertEquals(outro.total, 0);
  const vazio = await listFinanceClientSummaries({}, ctx, async () => []);
  assertEquals(vazio.total, 0);
  assertEquals(vazio.resumo.clientes, 0);
});
