/**
 * Produto do lead (INF-28). produto_slug = id do produto em funis-completos.json (mesmo do check do banco e de
 * lab_grupo_sementes.produto_id). Só rótulo e conferência: quem marca é o Rafael (MCP) ou a equipe.
 */
export const ROTULO_DO_PRODUTO: Record<string, string> = {
  "trafego-pago": "Tráfego pago",
  "sitebolt": "SiteBolt",
  "sistemas-web": "Sistemas web sob medida",
  "automacao-sob-medida": "Automação sob medida",
  "sites-cinematograficos": "Sites cinematográficos premium",
  "agentes-ia-expediente": "Expediente",
  "google-meu-negocio": "Google Meu Negócio",
  "social-media": "Social media",
  "aplicativos": "Aplicativos sob medida",
  "video-com-ia": "Vídeo",
  "cliente-de-volta": "Cliente de Volta",
  "email-profissional": "E-mail profissional",
  "crm": "CRM Aceleriq",
  "aceleriq-os": "Aceleriq OS",
  "atrai": "Atrai",
  "aceleriq-clinica": "Aceleriq Clínica",
  "ja-limpo": "Já Limpo",
  "email-automatico-kiwify": "E-mail automático pelo Kiwify",
  "aceleriq-de-bolso": "Aceleriq de Bolso",
  "gatum": "GATUM",
  "modelo-funil-generico": "Modelo genérico de funil",
};

/** Sem produto = null. Um id que o painel não conhece aparece como veio (nunca some). */
export function rotuloDoProduto(slug: string | null | undefined): string | null {
  const s = typeof slug === "string" ? slug.trim() : "";
  if (!s) return null;
  return ROTULO_DO_PRODUTO[s] || s;
}
