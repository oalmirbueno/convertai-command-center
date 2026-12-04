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
import { createHash } from "node:crypto";
import { supabaseStatementsSha256 } from "../../scripts/prepare-production-migration-view.mjs";
import {
  compareProjectLedger,
  legacyProjectRef,
  listSupersededReplaySources,
  loadReviewedProjectBaseline,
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

// Official Corte strategy (2026-12-04): the 504 observed production rows were
// audited without divergence. Production never recorded the historical Corte
// sources, so two ADDITIVE candidates run after the newest row instead of
// replaying or reissuing them. The Meta source is no longer part of this release.
const OBSERVED_COUNT = 504;
const ADDITIVE_FILENAMES = [
  "20261204130611_mcp_project_grants_aditivo.sql",
  "20261204130614_mcp_project_video_upload_aditivo.sql",
];
const RELEASE_FILENAMES = [
  ...ADDITIVE_FILENAMES,
  "20261204143219_agenda_respeita_aprovacao_dispensada.sql",
  "20261204151519_estudio_arquivo_de_entregas.sql",
];
const RELEASE_VERSIONS = RELEASE_FILENAMES.map((filename) => filename.split("_", 1)[0]);
// Historical sources superseded by the additive candidates (replay-only staging).
const SUPERSEDED_SOURCES = [
  "supabase/migrations/20261125202100_mcp_project_grants.sql",
  "supabase/migrations/20261125202200_mcp_project_video_upload.sql",
];
// Never recorded and never executed by this release.
const ABSENT_HISTORICAL_VERSIONS = ["20261125202100", "20261125202200", "20261125211700"];
const LATER_OBSERVED: LedgerEntry[] = [
  ["20261130122648", "crm_trafego_pago", "7c2d2b058632c4a53884eece71cadc4c7d978a30a9c97cf2d86e139319112a08"],
  ["20261130130510", "crm_vendedor_anuncios", "de6ec29a6916157dfde680e9f14c93d7b705c89039f6476b34cf9b82b4613460"],
  ["20261130161709", "acq_n8n_ig_palavras_comentario_dm", "9ae0edee0bc54bb1876d080e292082c350956537f8099553c76b12c652ae27b4"],
  ["20261130161931", "acq_n8n_ig_resultado_envio_estado_rascunho", "80375a7eb749e1832569ff8e675289d6677ed181d1349855543483ffc1b7aa49"],
  ["20261130162404", "acq_n8n_ig_palavras_grants_worker", "a6afd4947f3dbabab4a433946ebc77ca3de51888e1753fd261914cbd5debfbbf"],
  ["20261202130411", "grupos_para_agentes", "2820d02ca9a038d9e30ffe41b0cc12918d59c1981b43418d8372d5bb4fcaa445"],
  ["20261203125546", "aviso_so_peca_nova", "8542213480310427918b64c8a97887cd79e1c26b83983b5e9bccec05e2ae0ccd"],
  ["20261203152541", "intermediador_completo", "9f00cdebd68455aca4a2f3d99de8c8af39c6cd73c83c9a37e71787d2a10095c5"],
  ["20261203225926", "metadado_de_arquivo_travado", "e178759819e999022f2f2dc2b7b3ae5e7d15ca3adcbb43a9ea5de74821653203"],
  ["20261203225935", "post_novo_nasce_story_ou_reel", "cea94125e0e068d62bc72d499e5068195e946136c275b1ddc3b1a67d39324b8d"],
].map(([version, name, statements_sha256]) => ({ version, name, statements_sha256 }));
const sha256 = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const current = () => loadReviewedProjectBaseline({ projectRef: reviewedProjectRef });
const currentPlan = (entries: LedgerEntry[]) =>
  planProjectMigrationView({ projectRef: reviewedProjectRef, ledgerCsv: csv(entries) });
const sortedByVersion = (entries: LedgerEntry[]) =>
  [...entries].sort((left, right) => left.version.localeCompare(right.version));

describe("reviewed project forward-only migration view", () => {
  it(`emits exactly the ${OBSERVED_COUNT} observed rows as aborting sentinels and runs only the reviewed Corte, Softy and Estúdio migrations, last and with identical bytes`, () => {
    const observed = current().document.entries;
    expect(observed).toHaveLength(OBSERVED_COUNT);
    expect(observed.slice(-10)).toEqual(LATER_OBSERVED);
    expect(observed.at(-1)!.version).toBe("20261203225935");
    const view = currentPlan(observed);
    expect(view).toMatchObject({
      status: "pending",
      actual_count: OBSERVED_COUNT,
      expected_count: OBSERVED_COUNT + RELEASE_VERSIONS.length,
      reviewed_count: OBSERVED_COUNT,
      sentinel_count: OBSERVED_COUNT,
      pending_versions: RELEASE_VERSIONS,
    });
    expect(view.files).toHaveLength(OBSERVED_COUNT + RELEASE_VERSIONS.length);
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
    expect(sources.map((entry) => entry.version)).toEqual(RELEASE_VERSIONS);
    expect(sources.map((entry) => entry.path)).toEqual(
      RELEASE_FILENAMES.map((name) => `supabase/migrations/${name}`),
    );
    expect(sources.map((entry) => entry.name)).toEqual([
      "mcp_project_grants_aditivo",
      "mcp_project_video_upload_aditivo",
      "agenda_respeita_aprovacao_dispensada",
      "estudio_arquivo_de_entregas",
    ]);
    // Canonical contract only: no reissue metadata, hashes pinned to the bytes.
    for (const source of sources) {
      expect(Object.keys(source).sort()).toEqual(
        ["hash_mode", "local_sha256", "name", "path", "statements_sha256", "version"],
      );
      expect(source.hash_mode).toBe("supabase_cli_split");
      const bytes = readFileSync(resolve(repoRoot, source.path));
      expect(sha256(bytes)).toBe(source.local_sha256);
      expect(supabaseStatementsSha256(bytes.toString())).toBe(source.statements_sha256);
    }
    // All release migrations run after the observed production history.
    expect(view.files.slice(-RELEASE_VERSIONS.length).map((file) => file.kind)).toEqual(RELEASE_VERSIONS.map(() => "pending"));
    const pendingFiles = view.files.filter((file) => file.kind === "pending");
    expect(pendingFiles.map((file) => file.version)).toEqual(RELEASE_VERSIONS);
    expect(pendingFiles.map((file) => file.filename)).toEqual(RELEASE_FILENAMES);
    for (const [index, file] of pendingFiles.entries()) {
      expect(file).not.toHaveProperty("reissued_from");
      expect(file).not.toHaveProperty("source_path");
      expect(file.bytes.equals(readFileSync(resolve(repoRoot, sources[index].path)))).toBe(true);
    }
    // The historical versions are neither executable nor sentinels in the plan.
    for (const origin of ABSENT_HISTORICAL_VERSIONS) {
      expect(observed.some((entry) => entry.version === origin)).toBe(false);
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

  it("resumes the additive release after a recorded migration and refuses a gap", () => {
    const observed = current().document.entries;
    const [grants, upload, agenda, arquivo] = current().expected.slice(-RELEASE_VERSIONS.length);
    const resumed = currentPlan([...observed, grants]);
    expect(resumed.pending_versions).toEqual(RELEASE_VERSIONS.slice(1));
    expect(resumed.files.find((file) => file.version === grants.version)).toMatchObject({
      kind: "sentinel",
      filename: grants.version + "_production_ledger_sentinel.sql",
    });
    expect(currentPlan([...observed, grants, upload, agenda, arquivo])).toMatchObject({
      status: "ready",
      pending_versions: [],
      sentinel_count: OBSERVED_COUNT + RELEASE_VERSIONS.length,
    });
    expect(() => currentPlan([...observed, upload])).toThrow(/out of order/);
  });

  it("rejects a ledger with an unaudited historical migration", () => {
    const observed = current().document.entries;
    for (const source of ABSENT_HISTORICAL_VERSIONS) {
      const oldRow: LedgerEntry = {
        version: source,
        name: "historical_migration",
        statements_sha256: sha256(Buffer.from(source)),
      };
      expect(() => currentPlan(sortedByVersion([...observed, oldRow]))).toThrow(
        /ledger drift/,
      );
    }
  });

  it("builds the official package with only the reviewed release SQL", () => {
    const root = temporaryRoot();
    const ledgerCsvPath = join(root, "ledger.csv");
    const outputDir = join(root, "view");
    writeFileSync(ledgerCsvPath, csv(current().document.entries));
    const summary = buildProjectMigrationView({
      projectRef: reviewedProjectRef,
      ledgerCsvPath,
      outputDir,
    });
    expect(summary).toMatchObject({
      pending_versions: RELEASE_VERSIONS,
      sentinel_count: OBSERVED_COUNT,
    });
    const names = readdirSync(outputDir);
    expect(names).toHaveLength(OBSERVED_COUNT + RELEASE_VERSIONS.length);
    for (const origin of ABSENT_HISTORICAL_VERSIONS) {
      expect(names.some((name) => name.startsWith(origin))).toBe(false);
    }
    for (const [index, source] of current().document.pending_migrations.entries()) {
      expect(readFileSync(join(outputDir, RELEASE_FILENAMES[index]))).toEqual(
        readFileSync(resolve(repoRoot, source.path)),
      );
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

describe("superseded migration sources in the disposable CI replay", () => {
  it("lists the two historical sources after checking their pinned hashes", () => {
    expect(listSupersededReplaySources({ projectRef: reviewedProjectRef })).toEqual(
      SUPERSEDED_SOURCES.map((source, index) => ({
        source,
        superseded_by: "supabase/migrations/" + ADDITIVE_FILENAMES[index],
      })),
    );
    expect(listSupersededReplaySources(options)).toEqual([]);
  });

  it("fails closed if the historical source has changed", () => {
    const directory = temporaryRoot();
    const candidates = current().document.pending_migrations.map((entry) => entry.path);
    for (const path of [...SUPERSEDED_SOURCES, ...candidates]) {
      cpSync(resolve(repoRoot, path), join(directory, basename(path)));
    }
    writeFileSync(join(directory, basename(SUPERSEDED_SOURCES[0])), "-- drift\n");
    expect(() =>
      listSupersededReplaySources({ projectRef: reviewedProjectRef, sourceDir: directory }),
    ).toThrow(/superseded source hash drift/);
  });

  it("restores the historical sources before running code tests", () => {
    const workflow = readFileSync(resolve(repoRoot, ".github/workflows/supabase-db-tests.yml"), "utf8");
    const steps = [
      "Stage canonical-only migrations for the empty CI database",
      "Skip superseded historical migrations for the disposable replay",
      "Start Supabase local stack",
      "Restore superseded historical migrations",
      "Run unit tests",
    ];
    let last = -1;
    for (const step of steps) {
      const index = workflow.indexOf("- name: " + step);
      expect(index, step).toBeGreaterThan(last);
      last = index;
    }
    expect(workflow).toContain("--list-superseded-replay-files");
  });
});
