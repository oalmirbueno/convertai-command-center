// ACQ-11 — Mensagem da semana no grupo do cliente (JS puro; depende de nucleo.js, adaptador.js e wf01.js).
// Segunda (início), quarta (meio) e sexta (fechamento). O texto vem do escritor da Central; o Jev confere contra as
// fontes (dossiê atual e resumos das conversas) e contra as últimas mensagens enviadas. Só o que passa vira pedido na
// Revisão do Ciclo com o grupo como destino; o envio é do script do servidor. O que não passa fica como rascunho e
// vira aviso para o dono. Nada aqui envia mensagem.

var ACQ11_AUTOR = 'n8n:ACQ-11';
var ACQ11_LIMITES = { apoiada: 0.6, numeros: 0.6, promessa: 0.4, interno: 0.4, repete: 0.5 };

function acq11Config(cfg) {
  var m = (cfg && cfg.mensagem_semana) || {};
  var grupos = (cfg && cfg.post_no_ar && cfg.post_no_ar.grupos) || {};
  return { ativo: m.ativo === true, grupos: grupos, operador: (cfg && cfg.operador) || 'default', fora: m.clientes_fora || [] };
}

function acq11Clientes(cfg, clientePedido) {
  var c = acq11Config(cfg);
  return Object.keys(c.grupos).filter(function (id) { return c.fora.indexOf(id) < 0 && (!clientePedido || clientePedido === id); })
    .map(function (id) { return { client_id: id, grupo: c.grupos[id] }; });
}

// Quem recebe texto nesta rodada. Quem já recebeu a mensagem deste dia (pela Central, à mão ou por aqui) fica de fora,
// e quem já tem rascunho deste fluxo na semana também: repetir a rodada não paga o modelo de novo nem duplica.
function acq11Triagem(alvos) {
  var escrever = [], fora = [];
  (alvos || []).forEach(function (a) {
    var motivo = !a.ativo ? 'cliente_inativo' : a.ja_enviada ? 'ja_enviada' : a.ja_escrita ? 'ja_escrita' : !a.project_id ? 'sem_projeto'
      : !a.dossie || String(a.dossie).trim().length < 200 ? 'sem_dossie' : !a.grupo ? 'sem_grupo' : null;
    if (motivo) fora.push({ client_id: a.client_id, cliente: a.cliente, motivo: motivo }); else escrever.push(a);
  });
  return { escrever: escrever, fora: fora };
}

function acq11Rpc(ferramenta, argumentos, semente) {
  return { jsonrpc: '2.0', id: acqSha256(ferramenta + '|' + semente).slice(0, 12), method: 'tools/call', params: { name: ferramenta, arguments: argumentos } };
}

// Palavras que nunca vão ao cliente (regra fixa, antes e além do Jev).
function acq11TextoProibido(t) {
  var s = String(t || '');
  if (/(^|[^A-Za-zÀ-ÿ])ritua(l|is)([^A-Za-zÀ-ÿ]|$)/i.test(s)) return 'palavra_ritual';
  if (/(^|[^A-Za-zÀ-ÿ])(dossi[êe]s?|hermes|n8n|jev|mcp|clio|grok|bot|payload|dry.?run)([^A-Za-zÀ-ÿ]|$)/i.test(s)) return 'termo_interno';
  // Dos anúncios vai só o número de contatos (Almir, 11/11): valor investido, verba e custo por contato não saem sozinhos.
  if (/R\$\s?\d[^.\n]{0,40}(investid|de investimento|de verba|por contato|gast[oa])|(investid\w*|investimento|verba|custo por contato)[^.\n]{0,40}R\$\s?\d/i.test(s)) return 'valor_investido';
  if (s.trim().length < 80) return 'curto_demais';
  if (s.length > 1800) return 'longo_demais';
  return null;
}

// Formato que o dono exige em todo texto ao cliente (10/11/2026): hierarquia com título em negrito, blocos separados
// por linha em branco e nenhum travessão. O escritor da Central já entrega assim; aqui é a trava.
function acq11Formato(t) {
  var s = String(t || '');
  if (/[\u2014\u2013]/.test(s)) return 'travessao';
  if (!/\*[^*\s][^*\n]*\*/.test(s)) return 'sem_negrito';
  if (s.trim().split(/\n[ \t]*\n/).length < 3) return 'sem_espacamento';
  return null;
}

