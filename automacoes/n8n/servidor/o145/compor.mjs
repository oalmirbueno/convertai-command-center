// Prévia local. Nunca envia nada. Não grava exportações em disco sem destino explícito.
import {gerarTodos} from '../../build/gerar.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const gerado=gerarTodos().map(w=>w.json()).find(w=>w.connections['Consultar destino?']);
const [origem,saida]=process.argv.slice(2);
const atual=JSON.parse(fs.readFileSync(origem,'utf8'));
const antes=structuredClone(atual);
const node=(w,name)=>w.nodes.find(n=>n.name===name);
const validar='Conferir mídia', ler='Ler mensagem', ex='Mensagem registrada?';
assert.equal(atual.nodes.length,15);
assert.equal(atual.connections[ler].main[0][0].node,'Montar pedido de visão');
assert.equal(atual.connections[ex].main[0][0].node,'Descrever (OpenRouter)');
assert.match(node(atual,'Confirmar mídia').parameters.responseBody,/JSON.stringify\(\$json.r\)/);
assert.match(node(atual,'Fechar descrição').parameters.jsCode,/p.modo === 'arquivo'/);
const fonte=node(gerado,validar).parameters.jsCode;
const bloco=fonte.slice(fonte.indexOf('  if (c.consulta_material)'),fonte.indexOf('  if (c.arquivo)'));
assert.ok(bloco.includes('consulta_invalida'));
const p=node(atual,validar).parameters;
assert.equal(p.jsCode.split('  if (c.arquivo)').length,2);
p.jsCode=p.jsCode.replace('  if (c.arquivo)',bloco+'  if (c.arquivo)');
for(const nome of ['Consultar destino?','Validar destino','Somente vínculo?']){
 const novo=node(gerado,nome);
 assert.ok(!node(atual,nome) && !atual.nodes.some(n=>n.id===novo.id));
 atual.nodes.push(novo);
 atual.connections[nome]=gerado.connections[nome];
}
for(const nome of [ler,ex])atual.connections[nome]=gerado.connections[nome];
for(const n of antes.nodes)if(n.name!==validar)assert.deepEqual(node(atual,n.name),n);
for(const v of Object.values(atual.connections))for(const e of v.main.flat())assert.ok(node(atual,e.node));
assert.equal(atual.connections['Somente vínculo?'].main[0][0].node,'Fechar descrição');
const destino=node(atual,'Validar destino').parameters.jsCode;
assert.ok(destino.includes('m.guardar === true'));
const executar=new Function('$','$input',destino);
for(const [cliente,guardar,esperado] of [['A',true,true],['B',true,false],['A',false,false]]){
 const fluxo=()=>({first:()=>({json:{pedido:{client_id:'A'}}})});
 const dados={first:()=>({json:{m:{existe:true,guardar,client_id:cliente}}})};
 assert.equal(executar(fluxo,dados)[0].json.r.ok,esperado);
}
console.log('Composição local OK. Modelos, credenciais e fechamento preservados. Sem publicação.');
if(saida) fs.writeFileSync(saida,JSON.stringify({name:atual.name,nodes:atual.nodes,connections:atual.connections,settings:atual.settings}),{mode:0o600,flag:'wx'});
