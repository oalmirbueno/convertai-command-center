import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";

export type Realizado = "automatico" | "manual" | "nao_confirmado";

const ROTULO: Record<Realizado, string> = {
  automatico: "Automático",
  manual: "Manual (confirmação no painel)",
  nao_confirmado: "Não confirmado",
};

/**
 * Como a publicação de fato foi ao ar, para o admin. Separado do plano
 * (delivery_mode), que não é lido aqui. Consulta só leitura; qualquer erro,
 * ausência da função ou resposta fora do contrato vira "Não confirmado".
 */
export async function consultarRealizado(publicationId: string): Promise<Realizado> {
  try {
    const { data, error } = await (supabase as any).rpc("editorial_publication_realized", {
      _publication_id: publicationId,
    });
    const valor = data?.realizado;
    if (error || (valor !== "automatico" && valor !== "manual")) return "nao_confirmado";
    return valor;
  } catch {
    return "nao_confirmado";
  }
}

export function RealizadoDaPublicacao({
  publicationId,
  status,
}: {
  publicationId: string;
  status: string;
}) {
  const { profile } = useAuth() as { profile?: { role?: string } | null };
  const ativo = profile?.role === "admin" && status === "published";
  const { data, isLoading } = useQuery({
    queryKey: ["publication-realized", publicationId],
    queryFn: () => consultarRealizado(publicationId),
    enabled: ativo,
    staleTime: 30_000,
  });
  if (!ativo) return null;
  return (
    <p className="text-[12px] leading-4 text-muted-foreground" data-testid="realizado-da-publicacao">
      Realizado:{" "}
      <span className="font-medium text-foreground">
        {isLoading ? "conferindo…" : ROTULO[data ?? "nao_confirmado"]}
      </span>
    </p>
  );
}
