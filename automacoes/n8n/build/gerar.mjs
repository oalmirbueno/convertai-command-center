// Gera o JSON importável do workflow ACQ-11 (n8n 2.42.x) a partir de lib/, config/ e contratos/.
// Gerador reduzido ao ACQ-11: os demais fluxos não existem nesta branch.
// O código dos nós Code é exatamente o mesmo de lib/ que os testes locais exercitam.
// Só gera arquivo local, sempre com active=false: não publica, não importa e não abre rede.
// Uso: node build/gerar.mjs [--ambiente pilot|test|production] [--saida workflows]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Flags de modo real e de troca de URL foram retiradas: recusar em vez de ignorar em silêncio.
const FLAGS_RECUSADAS = ['ao-vivo', 'teste-real', 'mcp-url', 'jev-url'];
const recusadas = process.argv.slice(2).filter((a) => FLAGS_RECUSADAS.some((f) => a === '--' + f || a.startsWith('--' + f + '=')));
if (recusadas.length) throw new Error('flag recusada neste gerador (só ACQ-11, offline): ' + recusadas.join(', '));
const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : d; };
const AMBIENTE = arg('ambiente', 'pilot');
const SAIDA = path.resolve(raiz, arg('saida', AMBIENTE === 'pilot' ? 'workflows' : 'workflows-' + AMBIENTE));
const ler = (rel) => fs.readFileSync(path.join(raiz, rel), 'utf8');
const AMBIENTES = JSON.parse(ler('config/ambientes.json'));
const CONTRATO = JSON.parse(ler('contratos/ferramentas.json'));
if (!AMBIENTES.ambientes[AMBIENTE]) throw new Error('ambiente desconhecido ' + AMBIENTE);
// Referência para a prova de hash (tools/verificar-acq11.py lê esta linha); não altera o gerado.
const ESCRITAS_DO_COMERCIAL = ['aceleriq_comercial_registrar_mensagem', 'aceleriq_comercial_avisar_caixa', 'aceleriq_update_opportunity', 'aceleriq_comercial_entrada_nova', 'aceleriq_comercial_cobrar', 'aceleriq_comercial_marcar_reuniao', 'aceleriq_comercial_registrar_fato'];

// e00 só como errorWorkflow nas settings; w11 é o próprio ACQ-11.
export const IDS = { e00: 'AcqE00ErrosComum', w11: 'Acq11MensagemSem' };
// Credenciais só por referência (nome). Os ids são os da instância local de teste; na importação
// em outra instância o n8n pede para escolher a credencial pelo nome.
export const CRED = {
  mcp: { httpBearerAuth: { id: 'AcqCredMcp000001', name: 'ACQ MCP Aceleriq (máquina n8n)' } },
  pg: { postgres: { id: 'AcqCredPg0000001', name: 'ACQ Estado (Postgres acq_n8n)' } },
  jev: { httpBearerAuth: { id: 'AcqCredTs0000001', name: 'TypeSafe Jev (servidor)' } },
};

// ---------------------------------------------------------------- código embutido
// ACQ-11 isolado (16/12): só os nós do workflow ACQ-11 (wf.id === IDS.w11) usam a lib nova
// lib/wf11-941abd51.js (com o mesmo cabeçalho lib/wf11.js) e um clone de AMBIENTES com os ajustes exclusivos dele.
// Os demais workflows (ex.: ACQ-15 com wf11+wf13+wf15) seguem com lib/wf11.js e AMBIENTES sem mudança.
const ACQ11_LIB = 'wf11-941abd51';
const ACQ11_GRUPOS_EXTRA = {
  'eae16e8d-174a-4f4c-9613-4944571f7235': 'DK - MKT - Aceleriq',
  '27d31f24-e40d-4f3a-bac1-f337fa243c6d': 'HS Consórcios - MKT - Aceleriq',
};
const ACQ11_CLIENTES_FORA = ['8801caa5-7505-44c9-9c14-e3019eace772', 'bad69252-05ad-4b80-ab76-4a0e9fd3c314', '3ba9540c-bc09-4026-b575-05fd0df4195f'];
function ambientesAcq11() {
  const c = JSON.parse(JSON.stringify(AMBIENTES));
  const e = c.ambientes[AMBIENTE];
  // Grupos extras só em produção; nunca nos ambientes de teste e piloto.
  if (AMBIENTE === 'production' && e.post_no_ar && e.post_no_ar.grupos) {
    for (const [k, v] of Object.entries(ACQ11_GRUPOS_EXTRA)) if (!(k in e.post_no_ar.grupos)) e.post_no_ar.grupos[k] = v;
  }
  if (e.mensagem_semana) e.mensagem_semana.clientes_fora = ACQ11_CLIENTES_FORA.slice();
  return c;
}

