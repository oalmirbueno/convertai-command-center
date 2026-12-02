// Intermediador: envio de UMA imagem já aprovada a UM grupo opt-in, com prova assinada pelo painel.
// Desligado por padrão; qualquer configuração inválida deixa tudo desligado.
// Nunca registra URL, token, bytes ou legenda. Erros saem só como códigos fixos.
import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { closeSync, existsSync, fsyncSync, lstatSync, mkdirSync, openSync, writeSync } from 'node:fs';
import { dirname, join } from 'node:path';

export const ROTA = '/intermediador/send-image';
export const CAPACIDADE = 'imagem_v1';
export const TTL_MAX_MS = 60_000;
// Iguais aos do painel (supabase/functions/mcp-server/modulos/intermediador-imagem.ts).
export const TAMANHO_MAX = 5 * 1024 * 1024;
export const LEGENDA_MAX = 1024;
export const BALDES = Object.freeze(['files', 'mcp-files']);
const PROVA_MAX = 16_384;
const DOWNLOAD_MS = 20_000;
const CLAIMS = ['v', 'envio_id', 'assunto_id', 'aprovacao_id', 'client_id', 'group_id', 'grupo_nome', 'arquivo_id', 'sha256', 'mime', 'tamanho', 'legenda', 'url', 'exp'].sort().join();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const GRUPO = /^\d{10,30}@g\.us$/;

/** Recusa antes do transporte: nada saiu. A exceção é 409 (aprovação já usada): o primeiro uso pode ter saído. */
export class Recusa extends Error {
  constructor(status, codigo) { super(codigo); this.status = status; this.codigo = codigo; }
}
/** Pode ter saído: nunca repetir. */
export class Incerto extends Error {
  constructor() { super('resultado_incerto'); this.status = 500; this.codigo = 'resultado_incerto'; }
}

// ---------------------------------------------------------------- configuração
function origemValida(v) {
  try {
    const u = new URL(v);
    return u.protocol === 'https:' && u.origin === v && u.port === ''
      && /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(u.hostname) && !/^[\d.]+$/.test(u.hostname);
  } catch { return false; }
}
/** Devolve a configuração só se tudo for válido; senão null (desligado). `grupos` é a lista já liberada da ponte. */
export function lerConfig(env, grupos) {
  if (env?.INTERMEDIADOR_IMAGENS_ENABLED !== '1') return null;
  const segredo = env.INTERMEDIADOR_IMAGENS_HMAC, origem = env.INTERMEDIADOR_IMAGENS_STORAGE_ORIGIN;
  if (typeof segredo !== 'string' || !/^[\x21-\x7e]{32,512}$/.test(segredo) || !origemValida(origem)) return null;
  const ids = String(env.INTERMEDIADOR_IMAGENS_GRUPOS || '').split(',').map((s) => s.trim());
  if (new Set(ids).size !== ids.length) return null;
  for (const id of ids) {
    const g = GRUPO.test(id) ? grupos?.get(id) : null;
    if (!g || !String(g.name || '').trim() || !UUID.test(String(g.clientId || ''))) return null;
  }
  return Object.freeze({ segredo, origem, grupos: new Set(ids) });
}

// ---------------------------------------------------------------- prova
/** Confere a assinatura (tempo constante) e devolve os claims ainda não validados. */
export function abrirProva(prova, segredo) {
  const ruim = () => new Recusa(400, 'prova_invalida');
  if (typeof prova !== 'string' || prova.length > PROVA_MAX) throw ruim();
  const m = /^([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]{43})$/.exec(prova);
  if (!m) throw ruim();
  const recebida = Buffer.from(m[2], 'base64url');
  const esperada = createHmac('sha256', segredo).update(m[1], 'ascii').digest();
  if (recebida.length !== esperada.length || !timingSafeEqual(recebida, esperada)) throw ruim();
  const corpo = Buffer.from(m[1], 'base64url');
  // Só a codificação canônica: a mesma prova não pode ter duas escritas.
  if (recebida.toString('base64url') !== m[2] || corpo.toString('base64url') !== m[1]) throw ruim();
  try { return JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(corpo)); }
  catch { throw ruim(); }
}

