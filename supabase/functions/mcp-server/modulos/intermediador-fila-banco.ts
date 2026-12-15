/**
 * Prévia (15/12/2026): a porta real da fila única por grupo (intermediador-fila.ts) para o banco.
 *
 * Contrato do SQL (docs/sql/intermediador-fila-unica.sql, não aplicado neste lote):
 * - tabela public.intermediador_fila (estados na_fila, reservado, preparado, enviado, barrado, segurado, cancelado);
 * - rpc inter_fila_pecas() sem argumentos: peças elegíveis {client_id, peca_id, titulo, enviada_em};
 * - rpc inter_fila_preparar(...): cria o envio (tipo diario ou lembrete_aprovacao, assunto_id null, fila_peca_id) e troca
 *   os itens de reservado para preparado na mesma transação; devolve o uuid do envio;
 * - a confirmação do envio volta à fila por trigger no banco.
 *
 * Falha fechada: todo erro de banco, do cérebro, do dossiê ou do Jev vira exceção; quem chama segura o item.
 * Nada aqui fala com a rede além do banco e do Jev que já são usados pelo Intermediador.
 */

import { db } from './aceleriq-read-services.ts';
import { assertClientAccess, type AuthContext } from '../../_shared/mcp-auth.ts';
import { probabilidadeNoul, type PerguntaJev } from '../../_shared/jev.ts';
import { lerCerebro } from '../../_shared/cerebro-do-cliente.ts';
import { juntarDossies } from '../../_shared/contexto-cliente.ts';
import { escolherPessoa } from './intermediador-regras.ts';
import { diaSP, type EstadoDaFila, type ItemDaFila, type PecaPendente, type PortaDaFila } from './intermediador-fila.ts';
import type { PortaDoIntermediador } from './intermediador.ts';

export const LINK_DA_PECA = 'https://aceleriq.online/aprovacoes?peca=';
/** Quem pode usar a entrada da fila (modo "fila" de aceleriq_intermediador_pedir). */
export const SLUGS_DO_NEXO = new Set(['nexo']);
export const ORIGENS_DO_NEXO = ['nexo_acq_11', 'nexo_acq_03'] as const;
export const TIPOS_DA_FILA = new Set(['diario', 'lembrete_aprovacao']);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const COL_FILA = 'id, client_id, group_id, tipo, origem, idempotency_key, texto, estado, criado_em, peca_id, marco';
/** Item já entregue ao outbox conta como enviado para repetição e "um por dia". */
const COMO_ENVIADO: EstadoDaFila[] = ['enviado', 'preparado'];

/** Quem chama a entrada da fila, já resolvido pelo Intermediador. */
export interface QuemEnfileira { auth: AuthContext; slug: string }

export interface PortaDaFilaReal extends PortaDaFila {
  /** Grupos com item comum esperando o envio diário. */
  retirar(id:string):Promise<boolean>;
  gruposComFila(): Promise<string[]>;
  /** Quantos envios comuns (pergunta ou diário) cada grupo já teve hoje, fora os pendentes e cancelados. */
  comunsDeHoje(): Promise<Map<string, number>>;
  /** Releitura do RPC na hora de entregar à ponte: a peça do envio ainda está pendente para este cliente? */
  envioDaPecaValido(envioId: string, clientId: string): Promise<boolean>;
}

function erro(onde: string, e: { code?: string; message?: string } | null | undefined): never {
  console.error('[mcp intermediador fila]', onde, { code: e?.code });
  throw new Error(`fila_banco:${onde}`);
}

/** Troca cada @Nome do texto de prévia pelo @numero real da pessoa (o WhatsApp só marca pelo número). */
export function textoComNumeros(previa: string, pessoas: { nome: string; numero: string }[]): string {
  let t = previa;
  for (const p of pessoas) {
    if (!p.nome || !p.numero) throw new Error('fila_marcacao_incompleta');
    const alvo = `@${primeiro(p.nome)}`;
    if (!t.includes(alvo)) throw new Error('fila_marcacao_ausente');
    t = t.split(alvo).join(`@${p.numero}`);
  }
  return t;
}

const primeiro = (n: string | null) => String(n ?? '').trim().split(/\s+/)[0] ?? '';

