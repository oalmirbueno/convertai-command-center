import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { BALDES, TAMANHO_MAX, abrirRegistro, criarIntermediadorImagem, legendaValida, lerConfig, urlValida } from './intermediador-imagem.mjs';
import { CLIENTE, GRUPO, NOME, ORIGEM, OUTRO_GRUPO, SEGREDO, T0, ambiente, assinar, chamar, claims, fila, jpeg, pastaNova, png, resposta, uuid } from './fixtures.mjs';

const REMETENTE = 'remetente-sintetico';

function pilotoFalso(stateDir) {
  const p = {
    stateDir, registros: [], falharEm: null,
    groups: new Map([[GRUPO, { name: NOME, clientId: CLIENTE }], [OUTRO_GRUPO, { name: 'Outro Grupo', clientId: uuid() }]]),
    isAllowedGroup: (id) => p.groups.has(id),
    assertSender(sock) { if (sock?.user?.id !== REMETENTE) throw Error('pin'); },
    async assertGroupName(sock, id) { const m = await sock.groupMetadata(id); if (m.subject !== p.groups.get(id).name) throw Error('guard: nome'); },
    record(e) { if (p.falharEm?.(e)) throw Error('disco'); p.registros.push(e); },
  };
  return p;
}

function montar(o = {}) {
  const bytes = o.bytes || png();
  const dir = o.dir || pastaNova();
  const piloto = o.piloto || pilotoFalso(dir);
  const m = { bytes, dir, piloto, agora: T0, envios: [], buscas: [], vistos: [], conectado: true, fila: fila() };
  m.sock = { user: { id: REMETENTE }, groupMetadata: async () => ({ subject: NOME }),
    sendMessage: async (...a) => { m.envios.push(a); return { key: { id: 'MSG' + m.envios.length } }; } };
  m.buscar = async () => resposta(bytes);
  m.img = criarIntermediadorImagem({
    env: o.env || ambiente(), pilot: piloto, getSock: () => m.sock, conectado: () => m.conectado, enfileirar: m.fila,
    aoEnviar: (s) => m.vistos.push(s.key.id), agora: () => m.agora, timeoutMs: o.timeoutMs || 1000,
    fetchImpl: (url, op) => { m.buscas.push({ url, op }); return m.buscar(url, op); },
  });
  m.pedir = (c, extra = {}) => chamar(m.img.tratar, { chatId: GRUPO, prova: assinar(c), ...extra });
  return m;
}
async function recusa(m, c, status, codigo, extra) {
  const r = await m.pedir(c, extra);
  assert.equal(r.status, status, JSON.stringify(r.corpo));
  if (codigo) assert.equal(r.corpo.error, codigo);
  assert.equal(m.envios.length, 0);
}

test('envia uma imagem com os bytes originais, a legenda exata e um único id', async () => {
  const m = montar(), c = claims(m.bytes);
  const envio = m.sock.sendMessage;
  m.sock.sendMessage = async (...a) => {
    assert.ok(existsSync(join(m.dir, 'intermediador-imagens', c.aprovacao_id + '.json')), 'a reserva vem antes do envio');
    assert.equal(m.piloto.registros.at(-1).phase, 'intent');
    return envio(...a);
  };
  const r = await m.pedir(c);
  assert.deepEqual(r, { status: 200, corpo: { success: true, messageId: 'MSG1' } });
  assert.equal(m.envios.length, 1);
  const [para, payload, opcoes] = m.envios[0];
  assert.equal(para, GRUPO);
  assert.deepEqual(Object.keys(payload).sort(), ['caption', 'image', 'mimetype']);
  assert.ok(payload.image.equals(m.bytes));
  assert.equal(payload.caption, c.legenda);
  assert.equal(payload.mimetype, 'image/png');
  assert.deepEqual(opcoes, {});
  assert.equal(m.buscas[0].op.redirect, 'error');
  assert.equal(m.buscas[0].op.method, 'GET');
  assert.deepEqual(m.vistos, ['MSG1']);
  assert.equal(m.fila.usos, 1);
  assert.equal(m.piloto.registros.length, 2);
  assert.equal(m.piloto.registros[1].messageId, 'MSG1');
  assert.equal(m.piloto.registros[1].status, 'submitted');
});

