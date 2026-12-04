import { useQuery } from "@tanstack/react-query";
import { KanbanSquare } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { juntar, lista, superficie, texto } from "@/components/sistema";

/**
 * O CRM do cliente ao lado dos anúncios (30/11/2026): quantos leads do tráfego pago a equipe do cliente
 * marcou, quantos viraram venda e o custo real por lead e por venda, campanha por campanha
 * (public.crm_trafego_do_cliente). Some quando o cliente não usa o CRM da Aceleriq.
 */

type Linha = {
  campaign_id: string | null;
  campanha: string | null;
  leads: number;
  abertos: number;
  ganhos: number;
  perdidos: number;
  valor_ganho: number;
  gasto: number;
  custo_por_lead: number | null;
  custo_por_venda: number | null;
};

type Resposta = {
  tem_crm: boolean;
  empresa?: string;
  de?: string;
  ate?: string;
  totais?: {
    leads: number;
    leads_trafego: number;
    abertos: number;
    ganhos: number;
    perdidos: number;
    valor_ganho: number;
    gasto: number;
    sem_campanha: number;
    custo_por_lead: number | null;
    custo_por_venda: number | null;
  };
  por_campanha?: Linha[];
  /** 30/11/2026: gasto dos conjuntos de cada vendedor e os leads do anúncio que são dele. */
  por_vendedor?: Array<{ nome: string; whatsapp: string | null; gasto: number; leads: number; ganhos: number; valor_ganho: number; custo_por_lead: number | null; custo_por_venda: number | null }>;
};

const reais = (v: number | null | undefined) =>
  v === null || v === undefined ? "—" : Number(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

async function lerCrmDoCliente(clientId: string): Promise<Resposta | null> {
  const db = supabase as unknown as { rpc: (f: string, a: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }> };
  const { data, error } = await db.rpc("crm_trafego_do_cliente", { _client: clientId, _dias: 30 });
  if (error) return null;
  return (data as Resposta) || null;
}

export default function CrmDoClienteNosAnuncios({ clientId }: { clientId: string }) {
  const { data } = useQuery({ queryKey: ["ads-crm-do-cliente", clientId], queryFn: () => lerCrmDoCliente(clientId), staleTime: 120_000 });
  if (!data || !data.tem_crm || !data.totais) return null;
  const t = data.totais;
  const linhas = (data.por_campanha || []).filter((l) => l.leads > 0 || l.gasto > 0);
  const numeros: Array<[string, string, string?]> = [
    ["Leads do anúncio", String(t.leads_trafego), `${t.leads} no CRM em 30 dias`],
    ["Vendas", String(t.ganhos), t.valor_ganho > 0 ? reais(t.valor_ganho) : undefined],
    ["Custo por lead", reais(t.custo_por_lead)],
    ["Custo por venda", reais(t.custo_por_venda)],
  ];
  return (
    <section className={juntar(superficie.painel, "min-w-0 p-4 sm:p-5")} aria-label="No CRM do cliente" data-crm-do-cliente-nos-anuncios="">
      <div className="flex min-w-0 items-center">
        <KanbanSquare className="mr-2 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <h3 className="min-w-0 flex-1 truncate text-[14px] font-semibold text-foreground">No CRM do cliente</h3>
        <span className={texto.auxiliar}>últimos 30 dias</span>
      </div>
      <dl className="mt-3 grid min-w-0 grid-cols-2 gap-3 sm:grid-cols-4">
        {numeros.map(([rotulo, valor, apoio]) => (
          <div key={rotulo} className="min-w-0 rounded-md bg-muted/60 px-3 py-2">
            <dt className={texto.auxiliar}>{rotulo}</dt>
            <dd className="truncate text-[18px] font-semibold tabular-nums text-foreground">{valor}</dd>
            {apoio && <dd className={juntar(texto.auxiliar, "truncate")}>{apoio}</dd>}
          </div>
        ))}
      </dl>
      {t.gasto > 0 && t.leads_trafego === 0 && (
        <p className={juntar(texto.auxiliar, "mt-3 text-warning")}>
          {reais(t.gasto)} investidos e nenhum lead marcado como Tráfego pago no CRM. Peça à equipe do cliente para marcar a origem no card
          (Origem: Tráfego pago e a campanha): é isso que mostra o custo real por lead e por venda.
        </p>
      )}
      {t.sem_campanha > 0 && (
        <p className={juntar(texto.auxiliar, "mt-2")}>
          {t.sem_campanha} {t.sem_campanha === 1 ? "lead do anúncio está" : "leads do anúncio estão"} sem a campanha marcada.
        </p>
      )}
      {(data.por_vendedor || []).length > 0 && (
        <div className="mt-3 min-w-0" data-por-vendedor="">
          <p className={juntar(texto.auxiliar, "font-medium")}>Por vendedor (cada conjunto leva ao WhatsApp de um)</p>
          <ul className={juntar(lista.divisoria, "min-w-0")} aria-label="Por vendedor">
            {(data.por_vendedor || []).map((v) => (
              <li key={v.nome} className="flex min-w-0 flex-wrap items-center py-2.5 text-[13px]">
                <span className="mr-3 min-w-0 flex-1 basis-40 truncate font-medium text-foreground">{v.nome}</span>
                <span className="ml-auto flex shrink-0 items-center tabular-nums text-muted-foreground [&>*+*]:ml-4">
                  <span title="Gasto nos conjuntos dele">{reais(v.gasto)}</span>
                  <span title="Leads do anúncio no CRM">{v.leads} {v.leads === 1 ? "lead" : "leads"}</span>
                  <span title="Vendas">{v.ganhos} {v.ganhos === 1 ? "venda" : "vendas"}</span>
                  <span title="Custo por lead">{reais(v.custo_por_lead)}/lead</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {linhas.length > 0 && (
        <ul className={juntar(lista.divisoria, "mt-3 min-w-0")} aria-label="Por campanha no CRM">
          {linhas.map((l) => (
            <li key={l.campaign_id || "sem"} className="flex min-w-0 flex-wrap items-center py-2.5 text-[13px]">
              <span className="mr-3 min-w-0 flex-1 basis-56 truncate font-medium text-foreground" title={l.campanha || ""}>{l.campanha || "Sem campanha marcada"}</span>
              <span className="ml-auto flex shrink-0 items-center tabular-nums text-muted-foreground [&>*+*]:ml-4">
                <span title="Gasto na campanha">{reais(l.gasto)}</span>
                <span title="Leads no CRM">{l.leads} {l.leads === 1 ? "lead" : "leads"}</span>
                <span title="Vendas no CRM">{l.ganhos} {l.ganhos === 1 ? "venda" : "vendas"}</span>
                <span title="Custo por lead">{reais(l.custo_por_lead)}/lead</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