export function portaDaFilaDoBanco(base: PortaDoIntermediador, b = db()): PortaDaFilaReal {
  // Quem é marcado em cada peça lida nesta rodada (número fica no servidor; nome só na prévia).
  const marcadosPorNumero = new Map<string, string>();
  const clienteDaPeca = new Map<string, string>();

  async function pecasDoRpc(): Promise<{ client_id: string; peca_id: string; titulo: string; enviada_em: string }[]> {
    const { data, error } = await b.rpc('inter_fila_pecas');
    if (error) erro('pecas', error);
    return ((data ?? []) as { client_id: string; peca_id: string; titulo: string | null; enviada_em: string | null }[])
      .filter((r) => UUID.test(String(r.client_id)) && UUID.test(String(r.peca_id)) && r.enviada_em)
      .map((r) => ({ client_id: r.client_id, peca_id: r.peca_id, titulo: String(r.titulo ?? ''), enviada_em: String(r.enviada_em) }));
  }

  async function pecaConfere(pecaId: string, clientId: string): Promise<boolean> {
    return (await pecasDoRpc()).some((p) => p.peca_id === pecaId && p.client_id === clientId);
  }

  const porta: PortaDaFilaReal = {
    agora: () => base.agora(),

    async grupoDoCliente(clientId) {
      return (await base.grupoDoCliente(clientId))?.group_id ?? null;
    },

    async podeEnfileirar(ctx, clientId) {
      try {
        const q = ctx as QuemEnfileira;
        if (!q?.auth || !SLUGS_DO_NEXO.has(String(q.slug))) return false;
        assertClientAccess(q.auth, clientId);
        return true;
      } catch {
        return false;
      }
    },

    async itemPorChave(chave) {
      const { data, error } = await b.from('intermediador_fila').select(COL_FILA).eq('idempotency_key', chave).maybeSingle();
      if (error) erro('item por chave', error);
      return (data as ItemDaFila) ?? null;
    },

    async inserirItem(i) {
      const { data, error } = await b.from('intermediador_fila').insert(i).select(COL_FILA).maybeSingle();
      if (error?.code === '23505') {
        // Outra rodada ou o mesmo pedido chegou antes: devolve o existente, sem duplicar.
        const ja = await porta.itemPorChave(i.idempotency_key);
        if (!ja || ja.texto !== i.texto || ja.client_id !== i.client_id || ja.group_id !== i.group_id) erro('chave de outro cliente', null);
        return { item: ja, novo: false };
      }
      if (error || !data) erro('inserir item', error);
      return { item: data as ItemDaFila, novo: true };
    },

    async itensDoGrupo(groupId, estados) {
      const lista = new Set<string>(estados);
      if (estados.includes('enviado')) for (const e of COMO_ENVIADO) lista.add(e);
      const { data, error } = await b.from('intermediador_fila').select(COL_FILA).eq('group_id', groupId).in('estado', [...lista])
        .order('criado_em', { ascending: estados.length === 1 && estados[0] === 'na_fila' }).limit(200);
      if (error) erro('itens do grupo', error);
      return (data ?? []) as ItemDaFila[];
    },

    async mudarEstado(id, para, de, motivo) {
      const { data, error } = await b.from('intermediador_fila')
        .update({ estado: para, atualizado_em: new Date(base.agora()).toISOString(), ...(motivo ? { motivo } : {}) })
        .eq('id', id).in('estado', de).select(COL_FILA).maybeSingle();
      if (error) erro('mudar estado', error);
      return (data as ItemDaFila) ?? null;
    },

    async perguntasRecentesNoGrupo(groupId, desde, ignorar) {
      // O pedido original (assuntos do grupo), o que saiu no grupo e as perguntas antigas que ainda esperam na fila.
      const {data: assuntos, error: erroAssuntos} = await b.from('intermediador_assuntos').select('id,pergunta,estado').eq('group_id',groupId)
        .or('criado_em.gte.'+desde+',perguntado_em.gte.'+desde).order('criado_em',{ascending:false}).limit(201);
      if (erroAssuntos || assuntos?.length > 200) erro('assuntos do grupo',erroAssuntos);
      const doGrupo = ((assuntos ?? []) as {id:string;pergunta:string;estado:string}[]).filter(a=>a.id!==ignorar && a.estado!=='cancelado');
      const ids = doGrupo.map((a) => a.id);
      const saidas: string[] = [];
      if (ids.length) {
        const { data, error } = await b.from('intermediador_envios').select('texto_previa, estado').in('assunto_id', ids).eq('destino', 'grupo').gte('criado_em', desde);
        if (error) erro('envios do grupo', error);
        for (const e of (data ?? []) as { texto_previa: string | null; estado: string }[]) if (e.texto_previa && e.estado !== 'cancelado') saidas.push(e.texto_previa);
      }
      const { data: diarios, error: e2 } = await b.from('intermediador_envios').select('texto_previa, estado').eq('group_id', groupId).eq('tipo', 'diario').gte('criado_em', desde);
      if (e2) erro('diários do grupo', e2);
      for (const e of (diarios ?? []) as { texto_previa: string | null; estado: string }[]) if (e.texto_previa && e.estado !== 'cancelado') saidas.push(e.texto_previa);
      const { data: antigos, error: e3 } = await b.from('intermediador_fila').select('texto, idempotency_key').eq('group_id', groupId).eq('tipo', 'comum')
        .in('estado', ['na_fila', 'reservado', 'segurado']).limit(200);
      if (e3) erro('fila antiga', e3);
      const naFila = ((antigos ?? []) as { texto: string; idempotency_key: string }[]).filter((x) => !x.idempotency_key.startsWith('diario:')).map((x) => x.texto);
      return [...doGrupo.map((a) => a.pergunta), ...saidas, ...naFila].filter(Boolean);
    },

    async conhecimentoDoCliente(clientId) {
      // Sem engolir erro: fonte do cérebro com falha segura o item.
      const cerebro = await lerCerebro(b as unknown as Parameters<typeof lerCerebro>[0], clientId);
      if (cerebro.avisos.some(a=>!a.endsWith('ainda não existe neste banco.'))) erro('cérebro do cliente', null);
      const {data, error} = await b.from('client_dossiers').select('content,summary,dossier_type,project_id,created_at')
        .eq('client_id',clientId).eq('is_current',true).order('created_at',{ascending:false}).limit(3);
      if (error) erro('dossiê do cliente', error);
      const dossie = juntarDossies(data ?? [], 12000);
      const doDossie = String(dossie ?? '').split(/\n+|(?<=[.!?])\s+/).map((s) => s.trim()).filter((s) => s.length >= 12).slice(0, 80);
      const fatos = cerebro.fatos.map((f) => String(f.texto ?? '').slice(0, 240)).filter(Boolean);
      return [...fatos.slice(0,12),...doDossie.slice(0,12),...fatos.slice(12),...doDossie.slice(12)];
    },

    async jevJaSabido(pergunta, contexto) {
      const questions: Record<string, PerguntaJev> = {
        ja_sabido: {
          type: 'noul',
          instructions: 'A pergunta em "nova" já foi feita a este cliente no grupo (igual ou com o mesmo sentido) ou a resposta dela já está em "ja_sabido"? Perguntar algo novo, de outro período ou de outro produto NÃO conta.',
          criteria: { true: 'Repetida ou já respondida', false: 'Pergunta nova que ainda não tem resposta' },
        },
      };
      const anonimizar = (s:string) => s.replace(/https?:\/\/\S+|[\w.+-]+@[\w.-]+|\+?\d[\d ().-]{7,}\d/g,'[omitido]');
      const r = await base.jev({ nova: anonimizar(pergunta), ja_sabido: contexto.slice(0, 40).map(anonimizar) }, questions);
      const nota = probabilidadeNoul(r.answers.ja_sabido);
      if (nota === null) throw new Error('fila_jev_sem_nota');
      return nota;
    },

    async pecasPendentes() {
      const linhas = await pecasDoRpc();
      const saida: PecaPendente[] = [];
      for (const l of linhas) {
        const g = await base.grupoDoCliente(l.client_id);
        if (!g) continue;
        const pessoa = escolherPessoa(await base.pessoasDoGrupo(l.client_id), null);
        const nome = primeiro(pessoa?.nome ?? null);
        if (!pessoa || !nome) continue; // sem marcação nominal real, não lembra
        marcadosPorNumero.set(pessoa.numero, nome);
        clienteDaPeca.set(l.peca_id, l.client_id);
        saida.push({
          peca_id: l.peca_id, client_id: l.client_id, group_id: g.group_id, titulo: l.titulo, enviada_em: l.enviada_em,
          link_oficial: `${LINK_DA_PECA}${l.peca_id}`, marcar: [{ nome, numero: pessoa.numero }],
        });
      }
      return saida;
    },

    async pecaAindaPendente(pecaId) {
      const cliente = clienteDaPeca.get(pecaId);
      if (!cliente) return false;
      return await pecaConfere(pecaId, cliente);
    },

    async criarEnvio(e) {
      const g = await base.grupoDoCliente(e.client_id);
      if (!g || g.group_id !== e.group_id) erro('grupo divergente', null);
      const pessoas = e.mencoes.map((numero) => ({ numero, nome: marcadosPorNumero.get(numero) ?? '' }));
      const texto = pessoas.length ? textoComNumeros(e.texto, pessoas) : e.texto;
      const { data, error } = await b.rpc('inter_fila_preparar', {
        p_cliente: e.client_id, p_grupo: e.group_id, p_rotulo: g.rotulo, p_tipo: e.tipo,
        p_texto: texto, p_previa: e.texto, p_mencoes: e.mencoes.map(n=>n+'@s.whatsapp.net'), p_itens: e.itens,
      });
      if (error) erro('preparar envio', error);
      const id = typeof data === 'string' ? data : null;
      if (!id || !UUID.test(id)) erro('preparar envio sem id', null);
      return id;
    },

    async evento(tipo, dados) {
      await base.evento(null, tipo, dados);
    },

    async retirar(id) {
      // Sem segunda entrega em paralelo ou se a ponte perdeu a confirmação.
      const {data,error}=await b.from('intermediador_envios').update({fila_retirado_em:new Date(base.agora()).toISOString()})
        .eq('id',id).eq('estado','pendente').in('tipo',[...TIPOS_DA_FILA]).is('fila_retirado_em',null).select('id').maybeSingle();
      if (error) erro('retirada',error);
      return !!data;
    },

    async gruposComFila() {
      const {error: falha} = await b.rpc('inter_fila_recuperar');
      if (falha) erro('recuperar reservas',falha);
      const comuns = await porta.comunsDeHoje();
      const {data: pendentes,error:erroPendentes}=await b.from('intermediador_envios').select('group_id').eq('tipo','diario').eq('estado','pendente');
      if (erroPendentes) erro('diários pendentes',erroPendentes);
      for (const e of pendentes ?? []) comuns.set(e.group_id,1);
      const { data, error } = await b.from('intermediador_fila').select('group_id').eq('estado', 'na_fila').eq('tipo', 'comum').limit(500);
      if (error) erro('grupos com fila', error);
      return [...new Set(((data ?? []) as { group_id: string }[]).map((x) => x.group_id))].filter(g=>!comuns.has(g));
    },

    async comunsDeHoje() {
      const desde = new Date(`${diaSP(base.agora())}T00:00:00-03:00`).toISOString();
      const conta = new Map<string, number>();
      const soma = (g: string | null | undefined) => { if (g) conta.set(g, (conta.get(g) ?? 0) + 1); };
      const { data: d1, error: e1 } = await b.from('intermediador_envios').select('group_id, estado').eq('tipo', 'diario').eq('destino', 'grupo').gte('feito_em', desde);
      if (e1) erro('diários de hoje', e1);
      for (const e of (d1 ?? []) as { group_id: string | null; estado: string }[]) if (!['pendente', 'cancelado'].includes(e.estado)) soma(e.group_id);
      const { data: d2, error: e2 } = await b.from('intermediador_envios').select('assunto_id, estado').eq('tipo', 'pergunta').eq('destino', 'grupo').gte('feito_em', desde);
      if (e2) erro('perguntas de hoje', e2);
      const feitas = ((d2 ?? []) as { assunto_id: string | null; estado: string }[]).filter((e) => e.assunto_id && !['pendente', 'cancelado'].includes(e.estado));
      for (const e of feitas) soma((await base.assunto(e.assunto_id as string))?.group_id);
      return conta;
    },

    async envioDaPecaValido(envioId, clientId) {
      const { data, error } = await b.from('intermediador_envios').select('fila_peca_id, client_id').eq('id', envioId).maybeSingle();
      if (error) erro('peça do envio', error);
      const r = data as { fila_peca_id: string | null; client_id: string | null } | null;
      if (!r?.fila_peca_id || r.client_id !== clientId) return false;
      return await pecaConfere(r.fila_peca_id, clientId);
    },
  };
  return porta;
}