/** Legenda literal: sem caractere invisível ou de controle e sem @número. O ZWJ só vale dentro de emoji. */
export function legendaValida(t) {
  if (typeof t !== 'string' || !t.trim() || t.length > LEGENDA_MAX || t.includes('\n///\n')) return false;
  const semEmoji = t.replace(/(?<=[\p{Extended_Pictographic}\p{Emoji_Modifier}\ufe0f])\u200d(?=\p{Extended_Pictographic})/gu, '');
  if (/[\p{Cf}\p{Cs}\p{Co}\u2028\u2029]/u.test(semEmoji) || /[^\P{Cc}\n]/u.test(semEmoji)) return false;
  return !/@\s*\+?\d{5,}/u.test(semEmoji) && !/@(s\.whatsapp\.net|lid|g\.us)\b/iu.test(semEmoji);
}

/** URL exata: origem configurada, objeto assinado, balde conhecido e pasta do próprio cliente. */
export function urlValida(url, origem, clientId) {
  if (typeof url !== 'string' || url.length > 4096) return false;
  let u;
  try { u = new URL(url); } catch { return false; }
  // href igual ao texto recebido: sem "..", espaço, barra invertida ou outra forma que o parser reescreva.
  if (u.href !== url || u.protocol !== 'https:' || u.origin !== origem || u.username || u.password || u.hash) return false;
  if (!/^\?token=[A-Za-z0-9._-]{16,2048}$/.test(u.search)) return false;
  if (/%(25|2e|2f|5c|[01][0-9a-f]|7f)/i.test(u.pathname) || u.pathname.includes('\\')) return false;
  try { decodeURIComponent(u.pathname); } catch { return false; }
  const p = u.pathname.split('/');
  return p.length >= 8 && p.every((s, i) => i === 0 ? s === '' : s !== '')
    && p.slice(1, 5).join('/') === 'storage/v1/object/sign' && BALDES.includes(p[5]) && p[6] === clientId;
}

export function conferirPrazo(c, agora) {
  if (!(c.exp > agora)) throw new Recusa(400, 'prova_vencida');
  if (c.exp - agora > TTL_MAX_MS) throw new Recusa(400, 'prazo_invalido');
}

export function conferirClaims(c, config, agora) {
  const ok = c && typeof c === 'object' && !Array.isArray(c) && Object.keys(c).sort().join() === CLAIMS
    && c.v === 1
    && ['envio_id', 'assunto_id', 'aprovacao_id', 'client_id', 'arquivo_id'].every((k) => typeof c[k] === 'string' && UUID.test(c[k]))
    && typeof c.group_id === 'string' && GRUPO.test(c.group_id)
    && typeof c.grupo_nome === 'string' && !!c.grupo_nome.trim() && c.grupo_nome.length <= 200
    && typeof c.sha256 === 'string' && /^[0-9a-f]{64}$/.test(c.sha256)
    && (c.mime === 'image/png' || c.mime === 'image/jpeg')
    && Number.isSafeInteger(c.tamanho) && c.tamanho > 0 && c.tamanho <= TAMANHO_MAX
    && Number.isSafeInteger(c.exp)
    && legendaValida(c.legenda) && urlValida(c.url, config.origem, c.client_id);
  if (!ok) throw new Recusa(400, 'prova_invalida');
  conferirPrazo(c, agora);
}

// ---------------------------------------------------------------- arquivo
function tipoDosBytes(b) {
  if (b.length >= 24 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) && b.toString('latin1', 12, 16) === 'IHDR') return 'image/png';
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  return null;
}