// Conserto por código (30/11/2026, o dono: "não podemos deixar mais nenhum grupo sem enviar"): o que antes segurava a
// mensagem inteira por forma (a palavra "ritual", travessão, texto sem título em negrito) é arrumado aqui, antes da
// conferência, para o Jev julgar o texto que vai de fato ao grupo. Não acrescenta fato: troca palavra e põe rótulo.
var ACQ11_TITULOS = { rota_semana: ['Nesta semana', 'Próximos passos', 'Para acompanhar'], meio_semana: ['Andamento da semana', 'Próximos passos', 'Para acompanhar'],
  prova_movimento: ['Fechamento da semana', 'Para a próxima semana', 'Para acompanhar'] };

function acq11SemRitual(corpo) {
  var pares = [[/\b([Dd])os (últimos |ultimos )?rituais\b/g, '$1as $2mensagens'], [/\b([Nn])os (últimos |ultimos )?rituais\b/g, '$1as $2mensagens'], [/\b([Oo])s (últimos |ultimos )?rituais\b/g, '$1s $2mensagens'],
    [/\b([Dd])o (último |ultimo )?ritual\b/g, '$1a $2mensagem'], [/\b([Nn])o (último |ultimo )?ritual\b/g, '$1a $2mensagem'], [/\b([Ee])ste ritual\b/g, '$1sta mensagem'], [/\b([Nn])osso ritual\b/g, '$1ossa mensagem'], [/\b([Nn])ossos rituais\b/g, '$1ossas mensagens'], [/\b([Uu])m ritual\b/g, '$1ma mensagem'],
    [/\bO (último |ultimo )?ritual\b/g, 'A $1mensagem'], [/\bo (último |ultimo )?ritual\b/g, 'a $1mensagem'], [/(^|[^A-Za-zÀ-ÿ])rituais(?![A-Za-zÀ-ÿ])/gi, '$1mensagens'], [/(^|[^A-Za-zÀ-ÿ])ritual(?![A-Za-zÀ-ÿ])/gi, '$1mensagem']];
  var s = String(corpo || '');
  pares.forEach(function (p) { s = s.replace(p[0], p[1]); });
  // o artigo e o adjetivo que ficaram no masculino antes de "mensagem"
  return s.replace(/\b([Dd])as últimos mensagens\b/g, '$1as últimas mensagens').replace(/\b([Nn])as últimos mensagens\b/g, '$1as últimas mensagens').replace(/\b([Oo])s últimos mensagens\b/g, function (m, o) { return (o === 'O' ? 'A' : 'a') + 's últimas mensagens'; })
    .replace(/\b(a|A|da|Da|na|Na) último mensagem\b/g, '$1 última mensagem').replace(/\b([Oo])s mensagens\b/g, function (m, o) { return (o === 'O' ? 'A' : 'a') + 's mensagens'; });
}

function acq11SemTravessao(corpo) {
  return String(corpo || '').replace(/\s*[\u2014\u2013]\s*/g, ', ').replace(/,\s*,/g, ',').replace(/,\s*([.!?])/g, '$1');
}

// Põe a hierarquia que o dono exige quando o escritor entrega texto corrido: abertura, blocos com rótulo em negrito e
// a linha do painel, separados por linha em branco. Os rótulos são fixos por dia da semana, não são fato.
function acq11Formatar(corpo, tipo) {
  var s = String(corpo || '').replace(/\r/g, '').trim();
  var limpar = function (x) { return x.trim(); }, cheio = function (x) { return !!x; };
  var blocos = s.split(/\n[ \t]*\n/).map(limpar).filter(cheio);
  if (blocos.length < 2) {
    var puro = /^\*[^*]+\*:?$/, juntos = [], aberto = false;
    s.split('\n').map(limpar).filter(cheio).forEach(function (l) {
      if (puro.test(l)) { juntos.push(l); aberto = true; }
      else if (aberto && !/aceleriq\.online/.test(l)) juntos[juntos.length - 1] += '\n' + l;
      else { juntos.push(l); aberto = false; }
    });
    blocos = juntos;
  }
  if (!blocos.length) return s;
  var painel = /aceleriq\.online/.test(blocos[blocos.length - 1]) ? blocos.pop() : null;
  if (!blocos.length) return s;
  var temTitulo = function (b) { return /^\*[^*\n]+\*/.test(b); };
  var intro = temTitulo(blocos[0]) ? null : blocos[0], resto = intro === null ? blocos : blocos.slice(1);
  if (!resto.length && intro) {
    var fr = intro.split(/(?<=[.!?])\s+/);
    if (fr.length > 1) { intro = fr[0]; resto = [fr.slice(1).join(' ')]; }
  }
  var rot = ACQ11_TITULOS[tipo] || ['Andamento'], k = 0;
  resto = resto.map(function (b) { if (temTitulo(b)) return b; var r = rot[Math.min(k, rot.length - 1)]; k++; return '*' + r + '*\n' + b; });
  // a linha do painel é o fecho padrão da casa; entra quando o escritor não a trouxe
  return (intro ? [intro] : []).concat(resto, [painel || 'Para conferir o restante, está tudo no painel: https://aceleriq.online/onde-estamos']).join('\n\n');
}