test('JPEG também sai', async () => {
  const b = jpeg(), m = montar({ bytes: b });
  m.buscar = async () => resposta(b, { tipo: 'image/jpeg' });
  assert.equal((await m.pedir(claims(b, { mime: 'image/jpeg' }))).status, 200);
});

test('limite de 5 MiB e os mesmos buckets do painel', async () => {
  assert.equal(TAMANHO_MAX, 5 * 1024 * 1024);
  assert.deepEqual([...BALDES], ['files', 'mcp-files']);
  const cheia = png(TAMANHO_MAX - 16), m = montar({ bytes: cheia });
  assert.equal(cheia.length, TAMANHO_MAX);
  assert.equal((await m.pedir(claims(cheia))).status, 200);
  const maior = png(TAMANHO_MAX - 15), n = montar({ bytes: maior });
  await recusa(n, claims(maior), 400, 'prova_invalida');
  assert.equal(n.buscas.length, 0);
});

test('nada sensível vai para o registro, o diário ou o console', async (t) => {
  const ditos = [];
  for (const k of ['log', 'error', 'warn', 'info']) t.mock.method(console, k, (...a) => ditos.push(a.join(' ')));
  const m = montar(), c = claims(m.bytes);
  await m.pedir(c);
  m.sock.sendMessage = async () => { throw Error(c.url + c.legenda); };
  const r = await m.pedir(claims(m.bytes));
  const pasta = join(m.dir, 'intermediador-imagens');
  const tudo = JSON.stringify([ditos, m.piloto.registros, r, readdirSync(pasta).map((f) => readFileSync(join(pasta, f), 'utf8'))]);
  for (const s of ['token=', 'storage/v1', 'Arte de teste', SEGREDO]) assert.ok(!tudo.includes(s), s);
  assert.equal(ditos.length, 0);
  assert.equal(statSync(pasta).mode & 0o777, 0o700);
});

test('desligado por padrão e com qualquer configuração inválida', async () => {
  const ruins = [
    {}, ambiente({ INTERMEDIADOR_IMAGENS_ENABLED: 'true' }), ambiente({ INTERMEDIADOR_IMAGENS_HMAC: 'x'.repeat(31) }),
    ambiente({ INTERMEDIADOR_IMAGENS_GRUPOS: '' }), ambiente({ INTERMEDIADOR_IMAGENS_GRUPOS: undefined }),
    ambiente({ INTERMEDIADOR_IMAGENS_GRUPOS: GRUPO + ',' + GRUPO }), ambiente({ INTERMEDIADOR_IMAGENS_GRUPOS: '*' }),
    ambiente({ INTERMEDIADOR_IMAGENS_GRUPOS: '100000000000000099@g.us' }),
    ...['http://armazem.example.test', ORIGEM + '/', ORIGEM + ':8443', 'https://127.0.0.1', 'https://localhost', 'https://u:p@armazem.example.test', undefined]
      .map((o) => ambiente({ INTERMEDIADOR_IMAGENS_STORAGE_ORIGIN: o })),
  ];
  for (const env of ruins) {
    const m = montar({ env });
    assert.equal(m.img.ativo, false, JSON.stringify(env));
    assert.equal(m.img.corpoAceito({ chatId: GRUPO, prova: 'x' }), false);
    await recusa(m, claims(m.bytes), 403, 'desativado');
    assert.equal(m.buscas.length, 0);
    assert.equal(existsSync(join(m.dir, 'intermediador-imagens')), false);
  }
  const semCliente = new Map([[GRUPO, { name: NOME, clientId: '' }]]);
  assert.equal(lerConfig(ambiente(), semCliente), null);
  assert.equal(montar().img.ativo, true);
});

test('pasta de registro aberta a outros usuários desliga tudo', () => {
  const dir = pastaNova(), p = join(dir, 'intermediador-imagens');
  mkdirSync(p);
  chmodSync(p, 0o755);
  assert.equal(montar({ dir }).img.ativo, false);
});

test('HMAC errado ou prova adulterada', async () => {
  const m = montar(), c = claims(m.bytes), boa = assinar(c), [p, s] = boa.split('.');
  const outra = Buffer.from(JSON.stringify({ ...c, legenda: 'Trocada' })).toString('base64url');
  for (const prova of [assinar(c, 'y'.repeat(40)), outra + '.' + s, p + '.' + 'A'.repeat(43), p, boa + '.x', '.', boa + '=', ' ' + boa, 'x'.repeat(20_000)]) {
    await recusa(m, c, 400, 'prova_invalida', { prova });
  }
  const cru = Buffer.from([0xff, 0xfe]).toString('base64url');
  await recusa(m, c, 400, 'prova_invalida', { prova: cru + '.' + createHmac('sha256', SEGREDO).update(cru).digest('base64url') });
  assert.equal(m.buscas.length, 0);
});

