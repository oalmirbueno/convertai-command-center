// Adaptador de servidor. O operador é vinculado pela sessão verificada, nunca pelo pedido.
// Cada RPC deve confirmar sua transação antes de resolver. Nunca reutilizar a resposta.
type Resposta = {
  ficha?: string; motivo?: string; mensagem_id?: string; tipo?: string;
  chave?: string; mensagem?: string; destino?: { recipient?: string; channel?: string };
  pode_enviar: boolean; expira_em?: string;
};
type Conferir = (id: string, ficha: string | null) => Promise<Resposta>;
type Transporte = (envio: { chave: string; texto: string; grupo: string }) => Promise<void>;

export async function despacharCobranca(id: string, conferir: Conferir, transportar: Transporte) {
  const reserva = await conferir(id, null);
  if (!reserva.ficha || reserva.pode_enviar !== false) return 'retido';
  const final = await conferir(id, reserva.ficha);
  if (final.pode_enviar !== true || final.mensagem_id !== id || final.tipo !== 'cobranca' ||
      final.chave !== 'cobranca:' + id || !final.mensagem?.trim() ||
      final.destino?.channel !== 'whatsapp' || !final.destino.recipient?.trim() ||
      !(Date.parse(final.expira_em ?? '') > Date.now())) return 'retido';
  // O transporte precisa deduplicar por chave. Erro ou resposta perdida exige conciliação.
  await transportar({ chave: final.chave, texto: final.mensagem, grupo: final.destino.recipient });
  return 'aceito';
}
