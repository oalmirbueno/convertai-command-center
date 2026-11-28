// @vitest-environment node
import { spawnSync } from "node:child_process";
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
  listReissuedMigrationFiles,
  loadReviewedProjectBaseline,
  parseReviewedProjectBaseline,
  reviewedProjectRef,
} from "../../scripts/prepare-project-migration-ledger.mjs";
import {
  buildProjectMigrationView,
  planProjectMigrationView,
} from "../../scripts/prepare-project-migration-view.mjs";

type LedgerEntry = { version: string; name: string; statements_sha256: string };
const repoRoot = resolve(process.cwd());
import { reviewedMigrationFixture } from "./reviewed-migration-fixture";
const fixtureRoot = reviewedMigrationFixture();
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

// Real production order observed on 2026-11-28: ten later rows were applied
// before the Corte/Meta sources, so those three are reissued after them.
const ORIGIN_VERSIONS = ["20261125202100", "20261125202200", "20261125211700"];
const REISSUED_VERSIONS = ["20261128232000", "20261128232100", "20261128232200"];
const REISSUED_FILENAMES = [
  "20261128232000_mcp_project_grants.sql",
  "20261128232100_mcp_project_video_upload.sql",
  "20261128232200_meta_conexao_token_da_conta.sql",
];
const LATER_OBSERVED: LedgerEntry[] = [
  ["20261126130551", "ads_coleta_quase_tempo_real", "f1bc2509d36a3e2b80207a910d51c384f211c34ce931589654a5a56ae0bcf09c"],
  ["20261126153016", "instagram_audio_e_musica_sugerida", "c3d7c487c94c74f73756b22674bcf31fc54ca52374acf17341aa5e28348fe9bb"],
  ["20261127142626", "vigia_da_ponte_3429", "3c2adc288cf9516b2c3461d25ab193a68dfde731e60e1310cf887f71f7874c93"],
  ["20261127160000", "intermediador_mencoes", "031c34cdebe61d36e47716e3cc3a1ccd7a8ec91ae5ac7935884c01a0790afba0"],
  ["20261127170000", "intermediador_ia_sem_credito", "af566a1656ae8092deb826c848ce7cbed3a2634551710ff3d376a87a80080104"],
  ["20261127180000", "intermediador_escritor_reserva", "c5cb24644e3c8ad5805909a1fd4a6fe6e2fcdb366e6241ff4a35d26f3020c409"],
  ["20261127190000", "intermediador_resposta", "1bf93f45cf36fb6180d975d3fc5a4302cf036ecc664ba14eb695c501bdedd2c7"],
  ["20261127200000", "intermediador_contexto", "dbd2b757a7f2759f54edd757b350b3b4f4dc54f86e09e7a83ad102e121896aaa"],
  ["20261127210000", "intermediador_consulta", "e21649f4f717af8255076a93e722b50a052bb52bc34c1130e5d8243d311faf5c"],
  ["20261127220000", "financeiro_corte_de_custos", "ff81970f2b48da55d41d31a0e9ee0f9f2efcf1f78fabd820218ef4c4a49f4528"],
].map(([version, name, statements_sha256]) => ({ version, name, statements_sha256 }));
const current = () => loadReviewedProjectBaseline({ projectRef: reviewedProjectRef });
const currentPlan = (entries: LedgerEntry[]) =>
  planProjectMigrationView({ projectRef: reviewedProjectRef, ledgerCsv: csv(entries) });
const sortedByVersion = (entries: LedgerEntry[]) =>
  [...entries].sort((left, right) => left.version.localeCompare(right.version));

