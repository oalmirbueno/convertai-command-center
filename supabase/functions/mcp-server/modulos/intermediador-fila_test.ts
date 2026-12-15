// Testes sintéticos, sem rede e sem banco: porta falsa em memória. Nenhum dado real.
import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import {
  barreira, chaveDoLembrete, emJanelaDoLembrete, enfileirar, filaLigada, type ItemDaFila, linkOficial, marcoDevido, type PecaPendente,
  type PortaDaFila, rodadaDaFila, rodadaDoDiario, rodadaDosLembretes, semelhanca, somarDiasUteis, textoDoDiario, textoDoLembrete,
} from './intermediador-fila.ts';

const CLI = '11111111-1111-4111-8111-111111111111';
const OUTRO = '22222222-2222-4222-8222-222222222222';
const G = 'grupo-teste@g.us';
// Terça 15/12/2026 10h em SP = 13h UTC.
const TER_10H = Date.parse('2026-12-15T13:00:00Z');

function portaFalsa(o: Partial<{ agora: number; pecas: PecaPendente[]; pendente: boolean; recentes: string[]; sabido: string[]; acesso: boolean; jev: (p: string) => Promise<number> }> = {}) {
  const itens: ItemDaFila[] = [];
  const envios: { tipo: string; texto: string; mencoes: string[]; itens: string[] }[] = [];
  const eventos: string[] = [];
  let n = 0;
  const porta: PortaDaFila = {
    agora: () => o.agora ?? TER_10H,
    grupoDoCliente: async (c) => (c === CLI ? G : null),
    podeEnfileirar: async (_ctx, c) => (o.acesso ?? true) && c === CLI,
    itemPorChave: async (k) => itens.find((i) => i.idempotency_key === k) ?? null,
    inserirItem: async (i) => {
      const ja = itens.find((x) => x.idempotency_key === i.idempotency_key);
      if (ja) return { item: ja, novo: false };
      const novo = { ...i, id: `it-${++n}`, criado_em: new Date(o.agora ?? TER_10H).toISOString() } as ItemDaFila;
      itens.push(novo);
      return { item: novo, novo: true };
    },
    itensDoGrupo: async (g, es) => itens.filter((i) => i.group_id === g && es.includes(i.estado)),
    mudarEstado: async (id, para, de) => {
      const i = itens.find((x) => x.id === id);
      if (!i || !de.includes(i.estado)) return null;
      i.estado = para;
      return i;
    },
    perguntasRecentesNoGrupo: async () => o.recentes ?? [],
    conhecimentoDoCliente: async () => o.sabido ?? [],
    ...(o.jev ? { jevJaSabido: o.jev } : {}),
    pecasPendentes: async () => o.pecas ?? [],
    pecaAindaPendente: async () => o.pendente ?? true,
    criarEnvio: async (e) => { envios.push(e); return `env-${envios.length}`; },
    evento: async (t) => { eventos.push(t); },
  };
  return { porta, itens, envios, eventos };
}

const peca = (id: string, enviada: string): PecaPendente => ({
  peca_id: id, client_id: CLI, group_id: G, titulo: `Post ${id}`, link_oficial: `https://aceleriq.online/aprovacoes?peca=${id}`, enviada_em: enviada,
  marcar: [{ nome: 'Ana Teste', numero: '5500000000001' }],
});

Deno.test('flag: só "on" liga; ausente ou erro desliga', () => {
  assertEquals(filaLigada(() => undefined), false);
  assertEquals(filaLigada(() => 'true'), false);
  assertEquals(filaLigada(() => { throw new Error('sem permissão'); }), false);
  assertEquals(filaLigada(() => 'on'), true);
});

Deno.test('rodada com flag desligada não faz nada; ligada sem porta segura', async () => {
  assertEquals(await rodadaDaFila(portaFalsa().porta, [G], false), []);
  assertEquals(await rodadaDaFila(null, [G], true), ['fila_sem_porta']);
});

