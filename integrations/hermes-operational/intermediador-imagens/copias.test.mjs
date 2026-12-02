// Confere as cópias sanitizadas (ponte, guarda e runner). Só roda com INTERMEDIADOR_COPIAS=<pasta das cópias>.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROTA, criarIntermediadorImagem } from './intermediador-imagem.mjs';
import { CLIENTE, GRUPO, NOME, T0, ambiente, assinar, chamar, claims, fila, pastaNova, png, resposta, uuid } from './fixtures.mjs';

const COPIAS = process.env.INTERMEDIADOR_COPIAS;
const op = { skip: COPIAS ? false : 'defina INTERMEDIADOR_COPIAS' };
const abrir = (f) => import(pathToFileURL(join(COPIAS, f)).href);
const TOKEN = 't'.repeat(40);

async function guarda(Classe) {
  const PilotGuard = Classe || (await abrir('pilot_guard.mjs')).PilotGuard;
  const dir = pastaNova(), lista = join(dir, 'grupos.json');
  const groups = Array.from({ length: 15 }, (_, i) => i === 0
    ? { chat_id: GRUPO, group_name: NOME, client_id: CLIENTE }
    : { chat_id: '2000000000000000' + String(i).padStart(2, '0') + '@g.us', group_name: 'Sintético ' + i, client_id: uuid() });
  writeFileSync(lista, JSON.stringify({ schemaVersion: 1, groups }));
  return new PilotGuard({ token: TOKEN, stateDir: join(dir, 'estado'), allowedGroupsFile: lista });
}
function passa(g, sock, path, body, auth = 'Bearer ' + TOKEN) {
  let status = 200;
  const res = { status(s) { status = s; return res; }, json() { return res; } };
  g.middleware(() => sock)({ method: 'POST', path, body, headers: { authorization: auth }, socket: { remoteAddress: '127.0.0.1' } }, res, () => {});
  return status;
}

// Runner e guarda ANTES desta mudança. Só roda com INTERMEDIADOR_LEGADO=<pasta das cópias legadas sanitizadas>.
// A fila guarda dois espaços no lugar do texto da imagem (char_length 2 passa na checagem antiga do SQL).
const LEGADO = process.env.INTERMEDIADOR_LEGADO;
const opLegado = { skip: LEGADO ? false : 'defina INTERMEDIADOR_LEGADO' };
const abrirLegado = (f) => import(pathToFileURL(join(LEGADO, f)).href);
const VAZIO = '  ';

test('legado: o runner não monta mensagem para o grupo com texto de dois espaços', opLegado, async () => {
  assert.equal(VAZIO.length, 2);
  const r = await abrirLegado('intermediador.mjs');
  const envio = { envio_id: uuid(), tipo: 'pergunta', destino: 'grupo', client_id: CLIENTE, chat_id: GRUPO, grupo_nome: NOME, texto: VAZIO, texto_previa: VAZIO, mencoes: [] };
  const grupos = new Map([[GRUPO, { nome: NOME, client_id: CLIENTE }]]);
  assert.deepEqual(r.planoDoEnvio(envio, { modo: 'grupos', clientesReais: new Set(), grupos, diario: new Map(), outros: new Map(), agora: T0 }), { acao: 'grupo' });
  assert.deepEqual(r.partesDoEnvio(envio), []);
  assert.deepEqual(r.partesDoEnvio({ ...envio, texto: VAZIO + r.PARTE + VAZIO }), []);
  // Em prévia, o dono recebe o cabeçalho; nunca só os espaços.
  assert.ok(r.textoDaPrevia(envio).startsWith('[Prévia'));
});

test('legado: a guarda recusa dois espaços para o grupo antes do transporte', opLegado, async () => {
  const { PilotGuard } = await abrirLegado('pilot_guard.mjs');
  const g = await guarda(PilotGuard);
  const feitos = [];
  const sock = { user: { id: '900000000000:1@s.whatsapp.net' }, groupMetadata: async () => ({ subject: NOME }), sendMessage: async (...a) => { feitos.push(a); return { key: { id: 'ACK1' } }; } };
  await assert.rejects(g.send(sock, GRUPO, { text: VAZIO }), /plain text only/);
  assert.equal(feitos.length, 0);
  assert.equal(g.operations.length, 0);
  // Controle: texto normal passa, então a recusa é mesmo pelo texto.
  await g.send(sock, GRUPO, { text: 'oi' });
  assert.equal(feitos.length, 1);
});

