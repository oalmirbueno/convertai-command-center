// Somente funções em memória. Lê textos versionados sem executar arquivos de migração.
import assert from 'node:assert/strict';
//   PGLITE_DIR=<pasta com node_modules/@electric-sql/pglite> node supabase/testes/carrossel_interno_dispensado_runner.mjs
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { readFileSync } from 'node:fs';
const requireTest=createRequire(resolve(process.env.PGLITE_DIR||'work/bolso-db-test','package.json'));
const { PGlite }=requireTest('@electric-sql/pglite');
const db=new PGlite();

const m124643=readFileSync('supabase/migrations/20261208124643_approval_waiver_carousel.sql','utf8');
const tag=(t)=>{const m=m124643.match(new RegExp(`\\$${t}\\$([\\s\\S]*?)\\$${t}\\$`));if(!m)throw new Error('texto '+t+' não encontrado');return m[1];};
const patch=m124643.split('_novo constant text :=')[1].split('_norm_esperado')[0];
const fragment=[...patch.matchAll(/E'((?:''|[^'])*)'/g)].map(m=>m[1].replaceAll("''","'").replaceAll('\\n','\n')).join('');
assert.match(fragment,/08\/12\/2026/);
const base=readFileSync('supabase/migrations/20261204143219_agenda_respeita_aprovacao_dispensada.sql','utf8');
const root=base.match(/CREATE OR REPLACE FUNCTION public\.editorial_file_is_publishable\([\s\S]*?\$\$;/)[0];
const media=tag('esperado').replace('            OR child.locked_at IS NULL\n',fragment), dispensa=tag('esperado_dispensa'), editavel=tag('esperado_editavel');
const attrs="LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''";

await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA social_private;
CREATE TABLE social_private.autopublish_function_backups(id bigserial PRIMARY KEY,
  function_signature text, prosrc_md5 text, functiondef text, reason text, created_at timestamptz DEFAULT now());
CREATE TABLE public.profiles(id uuid PRIMARY KEY, deleted_at timestamptz, modo_aprovacao_do_cliente text);
CREATE TABLE public.files(id uuid PRIMARY KEY, parent_file_id uuid, client_id uuid, project_id uuid,
  archived_at timestamptz, status text, agency_approval_status text, approval_status text,
  visibility text, requires_approval boolean, client_decided_at timestamptz, client_decided_by uuid,
  locked_at timestamptz, sha256 text, version int, mime_type text, extension text, file_name text,
  file_url text, storage_path text, file_type text);
CREATE TABLE public.editorial_publications(id uuid PRIMARY KEY, file_id uuid);
CREATE FUNCTION public.editorial_publication_record_client_approval_waiver() RETURNS trigger
  LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END $$;
CREATE TRIGGER editorial_publication_client_approval_waiver_trg BEFORE INSERT ON public.editorial_publications
  FOR EACH ROW EXECUTE FUNCTION public.editorial_publication_record_client_approval_waiver();
CREATE FUNCTION public.file_is_editable(_file_id uuid) RETURNS boolean ${attrs} AS $b$${editavel}$b$;
CREATE FUNCTION public.editorial_file_client_approval_waived(_file_id uuid,_client_id uuid,_project_id uuid)
  RETURNS boolean ${attrs} AS $b$${dispensa}$b$;
${root}
CREATE FUNCTION public.editorial_file_is_publishable_media(_file_id uuid,_client_id uuid,_project_id uuid)
  RETURNS boolean ${attrs} AS $b$${media}$b$;
`);

const [seed,checks]=readFileSync('supabase/testes/carrossel_interno_dispensado_cenarios.sql','utf8').split('SELECT n, teste, ok');
await db.exec(seed);
const snapshot=async()=> (await db.query('select * from files order by id')).rows;
const before=await snapshot();
const eligibility=async()=> (await db.query("select pub from t order by id limit 2")).rows.map(x=>x.pub);
assert.deepEqual(await eligibility(),[true,false]);
await db.exec(readFileSync('docs/preview/20261216_carrossel_interno_dispensado.sql','utf8'));
assert.deepEqual(await eligibility(),[true,true]);
assert.deepEqual(await snapshot(),before);
// Forward-only: reaplicar a proposta tem de recusar sem mudar nada.
try { await db.exec(readFileSync('docs/preview/20261216_carrossel_interno_dispensado.sql','utf8')); console.error('FAIL reaplicação aceita'); process.exitCode=1; }
catch(e) { await db.exec('ROLLBACK').catch(()=>{}); console.log(/já aplicada/.test(e.message)?'OK reaplicação recusada':'FAIL '+e.message); if(!/já aplicada/.test(e.message))process.exitCode=1; }

try {
  const results=await db.exec('SELECT n, teste, ok'+checks);
  const rows=results.flatMap(r=>r.rows||[]).filter(r=>'ok' in r && 'teste' in r);
  for(const r of rows) console.log(r.ok?'OK':'FAIL',r.n,r.teste);
  console.log(`${rows.filter(r=>r.ok).length}/${rows.length} passed`);
  if(!rows.length||rows.some(r=>!r.ok))process.exitCode=1;
} catch(e) { console.error('Test error',e.message,e.where,e.position);process.exitCode=1; }
for (const [id,change] of [['001',"agency_approval_status='pending'"],['001',"client_decided_at=now()"],['001',"client_id='b0000000-0000-0000-0000-000000000001'"],['002',"agency_approval_status='pending'"],['002',"sha256=null"],['022',"locked_at=now()"],['022',"client_decided_at=now()"],['022',"project_id=gen_random_uuid()"]]) {
  await db.exec('begin');
  await db.exec("update files set "+change+" where right(id::text,3)='"+id+"'");
  assert.equal((await eligibility())[id==='001'?0:1],false,change);
  await db.exec('rollback');
}
const {rows:[backup]}=await db.query('select functiondef from social_private.autopublish_function_backups');
await db.exec(backup.functiondef);
assert.deepEqual(await eligibility(),[true,false]);
console.log('8 controles negativos, dados intactos e reversão OK');
await db.close();
