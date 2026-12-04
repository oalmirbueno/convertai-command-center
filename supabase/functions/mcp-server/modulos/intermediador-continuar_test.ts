import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { blocosDeEnvio, jaSaiu, partesDoIntegral } from './intermediador-continuar.ts';
import { PARTE } from './intermediador-escrita.ts';

const DK = 'Vídeo 3. Treino. 1. Escolhe uma série que já faria. Olha pra câmera e conta o que quer conseguir. 2. Apoia o celular de lado pra mostrar rosto e movimento inteiro. Começa antes da primeira repetição e grava a série toda. 3. Deixa gravando quando acabar e conta como foi. Se achou que dava pra fazer mais uma, fala “Achei que saía mais uma”. Usa tuas palavras.';

Deno.test('integral: cada passo numa linha, palavras intactas', () => {
  const [p] = partesDoIntegral(DK);
  assertEquals(p.split('\n')[0], 'Vídeo 3. Treino.');
  assertEquals(p.split('\n')[1], '1. Escolhe uma série que já faria. Olha pra câmera e conta o que quer conseguir.');
  assertEquals(p.replace(/\n/g, ' '), DK);
});

Deno.test('integral: "Vídeo N." abre mensagem nova; 1080p não vira passo; travessão vira vírgula', () => {
  const ps = partesDoIntegral('Grava na vertical em 1080p, luz de frente — sem contraluz. Vídeo 1. Rotina. 1. Filma. Vídeo 2. Humor. 1. Senta.');
  assertEquals(ps.length, 3);
  assertEquals(ps[0], 'Grava na vertical em 1080p, luz de frente, sem contraluz.');
  assert(ps[1].startsWith('Vídeo 1.') && ps[2].startsWith('Vídeo 2.'));
});

Deno.test('integral: parágrafo longo é cortado em fim de frase, sem perder nada', () => {
  const longo = Array.from({ length: 30 }, (_, i) => `Frase número ${i} do roteiro.`).join(' ');
  const ps = partesDoIntegral(longo);
  assert(ps.length > 1 && ps.every((p) => p.length <= 700));
  assertEquals(ps.join(' ').replace(/\n/g, ' '), longo);
});

Deno.test('integral: blocos de até 3 mensagens e 1500 caracteres; já saiu ignora pontuação e acento', () => {
  const b = blocosDeEnvio(['a'.repeat(600), 'b'.repeat(600), 'c'.repeat(600), 'd'.repeat(10)]);
  assertEquals(b.length, 2);
  assert(b.every((x) => x.length <= 1500 && x.split(PARTE).length <= 3));
  assert(jaSaiu('Filma o relógio, vira a câmera pro rosto', ['oi', 'filma o relogio vira a camera pro rosto e fala']));
  assert(!jaSaiu('Filma o relógio, vira a câmera pro rosto', ['filma o relógio']));
  assert(!jaSaiu('ok', ['ok']));
});