test('guarda: rota fechada por padrão e, ligada, só para o corpo exato do grupo opt-in', op, async () => {
  const g = await guarda();
  const sock = { user: { id: '900000000000:1@s.whatsapp.net' }, groupMetadata: async () => ({ subject: NOME }), sendMessage: async (id, p) => { sock.feitos.push([id, p]); return { key: { id: 'ACK1' } }; }, feitos: [] };
  const bytes = png(), c = claims(bytes), corpo = { chatId: GRUPO, prova: assinar(c) };
  assert.equal(passa(g, sock, ROTA, corpo), 403);
  assert.equal(passa(g, sock, ROTA, { chatId: '900000000000@s.whatsapp.net' }), 403);
  const img = criarIntermediadorImagem({ env: ambiente(), pilot: g, getSock: () => sock, conectado: () => true, enfileirar: fila(), agora: () => T0, fetchImpl: async () => resposta(bytes) });
  assert.equal(img.ativo, true);
  g.imagemAutorizada = img.corpoAceito;
  assert.equal(passa(g, sock, ROTA, corpo), 200);
  assert.equal(passa(g, sock, ROTA, corpo, 'Bearer errado'), 401);
  assert.equal(passa(g, { user: { id: '911111111111@s.whatsapp.net' } }, ROTA, corpo), 403);
  for (const ruim of [undefined, { ...corpo, mentions: [] }, { chatId: '200000000000000001@g.us', prova: 'x' }, { chatId: '900000000000@s.whatsapp.net', prova: 'x' }]) assert.equal(passa(g, sock, ROTA, ruim), 403);
  // As outras rotas continuam negadas a grupo; texto simples continua passando.
  for (const p of ['/send-media', '/send-reference', '/send-voice', '/edit', ROTA + '/', ROTA.toUpperCase()]) assert.equal(passa(g, sock, p, corpo), 403, p);
  assert.equal(passa(g, sock, '/send', { chatId: GRUPO, message: 'oi' }), 200);
  // O envio de imagem pelo caminho geral da guarda continua proibido.
  await assert.rejects(g.send(sock, GRUPO, { image: bytes, caption: 'x' }));

  assert.deepEqual((await chamar(img.tratar, corpo)).corpo, { success: true, messageId: 'ACK1' });
  assert.equal(sock.feitos.length, 1);
  assert.equal(g.status('ACK1').status, 'submitted');
  g.receipt({ id: 'ACK1', remoteJid: GRUPO }, { status: 4 });
  assert.equal(g.status('ACK1').status, 'read');
  const diario = readFileSync(g.file, 'utf8');
  assert.ok(!diario.includes('token=') && !diario.includes('Arte de teste'));
});

test('ponte: rota e capacidade só quando ativa; /send-media segue fora da lista', op, () => {
  const s = readFileSync(join(COPIAS, 'bridge.js'), 'utf8');
  assert.ok(s.includes("from './intermediador-imagem.mjs'"));
  assert.ok(s.includes("'/messages/ack',...(imagens.ativo ? [ROTA_IMAGEM] : [])].includes(req.path)"));
  assert.ok(s.includes('aoEnviar: (sent) => { trackSentMessageId(sent); messageStore.remember(sent); },'));
  assert.ok(s.includes('if (imagens.ativo) app.post(ROTA_IMAGEM, imagens.tratar);'));
  assert.ok(s.includes('...(imagens.ativo ? { [CAPACIDADE_IMAGEM]: true } : {})'));
  assert.ok(s.indexOf('app.post(ROTA_IMAGEM') > s.indexOf('_ACCEPTED_HOST_VALUES.has(hostOnly)'));
  assert.ok(!/includes\(req\.path\)/.exec(s.split('\n').find((l) => l.includes("'/send-media'") && l.includes('includes(req.path)')) || ''));
});

