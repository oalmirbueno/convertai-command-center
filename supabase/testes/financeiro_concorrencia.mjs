// Executar na raiz com Node 26 e binários do PostgreSQL 16 no PATH.
// Somente socket em diretório privado recém-criado. Sem rede e sem credenciais externas.
import { execFileSync, execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtempSync, rmSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import assert from 'node:assert/strict';
import { despacharCobranca } from '../functions/_shared/despacho-cobranca.ts';

const dir = mkdtempSync('/tmp/financeiro-');
const env = { PATH: process.env.PATH, LD_LIBRARY_PATH: process.env.LD_LIBRARY_PATH,
  LC_ALL: 'C', PGHOST: dir, PGDATABASE: 'postgres', PGUSER: 'teste' };
const run = (cmd,args,input) => execFileSync(cmd,args,{env,input,encoding:'utf8'});
const args = ['-XAtq','-v','ON_ERROR_STOP=1'];
const sql = async s => (await promisify(execFile)('psql',[...args,'-c',s],{env})).stdout.trim();
const mid = k => sql("select id from mensagem_automatica where chave='teste:cobranca:"+k+"'");
const rpc = async (id,t,op='hermes-teste') => JSON.parse(await sql(
  "set role service_role;select public.cobranca_despacho_v1('"+op+"','"+id+"',"+(t?"'"+t+"'":"null")+")"));
const login = `select set_config('request.jwt.claims','{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated"}',true);`;
const forgive = (id,amount) => "select public.financeiro_perdoar_titulo('cobranca','"+id+"',"+amount+",'PERDOAR','Ajuste fictício');";

async function disputa(k, alteracao, bloqueio, esperado) {
  const id = await mid(k);
  const admin = spawn('psql',args,{env,stdio:['pipe','pipe','inherit']});
  const step = stmt => new Promise((resolve,reject)=>{
    const fail = () => reject(Error('sessão encerrada'));
    admin.once('exit',fail);
    let buffer='';
    const onData = x => {
      buffer+=x;
      if(buffer.endsWith('pronto\n')){
        admin.off('exit',fail); admin.stdout.off('data',onData); resolve();
      }
    };
    admin.stdout.on('data',onData);
    admin.stdin.write(stmt+";select 'pronto';\n");
  });
  let reservas=0, autorizacoes=0, despachos=0;
  const conferir = async (id,t) => {
    const r=await rpc(id,t);
    if(r.ficha) reservas++;
    if(r.pode_enviar) autorizacoes++;
    return r;
  };
  const transporte = async ({chave}) => { assert.equal(chave,'cobranca:'+id); despachos++; };
  try {
    await step('begin;'+login+(bloqueio?"select id from mensagem_automatica where id='"+id+"' for update":alteracao));
    const dois=Promise.all([1,2].map(()=>despacharCobranca(id,conferir,transporte)));
    const alvo=bloqueio?2:1;
    for(let n=0;;n++){
      const travados=Number(await sql("select count(*) from pg_stat_activity where wait_event_type='Lock' and query like 'set role service_role;select public.cobranca_despacho_v1%'"));
      if(travados===alvo && (bloqueio||reservas===1)) break;
      assert(n<100,'disputa não observada'); await sleep(10);
    }
    await step((bloqueio?alteracao:'')+'commit');
    await dois;
    await despacharCobranca(id,conferir,transporte);
    console.log(k,{reservas,autorizacoes,despachos});
    assert.deepEqual([reservas,autorizacoes,despachos],[1,esperado,esperado]);
    if(!esperado) assert.equal(await sql("select cancelado_motivo from mensagem_automatica where id='"+id+"'"),'perdoado');
  } finally { admin.stdin.end(); }
}
let running=false;
try {
  run('initdb',['-D',dir+'/data','--no-locale','-E','UTF8','-U','teste','-A','trust']);
  run('pg_ctl',['-D',dir+'/data','-l',dir+'/log','-o',"-k "+dir+" -c listen_addresses='' -c statement_timeout=10000",'-w','start']);
  running=true;
  run('psql',args,run(process.execPath,['supabase/testes/financeiro_perdao_runner.mjs','--fixture-local']));
  await disputa('m11',forgive('b1100000-0000-4000-8000-000000000011',100),true,0);
  await disputa('m21',forgive('b2100000-0000-4000-8000-000000000021',80),false,0);
  await disputa('m31','',true,1);
  const id=await mid('m44');
  assert.equal(await sql("select public.mensagem_automatica_conferir_para_envio_por_agente('hermes-teste','"+id+"')->>'pode_enviar'"),'false');
  assert.equal(await sql("select has_function_privilege('authenticated','public.cobranca_despacho_v1(text,uuid,uuid)','execute')"),'f');
  const ficha=(await rpc(id,null)).ficha;
  assert(ficha);
  await sleep(30500); // expiração real da reserva, sem alterar o relógio do banco
  assert.equal((await rpc(id,ficha)).pode_enviar,false);
  let autorizacoes=0, despachos=0;
  const retomada=async (id,t)=>{
    if(!t){
      const r=await rpc(id,null);
      assert(r.ficha && ficha!==r.ficha);
      assert.equal((await rpc(id,ficha)).pode_enviar,false);
      return r;
    }
    const respostas=await Promise.all([rpc(id,t),rpc(id,t)]);
    autorizacoes=respostas.filter(r=>r.pode_enviar).length;
    assert.equal(autorizacoes,1);
    return respostas.find(r=>r.pode_enviar);
  };
  await despacharCobranca(id,retomada,async()=>{despachos++});
  assert.equal(despachos,1);
  assert.equal((await rpc(id,null)).ficha,undefined);
  console.log('retomada após 30s: ficha anterior recusada, 1 autorização em 2 consumos, 1 despacho simulado');
  let calls=0;
  const falha=async()=>{calls++;throw Error('aceite incerto')};
  const outro=await mid('m43');
  await assert.rejects(despacharCobranca(outro,rpc,falha),/aceite incerto/);
  assert.equal(await despacharCobranca(outro,rpc,falha),'retido');
  assert.equal(calls,1);
  console.log('aceite incerto: 1 tentativa simulada, 0 repetições');
} finally {
  if(running) run('pg_ctl',['-D',dir+'/data','-m','fast','-w','stop']);
  rmSync(dir,{recursive:true,force:true});
}
