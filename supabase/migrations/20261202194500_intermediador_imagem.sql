-- 02/12/2026: imagem com legenda no Intermediador. Recurso DESLIGADO por padrão (INTERMEDIADOR_IMAGENS_ENABLED).
-- Acrescenta colunas que aceitam nulo, um índice, uma checagem e uma função de leitura. Nenhum dado é apagado.
-- Pedido de texto continua igual (as colunas novas ficam nulas).
-- ANTES DE VOLTAR O MCP: desligue INTERMEDIADOR_IMAGENS_ENABLED e drene as imagens (envios pendentes E assuntos na fila
-- com anexo). O MCP antigo não conhece anexo e trataria um assunto de imagem na fila como pergunta de texto.

-- O que o assunto guarda da imagem: arquivo_id, sha256, mime, tamanho e versao. Nunca URL, caminho ou prova.
ALTER TABLE public.intermediador_assuntos
  ADD COLUMN IF NOT EXISTS anexo jsonb,
  ADD COLUMN IF NOT EXISTS anexo_aprovacao_id uuid;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'intermediador_assuntos_anexo_completo') THEN
    ALTER TABLE public.intermediador_assuntos ADD CONSTRAINT intermediador_assuntos_anexo_completo
      CHECK ((anexo IS NULL) = (anexo_aprovacao_id IS NULL) AND (anexo IS NULL OR jsonb_typeof(anexo) = 'object'));
  END IF;
END $$;

-- Cada aprovação abre um assunto só, mesmo com dois pedidos ao mesmo tempo.
CREATE UNIQUE INDEX IF NOT EXISTS intermediador_assuntos_anexo_aprovacao
  ON public.intermediador_assuntos (anexo_aprovacao_id) WHERE anexo_aprovacao_id IS NOT NULL;

-- Quando a imagem foi entregue ao processo. Só uma vez: sem confirmação, vira incerto e não é reenviada.
ALTER TABLE public.intermediador_envios ADD COLUMN IF NOT EXISTS despachado_em timestamptz;

-- Os fatos da aprovação que o servidor precisa para decidir. Só leitura e só service_role.
-- decisor_e_o_dono: quem decidiu é o dono (agent_settings.central_review_admin) e ainda é administrador.
-- decisao_na_trilha: operator_approval_decidir grava a decisão e a auditoria (imutável) na mesma transação, então
--   decided_at e occurred_at são idênticos. Um status trocado por fora não tem essa linha.
CREATE OR REPLACE FUNCTION public.intermediador_aprovacao_da_imagem(p_aprovacao_id uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  _a public.operator_approvals%ROWTYPE;
  _dono text;
BEGIN
  SELECT * INTO _a FROM public.operator_approvals WHERE id = p_aprovacao_id;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT s.value INTO _dono FROM public.agent_settings s WHERE s.key = 'central_review_admin';
  RETURN jsonb_build_object(
    'id', _a.id, 'action_kind', _a.action_kind, 'origin', _a.origin, 'status', _a.status, 'payload', _a.payload,
    'valid_until', _a.valid_until, 'executed_at', _a.executed_at, 'invalidated_at', _a.invalidated_at,
    'regra_permanente', _a.regra_permanente, 'cliente_da_aprovacao', _a.client_id,
    'operador_slug', (SELECT o.slug FROM public.internal_operators o WHERE o.id = _a.operator_id),
    'operador_ativo', EXISTS (SELECT 1 FROM public.internal_operators o WHERE o.id = _a.operator_id AND o.status = 'active'),
    'vinculo_confere', EXISTS (
      SELECT 1 FROM public.operator_task_links l
       WHERE l.id = _a.task_link_id AND l.operator_id = _a.operator_id AND l.kanban_task_id = _a.kanban_task_id),
    'cliente_do_vinculo', (
      SELECT p.client_id FROM public.tasks t JOIN public.projects p ON p.id = t.project_id
       WHERE t.id = _a.kanban_task_id AND t.deleted_at IS NULL AND p.deleted_at IS NULL),
    'decisor_e_o_dono', COALESCE(_a.decided_by::text = _dono, false) AND EXISTS (
      SELECT 1 FROM public.user_roles ur WHERE ur.user_id = _a.decided_by AND ur.role = 'admin'::public.app_role),
    'decisao_na_trilha', EXISTS (
      SELECT 1 FROM public.operator_audit_log l
       WHERE l.actor = 'painel:' || _a.decided_by::text
         AND l.operator_id = _a.operator_id
         AND l.task_link_id = _a.task_link_id
         AND l.action = 'aprovacao ' || _a.action_kind || ' v' || _a.payload_version || ' -> aprovado'
         AND l.occurred_at = _a.decided_at)
  );
END;
$$;
REVOKE ALL ON FUNCTION public.intermediador_aprovacao_da_imagem(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.intermediador_aprovacao_da_imagem(uuid) TO service_role;
