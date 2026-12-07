import { Fragment, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, ShieldCheck } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useClients } from "@/hooks/useSupabaseData";
import {
  CabecalhoDePagina, Carregando, EstadoDeErro, EstadoVazio, FaixaDeNumeros, CelulaDeNumero,
  campo, espaco, etiqueta, juntar, larguraDaMesa, superficie, texto,
} from "@/components/sistema";
import {
  ITENS_DA_GARANTIA, ROTULO_DA_SITUACAO, ROTULO_DO_ITEM, TOM_DA_SITUACAO,
  agruparSombra, garantiaAusente, mesAtualSP, nomeDoMes, resumoDaSombra, type LinhaDaSombra,
} from "@/lib/garantiaSombra";

/*
 * INF-22 (07/12/2026): Garantia em sombra. Dono (via Jori, 04/12): "Lança sem crédito agora, e o
 * Infra já monta os registros e a trava de aprovação". Esta tela só LÊ: o crédito que TERIA saído
 * pela v4 em cada cliente, item por item, a partir dos fatos imutáveis (garantia_eventos, OK do
 * cliente e decisões da trava). Não cobra, não vai à fatura e não liga a trava.
 */

type Config = { trava_ligada: boolean; definicoes_aprovadas_em: string | null; definicoes_nota: string | null };

// As funções e tabelas da garantia ainda não estão nos tipos gerados do Supabase.
const banco = supabase as unknown as {
  rpc: (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { code?: string; message?: string } | null }>;
  from: (t: string) => { select: (c: string) => { eq: (k: string, v: unknown) => { maybeSingle: () => Promise<{ data: unknown; error: { code?: string } | null }> } } };
};

