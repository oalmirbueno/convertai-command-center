// MCP 2.51.0: oportunidade registrada no Hype do Mês. Sem rede e sem Supabase.
// A escrita roda com as portas trocadas (a RPC vira um banco de mentira que imita a unicidade do banco de
// verdade); a leitura roda sobre um banco falso encadeável. A corrida de verdade (duas transações) e as
// guardas do banco estão em docs/mesa/HYPE-OPORTUNIDADES-teste.sql e -teste-concorrencia.sql.
import { assert, assertEquals, assertRejects, assertStringIncludes } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import type { AuthContext } from '../../_shared/mcp-auth.ts';
import { assertClientAccess, DataScopeError } from '../../_shared/mcp-auth.ts';
import { canInvoke, canUseToolWithDataScope, GRANULAR_SCOPE_BY_TOOL, TOOL_MAP } from '../../_shared/mcp-tools.ts';
import { CLIENT_SCOPED_LEGACY_TOOLS } from '../../_shared/mcp-security.ts';
import { MCP_VERSION } from '../../_shared/mcp-release.ts';
import {
  conferirFonte,
  conferirOportunidade,
  DESTINOS_DA_OPORTUNIDADE,
  segundaDaSemanaDe,
} from '../../_shared/hype-oportunidades.ts';
import {
  FERRAMENTAS_DO_HYPE,
  NADA_DISPARADO,
  NOME_REGISTRAR_OPORTUNIDADE,
  registrarOportunidadeDoHype,
  registrarOportunidadeSchema,
  type EntradaDoRegistro,
  type PortaDoRegistro,
} from './hype-oportunidades.ts';
import { rpcComoPessoa } from './mcp-mesas-acoes.ts';
import { RPCS_DA_PONTE } from './mcp-mesas-ponte.ts';
import { FERRAMENTAS_POR_AREA } from './guia-do-painel.ts';
import { ErroDaFerramenta } from './robustez.ts';
import { hypeDoMes, semConferirClienteNoTeste, usarBancoDeTeste } from './painel-leituras.ts';

const CLIENTE_A = '11111111-1111-4111-8111-111111111111';
const CLIENTE_B = '22222222-2222-4222-8222-222222222222';
const PESSOA = '99999999-9999-4999-8999-999999999999';
// 02/12/2026 é quarta; a semana começa na segunda 30/11.
const HOJE = '2026-12-02';
const SEMANA = '2026-11-30';
const PROXIMA = '2026-12-07';

function ctx(escopo: Partial<AuthContext['dataScope']> = {}, scopes: string[] = ['mesas:write']): AuthContext {
  return {
    keyId: 'key-do-radar',
    keyName: 'radar',
    scopes,
    origin: null,
    dataScope: { unrestricted: true, clientIds: [], principalUserId: PESSOA, source: 'api_key', ...escopo },
    resultRefHolder: {},
  };
}
const restrito = (...clientes: string[]) => ctx({ unrestricted: false, clientIds: clientes });

const entrada = (mais: Partial<EntradaDoRegistro> = {}): EntradaDoRegistro => ({
  client_id: CLIENTE_A,
  semana: SEMANA,
  titulo: 'Feriado prolongado na cidade',
  tipo: 'hype',
  nota: 8.5,
  fonte: 'https://Exemplo.test/noticia/feriado#comentarios',
  data_fonte: '2026-12-01',
  validade: '2026-12-08',
  destino: 'Orion',
  gancho: 'Seu fim de semana começa na quinta',
  ...mais,
});

type Chamada = { nome: string; args: Record<string, unknown>; pessoa: string | null };

/**
 * Banco de mentira: imita a função mesa_hype_registrar_oportunidade no que importa aqui. Uma linha por
 * (client_id, fonte, titulo), em qualquer semana; quem chega depois recebe a que existe; nunca altera.
 * `semAcesso` são os clientes que a "pessoa" não alcança (a recusa 42501 do banco).
 */
