// Regressão ACQ-11 (lib isolada wf11-941abd51, grupos HS e DK): roda os nós gerados em vm, offline.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const wf = JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e',
  'process.argv.push("--ambiente","production"); const { gerarTodos } = await import("./build/gerar.mjs");' +
  ' console.log(JSON.stringify(gerarTodos().find((w) => w.id === "Acq11MensagemSem").json()));'],
{ cwd: raiz, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }));
const jsCode = (nome) => wf.nodes.find((n) => n.name === nome).parameters.jsCode;

// Expectativa independente: carteira vigente de 16/12 (inclui DK e HS); fora SKC, Terra Arte, Thainá, Rd Ar e Viauto.
const ESPERADOS = [
  '6a847578', '213848fc', '5ae0705e', '39ebda82', '3d08338c',
  'e590497e', 'eb1270a5', 'eae16e8d', '27d31f24', 'd3dacbac',
].sort();
const BLOQUEADOS = ['8801caa5-7505-44c9-9c14-e3019eace772', 'bad69252-05ad-4b80-ab76-4a0e9fd3c314', '3ba9540c-bc09-4026-b575-05fd0df4195f'];
const AGORA = Date.parse('2026-12-18T20:20:00Z');

function rodar(codigo, $) {
  const Real = Date;
  class DataFixa extends Real {
    constructor(...a) { super(...(a.length ? a : [AGORA])); }
    static now() { return AGORA; }
  }
  const ctx = vm.createContext({ $, Date: DataFixa });
  return JSON.parse(JSON.stringify(vm.runInContext(`(function () {\n${codigo}\n})()`, ctx)));
}
const $preparar = (nome) => {
  if (nome === 'Ensaio de um cliente') return { isExecuted: false };
  throw new Error('nó inesperado ' + nome);
};
const idsDaRodada = (out) => JSON.parse(out[0].json.pg[0]).map((c) => c.client_id.slice(0, 8)).sort();

test('Preparar rodada: exatamente os 10 vigentes em 2026-12-18 17h20 (SP)', () => {
  const out = rodar(jsCode('Preparar rodada'), $preparar);
  assert.equal(out.length, 1);
  assert.deepEqual(idsDaRodada(out), ESPERADOS);
  assert.equal(out[0].json.pg[3], 'prova_movimento');
});

test('Preparar rodada: lista vigente vazia não manda para ninguém', () => {
  const codigo = jsCode('Preparar rodada').replace(/const ACQ11_VIGENTES = \[[^\]]*\];/, 'const ACQ11_VIGENTES = [];');
  assert.notEqual(codigo, jsCode('Preparar rodada'));
  assert.deepEqual(rodar(codigo, $preparar), []);
});

test('Preparar rodada: bloqueados incluídos por engano continuam fora', () => {
  let codigo = jsCode('Preparar rodada').replace(/const ACQ11_VIGENTES = \[([^\]]*)\];/,
    (_, l) => `const ACQ11_VIGENTES = [${l}, ${BLOQUEADOS.map((b) => JSON.stringify(b)).join(', ')}];`);
  // tira também o clientes_fora, para a trava de ACQ11_BLOQUEADOS ser a única barreira
  codigo = codigo.replace(/^const AMBIENTES = (.*);$/m, (_, j) => {
    const a = JSON.parse(j);
    a.ambientes.production.mensagem_semana.clientes_fora = [];
    return `const AMBIENTES = ${JSON.stringify(a)};`;
  });
  assert.ok(BLOQUEADOS.every((b) => codigo.includes(b)));
  assert.deepEqual(idsDaRodada(rodar(codigo, $preparar)), ESPERADOS);
});

test('Pedir revisão: sempre [] e não toca $input', () => {
  let tocou = false;
  const $ = (nome) => {
    if (nome === 'Preparar rodada') return { first: () => ({ json: { ctx: { ritual: { tipo: 'prova_movimento' }, marca: '2026-12-14', ensaio: false } } }) };
    if (nome === 'Tem texto?') return { all: () => [] };
    throw new Error('nó inesperado ' + nome);
  };
  const ctx = vm.createContext({ $ });
  Object.defineProperty(ctx, '$input', { get() { tocou = true; return { all: () => [] }; } });
  const out = JSON.parse(JSON.stringify(vm.runInContext(`(function () {\n${jsCode('Pedir revisão')}\n})()`, ctx)));
  assert.deepEqual(out, []);
  assert.equal(tocou, false);
});
