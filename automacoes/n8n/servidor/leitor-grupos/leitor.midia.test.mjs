// node --test leitor.midia.test.mjs — original + manifesto sem depender da IA. Dados fictícios em pasta temporária; sem rede (fetch simulado).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';

const RAIZ = fs.mkdtempSync(path.join(os.tmpdir(), 'leitor-midia-'));
const SEGREDO = 'segredo-ficticio-nao-logar';
fs.writeFileSync(path.join(RAIZ, 'segredo'), SEGREDO, { mode: 0o600 });
process.env.LEITOR_DIR = path.join(RAIZ, 'dados');
process.env.LEITOR_WEBHOOK_MIDIA_URL = 'http://ficticio.invalid/webhook/acq12-midia';
process.env.LEITOR_WEBHOOK_SEGREDO_ARQUIVO = path.join(RAIZ, 'segredo');
const L = await import('./leitor.mjs');

const G = '120363000000000001@g.us';
const G2 = '120363000000000002@g.us';
const CID = '00000000-0000-4000-8000-000000000001';
const grupos = L.carregarGrupos(JSON.stringify({ groups: [
  { chat_id: G, group_name: 'Grupo Ficticio', client_id: CID },
  { chat_id: G2, group_name: 'Outro Ficticio', client_id: '00000000-0000-4000-8000-000000000002' }] }));
const D = process.env.LEITOR_DIR;
const midia = (n = '') => path.join(D, 'midia', n);
const fila = (n = '') => path.join(D, 'fila-midia', n);
const sha = (b) => createHash('sha256').update(b).digest('hex');
const ler = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const modo = (p) => fs.statSync(p).mode & 0o777;
const reg = (id, extra = {}) => ({ id, grupo: G, tipo: 'imagem', mime: 'image/jpeg', em: '2026-12-16T12:00:00.000Z', nome: 'Pessoa Ficticia', texto: 'legenda ficticia', ...extra });
const CAMPOS = ['mensagem_id', 'arquivo', 'tipo', 'mime', 'nome', 'bytes', 'hash', 'client_id', 'cliente', 'project_id', 'quando', 'de', 'legenda', 'descricao'];

// Logs capturados para conferir que o segredo nunca aparece.
const logs = [];
const escreverOriginal = process.stdout.write.bind(process.stdout);
process.stdout.write = (s, ...r) => { if (String(s).startsWith('{"em"')) { logs.push(String(s)); return true; } return escreverOriginal(s, ...r); };

let respostas = [];
const chamadas = [];
globalThis.fetch = async (url, op) => {
  chamadas.push({ url, op });
  const r = respostas.shift() || { status: 503 };
  if (r.erro) throw Object.assign(new Error('falha'), { name: r.erro });
  return { ok: r.status >= 200 && r.status < 300, status: r.status, json: async () => r.corpo || {} };
};
const limparFila = () => { for (const n of fs.readdirSync(fila())) fs.unlinkSync(fila(n)); };
function enfileirar(id, dados, extra = {}) {
  const r = L.persistirMidia(reg(id), dados, grupos);
  const item = { mensagem_id: id, grupo: G, client_id: CID, tipo: 'imagem', mime: 'image/jpeg', nome: null, hash: r.hash, bytes: dados.length, segundos: 0, arquivo: r.arquivo, quadros: [], transcricao: null, tentativas: 0, ...extra };
  L.porNaFilaMidia(item);
  return { r, item };
}

L.prepararPastas();
test.beforeEach(() => { respostas = []; chamadas.length = 0; limparFila(); });