function acq11Arrumar(corpo, tipo) {
  var s = acq11SemTravessao(acq11SemRitual(corpo));
  var f = acq11Formato(s);
  return f === 'sem_negrito' || f === 'sem_espacamento' ? acq11Formatar(s, tipo) : s;
}

// Versão curta, sem nenhum fato, para quando não sobra texto conferido (o escritor não respondeu, o Jev não respondeu
// ou os cortes desmontaram a mensagem). O grupo nunca fica sem mensagem; o dono é avisado de que saiu a versão curta.
var ACQ11_RESERVAS = {
  rota_semana: ['*Semana começando*\nA equipe já está com as frentes desta semana em andamento e avisa aqui no grupo a cada entrega.',
    '*Plano da semana*\nSeguimos nesta semana com o que está combinado e trazemos as novidades por aqui assim que cada etapa ficar pronta.'],
  meio_semana: ['*Meio da semana*\nO trabalho combinado para esta semana segue em andamento e as entregas chegam por aqui assim que ficarem prontas.',
    '*Andamento*\nSeguimos com as frentes desta semana em produção e avisamos aqui no grupo a cada etapa concluída.'],
  prova_movimento: ['*Fechando a semana*\nA semana fecha com as frentes combinadas em andamento, e o que ficou pronto está registrado no painel.',
    '*Fim da semana*\nEncerramos a semana com o trabalho combinado em andamento e seguimos na segunda com os próximos passos.'] };

// Movimento real do cliente, contado no banco (01/12/2026, o dono: "o movimento real do que avançou, as entregas e os
// números de resultado, de forma clara"). São contagens exatas dos últimos 7 dias e da agenda dos próximos 7; só entra
// linha com número maior que zero, e só o lado positivo.
function acq11Plural(n, um, varios) { return n + ' ' + (n === 1 ? um : varios); }
function acq11Movimento(m) {
  m = m || {};
  var n = function (k) { var v = Number(m[k]); return isFinite(v) && v > 0 ? Math.floor(v) : 0; };
  var feito = [], vem = [];
  if (n('publicados')) feito.push('• ' + acq11Plural(n('publicados'), 'post publicado no perfil', 'posts publicados no perfil') + ' nos últimos 7 dias');
  if (n('aprovadas')) feito.push('• ' + acq11Plural(n('aprovadas'), 'peça aprovada por vocês', 'peças aprovadas por vocês'));
  if (n('enviadas_para_aprovacao')) feito.push('• ' + acq11Plural(n('enviadas_para_aprovacao'), 'peça nova enviada para aprovação', 'peças novas enviadas para aprovação'));
  if (n('agendados')) {
    var dias = (m.agendados_dias || []).map(function (d) { return String(d).slice(8, 10) + '/' + String(d).slice(5, 7); });
    var quando = dias.length === 1 ? ' para ' + dias[0] : dias.length > 1 ? ' entre ' + dias[0] + ' e ' + dias[dias.length - 1] : '';
    vem.push('• ' + acq11Plural(n('agendados'), 'post agendado', 'posts agendados') + quando);
  }
  if (n('esperando_aprovacao')) vem.push('• ' + acq11Plural(n('esperando_aprovacao'), 'peça esperando a aprovação de vocês', 'peças esperando a aprovação de vocês') + ': https://aceleriq.online/aprovacoes');
  var blocos = [];
  if (feito.length) blocos.push('*O que avançou*\n' + feito.join('\n'));
  if (vem.length) blocos.push('*O que vem agora*\n' + vem.join('\n'));
  return blocos;
}

function acq11Reserva(tipo, semente, movimento) {
  var saudacao = (tipo === 'rota_semana' ? 'Bom dia' : 'Boa tarde') + ', time.';
  var fecho = 'Para conferir o andamento, está tudo no painel: https://aceleriq.online/onde-estamos';
  var real = acq11Movimento(movimento);
  if (real.length) {
    var abre = tipo === 'rota_semana' ? 'Começando a semana com o resumo do que já está em movimento.' : tipo === 'prova_movimento' ? 'Fechando a semana com o resumo do que andou.' : 'No meio da semana, o resumo do que já andou.';
    return [saudacao + ' ' + abre].concat(real, [fecho]).join('\n\n');
  }
  var lista = ACQ11_RESERVAS[tipo] || ACQ11_RESERVAS.meio_semana;
  var i = parseInt(acqSha256(String(semente || '') + tipo).slice(0, 6), 16) % lista.length;
  return [saudacao, lista[i], '*Com vocês*\nSe tiver novidade, foto ou pedido para os próximos dias, é só mandar por aqui.', fecho].join('\n\n');
}

