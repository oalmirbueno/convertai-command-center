// @vitest-environment node
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  compareProjectLedger,
  legacyProjectRef,
  loadReviewedProjectBaseline,
  reviewedProjectRef,
} from "../../scripts/prepare-project-migration-ledger.mjs";
import {
  buildProjectMigrationView,
  planProjectMigrationView,
} from "../../scripts/prepare-project-migration-view.mjs";

type LedgerEntry = { version: string; name: string; statements_sha256: string };
const repoRoot = resolve(process.cwd());
import {
  heldCorteMetaFixture,
  heldCorteMetaMigrations,
  reviewedMigrationFixture,
} from "./reviewed-migration-fixture";
const fixtureRoot = reviewedMigrationFixture();
const heldRoot = heldCorteMetaFixture();
const options = { projectRef: reviewedProjectRef, repoRoot: fixtureRoot };
const baseline = () => loadReviewedProjectBaseline(options);
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const temporaryRoots: string[] = [];
const temporaryRoot = () => {
  const root = mkdtempSync(join(tmpdir(), "reviewed-project-migration-test-"));
  temporaryRoots.push(root);
  return root;
};
afterEach(() => {
  for (const root of temporaryRoots.splice(0)) {
    if (
      dirname(resolve(root)) !== resolve(tmpdir()) ||
      !basename(root).startsWith("reviewed-project-migration-test-")
    ) {
      throw new Error("Unexpected temporary test directory");
    }
    rmSync(root, { recursive: true });
  }
});
const csv = (entries: LedgerEntry[]) =>
  "remote_version,remote_name,remote_statements_sha256\r\n" +
  entries
    .map((entry) =>
      [entry.version, entry.name, entry.statements_sha256]
        .map((value) => `"${value.replace(/"/g, '""')}"`)
        .join(","),
    )
    .join("\r\n") +
  "\r\n";
const plan = (entries = baseline().document.entries) =>
  planProjectMigrationView({ ...options, ledgerCsv: csv(entries) });