test('manifesto nasce logo após gravar o original: campos do bloco guardar, modo 640, client_id da lista', () => {
  const dados = Buffer.from('imagem-ficticia-1');
  const r = L.persistirMidia(reg('MSG001'), dados, grupos);
  assert.equal(r.ok, true); assert.equal(r.criado, true);
  assert.equal(r.arquivo, sha(dados) + '.jpg');
  const m = ler(midia('MSG001.json'));
  assert.deepEqual(Object.keys(m), CAMPOS);
  assert.deepEqual([m.client_id, m.hash, m.bytes, m.quando, m.de, m.legenda, m.descricao, m.cliente], [CID, sha(dados), dados.length, '2026-12-16T12:00:00.000Z', 'Pessoa Ficticia', 'legenda ficticia', null, 'Grupo Ficticio']);
  assert.equal(modo(midia('MSG001.json')), 0o640);
  assert.equal(modo(midia(r.arquivo)), 0o640);
  assert.ok(!fs.readdirSync(midia()).some((n) => n.startsWith('.tmp-')), 'sem temporário largado');
  // Duplicata: mesma mensagem e bytes = ok, nada reescrito.
  const antes = fs.statSync(midia('MSG001.json')).mtimeMs;
  const d = L.persistirMidia(reg('MSG001'), dados, grupos);
  assert.deepEqual([d.ok, d.duplicado], [true, true]);
  assert.equal(fs.statSync(midia('MSG001.json')).mtimeMs, antes);
});

test('grupo desconhecido, id inseguro e client_id inválido: nada é gravado', () => {
  const dados = Buffer.from('imagem-ficticia-desconhecida');
  assert.equal(L.persistirMidia(reg('MSG002', { grupo: '120363999999999999@g.us' }), dados, grupos).motivo, 'grupo_desconhecido');
  assert.equal(L.persistirMidia(reg('../x'), dados, grupos).motivo, 'id_inseguro');
  const ruins = L.carregarGrupos(JSON.stringify([{ chat_id: G, client_id: '../../etc' }]));
  assert.equal(L.persistirMidia(reg('MSG002'), dados, ruins).motivo, 'client_id_invalido');
  assert.equal(fs.existsSync(midia(sha(dados) + '.jpg')), false);
  assert.equal(fs.existsSync(midia('MSG002.json')), false);
});

test('conflito: manifesto existente diferente não é sobrescrito; original com outro conteúdo é recusado', () => {
  fs.writeFileSync(midia('MSG003.json'), JSON.stringify({ mensagem_id: 'MSG003', hash: 'f'.repeat(64), arquivo: 'f'.repeat(64) + '.jpg', client_id: CID }));
  const r = L.persistirMidia(reg('MSG003'), Buffer.from('imagem-ficticia-3'), grupos);
  assert.deepEqual([r.ok, r.motivo], [false, 'manifesto_conflito']);
  assert.equal(ler(midia('MSG003.json')).hash, 'f'.repeat(64));
  const dados = Buffer.from('imagem-ficticia-4');
  fs.writeFileSync(midia(sha(dados) + '.jpg'), 'outro conteudo');
  assert.equal(L.persistirMidia(reg('MSG004'), dados, grupos).motivo, 'original_conflito');
  assert.equal(fs.existsSync(midia('MSG004.json')), false);
});

test('symlink no lugar do original ou do manifesto é recusado', () => {
  const dados = Buffer.from('imagem-ficticia-5');
  fs.symlinkSync(path.join(RAIZ, 'segredo'), midia(sha(dados) + '.jpg'));
  assert.equal(L.persistirMidia(reg('MSG005'), dados, grupos).motivo, 'original_nao_regular');
  const dados6 = Buffer.from('imagem-ficticia-6');
  fs.symlinkSync(path.join(RAIZ, 'segredo'), midia('MSG006.json'));
  assert.equal(L.persistirMidia(reg('MSG006'), dados6, grupos).motivo, 'manifesto_conflito');
  assert.equal(fs.readFileSync(path.join(RAIZ, 'segredo'), 'utf8'), SEGREDO);
});

