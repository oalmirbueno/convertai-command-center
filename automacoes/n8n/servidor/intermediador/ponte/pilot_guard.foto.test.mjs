import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {PilotGuard,assertGroupPhoto} from './pilot_guard.mjs';
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'foto-'));const owner=process.getuid();const id='11111111-1111-4111-8111-111111111111';
const jpg=Buffer.concat([Buffer.from([0xff,0xd8,0xff,0xe0]),Buffer.alloc(500)]);
const p=path.join(dir,id+'.jpg');fs.writeFileSync(p,jpg,{mode:0o640});
const ok={chatId:'120363000000000001@g.us',filePath:p,mediaType:'image',caption:'Essa aqui'};
test('foto certa passa',()=>assertGroupPhoto(ok,{dir,owner}));
for(const [n,x] of [['video',{mediaType:'video'}],['sem legenda',{caption:''}],['legenda longa',{caption:'x'.repeat(301)}],['outro caminho',{filePath:'/etc/passwd'}],['sobe pasta',{filePath:dir+'/../x/'+id+'.jpg'}],['mencao',{mentions:['x']}],['fileName',{fileName:'a.pdf'}]])
 test('recusa '+n,()=>assert.throws(()=>assertGroupPhoto({...ok,...x},{dir,owner}),/guard/));
test('recusa link, dono errado e bytes que nao sao imagem',()=>{
 const l='22222222-2222-4222-8222-222222222222.jpg';fs.symlinkSync(p,path.join(dir,l));assert.throws(()=>assertGroupPhoto({...ok,filePath:path.join(dir,l)},{dir,owner}),/file/);
 assert.throws(()=>assertGroupPhoto(ok,{dir,owner:owner+1}),/file/);
 const t='33333333-3333-4333-8333-333333333333.jpg';fs.writeFileSync(path.join(dir,t),'a'.repeat(500),{mode:0o640});assert.throws(()=>assertGroupPhoto({...ok,filePath:path.join(dir,t)},{dir,owner}),/bytes/);
});
const G='120363000000000001@g.us';const gf=path.join(dir,'g.json');const groups=[G,...Array.from({length:14},(_,i)=>`1203630000000000${i+10}@g.us`)].map((c,i)=>({chat_id:c,group_name:'Grupo '+i,client_id:'c'}));
fs.writeFileSync(gf,JSON.stringify({schemaVersion:1,groups}));
const pilot=new PilotGuard({token:'x'.repeat(40),stateDir:path.join(dir,'st'),allowedGroupsFile:gf});
const sock=(subject='Grupo 0')=>({user:{id:'554197483429@s.whatsapp.net'},sent:[],groupMetadata:async()=>({subject,participants:[]}),async sendMessage(i,c){this.sent.push(c);return {key:{id:'M'}};}});
test('send: foto sai no grupo certo; nome trocado, grupo de fora, video e documento nao',async()=>{
 const s=sock();await pilot.send(s,G,{image:jpg,caption:'Essa aqui',mimetype:'image/jpeg'});assert.equal(s.sent.length,1);
 await assert.rejects(pilot.send(sock('Outro'),G,{image:jpg,caption:'x'}),/name mismatch/);
 await assert.rejects(pilot.send(sock(),'120363999999999999@g.us',{image:jpg,caption:'x'}),/denied/);
 for(const c of [{video:jpg,caption:'x'},{document:jpg,caption:'x'},{image:jpg},{image:Buffer.from('a'.repeat(300)),caption:'x'},{image:jpg,caption:'x',mentions:['1@s.whatsapp.net']}])await assert.rejects(pilot.send(sock(),G,c),/guard/);
});
test('texto simples continua igual',async()=>{const s=sock();await pilot.send(s,G,{text:'oi'});assert.equal(s.sent.length,1);});
const mw=(path_,body)=>new Promise((ok2)=>{const res={status(c){this.c=c;return this;},json(b){ok2([this.c,b]);}};pilot.middleware(()=>sock())({socket:{remoteAddress:'127.0.0.1'},headers:{authorization:'Bearer '+'x'.repeat(40)},path:path_,method:'POST',body},res,()=>ok2([200]));});
test('rota: outras midias e edicao no grupo seguem barradas',async()=>{for(const r of ['/send-voice','/send-poll','/edit','/send-reference'])assert.equal((await mw(r,{...ok}))[0],403);assert.equal((await mw('/send-media',{...ok,mediaType:'document'}))[0],403);});