Deno.test('dias úteis e janela 09–18 em São Paulo', () => {
  assertEquals(somarDiasUteis('2026-12-11', 1), '2026-12-14'); // sexta + 1 útil = segunda
  assertEquals(somarDiasUteis('2026-12-14', 7), '2026-12-23');
  assert(emJanelaDoLembrete(TER_10H));
  assert(!emJanelaDoLembrete(Date.parse('2026-12-15T11:59:00Z'))); // 08:59 SP
  assert(!emJanelaDoLembrete(Date.parse('2026-12-15T21:00:00Z'))); // 18:00 SP
  assert(!emJanelaDoLembrete(Date.parse('2026-12-19T13:00:00Z'))); // sábado
  assertEquals(marcoDevido('2026-12-14T15:00:00Z', TER_10H), 1);
  assertEquals(marcoDevido('2026-12-15T12:00:00Z', TER_10H), null);
  assertEquals(marcoDevido('2026-12-04T15:00:00Z', TER_10H), 7);
});

Deno.test('texto do lembrete: uma linha, marcação nominal, link oficial; sem link oficial não sai', () => {
  const t = textoDoLembrete(peca('p1', '2026-12-14T15:00:00Z'), 1)!;
  assert(t.startsWith('@Ana,'));
  assert(!t.includes('\n'));
  assert(t.includes('https://aceleriq.online/aprovacoes?peca=p1'));
  assertEquals(textoDoLembrete({ ...peca('p1', ''), link_oficial: 'https://exemplo.com/x' }, 1), null);
  assertEquals(textoDoLembrete({ ...peca('p1', ''), marcar: [] }, 1), null);
  assert(!linkOficial('http://aceleriq.online/x'));
});

Deno.test('lembrete: uma peça por vez por grupo e idempotente na rodada seguinte', async () => {
  const f = portaFalsa({ pecas: [peca('p1', '2026-12-14T15:00:00Z'), peca('p2', '2026-12-14T16:00:00Z')] });
  assertEquals(await rodadaDosLembretes(f.porta), ['lembrete_d1']);
  assertEquals(f.envios.length, 1);
  assertEquals(f.envios[0].tipo, 'lembrete_aprovacao');
  assertEquals(f.envios[0].mencoes, ['5500000000001']);
  assertEquals(await rodadaDosLembretes(f.porta), ['grupo_em_intervalo']);
  assertEquals(f.envios.length, 1);
  assert(f.itens.some((i) => i.idempotency_key === chaveDoLembrete('p1', 1)));
});

Deno.test('lembrete: duas rodadas concorrentes geram um envio só', async () => {
  const f = portaFalsa({ pecas: [peca('p1', '2026-12-14T15:00:00Z')] });
  await Promise.all([rodadaDosLembretes(f.porta), rodadaDosLembretes(f.porta)]);
  assertEquals(f.envios.length, 1);
});

Deno.test('lembrete: revalida a pendência antes de sair', async () => {
  const f = portaFalsa({ pecas: [peca('p1', '2026-12-14T15:00:00Z')], pendente: false });
  assertEquals(await rodadaDosLembretes(f.porta), ['peca_ja_resolvida']);
  assertEquals(f.envios.length, 0);
  assertEquals(f.itens[0].estado, 'cancelado');
});

Deno.test('lembrete: fora do horário e grupo que não confere não saem', async () => {
  const fora = portaFalsa({ agora: Date.parse('2026-12-15T22:00:00Z'), pecas: [peca('p1', '2026-12-14T15:00:00Z')] });
  assertEquals(await rodadaDosLembretes(fora.porta), ['fora_do_horario']);
  const outro = portaFalsa({ pecas: [{ ...peca('p1', '2026-12-14T15:00:00Z'), client_id: OUTRO }] });
  assertEquals(await rodadaDosLembretes(outro.porta), ['grupo_nao_confere']);
  assertEquals(outro.envios.length, 0);
});

Deno.test('lembrete: erro do banco segura o grupo (falha fechada)', async () => {
  const f = portaFalsa({ pecas: [peca('p1', '2026-12-14T15:00:00Z')] });
  f.porta.pecaAindaPendente = () => Promise.reject(new Error('banco fora'));
  assertEquals(await rodadaDosLembretes(f.porta), ['lembrete_segurado']);
  assertEquals(f.envios.length, 0);
});