test('claims fora do contrato', async () => {
  const m = montar();
  const ruins = [
    { v: 2 }, { v: '1' }, { aprovacao_id: 'abc' }, { aprovacao_id: 'AAAAAAAA-0000-4000-8000-000000000001' }, { envio_id: '../../x' },
    { sha256: 'A'.repeat(64) }, { mime: 'image/gif' }, { mime: 'image/svg+xml' }, { tamanho: 0 }, { tamanho: 1.5 }, { tamanho: TAMANHO_MAX + 1 },
    { tamanho: '10' }, { exp: String(T0 + 1000) }, { legenda: '' }, { legenda: 'oi @5500000000000' }, { legenda: 'oi\u200b' }, { grupo_nome: '' },
    { group_id: 'x@s.whatsapp.net' }, { extra: 1 },
  ];
  for (const r of ruins) await recusa(m, claims(m.bytes, r), 400, 'prova_invalida');
  const falta = claims(m.bytes); delete falta.assunto_id;
  await recusa(m, falta, 400, 'prova_invalida');
  for (const c of [null, [], 'x', 1]) await recusa(m, c, 400, 'prova_invalida');
  assert.equal(m.buscas.length, 0);
});

test('legenda: literal, sem caractere escondido nem menção', () => {
  for (const ok of ['Olá', 'linha 1\nlinha 2', '👩‍💻 ok', '❤️ veja @perfil_da_marca', 'R$ 1.197,00']) assert.ok(legendaValida(ok), ok);
  for (const ruim of [' ', 'a\u200db', 'a\u202eb', 'a\u2060b', 'a\u2028b', 'a\u2029b', 'a\u0000', 'a\tb', 'a\rb', '\ud800', '@ 5500000000000', 'x@s.whatsapp.net', 'a\n///\nb', 'x'.repeat(1025), 5]) assert.equal(legendaValida(ruim), false, JSON.stringify(ruim));
});

test('URL: só a origem, o balde e a pasta do cliente', async () => {
  const boa = claims(png()).url;
  assert.ok(urlValida(boa, ORIGEM, CLIENTE));
  assert.ok(urlValida(boa.replace('/files/', '/mcp-files/'), ORIGEM, CLIENTE));
  for (const b of ['mesa', 'mcp', 'files2', 'xfiles', 'mcp-files2', 'Files', 'MCP-FILES']) {
    assert.equal(urlValida(boa.replace('/files/', '/' + b + '/'), ORIGEM, CLIENTE), false, b);
  }
  const base = ORIGEM + '/storage/v1/object/sign/files/', tk = '?token=cabeca.corpo.assinatura';
  const ruins = [
    boa.replace('armazem', 'outro'), boa.replace('https', 'http'), boa.replace('https://', 'https://u:p@'), boa.replace('.test/', '.test:8443/'),
    boa.replace('/sign/', '/public/'), boa.replace('files', 'contratos'), boa.replace(CLIENTE, uuid()), base + CLIENTE + '/../' + uuid() + '/a.png' + tk,
    base + CLIENTE + '/%2e%2e/a.png' + tk, base + CLIENTE + '/a%2fb.png' + tk, base + CLIENTE + '/a%252fb.png' + tk, base + CLIENTE + '//a.png' + tk,
    base + CLIENTE + tk, base + CLIENTE + '/a b.png' + tk, base + CLIENTE + '\\a.png' + tk, boa + '&download=1', boa + '&token=' + 'x'.repeat(20), boa + '#x',
    boa.split('?')[0], ORIGEM + '.malvado.test' + boa.slice(ORIGEM.length),
  ];
  for (const u of ruins) assert.equal(urlValida(u, ORIGEM, CLIENTE), false, u);
  const m = montar();
  await recusa(m, claims(m.bytes, { url: ruins[0] }), 400, 'prova_invalida');
  assert.equal(m.buscas.length, 0);
});