function codigo(libs, main, acq11 = false) {
  // O adaptador vai sempre: é nele que mora acqConfigEfetiva (o CFG de todo nó).
  const todas = ['nucleo', 'adaptador', ...libs.filter((n) => n !== 'adaptador' && n !== 'nucleo')];
  const fontes = todas.map((n) => `// ---- lib/${n}.js\n` + ler(`lib/${acq11 && n === 'wf11' ? ACQ11_LIB : n}.js`)).join('\n');
  // Trava: toda função acq* chamada no nó precisa estar definida no código embutido.
  const definidas = new Set([...fontes.matchAll(/^function (acq\w+)/gm)].map((m) => m[1]));
  const chamadas = [...new Set([...(main + ' acqConfigEfetiva(').matchAll(/\b(acq\w+)\s*\(/g)].map((m) => m[1]))];
  const faltando = chamadas.filter((f) => !definidas.has(f));
  if (faltando.length) throw new Error('nó Code chama função não embutida: ' + faltando.join(', '));
  return [
    '// Gerado por build/gerar.mjs — não edite aqui: edite automacoes/n8n/lib e gere de novo.',
    `const AMBIENTE = ${JSON.stringify(AMBIENTE)};`,
    `const AMBIENTES = ${JSON.stringify(acq11 ? ambientesAcq11() : AMBIENTES)};`,
    `const CONTRATO = ${JSON.stringify(CONTRATO)};`,
    fontes,
    'const CFG = acqConfigEfetiva(AMBIENTE, AMBIENTES);',
    '// ---- principal',
    main.trim(),
  ].join('\n');
}

// ---------------------------------------------------------------- construtor
class Wf {
  constructor(id, nome, descricao) { this.id = id; this.nome = nome; this.descricao = descricao; this.nodes = []; this.con = {}; this.col = 0; this.lanes = {}; }
  no(nome, type, typeVersion, parameters, extra = {}, lane = 0) {
    if (this.nodes.some((n) => n.name === nome)) throw new Error('nó repetido ' + nome);
    const x = 240 + (extra.col !== undefined ? extra.col : this.col++) * 260;
    delete extra.col;
    this.nodes.push({ id: deterministico(this.id + '|' + nome), name: nome, type, typeVersion, position: [x, 300 + lane * 220], parameters, ...extra });
    return nome;
  }
  liga(de, para, saida = 0, entrada = 0) {
    this.con[de] = this.con[de] || { main: [] };
    while (this.con[de].main.length <= saida) this.con[de].main.push([]);
    this.con[de].main[saida].push({ node: para, type: 'main', index: entrada });
  }
  cadeia(...nomes) { for (let i = 0; i < nomes.length - 1; i++) this.liga(nomes[i], nomes[i + 1]); }
  json() {
    return {
      id: this.id, name: this.nome, active: false, nodes: this.nodes, connections: this.con, pinData: {},
      settings: { executionOrder: 'v1', timezone: 'America/Sao_Paulo', saveManualExecutions: true, saveDataErrorExecution: 'all',
        saveDataSuccessExecution: 'all', callerPolicy: 'workflowsFromSameOwner',
        ...(this.id !== IDS.e00 ? { errorWorkflow: IDS.e00 } : {}) },
      meta: { templateCredsSetupCompleted: false, acq: { gerado_por: 'automacoes/n8n/build/gerar.mjs', ambiente: AMBIENTE, descricao: this.descricao } },
      tags: [],
    };
  }
}
function deterministico(s) {
  let h1 = 0x811c9dc5, h2 = 0x1234567;
  for (let i = 0; i < s.length; i++) { h1 = Math.imul(h1 ^ s.charCodeAt(i), 16777619) >>> 0; h2 = Math.imul(h2 + s.charCodeAt(i), 2246822519) >>> 0; }
  const hx = (h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0') + (h1 ^ h2).toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0'));
  return `${hx.slice(0, 8)}-${hx.slice(8, 12)}-4${hx.slice(13, 16)}-a${hx.slice(17, 20)}-${hx.slice(20, 32)}`;
}

