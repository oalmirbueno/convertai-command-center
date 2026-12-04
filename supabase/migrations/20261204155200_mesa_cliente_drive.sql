-- Mesa do Cliente > Organização > Links: pasta do Google Drive de cada cliente.
-- Somente leitura para usuários autenticados; a carga futura é feita pelo service_role.
-- Sem dados: nenhuma linha nem ID de pasta é inserido aqui.
-- Rollback lógico: o rollback da aplicação pode ocultar a interface preservando os mapeamentos existentes.

CREATE TABLE public.mesa_cliente_drive (
  client_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  drive_folder_id text NOT NULL,
  CONSTRAINT mesa_cliente_drive_folder_id_unico UNIQUE (drive_folder_id),
  CONSTRAINT mesa_cliente_drive_folder_id_valido CHECK (drive_folder_id ~ '^[A-Za-z0-9_-]{10,200}$')
);

REVOKE ALL ON TABLE public.mesa_cliente_drive FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.mesa_cliente_drive TO authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.mesa_cliente_drive TO service_role;

ALTER TABLE public.mesa_cliente_drive ENABLE ROW LEVEL SECURITY;

CREATE POLICY mesa_cliente_drive_select
  ON public.mesa_cliente_drive
  FOR SELECT
  TO authenticated
  USING (public.is_staff((select auth.uid())) AND public.can_access_client(client_id));