test('remetente, grupo, nome ou cliente errados', async () => {
  let m = montar(); m.sock.user.id = 'intruso';
  await recusa(m, claims(m.bytes), 403, 'remetente_nao_confere');
  m = montar(); m.conectado = false;
  await recusa(m, claims(m.bytes), 503, 'desconectado');
  m = montar();
  await recusa(m, claims(m.bytes), 403, 'destino_negado', { chatId: OUTRO_GRUPO });
  await recusa(m, claims(m.bytes), 403, 'destino_negado', { mentions: [] });
  await recusa(m, claims(m.bytes), 403, 'destino_negado', { filePath: '/x' });
  await recusa(m, claims(m.bytes, { group_id: OUTRO_GRUPO }), 403, 'destino_nao_confere');
  await recusa(m, claims(m.bytes, { grupo_nome: 'Outro Nome' }), 403, 'destino_nao_confere');
  const outro = uuid();
  await recusa(m, claims(m.bytes, { client_id: outro, url: claims(m.bytes).url.replace(CLIENTE, outro) }), 403, 'destino_nao_confere');
  assert.equal(m.buscas.length, 0);
  m.sock.groupMetadata = async () => ({ subject: 'Renomeado' });
  await recusa(m, claims(m.bytes), 403, 'grupo_nao_confere');
});

test('tudo é conferido de novo depois de cada espera', async () => {
  let m = montar(); m.buscar = async () => { m.agora = T0 + 50_000; return resposta(m.bytes); };
  await recusa(m, claims(m.bytes), 400, 'prova_vencida');
  m = montar(); m.sock.groupMetadata = async () => { m.agora = T0 + 50_000; return { subject: NOME }; };
  const c = claims(m.bytes);
  await recusa(m, c, 400, 'prova_vencida');
  assert.equal(existsSync(join(m.dir, 'intermediador-imagens', c.aprovacao_id + '.json')), false, 'recusa não gasta a aprovação');
  m = montar(); m.buscar = async () => { m.piloto.groups.delete(GRUPO); return resposta(m.bytes); };
  await recusa(m, claims(m.bytes), 403, 'destino_nao_confere');
  m = montar(); m.sock.groupMetadata = async () => { m.sock.user.id = 'intruso'; return { subject: NOME }; };
  await recusa(m, claims(m.bytes), 403, 'remetente_nao_confere');
  m = montar(); m.sock.groupMetadata = async () => { m.sock = { ...m.sock }; return { subject: NOME }; };
  await recusa(m, claims(m.bytes), 503, 'conexao_mudou');
});

test('validade: vencida ou longa demais', async () => {
  const m = montar();
  await recusa(m, claims(m.bytes, { exp: T0 }), 400, 'prova_vencida');
  await recusa(m, claims(m.bytes, { exp: T0 + 60_001 }), 400, 'prazo_invalido');
  assert.equal((await m.pedir(claims(m.bytes, { exp: T0 + 60_000 }))).status, 200);
});

test('redirecionamento, erro HTTP e queda do download', async () => {
  const m = montar();
  for (const status of [301, 302, 307, 404, 500]) {
    m.buscar = async () => resposta(m.bytes, { status });
    await recusa(m, claims(m.bytes), 400, 'download_recusado');
  }
  const r = resposta(m.bytes);
  m.buscar = async () => ({ status: 200, redirected: true, url: '', headers: r.headers, body: r.body });
  await recusa(m, claims(m.bytes), 400, 'download_recusado');
  m.buscar = async () => ({ status: 200, redirected: false, url: 'https://outro.example.test/', headers: r.headers, body: r.body });
  await recusa(m, claims(m.bytes), 400, 'download_recusado');
  m.buscar = async () => { throw TypeError('fetch failed'); };
  await recusa(m, claims(m.bytes), 503, 'download_falhou');
  let sinal;
  m.buscar = (u, op) => { sinal = op.signal; return new Promise(() => {}); };
  await recusa(m, claims(m.bytes, { exp: T0 + 30 }), 503, 'download_falhou');
  assert.ok(sinal.aborted);
});