Deno.test('semelhança barra pergunta igual ou parecida', () => {
  assert(semelhanca('Vocês têm fotos novas da loja?', 'tem fotos novas da loja?') >= 0.6);
  assert(semelhanca('Qual o horário de funcionamento no Natal?', 'Mandem fotos do cardápio novo') < 0.6);
});

Deno.test('barreira: repetida em 7 dias, já no cérebro, proibida e Jev falhou', async () => {
  assertEquals((await barreira(portaFalsa({ recentes: ['Tem fotos novas da loja?'] }).porta, CLI, G, 'Vocês têm fotos novas da loja?')), { ok: false, motivo: 'repetida_7_dias' });
  assertEquals((await barreira(portaFalsa({ sabido: ['Horário de funcionamento no Natal: 9h às 14h'] }).porta, CLI, G, 'Qual o horário de funcionamento no Natal?')), { ok: false, motivo: 'ja_no_cerebro' });
  assertEquals((await barreira(portaFalsa().porta, CLI, G, 'Pode confirmar o pagamento do boleto?')).ok, false);
  const jevFora = portaFalsa({ sabido: ['Outro fato qualquer'], jev: () => Promise.reject(new Error('jev fora')) });
  assertEquals(await barreira(jevFora.porta, CLI, G, 'Vai ter promoção de verão?'), { ok: false, motivo: 'jev_falhou' });
  assertEquals((await barreira(portaFalsa().porta, CLI, G, 'Vai ter promoção de verão?')).ok, true);
});

Deno.test('entrada do Nexo: autenticada, idempotente e isolada por cliente', async () => {
  const f = portaFalsa();
  const pedido = { client_id: CLI, origem: 'nexo_acq_11', idempotency_key: 'acq11-teste-0001', texto: 'Vai ter promoção de verão?' };
  assertEquals(await enfileirar(pedido, {}, f.porta, false), { ok: false, motivo: 'flag_desligada' });
  const a = await enfileirar(pedido, {}, f.porta, true);
  const b = await enfileirar(pedido, {}, f.porta, true);
  assert(a.ok && b.ok);
  assertEquals(b.ok && b.repetido, true);
  assertEquals(f.itens.length, 1);
  assertEquals(await enfileirar({ ...pedido, client_id: OUTRO }, {}, f.porta, true), { ok: false, motivo: 'sem_acesso' });
  assertEquals(await enfileirar(pedido, {}, portaFalsa({ acesso: false }).porta, true), { ok: false, motivo: 'sem_acesso' });
  assertEquals(await enfileirar({ ...pedido, extra: 1 }, {}, f.porta, true), { ok: false, motivo: 'entrada_invalida' });
  assertEquals(await enfileirar({ ...pedido, origem: 'qualquer' }, {}, f.porta, true), { ok: false, motivo: 'entrada_invalida' });
  // Mesma pergunta por outra origem (ACQ-03) é barrada como repetida.
  assertEquals(await enfileirar({ ...pedido, origem: 'nexo_acq_03', idempotency_key: 'acq03-teste-0001' }, {}, f.porta, true), { ok: false, motivo: 'repetida_7_dias' });
});

Deno.test('diário: junta comuns num envio por dia; lembretes ficam separados', async () => {
  const f = portaFalsa({ pecas: [peca('p1', '2026-12-14T15:00:00Z')] });
  await enfileirar({ client_id: CLI, origem: 'nexo_acq_11', idempotency_key: 'acq11-teste-0001', texto: 'Vai ter promoção de verão?' }, {}, f.porta, true);
  await enfileirar({ client_id: CLI, origem: 'nexo_acq_03', idempotency_key: 'acq03-teste-0002', texto: 'Mandem fotos do cardápio novo quando puderem' }, {}, f.porta, true);
  const r = await rodadaDaFila(f.porta, [G], true);
  assertEquals(r, ['lembrete_d1', 'diario_2']);
  assertEquals(f.envios.map((e) => e.tipo), ['lembrete_aprovacao', 'diario']);
  assert(f.envios[1].texto.startsWith('Pessoal, duas coisas'));
  assertEquals(await rodadaDoDiario(f.porta, [G]), []);
  await enfileirar({ client_id: CLI, origem: 'nexo_acq_11', idempotency_key: 'acq11-teste-0003', texto: 'Qual o horário no feriado de Ano Novo?' }, {}, f.porta, true);
  assertEquals(await rodadaDoDiario(f.porta, [G]), ['diario_ja_saiu']);
  assertEquals(f.envios.length, 2);
});