function bancoDeMentira(semAcesso: string[] = []) {
  const linhas: Record<string, unknown>[] = [];
  const chamadas: Chamada[] = [];
  const conferidos: string[] = [];
  const porta: PortaDoRegistro = {
    // A fronteira de verdade da credencial (assertClientAccess), sem a consulta de existência do cliente.
    conferirCliente: (clientId, c) => {
      conferidos.push(clientId);
      assertClientAccess(c, clientId);
      return Promise.resolve();
    },
    rpc: async (nome, args, c) => {
      chamadas.push({ nome, args, pessoa: c.dataScope.principalUserId });
      await Promise.resolve(); // devolve a vez: chamadas simultâneas se cruzam aqui
      if (semAcesso.includes(String(args.p_client_id))) {
        throw new Error(`mesa:rpc_recusada ${nome}: cliente não encontrado ou sem acesso a este cliente`);
      }
      const existente = linhas.find((l) => l.client_id === args.p_client_id && l.fonte === args.p_fonte && l.titulo === args.p_titulo);
      if (existente) return { criada: false, ja_existia: true, oportunidade: existente };
      const nova = {
        id: crypto.randomUUID(),
        client_id: args.p_client_id,
        semana: args.p_semana,
        titulo: args.p_titulo,
        tipo: args.p_tipo,
        nota: args.p_nota,
        fonte: args.p_fonte,
        data_fonte: args.p_data_fonte,
        validade: args.p_validade,
        destino: args.p_destino,
        gancho: args.p_gancho,
        criado_por: c.dataScope.principalUserId,
        criado_em: `2026-12-02T12:00:0${linhas.length}.000Z`,
      };
      linhas.push(nova);
      return { criada: true, ja_existia: false, oportunidade: nova };
    },
    hoje: () => HOJE,
  };
  return { porta, linhas, chamadas, conferidos };
}

// deno-lint-ignore no-explicit-any
type Resposta = any;

// ───────────────────────────────────────────── regras puras

Deno.test('semana: começa na segunda-feira e o domingo pertence à semana que começou seis dias antes', () => {
  assertEquals(segundaDaSemanaDe('2026-12-02'), '2026-11-30');
  assertEquals(segundaDaSemanaDe('2026-11-30'), '2026-11-30');
  assertEquals(segundaDaSemanaDe('2026-12-06'), '2026-11-30', 'domingo');
  assertEquals(segundaDaSemanaDe('2026-12-07'), '2026-12-07');
  const naTerca = conferirOportunidade({ ...entrada(), semana: '2026-12-01' }, HOJE);
  assert(naTerca.ok === false);
  assertStringIncludes(naTerca.problemas.join(' '), 'segunda-feira');
  assertStringIncludes(naTerca.problemas.join(' '), '2026-11-30', 'a recusa ensina a segunda certa');
});

Deno.test('fonte: só https público, sem usuário e senha; sai normalizada e sem o #trecho', () => {
  assertEquals(conferirFonte('https://Exemplo.test/a?b=1#c'), { ok: true, url: 'https://exemplo.test/a?b=1' });
  for (const ruim of ['http://exemplo.test/a', 'ftp://exemplo.test/a', 'javascript:alert(1)', 'https://usuario:senha@exemplo.test/a', 'https://localhost/a', 'exemplo.test/a', '', '   ']) {
    assert(conferirFonte(ruim).ok === false, `devia recusar: ${ruim}`);
  }
  assert(conferirFonte(`https://exemplo.test/${'a'.repeat(1100)}`).ok === false, 'URL longa demais');
});