test('bytes com tipo, tamanho ou hash diferentes', async () => {
  const m = montar(), falso = Buffer.alloc(m.bytes.length, 1), trocado = Buffer.from(m.bytes); trocado[100] ^= 1;
  const casos = [
    () => resposta(m.bytes, { tipo: 'text/html' }), () => resposta(m.bytes, { cabecalhos: { 'content-length': '9' } }),
    () => resposta(m.bytes, { cabecalhos: { 'content-encoding': 'gzip' } }), () => resposta(trocado),
    () => resposta(m.bytes.subarray(0, 50), { cabecalhos: { 'content-length': String(m.bytes.length) } }),
  ];
  for (const f of casos) { m.buscar = async () => f(); await recusa(m, claims(m.bytes), 400, 'arquivo_nao_confere'); }
  // Hash certo, mas os bytes não são PNG; e JPEG declarado como PNG.
  for (const b of [falso, jpeg()]) { m.buscar = async () => resposta(b); await recusa(m, claims(b), 400, 'arquivo_nao_confere'); }
  let cancelado = false, dados = 0;
  m.buscar = async () => new Response(new ReadableStream({ pull(k) { dados++; k.enqueue(new Uint8Array(1000)); }, cancel() { cancelado = true; } }), { headers: { 'content-type': 'image/png' } });
  await recusa(m, claims(m.bytes), 400, 'arquivo_nao_confere');
  assert.ok(cancelado && dados < 5, 'para de ler assim que passa do tamanho');
});

test('disputa da mesma aprovação: só um envio', async () => {
  const m = montar(), c = claims(m.bytes);
  const r = await Promise.all(Array.from({ length: 8 }, () => m.pedir(c)));
  assert.deepEqual(r.map((x) => x.status).sort(), [200, 409, 409, 409, 409, 409, 409, 409]);
  assert.equal(m.envios.length, 1);
});

test('duas instâncias na mesma pasta: só um envio', async () => {
  const dir = pastaNova(), a = montar({ dir }), b = montar({ dir, bytes: a.bytes }), c = claims(a.bytes);
  const r = await Promise.all([a.pedir(c), b.pedir(c)]);
  assert.deepEqual(r.map((x) => x.status).sort(), [200, 409]);
  assert.equal(a.envios.length + b.envios.length, 1);
});

test('reinício e prova renovada da mesma aprovação não repetem', async () => {
  const a = montar(), c = claims(a.bytes);
  assert.equal((await a.pedir(c)).status, 200);
  const b = montar({ dir: a.dir, bytes: a.bytes });
  await recusa(b, c, 409, 'aprovacao_ja_usada');
  await recusa(b, { ...c, envio_id: uuid(), exp: T0 + 60_000 }, 409, 'aprovacao_ja_usada');
  assert.equal(b.buscas.length, 0);
});

test('processo que caiu entre reservar e enviar também não repete', async () => {
  const dir = pastaNova(), m = montar({ dir }), c = claims(m.bytes);
  abrirRegistro(join(dir, 'intermediador-imagens')).reservar(c, 'x');
  await recusa(m, c, 409, 'aprovacao_ja_usada');
});

test('falha, demora ou falta de id depois de começar: 500 e nunca repete', async () => {
  const quedas = [
    async () => { throw Error('caiu'); }, () => { throw Error('caiu já'); }, () => new Promise(() => {}), async () => ({}), async () => undefined,
  ];
  for (const queda of quedas) {
    const m = montar({ timeoutMs: 30 }), c = claims(m.bytes);
    let chamadas = 0;
    m.sock.sendMessage = (...a) => { chamadas++; return queda(...a); };
    const r = await m.pedir(c);
    assert.deepEqual(r, { status: 500, corpo: { error: 'resultado_incerto' } });
    assert.equal(m.piloto.registros.at(-1).phase, 'error');
    assert.equal((await m.pedir(c)).status, 409);
    const n = montar({ dir: m.dir, bytes: m.bytes });
    await recusa(n, c, 409, 'aprovacao_ja_usada');
    assert.equal(chamadas, 1);
  }
});

test('diário que falha é resultado incerto; observação local que falha não é', async () => {
  let m = montar(), c = claims(m.bytes);
  m.piloto.falharEm = (e) => e.phase === 'intent';
  await recusa(m, c, 500, 'resultado_incerto');
  assert.equal((await m.pedir(c)).status, 409);
  m = montar(); c = claims(m.bytes);
  m.piloto.falharEm = (e) => e.status === 'submitted';
  assert.equal((await m.pedir(c)).status, 500);
  assert.equal((await m.pedir(c)).status, 409);
  assert.equal(m.envios.length, 1);
  m = montar(); m.vistos.push = () => { throw Error('x'); };
  assert.equal((await m.pedir(claims(m.bytes))).corpo.messageId, 'MSG1');
});
