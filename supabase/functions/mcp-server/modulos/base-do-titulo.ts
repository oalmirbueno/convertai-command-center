/** Título sem a marca de versão: "Post (v2)" e "peca-v3-1" viram a mesma base (igual a app_private.peca_base_do_nome). */
export function baseDoTitulo(titulo: string): string {
  return titulo
    .replace(/\.(png|jpe?g|webp|pdf|mp4)$/i, '')
    .replace(/[-_ ]v[0-9]+[a-z0-9]*([-_ ][0-9]+)?$/i, '')
    .replace(/\s*\(v[0-9][^)]*\)\s*$/i, '')
    .trim()
    .toLowerCase();
}

