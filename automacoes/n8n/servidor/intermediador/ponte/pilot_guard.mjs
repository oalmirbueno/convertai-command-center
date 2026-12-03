import {createHash,timingSafeEqual,randomUUID} from 'node:crypto';
import {mkdirSync,existsSync,readFileSync,openSync,writeSync,fsyncSync,closeSync,lstatSync} from 'node:fs';
import {join} from 'node:path';
const OWNER = new Set(['554198848435@s.whatsapp.net','20714727989466@lid']);
const SENDER='554197483429@s.whatsapp.net';
// 26/10/2026 (decisao do dono): alem do dono, texto simples via POST /send so para os 9 grupos
// de clientes confirmados (group-ritual-policy.json, output_enabled). Lista fechada em arquivo
// root:mercurio-token 0640; o nome do grupo e conferido ao vivo antes de cada envio.
const ALLOWED_GROUPS_FILE='/etc/mercurio-pilot/allowed-groups.json';
const ALLOWED_GROUP_COUNT=15;
const GROUP_TEXT_MAX=4096;
function forwarded(v) {if(!v||typeof v!=='object')return false;if(v.isForwarded===true||Number(v.forwardingScore)>0)return true;return Object.values(v).some(forwarded);}
function pin(id) {if(typeof id!=='string')return false;const [local,domain,...extra]=id.split('@');return !extra.length&&domain==='s.whatsapp.net'&&local.split(':')[0]==='554197483429'&&local.split(':').length<=2;}
export function loadAllowedGroups(file=ALLOWED_GROUPS_FILE){
 const groups=new Map();
 if(!existsSync(file))return groups;
 try{
  const data=JSON.parse(readFileSync(file,'utf8'));
  const list=Array.isArray(data?.groups)?data.groups:[];
  if(data?.schemaVersion!==1||list.length!==ALLOWED_GROUP_COUNT)throw Error('allowed groups: expected schemaVersion 1 and exactly '+ALLOWED_GROUP_COUNT+' groups');
  for(const g of list){
   const id=String(g?.chat_id||''),name=String(g?.group_name||'');
   if(!/^\d{10,30}@g\.us$/.test(id)||!name.trim()||groups.has(id))throw Error('allowed groups: invalid or duplicated entry');
   groups.set(id,{name,clientId:String(g?.client_id||'')});
  }
 }catch(e){console.error(JSON.stringify({event:'allowed_groups_rejected',reason:String(e?.message||e).slice(0,200)}));return new Map();}
 return groups;
}
const GROUP_MENTION_MAX=6;
const MENTION_JID=/^(\d{10,16})@s\.whatsapp\.net$/;
// Mencao em grupo: lista de 1 a 6 numeros (a pessoa do assunto ou todos do cliente), cada um escrito como @numero no texto.
export function assertGroupMentions(mentions,text){
 if(!Array.isArray(mentions)||!mentions.length||mentions.length>GROUP_MENTION_MAX||new Set(mentions).size!==mentions.length)throw Error('guard: group mention not allowed');
 for(const m of mentions){const n=MENTION_JID.exec(String(m||''));if(!n||!String(text||'').includes('@'+n[1]))throw Error('guard: group mention not allowed');}
}
const digits=(v)=>String(v||'').split('@')[0].split(':')[0].replace(/\D/g,'');
// Cada mencionado precisa estar no grupo agora (numero do participante, por id, jid ou phoneNumber).
// Em grupo com LID (o normal hoje) a mencao vai pelo id do participante: troca o @telefone do texto pelo @lid.
export function resolveGroupMentions(meta,payload){
 const byPhone=new Map();
 for(const p of meta?.participants||[]){
  const phone=[p?.id,p?.jid,p?.phoneNumber,p?.pn].find((k)=>String(k||'').endsWith('@s.whatsapp.net'));
  if(!phone)continue;
  const id=String(p?.id||'');
  byPhone.set(digits(phone),id.endsWith('@lid')||id.endsWith('@s.whatsapp.net')?digits(id)+'@'+id.split('@')[1]:digits(phone)+'@s.whatsapp.net');
 }
 let text=payload.text;const mentions=[];
 for(const m of payload.mentions){
  const phone=digits(m),target=byPhone.get(phone);
  if(!target)throw Error('guard: mentioned person not in group');
  const local=digits(target);
  if(local!==phone)text=text.split('@'+phone).join('@'+local);
  mentions.push(local+'@'+target.split('@')[1]);
 }
 return {text,mentions};
}
// 03/12/2026 (pedido do dono: "pode enviar foto se o cliente pedir"): uma imagem por vez no grupo liberado, so de arquivo que o
// intermediador (root) gravou na pasta propria: nome fixo <uuid>.jpg|png|webp, dono root, sem link, ate 5 MB, com os bytes
// de imagem de verdade. Nada de video, audio, documento, mencao ou caminho livre.
export const GROUP_PHOTO_DIR='/var/lib/mercurio-group-photos';
const GROUP_PHOTO_NAME=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$/;
const GROUP_PHOTO_MAX=5*1024*1024,GROUP_CAPTION_MAX=300;
const isImage=(b,ext)=>ext==='jpg'?b[0]===0xff&&b[1]===0xd8&&b[2]===0xff:ext==='png'?b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])):b.subarray(0,4).toString('latin1')==='RIFF'&&b.subarray(8,12).toString('latin1')==='WEBP';
export function assertGroupPhoto(body,{dir=GROUP_PHOTO_DIR,owner=0}={}){
 const keys=Object.keys(body||{}).sort().join(',');
 if(keys!=='caption,chatId,filePath,mediaType'||body.mediaType!=='image')throw Error('guard: group photo fields');
 if(typeof body.caption!=='string'||!body.caption.trim()||body.caption.length>GROUP_CAPTION_MAX)throw Error('guard: group photo caption');
 const path=String(body.filePath||''),name=path.slice(dir.length+1),m=GROUP_PHOTO_NAME.exec(name);
 if(path!==dir+'/'+name||!m)throw Error('guard: group photo path');
 const s=lstatSync(path);
 if(!s.isFile()||s.uid!==owner||(s.mode&0o022)||s.size<100||s.size>GROUP_PHOTO_MAX)throw Error('guard: group photo file');
 if(!isImage(readFileSync(path),m[1]))throw Error('guard: group photo bytes');
}
export class PilotGuard {
 constructor({token,stateDir,allowedGroupsFile=ALLOWED_GROUPS_FILE}) {
  if(typeof token!=='string'||token.length<32||!stateDir)throw Error('Missing operator-provisioned credentials/state');
  this.digest=createHash('sha256').update('Bearer '+token).digest();this.stateDir=stateDir;this.started=Math.floor(Date.now()/1000);this.pending=new Map();this.seen=new Set();this.out=new Map();this.operations=[];
  this.groups=loadAllowedGroups(allowedGroupsFile);
  mkdirSync(stateDir,{recursive:true,mode:0o700});this.file=join(stateDir,'pilot-journal.jsonl');
  if(existsSync(this.file))for(const line of readFileSync(this.file,'utf8').split('\n').filter(Boolean))this.apply(JSON.parse(line));
 }
 authenticate(header){const d=createHash('sha256').update(typeof header==='string'?header:'').digest();return timingSafeEqual(d,this.digest);}
 assertSender(sock){if(!pin(sock?.user?.id))throw Error('live sender pin mismatch; expected '+SENDER);}
 assertDestination(id){if(!OWNER.has(id))throw Error('owner-only destination denied');}
 isAllowedGroup(id){return typeof id==='string'&&this.groups.has(id);}
 // Grupo liberado so recebe texto simples: sem midia, edicao, enquete ou citacao.
 // 25/11/2026 (intermediador, pedido do dono): mencao de ate 6 pessoas, so com o @numero escrito no texto
 // (nada de mencao escondida) e so de quem participa daquele grupo na hora do envio (conferido em send()).
 assertGroupText(id,payload,options={}){
  if(!this.isAllowedGroup(id))throw Error('guard: destination denied');
  const keys=Object.keys(payload||{}).sort();
  if(Buffer.isBuffer(payload?.image)){
   const b=payload.image;
   if(!['caption,image','caption,image,mimetype'].includes(keys.join(','))||Object.keys(options||{}).length||typeof payload.caption!=='string'||!payload.caption.trim()||payload.caption.length>GROUP_CAPTION_MAX
    ||b.length<100||b.length>GROUP_PHOTO_MAX||!['jpg','png','webp'].some((x)=>isImage(b,x)))throw Error('guard: group photo denied');
   return;
  }
  const okKeys=(keys.length===1&&keys[0]==='text')||(keys.length===2&&keys[0]==='mentions'&&keys[1]==='text');
  if(!okKeys||typeof payload.text!=='string'||!payload.text.trim()||payload.text.length>GROUP_TEXT_MAX)throw Error('guard: group accepts plain text only');
  if(options&&Object.keys(options).length)throw Error('guard: group accepts plain text only');
  if(keys.length===2)assertGroupMentions(payload.mentions,payload.text);
 }
 async assertGroupName(sock,id,timeout=15000){
  let timer;
  try{
   const meta=await Promise.race([sock.groupMetadata(id),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('timeout')),timeout);})]);
   if(String(meta?.subject||'')!==this.groups.get(id).name)throw Error('guard: group name mismatch');
   return meta;
  }catch(e){if(String(e?.message||'').startsWith('guard:'))throw e;throw Error('guard: group name check failed');}
  finally{clearTimeout(timer);}
 }
 record(e){const fd=openSync(this.file,'a',0o600);try{writeSync(fd,JSON.stringify(e)+'\n');fsyncSync(fd);}finally{closeSync(fd);}this.apply(e);}
 apply(e){if(e.kind==='in'){this.seen.add(e.id);this.pending.set(e.id,e.event);}if(e.kind==='ack')for(const id of e.ids)this.pending.delete(id);if(e.kind==='out'){this.operations.push(e);if(e.messageId)this.out.set(e.messageId,e);}if(e.kind==='receipt'){const old=this.out.get(e.messageId);if(old){const ranks={indeterminate:0,submitted:1,server_ack:2,delivered:3,read:4,played:5};this.out.set(e.messageId,{...old,status:(ranks[e.status]||0)>(ranks[old.status]||0)?e.status:old.status});}}}
 id(m){return m?.key?.id ? 'owner:'+m.key.id:null;}
 acceptInbound(m,type){return type==='notify'&&m?.key?.fromMe===false&&OWNER.has(m.key.remoteJid)&&(!m.key.participant||OWNER.has(m.key.participant))&&!!m.message&&Number(m.messageTimestamp)>=this.started&&!forwarded(m.message)&&!!this.id(m)&&!this.seen.has(this.id(m));}
 enqueue(m,event){const id=this.id(m);if(!id||this.seen.has(id))return false;this.record({kind:'in',id,event:{...event,inboxId:id}});return true;}
 peek(){return [...this.pending.values()].slice(0,100);}
 ack(ids){if(!Array.isArray(ids)||ids.length>100||ids.some(x=>typeof x!=='string'||!this.seen.has(x)))throw Error('invalid ack');this.record({kind:'ack',ids});}
 async send(sock,id,payload,timeout=60000,options={}){this.assertSender(sock);if(OWNER.has(id)){if(payload?.edit?.remoteJid)this.assertDestination(payload.edit.remoteJid);for(const mention of payload?.mentions||[])this.assertDestination(mention);}else{this.assertGroupText(id,payload,options);const meta=await this.assertGroupName(sock,id);if(payload.mentions)payload=resolveGroupMentions(meta,payload);}const op=randomUUID();this.record({kind:'out',op,chatId:id,status:'indeterminate',phase:'intent'});let timer;try{const sent=await Promise.race([sock.sendMessage(id,payload,options),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('send outcome indeterminate')),timeout);})]);const messageId=sent?.key?.id;if(!messageId)throw Error('send returned no message ID');this.record({kind:'out',op,chatId:id,messageId,status:'submitted'});return sent;}catch(e){this.record({kind:'out',op,chatId:id,status:'indeterminate',phase:'error'});throw e;}finally{clearTimeout(timer);}}
 receipt(key,update){const old=this.out.get(key?.id);if(!old||!(OWNER.has(key?.remoteJid)||this.isAllowedGroup(key?.remoteJid)))return;const status=({2:'server_ack',3:'delivered',4:'read',5:'played'})[update?.status]||'indeterminate';this.record({kind:'receipt',messageId:key.id,status,at:Date.now()});}
 status(id){return this.out.get(id)||{messageId:id,status:'indeterminate'};}
 middleware(getSocket){return (req,res,next)=>{if(!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress))return res.status(403).json({error:'loopback required'});if(!this.authenticate(req.headers.authorization))return res.status(401).json({error:'unauthorized'});if(req.path==='/read')return res.status(403).json({error:'read receipts disabled'});if(req.path.startsWith('/chat/')){try{this.assertDestination(decodeURIComponent(req.path.slice(6)));}catch{return res.status(403).json({error:'owner only'});}}if(req.method==='POST'&&!['/messages/ack'].includes(req.path)){try{this.assertSender(getSocket());const chatId=req.body?.chatId;if(req.path==='/send'&&this.isAllowedGroup(chatId)){if(req.body?.replyTo)throw Error('guard: group accepts plain text only');if((req.body?.mentions||[]).length)assertGroupMentions(req.body.mentions,req.body?.message);}else if(req.path==='/send-media'&&this.isAllowedGroup(chatId)){assertGroupPhoto(req.body);}else{this.assertDestination(chatId);for(const id of req.body?.mentions||[])this.assertDestination(id);}}catch(e){return res.status(403).json({error:e.message});}}next();};}
}
