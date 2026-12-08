import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import {
  juntarRedes,
  linksDoCadastro,
  LINKS_VAZIOS,
  servicesConfigComLinks,
  type LinksDoCliente,
  type RedeDoCliente,
} from "../../supabase/functions/mcp-server/modulos/links-do-cliente";

/**
 * Links e ativos do cliente na tela (leva C, t146u). Fonte única: profiles.services_config.links
 * (o cadastro do cliente). As redes da Mesa Instagram (cliente_redes_sociais) e as contas
 * conectadas (external_accounts) entram juntas, só leitura, sem ninguém digitar de novo.
 * Quem usa: cadastro do cliente, aba Contexto da Mesa e o Lab canvas.
 */

// deno-lint-ignore no-explicit-any
const db = supabase as any;

export interface LeituraDosLinks {
  links: LinksDoCliente;
  redes: RedeDoCliente[];
  servicesConfig: Record<string, unknown>;
}

export const chaveDosLinks = (clientId: string | null | undefined) => ["links-do-cliente", clientId || "nenhum"] as const;

export async function lerLinksDoCliente(clientId: string): Promise<LeituraDosLinks> {
  const [perfil, mesa, contas] = await Promise.all([
    db.from("profiles").select("id, services_config").eq("id", clientId).maybeSingle(),
    db.from("cliente_redes_sociais").select("id, rede, endereco").eq("client_id", clientId).is("arquivado_em", null).limit(40),
    db.from("external_accounts").select("platform, handle, display_name").eq("client_id", clientId).limit(40),
  ]);
  if (perfil.error) throw perfil.error;
  const servicesConfig = (perfil.data?.services_config && typeof perfil.data.services_config === "object" ? perfil.data.services_config : {}) as Record<string, unknown>;
  const links = linksDoCadastro(servicesConfig);
  const redes = juntarRedes(links, mesa.error ? [] : mesa.data || [], contas.error ? [] : contas.data || []);
  return { links, redes, servicesConfig };
}

export function useLinksDoCliente(clientId: string | null | undefined) {
  const q = useQuery({
    queryKey: chaveDosLinks(clientId),
    queryFn: () => lerLinksDoCliente(clientId as string),
    enabled: !!clientId,
    staleTime: 30_000,
    refetchOnWindowFocus: true,
  });
  return {
    links: q.data?.links || LINKS_VAZIOS,
    redes: q.data?.redes || [],
    carregando: q.isLoading,
    erro: q.error as Error | null,
    recarregar: q.refetch,
  };
}

/**
 * Grava só a chave `links` do services_config: relê o cadastro na hora, para não apagar o que outra
 * tela mudou (plano, cobrança, pulso). Só admin grava o cadastro (RLS de profiles): sem linha
 * alterada, avisa em vez de fingir que salvou.
 */
export async function salvarLinksDoCliente(clientId: string, links: LinksDoCliente): Promise<LinksDoCliente> {
  const { data: atual, error: e1 } = await db.from("profiles").select("services_config").eq("id", clientId).maybeSingle();
  if (e1) throw e1;
  const proximo = servicesConfigComLinks(atual?.services_config, links);
  const { data, error } = await db.from("profiles").update({ services_config: proximo }).eq("id", clientId).select("id");
  if (error) throw error;
  if (!Array.isArray(data) || !data.length) throw new Error("Não deu para salvar: só o admin altera o cadastro do cliente.");
  return proximo.links as LinksDoCliente;
}

export function useSalvarLinks(clientId: string | null | undefined) {
  const qc = useQueryClient();
  return async (links: LinksDoCliente) => {
    if (!clientId) throw new Error("Sem cliente.");
    const salvo = await salvarLinksDoCliente(clientId, links);
    await qc.invalidateQueries({ queryKey: chaveDosLinks(clientId) });
    // A lista de clientes guarda o services_config: sem reler, um toggle de lá regravaria o cadastro sem os links.
    void qc.invalidateQueries({ queryKey: ["clients"] });
    return salvo;
  };
}
