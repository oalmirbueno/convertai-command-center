-- A reprovação encerra a decisão do cliente, mas o arquivo antigo pode seguir
-- visível em Arquivos. Permite recolher para interno tanto a peça pendente
-- quanto a reprovada, mantendo a decisão original na trilha de eventos.
-- O blob e o arquivo não são apagados.

DO $migration$
DECLARE
  _def text;
  _novo text;
BEGIN
  _def := replace(
    pg_get_functiondef('public.withdraw_file_client_approval(uuid)'::regprocedure),
    E'\r\n', E'\n'
  );

  _novo := replace(
    _def,
    $a$  IF _file.locked_at IS NOT NULL
    OR _file.visibility IS DISTINCT FROM 'approval'
    OR _file.approval_status IS DISTINCT FROM 'pending' THEN$a$,
    $b$  IF (_file.locked_at IS NOT NULL AND _file.approval_status IS DISTINCT FROM 'rejected')
    OR _file.visibility IS DISTINCT FROM 'approval'
    OR (_file.approval_status IS DISTINCT FROM 'pending' AND _file.approval_status IS DISTINCT FROM 'rejected') THEN$b$
  );
  IF _novo = _def THEN
    RAISE EXCEPTION 'withdraw_file_client_approval guard not found';
  END IF;
  _def := _novo;

  _novo := replace(
    _def,
    $a$    'approval_withdrawn',
    'pending',
    'none',$a$,
    $b$    'approval_withdrawn',
    _file.approval_status,
    'none',$b$
  );
  IF _novo = _def THEN
    RAISE EXCEPTION 'withdraw_file_client_approval event source not found';
  END IF;

  EXECUTE _novo;
END
$migration$;
