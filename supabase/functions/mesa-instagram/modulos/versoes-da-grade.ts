/**
 * Versões na grade da Mesa > Redes (04/12/2026).
 *
 * aceleriq_agenda_criar_post_de_arquivo com substitui_post_id grava a revisão
 * explícita em editorial_post_internal.revision_of_post_id e mantém os dois
 * posts no histórico. A grade mostra só a ponta: um post sai quando alguma
 * revisão dele (direta ou pela cadeia de vínculos) também entra como item
 * visível. Sem revisão visível, a versão anterior fica. Nada de título ou
 * task_id: só o vínculo explícito. Função pura, sem I/O; mantém a ordem.
 */

export type VinculoDeRevisao = { post_id: string; revision_of_post_id: string | null };

export function semVersoesSubstituidas<T extends { id: string }>(itens: T[], vinculos: VinculoDeRevisao[]): T[] {
  if (!itens.length || !vinculos.length) return itens;
  const anteriorDe = new Map<string, string>();
  for (const v of vinculos) {
    if (!v || !v.post_id || !v.revision_of_post_id || v.post_id === v.revision_of_post_id) continue;
    anteriorDe.set(String(v.post_id), String(v.revision_of_post_id));
  }
  if (!anteriorDe.size) return itens;
  const substituidos = new Set<string>();
  for (const item of itens) {
    // Sobe a cadeia a partir de cada item visível; cada antecessor alcançado tem revisão visível.
    // Vínculo circular (dado inconsistente) não esconde nada daquela cadeia.
    const vistos = new Set<string>([item.id]);
    const cadeia: string[] = [];
    let atual = anteriorDe.get(item.id);
    while (atual && !vistos.has(atual)) {
      vistos.add(atual);
      cadeia.push(atual);
      atual = anteriorDe.get(atual);
    }
    if (!atual) for (const id of cadeia) substituidos.add(id);
  }
  return substituidos.size ? itens.filter((i) => !substituidos.has(i.id)) : itens;
}
