/**
 * MCP 2.58.0 (10/12/2026): aceleriq_operator_transfer passa um vínculo de execução de um operador
 * para outro, sem tocar no card do Kanban.
 *
 * Caso real: o vínculo 78408586 ficou in_progress com fred depois de uma run documental done
 * (operator_report_event preserva o status quando work_kind = documental). Faltava um caminho
 * seguro para entregá-lo a outro operador.
 *
 * Os dois campos de operador são coisas diferentes:
 *   operator     quem ASSINA (a origem). A camada de autoria (autoria.ts) confere este campo e,
 *                se ele não for da credencial, troca pelo operador padrão dela. Trocado, ele deixa
 *                de ser o dono do vínculo e o banco recusa (not_owner): falha fechada.
 *   to_operator  o DESTINO. Fica fora da autoria de propósito: não é reescrito para o operador
 *                padrão da credencial. O banco exige que exista, esteja ativo e seja outro.
 *
 * O banco (operator_transfer_task, migration 20261210135028) muda só a linha do vínculo e grava a
 * auditoria imutável. tasks.status, assigned_to, runs antigos, entregas e publicação ficam como
 * estavam; a resposta devolve card_status_intocado como prova.
 */

import { z } from 'https://esm.sh/zod@3.23.8';
import type { ToolDefinition } from '../../_shared/mcp-tools.ts';
import { db } from './aceleriq-read-services.ts';
import { deepLinkDoVinculo } from './aceleriq-operators-services.ts';

/** O mesmo formato de slug do cadastro (operatorRegister). */
export const SLUG_DO_OPERADOR = /^[a-z][a-z0-9-]{1,38}$/;

const slug = (v: unknown) => (typeof v === 'string' ? v.trim().toLowerCase() : '');
const texto = (v: unknown): string | null => {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  return t ? t : null;
};

export const ENTRADA_DA_TRANSFERENCIA = z.object({
  operator: z.string().min(2).max(40),
  link_id: z.string().uuid(),
  to_operator: z.string().min(2).max(40),
  note: z.string().max(500).optional(),
}).strict();

export type EntradaDaTransferencia = z.infer<typeof ENTRADA_DA_TRANSFERENCIA>;

/** Os códigos do banco viram uma frase que ensina o próximo passo. */
const DICAS: Array<[RegExp, string]> = [
  [/not_owner/, 'Só o dono atual do vínculo transfere. Confira o operador em aceleriq_operator_board e assine com ele.'],
  [/link_not_live/, 'Vínculo concluído ou parado não é transferido; reabrir é gesto humano no painel.'],
  [/run_viva/, 'Feche a execução em andamento (done, failed ou blocked) ou espere o timeout, depois transfira.'],
  [/destino_ja_tem_vinculo/, 'O destino já tem esta tarefa na fila; use o vínculo que ele já tem.'],
  [/operator_inactive/, 'Reative o operador de destino antes (aceleriq_operator_organize) ou escolha outro.'],
];

export async function operatorTransfer(input: EntradaDaTransferencia, actor: string, banco?: ReturnType<typeof db>) {
  const origem = slug(input.operator);
  const destino = slug(input.to_operator);
  if (!SLUG_DO_OPERADOR.test(destino)) {
    throw new Error('to_operator invalido: use o slug do operador de destino (minusculas, numeros e hifen).');
  }
  if (origem === destino) {
    throw new Error(`mesmo_operador: origem e destino sao o mesmo operador (${destino}).`);
  }

  // O banco só é aberto depois da validação: entrada errada não chega a criar cliente nem chamar RPC.
  const { data, error } = await (banco ?? db()).rpc('operator_transfer_task', {
    _link_id: input.link_id,
    _from_operator_slug: origem,
    _to_operator_slug: destino,
    _actor: actor,
    _note: texto(input.note),
  });
  if (error) {
    const dica = DICAS.find(([padrao]) => padrao.test(error.message))?.[1];
    throw new Error(`operator_transfer_task: ${error.message}${dica ? ` ${dica}` : ''}`);
  }
  const resultado = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
  return {
    ...resultado,
    deep_link: deepLinkDoVinculo(input.link_id, null),
    o_que_nao_mudou: 'Card do Kanban (status e responsável humano), runs antigos, entregas e publicação ficam como estavam.',
  };
}

export const FERRAMENTA_DE_TRANSFERIR: ToolDefinition = {
  name: 'aceleriq_operator_transfer',
  title: 'Transferir vínculo de execução para outro operador',
  description:
    'Passa um vínculo vivo (queued, in_progress, review, awaiting_input, blocked) do operador que assina (operator, a origem e dono atual) para to_operator (ativo e diferente). O vínculo volta para queued no destino, sem run, evidência, bloqueio nem pedido de aprovação; note vira o próximo passo. Idempotente: vínculo já no destino devolve ok sem mudar nada. NÃO altera o card do Kanban (status e responsável humano), runs antigos, entregas nem publicação; a resposta traz card_status_intocado. Recusa se a origem ainda tem execução em andamento no vínculo. operator só pode ser um agente da sua credencial; to_operator não é trocado pela autoria.',
  scopes: ['aceleriq:write'],
  annotations: { readOnlyHint: false, idempotentHint: true, destructiveHint: false, openWorldHint: false },
  inputSchema: {
    type: 'object',
    properties: {
      operator: { type: 'string', description: 'Slug do operador de origem, dono atual do vínculo. Assina a transferência.' },
      link_id: { type: 'string', description: 'UUID do vínculo de execução (operator_task_links.id).' },
      to_operator: { type: 'string', description: 'Slug do operador de destino. Precisa existir, estar ativo e ser outro.' },
      note: { type: 'string', description: 'Por que e o que o destino deve fazer. Vira o próximo passo do vínculo (até 500 caracteres).' },
    },
    required: ['operator', 'link_id', 'to_operator'],
    additionalProperties: false,
  },
  handler: async (input, ctx) => {
    const parsed = ENTRADA_DA_TRANSFERENCIA.safeParse(input ?? {});
    if (!parsed.success) {
      throw new Error(`Invalid input: ${parsed.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ')}`);
    }
    return await operatorTransfer(parsed.data, ctx.keyId);
  },
};