test('runner: só anuncia grupos liberados, com cliente e com a folga cumprida', op, async () => {
  const r = await abrir('intermediador.mjs');
  const F = r.FOLGA_DE_OUTRO_ENVIO_MS, jid = (n) => '30000000000000000' + n + '@g.us';
  const grupos = new Map([
    [jid(1), { nome: 'Livre', client_id: CLIENTE }], [jid(2), { nome: 'Recente', client_id: CLIENTE }],
    [jid(3), { nome: 'No limite', client_id: CLIENTE }], [jid(4), { nome: 'Sem cliente', client_id: '' }],
    [jid(5), { nome: 'Relógio adiantado', client_id: CLIENTE }], ['300000000000@s.whatsapp.net', { nome: 'Pessoa', client_id: CLIENTE }],
  ]);
  const outros = new Map([['Recente', T0 - F + 1], ['No limite', T0 - F], ['Relógio adiantado', T0 + 1000]]);
  const liberados = [1, 2, 3, 5].map(jid).join(', ');
  const ver = (valor) => r.gruposDaImagem({ grupos, outros, agora: T0, liberados: valor });
  const disponiveis = ver(liberados);
  assert.deepEqual(disponiveis, [jid(1), jid(3)]);

  const pedir = (capacidades, d) => r.argumentosDaRodada({ operador: 'default', modo: 'grupos', capacidades, disponiveis: d });
  assert.deepEqual(pedir(['imagem_v1'], disponiveis), { operator: 'default', modo: 'grupos', capacidades: ['imagem_v1'], grupos_imagem_disponiveis: disponiveis });
  for (const p of [pedir(['imagem_v1'], []), pedir([], disponiveis), pedir([], [])]) assert.deepEqual(p, { operator: 'default', modo: 'grupos' });
  // Todos os grupos em folga: o pedido é o de sempre.
  const ocupados = new Map([...grupos.values()].map((g) => [g.nome, T0]));
  assert.deepEqual(pedir(['imagem_v1'], r.gruposDaImagem({ grupos, outros: ocupados, agora: T0, liberados })), { operator: 'default', modo: 'grupos' });

  // Interseção: só o que está na variável e também passou na folga.
  assert.deepEqual(ver(jid(3)), [jid(3)]);
  assert.deepEqual(ver(jid(2) + ',' + jid(3)), [jid(3)]);
  assert.deepEqual(ver(jid(2)), []);
  // Ausente, vazia ou inválida: nenhum grupo, nenhum campo novo.
  const semUuid = new Map([...grupos, [jid(7), { nome: 'Cliente torto', client_id: 'abc' }], [jid(8), { nome: ' ', client_id: CLIENTE }]]);
  for (const valor of [undefined, '', ' ', ',', '*', jid(1) + ',', jid(1) + ',' + jid(1), jid(1) + ',x', jid(1) + ';' + jid(3),
    jid(1) + ',' + jid(9), jid(1) + ',' + jid(4), jid(1) + ',300000000000@s.whatsapp.net', jid(1) + ',' + jid(7), jid(1) + ',' + jid(8)]) {
    const d = r.gruposDaImagem({ grupos: semUuid, outros, agora: T0, liberados: valor });
    assert.deepEqual(d, [], String(valor));
    assert.deepEqual(pedir(['imagem_v1'], d), { operator: 'default', modo: 'grupos' });
  }
  // O runner usa a variável da ponte nas rodadas.
  const s = readFileSync(join(COPIAS, 'intermediador.mjs'), 'utf8');
  assert.ok(s.includes('const IMAGENS_GRUPOS = process.env.INTERMEDIADOR_IMAGENS_GRUPOS;'));
  assert.ok(s.includes('gruposDaImagem({ grupos, outros, agora: Date.now(), liberados: IMAGENS_GRUPOS })'));
});

