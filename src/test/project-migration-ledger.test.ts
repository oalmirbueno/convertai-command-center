// @vitest-environment node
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

import { reviewedMigrationFixture } from "./reviewed-migration-fixture";
const fixtureRoot = reviewedMigrationFixture();
const options = { projectRef: reviewedProjectRef, repoRoot: fixtureRoot };
const snapshot = () => loadReviewedProjectBaseline(options).document;
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));

describe("project-specific read-only deployment ledger", () => {
  it("pins the current reviewed package independently from the historical fixture", () => {
    const observed = loadReviewedProjectBaseline({
      projectRef: reviewedProjectRef,
    }).document.entries;
    expect(observed).toHaveLength(504);
    expect(new Set(observed.map((entry) => entry.version)).size).toBe(504);
    expect(observed[483]).toEqual({
      version: "20261125180000",
      name: "intermediador_varios_marcados",
      statements_sha256: "b47507e2b228a3f143e56582add217d51eb329bb1e9f53ef3dea64f2c0b7bdd7",
    });
    // Observed fingerprints (ledger stability only), not a replay promise.
    expect(observed[493]).toEqual({
      version: "20261127220000",
      name: "financeiro_corte_de_custos",
      statements_sha256: "ff81970f2b48da55d41d31a0e9ee0f9f2efcf1f78fabd820218ef4c4a49f4528",
    });
    expect(observed.at(-1)).toEqual({
      version: "20261203225935",
      name: "post_novo_nasce_story_ou_reel",
      statements_sha256: "cea94125e0e068d62bc72d499e5068195e946136c275b1ddc3b1a67d39324b8d",
    });
    const expected = listProjectLedgerEntries({ projectRef: reviewedProjectRef });
    expect(expected).toHaveLength(508);
    expect(expected.slice(-4).map((entry) => entry.version)).toEqual([
      "20261204130611",
      "20261204130614",
      "20261204143219",
      "20261208124643",
    ]);
    // The historical Corte sources and Meta are neither observed nor pending.
    for (const version of ["20261125202100", "20261125202200", "20261125211700"])
      expect(expected.some((entry) => entry.version === version)).toBe(false);
    expect(observed.find((entry) => entry.version === "20261021154113")).toEqual({
      version: "20261021154113",
      name: "membros_crm_renovacao_manual",
      statements_sha256: "adc0a5bba160d667bea1f4771c550f4b425dceab1c0dd8ac7c811de916f457ff",
    });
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