Deno.test('entrada: devolve todos os problemas de uma vez e aceita o destino como a casa escreve', () => {
  const ok = conferirOportunidade(entrada({ titulo: '  Feriado   prolongado na cidade ', destino: 'TRAFE', tipo: 'Nicho', nota: 7.26 }), HOJE);
  assert(ok.ok === true);
  assertEquals(ok.valor.titulo, 'Feriado prolongado na cidade');
  assertEquals(ok.valor.destino, 'trafe');
  assertEquals(ok.valor.tipo, 'nicho');
  assertEquals(ok.valor.nota, 7.3);
  assertEquals(ok.valor.fonte, 'https://exemplo.test/noticia/feriado');

  const ruim = conferirOportunidade(entrada({ tipo: 'viral', destino: 'radar', nota: 11, fonte: 'http://x.test', data_fonte: '2026-12-09', validade: '2026-11-01', gancho: 'a', titulo: 'x' }), HOJE);
  assert(ruim.ok === false);
  const texto = ruim.problemas.join(' | ');
  for (const campo of ['titulo:', 'gancho:', 'tipo:', 'destino:', 'nota:', 'fonte:', 'data_fonte:', 'validade:']) assertStringIncludes(texto, campo);
  // Data que não existe no calendário e semana longe demais.
  assert(conferirOportunidade(entrada({ validade: '2026-02-30' }), HOJE).ok === false);
  assert(conferirOportunidade(entrada({ semana: '2028-01-03', validade: '2028-01-09' }), HOJE).ok === false);
  // "Já venceu" não é decidido aqui: o banco decide, para repetir um registro antigo continuar sendo replay.
  assert(conferirOportunidade(entrada({ semana: '2026-11-23', data_fonte: '2026-11-23', validade: '2026-11-25' }), HOJE).ok === true);
  assertEquals([...DESTINOS_DA_OPORTUNIDADE], ['orion', 'vega', 'corte', 'gancho', 'trafe', 'prisma']);
});

// ───────────────────────────────────────────── registro e deduplicação

Deno.test('registrar: caminho feliz chama só a RPC do hype, como a pessoa da credencial, com a entrada normalizada', async () => {
  const b = bancoDeMentira();
  const c = ctx();
  const r = await registrarOportunidadeDoHype(entrada(), c, b.porta) as Resposta;
  assertEquals(b.chamadas.length, 1, 'uma chamada só: nada de mesa, geração ou mensagem');
  assertEquals(b.chamadas[0].nome, 'mesa_hype_registrar_oportunidade');
  assertEquals(b.chamadas[0].pessoa, PESSOA);
  assertEquals(b.chamadas[0].args, {
    p_client_id: CLIENTE_A,
    p_semana: SEMANA,
    p_titulo: 'Feriado prolongado na cidade',
    p_tipo: 'hype',
    p_fonte: 'https://exemplo.test/noticia/feriado',
    p_data_fonte: '2026-12-01',
    p_validade: '2026-12-08',
    p_destino: 'orion',
    p_gancho: 'Seu fim de semana começa na quinta',
    p_nota: 8.5,
  });
  assert(!Object.keys(b.chamadas[0].args).some((k) => /operador|operator|slug|autor|criado_por/.test(k)), 'o autor nunca vai como parâmetro');
  assertEquals(r.ok, true);
  assertEquals(r.criada, true);
  assertEquals(r.ja_existia, false);
  assertEquals(r.oportunidade.criado_por, PESSOA);
  assertEquals(r.oportunidade.destino_rotulo, 'Orion');
  assertEquals(r.oportunidade.vencida, false);
  assertEquals(r.ref, `mesa_hype_oportunidade:${r.oportunidade.id}`);
  assertEquals(c.resultRefHolder?.value, r.ref);
  assertStringIncludes(r.semana_comeca_em, 'segunda-feira');
  for (const [k, v] of Object.entries(NADA_DISPARADO)) assertEquals(r[k], v);
  assertEquals(r.feito_por.principal, 'key-do-radar');
});

