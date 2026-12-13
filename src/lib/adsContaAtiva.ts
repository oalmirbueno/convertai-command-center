/**
 * Números da casa só com a conta de anúncios ainda ativa (30/11/2026).
 * Mesma regra do MCP: o vínculo segue a FK external_account_id até a conta
 * EXATA da linha (não o cliente, que pode ter outra conta ativa ao lado). O
 * embed é vazio: !inner filtra no banco antes do limite e da soma, sem
 * acrescentar chave na resposta. Só para leitores de equipe sem clientId; o
 * Portal e o histórico do cliente seguem lendo tudo.
 */
export const VINCULO_DA_CONTA_ATIVA = "external_accounts!external_account_id!inner()";

export function soContaAtiva<Q extends { eq: (coluna: string, valor: string) => Q }>(query: Q): Q {
  return query.eq("external_accounts.platform", "meta_ads").eq("external_accounts.status", "active");
}