test('503 adia só o item (espera crescente com teto), não apaga original nem manifesto, e não trava o próximo', async () => {
  const a = enfileirar('MSG010', Buffer.from('imagem-ficticia-10'));
  const b = enfileirar('MSG011', Buffer.from('imagem-ficticia-11'));
  respostas = [{ status: 503 }, { status: 200, corpo: { ok: true, guardar: true, descricao: 'descricao ficticia' } }];
  const agora = Date.parse('2026-12-16T13:00:00Z');
  await L.entregarFilaMidia(grupos, agora);
  assert.equal(chamadas.length, 2, 'o segundo item foi tentado mesmo com o primeiro em 503');
  assert.equal(chamadas[0].op.headers['x-acq-segredo'], SEGREDO);
  const pend = fs.readdirSync(fila()).filter((n) => n.endsWith('.json'));
  assert.equal(pend.length, 1);
  const it = ler(fila(pend[0]));
  assert.deepEqual([it.mensagem_id, it.tentativas, it.proximo_em], ['MSG010', 1, agora + 30000]);
  assert.ok(fs.existsSync(midia(a.r.arquivo)) && fs.existsSync(midia('MSG010.json')));
  // Sucesso do segundo: descrição em descricoes/, manifesto intacto (IA não sobrescreve).
  assert.equal(ler(path.join(D, 'descricoes', 'MSG011.json')).descricao, 'descricao ficticia');
  assert.equal(ler(midia('MSG011.json')).descricao, null);
  assert.ok(fs.existsSync(midia(b.r.arquivo)));
  // Antes do prazo não tenta de novo.
  await L.entregarFilaMidia(grupos, agora + 1000);
  assert.equal(chamadas.length, 2);
  assert.equal(L.proximaEspera(1), 30000);
  assert.equal(L.proximaEspera(2), 60000);
  assert.equal(L.proximaEspera(500), 6 * 3600 * 1000);
});

test('retry: muitas falhas (inclusive 400, 409 e rede) nunca descartam; depois entrega', async () => {
  const a = enfileirar('MSG020', Buffer.from('imagem-ficticia-20'));
  let t = Date.parse('2026-12-16T14:00:00Z');
  const seq = [400, 409, 503, 'rede'];
  for (let i = 0; i < 100; i++) {
    const s = seq[i % seq.length];
    respostas = [s === 'rede' ? { erro: 'TypeError' } : { status: s }];
    await L.entregarFilaMidia(grupos, t);
    t += 7 * 3600 * 1000;
  }
  const pend = fs.readdirSync(fila()).filter((n) => n.endsWith('.json'));
  assert.equal(pend.length, 1);
  assert.equal(ler(fila(pend[0])).tentativas, 100);
  assert.ok(fs.existsSync(midia(a.r.arquivo)) && fs.existsSync(midia('MSG020.json')));
  assert.ok(logs.some((l) => l.includes('"midia_insistente"')));
  respostas = [{ status: 200, corpo: { ok: true, guardar: true, descricao: 'enfim' } }];
  await L.entregarFilaMidia(grupos, t);
  assert.equal(fs.readdirSync(fila()).filter((n) => n.endsWith('.json')).length, 0);
});

test('sucesso sem guardar: original e manifesto ficam; resposta sem ok mantém a pendência', async () => {
  const a = enfileirar('MSG030', Buffer.from('imagem-ficticia-30'));
  respostas = [{ status: 200, corpo: {} }];
  await L.entregarFilaMidia(grupos, Date.parse('2026-12-16T15:00:00Z'));
  assert.equal(fs.readdirSync(fila()).filter((n) => n.endsWith('.json')).length, 1, 'resposta sem ok:true não conta como descrita');
  respostas = [{ status: 200, corpo: { ok: true, guardar: false, descricao: 'sem interesse' } }];
  await L.entregarFilaMidia(grupos, Date.parse('2026-12-17T15:00:00Z'));
  assert.equal(fs.readdirSync(fila()).filter((n) => n.endsWith('.json')).length, 0);
  assert.ok(fs.existsSync(midia(a.r.arquivo)), 'IA não apaga o original');
  assert.equal(ler(midia('MSG030.json')).client_id, CID);
  assert.equal(ler(path.join(D, 'descricoes', 'MSG030.json')).guardar, false);
});