describe("reviewed project forward-only migration view", () => {
  it("emits exactly the 494 observed rows as aborting sentinels and runs only the three reissued sources, last and with identical bytes", () => {
    const observed = current().document.entries;
    expect(observed).toHaveLength(494);
    expect(observed.slice(-10)).toEqual(LATER_OBSERVED);
    expect(observed.at(-1)!.version).toBe("20261127220000");
    const view = currentPlan(observed);
    expect(view).toMatchObject({
      status: "pending",
      actual_count: 494,
      expected_count: 497,
      reviewed_count: 494,
      sentinel_count: 494,
      pending_versions: REISSUED_VERSIONS,
    });
    expect(view.files).toHaveLength(497);
    const sentinels = view.files.filter((file) => file.kind === "sentinel");
    expect(sentinels.map((file) => file.version)).toEqual(
      observed.map((entry) => entry.version),
    );
    for (const file of sentinels) {
      expect(file.filename).toBe(`${file.version}_production_ledger_sentinel.sql`);
      expect(file.bytes.toString("utf8")).toContain(
        `RAISE EXCEPTION 'Refusing to execute audited migration sentinel ${file.version}'`,
      );
    }
    const sources = current().document.pending_migrations;
    expect(sources.map((entry) => entry.version)).toEqual(REISSUED_VERSIONS);
    expect(sources.map((entry) => entry.reissued_from)).toEqual(ORIGIN_VERSIONS);
    expect(sources.map((entry) => entry.path)).toEqual([
      "supabase/migrations/20261125202100_mcp_project_grants.sql",
      "supabase/migrations/20261125202200_mcp_project_video_upload.sql",
      "supabase/migrations/20261125211700_meta_conexao_token_da_conta.sql",
    ]);
    // Only the three reissued sources execute, after every observed row and in order.
    expect(view.files.slice(-3).map((file) => file.kind)).toEqual(["pending", "pending", "pending"]);
    const pendingFiles = view.files.filter((file) => file.kind === "pending");
    expect(pendingFiles.map((file) => file.version)).toEqual(REISSUED_VERSIONS);
    expect(pendingFiles.map((file) => file.filename)).toEqual(REISSUED_FILENAMES);
    for (const [index, file] of pendingFiles.entries()) {
      expect(file).toMatchObject({
        reissued_from: ORIGIN_VERSIONS[index],
        source_path: sources[index].path,
      });
      expect(file.bytes.equals(readFileSync(resolve(repoRoot, sources[index].path)))).toBe(true);
    }
    // The original versions are neither executable nor sentinels in the plan.
    for (const origin of ORIGIN_VERSIONS) {
      expect(view.files.some((file) => file.version === origin)).toBe(false);
      expect(view.files.some((file) => file.filename.startsWith(origin))).toBe(false);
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

  it("resumes the reissued release without replaying an applied reissue and refuses a gap", () => {
    const observed = current().document.entries;
    const [grants, upload, meta] = current().expected.slice(-3);
    const resumed = currentPlan([...observed, grants]);
    expect(resumed.pending_versions).toEqual(REISSUED_VERSIONS.slice(1));
    expect(resumed.files.find((file) => file.version === grants.version)).toMatchObject({
      kind: "sentinel",
      filename: `${grants.version}_production_ledger_sentinel.sql`,
    });
    expect(currentPlan([...observed, grants, upload, meta])).toMatchObject({
      status: "ready",
      pending_versions: [],
      sentinel_count: 497,
    });
    expect(() => currentPlan([...observed, meta])).toThrow(/out of order/);
  });

  it("rejects a ledger that records any original version instead of its reissue", () => {
    const observed = current().document.entries;
    const sources = current().document.pending_migrations;
    for (const source of sources) {
      const oldRow = {
        version: source.reissued_from,
        name: source.name,
        statements_sha256: source.statements_sha256,
      };
      expect(() => currentPlan(sortedByVersion([...observed, oldRow]))).toThrow(
        /ledger drift/,
      );
    }
  });

  it("builds the official package with publication filenames and no original filenames", () => {
    const root = temporaryRoot();
    const ledgerCsvPath = join(root, "ledger.csv");
    const outputDir = join(root, "view");
    writeFileSync(ledgerCsvPath, csv(current().document.entries));
    const summary = buildProjectMigrationView({
      projectRef: reviewedProjectRef,
      ledgerCsvPath,
      outputDir,
    });
    expect(summary).toMatchObject({ pending_versions: REISSUED_VERSIONS, sentinel_count: 494 });
    const names = readdirSync(outputDir);
    expect(names).toHaveLength(497);
    for (const origin of ORIGIN_VERSIONS)
      expect(names.some((name) => name.startsWith(origin))).toBe(false);
    for (const [index, source] of current().document.pending_migrations.entries()) {
      expect(
        readFileSync(join(outputDir, REISSUED_FILENAMES[index])).equals(
          readFileSync(resolve(repoRoot, source.path)),
        ),
      ).toBe(true);
    }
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

describe("reissued pending migrations (reissued_from)", () => {
  const document = () => clone(current().document);
  const parse = (changed: unknown) =>
    parseReviewedProjectBaseline(JSON.stringify(changed), { projectRef: reviewedProjectRef });

  it("keeps the canonical source path, name and hashes and lists only validated path pairs", () => {
    const pairs = listReissuedMigrationFiles({ projectRef: reviewedProjectRef });
    expect(pairs).toEqual(
      current().document.pending_migrations.map((entry, index) => ({
        source: entry.path,
        target: `supabase/migrations/${REISSUED_FILENAMES[index]}`,
      })),
    );
    const result = spawnSync(
      process.execPath,
      [
        resolve(repoRoot, "scripts/prepare-project-migration-ledger.mjs"),
        "--project-ref",
        reviewedProjectRef,
        "--list-reissued-files",
      ],
      { encoding: "utf8" },
    );
    expect(result.stderr).toBe("");
    expect(result.status).toBe(0);
    expect(result.stdout).toBe(
      pairs.map((pair) => `${pair.source}\t${pair.target}\n`).join(""),
    );
    for (const projectRef of [legacyProjectRef, "unknown-project"]) {
      expect(() => listReissuedMigrationFiles({ projectRef })).toThrow(/reviewed project/);
      const refused = spawnSync(
        process.execPath,
        [
          resolve(repoRoot, "scripts/prepare-project-migration-ledger.mjs"),
          "--project-ref",
          projectRef,
          "--list-reissued-files",
        ],
        { encoding: "utf8" },
      );
      expect(refused.status).toBe(1);
      expect(refused.stdout).toBe("");
    }
  });

  it("refuses a publication path that already exists in the source directory", () => {
    const root = temporaryRoot();
    const sourceDir = join(root, "migrations");
    mkdirSync(sourceDir);
    for (const source of current().document.pending_migrations)
      cpSync(resolve(repoRoot, source.path), join(sourceDir, basename(source.path)));
    writeFileSync(join(sourceDir, REISSUED_FILENAMES[1]), "-- collision\n");
    expect(() =>
      listReissuedMigrationFiles({ projectRef: reviewedProjectRef, sourceDir }),
    ).toThrow(/already exists/);
  });

  it("rejects an original version that is already in the observed snapshot", () => {
    const changed = document();
    const source = changed.pending_migrations[0];
    changed.entries = sortedByVersion([
      ...changed.entries,
      { version: source.reissued_from, name: source.name, statements_sha256: source.statements_sha256 },
    ]);
    expect(() => parse(changed)).toThrow(/already exists in the reviewed snapshot/);
  });

  it("rejects origin conflicts, non-prior origins and origins that are also pending", () => {
    const duplicate = document();
    duplicate.pending_migrations[1] = {
      ...duplicate.pending_migrations[0],
      version: duplicate.pending_migrations[1].version,
    };
    expect(() => parse(duplicate)).toThrow(/reissued more than once/);

    const notPrior = document();
    const first = notPrior.pending_migrations[0];
    first.reissued_from = first.version;
    first.path = `supabase/migrations/${first.version}_${first.name}.sql`;
    expect(() => parse(notPrior)).toThrow(/strictly before/);

    const alsoPending = document();
    const second = alsoPending.pending_migrations[1];
    second.reissued_from = alsoPending.pending_migrations[0].version;
    second.name = alsoPending.pending_migrations[0].name;
    second.path = `supabase/migrations/${second.reissued_from}_${second.name}.sql`;
    expect(() => parse(alsoPending)).toThrow(/also a pending version/);
  });

  it("requires the path to carry the origin version and only accepts supabase_cli_split", () => {
    const mismatch = document();
    mismatch.pending_migrations[0].reissued_from = "20261125202101";
    expect(() => parse(mismatch)).toThrow(/canonical paths/);

    const malformed = document();
    malformed.pending_migrations[0].reissued_from = 20261125202100;
    expect(() => parse(malformed)).toThrow(/canonical paths/);

    const runner = document();
    runner.pending_migrations[0].hash_mode = "runner_exact_sql";
    runner.pending_migrations[0].statements_sha256 = runner.pending_migrations[0].local_sha256;
    expect(() => parse(runner)).toThrow(/must use supabase_cli_split/);

    const extra = document();
    extra.pending_migrations[0].reissued_to = "20261128232000";
    expect(() => parse(extra)).toThrow(/invalid contract/);

    const drift = document();
    drift.pending_migrations[2].local_sha256 = "a".repeat(64);
    expect(() => parse(drift)).toThrow(/local hash drift/);
  });

  it("keeps manifests without reissued_from compatible (canonical filenames, no pairs)", () => {
    const view = plan();
    const pending = view.files.filter((file) => file.kind === "pending");
    expect(pending.map((file) => file.filename)).toEqual(
      baseline().document.pending_migrations.map((entry) => basename(entry.path)),
    );
    for (const file of pending) expect(file).not.toHaveProperty("reissued_from");
    expect(listReissuedMigrationFiles(options)).toEqual([]);
    const listed = spawnSync(
      process.execPath,
      [
        resolve(repoRoot, "scripts/prepare-project-migration-ledger.mjs"),
        "--project-ref",
        reviewedProjectRef,
        "--repo-root",
        fixtureRoot,
        "--list-reissued-files",
      ],
      { encoding: "utf8" },
    );
    expect(listed.status).toBe(0);
    expect(listed.stdout).toBe("");
  });

  it("stages the reissue in CI after shadow isolation, before the replay, and restores it before code tests", () => {
    const workflow = readFileSync(
      resolve(repoRoot, ".github/workflows/supabase-db-tests.yml"),
      "utf8",
    );
    const at = (needle: string) => {
      const index = workflow.indexOf(needle);
      expect(index, needle).toBeGreaterThanOrEqual(0);
      return index;
    };
    const stage = at("- name: Stage reissued migrations under their publication versions");
    const restore = at("- name: Restore reissued migrations to their canonical paths");
    expect(at("- name: Verify append-only migration ledger")).toBeLessThan(stage);
    expect(at("- name: Stage canonical-only migrations for the empty CI database")).toBeLessThan(stage);
    expect(stage).toBeLessThan(at("- name: Start Supabase local stack"));
    expect(stage).toBeLessThan(at("run: supabase db reset --local --no-seed"));
    expect(at("- name: Run isolated synthetic SQL contracts")).toBeLessThan(restore);
    expect(restore).toBeLessThan(at("- name: Restore runner shadow migrations"));
    for (const later of [
      "- name: Run real Auth browser profile matrix against ephemeral Supabase",
      "- name: Run unit tests",
      "- name: Check TypeScript",
      "- name: Validate versioned Lovable MCP compatibility artifacts",
    ])
      expect(restore).toBeLessThan(at(later));
    const stageStep = workflow.slice(stage, at("- name: Log Supabase CLI capabilities"));
    expect(stageStep).toContain(
      "--project-ref jjjtkowvxemvituvywvf --list-reissued-files",
    );
    expect(stageStep).toContain('test ! -e "$target"');
    expect(stageStep).not.toMatch(/continue-on-error|\|\| true/);
    const restoreStep = workflow.slice(restore, at("- name: Restore runner shadow migrations"));
    expect(restoreStep).toContain("if: always()");
    expect(restoreStep).toContain("Refusing to overwrite");
    expect(restoreStep).toContain('git diff --quiet -- "$source"');
    expect(restoreStep).not.toMatch(/continue-on-error|\|\| true/);
  });
});