describe("reviewed project forward-only migration view", () => {
  it("treats the real reviewed baseline as exactly the 500 applied rows: sentinels only, nothing to run", () => {
    const current = loadReviewedProjectBaseline({ projectRef: reviewedProjectRef });
    const observed = current.document.entries;
    expect(observed).toHaveLength(500);
    expect(current.document.pending_migrations).toEqual([]);
    expect(current.expected).toEqual(observed);
    const real = (entries: LedgerEntry[]) =>
      planProjectMigrationView({
        projectRef: reviewedProjectRef,
        ledgerCsv: csv(entries),
      });
    const view = real(observed);
    expect(view).toMatchObject({
      status: "ready",
      actual_count: 500,
      expected_count: 500,
      reviewed_count: 500,
      sentinel_count: 500,
      pending_versions: [],
      missing_reviewed_versions: [],
      unexpected_versions: [],
      changed_versions: [],
    });
    expect(view.files).toHaveLength(500);
    expect(view.files.map((file) => file.version)).toEqual(
      observed.map((entry) => entry.version),
    );
    for (const file of view.files) {
      expect(file.kind).toBe("sentinel");
      expect(file.filename).toBe(`${file.version}_production_ledger_sentinel.sql`);
      expect(file.bytes.toString("utf8")).toContain(
        `RAISE EXCEPTION 'Refusing to execute audited migration sentinel ${file.version}'`,
      );
    }
    // The Corte and Meta slots are held out of this release: never packaged,
    // neither as SQL nor as an applied sentinel, while their sources stay put.
    for (const held of heldCorteMetaMigrations) {
      expect(observed.some((entry) => entry.version === held.version)).toBe(false);
      expect(view.files.some((file) => file.version === held.version)).toBe(false);
      expect(
        view.files.some((file) => file.filename.startsWith(held.version)),
      ).toBe(false);
      expect(
        createHash("sha256")
          .update(readFileSync(resolve(repoRoot, held.path)))
          .digest("hex"),
      ).toBe(held.local_sha256);
    }
    // Readiness stays exact: the catalog before the 16 new rows, a catalog one
    // row short, a held slot recorded as applied and a hash change are all drift.
    expect(() => real(observed.slice(0, 484))).toThrow(/ledger drift/);
    expect(() => real(observed.slice(0, -1))).toThrow(/ledger drift/);
    const heldAsApplied = heldCorteMetaMigrations.map(
      ({ version, name, statements_sha256 }) => ({ version, name, statements_sha256 }),
    );
    expect(() =>
      real([...observed.slice(0, 484), ...heldAsApplied, ...observed.slice(484)]),
    ).toThrow(/ledger drift/);
    const tampered = clone(observed);
    tampered.at(-1)!.statements_sha256 = "f".repeat(64);
    expect(() => real(tampered)).toThrow(/ledger drift/);
  });

  it("emits exactly the 484 observed rows as aborting sentinels and runs only the two Corte migrations and the Meta migration", () => {
    // Same package as before the 02/12 reconciliation, now from an isolated
    // fixture: the real baseline has no pending SQL left to exercise this path.
    const held = { projectRef: reviewedProjectRef, repoRoot: heldRoot };
    const current = loadReviewedProjectBaseline(held);
    const observed = current.document.entries;
    expect(observed).toHaveLength(484);
    expect(observed).toEqual(
      loadReviewedProjectBaseline({
        projectRef: reviewedProjectRef,
      }).document.entries.slice(0, 484),
    );
    const view = planProjectMigrationView({
      ...held,
      ledgerCsv: csv(observed),
    });
    const pendingVersions = ["20261125202100", "20261125202200", "20261125211700"];
    expect(view).toMatchObject({
      status: "pending",
      actual_count: 484,
      expected_count: 487,
      reviewed_count: 484,
      sentinel_count: 484,
      pending_versions: pendingVersions,
    });
    expect(view.files).toHaveLength(487);
    const sentinels = view.files.filter((file) => file.kind === "sentinel");
    expect(sentinels.map((file) => file.version)).toEqual(
      observed.map((entry) => entry.version),
    );
    for (const file of sentinels) {
      expect(file.bytes.toString("utf8")).toContain(
        `RAISE EXCEPTION 'Refusing to execute audited migration sentinel ${file.version}'`,
      );
    }
    const sources = current.document.pending_migrations;
    const pendingFiles = view.files.filter((file) => file.kind === "pending");
    expect(sources.map((entry) => entry.version)).toEqual(pendingVersions);
    expect(pendingFiles.map((file) => file.version)).toEqual(pendingVersions);
    expect(pendingFiles.map((file) => file.filename)).toEqual([
      "20261125202100_mcp_project_grants.sql",
      "20261125202200_mcp_project_video_upload.sql",
      "20261125211700_meta_conexao_token_da_conta.sql",
    ]);
    for (const [index, file] of pendingFiles.entries()) {
      expect(file.filename).toBe(basename(sources[index].path));
      expect(file.bytes.equals(readFileSync(resolve(repoRoot, sources[index].path)))).toBe(true);
    }
    const renewal = view.files.find((file) => file.version === "20261021154113")!;
    expect(renewal.kind).toBe("sentinel");
    expect(renewal.filename).toBe("20261021154113_production_ledger_sentinel.sql");
    expect(renewal.bytes.toString("utf8")).not.toContain("membros_crm");
    const financeiroEntry = observed.find((entry) => entry.version === "20261119224325")!;
    expect(financeiroEntry.name).toBe("licencas_dk_financeiro");
    const financeiro = view.files.find((file) => file.version === "20261119224325")!;
    expect(financeiro.kind).toBe("sentinel");
    expect(financeiro.filename).toBe("20261119224325_production_ledger_sentinel.sql");
    expect(financeiro.bytes.toString("utf8")).toContain(
      "RAISE EXCEPTION 'Refusing to execute audited migration sentinel 20261119224325'",
    );
    expect(observed.some((entry) => entry.version === "20261120090000")).toBe(false);
    expect(view.files.some((file) => file.version === "20261120090000")).toBe(false);
    expect(
      view.files.some((file) => file.filename.startsWith("20261120090000")),
    ).toBe(false);
  });

  it("preserves all 206 historical versions as aborting sentinels and includes only the three reviewed SQL files", () => {
    const view = plan();
    expect(view).toMatchObject({
      status: "pending",
      actual_count: 206,
      expected_count: 209,
      reviewed_count: 206,
      sentinel_count: 206,
    });
    expect(view.pending_versions).toEqual([
      "20260912213530",
      "20260912213638",
      "20260914174905",
    ]);
    expect(view.files).toHaveLength(209);
    expect(new Set(view.files.map((file) => file.version)).size).toBe(209);
    for (const file of view.files.filter((file) => file.kind === "sentinel")) {
      expect(file.bytes.toString("utf8")).toContain(
        `RAISE EXCEPTION 'Refusing to execute audited migration sentinel ${file.version}'`,
      );
      expect(file.bytes.toString("utf8")).not.toMatch(
        /(?:INSERT INTO|UPDATE|DELETE FROM)\s+(?:supabase_migrations\.)?schema_migrations/i,
      );
    }
    for (const source of baseline().document.pending_migrations) {
      const file = view.files.find(
        (candidate) => candidate.version === source.version,
      )!;
      expect(file.kind).toBe("pending");
      expect(file.filename).toBe(basename(source.path));
      expect(
        file.bytes.equals(readFileSync(resolve(repoRoot, source.path))),
      ).toBe(true);
    }
  });

  it("resumes after the first pending migration without replaying it", () => {
    const view = plan(baseline().expected.slice(0, -2));
    expect(view.sentinel_count).toBe(207);
    expect(view.pending_versions).toEqual(["20260912213638", "20260914174905"]);
    expect(view.files.at(-3)?.kind).toBe("sentinel");
    expect(view.files.at(-2)?.kind).toBe("pending");
    expect(view.files.at(-1)?.kind).toBe("pending");
  });

  it("preserves the deployed 208 rows and prepares only Central for the incremental release", () => {
    const view = plan(baseline().expected.slice(0, 208));
    expect(view).toMatchObject({
      status: "pending",
      actual_count: 208,
      expected_count: 209,
      sentinel_count: 208,
    });
    expect(view.pending_versions).toEqual(["20260914174905"]);
    const pending = view.files.filter((file) => file.kind === "pending");
    expect(pending).toHaveLength(1);
    expect(pending[0].filename).toBe(
      "20260914174905_central_review_versioned_approval.sql",
    );
    expect(
      pending[0].bytes.equals(
        readFileSync(
          resolve(
            repoRoot,
            "supabase/migrations/20260914174905_central_review_versioned_approval.sql",
          ),
        ),
      ),
    ).toBe(true);
  });

  it("emits only sentinels when all 209 exact rows are already applied", () => {
    const view = plan(baseline().expected);
    expect(view).toMatchObject({
      status: "ready",
      sentinel_count: 209,
      pending_versions: [],
    });
    expect(view.files.every((file) => file.kind === "sentinel")).toBe(true);
  });

  it.each(["missing", "name", "hash", "unexpected"] as const)(
    "rejects %s historical drift before producing a package",
    (kind) => {
      const entries: LedgerEntry[] = clone(baseline().document.entries);
      if (kind === "missing") entries.shift();
      if (kind === "name") entries[0].name += "_changed";
      if (kind === "hash") entries[0].statements_sha256 = "a".repeat(64);
      if (kind === "unexpected")
        entries.push({
          version: "20990101000000",
          name: "unexpected",
          statements_sha256: "a".repeat(64),
        });
      expect(() => plan(entries)).toThrow(/ledger drift/);
    },
  );

  it("refuses a gap before a newer applied migration instead of requiring include-all", () => {
    const { document, expected } = baseline();
    expect(() => plan([...document.entries, expected.at(-1)!])).toThrow(
      /out of order/,
    );
  });

  it("rejects malformed CSV, duplicate versions and every unreviewed project, including the legacy target", () => {
    const entries = baseline().document.entries;
    expect(() =>
      planProjectMigrationView({ ...options, ledgerCsv: "version,name\n" }),
    ).toThrow(/header/);
    expect(() => plan([entries[0], ...entries])).toThrow(/duplicate/);
    for (const projectRef of [
      undefined,
      legacyProjectRef,
      "unknown-project",
      "../outside",
    ]) {
      expect(() =>
        planProjectMigrationView({ projectRef, ledgerCsv: csv(entries) }),
      ).toThrow(/own reviewed deployment view/);
    }
  });

  it("validates a backup source directory for postflight without reading normalized sentinel files as source", () => {
    const root = temporaryRoot();
    const sourceDir = join(root, "repository-migrations");
    const isolatedRepo = join(root, "checkout");
    mkdirSync(sourceDir);
    mkdirSync(join(isolatedRepo, "supabase/deployment-baselines"), {
      recursive: true,
    });
    cpSync(
      resolve(
        fixtureRoot,
        `supabase/deployment-baselines/${reviewedProjectRef}.json`,
      ),
      join(
        isolatedRepo,
        `supabase/deployment-baselines/${reviewedProjectRef}.json`,
      ),
    );
    for (const source of baseline().document.pending_migrations)
      cpSync(
        resolve(repoRoot, source.path),
        join(sourceDir, basename(source.path)),
      );
    const postflight = {
      projectRef: reviewedProjectRef,
      repoRoot: isolatedRepo,
      sourceDir,
    };
    expect(compareProjectLedger(baseline().expected, postflight).status).toBe(
      "ready",
    );
    expect(
      planProjectMigrationView({
        ...postflight,
        ledgerCsv: csv(baseline().expected),
      }).sentinel_count,
    ).toBe(209);
    const ledgerCsvPath = join(root, "postflight.csv");
    writeFileSync(ledgerCsvPath, csv(baseline().expected));
    const commonArgs = [
      "--project-ref",
      reviewedProjectRef,
      "--repo-root",
      isolatedRepo,
      "--source-dir",
      sourceDir,
    ];
    const inspection = spawnSync(
      process.execPath,
      [
        resolve(repoRoot, "scripts/prepare-project-migration-ledger.mjs"),
        ...commonArgs,
        "--check-ledger-csv",
        ledgerCsvPath,
      ],
      { encoding: "utf8" },
    );
    expect(inspection.stderr).toBe("");
    expect(inspection.status).toBe(0);
    expect(JSON.parse(inspection.stdout).status).toBe("ready");
    const outputDir = join(root, "postflight-view");
    const build = spawnSync(
      process.execPath,
      [
        resolve(repoRoot, "scripts/prepare-project-migration-view.mjs"),
        ...commonArgs,
        "--ledger-csv",
        ledgerCsvPath,
        "--output-dir",
        outputDir,
      ],
      { encoding: "utf8" },
    );
    expect(build.stderr).toBe("");
    expect(build.status).toBe(0);
    expect(JSON.parse(build.stdout)).toMatchObject({
      status: "ready",
      sentinel_count: 209,
      pending_versions: [],
    });
    expect(readdirSync(outputDir)).toHaveLength(209);
    const first = join(
      sourceDir,
      basename(baseline().document.pending_migrations[0].path),
    );
    writeFileSync(first, "-- changed source\n");
    expect(() =>
      planProjectMigrationView({
        ...postflight,
        ledgerCsv: csv(baseline().expected),
      }),
    ).toThrow(/local hash drift/);
  }, 30000);

  it("refuses a new runner_exact_sql entry because CLI deployment would produce a different ledger hash", () => {
    const root = temporaryRoot();
    const { document } = baseline();
    const changed = clone(document);
    changed.pending_migrations[0].hash_mode = "runner_exact_sql";
    changed.pending_migrations[0].statements_sha256 =
      changed.pending_migrations[0].local_sha256;
    mkdirSync(join(root, "supabase/deployment-baselines"), { recursive: true });
    writeFileSync(
      join(root, `supabase/deployment-baselines/${reviewedProjectRef}.json`),
      JSON.stringify(changed),
    );
    expect(() =>
      planProjectMigrationView({
        projectRef: reviewedProjectRef,
        repoRoot: root,
        sourceDir: resolve(repoRoot, "supabase/migrations"),
        ledgerCsv: csv(document.entries),
      }),
    ).toThrow(/not compatible with Supabase CLI/);
  });

  it("builds a real isolated package via CLI and leaves the source unchanged", () => {
    const root = temporaryRoot();
    const ledgerCsvPath = join(root, "ledger.csv");
    const outputDir = join(root, "view");
    const source = baseline().document.pending_migrations[0];
    const before = readFileSync(resolve(repoRoot, source.path));
    writeFileSync(ledgerCsvPath, csv(baseline().document.entries));
    const result = spawnSync(
      process.execPath,
      [
        resolve(repoRoot, "scripts/prepare-project-migration-view.mjs"),
        "--project-ref",
        reviewedProjectRef,
        "--repo-root",
        fixtureRoot,
        "--ledger-csv",
        ledgerCsvPath,
        "--output-dir",
        outputDir,
      ],
      { encoding: "utf8" },
    );
    expect(result.stderr).toBe("");
    expect(result.status).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({
      pending_versions: ["20260912213530", "20260912213638", "20260914174905"],
      sentinel_count: 206,
    });
    expect(readdirSync(outputDir)).toHaveLength(209);
    expect(
      readFileSync(join(outputDir, basename(source.path))).equals(before),
    ).toBe(true);
    expect(readFileSync(resolve(repoRoot, source.path)).equals(before)).toBe(
      true,
    );
    expect(() =>
      buildProjectMigrationView({ ...options, ledgerCsvPath, outputDir }),
    ).toThrow(/already exists/);
    expect(() =>
      buildProjectMigrationView({
        ...options,
        ledgerCsvPath,
        outputDir: join(fixtureRoot, "supabase/migrations/unsafe"),
      }),
    ).toThrow(/outside the migration source/);
  }, 30000);

  it("fails the CLI without explicit project or required paths", () => {
    const script = resolve(
      repoRoot,
      "scripts/prepare-project-migration-view.mjs",
    );
    for (const args of [[], ["--project-ref"], ["--unknown", "value"]]) {
      const result = spawnSync(process.execPath, [script, ...args], {
        encoding: "utf8",
      });
      expect(result.status).toBe(1);
      expect(result.stdout).toBe("");
    }
  });
});
