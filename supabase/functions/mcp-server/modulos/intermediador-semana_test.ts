import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import {
  conferirResultado, lerMesmoAssunto, lerResultado, perguntasDoMesmoAssunto, perguntasDoResultado, semanaAnterior, textoDoResultado,
} from './intermediador-semana.ts';

const cands = [
  { id: 'x1', tema: 'fotos do balcão', pergunta: 'Mandam fotos do balcão?', estado: 'na_fila', criado_em: '2026-11-30T12:40:00Z' },
  { id: 'x2', tema: 'retorno dos contatos da semana passada', pergunta: 'Quantos viraram pedido e quantos fecharam?', estado: 'respondido', criado_em: '2026-11-30T12:36:00Z' },
];

Deno.test('semana: o Jev escolhe entre os pedidos da semana ou "nenhum"; confiança baixa vira "nenhum"', () => {
  const { questions, state } = perguntasDoMesmoAssunto({ tema: 'leads', pergunta: 'Quantos leads fecharam?', o_que_conta: ['fechamentos'] }, cands);
  assertEquals(questions.mesmo.type, 'choice');
  assertEquals(Object.keys((questions.mesmo as { criteria: Record<string, string> }).criteria), ['a0', 'a1', 'nenhum']);
  assert(JSON.stringify(state).includes('retorno dos contatos'));
  const r = (choice: string, confidence: number) => ({ answers: { mesmo: { choice, confidence } }, usage: null, modelo: 't' });
  assertEquals(lerMesmoAssunto(r('a1', 0.9), cands)?.id, 'x2');
  assertEquals(lerMesmoAssunto(r('a1', 0.5), cands), null);
  assertEquals(lerMesmoAssunto(r('nenhum', 0.99), cands), null);
  assertEquals(lerMesmoAssunto(r('a7', 0.99), cands), null);
});

Deno.test('semana anterior: segunda a domingo, no fuso de São Paulo', () => {
  assertEquals(semanaAnterior('2026-11-30T12:37:00Z'), { inicio: '2026-11-23', fim: '2026-11-29', rotulo: '23/11 a 29/11' });
  // Domingo 23h em São Paulo ainda é domingo (segunda 02h UTC).
  assertEquals(semanaAnterior('2026-11-30T02:00:00Z').rotulo, '16/11 a 22/11');
});

Deno.test('resultado: lê o JSON do escritor (com cerca de código), números escritos à moda brasileira e "nenhum" = 0', () => {
  const r = lerResultado('```json\n{"contatos": null, "cotacoes": "3", "fechamentos": 0, "valor": "R$ 1.250,50", "motivo": "", "resumo": "Nenhuma reserva fechada; cotações para janeiro."}\n```')!;
  assertEquals(r.cotacoes, 3);
  assertEquals(r.fechamentos, 0);
  assertEquals(r.valor, 1250.5);
  assertEquals(r.motivo, null);
  assertEquals(lerResultado('não sei'), null);
});

Deno.test('resultado (caso Mirante 30/11): o que o Jev não confirma sai; a linha do cérebro tem semana e números', () => {
  const r = lerResultado('{"contatos": 12, "cotacoes": null, "fechamentos": 0, "valor": null, "motivo": "querem janeiro e fevereiro", "resumo": "Nenhuma reserva fechada; os contatos pediram cotação para janeiro e fevereiro e dezembro segue sem reservas."}')!;
  const q = perguntasDoResultado(r);
  assertEquals(Object.keys(q).sort(), ['campo_contatos', 'campo_fechamentos', 'campo_motivo', 'resumo']);
  // "12 contatos" ninguém disse: sai.
  const c = conferirResultado(r, { answers: { campo_contatos: { noul: 0.1 }, campo_fechamentos: { noul: 0.95 }, campo_motivo: { noul: 0.8 }, resumo: { noul: 0.9 } }, usage: null, modelo: 't' })!;
  assertEquals(c.contatos, null);
  assertEquals(textoDoResultado(c, '23/11 a 29/11'), 'Resultado da semana de 23/11 a 29/11 (fechamentos 0; motivo: querem janeiro e fevereiro): Nenhuma reserva fechada; os contatos pediram cotação para janeiro e fevereiro e dezembro segue sem reservas.');
  assertEquals(conferirResultado(r, { answers: { resumo: { noul: 0.3 } }, usage: null, modelo: 't' }), null);
});