async function baixar(c, fetchImpl, agora) {
  const diferente = () => new Recusa(400, 'arquivo_nao_confere');
  const ac = new AbortController();
  let parar;
  const parou = new Promise((_, nao) => { parar = () => { ac.abort(); nao(new Recusa(503, 'download_falhou')); }; });
  parou.catch(() => {});
  const timer = setTimeout(parar, Math.max(1, Math.min(DOWNLOAD_MS, c.exp - agora())));
  let leitor = null, completo = false;
  try {
    const r = await Promise.race([fetchImpl(c.url, {
      method: 'GET', redirect: 'error', credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer',
      headers: { accept: c.mime, 'accept-encoding': 'identity' }, signal: ac.signal,
    }), parou]);
    if (r.status !== 200 || r.redirected || (r.url && r.url !== c.url)) throw new Recusa(400, 'download_recusado');
    const codificacao = r.headers.get('content-encoding'), declarado = r.headers.get('content-length');
    if (codificacao && codificacao.toLowerCase() !== 'identity') throw diferente();
    if (String(r.headers.get('content-type') || '').split(';')[0].trim().toLowerCase() !== c.mime) throw diferente();
    if (declarado !== null && declarado !== String(c.tamanho)) throw diferente();
    if (!r.body) throw diferente();
    leitor = r.body.getReader();
    const partes = [];
    let total = 0;
    for (;;) {
      const { done, value } = await Promise.race([leitor.read(), parou]);
      if (done) break;
      total += value.byteLength;
      if (total > c.tamanho) throw diferente();
      partes.push(Buffer.from(value));
    }
    const bytes = Buffer.concat(partes);
    if (bytes.length !== c.tamanho || tipoDosBytes(bytes) !== c.mime) throw diferente();
    if (createHash('sha256').update(bytes).digest('hex') !== c.sha256) throw diferente();
    completo = true;
    return bytes;
  } catch (e) {
    throw e instanceof Recusa ? e : new Recusa(503, 'download_falhou');
  } finally {
    clearTimeout(timer);
    if (!completo) { ac.abort(); leitor?.cancel().catch(() => {}); }
  }
}

// ---------------------------------------------------------------- uso único
function sincronizarPasta(dir) {
  const fd = openSync(dir, 'r');
  try { fsyncSync(fd); } finally { closeSync(fd); }
}
/** Um arquivo por aprovação, criado com wx e gravado em disco antes do envio. Sobrevive a reinício. */
export function abrirRegistro(dir) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const st = lstatSync(dir);
  if (!st.isDirectory() || (st.mode & 0o077) !== 0 || (process.getuid && st.uid !== process.getuid())) throw Error('registro inseguro');
  sincronizarPasta(dirname(dir));
  const arquivo = (id) => join(dir, id + '.json');
  return {
    usada: (id) => existsSync(arquivo(id)),
    reservar(c, em) {
      let fd;
      try { fd = openSync(arquivo(c.aprovacao_id), 'wx', 0o600); }
      catch (e) { if (e?.code === 'EEXIST') throw new Recusa(409, 'aprovacao_ja_usada'); throw new Incerto(); }
      try {
        try { writeSync(fd, JSON.stringify({ v: 1, aprovacao_id: c.aprovacao_id, envio_id: c.envio_id, em }) + '\n'); fsyncSync(fd); }
        finally { closeSync(fd); }
        sincronizarPasta(dir);
      } catch { throw new Incerto(); }
    },
  };
}

// ---------------------------------------------------------------- endpoint
/**
 * pilot: o PilotGuard da ponte. getSock/conectado: estado vivo. enfileirar: a fila única de envio da ponte.
 * aoEnviar(sent): observação local depois do envio (falha nela não muda o resultado).
 */
