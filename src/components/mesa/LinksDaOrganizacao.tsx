import { useQuery } from "@tanstack/react-query";
import { ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { juntar, superficie, texto } from "@/components/sistema/estilos";
import { useMesa } from "./MesaContexto";

const ID_DA_PASTA = /^[A-Za-z0-9_-]{10,200}$/;

/** Só monta a URL canônica a partir de um ID validado; qualquer outra coisa fica indisponível. */
export function urlDaPastaDoDrive(id: unknown): string | null {
  return typeof id === "string" && ID_DA_PASTA.test(id) ? `https://drive.google.com/drive/folders/${id}` : null;
}

export default function LinksDaOrganizacao() {
  const { clientId, userId } = useMesa();
  const consulta = useQuery({
    queryKey: ["mesa-cliente-drive", userId, clientId],
    enabled: !!clientId && !!userId,
    staleTime: 60_000,
    retry: false,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("mesa_cliente_drive")
        .select("client_id, drive_folder_id")
        .eq("client_id", clientId)
        .maybeSingle();
      if (error) throw error;
      return data && data.client_id === clientId ? data.drive_folder_id : null;
    },
  });
  const url = consulta.isSuccess ? urlDaPastaDoDrive(consulta.data) : null;
  const estado = consulta.isLoading
    ? "Carregando pasta do Google Drive…"
    : consulta.isError
      ? "Não foi possível carregar a pasta do Google Drive."
      : "Pasta do Google Drive não configurada para este cliente.";

  return (
    <section aria-labelledby="mesa-links-titulo" className={juntar(superficie.painel, "flex flex-wrap items-center gap-3 p-3")}>
      <h3 id="mesa-links-titulo" className="text-[13px] font-medium">Links</h3>
      {url ? (
        <Button variant="outline" size="sm" asChild>
          <a href={url} target="_blank" rel="noopener noreferrer">Pasta no Google Drive<ExternalLink className="ml-1.5 h-3.5 w-3.5" aria-hidden="true" /><span className="sr-only"> (abre em nova aba)</span></a>
        </Button>
      ) : (
        <p className={texto.auxiliar} role="status">{estado}</p>
      )}
    </section>
  );
}