// ---------------------------------------------------------------- nós comuns
const code = (wf, nome, libs, main, extra = {}, lane = 0) =>
  wf.no(nome, 'n8n-nodes-base.code', 2, { mode: 'runOnceForAllItems', language: 'javaScript', jsCode: codigo(libs, main, wf.id === IDS.w11) }, extra, lane);
const pg = (wf, nome, query, extra = {}, lane = 0) =>
  wf.no(nome, 'n8n-nodes-base.postgres', 2.7, { operation: 'executeQuery', query, options: { queryReplacement: '={{ $json.pg }}' } },
    { credentials: CRED.pg, retryOnFail: true, maxTries: 3, waitBetweenTries: 2000, ...extra }, lane);
const ferramenta = (wf, nome, extra = {}, lane = 0) =>
  wf.no(nome, 'n8n-nodes-base.executeWorkflow', 1.4, { source: 'database', workflowId: { __rl: true, mode: 'id', value: IDS.f00, cachedResultName: 'ACQ-00-Ferramenta-Aceleriq' }, mode: 'each', options: { waitForSubWorkflow: true } }, extra, lane);
const cron = (wf, nome, expressao, lane = 0) =>
  wf.no(nome, 'n8n-nodes-base.scheduleTrigger', 1.4, { rule: { interval: [{ field: 'cronExpression', expression: expressao }] } }, { col: 0 }, lane);
const manual = (wf, nome, lane = 0) => wf.no(nome, 'n8n-nodes-base.manualTrigger', 1, {}, { col: 0 }, lane);
const condicaoBool = (expressao) => ({
  conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'loose', version: 2 },
    conditions: [{ id: deterministico(expressao), leftValue: expressao, rightValue: '', operator: { type: 'boolean', operation: 'true', singleValue: true } }], combinator: 'and' },
  looseTypeValidation: true, options: {},
});
const se = (wf, nome, expressao, extra = {}, lane = 0) => wf.no(nome, 'n8n-nodes-base.if', 2.3, condicaoBool(expressao), extra, lane);