Deno.test('registrar: a mesma fonte e o mesmo título não criam outra, nem em outra semana, e nada é sobrescrito', async () => {
  const b = bancoDeMentira();
  const primeira = await registrarOportunidadeDoHype(entrada(), ctx(), b.porta) as Resposta;
  const repetida = await registrarOportunidadeDoHype(entrada(), ctx(), b.porta) as Resposta;
  assertEquals(repetida.criada, false);
  assertEquals(repetida.ja_existia, true);
  assertEquals(repetida.oportunidade.id, primeira.oportunidade.id);
  assertEquals(repetida.campos_diferentes, []);

  // Outra semana, outro gancho, outro destino, outra nota; título com espaço e fonte com outro #trecho.
  const outraSemana = await registrarOportunidadeDoHype(entrada({
    semana: PROXIMA, validade: '2026-12-13', titulo: ' Feriado  prolongado na cidade', fonte: 'https://exemplo.test/noticia/feriado#topo',
    gancho: 'Outro gancho, que não pode entrar', destino: 'trafe', nota: 2, tipo: 'nicho',
  }), ctx(), b.porta) as Resposta;
  assertEquals(outraSemana.criada, false, 'entre semanas: a chave não tem semana');
  assertEquals(outraSemana.oportunidade.id, primeira.oportunidade.id);
  assertEquals(outraSemana.oportunidade.semana, SEMANA, 'a semana de antes');
  assertEquals(outraSemana.oportunidade.gancho, 'Seu fim de semana começa na quinta', 'o gancho de antes');
  assertEquals(outraSemana.oportunidade.destino, 'orion');
  assertEquals(outraSemana.oportunidade.nota, 8.5);
  assertEquals([...outraSemana.campos_diferentes].sort(), ['destino', 'gancho', 'nota', 'semana', 'tipo', 'validade']);
  assertStringIncludes(outraSemana.aviso, 'NÃO foi alterada');
  assertEquals(b.linhas.length, 1);

  // Outro título na mesma fonte, ou a mesma oportunidade para outro cliente, é outra linha.
  assertEquals((await registrarOportunidadeDoHype(entrada({ titulo: 'Trânsito muda no feriado' }), ctx(), b.porta) as Resposta).criada, true);
  assertEquals((await registrarOportunidadeDoHype(entrada({ client_id: CLIENTE_B }), ctx(), b.porta) as Resposta).criada, true);
  assertEquals(b.linhas.length, 3);
});

Deno.test('registrar: chamadas iguais ao mesmo tempo (e em semanas diferentes) criam uma só', async () => {
  const b = bancoDeMentira();
  const respostas = await Promise.all([
    registrarOportunidadeDoHype(entrada(), ctx(), b.porta),
    registrarOportunidadeDoHype(entrada(), ctx(), b.porta),
    registrarOportunidadeDoHype(entrada({ semana: PROXIMA, validade: '2026-12-13' }), ctx(), b.porta),
    registrarOportunidadeDoHype(entrada(), ctx(), b.porta),
  ]) as Resposta[];
  assertEquals(b.chamadas.length, 4, 'o MCP não guarda estado: toda chamada vai ao banco, que decide');
  assertEquals(respostas.filter((r) => r.criada).length, 1);
  assertEquals(new Set(respostas.map((r) => r.oportunidade.id)).size, 1);
  assertEquals(b.linhas.length, 1);
});

Deno.test('registrar: entrada ruim é recusada antes de conferir cliente e antes do banco', async () => {
  const b = bancoDeMentira();
  for (const ruim of [
    entrada({ semana: '2026-12-01' }),
    entrada({ fonte: 'http://exemplo.test/x' }),
    entrada({ destino: 'radar' }),
    entrada({ tipo: 'viral' }),
    entrada({ validade: '2026-11-20' }),
    entrada({ data_fonte: '2026-12-20', validade: '2026-12-25' }),
  ]) {
    await assertRejects(() => registrarOportunidadeDoHype(ruim, ctx(), b.porta), Error, 'Invalid input');
  }
  assertEquals(b.conferidos.length, 0);
  assertEquals(b.chamadas.length, 0);

  // O formato é fechado: não existe campo de operador, de slug nem de autor para assinar como outro.
  for (const extra of [{ operator: 'radar' }, { operador: 'radar' }, { slug: 'radar' }, { criado_por: PESSOA }, { idempotency_key: 'chave-qualquer' }]) {
    assert(!registrarOportunidadeSchema.safeParse({ ...entrada(), ...extra }).success, JSON.stringify(extra));
  }
  assert(!registrarOportunidadeSchema.safeParse({ ...entrada(), nota: 11 }).success);
  assert(!registrarOportunidadeSchema.safeParse({ ...entrada(), client_id: 'nao-e-uuid' }).success);
  const { nota: _n, ...semNota } = entrada();
  assert(registrarOportunidadeSchema.safeParse(semNota).success, 'nota é opcional');
  const ferramenta = FERRAMENTAS_DO_HYPE[0];
  await assertRejects(() => ferramenta.handler({ ...entrada(), operator: 'radar' }, ctx()), Error, 'Invalid input');
  await assertRejects(() => ferramenta.handler({ client_id: CLIENTE_A }, ctx()), Error, 'Invalid input');
});

