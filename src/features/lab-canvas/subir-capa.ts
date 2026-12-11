import type { SupabaseClient } from "@supabase/supabase-js";

export async function subirCapa(client: SupabaseClient, arquivo: File, projetoId: string | null, etapaId: string): Promise<string> {
  if (!arquivo.type.startsWith("image/")) throw new Error("Escolha uma imagem.");
  if (arquivo.size > 8 * 1024 * 1024) throw new Error("A imagem deve ter até 8 MB.");
  const { data, error } = await client.auth.getUser();
  if (error || !data.user) throw new Error("Entre novamente para subir a imagem.");
  const ext = arquivo.name.split(".").pop()?.toLowerCase().replace(/[^a-z0-9]/g, "") || "png";
  const segmento = (s: string) => s.replace(/[^a-zA-Z0-9_-]/g, "_");
  const caminho = `${data.user.id}/lab-capas/${segmento(projetoId || "mapa")}/${segmento(etapaId)}-${Date.now()}.${ext}`;
  const bucket = client.storage.from("avatars");
  const url = bucket.getPublicUrl(caminho).data.publicUrl;
  if (url.length > 800) throw new Error("O endereço da imagem é longo demais.");
  const resultado = await bucket.upload(caminho, arquivo, { upsert: false });
  if (resultado.error) throw resultado.error;
  return url;
}
