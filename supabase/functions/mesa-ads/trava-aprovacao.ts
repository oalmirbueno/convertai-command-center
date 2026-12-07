/**
 * INF-22 (07/12/2026): a trava de aprovação do cliente vista pela Mesa Ads.
 *
 * Liga o executor (acoes-conta.ts: executarNaMeta, desfazerNaMeta, ativarMontagem) às funções do
 * banco: ads_trava_verificar (decide e registra cada tentativa de deixar algo ACTIVE) e
 * garantia_registrar_evento (o fato "anuncio_ativo" depois de escrever na Meta).
 *
 * A trava NASCE DESLIGADA (garantia_config.trava_ligada = false): desligada, o banco sempre deixa e só
 * marca teria_bloqueado. Ligar é decisão do Almir, fora deste código.
 *
 * Falha ao consultar:
 *  - a função ainda não existe no banco (DDL não aplicada): segue como hoje, sem registro;
 *  - outro erro: só recusa se der para confirmar que a trava está LIGADA; senão segue (a rotina
 *    continua como hoje até o OK de ligar). Toda falha vai para o log.
 *
 * Puro (sem Deno, sem cliente do Supabase): recebe `rpc` e `lerTravaLigada`; testado no Vitest.
 */
import type { PedidoDaTrava, RespostaDaTrava, TravaDeAprovacao } from "./acoes-conta.ts";

export type ErroDoBanco = { code?: string | null; message?: string | null } | null;
export type Rpc = (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: ErroDoBanco }>;

/** Quem pediu a ativação, no vocabulário de ads_trava_decisoes.origem. */
export type OrigemDaTrava = "equipe" | "rotina" | "mcp" | "laboratorio" | "outro";

/** A mesma origem no vocabulário de garantia_eventos.origem. */
export const ORIGEM_DO_EVENTO: Record<OrigemDaTrava, string> = {
  equipe: "mesa_ads", rotina: "rotina", mcp: "mcp", laboratorio: "laboratorio", outro: "mesa_ads",
};

/** PostgREST sem a função (PGRST202) ou Postgres sem a função (42883): a DDL ainda não foi aplicada. */
export const funcaoAusente = (e: ErroDoBanco) => !!e && (e.code === "PGRST202" || e.code === "42883");

export type OpcoesDaTrava = {
  clientId: string;
  origem: OrigemDaTrava;
  /** Prefixo da chave de idempotência (ex.: "mesa:<mensagem_id>", "rotina:<rodada_id>"). */
  prefixo: string;
  /** true/false = estado lido; null = não deu para ler. */
  lerTravaLigada?: () => Promise<boolean | null>;
  aoFalhar?: (mensagem: string, erro: unknown) => void;
  novoId?: () => string;
};

const texto = (v: unknown) => (typeof v === "string" && v ? v : null);

export function travaDaGarantia(rpc: Rpc, o: OpcoesDaTrava): TravaDeAprovacao {
  const novoId = o.novoId ?? (() => crypto.randomUUID());
  const falhou = (m: string, e: unknown) => {
    try { o.aoFalhar?.(m, e); } catch { /* o log não derruba a ação */ }
  };
  const segue = (motivo: string | null): RespostaDaTrava => ({ permitido: true, teria_bloqueado: false, trava_ligada: false, motivo });

  return {
    async verificar(p: PedidoDaTrava): Promise<RespostaDaTrava> {
      // Uma chave por tentativa: repetir a MESMA chamada (rede) não duplica; tentar de novo depois de
      // um OK novo é outra tentativa e é decidida de novo.
      const chave = `${o.prefixo}:${p.item}:${p.acao}:${novoId()}`;
      let resposta: { data: unknown; error: ErroDoBanco };
      try {
        resposta = await rpc("ads_trava_verificar", {
          p_client_id: o.clientId, p_acao: p.acao, p_origem: o.origem, p_nivel: p.nivel,
          p_meta_campaign_id: p.campanha, p_meta_adset_id: p.conjunto, p_meta_ad_id: p.anuncio,
          p_idempotency_key: chave,
        });
      } catch (e) {
        resposta = { data: null, error: { message: e instanceof Error ? e.message : String(e) } };
      }
      const { data, error } = resposta;
      if (!error && data && typeof data === "object") {
        const d = data as Record<string, unknown>;
        return {
          permitido: d.permitido !== false,
          teria_bloqueado: d.teria_bloqueado === true,
          trava_ligada: d.trava_ligada === true,
          motivo: texto(d.motivo),
        };
      }
      if (funcaoAusente(error)) return segue(null);
      falhou("mesa-ads: trava de aprovação não respondeu", error ?? "resposta vazia");
      let ligada: boolean | null = null;
      try { ligada = o.lerTravaLigada ? await o.lerTravaLigada() : null; } catch (e) { falhou("mesa-ads: leitura da trava falhou", e); }
      if (ligada === true) return { permitido: false, teria_bloqueado: true, trava_ligada: true, motivo: "trava_indisponivel" };
      return segue("trava_indisponivel");
    },

    async noAr(p: PedidoDaTrava & { ocorreu_em: string }): Promise<void> {
      const alvo = p.anuncio ?? p.conjunto ?? p.campanha;
      if (!alvo) return;
      const chave = `${o.prefixo}:${p.item}:no_ar:${alvo}:${p.ocorreu_em}`;
      try {
        const { error } = await rpc("garantia_registrar_evento", {
          p_client_id: o.clientId, p_tipo: "anuncio_ativo", p_ocorreu_em: p.ocorreu_em, p_origem: ORIGEM_DO_EVENTO[o.origem],
          p_idempotency_key: chave, p_referencia_tabela: "ads_trava_decisoes", p_referencia_id: null,
          p_meta_campaign_id: p.campanha, p_meta_adset_id: p.conjunto, p_meta_ad_id: p.anuncio,
          p_payload: { acao: p.acao, nivel: p.nivel, item: p.item, origem_da_trava: o.origem },
        });
        if (error && !funcaoAusente(error)) falhou("mesa-ads: registro de anúncio no ar falhou", error);
      } catch (e) {
        falhou("mesa-ads: registro de anúncio no ar falhou", e);
      }
    },
  };
}
