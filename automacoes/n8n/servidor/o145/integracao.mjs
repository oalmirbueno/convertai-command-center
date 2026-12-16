import fs from 'node:fs';
import os from 'node:os';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {randomUUID} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
const db=new PGlite();
const tmp=fs.mkdtempSync(os.tmpdir()+'/prova145-');
process.env.LEITOR_DIR=tmp;
const L=await import('../leitor-grupos/leitor.mjs');
L.prepararPastas();
const cid=randomUUID(), grupo='123@g.us', grupos=new Map([[grupo,{client_id:cid,nome:'Teste'}]]);
await db.exec(`
create schema acq_n8n; create schema storage;
create table storage.objects(bucket_id text,name text,metadata jsonb);
create table public.files(id uuid primary key,client_id uuid,storage_bucket text,storage_path text,sha256 text,size_bytes bigint,archived_at timestamptz,status text default 'ready',folder text default 'materiais',visibility text default 'internal',requires_approval boolean default false);
create table acq_n8n.mensagens_entrada(id serial primary key,client_id uuid,papel text default 'cliente',tipo text,provedor text default 'teste',provider_message_id text unique,midia jsonb,media_hash text,descricao_midia text,midia_em timestamptz);
create function acq_n8n.midia_ler(text,text) returns jsonb language sql as $$select '{}'::jsonb$$;`);
for(const file of ['corrigida.sql','vinculo.sql']) await db.exec(fs.readFileSync(new URL(file,import.meta.url),'utf8'));
for(const [tipo,mime] of [['imagem','image/jpeg'],['video','video/mp4'],['documento','application/pdf']]){
 const id='TESTE'+tipo, file=randomUUID(), data=Buffer.from('fixture-'+tipo);
 const reg={id,tipo,mime,grupo,em:'2026-01-01T00:00:00Z'};
 const r=L.persistirMidia(reg,data,grupos);
 assert.ok(r.ok); assert.ok(L.persistirMidia(reg,data,grupos).ok);
 await db.query('insert into acq_n8n.mensagens_entrada(client_id,provider_message_id,tipo) values ($1,$2,$3)',[cid,id,tipo]);
 const link=async(f=file)=>(await db.query("select acq_n8n.midia_arquivo('teste',$1,$2) r",[id,f])).rows[0].r;
 const describe=async()=>db.query("select acq_n8n.midia_registrar('teste',$1,'texto completo',$2)",[id,JSON.stringify({hash:r.hash})]);
 if(tipo==='video')await describe();
 const child=spawn('python3',['-IB', 'ponte.py',tmp,id,file],{cwd:new URL('.',import.meta.url),stdio:['pipe','pipe','inherit']});
 const done=new Promise(resolve=>child.on('exit',resolve));
 let calls=0;
 for await(const s of createInterface({input:child.stdout})){
  const req=JSON.parse(s); calls++;
  assert.equal(req.id,id);assert.equal(req.file,file);
  if(calls===1){
   assert.deepEqual(fs.readFileSync(tmp+'/'+file),data);
   await db.query("insert into public.files(id,client_id,storage_bucket,storage_path,sha256,size_bytes) values ($1,$2,'b',$3,$4,$5)",[file,cid,file,r.hash,data.length]);
   assert.equal((await link()).ok,false);
   await db.query("insert into storage.objects values ('b',$1,$2)",[file,JSON.stringify({size:data.length+1})]);
   assert.equal((await link()).ok,false);
   await db.query('update storage.objects set metadata=$1 where name=$2',[JSON.stringify({size:data.length}),file]);
   await db.query('update public.files set client_id=$1 where id=$2',[randomUUID(),file]);
   assert.equal((await link()).ok,false);
   await db.query('update public.files set client_id=$1 where id=$2',[cid,file]);
   L.faxina(Date.now()+30*86400000);
   assert.deepEqual(fs.readFileSync(tmp+'/midia/'+r.arquivo),data);
  }
  const result=await link();
  assert.equal(result.arquivo_id,file);
  child.stdin.write(JSON.stringify(calls===1?{ok:false}:result)+'\n'); // perda da primeira resposta
 }
 assert.equal(await done,0);assert.equal(calls,2);
 await describe();assert.equal((await link(randomUUID())).ok,false);
 const row=(await db.query("select midia->>'arquivo_id' arquivo, descricao_midia from acq_n8n.mensagens_entrada where provider_message_id=$1",[id])).rows[0];
 assert.equal(row.arquivo,file);assert.equal(row.descricao_midia,'texto completo');
 console.log(tipo,'OK: falhas, reenvio só do vínculo, SHA, persistência e descrição');
}
for(const file of ['base.sql','base-vinculo.sql','corrigida.sql','vinculo.sql']) await db.exec(fs.readFileSync(new URL(file,import.meta.url),'utf8'));
assert.equal((await db.query("select count(*) n from acq_n8n.mensagens_entrada where midia->>'arquivo_id' is not null")).rows[0].n,3);
await db.close();
fs.rmSync(tmp,{recursive:true,force:true});