export function criarIntermediadorImagem({ env, pilot, getSock, conectado, enfileirar, aoEnviar = () => {}, fetchImpl = globalThis.fetch, agora = Date.now, timeoutMs = 60_000 }) {
  let config = null, registro = null;
  try {
    config = lerConfig(env, pilot.groups);
    if (config) registro = abrirRegistro(join(pilot.stateDir, 'intermediador-imagens'));
  } catch { config = null; }
  const ativo = !!(config && registro);
  const limiteEnvio = Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : 60_000;

  /** Corpo exato {chatId, prova} e grupo opt-in. É a única permissão que o PilotGuard recebe. */
  function corpoAceito(corpo) {
    return ativo && !!corpo && typeof corpo === 'object' && Object.keys(corpo).sort().join() === 'chatId,prova'
      && typeof corpo.chatId === 'string' && typeof corpo.prova === 'string'
      && config.grupos.has(corpo.chatId) && pilot.isAllowedGroup(corpo.chatId);
  }
  function socketVivo() {
    const sock = getSock();
    if (!sock || !conectado()) throw new Recusa(503, 'desconectado');
    try { pilot.assertSender(sock); } catch { throw new Recusa(403, 'remetente_nao_confere'); }
    return sock;
  }
  function conferirVinculo(c, chatId) {
    const g = config.grupos.has(chatId) && pilot.isAllowedGroup(chatId) ? pilot.groups.get(chatId) : null;
    if (!g || c.group_id !== chatId || g.name !== c.grupo_nome || g.clientId !== c.client_id) throw new Recusa(403, 'destino_nao_confere');
  }

  async function transportar(sock, c, bytes) {
    const op = randomUUID(), chatId = c.group_id;
    let timer;
    try {
      pilot.record({ kind: 'out', op, chatId, status: 'indeterminate', phase: 'intent' });
      const sent = await Promise.race([
        sock.sendMessage(chatId, { image: bytes, caption: c.legenda, mimetype: c.mime }, {}),
        new Promise((_, nao) => { timer = setTimeout(() => nao(Error('tempo')), limiteEnvio); }),
      ]);
      const messageId = sent?.key?.id;
      if (typeof messageId !== 'string' || !messageId) throw Error('sem id');
      pilot.record({ kind: 'out', op, chatId, messageId, status: 'submitted' });
      try { aoEnviar(sent); } catch { /* o envio já está registrado */ }
      return messageId;
    } catch {
      try { pilot.record({ kind: 'out', op, chatId, status: 'indeterminate', phase: 'error' }); } catch { /* a reserva já impede repetição */ }
      throw new Incerto();
    } finally { clearTimeout(timer); }
  }

  async function enviar(corpo) {
    if (!ativo) throw new Recusa(403, 'desativado');
    if (!corpoAceito(corpo)) throw new Recusa(403, 'destino_negado');
    const { chatId, prova } = corpo;
    socketVivo();
    const c = abrirProva(prova, config.segredo);
    conferirClaims(c, config, agora());
    conferirVinculo(c, chatId);
    if (registro.usada(c.aprovacao_id)) throw new Recusa(409, 'aprovacao_ja_usada');
    const bytes = await baixar(c, fetchImpl, agora);
    conferirPrazo(c, agora());
    return enfileirar(async () => {
      const sock = socketVivo();
      conferirVinculo(c, chatId);
      conferirPrazo(c, agora());
      try { await pilot.assertGroupName(sock, chatId); } catch { throw new Recusa(403, 'grupo_nao_confere'); }
      // Daqui até o sendMessage não há await: nada muda entre conferir, reservar e enviar.
      if (socketVivo() !== sock) throw new Recusa(503, 'conexao_mudou');
      conferirVinculo(c, chatId);
      conferirPrazo(c, agora());
      registro.reservar(c, new Date(agora()).toISOString());
      return transportar(sock, c, bytes);
    });
  }

  async function tratar(req, res) {
    let status = 200, saida;
    try { saida = { success: true, messageId: await enviar(req.body) }; }
    catch (e) {
      const conhecido = e instanceof Recusa || e instanceof Incerto;
      status = conhecido ? e.status : 500;
      saida = { error: conhecido ? e.codigo : 'resultado_incerto' };
    }
    return res.status(status).json(saida);
  }

  return Object.freeze({ ativo, corpoAceito, enviar, tratar });
}
