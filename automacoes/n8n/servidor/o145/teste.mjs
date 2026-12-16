import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const sql = readFileSync(new URL('./corrigida.sql', import.meta.url), 'utf8');
const db = new PGlite();

// Stubs locais mínimos
await db.exec(`
create schema acq_n8n;
create table acq_n8n.mensagens_entrada (
  id serial primary key, provedor text, provider_message_id text,
  descricao_midia text, midia jsonb, media_hash text, midia_em timestamptz,
  unique (provedor, provider_message_id));
create function acq_n8n.midia_ler(_p text, _m text) returns jsonb language sql as $$
  select jsonb_build_object('midia', midia, 'descricao', descricao_midia, 'hash', media_hash)
    from acq_n8n.mensagens_entrada where provedor=_p and provider_message_id=_m $$;
-- stub do anexo de arquivo (processo que cria o vínculo)
create function acq_n8n.stub_vincular(_p text, _m text, _arq text, _em text) returns void language sql as $$
  update acq_n8n.mensagens_entrada
     set midia = coalesce(midia,'{}'::jsonb) || jsonb_build_object('arquivo_id',_arq,'arquivo_em',_em)
   where provedor=_p and provider_message_id=_m $$;
`);
await db.exec(sql);

let falhas = 0, n = 0;
const ok = (cond, nome) => { n++; if (!cond) falhas++; console.log(`${cond ? 'OK  ' : 'FALHA'} ${nome}`); };
const msg = async (id, midia = null) => db.query(
  `insert into acq_n8n.mensagens_entrada (provedor, provider_message_id, midia) values ('wa',$1,$2)`, [id, midia]);
const reg = async (id, meta, desc = 'desc IA') =>
  (await db.query(`select acq_n8n.midia_registrar('wa',$1,$2,$3::jsonb) r`, [id, desc, meta === undefined ? null : JSON.stringify(meta)])).rows[0].r;
const row = async (id) => (await db.query(
  `select * from acq_n8n.mensagens_entrada where provider_message_id=$1`, [id])).rows[0];
const vinc = (id, a, e) => db.query(`select acq_n8n.stub_vincular('wa',$1,$2,$3)`, [id, a, e]);

// 1. Arquivo antes, IA depois: vínculo e metadados preexistentes preservados
await msg('m1', { mime: 'image/jpeg', tamanho: 10 });
await vinc('m1', 'arq-1', '2026-12-16T10:00:00Z');
let r = await reg('m1', { hash: 'h1', legenda: 'gato', mime: 'outro' });
let x = await row('m1');
ok(r.ok && r.novo, 'arquivo→IA: ok/novo');
ok(x.midia.arquivo_id === 'arq-1' && x.midia.arquivo_em === '2026-12-16T10:00:00Z', 'arquivo→IA: vínculo preservado');
ok(x.midia.mime === 'image/jpeg' && x.midia.tamanho === 10, 'arquivo→IA: metadados preexistentes preservados');
ok(x.midia.legenda === 'gato' && x.media_hash === 'h1' && x.descricao_midia === 'desc IA', 'arquivo→IA: dados da IA gravados');

// 2. IA antes, arquivo depois
await msg('m2');
r = await reg('m2', { hash: 'h2', legenda: 'cão' });
await vinc('m2', 'arq-2', '2026-12-16T11:00:00Z');
x = await row('m2');
ok(r.ok && r.novo && x.midia.arquivo_id === 'arq-2' && x.midia.legenda === 'cão', 'IA→arquivo: ambos presentes');

// 3. Retry: segunda chamada é no-op
const antes = await row('m1');
r = await reg('m1', { hash: 'hX', legenda: 'outra', arquivo_id: 'forjado' }, 'desc nova');
x = await row('m1');
ok(r.ok && r.novo === false, 'retry: novo=false');
ok(JSON.stringify(x.midia) === JSON.stringify(antes.midia) && x.descricao_midia === 'desc IA'
   && x.media_hash === 'h1' && +x.midia_em === +antes.midia_em, 'retry: nada alterado');

// 4. Vínculo forjado com vínculo preexistente: não troca
await msg('m4');
await vinc('m4', 'arq-4', '2026-12-16T12:00:00Z');
await reg('m4', { arquivo_id: 'forjado', arquivo_em: '1999-01-01', hash: 'h4' });
x = await row('m4');
ok(x.midia.arquivo_id === 'arq-4' && x.midia.arquivo_em === '2026-12-16T12:00:00Z', 'forjado: vínculo existente não trocado');

// 5. Vínculo forjado sem vínculo preexistente (ausente): não define
await msg('m5');
r = await reg('m5', { arquivo_id: 'forjado', arquivo_em: '1999-01-01', legenda: 'x' });
x = await row('m5');
ok(r.ok && !('arquivo_id' in x.midia) && !('arquivo_em' in x.midia) && x.midia.legenda === 'x', 'ausente+forjado: vínculo não definido');

// 6. Vínculo ausente, _meta null: vira objeto vazio
await msg('m6');
r = await reg('m6', undefined);
x = await row('m6');
ok(r.ok && JSON.stringify(x.midia) === '{}' && x.midia_em !== null, 'ausente, meta null: midia {}');

// 7. _meta não objeto rejeitado sem gravar
for (const [i, bad] of [[1, [1, 2]], [2, 'texto'], [3, 42], [4, true]]) {
  await msg('m7_' + i);
  r = await reg('m7_' + i, bad);
  x = await row('m7_' + i);
  ok(r.ok === false && r.motivo === 'meta_invalida' && x.midia_em === null && x.midia === null,
     `meta não objeto (${JSON.stringify(bad)}) rejeitado`);
}

// 8. Mensagem inexistente
r = await reg('nao-existe', {});
ok(r.ok === false && r.motivo === 'mensagem_nao_registrada', 'mensagem inexistente');

// 9. midia preexistente não objeto (legado) não quebra
await msg('m9', [1]);
r = await reg('m9', { legenda: 'y' });
x = await row('m9');
ok(r.ok && x.midia.legenda === 'y', 'midia legado não objeto: tratado como vazio');

console.log(`\n${n - falhas}/${n} passaram`);
await db.close();
process.exit(falhas ? 1 : 0);