// ───────────────────────────────────────────── ACL

Deno.test('ACL: cliente fora do escopo da credencial não chega ao banco', async () => {
  const b = bancoDeMentira();
  await assertRejects(() => registrarOportunidadeDoHype(entrada({ client_id: CLIENTE_B }), restrito(CLIENTE_A), b.porta), DataScopeError);
  await assertRejects(() => registrarOportunidadeDoHype(entrada(), restrito(), b.porta), DataScopeError, undefined, 'escopo vazio fecha tudo');
  assertEquals(b.chamadas.length, 0);
  assertEquals(b.linhas.length, 0);
  // Dentro do escopo, passa.
  assertEquals((await registrarOportunidadeDoHype(entrada(), restrito(CLIENTE_A), b.porta) as Resposta).criada, true);
});

Deno.test('ACL: a recusa do banco (pessoa sem acesso ao cliente) sobe e nada é gravado', async () => {
  const b = bancoDeMentira([CLIENTE_B]);
  await assertRejects(() => registrarOportunidadeDoHype(entrada({ client_id: CLIENTE_B }), ctx(), b.porta), Error, 'sem acesso a este cliente');
  assertEquals(b.chamadas.length, 1, 'a credencial alcança (irrestrita), mas a pessoa não: quem decide é o banco');
  assertEquals(b.linhas.length, 0);
});

Deno.test('ACL: sem pessoa não há registro (chave sem dono e OAuth sem sessão), e nunca cai na chave de serviço', async () => {
  const porta: PortaDoRegistro = { conferirCliente: () => Promise.resolve(), rpc: rpcComoPessoa, hoje: () => HOJE };
  const chaveSemDono = ctx({ source: 'api_key', principalUserId: null });
  await assertRejects(() => registrarOportunidadeDoHype(entrada(), chaveSemDono, porta), Error, 'mesa:exige_oauth');
  const oauthSemSessao = ctx({ source: 'oauth' });
  await assertRejects(() => registrarOportunidadeDoHype(entrada(), oauthSemSessao, porta), Error, 'mesa:exige_oauth');
});

Deno.test('sem a migração aplicada, a escrita responde aguardando_migracao e não finge que gravou', async () => {
  const porta: PortaDoRegistro = {
    conferirCliente: () => Promise.resolve(),
    rpc: () => Promise.reject(new Error('mesa:rpc_recusada mesa_hype_registrar_oportunidade: Could not find the function public.mesa_hype_registrar_oportunidade(p_client_id) in the schema cache')),
    hoje: () => HOJE,
  };
  const e = await assertRejects(() => registrarOportunidadeDoHype(entrada(), ctx(), porta), ErroDaFerramenta);
  assertEquals((e as ErroDaFerramenta).codigo, 'aguardando_migracao');
  assertEquals((e as ErroDaFerramenta).transitorio, false);
});

// ───────────────────────────────────────────── catálogo