// Texto inteiro de reserva, no formato que acq11LerTexto devolve, para quando o escritor não entregou nada.
function acq11TextoReserva(tipo, semente, movimento) {
  return { ok: true, reserva: true, title: '', body: acq11Reserva(tipo, semente, movimento), next_steps: 'Seguir o combinado da semana e avisar no grupo a cada entrega.', alertas: [], repeticao: null,
    model: null, custo_usd: null, dossie_versao: null, fontes: { estado_real: '', continuidade: '', dia_prioritario: '' } };
}
function acq11ConferenciaDaReserva(ritual, motivosOriginais) {
  return { ok: true, reserva: true, motivos: [], motivos_originais: motivosOriginais || [], avisos: [], notas: {}, corpo: acq11Reserva(ritual.tipo, ritual.semente || ritual.semana, ritual.movimento), com_movimento: acq11Movimento(ritual.movimento).length > 0, cortes: [], frase_sem_apoio: null,
    numeros_fora: [], semana: ritual.semana, ritual: ritual.tipo, conferido_em: new Date().toISOString() };
}

// No grupo a mensagem fala com o time, não com uma pessoa pelo nome (Almir, 11/11): "Bom dia, Priscila." vira "Bom dia, time."
function acq11Saudacao(corpo) {
  return String(corpo || '').replace(/^(Bom dia|Boa tarde|Boa noite|Olá|Oi)(?:,\s*[^.!?\n]{1,40})?([.!])/i, function (_, s, p) { return s + ', time' + p; });
}

// Resposta do escritor (já interpretada pelo adaptador) -> texto ou motivo.
function acq11LerTexto(r, tipo) {
  var res = r && r.ok ? r.resultado : null;
  if (!res || res.ok !== true || !res.body || !String(res.body).trim()) {
    return { ok: false, motivo: !r ? 'sem_resposta' : !r.ok ? 'erro_' + ((r.erro && r.erro.tipo) || 'desconhecido') : String((res && res.motivo) || 'texto_vazio').slice(0, 120) };
  }
  return { ok: true, title: String(res.title || '').slice(0, 200), body: acq11Arrumar(acq11Saudacao(String(res.body).trim()), tipo || 'meio_semana'), next_steps: String(res.next_steps || '').trim(),
    alertas: (res.alertas || []).slice(0, 6), repeticao: res.repeticao || null, model: res.model || null, custo_usd: typeof res.custo_usd === 'number' ? res.custo_usd : null, dossie_versao: res.dossie_versao || null,
    fontes: { estado_real: String((res.fontes && res.fontes.estado_real) || '').slice(0, 12000), continuidade: String((res.fontes && res.fontes.continuidade) || '').slice(0, 20000),
      dia_prioritario: String((res.fontes && res.fontes.dia_prioritario) || '').slice(0, 1500) } };
}

// Frases da mensagem que afirmam alguma coisa: fora os títulos em negrito e a linha do painel.
function acq11Frases(corpo) {
  var out = [];
  String(corpo || '').split('\n').forEach(function (l) {
    var t = l.trim();
    if (!t || /^\*[^*]+\*:?$/.test(t) || /aceleriq\.online/.test(t)) return;
    t.split(/(?<=[.!?;])\s+/).forEach(function (f) { if (f.replace(/[^A-Za-zÀ-ÿ]/g, '').length > 12) out.push(f); });
  });
  return out.slice(0, 24);
}

// Evidência para a conferência: o estado real e o histórico, sem os rascunhos que nunca foram enviados (um rascunho
// com fato inventado não pode servir de prova para o texto seguinte).
function acq11Evidencia(texto, alvo) {
  var f = texto.fontes || {};
  var historico = String(f.continuidade || '').replace(/\n- \d\d\/\d\d \d\d:\d\d · [^\n]*rascunho não enviado[\s\S]*?(?=\n- \d\d\/\d\d \d\d:\d\d · |\n\n|$)/g, '');
  return { numeros_e_andamento: f.estado_real || '', historico_das_mensagens: historico, dia_prioritario: f.dia_prioritario || '',
    conversas_do_grupo: ((alvo && alvo.conversas) || []).map(function (c) { return { dia: c.dia, resumo: c.texto }; }) };
}

