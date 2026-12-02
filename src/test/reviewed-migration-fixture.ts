import { createHash } from "node:crypto";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { afterAll } from "vitest";
import { supabaseStatementsSha256 } from "../../scripts/prepare-production-migration-view.mjs";

const baselinePath = "supabase/deployment-baselines/jjjtkowvxemvituvywvf.json";

type PendingMigration = {
  version: string;
  name: string;
  path: string;
  local_sha256: string;
  statements_sha256: string;
  hash_mode: "supabase_cli_split" | "runner_exact_sql";
};

// Isolated copy of the reviewed baseline cut at `reviewedRows`, with its own
// pending SQL. The real baseline and the real migration sources are only read.
function isolatedBaselineFixture(
  reviewedRows: number,
  pending: (bytes: Buffer, filename: string) => PendingMigration,
  files: string[],
) {
  const root = mkdtempSync(join(tmpdir(), "reviewed-migration-fixture-"));
  afterAll(() => {
    if (
      dirname(resolve(root)) !== resolve(tmpdir()) ||
      !basename(root).startsWith("reviewed-migration-fixture-")
    )
      throw new Error("Unexpected fixture path");
    rmSync(root, { recursive: true });
  });
  const doc = JSON.parse(readFileSync(resolve(baselinePath), "utf8"));
  if (doc.entries.length < reviewedRows)
    throw new Error("Reviewed baseline is shorter than the fixture cut");
  doc.entries = doc.entries.slice(0, reviewedRows);
  mkdirSync(join(root, "supabase/migrations"), { recursive: true });
  doc.pending_migrations = files.map((name) => {
    const path = "supabase/migrations/" + name;
    const bytes = readFileSync(resolve(path));
    writeFileSync(join(root, path), bytes);
    return pending(bytes, name);
  });
  mkdirSync(join(root, "supabase/deployment-baselines"), { recursive: true });
  writeFileSync(join(root, baselinePath), JSON.stringify(doc));
  return root;
}

// The original 206 + 3 scenario is a fixture, not today's production ledger.
// Keep testing partial deployment and out-of-order protection after later releases.
export function reviewedMigrationFixture() {
  return isolatedBaselineFixture(
    206,
    (bytes, name) => ({
      version: name.slice(0, 14),
      name: name.slice(15, -4),
      path: "supabase/migrations/" + name,
      local_sha256: createHash("sha256").update(bytes).digest("hex"),
      statements_sha256: supabaseStatementsSha256(bytes.toString()),
      hash_mode: "supabase_cli_split",
    }),
    [
      "20260912213530_rpc_caller_boundaries_preserve_data.sql",
      "20260912213638_secure_publication_cancellation_dispatch.sql",
      "20260914174905_central_review_versioned_approval.sql",
    ],
  );
}

// The 484 + 3 package reviewed on 25/11/2026, verbatim. On 02/12/2026 the
// production catalog had moved 16 rows past these three slots without them, so
// the real baseline no longer lists them: they are held out of that release and
// need new incremental reviewed versions. The hashes stay pinned as literals so
// this fixture also proves the held SQL sources are untouched.
export const heldCorteMetaMigrations: PendingMigration[] = [
  {
    version: "20261125202100",
    name: "mcp_project_grants",
    path: "supabase/migrations/20261125202100_mcp_project_grants.sql",
    local_sha256: "02bc14c59515938b6895c54c83cd37f260890cc1caebb359edd2af5e2dc94d16",
    statements_sha256: "afe80289ac2692add5bbafe572b740cdbd87d71bc068ed1235b3bb549955d3a2",
    hash_mode: "supabase_cli_split",
  },
  {
    version: "20261125202200",
    name: "mcp_project_video_upload",
    path: "supabase/migrations/20261125202200_mcp_project_video_upload.sql",
    local_sha256: "05289667d228b8dd32a2a82494e0792341af7338c70a640b10f8af11d8229f63",
    statements_sha256: "e282d3c9bb7a14763affa7cda74159e1170f9495d7cdaa0aecb6b6fa141915df",
    hash_mode: "supabase_cli_split",
  },
  {
    version: "20261125211700",
    name: "meta_conexao_token_da_conta",
    path: "supabase/migrations/20261125211700_meta_conexao_token_da_conta.sql",
    local_sha256: "e1c4f5934cd96f0e79de9df0ced57b01aa902db29d41acb32a05910864297931",
    statements_sha256: "2db795200c1688df50937b238d97ceb57ffe92432e452705f518135fc3c7af1e",
    hash_mode: "supabase_cli_split",
  },
];

export function heldCorteMetaFixture() {
  return isolatedBaselineFixture(
    484,
    (_bytes, name) =>
      heldCorteMetaMigrations.find((entry) => basename(entry.path) === name)!,
    heldCorteMetaMigrations.map((entry) => basename(entry.path)),
  );
}
