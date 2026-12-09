/**
 * Produto do lead marcado pelo Rafael (operador mercurio) durante a conversa (INF-28, 08/12/2026).
 * Regra pura, sem banco: o serviço do MCP chama `decidirProduto` e só grava se ela mandar.
 *
 * produto_slug = id do produto em funis-completos.json (o mesmo de lab_grupo_sementes.produto_id e do check
 * commercial_leads_produto_slug_check). Os apelidos slug_painel (gmn, cdv, apps...) NÃO valem: um produto, um código.
 *
 * Quando marcar:
 *  - só com ID válido e com EVIDÊNCIA (o que o lead disse, ou de qual anúncio/página ele veio), no mínimo 8 letras;
 *  - lead sem produto (nulo) = marca;
 *  - mesmo produto de novo = não faz nada;
 *  - lead com OUTRO produto = recusa, a não ser que venha o motivo da troca (15 letras ou mais). Nunca sobrescreve em silêncio;
 *  - não existe "desmarcar" por aqui (só a equipe, na tela).
 */

export const PRODUTOS_DO_LEAD = [
  'trafego-pago', 'sitebolt', 'sistemas-web', 'automacao-sob-medida', 'sites-cinematograficos',
  'agentes-ia-expediente', 'google-meu-negocio', 'social-media', 'aplicativos', 'video-com-ia',
  'cliente-de-volta', 'email-profissional', 'crm', 'aceleriq-os', 'atrai', 'aceleriq-clinica',
  'ja-limpo', 'email-automatico-kiwify', 'aceleriq-de-bolso', 'gatum', 'modelo-funil-generico',
] as const;

export const EVIDENCIA_MINIMA = 8;
export const MOTIVO_MINIMO = 15;

export type AcaoDoProduto = 'ignorar' | 'marcar' | 'manter' | 'trocar' | 'recusar';
export interface DecisaoDoProduto {
  acao: AcaoDoProduto;
  produto: string | null;
  /** Código curto do porquê (estável, para o n8n e para os testes). */
  codigo: 'sem_produto_informado' | 'produto_invalido' | 'sem_evidencia' | 'lead_sem_produto' | 'mesmo_produto' | 'troca_com_motivo' | 'ja_marcado_sem_motivo';
  mensagem: string;
}

const texto = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

/** O id exato (sem apelidos); maiúscula e espaço nas pontas são perdoados. */
export function normalizarProduto(v: unknown): string | null {
  const t = texto(v).toLowerCase();
  return (PRODUTOS_DO_LEAD as readonly string[]).indexOf(t) >= 0 ? t : null;
}

export function decidirProduto(i: { atual: unknown; sugerido: unknown; evidencia?: unknown; motivoDaTroca?: unknown }): DecisaoDoProduto {
  const bruto = texto(i.sugerido);
  if (!bruto) return { acao: 'ignorar', produto: null, codigo: 'sem_produto_informado', mensagem: 'Nenhum produto informado: nada a marcar.' };
  const novo = normalizarProduto(bruto);
  if (!novo) return { acao: 'recusar', produto: null, codigo: 'produto_invalido', mensagem: `Produto "${bruto.slice(0, 60)}" nao existe. Use o id do produto (ex.: automacao-sob-medida, google-meu-negocio), nunca o apelido curto.` };
  if (texto(i.evidencia).length < EVIDENCIA_MINIMA) return { acao: 'recusar', produto: novo, codigo: 'sem_evidencia', mensagem: 'Marcar o produto pede a evidencia: o que o lead disse ou de qual anuncio/pagina ele veio.' };
  const atual = normalizarProduto(i.atual);
  if (!atual) return { acao: 'marcar', produto: novo, codigo: 'lead_sem_produto', mensagem: 'Lead sem produto: marcado.' };
  if (atual === novo) return { acao: 'manter', produto: novo, codigo: 'mesmo_produto', mensagem: 'O lead ja esta nesse produto.' };
  if (texto(i.motivoDaTroca).length >= MOTIVO_MINIMO) return { acao: 'trocar', produto: novo, codigo: 'troca_com_motivo', mensagem: `Produto trocado de ${atual} para ${novo}, com o motivo registrado.` };
  return { acao: 'recusar', produto: novo, codigo: 'ja_marcado_sem_motivo', mensagem: `O lead ja esta marcado em ${atual}. Para trocar para ${novo}, mande o motivo da troca (${MOTIVO_MINIMO} letras ou mais).` };
}