// Tira frases do corpo sem mexer em título nem na linha do painel; bloco que fica só com o título sai junto.
function acq11Tirar(corpo, descartar) {
  var titulo = /^\*[^*]+\*:?$/;
  var linhas = String(corpo || '').split('\n').map(function (l) {
    var t = l.trim();
    if (!t || titulo.test(t) || /aceleriq\.online/.test(t)) return l;
    var s = t.split(/(?<=[.!?;])\s+/).filter(function (f) { return !descartar(f); }).join(' ').replace(/;$/, '.');
    return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
  });
  return linhas.join('\n').split(/\n[ \t]*\n/).map(function (b) { return b.split('\n').filter(function (x) { return x.trim(); }).join('\n'); })
    .filter(function (b) { return b && !titulo.test(b.trim()); }).join('\n\n');
}

function acq11Contem(frase, n) {
  return new RegExp('(^|[^0-9.,/])' + String(n).replace(/[.]/g, '[.]') + '(?![0-9]|[.,/][0-9])').test(String(frase || ''));
}

// Regra do dono (11/11): número só pelo lado positivo. Frase de zero contato sai; comparação em que o número caiu
// perde a comparação ("chegaram 4 contatos, contra 9 de ..." vira "chegaram 4 contatos").
function acq11SoPositivo(corpo) {
  var s = acq11Tirar(corpo, function (f) { return /(^|[^0-9.,\/])0 (contatos?|conversas?|pedidos?|mensagens?)(?![0-9])|nenhum (contato|pedido)|sem investimento/i.test(f); });
  return s.replace(/(\d[\d.]*)( [^\d.;!?\n]{0,40}?)?,? (contra|ante) (\d[\d.]*)([^.;!?\n]*)/g, function (tudo, a, meio, _c, b) {
    var x = Number(String(a).replace(/\./g, '')), y = Number(String(b).replace(/\./g, ''));
    return x < y ? a + (meio || '') : tudo;
  });
}

// Número e data são busca exata, não julgamento: todo número da mensagem precisa existir na evidência.
function acq11NumerosFora(corpo, evidencia) {
  var base = ' ' + JSON.stringify(evidencia || {}) + ' ', fora = [];
  var msg = String(corpo || '').split('\n').filter(function (l) { return !/aceleriq\.online/.test(l); }).join('\n');
  (msg.match(/\d+(?:[.,\/]\d+)*/g) || []).forEach(function (n) {
    if (acq11Contem(base, n) || fora.indexOf(n) >= 0) return;
    // dia solto antes de uma data ("de 07 a 13/11", "sábados 14 e 21 e domingos 15 e 22/11") vale se dd/mm está na evidência
    if (/^\d{1,2}$/.test(n)) {
      var m = msg.match(new RegExp('(^|[^0-9/.,])' + n + '(?![0-9/.,])[^.!?]{0,60}?[0-9]{1,2}/([0-9]{2})'));
      if (m && base.indexOf(('0' + n).slice(-2) + '/' + m[2]) >= 0) return;
    }
    fora.push(n);
  });
  return fora;
}