Deno.test('texto do diário é curto e sem travessão', () => {
  assertEquals(textoDoDiario(['Uma coisa só — rápida']), 'Uma coisa só, rápida');
  assertEquals(textoDoDiario(['a', 'b', 'c', 'd']).split('\n').length, 4);
});

import { selecionarPorGrupo } from './intermediador.ts';
import { textoComNumeros } from './intermediador-fila-banco.ts';

Deno.test('feriados de fim de ano, Paixão e janela brasileira', () => {
  assertEquals(somarDiasUteis('2026-12-24',1), '2026-12-28');
  assertEquals(somarDiasUteis('2026-12-31',1), '2027-01-04');
  assertEquals(somarDiasUteis('2027-03-25',1), '2027-03-29');
  assert(!emJanelaDoLembrete(Date.parse('2026-12-25T15:00:00Z')));
  assert(emJanelaDoLembrete(Date.parse('2026-12-15T12:00:00Z')));
  assertEquals(marcoDevido('invalida',TER_10H),null);
});
Deno.test('mesma peça em D+1 e D+7 com recibo, sem perder outra peça do grupo', async () => {
  const f = portaFalsa({pecas:[peca('p1','2026-12-14T13:00:00Z'),peca('p2','2026-12-14T14:00:00Z')]});
  let agora = TER_10H;
  f.porta.agora = () => agora;
  await rodadaDosLembretes(f.porta);
  f.itens[0].estado = 'enviado';
  agora += 16*60_000;
  await rodadaDosLembretes(f.porta);
  assertEquals(f.envios.length,2);
  f.itens[1].estado = 'enviado';
  agora = Date.parse('2026-12-23T13:00:00Z');
  assertEquals(await rodadaDosLembretes(f.porta),['lembrete_d7']);
  assertEquals(f.envios.length,3);
  assertEquals(f.itens[2].marco,7);
});
Deno.test('erro de preparação nunca confirma envio', async () => {
  const f = portaFalsa({pecas:[peca('p1','2026-12-14T13:00:00Z')]});
  f.porta.criarEnvio = async () => { throw new Error('sem banco'); };
  assertEquals(await rodadaDosLembretes(f.porta),['lembrete_segurado']);
  assert(!f.itens.some(i=>i.estado==='enviado'));
});
Deno.test('seleção final preserva reativas, separa grupos e segura o segundo comum', () => {
  const e = (tipo:string, chat_id=G) => ({tipo, chat_id, criado_em:'2026-12-15T13:00:00Z', destino:'grupo'});
  const lista = [e('diario'),e('pergunta'),e('lembrete_aprovacao'),e('resposta'),e('diario','outro')];
  assertEquals(selecionarPorGrupo(lista,new Map()).envios,lista.slice(2));
  assertEquals(selecionarPorGrupo(lista.slice(0,2),new Map([[G,1]])).envios,[]);
  assertEquals(selecionarPorGrupo(lista.slice(0,2),null).envios,[]);
});
Deno.test('prévia por nome, ponte por menção, link só da peça', () => {
  const p=peca('p1','2026-12-14T13:00:00Z');
  const t=textoDoLembrete(p,1)!;
  assert(textoComNumeros(t,p.marcar).startsWith('@5500000000001,'));
  assert(!linkOficial('https://aceleriq.online/aprovacoes?peca=p1&outro=x'));
  assert(!linkOficial('https://externo.aceleriq.online/aprovacoes?peca=p1'));
});