test('runner: imagem junto com escritas sai antes e adia a reserva', op, async () => {
  const r = await abrir('intermediador.mjs');
  const texto = (n) => ({ envio_id: 't' + n }), imagem = (n) => ({ envio_id: 'i' + n, anexo: { prova: 'x' } });
  const escritas = [{ id: 1 }, { id: 2 }, { id: 3 }];
  assert.deepEqual(r.escritasDaRodada({ envios: [texto(1), imagem(1)], escritas }, true), []);
  // Sem imagem, ou com a via desligada, a reserva segue como sempre.
  for (const [rodada, imagens] of [[{ envios: [texto(1)], escritas }, true], [{ escritas }, true], [{ envios: [imagem(1)], escritas }, false]]) {
    assert.deepEqual(r.escritasDaRodada(rodada, imagens), escritas.slice(0, r.ESCRITAS_POR_RODADA));
  }
  assert.deepEqual(r.escritasDaRodada({ envios: [] }, true), []);

  const envios = [texto(1), texto(2), imagem(1), texto(3), texto(4), imagem(2)];
  const antes = [...envios];
  assert.deepEqual(r.ordenarEnvios(envios).map((e) => e.envio_id), ['i1', 'i2', 't1', 't2', 't3', 't4']);
  assert.deepEqual(envios, antes, 'não mexe na lista recebida');
  assert.deepEqual(r.ordenarEnvios([texto(2), texto(1)]).map((e) => e.envio_id), ['t2', 't1']);
  assert.deepEqual(r.ordenarEnvios(undefined), []);
  // O laço do envio usa a ordem nova e mantém o limite.
  const s = readFileSync(join(COPIAS, 'intermediador.mjs'), 'utf8');
  assert.ok(s.includes('for (const envio of ordenarEnvios(rodada.envios)) {\n    if (feitos >= MAX_POR_RODADA) break;'));
  assert.ok(s.includes('for (const w of escritasDaRodada(rodada, imagens)) {'));
});

test('runner: a via de imagem só chama a ponte em loopback', op, async () => {
  const r = await abrir('intermediador.mjs');
  for (const [base, origem] of [['http://127.0.0.1:3049', 'http://127.0.0.1:3049'], ['http://localhost:3049/', 'http://localhost:3049'], ['http://[::1]:3049', 'http://[::1]:3049']]) {
    assert.equal(r.urlDaImagem(base, '/health'), origem + '/health');
  }
  const ruins = ['http://10.0.0.1:3049', 'http://ponte.example.test', 'http://127.0.0.1.example.test', 'http://0.0.0.0:3049', 'https://127.0.0.1:3049', 'file:///x',
    'http://u:p@127.0.0.1:3049', 'http://u@127.0.0.1:3049', 'http://@127.0.0.1:3049', 'http://127.0.0.1:3049@example.test',
    'http://127.0.0.1:3049/x', 'http://127.0.0.1:3049?x', 'http://127.0.0.1:3049#x', '', undefined];
  const pedidos = [];
  const buscar = async (url, o) => { pedidos.push({ url, o }); return Response.json({ status: 'connected', messageId: 'ID1' }); };
  for (const base of ruins) {
    assert.equal(r.urlDaImagem(base, '/health'), null, String(base));
    if (base === undefined) continue; // undefined usaria a ponte padrão
    assert.equal(await r.saudeDaPonte(TOKEN, base, buscar), null);
    await assert.rejects(r.ponte(TOKEN, { chatId: GRUPO, prova: 'x' }, r.ROTA_IMAGEM, base, buscar), { status: 403 });
  }
  assert.equal(pedidos.length, 0, 'o token não sai');

  const boa = 'http://127.0.0.1:3049';
  assert.equal((await r.saudeDaPonte(TOKEN, boa, buscar)).status, 'connected');
  assert.equal((await r.ponte(TOKEN, { chatId: GRUPO, prova: 'x' }, r.ROTA_IMAGEM, boa, buscar)).messageId, 'ID1');
  assert.deepEqual(pedidos.map((p) => p.url), [boa + '/health', boa + r.ROTA_IMAGEM]);
  for (const p of pedidos) {
    assert.equal(p.o.redirect, 'error');
    assert.equal(p.o.headers.authorization, 'Bearer ' + TOKEN);
  }
  // O texto segue igual: mesma URL montada e nenhuma opção nova.
  await r.ponte(TOKEN, { chatId: GRUPO, message: 'oi' }, '/send', 'http://ponte.example.test', buscar);
  assert.equal(pedidos[2].url, 'http://ponte.example.test/send');
  assert.deepEqual(Object.keys(pedidos[2].o).sort(), ['body', 'headers', 'method', 'signal']);
});