test('recuperação na partida: pendente antigo sem manifesto ganha manifesto (dados do diário); inválidos ficam e são logados', () => {
  // Pendente antigo: original gravado no formato velho (600, sem manifesto), item sem quando/de/legenda.
  const dados = Buffer.from('video-ficticio-antigo');
  const h = sha(dados);
  fs.writeFileSync(midia(h + '.mp4'), dados, { mode: 0o600 });
  fs.writeFileSync(path.join(D, 'diario', '2026-12-10.jsonl'), [JSON.stringify({ id: 'VELHO1', grupo: G, em: '2026-12-10T09:00:00.000Z', nome: 'Autor Ficticio', texto: 'legenda antiga', client_id: CID }),
    JSON.stringify({ id: 'VELHO3', grupo: G, em: '2026-12-10T09:01:00.000Z', client_id: CID })].join('\n') + '\n');
  fs.writeFileSync(fila('1-VELHO1.json'), JSON.stringify({ mensagem_id: 'VELHO1', grupo: G, tipo: 'video', mime: 'video/mp4', nome: null, hash: h, bytes: dados.length, arquivo: h + '.mp4', quadros: [], tentativas: 3 }));
  // Grupo que saiu da lista.
  const d2 = Buffer.from('imagem-grupo-removido'); const h2 = sha(d2);
  fs.writeFileSync(midia(h2 + '.jpg'), d2);
  fs.writeFileSync(fila('2-VELHO2.json'), JSON.stringify({ mensagem_id: 'VELHO2', grupo: '120363999999999999@g.us', tipo: 'imagem', mime: 'image/jpeg', hash: h2, bytes: d2.length, arquivo: h2 + '.jpg' }));
  // SHA não bate com os bytes.
  const d3 = Buffer.from('imagem-adulterada'); const h3 = sha(Buffer.from('outra coisa'));
  fs.writeFileSync(midia(h3 + '.jpg'), d3);
  fs.writeFileSync(fila('3-VELHO3.json'), JSON.stringify({ mensagem_id: 'VELHO3', grupo: G, tipo: 'imagem', mime: 'image/jpeg', hash: h3, bytes: d3.length, arquivo: h3 + '.jpg' }));
  // Nome inseguro.
  fs.writeFileSync(fila('4-VELHO4.json'), JSON.stringify({ mensagem_id: 'VELHO4', grupo: G, tipo: 'imagem', mime: 'image/jpeg', hash: h3, bytes: 1, arquivo: '../../segredo' }));
  // Duplicata: dois itens para a mesma mensagem.
  fs.writeFileSync(fila('5-VELHO1.json'), fs.readFileSync(fila('1-VELHO1.json')));

  const r = L.recuperarPendentes(grupos);
  assert.deepEqual(r, { conferidos: 5, criados: 1, ja_tinham: 1, problemas: 3 });
  const m = ler(midia('VELHO1.json'));
  assert.deepEqual([m.client_id, m.quando, m.de, m.legenda, m.tipo], [CID, '2026-12-10T09:00:00.000Z', 'Autor Ficticio', 'legenda antiga', 'video']);
  assert.equal(modo(midia('VELHO1.json')), 0o640);
  for (const id of ['VELHO2', 'VELHO3', 'VELHO4']) assert.equal(fs.existsSync(midia(id + '.json')), false);
  assert.equal(fs.readdirSync(fila()).filter((n) => n.endsWith('.json')).length, 5, 'nenhuma pendência apagada');
  for (const motivo of ['grupo_desconhecido', 'sha_diverge', 'nome_inseguro']) assert.ok(logs.some((l) => l.includes(motivo)), 'logou ' + motivo);
  // Grupo desconhecido na entrega: não chama a IA, adia e mantém.
  limparFila();
  fs.writeFileSync(fila('2-VELHO2.json'), JSON.stringify({ mensagem_id: 'VELHO2', grupo: '120363999999999999@g.us', tipo: 'imagem', mime: 'image/jpeg', hash: h2, bytes: d2.length, arquivo: h2 + '.jpg' }));
  return L.entregarFilaMidia(grupos, Date.now()).then(() => {
    assert.equal(chamadas.length, 0);
    assert.equal(ler(fila('2-VELHO2.json')).tentativas, 1);
    assert.ok(fs.existsSync(midia(h2 + '.jpg')));
  });
});