// Conferência no Jev: uma pergunta por frase (apoia, contradiz ou não fala) contra a evidência enxuta, mais três
// perguntas sobre a mensagem inteira. Um "tudo está apoiado" único sobre 40 mil caracteres reprovava até texto certo.
function acq11PedidoConferencia(texto, alvo) {
  var frases = acq11Frases(texto.body);
  var perguntas = {};
  frases.forEach(function (f, i) {
    perguntas['f' + i] = { type: 'choice', instructions: 'Como `evidencia` se relaciona com o que `afirmacoes[' + i + ']` afirma como fato sobre o trabalho feito para o cliente, seus números, datas e andamento?',
      criteria: { apoia: 'A evidência registra o fato, o número ou a data, ou o implica diretamente. Também vale quando a frase só cumprimenta, convida, comenta ou diz o que a agência pretende fazer com base em uma tarefa prevista na evidência.',
        contradiz: 'A evidência registra algo diferente: outro número, outra data ou outro estado (por exemplo, a frase diz pronto ou publicado e a evidência mostra apenas previsto ou em produção).',
        nao_fala: 'A evidência não registra o que a frase afirma.' } };
    // as mesmas duas perguntas da mensagem inteira, frase a frase, para localizar o que cortar
    perguntas['p' + i] = { type: 'noul', instructions: '`afirmacoes[' + i + ']` promete ou garante ao cliente um resultado futuro de negócio (mais vendas, clientes, contatos, crescimento, alcance ou retorno como coisa certa)?' };
    perguntas['b' + i] = { type: 'noul', instructions: '`afirmacoes[' + i + ']` expõe bastidor interno da agência (nome de sistema, ferramenta, agente ou robô, automação, rotina ou etapa interna, cota de tarefas da equipe, nome técnico de campanha)?' };
  });
  return { model: 'jev-latest',
    state: { cliente: alvo.cliente, mensagem: texto.body, afirmacoes: frases, evidencia: acq11Evidencia(texto, alvo), mensagens_anteriores: alvo.anteriores || [] },
    questions: Object.assign(perguntas, {
      promessa: { type: 'noul', instructions: '`mensagem` promete ou garante ao cliente um resultado futuro de negócio?',
        criteria: { 'true': 'Afirma como certo um ganho que ainda não aconteceu: mais vendas, mais clientes, mais contatos, crescimento, alcance ou retorno ("vai trazer", "vai aumentar", "garante", "com certeza").',
          'false': 'Só relata o que já aconteceu, diz o que a agência vai fazer ou entregar, ou explica para que serve uma peça ("para orientar", "ajuda quem avalia", "pode abrir conversas") sem garantir o resultado.' } },
      interno: { type: 'noul', instructions: '`mensagem` expõe ao cliente algum bastidor interno da agência?',
        criteria: { 'true': 'Cita nome de sistema ou ferramenta de trabalho da equipe, nome de agente ou robô, automação, etapa ou rotina interna, nome técnico de campanha ou de conjunto de anúncios, ou sigla que só a equipe usa.',
          'false': 'Fala só do negócio do cliente em linguagem comum: anúncios, contatos, valor investido, público, raio em quilômetros, bairro, arte, vídeo, post, aprovação, Instagram, WhatsApp e o painel onde o cliente acompanha.' } },
      repete: { type: 'noul', instructions: '`mensagem` diz essencialmente o mesmo que alguma das `mensagens_anteriores`, sem trazer avanço ou informação nova em relação a elas?' },
    }) };
}

// Nota de apoio = a frase mais fraca. Falta de resposta para qualquer frase = sem conferência.
function acq11Apoio(resposta, corpo) {
  var frases = acq11Frases(corpo), menor = 1, fraca = null;
  if (!frases.length) return { nota: null, fraca: null };
  for (var i = 0; i < frases.length; i++) {
    var a = resposta && resposta.answers && resposta.answers['f' + i];
    var p = a && a.probabilities && typeof a.probabilities.apoia === 'number' ? a.probabilities.apoia : null;
    if (p === null) return { nota: null, fraca: null };
    if (p < menor) { menor = p; fraca = frases[i]; }
  }
  return { nota: Math.round(menor * 100) / 100, fraca: menor < ACQ11_LIMITES.apoiada ? String(fraca).slice(0, 200) : null };
}

function acq11Noul(resposta, chave) {
  var a = resposta && resposta.answers && resposta.answers[chave];
  return a && typeof a.noul === 'number' ? Math.round(a.noul * 100) / 100 : null;
}

