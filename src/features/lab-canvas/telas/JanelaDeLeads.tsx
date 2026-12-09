import { ExternalLink, X } from "lucide-react";
import { ETAPAS_DO_PAPEL, ROTULO_DA_ETAPA_CRM, ROTULO_DO_PAPEL, SemPermissao, haQuanto, reais, useLeadsDoNo, type PapelDoFunil } from "../funil-ao-vivo";
import Janela from "./Janela";

/**
 * Lista de leads de uma etapa do funil (INF-28, etapa 1). Só leitura: commercial_leads do produto, na etapa
 * (ou nas etapas) do nó clicado, com a sessão de quem está logado. Sem telefone nem e-mail na lista.
 */
interface Props { slug: string; produto: string; papel: PapelDoFunil; onFechar: () => void }

export default function JanelaDeLeads({ slug, produto, papel, onFechar }: Props) {
  const q = useLeadsDoNo(slug, papel);
  const etapas = ETAPAS_DO_PAPEL[papel].map((e) => ROTULO_DA_ETAPA_CRM[e] || e).join(", ");
  return (
    <Janela rotulo={`Leads de ${produto} · ${ROTULO_DO_PAPEL[papel]}`} onFechar={onFechar} dados={{ "data-janela-de-leads": papel }}>
      <div className="flex items-start justify-between gap-4 border-b border-[#E4E7EA] px-6 py-4">
        <div>
          <h2 className="text-[20px] font-semibold text-[#111]">Leads · {ROTULO_DO_PAPEL[papel]}</h2>
          <p className="mt-0.5 text-[13px] text-[#4A5057]">{produto} · etapas do CRM: {etapas}. Só leitura.</p>
        </div>
        <button type="button" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full hover:bg-[#F1F3F5]" onClick={onFechar} aria-label="Fechar">
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4" data-lista-de-leads="">
        {q.isPending && !q.data ? <p className="text-[14px] text-[#4A5057]">Lendo os leads…</p> : null}
        {q.error instanceof SemPermissao ? <p className="text-[14px] font-semibold text-[#8A1C1C]" data-estado="negado">Sem permissão para ler os leads. Só admin e manager veem o CRM.</p> : null}
        {q.error && !(q.error instanceof SemPermissao) && !q.data ? <p className="text-[14px] text-[#4A5057]" data-estado="erro">Não consegui ler os leads agora.</p> : null}
        {q.data && q.data.leads.length === 0 ? <p className="text-[14px] text-[#4A5057]" data-estado="vazio">Nenhum lead de {produto} nesta etapa agora.</p> : null}
        {q.data && q.data.leads.length > 0 ? (
          <>
            <table className="w-full border-collapse text-left text-[13px]">
              <thead>
                <tr className="border-b border-[#E4E7EA] text-[12px] text-[#4A5057]">
                  <th className="py-2 pr-3 font-semibold">Lead</th>
                  <th className="py-2 pr-3 font-semibold">Etapa</th>
                  <th className="py-2 pr-3 font-semibold">Valor</th>
                  <th className="py-2 pr-3 font-semibold">Origem</th>
                  <th className="py-2 font-semibold">Atualizado</th>
                </tr>
              </thead>
              <tbody>
                {q.data.leads.map((l) => (
                  <tr key={l.id} className="border-b border-[#F1F3F5] align-top" data-lead={l.id}>
                    <td className="py-2 pr-3"><span className="block font-semibold text-[#111]">{l.nome}</span>{l.empresa ? <span className="block text-[12px] text-[#4A5057]">{l.empresa}</span> : null}</td>
                    <td className="py-2 pr-3">{ROTULO_DA_ETAPA_CRM[l.etapa] || l.etapa}</td>
                    <td className="py-2 pr-3 tabular-nums">{l.mensal || l.avulso ? `${l.mensal ? `${reais(l.mensal)}/mês` : ""}${l.mensal && l.avulso ? " + " : ""}${l.avulso ? reais(l.avulso) : ""}` : "—"}</td>
                    <td className="py-2 pr-3">{l.origem || "—"}</td>
                    <td className="py-2 tabular-nums">{haQuanto(l.atualizadoEm)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-3 text-[12px] text-[#4A5057]" data-contagem="">Mostrando {q.data.leads.length} de {q.data.total}{q.data.total > q.data.leads.length ? " (os mais recentes)" : ""}.</p>
          </>
        ) : null}
      </div>
      <div className="flex items-center justify-between border-t border-[#E4E7EA] px-6 py-3">
        <span className="text-[12px] text-[#4A5057]">Atualiza a cada 60 s.</span>
        <a href="/comercial" target="_blank" rel="noreferrer" className="flex items-center gap-1 text-[13px] font-semibold text-[#007A00] hover:underline">Abrir o CRM <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" /></a>
      </div>
    </Janela>
  );
}
