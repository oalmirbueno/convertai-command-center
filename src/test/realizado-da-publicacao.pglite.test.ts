// @vitest-environment node
// Ensaio PGlite da prévia SQL (docs/preview). Pulado quando o PGlite local não existe.
import { describe, it, expect, vi } from "vitest";
import { existsSync } from "node:fs";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";

const pglite = resolve(process.env.PGLITE_PATH ?? resolve(__dirname, "../../../ensaio1412/node_modules/@electric-sql/pglite"));

describe.skipIf(!existsSync(join(pglite, "dist/index.js")))("ensaio PGlite do Realizado", () => {
  it("classifica fixtures sintéticas sem tocar dados e com 56 agendados intactos", async () => {
    process.env.PGLITE_PATH = pglite;
    const log = vi.spyOn(console, "log");
    await import(/* @vite-ignore */ pathToFileURL(resolve(__dirname, "../../docs/preview/2026-12-16-ensaio-realizado.mjs")).href);
    const saida = log.mock.calls.map((c) => c.join(" ")).join("\n");
    log.mockRestore();
    expect(saida).toContain("ENSAIO OK");
  }, 60_000);
});
