-- Only scripts/seed-ci-e2e.mjs may run this against the ephemeral CI stack.
-- Keep real authentication, business guards and RLS; isolate outbound hooks.
DO $ci$
DECLARE item record; http_sequence regclass; http_state jsonb; hook_state jsonb; vault_state jsonb;
BEGIN
  IF session_user <> 'postgres' OR current_database() <> 'postgres'
     OR to_regclass('aceleriq_ci_replay.operator_parent_attestation') IS NULL THEN
    RAISE EXCEPTION 'E2E_REQUIRES_EPHEMERAL_CI_STACK';
  END IF;
  IF to_regclass('aceleriq_ci_replay.background_job_attestation') IS NULL
     OR EXISTS(SELECT 1 FROM cron.job WHERE active) THEN
    RAISE EXCEPTION 'E2E_REQUIRES_PAUSED_CI_BACKGROUND_JOBS';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM aceleriq_ci_replay.operator_parent_attestation WHERE frozen)
     OR EXISTS(SELECT 1 FROM auth.users) OR EXISTS(SELECT 1 FROM public.profiles)
     OR EXISTS(SELECT 1 FROM public.projects) OR EXISTS(SELECT 1 FROM public.tasks)
     OR EXISTS(SELECT 1 FROM public.user_roles) OR EXISTS(SELECT 1 FROM public.team_client_assignments)
     OR EXISTS(SELECT 1 FROM public.editorial_posts) OR EXISTS(SELECT 1 FROM public.editorial_publications)
     OR EXISTS(SELECT 1 FROM public.operator_runs) OR EXISTS(SELECT 1 FROM public.operator_task_links)
     OR EXISTS(SELECT 1 FROM public.operator_approvals) OR EXISTS(SELECT 1 FROM public.operator_participations)
     OR EXISTS(SELECT 1 FROM public.assignment_proposals) OR EXISTS(SELECT 1 FROM public.operator_deliveries)
     OR EXISTS(SELECT 1 FROM social_private.autopublish_jobs)
     -- The canonical render and ponte migrations each generate one local
     -- callback secret. Accept only their metadata, with rendering
     -- disconnected. Never read a value, allow provider credentials, or
     -- remove canonical replay data.
     OR (SELECT count(*) FROM vault.secrets)<>2
     OR EXISTS(SELECT 1 FROM vault.secrets
       WHERE (name, description) IS DISTINCT FROM ('render_nuvem_segredo', 'Aviso do banco para o render na nuvem (Modal)')
         AND (name, description) IS DISTINCT FROM ('ponte_lab_campanha_segredo', 'Aviso do banco para a ponte Laboratório e Campanhas'))
     OR EXISTS(SELECT 1 FROM public.render_nuvem WHERE ligada OR url_acordar IS NOT NULL)
     OR EXISTS(SELECT 1 FROM net.http_request_queue)
     OR to_regclass('aceleriq_ci_replay.e2e_seed_guard') IS NOT NULL THEN
    RAISE EXCEPTION 'E2E_REQUIRES_EMPTY_UNCONFIGURED_SYNTHETIC_STACK';
  END IF;
  -- Every trigger reached by these fixtures is explicitly reviewed. A future
  -- trigger must be reviewed before auth.admin.createUser may run this seed.
  IF EXISTS(
    SELECT 1 FROM pg_trigger t JOIN pg_proc p ON p.oid=t.tgfoid
    JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE NOT t.tgisinternal AND t.tgrelid IN (
      'auth.users'::regclass,'public.profiles'::regclass,'public.projects'::regclass,
      'public.tasks'::regclass,'public.user_roles'::regclass,'public.team_client_assignments'::regclass)
    AND (t.tgrelid::regclass::text,n.nspname,p.proname) NOT IN (
      ('auth.users','public','handle_new_user'),
      ('profiles','public','notify_ops_sync'),('profiles','public','update_updated_at_column'),
      ('profiles','app_private','capture_legacy_first_access_token'),('profiles','app_private','guard_profile_editable_fields'),
      ('profiles','public','plano_mudou_atualiza_cobranca_e_crm'),
      ('profiles','app_private','marcar_reativacao_financeira'),
      ('profiles','app_private','produto_crm_pausa_mudou'),
      ('projects','public','notify_ops_sync'),('projects','public','update_updated_at_column'),
      ('tasks','public','notify_ops_sync'),('tasks','public','update_updated_at_column'),
      ('tasks','public','update_milestone_progress'),('tasks','public','editorial_lock_task_sync_trigger'),
      ('tasks','public','editorial_task_delivery_type_guard'),('tasks','public','editorial_prevent_premature_task_completion'),
      ('tasks','public','editorial_sync_post_from_task_trigger'),('tasks','public','tasks_encerra_propostas'),
      ('tasks','public','contexto_extra_enfileira'),('tasks','public','tasks_acao_feita_no_dossie'),
      ('user_roles','public','mcp_agent_author_serializa'),
      ('team_client_assignments','public','mcp_agent_author_serializa'),
      ('projects','public','mcp_agent_author_serializa'),
      ('projects','public','mcp_project_grants_revoke_on_project_change')
    )
  ) THEN RAISE EXCEPTION 'E2E_UNREVIEWED_FIXTURE_TRIGGER'; END IF;
  -- The synthetic seed sets plan_status. Only the reviewed local date assignment
  -- may run here. Reject a changed body, additional binding or definer rights.
  IF (SELECT count(*) FROM pg_trigger t
      WHERE t.tgrelid='public.profiles'::regclass AND NOT t.tgisinternal
        AND (t.tgname='marcar_reativacao_financeira'
          OR t.tgfoid=to_regprocedure('app_private.marcar_reativacao_financeira()')::oid)) <> 1
     OR NOT EXISTS (
       SELECT 1 FROM pg_trigger t JOIN pg_proc p ON p.oid=t.tgfoid
       WHERE t.tgrelid='public.profiles'::regclass AND NOT t.tgisinternal
         AND t.tgname='marcar_reativacao_financeira'
         AND p.oid=to_regprocedure('app_private.marcar_reativacao_financeira()')::oid
         AND NOT p.prosecdef AND p.prolang=(SELECT oid FROM pg_language WHERE lanname='plpgsql')
         AND p.proconfig=ARRAY['search_path=""']::text[]
         AND t.tgtype=19 AND t.tgenabled='O' AND t.tgqual IS NULL AND t.tgnargs=0
         AND t.tgattr::text=(
           SELECT string_agg(attnum::text,' ' ORDER BY attname DESC) FROM pg_attribute
           WHERE attrelid=t.tgrelid AND NOT attisdropped AND attname IN ('plan_status','ciclo_reativado_em'))
         AND replace(p.prosrc,chr(13),'')=$reviewed$
BEGIN
  NEW.ciclo_reativado_em := CASE WHEN OLD.plan_status IS DISTINCT FROM 'active' AND NEW.plan_status = 'active'
    THEN (now() AT TIME ZONE 'America/Sao_Paulo')::date ELSE OLD.ciclo_reativado_em END;
  RETURN NEW;
END;
$reviewed$
     ) THEN RAISE EXCEPTION 'E2E_REACTIVATION_TRIGGER_CHANGED'; END IF;
  -- This second trigger runs only when cobranca_pausada changes. The seed
  -- never writes that column. Check the binding and exact reviewed body.
  IF (SELECT count(*) FROM pg_trigger t WHERE t.tgrelid='public.profiles'::regclass
        AND NOT t.tgisinternal AND (t.tgname='produto_crm_pausa_mudou_trg'
          OR t.tgfoid=to_regprocedure('app_private.produto_crm_pausa_mudou()')::oid)) <> 1
     OR NOT EXISTS (
       SELECT 1 FROM pg_trigger t JOIN pg_proc p ON p.oid=t.tgfoid
       WHERE t.tgrelid='public.profiles'::regclass AND NOT t.tgisinternal
         AND t.tgname='produto_crm_pausa_mudou_trg'
         AND p.oid=to_regprocedure('app_private.produto_crm_pausa_mudou()')::oid
         AND p.prosecdef AND p.prolang=(SELECT oid FROM pg_language WHERE lanname='plpgsql')
         AND p.proconfig=ARRAY['search_path=""']::text[]
         AND t.tgtype=17 AND t.tgenabled='O' AND t.tgqual IS NOT NULL AND t.tgnargs=0
         AND t.tgattr::text=(SELECT attnum::text FROM pg_attribute
           WHERE attrelid=t.tgrelid AND NOT attisdropped AND attname='cobranca_pausada')
         AND encode(sha256(convert_to(replace(p.prosrc,chr(13),''),'UTF8')),'hex')='15c20eea33d5c3968c69ed7943617bebb5f43b4210d598ed1bf6b16a09b207c7'
     ) THEN RAISE EXCEPTION 'E2E_CRM_PAUSE_TRIGGER_CHANGED'; END IF;
  -- The plan trigger only reacts to UPDATE OF plan_value; the seed never
  -- writes plan_value. Require exactly the reviewed binding, fail closed.
  IF (SELECT count(*) FROM pg_trigger t JOIN pg_proc p ON p.oid=t.tgfoid
        JOIN pg_namespace n ON n.oid=p.pronamespace
      WHERE t.tgrelid='public.profiles'::regclass AND NOT t.tgisinternal
        AND n.nspname='public' AND p.proname='plano_mudou_atualiza_cobranca_e_crm')<>1
    OR NOT EXISTS(SELECT 1 FROM pg_trigger t JOIN pg_proc p ON p.oid=t.tgfoid
        JOIN pg_namespace n ON n.oid=p.pronamespace
      WHERE t.tgrelid='public.profiles'::regclass AND NOT t.tgisinternal
        AND n.nspname='public' AND p.proname='plano_mudou_atualiza_cobranca_e_crm'
        AND t.tgname='profiles_plano_mudou_trg' AND t.tgtype=17 AND t.tgenabled='O'
        AND t.tgqual IS NULL AND t.tgnargs=0
        AND t.tgoldtable IS NULL AND t.tgnewtable IS NULL
        AND t.tgattr::text IS NOT DISTINCT FROM (
          SELECT a.attnum::text FROM pg_attribute a WHERE a.attrelid=t.tgrelid
            AND a.attname='plan_value' AND NOT a.attisdropped)) THEN
    RAISE EXCEPTION 'E2E_PLAN_TRIGGER_BINDING_CHANGED';
  END IF;
  -- The canonical billing/CRM trigger stays active. The seed never updates
  -- plan_value, so reject any binding that would broaden its firing events.
  IF EXISTS(SELECT 1 FROM pg_trigger t JOIN pg_proc p ON p.oid=t.tgfoid
    JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE t.tgrelid='public.profiles'::regclass AND NOT t.tgisinternal
      AND (t.tgname='profiles_plano_mudou_trg'
        OR (n.nspname='public' AND p.proname='plano_mudou_atualiza_cobranca_e_crm'))
      AND (t.tgname<>'profiles_plano_mudou_trg'
        OR t.tgfoid IS DISTINCT FROM to_regprocedure('public.plano_mudou_atualiza_cobranca_e_crm()')::oid
        OR t.tgtype<>17 OR t.tgenabled<>'O' OR t.tgqual IS NOT NULL
        OR t.tgattr::text IS DISTINCT FROM (
          SELECT a.attnum::text FROM pg_attribute a WHERE a.attrelid=t.tgrelid AND a.attname='plan_value'
        ))) THEN
    RAISE EXCEPTION 'E2E_PROFILE_PLAN_TRIGGER_BINDING_CHANGED';
  END IF;
  -- Reviewed MCP Corte triggers (20261125202100/20261125202200). Without HTTP:
  -- mcp_agent_author_serializa only locks matching mcp_agent_author_attestations
  -- rows (none in this empty stack); the grant revocation reacts only to an
  -- UPDATE of deleted_at/status/client_id or a DELETE, while the seed only
  -- inserts projects. Retain these AFTER ROW bindings and reject rebinding.
  IF EXISTS(SELECT 1 FROM pg_trigger t JOIN pg_proc p ON p.oid=t.tgfoid
    JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE NOT t.tgisinternal AND n.nspname='public'
      AND p.proname IN ('mcp_agent_author_serializa','mcp_project_grants_revoke_on_project_change')
      AND t.tgrelid IN ('public.user_roles'::regclass,'public.team_client_assignments'::regclass,'public.projects'::regclass)
      AND (t.tgenabled<>'O' OR t.tgqual IS NOT NULL
        OR t.tgtype<>CASE
            WHEN p.proname='mcp_project_grants_revoke_on_project_change' THEN 25
            WHEN t.tgrelid='public.projects'::regclass THEN 21
            ELSE 29 END
        OR (SELECT array_agg(a.attname::text ORDER BY a.attname) FROM pg_attribute a
              WHERE a.attrelid=t.tgrelid AND a.attnum=ANY(t.tgattr))
          IS DISTINCT FROM CASE
            WHEN p.proname='mcp_project_grants_revoke_on_project_change' THEN ARRAY['client_id','deleted_at','status']
            WHEN t.tgrelid='public.projects'::regclass THEN ARRAY['client_id']
            ELSE NULL::text[] END)) THEN
    RAISE EXCEPTION 'E2E_REVIEWED_TRIGGER_BINDING_CHANGED';
  END IF;
  -- These two reviewed triggers only react to an UPDATE of deletion/status.
  -- The seed inserts backlog tasks; retain both triggers and reject rebinding.
  IF EXISTS(SELECT 1 FROM pg_trigger t JOIN pg_proc p ON p.oid=t.tgfoid
    WHERE t.tgrelid='public.tasks'::regclass AND NOT t.tgisinternal
      AND p.proname IN ('contexto_extra_enfileira','tasks_acao_feita_no_dossie')
      AND (t.tgtype<>17 OR t.tgenabled<>'O' OR t.tgqual IS NOT NULL
        OR t.tgattr::text IS DISTINCT FROM (
          SELECT a.attnum::text FROM pg_attribute a WHERE a.attrelid=t.tgrelid
            AND a.attname=CASE p.proname WHEN 'contexto_extra_enfileira' THEN 'deleted_at' ELSE 'status' END))) THEN
    RAISE EXCEPTION 'E2E_BACKGROUND_TRIGGER_BINDING_CHANGED';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='auth.users'::regclass
       AND tgfoid='public.handle_new_user()'::regprocedure AND tgenabled='O') THEN
    RAISE EXCEPTION 'E2E_REQUIRES_REAL_AUTH_PROFILE_TRIGGER';
  END IF;
  http_sequence:=pg_get_serial_sequence('net.http_request_queue','id')::regclass;
  IF http_sequence IS NULL THEN RAISE EXCEPTION 'E2E_HTTP_SEQUENCE_UNAVAILABLE'; END IF;
  EXECUTE format('SELECT jsonb_build_object(''last_value'',last_value,''is_called'',is_called) FROM %s',http_sequence) INTO http_state;
  SELECT COALESCE(jsonb_agg(jsonb_build_object('table_oid',t.tgrelid,'trigger_oid',t.oid,
    'function_oid',t.tgfoid,'name',t.tgname,'enabled',t.tgenabled) ORDER BY t.tgrelid,t.tgname),'[]'::jsonb)
  INTO hook_state FROM pg_trigger t WHERE NOT t.tgisinternal
    AND t.tgfoid='public.notify_ops_sync()'::regprocedure
    AND t.tgrelid IN ('public.profiles'::regclass,'public.projects'::regclass,'public.tasks'::regclass);
  SELECT jsonb_agg(jsonb_build_object('id',s.id,'name',s.name,'description',s.description,
    'created_at',s.created_at,'updated_at',s.updated_at) ORDER BY s.id)
    INTO vault_state FROM vault.secrets AS s;
  CREATE TABLE aceleriq_ci_replay.e2e_seed_guard(
    id boolean PRIMARY KEY DEFAULT true CHECK(id), run_id uuid NOT NULL,
    hook_state jsonb NOT NULL, http_sequence oid NOT NULL, http_state jsonb NOT NULL, vault_state jsonb NOT NULL,
    restored boolean NOT NULL DEFAULT false, seeded boolean NOT NULL DEFAULT false,
    business_state jsonb
  );
  REVOKE ALL ON aceleriq_ci_replay.e2e_seed_guard FROM PUBLIC,anon,authenticated,service_role;
  INSERT INTO aceleriq_ci_replay.e2e_seed_guard(run_id,hook_state,http_sequence,http_state,vault_state)
    VALUES('__RUN_ID__',hook_state,http_sequence,http_state,vault_state);
  FOR item IN SELECT * FROM jsonb_to_recordset(hook_state)
    AS h(table_oid oid,trigger_oid oid,function_oid oid,name text,enabled text) LOOP
    EXECUTE format('ALTER TABLE %s DISABLE TRIGGER %I',item.table_oid::regclass,item.name);
  END LOOP;
END
$ci$;