Deno.test('catálogo: ação da Mesa com mesas:write, fora da lista de restritos, sem campo de operador e sem alargar escopo', () => {
  assertEquals(MCP_VERSION, '2.51.0');
  const t = TOOL_MAP.get(NOME_REGISTRAR_OPORTUNIDADE);
  assert(t, 'a ferramenta está no catálogo');
  assertEquals([...t.scopes], ['mesas:write'], 'o mesmo escopo das outras ações da Mesa, e só ele');
  assertEquals(GRANULAR_SCOPE_BY_TOOL[NOME_REGISTRAR_OPORTUNIDADE], 'mesas:write');
  assertEquals(t.annotations?.readOnlyHint, false);
  assertEquals(t.annotations?.destructiveHint, false);
  assert(!canInvoke(ctx({}, ['aceleriq:read']), t), 'leitura não registra');
  assert(!canInvoke(ctx({}, ['editorial:write']), t), 'outro escopo de escrita não registra');
  assert(canInvoke(ctx({}, ['mesas:write']), t));
  assert(canInvoke(ctx({}, ['aceleriq:write']), t), 'aceleriq:write já expandia para mesas:write');
  // Como as outras ações da Mesa (e como a leitura aceleriq_mesa_hype): credencial restrita a cliente não alcança.
  assert(!canUseToolWithDataScope(restrito(CLIENTE_A), t));
  assert(!(CLIENT_SCOPED_LEGACY_TOOLS as readonly string[]).includes(NOME_REGISTRAR_OPORTUNIDADE));
  assert(!canUseToolWithDataScope(restrito(CLIENTE_A), TOOL_MAP.get('aceleriq_mesa_hype')!));

  const esquema = t.inputSchema as { additionalProperties: boolean; required: string[]; properties: Record<string, { enum?: string[] }> };
  assertEquals(esquema.additionalProperties, false);
  assertEquals(Object.keys(esquema.properties).sort(), ['client_id', 'data_fonte', 'destino', 'fonte', 'gancho', 'nota', 'semana', 'tipo', 'titulo', 'validade']);
  assertEquals([...esquema.required].sort(), ['client_id', 'data_fonte', 'destino', 'fonte', 'gancho', 'semana', 'tipo', 'titulo', 'validade']);
  assertEquals(esquema.properties.tipo.enum, ['hype', 'nicho']);
  assertEquals(esquema.properties.destino.enum, ['Orion', 'Vega', 'Corte', 'Gancho', 'Trafe', 'Prisma', 'orion', 'vega', 'corte', 'gancho', 'trafe', 'prisma']);
  assertStringIncludes(t.description, 'segunda-feira');
  assertStringIncludes(t.description, 'OAuth');
  assert(!/[–—]/.test(t.description + (t.title ?? '')), 'sem travessão');

  assert((RPCS_DA_PONTE as readonly string[]).includes('mesa_hype_registrar_oportunidade'));
  assert(FERRAMENTAS_POR_AREA.mesa.includes(NOME_REGISTRAR_OPORTUNIDADE));
  // A leitura continua só leitura.
  assertEquals(TOOL_MAP.get('aceleriq_mesa_hype')!.annotations?.readOnlyHint, true);
});

// ───────────────────────────────────────────── leitura (legado e oportunidades)

interface Consulta { tabela: string; select: string; filtros: Array<[string, unknown[]]> }
type Linhas = { data?: unknown; error?: { code?: string; message?: string } | null };

function bancoFalso(responder: (c: Consulta) => Linhas) {
  const consultas: Consulta[] = [];
  return {
    consultas,
    from(tabela: string) {
      const c: Consulta = { tabela, select: '', filtros: [] };
      consultas.push(c);
      const q: Record<string, unknown> = {};
      for (const m of ['eq', 'is', 'in', 'gte', 'lte', 'order', 'limit']) q[m] = (...args: unknown[]) => { c.filtros.push([m, args]); return q; };
      q.select = (cols: string) => { c.select = cols; return q; };
      q.then = (ok: (r: unknown) => unknown, erro?: (e: unknown) => unknown) => {
        const r = responder(c);
        return Promise.resolve({ data: r.data ?? null, error: r.error ?? null }).then(ok, erro);
      };
      return q;
    },
  };
}

// Uma leitura gerada "de antes": itens sem `tipo` (pesquisa antiga) e com campos que o enxuto corta.
const GERADA_ANTIGA = {
  id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  semana: '2026-11-23',
  resumo: 'Semana de vitrine.',
  criado_em: '2026-11-24T15:00:00Z',
  itens: [
    { titulo: 'Dia do café', nota: 8, fonte: 'https://fonte.test/cafe', por_que: 'x'.repeat(300), o_que_e: 'não entra no enxuto' },
    { titulo: 'Decoração da vitrine', tipo: 'nicho', sinal: 'Busca por ambientes reais' },
  ],
};