export default function GarantiaSombra() {
  const [mes, setMes] = useState(mesAtualSP());
  const [aberto, setAberto] = useState<string | null>(null);
  const { data: clientes = [] } = useClients();
  const nomes = useMemo(() => new Map((clientes as Array<{ id: string; company_name?: string | null; full_name?: string | null }>).map((c) => [c.id, c.company_name || c.full_name || "Cliente"])), [clientes]);

  const sombra = useQuery({
    queryKey: ["garantia-sombra", mes],
    queryFn: async () => {
      const { data, error } = await banco.rpc("garantia_sombra_mes", { p_mes: `${mes}-01` });
      if (error) throw Object.assign(new Error(error.message ?? "erro"), { code: error.code });
      return (data ?? []) as LinhaDaSombra[];
    },
    retry: (n, e) => !garantiaAusente(e as { code?: string }) && n < 2,
    staleTime: 60_000,
  });
  const config = useQuery({
    queryKey: ["garantia-config"],
    queryFn: async () => {
      const { data, error } = await banco.from("garantia_config").select("trava_ligada, definicoes_aprovadas_em, definicoes_nota").eq("id", 1).maybeSingle();
      if (error) throw Object.assign(new Error("config"), { code: error.code });
      return data as Config | null;
    },
    retry: false,
    staleTime: 60_000,
  });

  const lista = useMemo(() => agruparSombra(sombra.data ?? []), [sombra.data]);
  const resumo = useMemo(() => resumoDaSombra(lista), [lista]);
  const ausente = garantiaAusente(sombra.error as { code?: string } | null);
  const travaLigada = config.data?.trava_ligada === true;

  return (
    <div className={juntar(larguraDaMesa, espaco.pagina, "px-4 py-6 sm:px-6")}>
      <CabecalhoDePagina
        titulo="Garantia em sombra"
        descricao={`${nomeDoMes(mes)} · não cobrado`}
        ajuda="O Compromisso de Entrega medido em sombra: início em até 3 dias úteis depois do 1º pagamento, relatório de segunda publicado no portal até 18h (conversas, custo por conversa e o que foi cortado ou reforçado, com o porquê), criativo novo a cada 15 dias e OK do cliente antes de qualquer anúncio ficar ACTIVE (o OK da campanha ou do conjunto cobre as variações; reativar o que já teve OK não pede OK novo; o modo dispensada não isenta anúncio). Mostra o crédito que TERIA saído pela v4: 10% por item que falhou (teto de 40%) e mais 50% sem OK. Nada é cobrado nem vai para a fatura."
        acoes={
          <label className="flex items-center gap-2">
            <span className={texto.rotulo}>Mês</span>
            <input type="month" aria-label="Mês" className={juntar(campo, "w-[150px]")} value={mes} max={mesAtualSP()} onChange={(e) => e.target.value && setMes(e.target.value)} />
          </label>
        }
      />

      <div role="note" className={juntar(superficie.poco, "flex items-start gap-3 px-4 py-3")}>
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <p className={texto.corpo}>
          <strong>Modo sombra.</strong> Mostra o que teria acontecido pela v4; nada é cobrado. Trava de aprovação:{" "}
          <strong>{config.isLoading ? "…" : config.data ? (travaLigada ? "ligada" : "desligada") : "indisponível"}</strong>
          {travaLigada ? " (bloqueia ativação sem OK)." : " (só registra o que teria barrado)."}
          {config.data?.definicoes_aprovadas_em ? <span className="text-muted-foreground"> Definições de {new Date(config.data.definicoes_aprovadas_em).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })} (horário de Brasília){config.data.definicoes_nota ? `, ${config.data.definicoes_nota}` : ""}.</span> : null}
        </p>
      </div>

      {sombra.isLoading ? <Carregando /> : ausente ? (
        <EstadoVazio titulo="A garantia ainda não está neste banco." descricao="As migrations do INF-22 estão pendentes de OK para produção. Quando forem aplicadas, a sombra aparece aqui." />
      ) : sombra.error ? (
        <EstadoDeErro descricao="Não foi possível ler a sombra agora." acao={<button type="button" className="underline" onClick={() => sombra.refetch()}>Tentar de novo</button>} />
      ) : lista.length === 0 ? (
        <EstadoVazio titulo="Nenhum registro neste mês." descricao="A sombra mede os clientes com algum fato registrado (pagamento, abertura, relatório, criativo, anúncio ou OK)." />
      ) : (
        <>
          <FaixaDeNumeros semMoldura grade="grid-cols-2 md:grid-cols-4">
            <CelulaDeNumero rotulo="Clientes medidos" valor={resumo.medidos} />
            <CelulaDeNumero rotulo="Teriam crédito" valor={resumo.comCredito} apoio={resumo.comCredito ? `média de ${resumo.mediaPct}%` : "nenhum"} />
            <CelulaDeNumero rotulo="Relatório de segunda" valor={resumo.porItem.relatorio_segunda} apoio="clientes com falha" />
            <CelulaDeNumero rotulo="OK antes do anúncio" valor={resumo.porItem.aprovacao_anuncio} apoio="clientes com falha" />
          </FaixaDeNumeros>

          <div className="min-w-0 overflow-x-auto">
            <table className="w-full min-w-[760px] border-collapse text-left">
              <caption className="sr-only">Garantia em sombra por cliente em {nomeDoMes(mes)}</caption>
              <thead>
                <tr className="border-b border-border">
                  <th scope="col" className={juntar(texto.rotulo, "py-2 pr-3")}>Cliente</th>
                  {ITENS_DA_GARANTIA.map((i) => <th key={i} scope="col" className={juntar(texto.rotulo, "py-2 pr-3")}>{ROTULO_DO_ITEM[i]}</th>)}
                  <th scope="col" className={juntar(texto.rotulo, "py-2 text-right")}>Teria saído</th>
                </tr>
              </thead>
              <tbody>
                {lista.map((c) => {
                  const nome = nomes.get(c.client_id) ?? `Cliente ${c.client_id.slice(0, 8)}`;
                  const falhas = ITENS_DA_GARANTIA.flatMap((i) => (c.itens[i]?.falhas ?? []).map((f) => `${ROTULO_DO_ITEM[i]}: ${f}`));
                  const estaAberto = aberto === c.client_id;
                  return (
                    <Fragment key={c.client_id}>
                      <tr className="border-b border-border/60 align-top">
                        <td className="py-2.5 pr-3">
                          <button type="button" className={juntar(texto.corpo, "inline-flex items-center gap-1 text-left font-medium disabled:cursor-default")} aria-expanded={estaAberto} disabled={!falhas.length} onClick={() => setAberto(estaAberto ? null : c.client_id)}>
                            {nome}
                            {falhas.length ? <ChevronDown className={juntar("h-3.5 w-3.5 transition-transform", estaAberto && "rotate-180")} aria-hidden="true" /> : null}
                          </button>
                        </td>
                        {ITENS_DA_GARANTIA.map((i) => {
                          const it = c.itens[i];
                          return (
                            <td key={i} className="py-2.5 pr-3">
                              {it ? <span className={juntar(etiqueta, TOM_DA_SITUACAO[it.situacao])}>{ROTULO_DA_SITUACAO[it.situacao]}</span> : <span className={texto.auxiliar}>-</span>}
                            </td>
                          );
                        })}
                        <td className={juntar(texto.corpo, "py-2.5 text-right font-semibold tabular-nums", c.total_pct > 0 ? "text-destructive" : "text-muted-foreground")}>{c.total_pct}%</td>
                      </tr>
                      {estaAberto ? (
                        <tr className="border-b border-border/60">
                          <td colSpan={ITENS_DA_GARANTIA.length + 2} className="pb-3">
                            <ul className={juntar(texto.auxiliar, "list-disc space-y-1 pl-5")}>{falhas.map((f) => <li key={f}>{f}</li>)}</ul>
                          </td>
                        </tr>
                      ) : null}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className={texto.auxiliar}>Crédito em sombra: não é cobrado, não entra na fatura e não mexe em billing. Corrigir um registro é por anulação (o original fica guardado).</p>
        </>
      )}
    </div>
  );
}
