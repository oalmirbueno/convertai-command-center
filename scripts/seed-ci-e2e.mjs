import { createClient } from '@supabase/supabase-js';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFile, writeFile, mkdir, access, readdir } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';

const root=fileURLToPath(new URL('../',import.meta.url));
const fixturePath=path.join(root,'e2e/.auth/ci-fixture.json');
const realizedSqlPath=path.join(root,'docs/preview/2026-12-16-realizado-da-publicacao.sql');
const migrationsDir=path.join(root,'supabase/migrations');
const authOrigin='http://127.0.0.1:54321';
const appOrigin='http://127.0.0.1:4173';
const keys=['admin','assignedStaff','unassignedStaff','clientA','clientB'];
const roles={admin:'admin',assignedStaff:'design',unassignedStaff:'design',clientA:'client',clientB:'client'};
const literal=value=>"'"+String(value).replaceAll("'","''")+"'";
const uuidPattern=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

// Published report of clientA. clicks is "not measured" (null) and engagement
// is a measured zero written as 0.0; reach is the second, nonzero indicator.
export const REPORT_TITLE='Campanha de teste';
export const REPORT_METRICS_JSON='{"clicks":null,"engagement":0.0,"reach":1250}';
const REPORT_SUMMARY='Relatório sintético do portal: cliques sem medição, engajamento medido em zero e alcance medido.';
// Only write the seed may perform through the API, as the real synthetic admin.
const reportWritePath='/rest/v1/reports';
export const EDITORIAL_TITLE='CI E2E Realizado automático';

// Every trigger on a table the editorial/report fixtures write, reviewed
// against supabase/migrations (see README). Exact set, all enabled ('O').
// The fixtures only INSERT; UPDATE/DELETE/TRUNCATE-only guards stay bound.
export const REVIEWED_FIXTURE_TRIGGERS=[
  ['public.reports','reports_secure_guard_trg','public.reports_secure_guard'],
  ['public.reports','central_review_report_version','app_private.central_review_report_version'],
  ['public.reports','reports_sem_texto_interno_trg','public.reports_sem_texto_interno'],
  ['public.files','files_secure_guard_trg','public.files_secure_guard'],
  ['public.files','files_contract_signed_event_trg','public.files_contract_signed_event'],
  ['public.files','movimento_atualiza_dossie','public.movimento_atualiza_dossie'],
  ['public.files','trg_files_updated_at','public.update_updated_at_column'],
  ['public.external_accounts','external_accounts_guard_trg','public.external_accounts_guard'],
  ['public.project_external_accounts','project_external_accounts_guard_trg','public.project_external_accounts_guard'],
  ['public.project_external_accounts','project_external_accounts_audit_trg','social_private.log_project_account_routing_event'],
  ['public.editorial_posts','editorial_posts_sync_lock_insert_trg','public.editorial_lock_task_sync_trigger'],
  ['public.editorial_posts','editorial_posts_sync_lock_update_trg','public.editorial_lock_task_sync_trigger'],
  ['public.editorial_posts','editorial_posts_guard_trg','public.editorial_posts_guard'],
  ['public.editorial_posts','editorial_posts_sync_task_trg','public.editorial_sync_task_from_post_trigger'],
  ['public.editorial_posts','editorial_post_delivery_type_guard_trg','public.editorial_post_delivery_type_guard'],
  ['public.editorial_publications','editorial_publications_sync_lock_insert_trg','public.editorial_lock_task_sync_trigger'],
  ['public.editorial_publications','editorial_publications_sync_lock_update_trg','public.editorial_lock_task_sync_trigger'],
  ['public.editorial_publications','editorial_publications_guard_trg','public.editorial_publications_guard'],
  ['public.editorial_publications','editorial_publications_sync_task_trg','public.editorial_sync_task_from_publication_trigger'],
  ['public.editorial_publications','editorial_publication_client_approval_waiver_trg','public.editorial_publication_record_client_approval_waiver'],
  ['public.editorial_publications','mesa_avisos_da_publicacao_trg','public.mesa_avisos_da_publicacao'],
  ['public.editorial_publications','autopublish_publication_transition_trg','social_private.autopublish_publication_transition'],
  ['public.editorial_events','editorial_events_no_update_delete','public.editorial_events_immutable'],
  ['public.editorial_events','editorial_events_no_truncate','public.editorial_events_immutable'],
  ['public.editorial_events','editorial_events_scope_guard_trg','public.editorial_events_scope_guard'],
  ['public.editorial_events','movimento_atualiza_dossie','public.movimento_atualiza_dossie'],
  ['social_private.autopublish_job_events','autopublish_history_immutable_trg','social_private.autopublish_history_immutable'],
];
export const FIXTURE_TABLES=['public.reports','public.files','public.external_accounts','public.project_external_accounts',
  'public.editorial_posts','public.editorial_publications','public.editorial_events',
  'social_private.autopublish_jobs','social_private.autopublish_job_events'];

const businessStateSql=`jsonb_build_object(
  'projects',(SELECT jsonb_agg(to_jsonb(p) ORDER BY id) FROM public.projects p),
  'tasks',(SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM public.tasks t),
  'roles',(SELECT jsonb_agg(jsonb_build_object('user_id',user_id,'role',role) ORDER BY user_id,role) FROM public.user_roles),
  'assignments',(SELECT jsonb_agg(jsonb_build_object('user_id',user_id,'client_id',client_id) ORDER BY user_id,client_id) FROM public.team_client_assignments),
  'reports',(SELECT jsonb_agg(to_jsonb(r) ORDER BY id) FROM public.reports r),
  'files',(SELECT jsonb_agg(to_jsonb(f) ORDER BY id) FROM public.files f),
  'external_accounts',(SELECT jsonb_agg(to_jsonb(a) ORDER BY id) FROM public.external_accounts a),
  'project_external_accounts',(SELECT jsonb_agg(to_jsonb(l) ORDER BY id) FROM public.project_external_accounts l),
  'social_account_events',(SELECT jsonb_agg(to_jsonb(s) ORDER BY id) FROM public.social_account_events s),
  'editorial_posts',(SELECT jsonb_agg(to_jsonb(ep) ORDER BY id) FROM public.editorial_posts ep),
  'editorial_publications',(SELECT jsonb_agg(to_jsonb(pub) ORDER BY id) FROM public.editorial_publications pub),
  'editorial_events',(SELECT jsonb_agg(to_jsonb(ev) ORDER BY id) FROM public.editorial_events ev),
  'autopublish_jobs',(SELECT jsonb_agg(to_jsonb(j) ORDER BY publication_id) FROM social_private.autopublish_jobs j),
  'autopublish_job_events',(SELECT jsonb_agg(to_jsonb(je) ORDER BY id) FROM social_private.autopublish_job_events je),
  'autopublish_enabled',(SELECT jsonb_agg(enabled) FROM social_private.autopublish_settings),
  'dossie_fila',(SELECT jsonb_agg(to_jsonb(q) ORDER BY client_id) FROM app_private.dossie_fila q),
  'realized_function',(SELECT jsonb_build_object('src_md5',md5(p.prosrc),'volatile',p.provolatile,'secdef',p.prosecdef,
      'config',p.proconfig,'acl',p.proacl::text,'owner',p.proowner::regrole::text)
    FROM pg_proc p WHERE p.oid=to_regprocedure('public.editorial_publication_realized(uuid)')))`;