/** O que a leitura devolvia antes desta versão (painel-leituras.ts da 2.50.0), para a semana acima. */
function semanaDeAntes(completo: boolean) {
  return {
    semana: GERADA_ANTIGA.semana,
    resumo: GERADA_ANTIGA.resumo,
    itens: completo ? GERADA_ANTIGA.itens : [
      { titulo: 'Dia do café', nota: 8, por_que: `${'x'.repeat(159)}…`, fonte: 'https://fonte.test/cafe' },
      { titulo: 'Decoração da vitrine', tipo: 'nicho' },
    ],
    total: 2,
  };
}

const oportunidade = (mais: Record<string, unknown> = {}) => ({
  id: crypto.randomUUID(), client_id: CLIENTE_A, semana: '2026-11-23', titulo: 'Feriado prolongado na cidade', tipo: 'hype', nota: 8.5,
  fonte: 'https://exemplo.test/noticia/feriado', data_fonte: '2026-11-22', validade: '2099-12-31', destino: 'orion',
  gancho: 'Seu fim de semana começa na quinta', criado_por: PESSOA, criado_em: '2026-11-24T10:00:00Z', ...mais,
});

async function comBanco<T>(responder: (c: Consulta) => Linhas, fazer: (b: ReturnType<typeof bancoFalso>) => Promise<T>): Promise<T> {
  semConferirClienteNoTeste(true);
  const b = bancoFalso(responder);
  usarBancoDeTeste(() => b);
  try {
    return await fazer(b);
  } finally {
    usarBancoDeTeste(null);
    semConferirClienteNoTeste(false);
  }
}

Deno.test('leitura de legado: sem a tabela de oportunidades, o que já vinha sai igual ao de antes', async () => {
  for (const detalhe of ['enxuto', 'completo'] as const) {
    await comBanco(
      (c) => (c.tabela === 'mesa_hypes' ? { data: [GERADA_ANTIGA] } : { error: { code: 'PGRST205', message: "Could not find the table 'public.mesa_hype_oportunidades' in the schema cache" } }),
      async (b) => {
        const r = await hypeDoMes({ client_id: CLIENTE_A, detalhe }, ctx()) as Resposta;
        const antes = semanaDeAntes(detalhe === 'completo');
        assertEquals(r.client_id, CLIENTE_A);
        assertEquals(r.detalhe, detalhe);
        assertEquals(r.semanas.length, 1);
        for (const campo of ['semana', 'resumo', 'itens', 'total'] as const) assertEquals(r.semanas[0][campo], antes[campo], `${detalhe}: ${campo}`);
        assertEquals(r.trending, 'Manchetes em alta (Google Notícias) saem ao vivo na tela do Mês, aba Hype > Trending.');
        assertEquals(r.aviso, null, 'o aviso de antes não muda por causa das oportunidades');
        // O que entrou é só acréscimo.
        assertEquals(r.semanas[0].gerada, true);
        assertEquals(r.semanas[0].oportunidades, []);
        assertEquals(r.semanas[0].total_oportunidades, 0);
        assertStringIncludes(r.aviso_das_oportunidades, 'migração pendente');
        // A leitura gerada é consultada como antes: mesmas colunas, cliente, ordem e limite.
        const gerada = b.consultas.find((c) => c.tabela === 'mesa_hypes')!;
        assertEquals(gerada.select, 'id, semana, itens, resumo, criado_em');
        assertEquals(gerada.filtros, [['eq', ['client_id', CLIENTE_A]], ['order', ['semana', { ascending: false }]], ['limit', [2]]]);
      },
    );
  }
});

Deno.test('leitura: erro ou falta de permissão nas oportunidades não derruba a leitura gerada', async () => {
  await comBanco(
    (c) => (c.tabela === 'mesa_hypes' ? { data: [GERADA_ANTIGA] } : { error: { code: '42501', message: 'permission denied for table mesa_hype_oportunidades' } }),
    async () => {
      const r = await hypeDoMes({ client_id: CLIENTE_A }, ctx()) as Resposta;
      assertEquals(r.semanas[0].total, 2);
      assertEquals(r.semanas[0].oportunidades, []);
      assertStringIncludes(r.aviso_das_oportunidades, 'veio só a leitura gerada');
    },
  );
});

