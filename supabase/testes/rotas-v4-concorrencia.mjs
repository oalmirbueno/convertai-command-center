// PostgreSQL local, somente dados fictícios e socket privado.
import {execFileSync, execFile} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {promisify} from 'node:util';
import assert from 'node:assert/strict';
const dir=mkdtempSync('/tmp/rotas-v4-');
const env={PATH:process.env.PATH,LD_LIBRARY_PATH:process.env.LD_LIBRARY_PATH,LC_ALL:'C',PGHOST:dir,PGDATABASE:'postgres',PGUSER:'teste'};
const run=(cmd,args,input)=>execFileSync(cmd,args,{env,input,encoding:'utf8'});
const sql=async s=>(await promisify(execFile)('psql',['-XAtq','-v','ON_ERROR_STOP=1','-c',s],{env})).stdout.trim();
let running=false;
try {
 run('initdb',['-D',dir+'/data','--no-locale','-E','UTF8','-U','teste','-A','trust']);
 run('pg_ctl',['-D',dir+'/data','-l',dir+'/log','-o',"-k "+dir+" -c listen_addresses='' -c statement_timeout=10000",'-w','start']);
 running=true;
 await sql("create table commercial_leads(id serial primary key, company text,origin text,qualificacao jsonb default '{}'); insert into commercial_leads(company) select 'Legado '||i from generate_series(1,118) i");
 await sql(readFileSync('docs/comercial/v4-preflight.sql','utf8'));
 const insert="insert into commercial_leads(company, origin, qualificacao) values('Empresa','site','{\"rota_v4\":\"rotas-v4/1|origem=site|rota=growth.cobranca|jornada=recorrencia|vigencia=2026-12-14\",\"rota_v4_empresa\":\"empresa\",\"rota_v4_necessidade\":\"loja\"}')";
 const results=await Promise.allSettled([sql("begin;"+insert+";select pg_sleep(0.3);commit"),sql("begin;"+insert.replace('cobranca','improviso')+";select pg_sleep(0.3);commit")]);
 assert.equal(results.filter(x=>x.status==="fulfilled").length,1);
 assert.match(results.find(x=>x.status==="rejected").reason.stderr,/comercial_v4_identidade/);
 await sql(insert.replace('loja','captacao'));
 await assert.rejects(sql(insert.replace('Empresa','Legado 1 Ltda').replace(':"empresa"', ':"legado 1"')), /histórico anterior/);
 await assert.rejects(sql(insert.replace('loja',' ')),/incompleta/);
 await assert.rejects(sql("update commercial_leads set qualificacao='{}' where company='Empresa'"),/preservadas/);
 await assert.rejects(sql("update commercial_leads set qualificacao=(select qualificacao from commercial_leads where company='Empresa' limit 1) where id=1"),/preservadas/);
 assert.equal(await sql("select count(*) from commercial_leads where qualificacao='{}'"),"118");
 assert.equal(await sql("select count(*) from commercial_leads where company='Empresa'"),"2");
 console.log("Disputa: 1 de 2. Outra necessidade aceita. 118 legados intactos. Identidade vazia, reatribuição e perda de origem recusadas.");
} finally {
 if(running)run('pg_ctl',['-D',dir+'/data','-m','fast','-w','stop']);
 rmSync(dir,{recursive:true,force:true});
}