test('runner: capacidade, plano e corpo da imagem', op, async () => {
  const r = await abrir('intermediador.mjs');
  const saude = { status: 'connected', capabilities: { imagem_v1: true } };
  assert.deepEqual(r.capacidadesDaRodada({ modo: 'grupos', ligado: true, saude }), ['imagem_v1']);
  for (const x of [{ modo: 'previa', ligado: true, saude }, { modo: 'grupos', ligado: false, saude }, { modo: 'grupos', ligado: true, saude: null }, { modo: 'grupos', ligado: true, saude: { status: 'connected', capabilities: {} } }]) assert.deepEqual(r.capacidadesDaRodada(x), []);

  const c = claims(png());
  const envio = { envio_id: c.envio_id, tipo: 'pergunta', destino: 'grupo', client_id: CLIENTE, chat_id: GRUPO, grupo_nome: NOME, texto: c.legenda, texto_previa: c.legenda, mencoes: [], anexo: { prova: assinar(c) } };
  const grupos = new Map([[GRUPO, { nome: NOME, client_id: CLIENTE }]]);
  const base = { modo: 'grupos', clientesReais: new Set(), grupos, diario: new Map(), outros: new Map(), agora: T0, imagens: true };
  const plano = (e = {}, b = {}) => r.planoDoEnvio({ ...envio, ...e }, { ...base, ...b });
  assert.deepEqual(plano(), { acao: 'grupo', imagem: true });
  assert.deepEqual(r.corposDoEnvio(plano(), envio), [{ chatId: GRUPO, prova: envio.anexo.prova }]);
  assert.equal(plano({}, { imagens: false }).motivo, 'anexo_sem_suporte');
  assert.equal(plano({}, { imagens: undefined }).motivo, 'anexo_sem_suporte');
  assert.equal(plano({}, { modo: 'previa' }).motivo, 'anexo_so_no_grupo');
  assert.equal(plano({}, { modo: 'previa', clientesReais: new Set([CLIENTE]) }).motivo, 'anexo_so_no_grupo');
  assert.equal(plano({ destino: 'dono' }).motivo, 'anexo_so_no_grupo');
  assert.equal(plano({}, { agora: c.exp }).motivo, 'prova_vencida');
  assert.equal(plano({}, { outros: new Map([[NOME, T0 - 1000]]) }).motivo, 'outro_envio_recente');
  assert.equal(plano({}, { diario: new Map([['intencao:' + c.envio_id, {}]]) }).acao, 'incerto');
  assert.equal(plano({}, { grupos: new Map([[GRUPO, { nome: NOME, client_id: '' }]]) }).motivo, 'anexo_invalido');
  for (const e of [{ envio_id: uuid() }, { anexo: {} }, { anexo: 'x' }, { anexo: { ...envio.anexo, legenda: 'x' } }, { anexo: { prova: 'a.b' } }]) assert.equal(plano(e).motivo, 'anexo_invalido');
  assert.throws(() => r.corposDoEnvio({ acao: 'previa' }, envio));
  assert.throws(() => r.corposDoEnvio({ acao: 'grupo' }, envio));
  // Texto normal não muda.
  const texto = { ...envio, anexo: undefined, texto: 'um\n///\ndois' };
  assert.deepEqual(r.planoDoEnvio(texto, base), { acao: 'grupo' });
  assert.deepEqual(r.corposDoEnvio({ acao: 'grupo' }, texto), [{ chatId: GRUPO, message: 'um' }, { chatId: GRUPO, message: 'dois' }]);
});
