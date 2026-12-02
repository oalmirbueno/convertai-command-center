// @vitest-environment node
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { listProductionLedgerEntries } from "../../scripts/prepare-production-migration-view.mjs";
import {
  compareProjectLedger,
  formatProjectLedgerSqlValues,
  legacyProjectRef,
  listProjectLedgerEntries,
  loadReviewedProjectBaseline,
  parseReviewedProjectBaseline,
  reviewedProjectRef,
} from "../../scripts/prepare-project-migration-ledger.mjs";

import {
  heldCorteMetaMigrations,
  reviewedMigrationFixture,
} from "./reviewed-migration-fixture";
const fixtureRoot = reviewedMigrationFixture();
const options = { projectRef: reviewedProjectRef, repoRoot: fixtureRoot };
const snapshot = () => loadReviewedProjectBaseline(options).document;
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));
type LedgerRow = { version: string; name: string; statements_sha256: string };
// One "version<TAB>name<TAB>hash<LF>" line per row, in ledger order.
const fingerprint = (rows: LedgerRow[]) =>
  createHash("sha256")
    .update(
      rows
        .map((row) => `${row.version}\t${row.name}\t${row.statements_sha256}\n`)
        .join(""),
    )
    .digest("hex");

describe("project-specific read-only deployment ledger", () => {
  it("pins the current reviewed package independently from the historical fixture", () => {
    const real = { projectRef: reviewedProjectRef };
    const { document, expected } = loadReviewedProjectBaseline(real);
    const observed: LedgerRow[] = document.entries;
    expect(observed).toHaveLength(500);
    expect(new Set(observed.map((entry) => entry.version)).size).toBe(500);
    // 02/12/2026: the 484 rows reviewed on 25/11 are kept exactly as they were
    // and the 16 rows the catalog gained since then are appended as observed.
    expect(fingerprint(observed.slice(0, 484))).toBe(
      "309014aaee53fba6d1c66f716521947049641aa8e92f3f821b294e34d325f8f5",
    );
    expect(fingerprint(observed)).toBe(
      "96aa218156575f60c278118e31a714082c0762996b7b5761896704893201aa4d",
    );
    expect(observed[483]).toEqual({
      version: "20261125180000",
      name: "intermediador_varios_marcados",
      statements_sha256: "b47507e2b228a3f143e56582add217d51eb329bb1e9f53ef3dea64f2c0b7bdd7",
    });
    expect(observed[484]).toEqual({
      version: "20261126130551",
      name: "ads_coleta_quase_tempo_real",
      statements_sha256: "f1bc2509d36a3e2b80207a910d51c384f211c34ce931589654a5a56ae0bcf09c",
    });
    expect(observed.at(-1)).toEqual({
      version: "20261202130411",
      name: "grupos_para_agentes",
      statements_sha256: "2820d02ca9a038d9e30ffe41b0cc12918d59c1981b43418d8372d5bb4fcaa445",
    });
    expect(observed.find((entry) => entry.version === "20261021154113")).toEqual({
      version: "20261021154113",
      name: "membros_crm_renovacao_manual",
      statements_sha256: "adc0a5bba160d667bea1f4771c550f4b425dceab1c0dd8ac7c811de916f457ff",
    });
    // Nothing is pending in the real package, and the held Corte and Meta slots
    // are not recorded as applied: the expected ledger is the observed catalog.
    expect(document.pending_migrations).toEqual([]);
    expect(expected).toEqual(observed);
    for (const held of heldCorteMetaMigrations) {
      expect(observed.some((entry) => entry.version === held.version)).toBe(false);
    }
  });

  it("is ready only for the exact 500 observed rows of the real baseline", () => {
    const real = { projectRef: reviewedProjectRef };
    const observed: LedgerRow[] = loadReviewedProjectBaseline(real).document.entries;
    expect(compareProjectLedger(observed, real)).toEqual({
      project_ref: reviewedProjectRef,
      status: "ready",
      expected_count: 500,
      actual_count: 500,
      pending_versions: [],
      missing_reviewed_versions: [],
      unexpected_versions: [],
      changed_versions: [],
    });
    // A reviewed row that is absent is drift, never something left to apply.
    expect(compareProjectLedger(observed.slice(0, -1), real)).toMatchObject({
      status: "drift",
      pending_versions: [],
      missing_reviewed_versions: ["20261202130411"],
    });
    expect(compareProjectLedger(observed.slice(0, 484), real)).toMatchObject({
      status: "drift",
      pending_versions: [],
      missing_reviewed_versions: observed.slice(484).map((entry) => entry.version),
    });
    // A held slot showing up as applied was not reviewed for this release.
    const heldAsApplied = heldCorteMetaMigrations.map(
      ({ version, name, statements_sha256 }) => ({ version, name, statements_sha256 }),
    );
    expect(
      compareProjectLedger(
        [...observed.slice(0, 484), ...heldAsApplied, ...observed.slice(484)],
        real,
      ),
    ).toMatchObject({
      status: "drift",
      unexpected_versions: heldCorteMetaMigrations.map((entry) => entry.version),
    });
    for (const field of ["name", "statements_sha256"] as const) {
      const altered = clone(observed);
      altered[499][field] = field === "name" ? "renamed" : "b".repeat(64);
      expect(compareProjectLedger(altered, real)).toMatchObject({
        status: "drift",
        changed_versions: ["20261202130411"],
      });
    }
    const sql = formatProjectLedgerSqlValues(real);
    expect(sql.split("\n")).toHaveLength(500);
    expect(sql).toContain(
      "('20261202130411','grupos_para_agentes','2820d02ca9a038d9e30ffe41b0cc12918d59c1981b43418d8372d5bb4fcaa445')",
    );
    for (const held of heldCorteMetaMigrations) expect(sql).not.toContain(held.version);
  });
  it("keeps the 206 reviewed rows and explicitly requires all three reviewed migrations", () => {
    const expected = listProjectLedgerEntries(options);
    expect(snapshot().entries).toHaveLength(206);
    expect(expected).toHaveLength(209);
    expect(expected.slice(0, 206)).toEqual(snapshot().entries);
    expect(expected.slice(-3).map((entry) => entry.version)).toEqual([
      "20260912213530",
      "20260912213638",
      "20260914174905",
    ]);
    expect(new Set(expected.map((entry) => entry.version)).size).toBe(209);
  });

  it("reports the current snapshot as pending three, never ready", () => {
    expect(compareProjectLedger(snapshot().entries, options)).toMatchObject({
      status: "pending",
      expected_count: 209,
      actual_count: 206,
      pending_versions: ["20260912213530", "20260912213638", "20260914174905"],
      missing_reviewed_versions: [],
      unexpected_versions: [],
      changed_versions: [],
    });
  });

  it("requires the exact complete ledger for readiness, including pending hashes", () => {
    const expected = listProjectLedgerEntries(options);
    expect(compareProjectLedger(expected, options).status).toBe("ready");
    expect(compareProjectLedger(expected.slice(0, -1), options)).toMatchObject({
      status: "pending",
      pending_versions: ["20260914174905"],
    });
    const tampered = clone(expected);
    tampered.at(-1)!.statements_sha256 = "f".repeat(64);
    expect(compareProjectLedger(tampered, options)).toMatchObject({
      status: "drift",
      changed_versions: ["20260914174905"],
    });
  });

  it("rejects missing, extra, renamed and hash-drifted historical rows", () => {
    const entries = snapshot().entries;
    expect(compareProjectLedger(entries.slice(1), options).status).toBe(
      "drift",
    );
    expect(
      compareProjectLedger(
        [
          ...entries,
          {
            version: "20990101000000",
            name: "unreviewed",
            statements_sha256: "a".repeat(64),
          },
        ],
        options,
      ).status,
    ).toBe("drift");
    for (const field of ["name", "statements_sha256"]) {
      const altered = clone(entries);
      altered[0][field] = field === "name" ? "renamed" : "b".repeat(64);
      expect(compareProjectLedger(altered, options)).toMatchObject({
        status: "drift",
        changed_versions: [entries[0].version],
      });
    }
  });

  it("does not mistake empty statement hashes for proof of historical SQL contents", () => {
    const document = snapshot();
    expect(document.origin).toBe("read_only_catalog");
    expect(document.scope).toBe("ledger_stability_only");
    expect(
      document.entries.filter(
        (entry) =>
          entry.statements_sha256 ===
          "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
      ),
    ).toHaveLength(201);
    expect(JSON.stringify(document)).not.toContain("CREATE OR REPLACE");
  });

  it("fails closed for unknown, omitted and traversal project refs", () => {
    for (const projectRef of [
      undefined,
      "",
      "unknown-project",
      "../jjjtkowvxemvituvywvf",
    ]) {
      expect(() => listProjectLedgerEntries({ projectRef })).toThrow(
        /unknown project ref/,
      );
    }
  });

  it("uses the existing legacy generator only for its explicit project ref", () => {
    expect(listProjectLedgerEntries({ projectRef: legacyProjectRef })).toEqual(
      listProductionLedgerEntries().map((entry) => ({
        version: entry.version,
        name: entry.name,
        statements_sha256: entry.statementsSha256,
      })),
    );
  });

  it("pins pending source hashes and refuses mismatched review identity or arbitrary keys", () => {
    const document = snapshot();
    const changed = clone(document);
    changed.pending_migrations[0].local_sha256 = "a".repeat(64);
    expect(() =>
      parseReviewedProjectBaseline(JSON.stringify(changed), options),
    ).toThrow(/local hash drift/);
    const statementDrift = clone(document);
    statementDrift.pending_migrations[0].statements_sha256 = "b".repeat(64);
    expect(() =>
      parseReviewedProjectBaseline(JSON.stringify(statementDrift), options),
    ).toThrow(/statement hash drift/);
    expect(() =>
      parseReviewedProjectBaseline(
        JSON.stringify({ ...document, project_ref: legacyProjectRef }),
        options,
      ),
    ).toThrow(/identity/);
    expect(() =>
      parseReviewedProjectBaseline(
        JSON.stringify({ ...document, statements: "unexpected SQL" }),
        options,
      ),
    ).toThrow(/invalid contract/);
  });

  it("rejects duplicate or unsorted snapshot versions and pending path traversal", () => {
    const duplicate = clone(snapshot());
    duplicate.entries[1] = duplicate.entries[0];
    expect(() =>
      parseReviewedProjectBaseline(JSON.stringify(duplicate), options),
    ).toThrow(/unique and increasing/);
    const traversal = clone(snapshot());
    traversal.pending_migrations[0].path = "../outside.sql";
    expect(() =>
      parseReviewedProjectBaseline(JSON.stringify(traversal), options),
    ).toThrow(/canonical paths/);
  });

  it("emits the same exact triples accepted by the SQL full-join preflight", () => {
    const sql = formatProjectLedgerSqlValues(options);
    expect(sql.split("\n")).toHaveLength(209);
    expect(sql).toContain(
      "('20260912213638','secure_publication_cancellation_dispatch','40dd111922e09cea6a861cfd7cb4dd8fdbc8e69dd51260eb0d7c9189e612170b')",
    );
    expect(sql).not.toMatch(
      /\b(?:DELETE|UPDATE|INSERT|ALTER|TRUNCATE|CREATE)\b/,
    );
  });

  it("CLI requires explicit identity and output mode without writing files", () => {
    const script = resolve("scripts/prepare-project-migration-ledger.mjs");
    const file = resolve(
      fixtureRoot,
      `supabase/deployment-baselines/${reviewedProjectRef}.json`,
    );
    const before = readFileSync(file, "utf8");
    const good = spawnSync(
      process.execPath,
      [
        script,
        "--project-ref",
        reviewedProjectRef,
        "--repo-root",
        fixtureRoot,
        "--ledger-sql-values",
      ],
      { encoding: "utf8" },
    );
    expect(good.status).toBe(0);
    expect(good.stdout.trim().split("\n")).toHaveLength(209);
    expect(readFileSync(file, "utf8")).toBe(before);
    const bad = spawnSync(process.execPath, [script, "--ledger-sql-values"], {
      encoding: "utf8",
    });
    expect(bad.status).toBe(1);
    expect(bad.stdout).toBe("");
  });
});
