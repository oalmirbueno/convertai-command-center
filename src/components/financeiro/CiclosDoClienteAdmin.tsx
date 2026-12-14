import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useClientIdentity } from "@/hooks/useClientIdentity";
import { Carregando, EstadoDeErro, Secao, botao, juntar } from "@/components/sistema";
import CiclosDoCliente from "@/components/financeiro/CiclosDoCliente";
import { lerPerdoesDoCliente } from "@/lib/financeiro/perdaoDoTitulo";
import type { ClienteBruto, CobrancaBruta, ExtraBruto, PlanoDePagamentoBruto } from "@/lib/financeiro/ciclosDoCliente";

/**
 * Ciclos do cliente na ficha do admin: lê as cobranças, parcelas, extras e perdões só deste cliente
 * (RLS do admin) e entrega à peça compartilhada. Ler com "*" mantém a tela funcionando antes e depois da
 * migração do perdão (as colunas novas só aparecem quando existem).
 */

type ClienteDaFicha = ClienteBruto & { id: string };

export const CHAVES_DO_FINANCEIRO_DO_CLIENTE = (clientId: string) => [
  ["ciclos-cliente", clientId],
  ["cobrancas-cliente", clientId],
  ["client-exec-billing", clientId],
  ["billing"],
  ["billing-client"],
  ["all-project-payments-finance"],
  ["project-payments"],
  ["payment-installments"],
  ["client-project-payments"],
  ["payment-audit-log"],
];

export default function CiclosDoClienteAdmin({ cliente }: { cliente: ClienteDaFicha }) {
  const { profile } = useAuth();
  const { isImpersonating } = useClientIdentity();
  const queryClient = useQueryClient();
  const admin = profile?.role === "admin";
  const clientId = cliente.id;

  const dados = useQuery({
    queryKey: ["ciclos-cliente", clientId],
    enabled: admin && !!clientId,
    queryFn: async () => {
      const [cobrancas, planos] = await Promise.all([
        supabase.from("billing").select("*").eq("client_id", clientId).order("due_date", { ascending: false }),
        supabase
          .from("project_payments")
          .select("*, project:projects!project_payments_project_id_fkey(name, project_type, brand), installments:payment_installments(*)")
          .eq("client_id", clientId),
      ]);
      if (cobrancas.error) throw cobrancas.error;
      if (planos.error) throw planos.error;
      // Extras e perdões são complemento: falha (ou tabela ainda inexistente) vira lista vazia.
      const extras = await (supabase as unknown as {
        from: (t: string) => { select: (c: string) => { eq: (k: string, v: string) => Promise<{ data: unknown; error: unknown }> } };
      })
        .from("client_extras")
        .select("id, client_id, nome, cobranca, valor, inicio, dia_vencimento, status, encerrado_em")
        .eq("client_id", clientId);
      const perdoes = await lerPerdoesDoCliente(clientId);
      const autores = Array.from(new Set(perdoes.map((p) => p.perdoado_por).filter(Boolean)));
      const nomes: Record<string, string> = {};
      if (autores.length) {
        const { data } = await supabase.from("profiles").select("id, full_name").in("id", autores);
        for (const p of (data || []) as Array<{ id: string; full_name: string | null }>) if (p.full_name) nomes[p.id] = p.full_name;
      }
      return {
        cobrancas: (cobrancas.data || []) as unknown as CobrancaBruta[],
        planos: (planos.data || []) as unknown as PlanoDePagamentoBruto[],
        extras: (extras.error ? [] : extras.data || []) as ExtraBruto[],
        perdoes,
        nomes,
      };
    },
  });

  if (!admin) return null;

  const atualizar = async () => {
    await Promise.all(CHAVES_DO_FINANCEIRO_DO_CLIENTE(clientId).map((queryKey) => queryClient.invalidateQueries({ queryKey })));
  };

  return (
    <Secao
      titulo="Cobranças por serviço"
      divisoria
      ajuda="Mensalidade, adicionais e avulsos/parcelas do cliente separados por serviço. Vencido mantém a competência e o vencimento originais; Para ficar em dia soma só o que já venceu. Perdoar tira o saldo de abertos e vencidos sem marcar como pago e sem mexer no caixa."
    >
      {dados.isLoading ? (
        <Carregando linhas={3} rotulo="Carregando cobranças por serviço" />
      ) : dados.isError || !dados.data ? (
        <EstadoDeErro
          titulo="Não foi possível carregar as cobranças por serviço."
          acao={
            <button type="button" onClick={() => void dados.refetch()} className={juntar(botao.secundario, "h-8")}>
              Tentar de novo
            </button>
          }
        />
      ) : (
        <CiclosDoCliente
          modo="admin"
          cliente={cliente}
          cobrancas={dados.data.cobrancas}
          planos={dados.data.planos}
          extras={dados.data.extras}
          perdoes={dados.data.perdoes}
          nomesDosAutores={dados.data.nomes}
          podePerdoar={admin && !isImpersonating}
          onPerdoado={atualizar}
        />
      )}
    </Secao>
  );
}