// The exact synthetic rows; anything more, less or pending fails closed.
const syntheticRowsSql=(reports)=>`(SELECT count(*) FROM public.reports)<>${reports}
    OR (SELECT count(*) FROM public.files)<>1 OR (SELECT count(*) FROM public.external_accounts)<>1
    OR (SELECT count(*) FROM public.project_external_accounts)<>1 OR (SELECT count(*) FROM public.social_account_events)<>1
    OR (SELECT count(*) FROM public.editorial_posts)<>1 OR (SELECT count(*) FROM public.editorial_publications)<>1
    OR (SELECT count(*) FROM public.editorial_events)<>1 OR EXISTS(SELECT 1 FROM public.editorial_post_internal)
    OR EXISTS(SELECT 1 FROM public.editorial_publication_internal)
    OR (SELECT count(*) FROM social_private.autopublish_jobs)<>1
    OR EXISTS(SELECT 1 FROM social_private.autopublish_jobs WHERE stage<>'done' OR NOT publish_dispatched OR cancelled_at IS NOT NULL)
    OR (SELECT count(*) FROM social_private.autopublish_job_events)<>1
    OR EXISTS(SELECT 1 FROM social_private.autopublish_settings WHERE enabled)
    OR (SELECT count(*) FROM app_private.dossie_fila)>1
    OR to_regprocedure('public.editorial_publication_realized(uuid)') IS NULL`;

const verifySql=`DO $ci$ DECLARE g record; actual jsonb; BEGIN
  IF session_user<>'postgres' OR current_database()<>'postgres'
    OR to_regclass('aceleriq_ci_replay.e2e_seed_guard') IS NULL
    OR to_regclass('aceleriq_ci_replay.background_job_attestation') IS NULL THEN
    RAISE EXCEPTION 'E2E_VERIFY_REQUIRES_SYNTHETIC_SEED';
  END IF;
  SELECT * INTO STRICT g FROM aceleriq_ci_replay.e2e_seed_guard;
  IF EXISTS(SELECT 1 FROM cron.job WHERE active)
    OR (SELECT metadata_hash FROM aceleriq_ci_replay.background_job_attestation) IS DISTINCT FROM (
      SELECT md5(COALESCE(jsonb_agg(to_jsonb(j)-'active' ORDER BY j.jobid),'[]'::jsonb)::text) FROM cron.job AS j) THEN
    RAISE EXCEPTION 'E2E_BACKGROUND_JOB_STATE_CHANGED';
  END IF;
  EXECUTE format('SELECT jsonb_build_object(''last_value'',last_value,''is_called'',is_called) FROM %s',g.http_sequence::regclass) INTO actual;
  IF NOT g.restored OR NOT g.seeded OR actual IS DISTINCT FROM g.http_state
    OR EXISTS(SELECT 1 FROM net.http_request_queue)
    OR g.vault_state IS DISTINCT FROM (
      SELECT jsonb_agg(jsonb_build_object('id',s.id,'name',s.name,'description',s.description,
        'created_at',s.created_at,'updated_at',s.updated_at) ORDER BY s.id) FROM vault.secrets AS s)
    OR EXISTS(SELECT 1 FROM public.render_nuvem WHERE ligada OR url_acordar IS NOT NULL)
    OR EXISTS(SELECT 1 FROM jsonb_to_recordset(g.hook_state) h(trigger_oid oid,enabled text)
      LEFT JOIN pg_trigger t ON t.oid=h.trigger_oid WHERE t.oid IS NULL OR t.tgenabled::text<>h.enabled) THEN
    RAISE EXCEPTION 'E2E_HTTP_OR_HOOK_POSTCONDITION_FAILED' USING DETAIL =
      'E2E_POSTCONDITION_FLAGS: '||jsonb_build_object(
        'hooks_restored',g.restored,'seeded',g.seeded,
        'http_sequence_changed',actual IS DISTINCT FROM g.http_state,
        'http_queue_count',(SELECT count(*) FROM net.http_request_queue),
        'vault_metadata_changed',g.vault_state IS DISTINCT FROM (
          SELECT jsonb_agg(jsonb_build_object('id',s.id,'name',s.name,'description',s.description,
            'created_at',s.created_at,'updated_at',s.updated_at) ORDER BY s.id) FROM vault.secrets AS s),
        'render_connected_count',(SELECT count(*) FROM public.render_nuvem WHERE ligada OR url_acordar IS NOT NULL),
        'hook_mismatch_count',(SELECT count(*) FROM jsonb_to_recordset(g.hook_state) h(trigger_oid oid,enabled text)
          LEFT JOIN pg_trigger t ON t.oid=h.trigger_oid WHERE t.oid IS NULL OR t.tgenabled::text<>h.enabled)
      )::text;
  END IF;
  IF g.business_state IS DISTINCT FROM ${businessStateSql}
    OR (SELECT count(*) FROM auth.users)<>5 OR (SELECT count(*) FROM public.profiles)<>5
    OR ${syntheticRowsSql(1)}
    OR EXISTS(SELECT 1 FROM public.operator_runs) OR EXISTS(SELECT 1 FROM public.operator_task_links)
    OR EXISTS(SELECT 1 FROM public.operator_approvals) OR EXISTS(SELECT 1 FROM public.operator_participations)
    OR EXISTS(SELECT 1 FROM public.assignment_proposals) OR EXISTS(SELECT 1 FROM public.operator_deliveries) THEN
    RAISE EXCEPTION 'E2E_BUSINESS_DATA_OR_QUEUE_CHANGED';
  END IF;
END $ci$;`;