// Veredito com reparo (13/11, o dono: "tem que mandar todos e não só metade"): frase sem apoio, com número fora das
// fontes, com promessa ou com bastidor SAI do texto, e o que sobra segue. Só corta, nunca acrescenta. A mensagem
// inteira só fica segurada sem resposta do Jev, com palavra proibida, repetindo a anterior ou se o corte desmontar o formato.
var ACQ11_TETO_GERAL = 0.7;
function acq11Conferir(texto, respostaJev, ritual) {
  var notas = {}, motivos = [], cortes = [], cortar = {}, saiuPromessa = false, saiuBastidor = false;
  ['promessa', 'interno', 'repete'].forEach(function (k) { notas[k] = acq11Noul(respostaJev, k); });
  var corpo = String(texto.body || ''), frases = acq11Frases(corpo), ev = acq11Evidencia(texto, null);
  var foraAntes = acq11NumerosFora(corpo, ev), semResposta = !frases.length, porFrase = false, menor = 1;
  frases.forEach(function (f, i) {
    var a = respostaJev && respostaJev.answers && respostaJev.answers['f' + i];
    var p = a && a.probabilities && typeof a.probabilities.apoia === 'number' ? a.probabilities.apoia : null;
    if (p === null) { semResposta = true; return; }
    var pr = acq11Noul(respostaJev, 'p' + i), bt = acq11Noul(respostaJev, 'b' + i);
    if (pr !== null && bt !== null) porFrase = true;
    var motivo = p < ACQ11_LIMITES.apoiada ? 'sem apoio nas fontes' : foraAntes.some(function (n) { return acq11Contem(f, n); }) ? 'número ou data fora das fontes'
      : pr !== null && pr > 0.5 ? 'promessa de resultado' : bt !== null && bt > 0.5 ? 'bastidor' : null;
    if (motivo) { cortar[f] = motivo; cortes.push({ frase: String(f).slice(0, 200), motivo: motivo }); if (pr !== null && pr > 0.5) saiuPromessa = true; if (bt !== null && bt > 0.5) saiuBastidor = true; }
    else if (p < menor) menor = p;
  });
  if (!semResposta && cortes.length) corpo = acq11Tirar(corpo, function (f) { return !!cortar[f]; });
  var positivo = semResposta ? corpo : acq11SoPositivo(corpo);
  if (positivo !== corpo) { cortes.push({ frase: 'número que caiu ou zerou', motivo: 'só o lado positivo' }); corpo = positivo; }
  var numerosFora = acq11NumerosFora(corpo, ev);
  notas.apoiada = semResposta ? null : Math.round(menor * 100) / 100;
  notas.numeros = numerosFora.length ? 0 : 1;
  // conserto depois dos cortes: frase com palavra proibida ou valor investido sai; bloco do fim sai se passou do tamanho;
  // e o formato é refeito se os cortes o desmontaram
  var avisos = [];
  if (!semResposta) {
    corpo = acq11SemTravessao(corpo);
    var antes = corpo;
    corpo = acq11Tirar(corpo, function (f) { var x = acq11TextoProibido(f + ' ' + new Array(90).join('x')); return x === 'palavra_ritual' || x === 'termo_interno' || x === 'valor_investido'; });
    if (corpo !== antes) cortes.push({ frase: 'frase com termo que não vai ao cliente', motivo: 'palavra proibida' });
    while (corpo.length > 1800) {
      var bl = corpo.split(/\n[ \t]*\n/), ult = /aceleriq\.online/.test(bl[bl.length - 1]) ? bl.length - 2 : bl.length - 1;
      if (ult < 1) break;
      bl.splice(ult, 1); corpo = bl.join('\n\n'); cortes.push({ frase: 'último bloco', motivo: 'mensagem longa demais' });
    }
    var fm = acq11Formato(corpo);
    if (fm === 'sem_negrito' || fm === 'sem_espacamento') corpo = acq11Formatar(corpo, ritual.tipo);
    numerosFora = acq11NumerosFora(corpo, ev);
    notas.numeros = numerosFora.length ? 0 : 1;
  }
  var fixo = acq11TextoProibido(corpo);
  if (fixo) motivos.push(fixo);
  var formato = acq11Formato(corpo);
  if (formato) motivos.push(formato);
  // sobrou só cumprimento e fecho: não é mensagem, vai a versão curta
  var miolo = acq11Frases(corpo).filter(function (f) { return !/^(Bom dia|Boa tarde|Boa noite|Olá|Oi)\b/i.test(f); }).join(' ');
  if (!semResposta && !fixo && !formato && miolo.replace(/[^A-Za-zÀ-ÿ]/g, '').length < 45) motivos.push('pouco_conteudo');
  if (semResposta || notas.promessa === null || notas.interno === null || notas.repete === null) motivos.push('sem_conferencia');
  else {
    if (numerosFora.length) motivos.push('numero_ou_data_fora_das_fontes');
    // com a nota por frase, a nota geral (que oscila perto do limite) só segura quando acusa forte e nada foi localizado
    var limP = porFrase ? ACQ11_TETO_GERAL : ACQ11_LIMITES.promessa, limB = porFrase ? ACQ11_TETO_GERAL : ACQ11_LIMITES.interno;
    if (notas.promessa > limP && !saiuPromessa) motivos.push('promessa_de_resultado');
    if (notas.interno > limB && !saiuBastidor) motivos.push('termo_de_bastidor');
    // repetição não segura mais a mensagem (30/11): sai e o dono é avisado de que ficou parecida com a anterior
    if (notas.repete > ACQ11_LIMITES.repete) avisos.push('repete_mensagem_anterior');
  }
  // Nada fica segurado: se ainda há motivo, sai a versão curta (sem fato) e os motivos ficam registrados para o dono.
  if (motivos.length) {
    var r = acq11ConferenciaDaReserva(ritual, motivos);
    r.notas = notas; r.cortes = cortes; r.avisos = avisos; r.texto_reprovado = String(corpo).slice(0, 1500);
    return r;
  }
  return { ok: true, reserva: false, motivos: [], motivos_originais: [], avisos: avisos, notas: notas, corpo: corpo, cortes: cortes, frase_sem_apoio: null, numeros_fora: numerosFora,
    semana: ritual.semana, ritual: ritual.tipo, conferido_em: new Date().toISOString() };
}