test('recuperação: diário divergente (grupo ou cliente) recusa sem copiar; sem diário não infere cliente', () => {
  const novo = (txt) => { const d = Buffer.from(txt); const h = sha(d); fs.writeFileSync(midia(h + '.jpg'), d); return { d, h }; };
  const a = novo('antigo-grupo-divergente'), b = novo('antigo-cliente-divergente'), c = novo('antigo-sem-diario');
  fs.writeFileSync(path.join(D, 'diario', '2026-12-11.jsonl'), [
    JSON.stringify({ id: 'VGRUPO', grupo: G2, em: '2026-12-11T09:00:00.000Z', nome: 'Nao Copiar', texto: 'nao copiar', client_id: CID }),
    JSON.stringify({ id: 'VCLIENTE', grupo: G, em: '2026-12-11T09:00:00.000Z', nome: 'Nao Copiar', texto: 'nao copiar', client_id: 'cliente-antigo' })].join('\n') + '\n');
  const it = (id, x) => ({ mensagem_id: id, grupo: G, tipo: 'imagem', mime: 'image/jpeg', hash: x.h, bytes: x.d.length, arquivo: x.h + '.jpg' });
  fs.writeFileSync(fila('1-VGRUPO.json'), JSON.stringify(it('VGRUPO', a)));
  fs.writeFileSync(fila('2-VCLIENTE.json'), JSON.stringify(it('VCLIENTE', b)));
  fs.writeFileSync(fila('3-VSEM.json'), JSON.stringify(it('VSEM', c)));
  assert.deepEqual(L.recuperarPendentes(grupos), { conferidos: 3, criados: 0, ja_tinham: 0, problemas: 3 });
  for (const id of ['VGRUPO', 'VCLIENTE', 'VSEM']) assert.equal(fs.existsSync(midia(id + '.json')), false, id + ' sem manifesto');
  assert.deepEqual(L.garantirManifesto(it('VGRUPO', a), grupos), { ok: false, motivo: 'diario_diverge' });
  assert.deepEqual(L.garantirManifesto(it('VCLIENTE', b), grupos), { ok: false, motivo: 'diario_diverge' });
  assert.deepEqual(L.garantirManifesto(it('VSEM', c), grupos), { ok: false, motivo: 'cliente_nao_confirmado' });
  // Mesmo com manifesto já existente, diário divergente recusa.
  fs.writeFileSync(midia('VGRUPO.json'), JSON.stringify({ mensagem_id: 'VGRUPO', hash: a.h, arquivo: a.h + '.jpg', client_id: CID }));
  assert.equal(L.garantirManifesto(it('VGRUPO', a), grupos).motivo, 'diario_diverge');
  fs.unlinkSync(midia('VGRUPO.json'));
  assert.equal(fs.readdirSync(fila()).filter((n) => n.endsWith('.json')).length, 3, 'nenhuma pendência apagada');
});

test('fila nova persiste client_id e valida contra o mapa atual', async () => {
  const { r, item } = enfileirar('MSG050', Buffer.from('imagem-ficticia-50'));
  const pend = fs.readdirSync(fila()).filter((n) => n.endsWith('.json'));
  assert.equal(ler(fila(pend[0])).client_id, CID);
  assert.equal(r.ok, true);
  // Grupo mudou de cliente no mapa: recusa, não chama a IA, mantém a pendência.
  const trocado = L.carregarGrupos(JSON.stringify([{ chat_id: G, group_name: 'Grupo Ficticio', client_id: 'outro-cliente' }]));
  assert.deepEqual(L.garantirManifesto(item, trocado), { ok: false, motivo: 'client_id_diverge' });
  await L.entregarFilaMidia(trocado, Date.parse('2026-12-16T16:00:00Z'));
  assert.equal(chamadas.length, 0);
  assert.equal(ler(fila(pend[0])).tentativas, 1);
  // Item novo sem manifesto e sem diário: o client_id persistido basta, se bate com o mapa.
  const d = Buffer.from('imagem-ficticia-51'); const h = sha(d);
  fs.writeFileSync(midia(h + '.jpg'), d);
  const novo = { mensagem_id: 'MSG051', grupo: G, client_id: CID, tipo: 'imagem', mime: 'image/jpeg', hash: h, bytes: d.length, arquivo: h + '.jpg', quando: '2026-12-16T12:00:00.000Z' };
  assert.equal(L.garantirManifesto({ ...novo, client_id: 'outro-cliente' }, grupos).motivo, 'client_id_diverge');
  assert.equal(L.garantirManifesto({ ...novo, client_id: null }, grupos).motivo, 'client_id_diverge');
  assert.equal(fs.existsSync(midia('MSG051.json')), false);
  assert.equal(L.garantirManifesto(novo, grupos).criado, true);
  assert.equal(ler(midia('MSG051.json')).client_id, CID);
});