Deno.test('leitura: oportunidade entra na semana gerada, e semana só com oportunidade aparece com gerada=false', async () => {
  const daSemanaGerada = oportunidade();
  const vencida = oportunidade({ titulo: 'Já passou', validade: '2020-01-06', nota: 9, fonte: 'https://exemplo.test/passou' });
  const semGeracao = oportunidade({ semana: SEMANA, titulo: 'Só registrada', destino: 'gancho', nota: null, fonte: 'https://exemplo.test/so-registrada', gancho: 'g'.repeat(220) });
  await comBanco(
    (c) => (c.tabela === 'mesa_hypes' ? { data: [GERADA_ANTIGA] } : { data: [semGeracao, vencida, daSemanaGerada] }),
    async (b) => {
      const r = await hypeDoMes({ client_id: CLIENTE_A }, ctx()) as Resposta;
      assertEquals(r.semanas.map((s: Resposta) => [s.semana, s.gerada]), [[SEMANA, false], ['2026-11-23', true]], 'mais recente primeiro');

      const [soRegistrada, gerada] = r.semanas;
      assertEquals(soRegistrada.resumo, null);
      assertEquals(soRegistrada.itens, []);
      assertEquals(soRegistrada.total, 0);
      assertEquals(soRegistrada.total_oportunidades, 1);
      assertEquals(soRegistrada.oportunidades[0].titulo, 'Só registrada');
      assertEquals(soRegistrada.oportunidades[0].destino, 'gancho');
      assertEquals(soRegistrada.oportunidades[0].gancho.length, 160, 'enxuto corta o gancho longo');

      // A leitura gerada segue inteira, e as oportunidades vêm à parte dos itens.
      assertEquals(gerada.itens, semanaDeAntes(false).itens);
      assertEquals(gerada.total, 2);
      assertEquals(gerada.total_oportunidades, 2);
      assertEquals(gerada.oportunidades.map((o: Resposta) => [o.titulo, o.vencida]), [['Feriado prolongado na cidade', false], ['Já passou', true]], 'a que vale antes da vencida, mesmo com nota menor');
      assertEquals(Object.keys(gerada.oportunidades[0]).sort(), ['data_fonte', 'destino', 'fonte', 'gancho', 'id', 'nota', 'registrada_em', 'tipo', 'titulo', 'validade', 'vencida']);
      assertStringIncludes(r.semana_comeca_em, 'segunda-feira');

      // Só as oportunidades deste cliente, e não mais antigas que a leitura gerada mais antiga devolvida.
      const consulta = b.consultas.find((c) => c.tabela === 'mesa_hype_oportunidades')!;
      assertEquals(consulta.filtros[0], ['eq', ['client_id', CLIENTE_A]]);
      assertEquals(consulta.filtros[1], ['gte', ['semana', '2026-11-23']]);
    },
  );

  // Completo: o gancho inteiro, o rótulo do destino e quem registrou.
  await comBanco(
    (c) => (c.tabela === 'mesa_hypes' ? { data: [] } : { data: [semGeracao] }),
    async (b) => {
      const r = await hypeDoMes({ client_id: CLIENTE_A, detalhe: 'completo' }, ctx()) as Resposta;
      assertEquals(r.semanas.length, 1, 'cliente sem nenhuma leitura gerada também vê a oportunidade');
      assertEquals(r.semanas[0].gerada, false);
      assertEquals(r.semanas[0].oportunidades[0].gancho.length, 220);
      assertEquals(r.semanas[0].oportunidades[0].destino_rotulo, 'Gancho');
      assertEquals(r.semanas[0].oportunidades[0].registrada_por, PESSOA);
      const consulta = b.consultas.find((c) => c.tabela === 'mesa_hype_oportunidades')!;
      assert(!consulta.filtros.some(([m]) => m === 'gte'), 'sem leitura gerada, não há corte por semana');
    },
  );
});

Deno.test('leitura: credencial restrita a outro cliente não lê hype nem oportunidade', async () => {
  await comBanco(() => ({ data: [] }), async (b) => {
    await assertRejects(() => hypeDoMes({ client_id: CLIENTE_B }, restrito(CLIENTE_A)), DataScopeError);
    assertEquals(b.consultas.length, 0);
  });
});