// Título do rascunho: o do escritor, desde que não nomeie o ritual (o painel reescreveria o texto já conferido).
function acq11Titulo(texto, alvo, ritual) {
  var t = String(texto.title || '').trim();
  var nomeia = /(abertura|rota|come[çc]o|in[íi]cio|meio|checagem|fechamento|fechando)\s+(d[aeo]\s+)?(semana|meio|semanal)|prova de movimento|ritual/i.test(t);
  if (!t || nomeia) t = 'Atualização de ' + ritual.data.slice(8, 10) + '/' + ritual.data.slice(5, 7) + ' | ' + alvo.cliente;
  return t.slice(0, 200);
}

function acq11Rascunho(texto, alvo, ritual, conferencia) {
  return { project_id: alvo.project_id, title: acq11Titulo(texto, alvo, ritual), period_start: ritual.semana, period_end: acqSomarDias(ritual.semana, 6),
    summary: texto.body.slice(0, 8000), next_steps: (texto.next_steps || 'Seguir o combinado da semana.').slice(0, 4000),
    metrics: { ritual_type: ritual.tipo, written_by: ACQ11_AUTOR, gerado_por: 'automacao', conferencia: conferencia,
      texto_final: { origem: 'aceleriq_ritual_redigir', confirmado_pelo_dono: false, model: texto.model, custo_usd: texto.custo_usd, dossie_versao: texto.dossie_versao, alertas: texto.alertas, repeticao: texto.repeticao },
      destino_previsto: { channel: 'whatsapp', recipient: alvo.grupo } },
    idempotency_key: 'acq11:' + alvo.client_id + ':' + ritual.semana + ':' + ritual.tipo + ':rascunho' };
}

// O painel devolve o rascunho em `record` (já devolveu em `report`); sem id não há pedido.
function acq11IdDoRascunho(res) {
  var r = res || {};
  return (r.record && r.record.id) || (r.report && r.report.id) || r.id || null;
}

function acq11PedidoRevisao(alvo, ritual, reportId, texto, operador) {
  return { operator: operador, report_id: reportId, channel: 'whatsapp', recipient: alvo.grupo, summary: texto.body, next_steps: texto.next_steps,
    idempotency_key: 'acq11:' + alvo.client_id + ':' + ritual.semana + ':' + ritual.tipo + ':revisao' };
}

var ACQ11_MOTIVOS = { fato_sem_apoio_nas_fontes: 'afirma algo que não achei no painel nem nas conversas', numero_ou_data_fora_das_fontes: 'traz número ou data que não está nas fontes',
  promessa_de_resultado: 'promete resultado', termo_de_bastidor: 'usa termo interno', repete_mensagem_anterior: 'repete a mensagem anterior', sem_conferencia: 'o Jev não respondeu',
  sem_texto: 'o escritor não entregou texto', pouco_conteudo: 'depois dos cortes não sobrou conteúdo', palavra_ritual: 'usa a palavra ritual', travessao: 'tem travessão', sem_negrito: 'veio sem título em negrito', sem_espacamento: 'veio em texto corrido, sem blocos separados', termo_interno: 'usa termo interno', valor_investido: 'cita o valor investido nos anúncios', curto_demais: 'ficou curta demais', longo_demais: 'ficou longa demais', sem_proximo_passo: 'veio sem próximo passo' };

// Aviso para o dono (sino do painel, pelo registro de incidente): uma frase, cliente e o que fazer.
function acq11Aviso(alvo, ritual, etapa, motivos) {
  var porque = (motivos || []).map(function (m) { return ACQ11_MOTIVOS[m] || m; }).join('; ');
  return { key: 'ACQ-11|' + alvo.client_id + '|' + ritual.semana + '|' + ritual.tipo + '|' + etapa, wf: 'ACQ-11', client_id: alvo.client_id, sev: 'aviso',
    titulo: ((etapa === 'reserva' ? 'Mensagem de ' + ritual.chave_ciclo + ' saiu na versão curta: ' : etapa === 'repete' ? 'Mensagem de ' + ritual.chave_ciclo + ' saiu parecida com a anterior: '
      : 'Mensagem de ' + ritual.chave_ciclo + ' não saiu sozinha: ') + alvo.cliente).slice(0, 120),
    detalhe: { etapa: etapa, cliente: alvo.cliente, grupo: alvo.grupo, motivos: motivos || [], porque: porque,
      o_que_fazer: etapa === 'reserva' ? 'O grupo recebeu a versão curta, só com o que está contado no painel. Registrar no painel o que foi feito para a próxima sair completa.'
        : etapa === 'repete' ? 'O grupo recebeu a mensagem. Falta novidade registrada no painel deste cliente.' : 'Abrir a Central, revisar o rascunho e enviar à mão.' } };
}
