// INF-22: teste isolado das migrations de garantia em PGlite (sem credencial, sem projeto Supabase).
//   PGLITE_DIR=<pasta com node_modules/@electric-sql/pglite> node supabase/testes/inf22_garantia_runner.mjs
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { readFileSync } from 'node:fs';
const requireTest = createRequire(resolve(process.env.PGLITE_DIR || 'work/bolso-db-test', 'package.json'));
const { PGlite } = requireTest('@electric-sql/pglite');
const db = new PGlite();
// Recorte mínimo do banco real (compartilhado com inf22_integracao_runner.ts).
await db.exec(readFileSync('supabase/testes/inf22_pglite_base.sql', 'utf8'));
const migrations = [
  'supabase/migrations/20261207110000_inf22_garantia_eventos.sql',
  'supabase/migrations/20261207110100_inf22_trava_aprovacao_anuncio.sql',
  'supabase/migrations/20261207110200_inf22_motor_credito_sombra.sql',
];
for (const pass of ['Applied', 'Re-applied']) {
  for (const m of migrations) {
    try { await db.exec(readFileSync(m, 'utf8')); console.log(`${pass}:`, m); }
    catch (e) { console.error(`${pass} error`, m, e.message, e.where || '', e.position || ''); process.exit(1); }
  }
}
try {
  const results = await db.exec(readFileSync('supabase/testes/inf22_garantia_cenarios.sql', 'utf8'));
  const rows = results.flatMap((r) => r.rows || []).filter((r) => 'ok' in r && 'teste' in r);
  for (const r of rows) console.log(r.ok ? 'OK  ' : 'FAIL', String(r.n).padStart(2), r.teste, r.ok ? '' : (r.detalhe || ''));
  console.log(`${rows.filter((r) => r.ok).length}/${rows.length} passed`);
  if (!rows.length || rows.some((r) => !r.ok)) process.exitCode = 1;
} catch (e) { console.error('Test error', e.message, e.where || '', e.position || ''); process.exitCode = 1; }
await db.close();
