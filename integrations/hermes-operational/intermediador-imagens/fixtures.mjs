// Dados sintéticos dos testes. Nenhum grupo, número, imagem ou endereço real.
import { createHash, createHmac } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

let seq = 0;
export const uuid = () => '00000000-0000-4000-8000-' + String(++seq).padStart(12, '0');
export const SEGREDO = 'segredo-sintetico-so-de-teste-0123456789';
export const ORIGEM = 'https://armazem.example.test';
export const GRUPO = '100000000000000001@g.us';
export const OUTRO_GRUPO = '100000000000000002@g.us';
export const NOME = 'Grupo Sintético';
export const CLIENTE = uuid();
export const T0 = 1_800_000_000_000;

export const png = (extra = 200) => Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]), Buffer.from('IHDR'), Buffer.alloc(extra, 7),
]);
export const jpeg = () => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(120, 3), Buffer.from([0xff, 0xd9])]);
export const sha = (b) => createHash('sha256').update(b).digest('hex');

export function claims(bytes, troca = {}) {
  return {
    v: 1, envio_id: uuid(), assunto_id: uuid(), aprovacao_id: uuid(), client_id: CLIENTE, group_id: GRUPO, grupo_nome: NOME,
    arquivo_id: uuid(), sha256: sha(bytes), mime: 'image/png', tamanho: bytes.length, legenda: 'Arte de teste.\nPode aprovar? 👩‍💻',
    url: ORIGEM + '/storage/v1/object/sign/files/' + CLIENTE + '/pasta/v1/card.png?token=cabeca.corpo.assinatura',
    exp: T0 + 50_000, ...troca,
  };
}
export function assinar(c, segredo = SEGREDO) {
  const p = Buffer.from(JSON.stringify(c), 'utf8').toString('base64url');
  return p + '.' + createHmac('sha256', segredo).update(p, 'ascii').digest('base64url');
}
export const ambiente = (troca = {}) => ({
  INTERMEDIADOR_IMAGENS_ENABLED: '1', INTERMEDIADOR_IMAGENS_HMAC: SEGREDO,
  INTERMEDIADOR_IMAGENS_STORAGE_ORIGIN: ORIGEM, INTERMEDIADOR_IMAGENS_GRUPOS: GRUPO, ...troca,
});
export const pastaNova = () => mkdtempSync(join(tmpdir(), 'imagem-teste-'));
export const resposta = (bytes, { status = 200, tipo = 'image/png', cabecalhos = {} } = {}) =>
  new Response(status === 200 ? bytes : null, { status, headers: { 'content-type': tipo, 'content-length': String(bytes.length), ...cabecalhos } });

/** Fila serial igual à da ponte. */
export function fila() {
  let atual = Promise.resolve();
  const f = (fn) => { f.usos++; const t = atual.then(fn, fn); atual = t.catch(() => {}); return t; };
  f.usos = 0;
  return f;
}
export async function chamar(tratar, body) {
  const saida = { status: 200 };
  const res = { status(s) { saida.status = s; return res; }, json(j) { saida.corpo = j; return res; } };
  await tratar({ body }, res);
  return saida;
}
