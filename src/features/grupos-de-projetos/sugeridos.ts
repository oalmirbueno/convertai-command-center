import type { GrupoSugerido } from "./modelo";

/**
 * Grupos que o sistema SUGERE (INF-26, pedido do Almir em 08/12 via Embala). Nada é gravado sozinho:
 * o admin clica em "Criar grupos sugeridos". Um grupo por frente.
 */
export const GRUPOS_SUGERIDOS: GrupoSugerido[] = [
  { nome: "Caixa", cor: "#00A500", descricao: "O que gera caixa agora: SiteBolt, sites premium, tráfego e os demais serviços." },
  { nome: "Produtos próprios", cor: "#2563EB", descricao: "Aceleriq OS, Já Limpo, Atrai, Cliente de Volta, CRM e as ferramentas SaaS." },
  { nome: "Aceleriq de Bolso", cor: "#F59E0B", descricao: "A frente do Aceleriq de Bolso." },
  { nome: "GATUM", cor: "#7C3AED", descricao: "A frente do GATUM." },
  { nome: "Modelos", cor: "#6B7178", descricao: "Modelos de funil para reaproveitar com clientes (depois)." },
];

/**
 * Em que grupo cada produto do seed de ofertas (src/features/funis-vendas/seed/ofertas-icps.json,
 * 20 produtos, `id` e `slug_painel`) entra quando se monta o funil dele. A chave é o `id` do produto.
 * Os cinco que o pedido citou ficam onde foi dito; o resto segue o `grupo` do próprio seed:
 * serviços da agência vão para Caixa, ferramentas SaaS para Produtos próprios.
 * É sugestão: dá para mover o projeto depois, o grupo não é regra.
 */
export const GRUPO_DO_PRODUTO: Record<string, string> = {
  // Caixa: serviços vendidos para fechar caixa (seed: Agência; Sites e sistemas; Automação e agentes; Criação)
  "sitebolt": "Caixa",
  "sites-cinematograficos": "Caixa",
  "trafego-pago": "Caixa",
  "social-media": "Caixa",
  "google-meu-negocio": "Caixa",
  "sistemas-web": "Caixa",
  "aplicativos": "Caixa",
  "automacao-sob-medida": "Caixa",
  "agentes-ia-expediente": "Caixa",
  "video-com-ia": "Caixa",
  // Produtos próprios
  "aceleriq-os": "Produtos próprios",
  "ja-limpo": "Produtos próprios",
  "atrai": "Produtos próprios",
  "cliente-de-volta": "Produtos próprios",
  "crm": "Produtos próprios",
  "email-profissional": "Produtos próprios",
  "email-automatico-kiwify": "Produtos próprios",
  "aceleriq-clinica": "Produtos próprios",
  // Uma frente cada
  "aceleriq-de-bolso": "Aceleriq de Bolso",
  "gatum": "GATUM",
};

export const GRUPO_PADRAO_DO_PRODUTO_FORA_DO_MAPA = "Sem grupo";

export const chaveDoProduto = (produtoId: string) => `produto:${produtoId}`;

export interface ProdutoDoSeed {
  id: string;
  nome: string;
  slug: string;
}

/** Produtos do seed que entram em um grupo (pelo nome do grupo, sem diferenciar acento nem maiúscula). */
export function produtosDoGrupo(nomeDoGrupo: string, produtos: ProdutoDoSeed[], mapa: Record<string, string> = GRUPO_DO_PRODUTO): ProdutoDoSeed[] {
  const alvo = norm(nomeDoGrupo);
  return produtos.filter((p) => mapa[p.id] && norm(mapa[p.id]) === alvo);
}

function norm(v: string) {
  return v.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
}