export function validateEnvironment(env) {
  assert(env.CI==='true' && env.GITHUB_ACTIONS==='true','E2E seed requires GitHub CI.');
  assert(!env.ACELERIQ_E2E_SUPABASE_URL || env.ACELERIQ_E2E_SUPABASE_URL===authOrigin,'E2E seed refuses noncanonical Supabase endpoints.');
  assert(!env.PGHOST || env.PGHOST==='127.0.0.1','E2E seed requires literal loopback PGHOST.');
  assert(!env.PGHOSTADDR || env.PGHOSTADDR==='127.0.0.1','E2E seed refuses alternate PGHOSTADDR.');
  assert(!env.PGPORT || env.PGPORT==='54322','E2E seed requires CI port 54322.');
  assert(!env.PGUSER || env.PGUSER==='postgres','E2E seed requires local postgres owner.');
  assert(!env.PGDATABASE || env.PGDATABASE==='postgres','E2E seed requires the local CI database.');
}
export function validateRequest(input) {
  const url=new URL(typeof input==='string'||input instanceof URL?input:input.url);
  assert(url.origin===authOrigin && !url.username && !url.password,'E2E seed blocked a nonlocal HTTP endpoint.');
  assert(url.pathname.startsWith('/auth/v1/'),'E2E seed only calls the local Auth API.');
  return url;
}
/** The single data write allowed through the API: POST of the published report, no query, no redirect. */
export function validateReportWrite(input,method) {
  const url=new URL(input);
  assert(url.origin===authOrigin && !url.username && !url.password,'E2E seed blocked a nonlocal report write.');
  assert(url.pathname===reportWritePath && !url.search && !url.hash,'E2E seed only writes the synthetic report row.');
  assert(method==='POST','E2E seed report write must be a single POST.');
  return url;
}
/** Only this closed scalar contract may leave psql stderr; never print its raw details or SQL. */
export function postconditionDiagnostic(stderr) {
  if(typeof stderr!=='string'||!stderr.includes('E2E_HTTP_OR_HOOK_POSTCONDITION_FAILED'))return null;
  const match=stderr.match(/^DETAIL:\s+E2E_POSTCONDITION_FLAGS:\s*(\{[^\r\n]*\})\s*$/m);
  if(!match||match[1].length>1024)return null;
  let flags;
  try {flags=JSON.parse(match[1]);} catch {return null;}
  const booleans=['hooks_restored','seeded','http_sequence_changed','vault_metadata_changed'];
  const counts=['http_queue_count','render_connected_count','hook_mismatch_count'];
  if(!flags||typeof flags!=='object'||Array.isArray(flags)
    ||JSON.stringify(Object.keys(flags).sort())!==JSON.stringify([...booleans,...counts].sort())
    ||booleans.some(key=>typeof flags[key]!=='boolean')
    ||counts.some(key=>!Number.isSafeInteger(flags[key])||flags[key]<0))return null;
  return Object.fromEntries([...booleans,...counts].map(key=>[key,flags[key]]));
}
/** Read-only preview function from docs/preview, installed only in this disposable database. */
export function realizedFunctionSql(source) {
  const sql=String(source).replace(/^\s*--.*$/gm,'').trim();
  assert.equal((sql.match(/CREATE\s+(OR\s+REPLACE\s+)?FUNCTION/gi)||[]).length,1,'Realized preview must define one function.');
  assert(sql.includes('CREATE OR REPLACE FUNCTION public.editorial_publication_realized(_publication_id uuid)'));
  assert(/\nSTABLE\n/.test(sql) && /\nSECURITY DEFINER\n/.test(sql) && sql.includes("SET search_path = ''"));
  assert(!/\b(INSERT|UPDATE|DELETE|TRUNCATE|ALTER|DROP|COPY|http|net\.|request\.jwt|delivery_mode|set_config)\b/i.test(sql),
    'Realized preview must stay read-only and never read the plan.');
  assert(!sql.includes('$ci$'));
  assert(sql.endsWith('REVOKE ALL ON FUNCTION public.editorial_publication_realized(uuid) FROM PUBLIC, anon;\n'
    +'GRANT EXECUTE ON FUNCTION public.editorial_publication_realized(uuid) TO authenticated;'));
  return sql;
}
function normalizeIdentifier(identifier) {
  const plain=identifier.replaceAll('"','').toLowerCase();
  return plain.includes('.')?plain:'public.'+plain;
}
/** Static review: every CREATE TRIGGER on a fixture table in the migrations is exactly the reviewed set. */
export function migrationTriggerBindings(sources) {
  const bindings=new Set();
  const pattern=/CREATE\s+(?:OR\s+REPLACE\s+)?(?:CONSTRAINT\s+)?TRIGGER\s+("?\w+"?)\s+(?:BEFORE|AFTER|INSTEAD\s+OF)\s[^;]*?\bON\s+((?:"?\w+"?\.)?"?\w+"?)[^;]*?EXECUTE\s+(?:FUNCTION|PROCEDURE)\s+((?:"?\w+"?\.)?"?\w+"?)\s*\(/gi;
  for(const source of sources) {
    const sql=source.replace(/--[^\n]*/g,'');
    for(const match of sql.matchAll(pattern)) {
      const table=normalizeIdentifier(match[2]);
      if(FIXTURE_TABLES.includes(table))bindings.add([table,match[1].replaceAll('"','').toLowerCase(),normalizeIdentifier(match[3])].join(' '));
    }
  }
  return bindings;
}
export function assertReviewedTriggers(bindings) {
  const expected=new Set(REVIEWED_FIXTURE_TRIGGERS.map(item=>item.join(' ')));
  for(const binding of bindings)assert(expected.has(binding),'E2E_UNREVIEWED_FIXTURE_TRIGGER_IN_MIGRATIONS: '+binding);
  for(const binding of expected)assert(bindings.has(binding),'E2E_REVIEWED_TRIGGER_MISSING_FROM_MIGRATIONS: '+binding);
}
async function readMigrations() {
  const names=(await readdir(migrationsDir)).filter(name=>name.endsWith('.sql')).sort();
  return Promise.all(names.map(name=>readFile(path.join(migrationsDir,name),'utf8')));
}
function databaseSql(source) {
  const env={...process.env,PGHOST:'127.0.0.1',PGHOSTADDR:'127.0.0.1',PGPORT:'54322',PGUSER:'postgres',PGDATABASE:'postgres',PGCONNECT_TIMEOUT:'5'};
  for(const key of ['PGSERVICE','PGSERVICEFILE','PGOPTIONS'])delete env[key];
  const result=spawnSync(process.env.PSQL_PATH||'psql',['-X','-q','-A','-t','-w','-v','ON_ERROR_STOP=1',
    '-h','127.0.0.1','-p','54322','-U','postgres','-d','postgres'],
    {input:"SET statement_timeout='30s'; SET search_path=public,pg_catalog;\n"+source,encoding:'utf8',env,windowsHide:true,timeout:40000});
  if(result.error)throw new Error('E2E local psql could not run: '+result.error.code);
  if(result.status!==0) {
    // SQL contains only synthetic IDs/data. Keep stderr private, except reviewed scalar diagnostics.
    const code=(result.stderr||'').match(/E2E_[A-Z_]+/)?.[0]||'E2E_LOCAL_SQL_FAILED';
    const diagnostic=code==='E2E_HTTP_OR_HOOK_POSTCONDITION_FAILED'?postconditionDiagnostic(result.stderr):null;
    if(diagnostic)console.error('CI E2E postcondition flags: '+JSON.stringify(diagnostic));
    throw new Error(code+'; no auth credentials or SQL bodies were logged.');
  }
  return (result.stdout||'').trim();
}
async function restore() {
  databaseSql(await readFile(path.join(root,'e2e/fixtures/seed-restore.sql'),'utf8'));
}
function validateFixture(fixture) {
  assert.deepEqual(Object.keys(fixture.users),keys);
  for(const key of keys) {
    const user=fixture.users[key];
    assert.match(user.id,uuidPattern);
    assert.equal(user.role,roles[key]);
    assert.match(user.email,/^ci-e2e\.[a-z]+\+[a-f0-9]+@example\.test$/);
    assert(user.password.length>=24);
  }
  assert.equal(fixture.supabaseUrl,authOrigin);
  assert.equal(fixture.appUrl,appOrigin);
  assert.match(fixture.runId,uuidPattern);
  for(const key of ['clientA','clientB']) {
    assert.match(fixture.projects[key].id,uuidPattern);
    assert.equal(fixture.projects[key].clientId,fixture.users[key].id);
    assert.match(fixture.tasks[key].id,uuidPattern);
    assert.equal(fixture.tasks[key].projectId,fixture.projects[key].id);
  }
  const auto=fixture.editorial.automatico;
  assert.deepEqual(Object.keys(auto),['clientId','postId','publicationId','title']);
  assert.equal(auto.clientId,fixture.users.clientA.id);
  assert.match(auto.postId,uuidPattern);
  assert.match(auto.publicationId,uuidPattern);
  assert.equal(auto.title,EDITORIAL_TITLE);
  const report=fixture.reports.clientA;
  assert.deepEqual(Object.keys(report),['id','clientId','projectId','title']);
  assert.match(report.id,uuidPattern);
  assert.equal(report.clientId,fixture.users.clientA.id);
  assert.equal(report.projectId,fixture.projects.clientA.id);
  assert.equal(report.title,REPORT_TITLE);
  const internal=fixture.internal;
  for(const key of ['fileId','accountId','externalPostId','permalink'])assert(typeof internal[key]==='string'&&internal[key]);
  assert.match(internal.fileId,uuidPattern);
  assert.match(internal.accountId,uuidPattern);
  assert.match(internal.externalPostId,/^ci-e2e-media-[a-f0-9]{12}$/);
  assert.match(internal.permalink,/^https:\/\/www\.instagram\.com\/p\/CIE2E[a-f0-9]{12}\/$/);
  assert.equal(new Set([fixture.runId,auto.postId,auto.publicationId,report.id,internal.fileId,internal.accountId,
    ...keys.map(key=>fixture.users[key].id),fixture.projects.clientA.id,fixture.projects.clientB.id]).size,13);
  assert(!/access_token|refresh_token|service_role_key|anon_key/.test(JSON.stringify(fixture)));
}
function reviewedTriggerGuardSql() {
  const expected=REVIEWED_FIXTURE_TRIGGERS.map(([table,name,fn])=>{
    const [ts,tn]=table.split('.'),[fs,fnName]=fn.split('.');
    return `(${literal(ts)},${literal(tn)},${literal(name)},${literal(fs)},${literal(fnName)})`;
  }).join(',\n      ');
  const tables=FIXTURE_TABLES.map(table=>`(${table.split('.').map(literal).join(',')})`).join(',');
  // Fail closed on any added, removed, rebound or disabled trigger. Nothing is disabled here.
  return `DO $ci$ BEGIN
    IF EXISTS(WITH expected(ts,tn,trg,fs,fn) AS (VALUES
      ${expected}),
    actual AS (SELECT n.nspname::text ts,c.relname::text tn,t.tgname::text trg,pn.nspname::text fs,p.proname::text fn,t.tgenabled::text en
      FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace
      JOIN pg_proc p ON p.oid=t.tgfoid JOIN pg_namespace pn ON pn.oid=p.pronamespace
      WHERE NOT t.tgisinternal AND (n.nspname::text,c.relname::text) IN (${tables}))
    SELECT 1 FROM ((SELECT ts,tn,trg,fs,fn FROM actual EXCEPT SELECT * FROM expected)
      UNION ALL (SELECT * FROM expected EXCEPT SELECT ts,tn,trg,fs,fn FROM actual)
      UNION ALL (SELECT ts,tn,trg,fs,fn FROM actual WHERE en<>'O')) AS drift) THEN
      RAISE EXCEPTION 'E2E_UNREVIEWED_FIXTURE_TRIGGER';
    END IF;
  END $ci$;`;
}
const realizedContractSql=`DO $ci$ BEGIN
    IF NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure('public.editorial_publication_realized(uuid)')
      AND p.provolatile='s' AND p.prosecdef AND p.proconfig=ARRAY['search_path=""']::text[]
      AND NOT has_function_privilege('anon',p.oid,'EXECUTE') AND has_function_privilege('authenticated',p.oid,'EXECUTE')) THEN
      RAISE EXCEPTION 'E2E_REALIZED_FUNCTION_CONTRACT';
    END IF;
  END $ci$;`;
function seedDataSql(fixture,realizedSql) {
  validateFixture(fixture);
  const ids=keys.map(key=>literal(fixture.users[key].id)+'::uuid').join(',');
  const parts=['BEGIN;'];
  parts.push(`DO $ci$ BEGIN
    IF NOT EXISTS(SELECT 1 FROM aceleriq_ci_replay.e2e_seed_guard WHERE run_id=${literal(fixture.runId)}::uuid AND NOT restored AND NOT seeded)
      OR (SELECT count(*) FROM auth.users)<>5 OR (SELECT count(*) FROM public.profiles WHERE id IN (${ids}))<>5
      OR EXISTS(SELECT 1 FROM public.user_roles) THEN
      RAISE EXCEPTION 'E2E_REAL_AUTH_PROFILE_CREATION_MISMATCH';
    END IF;
  END $ci$;`);
  for(const key of keys) {
    const user=fixture.users[key];
    // Signup only creates a member profile. Enroll the five synthetic actors
    // explicitly, without changing the real Auth trigger or pre-existing roles.
    parts.push(`INSERT INTO public.user_roles(user_id,role) VALUES(${literal(user.id)}::uuid,${literal(user.role)}::public.app_role);`);
    parts.push(`UPDATE public.profiles SET onboarding_done=true,plan_status='active',plan_renewal_date='2099-01-01',services_config='{}'::jsonb WHERE id=${literal(user.id)}::uuid;`);
  }
  for(const key of ['clientA','clientB']) {
    const project=fixture.projects[key],task=fixture.tasks[key];
    parts.push(`UPDATE public.profiles SET services_config='{"social":true}'::jsonb WHERE id=${literal(project.clientId)}::uuid;`);
    parts.push(`INSERT INTO public.projects(id,client_id,name,project_type,status,progress,start_date,deadline,billing_mode,created_by)
      VALUES(${literal(project.id)}::uuid,${literal(project.clientId)}::uuid,${literal(project.name)},'social_media','active',0,current_date,current_date+30,'included',${literal(fixture.users.admin.id)}::uuid);`);
    parts.push(`INSERT INTO public.tasks(id,project_id,title,status,priority,source,workstream,delivery_type,assigned_to,due_date)
      VALUES(${literal(task.id)}::uuid,${literal(project.id)}::uuid,${literal(task.title)},'backlog','medium','portal','design','static',
      ${key==='clientA'?literal(fixture.users.assignedStaff.id)+'::uuid':'NULL'},current_date+7);`);
  }
  parts.push(`INSERT INTO public.team_client_assignments(user_id,client_id,created_by) VALUES(${literal(fixture.users.assignedStaff.id)}::uuid,${literal(fixture.users.clientA.id)}::uuid,${literal(fixture.users.admin.id)}::uuid);`);
  parts.push(`DO $ci$ BEGIN
    IF (SELECT count(*) FROM public.user_roles WHERE user_id IN (${ids}))<>5
      OR (SELECT count(*) FROM public.projects)<>2 OR (SELECT count(*) FROM public.tasks)<>2
      OR (SELECT count(*) FROM public.team_client_assignments)<>1 THEN
      RAISE EXCEPTION 'E2E_SYNTHETIC_RELATIONS_MISMATCH';
    END IF;
  END $ci$;`);

  // Realizado Automático (case 101 of docs/preview/2026-12-16-ensaio-realizado.mjs):
  // published from 'scheduled' with link and external id, one done worker job of
  // the same client whose media_id is that id, and publish_dispatched in the
  // job's generation. Insert-only through every reviewed guard; nothing is
  // dispatched: no request id, kill switch off, scheduled jobs paused.
  const auto=fixture.editorial.automatico,internal=fixture.internal;
  const clientA=literal(fixture.users.clientA.id)+'::uuid',projectA=literal(fixture.projects.clientA.id)+'::uuid';
  const post=literal(auto.postId)+'::uuid',publication=literal(auto.publicationId)+'::uuid';
  const file=literal(internal.fileId)+'::uuid',account=literal(internal.accountId)+'::uuid';
  const storagePath=fixture.users.clientA.id+'/ci-e2e/'+internal.fileId+'.png';
  parts.push(reviewedTriggerGuardSql());
  parts.push(`DO $ci$ BEGIN
    IF EXISTS(SELECT 1 FROM public.reports) OR EXISTS(SELECT 1 FROM public.files)
      OR EXISTS(SELECT 1 FROM public.external_accounts) OR EXISTS(SELECT 1 FROM public.project_external_accounts)
      OR EXISTS(SELECT 1 FROM public.social_account_events) OR EXISTS(SELECT 1 FROM public.editorial_posts)
      OR EXISTS(SELECT 1 FROM public.editorial_publications) OR EXISTS(SELECT 1 FROM public.editorial_events)
      OR EXISTS(SELECT 1 FROM social_private.autopublish_jobs) OR EXISTS(SELECT 1 FROM social_private.autopublish_job_events)
      OR EXISTS(SELECT 1 FROM app_private.dossie_fila)
      OR NOT EXISTS(SELECT 1 FROM social_private.autopublish_settings) OR EXISTS(SELECT 1 FROM social_private.autopublish_settings WHERE enabled)
      OR EXISTS(SELECT 1 FROM net.http_request_queue) OR EXISTS(SELECT 1 FROM cron.job WHERE active)
      OR (to_regprocedure('public.editorial_publication_realized(uuid)') IS NULL)<>${realizedSql?'true':'false'} THEN
      RAISE EXCEPTION 'E2E_EDITORIAL_PRECONDITION_FAILED';
    END IF;
  END $ci$;`);
  if(realizedSql)parts.push(realizedSql);
  parts.push(realizedContractSql);
  parts.push(`INSERT INTO public.files(id,project_id,client_id,uploaded_by,file_name,file_url,file_type,mime_type,extension,storage_bucket,storage_path,status)
    VALUES(${file},${projectA},${clientA},${literal(fixture.users.admin.id)}::uuid,'ci-e2e-realizado.png',${literal('files://'+storagePath)},
    'image','image/png','png','files',${literal(storagePath)},'ready');`);
  parts.push(`INSERT INTO public.external_accounts(id,client_id,platform,display_name,handle,status)
    VALUES(${account},${clientA},'instagram','CI E2E Instagram clientA','ci_e2e_clienta','active');`);
  parts.push(`INSERT INTO public.project_external_accounts(project_id,client_id,external_account_id) VALUES(${projectA},${clientA},${account});`);
  parts.push(`INSERT INTO public.editorial_posts(id,client_id,project_id,primary_file_id,title,content_type,production_status,default_caption)
    VALUES(${post},${clientA},${projectA},${file},${literal(auto.title)},'static','ready','Legenda sintética de teste.');`);
  parts.push(`INSERT INTO public.editorial_publications(id,post_id,client_id,project_id,external_account_id,file_id,platform,caption,
      scheduled_at,status,published_at,permalink,external_post_id,delivery_mode)
    VALUES(${publication},${post},${clientA},${projectA},${account},${file},'instagram','Legenda sintética de teste.',
      now()-interval '2 hours','published',now()-interval '110 minutes',${literal(internal.permalink)},${literal(internal.externalPostId)},'automatic');`);
  parts.push(`INSERT INTO public.editorial_events(client_id,post_id,publication_id,actor_id,event_type,from_status,to_status,metadata)
    VALUES(${clientA},${post},${publication},NULL,'publication_published','scheduled','published',
      jsonb_build_object('permalink',${literal(internal.permalink)}::text));`);
  parts.push(`INSERT INTO social_private.autopublish_jobs(publication_id,client_id,stage,attempts,media_id,permalink,generation,publish_dispatched)
    VALUES(${publication},${clientA},'done',1,${literal(internal.externalPostId)},${literal(internal.permalink)},1,true);`);
  parts.push(`INSERT INTO social_private.autopublish_job_events(publication_id,client_id,generation,event,stage)
    VALUES(${publication},${clientA},1,'publish_dispatched','publish');`);
  parts.push(`DO $ci$ BEGIN
    IF ${syntheticRowsSql(0)}
      OR NOT EXISTS(SELECT 1 FROM app_private.dossie_fila WHERE client_id=${clientA})
      OR NOT EXISTS(SELECT 1 FROM public.editorial_publications p
        JOIN public.editorial_events e ON e.publication_id=p.id AND e.event_type='publication_published'
        JOIN social_private.autopublish_jobs j ON j.publication_id=p.id
        JOIN social_private.autopublish_job_events d ON d.publication_id=p.id AND d.event='publish_dispatched'
        WHERE p.id=${publication} AND p.client_id=${clientA} AND p.status='published'
          AND btrim(p.permalink)<>'' AND btrim(p.external_post_id)<>''
          AND e.client_id=p.client_id AND e.from_status='scheduled' AND e.to_status='published'
          AND btrim(e.metadata->>'permalink')=btrim(p.permalink)
          AND j.client_id=p.client_id AND j.stage='done' AND btrim(j.media_id)=btrim(p.external_post_id)
          AND d.client_id=p.client_id AND d.generation=j.generation) THEN
      RAISE EXCEPTION 'E2E_REALIZADO_AUTOMATICO_FIXTURE_MISMATCH';
    END IF;
  END $ci$; COMMIT;`);
  return parts.join('\n');
}
/** After the real admin publishes the report: exact rows, then freeze the full snapshot. */
function finalizeSql(fixture) {
  validateFixture(fixture);
  const report=fixture.reports.clientA;
  return `BEGIN;
  DO $ci$ BEGIN
    IF NOT EXISTS(SELECT 1 FROM aceleriq_ci_replay.e2e_seed_guard WHERE run_id=${literal(fixture.runId)}::uuid AND NOT restored AND NOT seeded)
      OR ${syntheticRowsSql(1)}
      OR (SELECT count(*) FROM app_private.dossie_fila)<>1
      OR NOT EXISTS(SELECT 1 FROM public.reports r WHERE r.id=${literal(report.id)}::uuid
        AND r.client_id=${literal(report.clientId)}::uuid AND r.project_id=${literal(report.projectId)}::uuid
        AND r.created_by=${literal(fixture.users.admin.id)}::uuid AND r.status='published' AND r.title=${literal(REPORT_TITLE)}
        AND jsonb_typeof(r.metrics->'clicks')='null' AND (r.metrics->'engagement')::text='0.0'
        AND (r.metrics->'reach')::text='1250' AND r.metrics-ARRAY['clicks','engagement','reach']='{}'::jsonb) THEN
      RAISE EXCEPTION 'E2E_PUBLISHED_REPORT_MISMATCH';
    END IF;
  END $ci$;
  UPDATE aceleriq_ci_replay.e2e_seed_guard SET seeded=true,business_state=${businessStateSql}; COMMIT;`;
}
export function reportBody(fixture) {
  const report=fixture.reports.clientA,end=new Date(),start=new Date(end.getTime()-29*86400000);
  const body=JSON.stringify({id:report.id,project_id:report.projectId,client_id:report.clientId,title:REPORT_TITLE,
    period_start:start.toISOString().slice(0,10),period_end:end.toISOString().slice(0,10),
    summary:REPORT_SUMMARY,status:'published',created_by:fixture.users.admin.id,metrics:'__METRICS__'});
  // JSON.stringify would turn 0.0 into 0; keep the literal measured zero.
  return body.replace('"__METRICS__"',REPORT_METRICS_JSON);
}
function guardedAuthFetch(input,init) {
  validateRequest(input);
  return fetch(input,{...init,redirect:'error',signal:init?.signal||AbortSignal.timeout(15000)});
}
/** Real admin password login on local Auth, one guarded INSERT through RLS and every reports guard. */
async function publishReport(fixture) {
  const client=createClient(authOrigin,process.env.ACELERIQ_E2E_ANON_KEY,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},
    global:{fetch:guardedAuthFetch}});
  const {data,error}=await client.auth.signInWithPassword({email:fixture.users.admin.email,password:fixture.users.admin.password});
  if(error||!data.session)throw new Error('E2E_ADMIN_LOGIN_FAILED; local Auth returned status '+(error?.status||'unknown'));
  try {
    const url=authOrigin+reportWritePath;
    validateReportWrite(url,'POST');
    const response=await fetch(url,{method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),
      headers:{apikey:process.env.ACELERIQ_E2E_ANON_KEY,Authorization:'Bearer '+data.session.access_token,
        'Content-Type':'application/json',Prefer:'return=minimal'},body:reportBody(fixture)});
    if(response.status!==201)throw new Error('E2E_REPORT_PUBLISH_FAILED; local API returned status '+response.status);
  } finally {
    await client.auth.signOut().catch(()=>undefined);
  }
}
async function seed() {
  assert(process.env.ACELERIQ_E2E_SERVICE_ROLE_KEY,'E2E seed needs the ephemeral local service role key.');
  assert(process.env.ACELERIQ_E2E_ANON_KEY,'E2E tests need the ephemeral local anonymous key.');
  try {await access(fixturePath);throw new Error('E2E refuses to overwrite an existing credentials fixture.');}
  catch(error){if(error.code!=='ENOENT')throw error;}
  assertReviewedTriggers(migrationTriggerBindings(await readMigrations()));
  const realizedPreview=realizedFunctionSql(await readFile(realizedSqlPath,'utf8'));
  const runId=randomUUID();
  databaseSql((await readFile(path.join(root,'e2e/fixtures/seed-prepare.sql'),'utf8')).replaceAll('__RUN_ID__',runId));
  const fixture={version:1,runId,appUrl:appOrigin,supabaseUrl:authOrigin,users:{},projects:{},tasks:{}};
  try {
    const client=createClient(authOrigin,process.env.ACELERIQ_E2E_SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},
      global:{fetch:guardedAuthFetch}});
    for(const key of keys) {
      const email='ci-e2e.'+key.toLowerCase()+'+'+runId.replaceAll('-','').slice(0,12)+'@example.test';
      const password='CiOnly!'+randomBytes(24).toString('base64url');
      const fullName='CI E2E '+key;
      const {data,error}=await client.auth.admin.createUser({email,password,email_confirm:true,user_metadata:{full_name:fullName,company_name:'Synthetic CI '+key}});
      if(error||!data.user)throw new Error('E2E_CREATE_USER_FAILED: '+key+'; local Auth returned status '+(error?.status||'unknown'));
      fixture.users[key]={id:data.user.id,email,password,fullName,role:roles[key]};
    }
    for(const key of ['clientA','clientB']) {
      fixture.projects[key]={id:randomUUID(),clientId:fixture.users[key].id,name:'CI E2E Project '+key};
      fixture.tasks[key]={id:randomUUID(),projectId:fixture.projects[key].id,title:'CI E2E Schedule '+key};
    }
    const media=randomBytes(6).toString('hex');
    fixture.editorial={automatico:{clientId:fixture.users.clientA.id,postId:randomUUID(),publicationId:randomUUID(),title:EDITORIAL_TITLE}};
    fixture.reports={clientA:{id:randomUUID(),clientId:fixture.users.clientA.id,projectId:fixture.projects.clientA.id,title:REPORT_TITLE}};
    fixture.internal={fileId:randomUUID(),accountId:randomUUID(),externalPostId:'ci-e2e-media-'+media,
      permalink:'https://www.instagram.com/p/CIE2E'+media+'/'};
    // Install the preview only when the replayed schema does not already have it.
    const installRealized=databaseSql("SELECT to_regprocedure('public.editorial_publication_realized(uuid)') IS NULL;")==='t';
    databaseSql(seedDataSql(fixture,installRealized?realizedPreview:null));
    await publishReport(fixture);
    databaseSql(finalizeSql(fixture));
  } finally {await restore();}
  // Sequence inspection detects even a queued request already consumed by pg_net.
  databaseSql(verifySql);
  await mkdir(path.dirname(fixturePath),{recursive:true,mode:0o700});
  await writeFile(fixturePath,JSON.stringify(fixture,null,2),{flag:'wx',mode:0o600});
  console.log('CI E2E: five real Auth users, two projects, two tasks, one published report and one automatic published post created; hooks restored; zero outbound HTTP. Private synthetic fixture is ready.');
}
async function selfTest() {
  const valid={CI:'true',GITHUB_ACTIONS:'true'};
  validateEnvironment(valid);
  for(const patch of [{CI:'false'},{GITHUB_ACTIONS:'false'},{ACELERIQ_E2E_SUPABASE_URL:'https://remote.supabase.co'},
    {ACELERIQ_E2E_SUPABASE_URL:'http://127.0.0.1:54321/redirect'},{PGHOST:'localhost'},{PGHOSTADDR:'192.0.2.1'},
    {PGPORT:'5432'},{PGUSER:'service_role'},{PGDATABASE:'customer_database'}])assert.throws(()=>validateEnvironment({...valid,...patch}));
  validateRequest(authOrigin+'/auth/v1/admin/users');
  validateRequest(authOrigin+'/auth/v1/token?grant_type=password');
  for(const url of ['https://remote.supabase.co/auth/v1/admin/users','http://127.0.0.1:1234/auth/v1/admin/users',
    authOrigin+'/rest/v1/profiles',authOrigin+'/rest/v1/reports','http://user:pass@127.0.0.1:54321/auth/v1/admin/users','http://localhost:54321/auth/v1/admin/users'])assert.throws(()=>validateRequest(url));
  validateReportWrite(authOrigin+'/rest/v1/reports','POST');
  for(const [url,method] of [[authOrigin+'/rest/v1/reports','PATCH'],[authOrigin+'/rest/v1/reports','GET'],
    [authOrigin+'/rest/v1/reports?id=eq.1','POST'],[authOrigin+'/rest/v1/reports?on_conflict=id','POST'],[authOrigin+'/rest/v1/reports#x','POST'],
    [authOrigin+'/rest/v1/rpc/editorial_publication_realized','POST'],[authOrigin+'/rest/v1/editorial_publications','POST'],
    ['http://localhost:54321/rest/v1/reports','POST'],['https://remote.supabase.co/rest/v1/reports','POST'],
    ['http://user:pass@127.0.0.1:54321/rest/v1/reports','POST']])assert.throws(()=>validateReportWrite(url,method));
  const realized=realizedFunctionSql(await readFile(realizedSqlPath,'utf8'));
  for(const tamper of ['INSERT INTO public.x VALUES(1);','SELECT net.http_post(1);',"SELECT set_config('a','b',true);",
    'SELECT delivery_mode FROM public.editorial_publications;'])
    assert.throws(()=>realizedFunctionSql(realized.replace('REVOKE ALL ON FUNCTION',tamper+'\nREVOKE ALL ON FUNCTION')));
  assert.throws(()=>realizedFunctionSql(realized.replace('\nSTABLE\n','\nVOLATILE\n')));
  assert.throws(()=>realizedFunctionSql(realized.replace('FROM PUBLIC, anon;','FROM PUBLIC;')));
  const bindings=migrationTriggerBindings(await readMigrations());
  assertReviewedTriggers(bindings);
  assert.throws(()=>assertReviewedTriggers(new Set([...bindings,
    'public.editorial_publications unreviewed_trg public.notify_ops_sync'])));
  const fixture={runId:randomUUID(),supabaseUrl:authOrigin,appUrl:appOrigin,users:{},projects:{},tasks:{}};
  for(const key of keys)fixture.users[key]={id:randomUUID(),role:roles[key],email:'ci-e2e.'+key.toLowerCase()+'+0123456789ab@example.test',password:'CiOnly!SyntheticPasswordForSelfTest'};
  for(const key of ['clientA','clientB']) {fixture.projects[key]={id:randomUUID(),clientId:fixture.users[key].id,name:'Synthetic project'};fixture.tasks[key]={id:randomUUID(),projectId:fixture.projects[key].id,title:'Synthetic task'};}
  fixture.editorial={automatico:{clientId:fixture.users.clientA.id,postId:randomUUID(),publicationId:randomUUID(),title:EDITORIAL_TITLE}};
  fixture.reports={clientA:{id:randomUUID(),clientId:fixture.users.clientA.id,projectId:fixture.projects.clientA.id,title:REPORT_TITLE}};
  fixture.internal={fileId:randomUUID(),accountId:randomUUID(),externalPostId:'ci-e2e-media-0123456789ab',permalink:'https://www.instagram.com/p/CIE2E0123456789ab/'};
  for(const realizedSql of [realized,null]) {
    const sql=seedDataSql(fixture,realizedSql)+'\n'+finalizeSql(fixture);
    assert(!/\bDELETE\b|\bTRUNCATE\b|DISABLE TRIGGER|request.jwt|set_config|SET ROLE|session_replication_role|purge_in_progress/i.test(sql));
    assert(!sql.includes(fixture.users.admin.password));
    assert.equal((sql.match(/INSERT INTO public.user_roles/g)||[]).length,5);
    assert(!sql.includes('UPDATE public.user_roles'));
    assert(sql.includes('OR EXISTS(SELECT 1 FROM public.user_roles)'));
    assert(!/INSERT INTO public\.reports|UPDATE public\.(editorial|reports|files)|UPDATE social_private/i.test(sql));
    assert.equal((sql.match(/INSERT INTO social_private\.autopublish_jobs\(/g)||[]).length,1);
    assert(sql.includes("'done',1,"));
    assert(sql.includes('E2E_UNREVIEWED_FIXTURE_TRIGGER') && sql.includes('E2E_REALIZED_FUNCTION_CONTRACT'));
    assert.equal(sql.includes('CREATE OR REPLACE FUNCTION public.editorial_publication_realized'),Boolean(realizedSql));
    assert.equal((sql.match(/SET seeded=true/g)||[]).length,1);
    assert(sql.indexOf('SET seeded=true')>sql.indexOf('E2E_PUBLISHED_REPORT_MISMATCH'));
  }
  const body=reportBody(fixture);
  assert(body.includes('"metrics":{"clicks":null,"engagement":0.0,"reach":1250}'));
  assert(body.includes('"status":"published"') && body.includes('"title":"Campanha de teste"'));
  assert(!/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.test(JSON.parse(body).summary));
  assert(!body.includes(fixture.users.admin.password));
  assert.throws(()=>validateFixture({...fixture,supabaseUrl:'https://remote.supabase.co'}));
  assert.throws(()=>validateFixture({...fixture,editorial:{automatico:{...fixture.editorial.automatico,clientId:fixture.users.clientB.id}}}));
  assert.throws(()=>validateFixture({...fixture,reports:{clientA:{...fixture.reports.clientA,projectId:fixture.projects.clientB.id}}}));
  console.log('CI E2E seed self-test passed: CI, loopback, redirect, synthetic identity, single report write, reviewed triggers, read-only Realizado preview, no credential SQL and data-preserving role guards.');
}
async function main() {
  if(process.argv[2]==='--self-test'){await selfTest();return;}
  validateEnvironment(process.env);
  if(process.argv[2]==='--restore'){await restore();console.log('CI E2E hook restoration verified.');return;}
  if(process.argv[2]==='--verify'){databaseSql(verifySql);console.log('CI E2E data, queue, hook and zero outbound HTTP postconditions passed.');return;}
  assert(process.argv[2]==='--seed','Use --seed, --restore, --verify or --self-test.');
  await seed();
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))main().catch(error=>{console.error(error.message);process.exitCode=1;});