test('ok:true não conclui com 202, confirmado:false, pendente:true ou descrição vazia', async () => {
  enfileirar('MSG060', Buffer.from('imagem-ficticia-60'));
  let t = Date.parse('2026-12-18T10:00:00Z');
  const ruins = [
    { status: 202, corpo: { ok: true, descricao: 'x' } },
    { status: 200, corpo: { ok: true, confirmado: false, descricao: 'x' } },
    { status: 200, corpo: { ok: true, pendente: true, descricao: 'x' } },
    { status: 200, corpo: { ok: true, descricao: '' } },
    { status: 200, corpo: { ok: true, descricao: '   ' } },
    { status: 200, corpo: { ok: true, descricao: null } },
    { status: 200, corpo: { ok: true } }];
  for (const r of ruins) {
    respostas = [r];
    await L.entregarFilaMidia(grupos, t); t += 7 * 3600 * 1000;
    assert.equal(fs.readdirSync(fila()).filter((n) => n.endsWith('.json')).length, 1, 'pendente após ' + JSON.stringify(r));
    assert.equal(fs.existsSync(path.join(D, 'descricoes', 'MSG060.json')), false);
  }
  assert.equal(chamadas.length, ruins.length);
  respostas = [{ status: 200, corpo: { ok: true, confirmado: true, pendente: false, descricao: 'pronta' } }];
  await L.entregarFilaMidia(grupos, t);
  assert.equal(fs.readdirSync(fila()).filter((n) => n.endsWith('.json')).length, 0);
  assert.equal(ler(path.join(D, 'descricoes', 'MSG060.json')).descricao, 'pronta');
});

test('faxina não apaga pendência nem o original/manifesto dela; item ilegível sai do caminho sem ser apagado', async () => {
  const a = enfileirar('MSG040', Buffer.from('imagem-ficticia-40'));
  const velho = new Date(Date.now() - 30 * 86400000);
  for (const p of [midia(a.r.arquivo), midia('MSG040.json'), ...fs.readdirSync(fila()).map((n) => fila(n))]) fs.utimesSync(p, velho, velho);
  L.faxina();
  assert.equal(fs.readdirSync(fila()).filter((n) => n.endsWith('.json')).length, 1);
  assert.ok(fs.existsSync(midia(a.r.arquivo)) && fs.existsSync(midia('MSG040.json')));
  fs.writeFileSync(fila('0-quebrado.json'), '{nao e json');
  respostas = [{ status: 200, corpo: { ok: true, guardar: true, descricao: 'x' } }];
  await L.entregarFilaMidia(grupos, Date.now());
  assert.ok(fs.existsSync(fila('0-quebrado.json.invalido')));
  assert.equal(fs.readdirSync(fila()).filter((n) => n.endsWith('.json')).length, 0, 'o item bom seguiu');
});

test('nenhum log contém o segredo nem a URL do webhook', () => {
  assert.ok(logs.length > 0);
  for (const l of logs) { assert.ok(!l.includes(SEGREDO)); assert.ok(!l.includes('ficticio.invalid')); }
});

test.after(() => { process.stdout.write = escreverOriginal; fs.rmSync(RAIZ, { recursive: true, force: true }); });