// ================================================================ ACQ-11
// Mensagem da semana no grupo do cliente (10/11/2026): segunda de manhã, quarta e sexta no fim da tarde. Escreve com o
// escritor da Central, confere com o Jev contra as fontes e as mensagens anteriores e prepara o pedido na Revisão do
// Ciclo com o grupo como destino. Quem aprova (pela regra do dono) e envia é servidor/grupo-cliente, no horário.
// Fala direto com o MCP do painel (não passa pela ponte ACQ-00, que serve o comercial ao vivo).
function acq11() {
  const wf = new Wf(IDS.w11, 'ACQ-11-Mensagem-Da-Semana', 'Mensagem da semana no grupo do cliente: escritor da Central escreve, Jev confere contra o painel e as conversas, e o que passa vira pedido pronto para o envio automático.');
  const t1 = cron(wf, 'Segunda 07h20', '20 7 * * 1', 0);
  const t2 = cron(wf, 'Quarta e sexta 17h20', '20 17 * * 3,5', 1);
  const t3 = manual(wf, 'Executar manualmente', 2);
  const t4 = manual(wf, 'Ensaio de um cliente', 3);
  const mcpHttp = (nome, timeout, lane = 0) => wf.no(nome, 'n8n-nodes-base.httpRequest', 4.5, {
    method: 'POST', url: '={{ $json.mcp_url }}', authentication: 'genericCredentialType', genericAuthType: 'httpBearerAuth',
    sendHeaders: true, headerParameters: { parameters: [{ name: 'Accept', value: 'application/json, text/event-stream' }, { name: 'MCP-Protocol-Version', value: '2025-06-18' }] },
    sendBody: true, contentType: 'json', specifyBody: 'json', jsonBody: '={{ JSON.stringify($json.rpc) }}',
    options: { timeout, batching: { batch: { batchSize: 1, batchInterval: 1000 } }, response: { response: { fullResponse: true, responseFormat: 'json' } } },
  }, { credentials: CRED.mcp, onError: 'continueRegularOutput', retryOnFail: false }, lane);
  const p = code(wf, 'Preparar rodada', ['wf01', 'wf11'], `
const c = acq11Config(CFG);
if (!c.ativo) return [];
let ensaio = false;
try { ensaio = $('Ensaio de um cliente').isExecuted === true; } catch (x) { ensaio = false; }
const agoraMs = Date.now();
let ritual = acq01RitualDaRodada(agoraMs, null);
if (ritual.erro && ensaio) ritual = acq01RitualDaRodada(agoraMs, 'meio_semana');
if (ritual.erro) return [];
const alvoEnsaio = (CFG.mensagem_semana || {}).cliente_ensaio || null;
if (ensaio && !alvoEnsaio) return [];
const clientesTodos = acq11Clientes(CFG, ensaio ? alvoEnsaio : null);
// AJUSTE 16/12 (Fred 192ca254 via Infra): só a carteira vigente; bloqueio fixo SKC, Terra Arte, Thainá; avulsos e internos fora. Lista vazia = ninguém.
const ACQ11_VIGENTES = ["6a847578-ba39-44cd-be61-08e34e18e4c9", "213848fc-5a01-400b-8896-ddde03ba33ec", "5ae0705e-6f8c-40f1-b076-867fd2ab3178", "39ebda82-637c-498b-a23a-b622f645e852", "3d08338c-0c3b-453f-a64f-79a55c5711e8", "e590497e-f985-47be-b8f2-493bae1da7df", "eb1270a5-4d9e-4c67-bb17-e25fa12ada34", "eae16e8d-174a-4f4c-9613-4944571f7235", "27d31f24-e40d-4f3a-bac1-f337fa243c6d", "d3dacbac-0da6-49eb-8322-31ae22bd79b4"];
const ACQ11_BLOQUEADOS = ["8801caa5-7505-44c9-9c14-e3019eace772","bad69252-05ad-4b80-ab76-4a0e9fd3c314","3ba9540c-bc09-4026-b575-05fd0df4195f"];
const clientes = clientesTodos.filter((x) => ACQ11_VIGENTES.indexOf(x.client_id) >= 0 && ACQ11_BLOQUEADOS.indexOf(x.client_id) < 0);
if (!clientes.length) return [];
// No ensaio a semana ganha outro nome: o rascunho não conta como "já escrita" e o envio real nunca o aceita.
const marca = ensaio ? 'ensaio:' + acqAgoraSP(agoraMs).data : ritual.semana;
return [{ json: { ctx: { ritual: ritual, marca: marca, ensaio: ensaio }, pg: [JSON.stringify(clientes), ritual.semana, ritual.chave_ciclo, ritual.tipo] } }];`);
  const al = pg(wf, 'Quem recebe hoje', 'select acq_n8n.mensagem_semana_alvos($1::jsonb, $2::date, $3, $4) as alvos');
  const pt = code(wf, 'Pedir texto', ['wf11'], `
const ctx = $('Preparar rodada').first().json.ctx;
const t = acq11Triagem(($input.first().json.alvos || []).map((a) => ctx.ensaio ? Object.assign({}, a, { ja_enviada: false, ja_escrita: false }) : a));
return t.escrever.map((a) => ({ json: { alvo: a, mcp_url: CFG.mcp_url,
  rpc: acq11Rpc('aceleriq_ritual_redigir', { client_id: a.client_id, ritual: ctx.ritual.tipo }, a.client_id + ctx.marca) } }));`);
  const ht = mcpHttp('Escrever com o escritor da Central', 170000);
  const pc = code(wf, 'Pedir conferência ao Jev', ['wf11'], `
const base = $('Pedir texto').all();
return $input.all().map((i, idx) => {
  const alvo = base[idx].json.alvo;
  const ctx = $('Preparar rodada').first().json.ctx;
  const texto = acq11LerTexto(acqInterpretarResposta({ ferramenta: 'aceleriq_ritual_redigir', tipo: 'geracao' }, i.json), ctx.ritual.tipo);
  const enxuto = { client_id: alvo.client_id, cliente: alvo.cliente, grupo: alvo.grupo, project_id: alvo.project_id, movimento: alvo.movimento || null };
  return { json: { alvo: enxuto, texto: texto, jev_url: CFG.jev_url,
    jev: texto.ok ? acq11PedidoConferencia(texto, alvo) : { model: 'jev-latest', state: { vazio: true }, questions: { nada: { type: 'noul', instructions: 'O campo vazio é verdadeiro?' } } } } };
});`);
  const jv = wf.no('Conferir com Jev', 'n8n-nodes-base.httpRequest', 4.5, {
    method: 'POST', url: '={{ $json.jev_url }}', authentication: 'genericCredentialType', genericAuthType: 'httpBearerAuth',
    sendBody: true, contentType: 'json', specifyBody: 'json', jsonBody: '={{ JSON.stringify($json.jev) }}',
    options: { timeout: 45000, response: { response: { fullResponse: false, responseFormat: 'json' } } },
  }, { credentials: CRED.jev, onError: 'continueRegularOutput', retryOnFail: true, maxTries: 3, waitBetweenTries: 3000 });
  const fe = code(wf, 'Fechar texto', ['wf11'], `
const ctx = $('Preparar rodada').first().json.ctx;
const base = $('Pedir conferência ao Jev').all();
return $input.all().map((i, idx) => {
  const b = base[idx].json;
  const rit = { semana: ctx.marca, tipo: ctx.ritual.tipo, semente: b.alvo.client_id, movimento: b.alvo.movimento || null };
  let conf;
  if (!b.texto.ok) { conf = acq11ConferenciaDaReserva(rit, ['sem_texto']); conf.escritor = String(b.texto.motivo || '').slice(0, 160); b.texto = acq11TextoReserva(ctx.ritual.tipo, b.alvo.client_id, b.alvo.movimento); }
  else conf = acq11Conferir(b.texto, i.json, rit);
  if (conf.corpo && conf.corpo !== b.texto.body) b.texto = Object.assign({}, b.texto, { body: conf.corpo });
  if (!b.texto.next_steps) b.texto = Object.assign({}, b.texto, { next_steps: 'Seguir o combinado da semana e avisar no grupo a cada entrega.' });
  const rasc = acq11Rascunho(b.texto, b.alvo, ctx.ritual, conf);
  // a chave leva o texto: rodar de novo para quem ficou sem pedido cria rascunho novo, com a conferência nova
  rasc.idempotency_key = 'acq11:' + b.alvo.client_id + ':' + ctx.marca + ':' + ctx.ritual.tipo + ':' + acqSha256(b.texto.body).slice(0, 10);
  return { json: { alvo: b.alvo, tem_texto: true, texto: b.texto, conferencia: conf, mcp_url: CFG.mcp_url, rpc: acq11Rpc('aceleriq_create_report_draft', rasc, rasc.idempotency_key) } };
});`);
  const tem = se(wf, 'Tem texto?', '={{ $json.tem_texto === true }}');
  const hd = mcpHttp('Guardar rascunho no painel', 60000);
  const pr = code(wf, 'Pedir revisão', ['wf11'], `
const ctx = $('Preparar rodada').first().json.ctx;
const base = $('Tem texto?').all();
const out = [];
// AJUSTE 16/12 (Fred via Infra): sem pedido de aprovação; rascunho fica só no painel, interno.
if (true) return [];
$input.all().forEach((i, idx) => {
  const b = base[idx].json;
  const r = acqInterpretarResposta({ ferramenta: 'aceleriq_create_report_draft', tipo: 'escrita' }, i.json);
  const reportId = r.ok ? acq11IdDoRascunho(r.resultado) : null;
  if (!reportId || !b.conferencia.ok) return;
  const args = acq11PedidoRevisao(b.alvo, ctx.ritual, reportId, b.texto, acq11Config(CFG).operador);
  args.idempotency_key = 'acq11:' + b.alvo.client_id + ':' + ctx.marca + ':revisao:' + reportId;
  out.push({ json: { alvo: b.alvo, report_id: reportId, conferencia: b.conferencia, mcp_url: CFG.mcp_url, rpc: acq11Rpc('aceleriq_central_review_preparar', args, args.idempotency_key) } });
});
return out;`);
  const hp = mcpHttp('Preparar pedido para o grupo', 60000);
  const rg = code(wf, 'Registrar resultado', ['wf11'], `
const ctx = $('Preparar rodada').first().json.ctx;
const base = $('Pedir revisão').all();
return $input.all().map((i, idx) => {
  const b = base[idx].json;
  const r = acqInterpretarResposta({ ferramenta: 'aceleriq_central_review_preparar', tipo: 'escrita' }, i.json);
  const ev = acqEvento({ workflow_id: 'ACQ-11', run_id: acqRunId('ACQ-11', Date.now(), b.alvo.client_id), client_id: b.alvo.client_id, entity_type: 'ritual', entity_id: ctx.ritual.tipo + ':' + ctx.marca,
    occurred_at: new Date().toISOString(), source: 'n8n:ACQ-11', source_version: 'report:' + b.report_id,
    idempotency_key: 'ACQ-11|' + b.alvo.client_id + '|' + ctx.marca + '|' + ctx.ritual.tipo + '|' + (r.ok ? 'pronta' : 'falhou') + '|' + b.report_id, evidence_refs: ['aceleriq_ritual_redigir', 'jev'],
    tipo: r.ok ? 'mensagem_semana_pronta' : 'mensagem_semana_sem_pedido',
    payload: { grupo: b.alvo.grupo, report_id: b.report_id, notas: b.conferencia.notas, ensaio: ctx.ensaio, erro: r.ok ? null : (r.erro && r.erro.tipo + ': ' + r.erro.mensagem) } });
  return { json: { pg: [JSON.stringify(ev), AMBIENTE] } };
});`);
  const ge = pg(wf, 'Gravar evento', 'select acq_n8n.registrar_evento($1::jsonb, $2) as evento');
  const linhaAviso = 'const a = acq11Aviso(x.alvo, ctx.ritual, x.etapa, x.motivos); return { json: { pg: [a.key + (ctx.ensaio ? "|" + ctx.marca : ""), a.wf, a.client_id, a.sev, a.titulo, JSON.stringify(a.detalhe)] } };';
  const a1 = code(wf, 'Aviso: sem texto', ['wf01', 'wf11'], `
const ctx = $('Preparar rodada').first().json.ctx;
return $input.all().map((i) => ({ alvo: i.json.alvo, etapa: 'texto', motivos: i.json.motivos })).map((x) => { ${linhaAviso} });`, {}, 2);
  const a2 = code(wf, 'Aviso: conferência ou rascunho', ['wf01', 'wf11'], `
const ctx = $('Preparar rodada').first().json.ctx;
const base = $('Tem texto?').all();
const out = [];
$input.all().forEach((i, idx) => {
  const b = base[idx].json;
  const r = acqInterpretarResposta({ ferramenta: 'aceleriq_create_report_draft', tipo: 'escrita' }, i.json);
  if (!r.ok) out.push({ alvo: b.alvo, etapa: 'rascunho', motivos: ['painel: ' + ((r.erro && r.erro.tipo) || 'falhou')] });
  else if (!b.conferencia.ok) out.push({ alvo: b.alvo, etapa: 'conferencia', motivos: b.conferencia.motivos });
  else if (b.conferencia.reserva) out.push({ alvo: b.alvo, etapa: 'reserva', motivos: b.conferencia.motivos_originais || [] });
  else if ((b.conferencia.avisos || []).length) out.push({ alvo: b.alvo, etapa: 'repete', motivos: b.conferencia.avisos });
  else if (!acq11IdDoRascunho(r.resultado)) out.push({ alvo: b.alvo, etapa: 'rascunho', motivos: ['painel: rascunho sem id'] });
});
return out.map((x) => { ${linhaAviso} });`, {}, 1);
  const a3 = code(wf, 'Aviso: pedido não preparado', ['wf01', 'wf11'], `
const ctx = $('Preparar rodada').first().json.ctx;
const base = $('Pedir revisão').all();
const out = [];
$input.all().forEach((i, idx) => {
  const r = acqInterpretarResposta({ ferramenta: 'aceleriq_central_review_preparar', tipo: 'escrita' }, i.json);
  if (!r.ok) out.push({ alvo: base[idx].json.alvo, etapa: 'pedido', motivos: ['painel: ' + ((r.erro && r.erro.tipo) || 'falhou') + ' ' + String((r.erro && r.erro.mensagem) || '').slice(0, 80)] });
});
return out.map((x) => { ${linhaAviso} });`, {}, 3);
  const av = pg(wf, 'Avisar o dono no painel', 'select acq_n8n.incidente_registrar($1, $2, $3::uuid, $4, $5, $6::jsonb) as r', {}, 2);
  [t1, t2, t3, t4].forEach((x) => wf.liga(x, p));
  wf.cadeia(p, al, pt, ht, pc, jv, fe, tem);
  wf.liga(tem, hd, 0); wf.liga(tem, a1, 1);
  wf.cadeia(hd, pr, hp, rg, ge);
  wf.liga(hd, a2); wf.liga(hp, a3);
  [a1, a2, a3].forEach((x) => wf.liga(x, av));
  return wf;
}

export function gerarTodos() {
  return [acq11()];
}

if (process.argv[1] && process.argv[1].endsWith('gerar.mjs')) {
  fs.mkdirSync(SAIDA, { recursive: true });
  for (const wf of gerarTodos()) {
    const j = wf.json();
    if (j.active !== false) throw new Error('workflow gerado ativo: ' + wf.nome);
    const arq = path.join(SAIDA, wf.nome + '.json');
    fs.writeFileSync(arq, JSON.stringify(j, null, 2) + '\n');
    console.log(path.relative(raiz, arq), j.nodes.length, 'nós');
  }
}
