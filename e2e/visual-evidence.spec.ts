import { readFileSync, statSync } from "node:fs";
import type { Page } from "@playwright/test";
import { CI_E2E_API_ORIGIN, CI_E2E_APP_ORIGIN } from "../config/ci-e2e-environment";
import { readCiFixture, type UserRole } from "./support/ci-fixture";
import { test, expect } from "./support/network";

// Explicit PNG evidence of real screens, using the same guarded contexts and
// real password login as access-matrix.spec.ts. Only disposable seed data is
// rendered; no session, storage state, trace or HAR is written.
//
// Order matters: playwright.config.ts runs one worker, not fully parallel,
// with maxFailures 1, so tests run in this file's order and the first failure
// stops the run. Seed/fixture gaps are therefore recorded as pendências and
// asserted only by the LAST test, after every screenshot has been saved.
const VIEWPORTS = {
  desktop: { width: 1440, height: 900 },
  celular: { width: 390, height: 844 },
} as const;
type Device = keyof typeof VIEWPORTS;
const DEVICES = Object.keys(VIEWPORTS) as Device[];

// clientA first, then admin.
const ROLES = ["clientA", "admin"] as const satisfies readonly UserRole[];
type EvidenceRole = typeof ROLES[number];

// relatorios -> financeiro -> agenda. Exact h1 per role, as rendered by
// PageHeader/CabecalhoDePagina (h1 unless nivel 2):
// - Relatórios: src/pages/ClientReports.tsx / AdminReports.tsx (PageHeader title)
// - Financeiro: src/pages/ClientFinanceiro.tsx / AdminFinanceiro.tsx
// - Agenda: src/pages/EditorialCalendar.tsx (client: "Calendário de conteúdo";
//   staff default view is month on desktop and week on celular -> "Agenda editorial")
const SCREENS: ReadonlyArray<{ slug: string; path: string; title: Record<EvidenceRole, string> }> = [
  { slug: "relatorios", path: "/relatorios", title: { clientA: "Relatórios", admin: "Relatórios" } },
  { slug: "financeiro", path: "/financeiro", title: { clientA: "Financeiro", admin: "Financeiro" } },
  { slug: "agenda", path: "/calendario", title: { clientA: "Calendário de conteúdo", admin: "Agenda editorial" } },
];
// ClientJourneyDashboard: "Bem-vindo de volta, <nome>" (or "Olá, <nome>" when narrow).
const CLIENT_DASHBOARD_TITLE = /^(Bem-vindo de volta|Olá),/;

// Real unavailable-data case (no mocks; confirmed in the desktop and celular
// PNGs): clientA's /financeiro shows the "Pagamentos" card with "sem dado"
// (src/pages/ClientFinanceiro.tsx, <p data-sem-dado="pagamentos">{SEM_DADO}</p>,
// src/lib/semDado.ts), never "Nenhum pagamento registrado."/R$ 0,00. The seed
// creates no report (local API refused it with 403), so /relatorios is empty.
const PAGAMENTOS = { card: "Pagamentos", semDado: "sem dado" } as const;

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

// Shared by the tests of this file in the single worker (see the order note).
const pendencias: string[] = [];
const concluidos = new Set<string>();
const ESPERADOS = [
  ...ROLES.flatMap((role) => DEVICES.map((device) => `telas-${role}-${device}`)),
  ...DEVICES.map((device) => `realizado-admin-${device}`),
];

// The seed's synthetic file has no Storage object (published requires file_id,
// migration 20260728161129:192). For admin, before any navigation, the exact
// local thumbnail-signing request (POST CI_E2E_API_ORIGIN +
// "/storage/v1/object/sign/files", single or batch) is aborted with
// "blockedbyclient" to simulate an unavailable thumbnail: never sent, never
// fulfilled. Only a counter is kept (no URL, body or data). Everything else
// falls back to the unchanged guards of ./support/network.
const STORAGE_SIGN_PATH = "/storage/v1/object/sign/files";
let miniaturasBloqueadas = 0;

async function bloquearAssinaturaDeMiniatura(page: Page) {
  await page.route(
    (url) => url.origin === CI_E2E_API_ORIGIN
      && (url.pathname === STORAGE_SIGN_PATH || url.pathname.startsWith(STORAGE_SIGN_PATH + "/")),
    async (route) => {
      if (route.request().method() !== "POST") return route.fallback();
      miniaturasBloqueadas += 1;
      await route.abort("blockedbyclient");
    },
  );
}

// When the thumbnail is unavailable the detail falls back to the literal
// storage path as a "files://" URL. Only that exact local fixture URL, built
// from the validated clientA id and internal.fileId, is aborted with
// "blockedbyclient" (GET only); anything else falls back to ./support/network.
async function bloquearFallbackLiteralDaMiniatura(page: Page, clientId: string, fileId: string) {
  const alvo = new URL(`files://${clientId}/ci-e2e/${fileId}.png`).href;
  await page.route(
    (url) => url.href === alvo,
    async (route) => {
      if (route.request().method() !== "GET") return route.fallback();
      await route.abort("blockedbyclient");
    },
  );
}

async function login(page: Page, role: UserRole) {
  const user = readCiFixture().users[role];
  await page.goto("/login?next=%2Fprojetos");
  await expect(page.getByRole("heading", { name: "Bem-vindo de volta" })).toBeVisible();
  await page.getByPlaceholder("seu@email.com").fill(user.email);
  await page.locator('input[autocomplete="current-password"]').fill(user.password);
  const authentication = page.waitForResponse((response) => {
    const url = new URL(response.url());
    return url.origin === CI_E2E_API_ORIGIN && url.pathname === "/auth/v1/token"
      && url.searchParams.get("grant_type") === "password";
  });
  await page.locator('form button[type="submit"]').click();
  expect((await authentication).status(), "Real password login must succeed").toBe(200);
  await expect(page).toHaveURL(CI_E2E_APP_ORIGIN + "/projetos");
  await expect(page.getByRole("heading", { name: "Projetos", exact: true, level: 1 })).toBeVisible();
}

// Render wait without networkidle (polling/realtime keep the network busy):
// the screen's own h1 is on screen and no loading indicator remains. The h1 is
// matched by role, level and name, so a hidden/sr-only or second h1 elsewhere
// never satisfies or breaks it. Empty and blocked-data states are valid
// evidence; they must be the final UI, not a spinner.
async function waitForRenderedScreen(page: Page, title: string | RegExp) {
  await expect(page.getByRole("heading", {
    level: 1, name: title, ...(typeof title === "string" ? { exact: true } : {}),
  })).toBeVisible();
  await expect(page.getByText(/^(Carregando|carregando)(…|\.\.\.)?$/)).toHaveCount(0);
  await expect(page.locator(".animate-spin:visible")).toHaveCount(0);
  await expect(page.locator('[aria-busy="true"]:visible')).toHaveCount(0);
}

async function capture(page: Page, file: string) {
  // Password field is never on these screens; assert anyway before capturing.
  await expect(page.locator('input[type="password"]')).toHaveCount(0);
  await page.screenshot({ path: file, fullPage: true });
  const bytes = readFileSync(file);
  expect(bytes.subarray(0, 8).equals(PNG_MAGIC), `${file} must be a PNG`).toBe(true);
  expect(statSync(file).size, `${file} must not be empty`).toBeGreaterThan(1_000);
}

// Non-fatal here (recorded, asserted at the end) so every PNG is still captured.
// Scoped to the Pagamentos card itself: the "sem dado" marker must be inside the
// nearest ancestor that carries the card title, and the card must not claim
// "Nenhum pagamento registrado." or list any payment.
async function conferirPagamentosSemDado(page: Page, device: Device) {
  const marcador = page.locator('[data-sem-dado="pagamentos"]');
  try {
    await expect(marcador).toHaveCount(1);
    await expect(marcador).toBeVisible();
    await expect(marcador).toHaveText(PAGAMENTOS.semDado);
  } catch {
    pendencias.push(`clientA ${device}: /financeiro sem "${PAGAMENTOS.semDado}" em ${PAGAMENTOS.card}.`);
    return;
  }
  const card = marcador.locator(
    `xpath=ancestor::*[.//*[normalize-space(text())="${PAGAMENTOS.card}"]][1]`,
  );
  try {
    await expect(card.getByText(PAGAMENTOS.card, { exact: true }).first()).toBeVisible();
    await expect(card.getByText("Nenhum pagamento registrado.")).toHaveCount(0);
    await expect(card.getByRole("list", { name: PAGAMENTOS.card })).toHaveCount(0);
  } catch {
    pendencias.push(`clientA ${device}: "${PAGAMENTOS.semDado}" não está no card ${PAGAMENTOS.card} de /financeiro.`);
  }
}

for (const role of ROLES) {
  for (const device of DEVICES) {
    test(`evidência visual ${role} ${device}`, async ({ page }, testInfo) => {
      await page.setViewportSize(VIEWPORTS[device]);
      if (role === "admin") await bloquearAssinaturaDeMiniatura(page);
      await login(page, role);
      for (const screen of SCREENS) {
        await page.goto(screen.path);
        await expect(page).toHaveURL(CI_E2E_APP_ORIGIN + screen.path);
        await waitForRenderedScreen(page, screen.title[role]);
        // PNG first (evidence even when the check fails), then the check.
        await capture(page, testInfo.outputPath(`evidencia-${role}-${device}-${screen.slug}.png`));
        if (role === "clientA" && screen.slug === "financeiro") await conferirPagamentosSemDado(page, device);
      }
      await page.goto("/metricas");
      if (role === "clientA") {
        // StaffRoute (src/App.tsx) sends a non-staff profile to /dashboard with replace.
        await expect(page).toHaveURL(CI_E2E_APP_ORIGIN + "/dashboard");
        await expect(page.getByRole("heading", { name: "Métricas", exact: true })).toHaveCount(0);
        await waitForRenderedScreen(page, CLIENT_DASHBOARD_TITLE);
        await capture(page, testInfo.outputPath(`evidencia-${role}-${device}-metricas-restrita.png`));
      } else {
        await expect(page).toHaveURL(CI_E2E_APP_ORIGIN + "/metricas");
        await waitForRenderedScreen(page, "Métricas");
        await capture(page, testInfo.outputPath(`evidencia-${role}-${device}-metricas.png`));
      }
      concluidos.add(`telas-${role}-${device}`);
    });
  }
}

// Realizado (how the published post actually went out) in the real editorial
// detail, admin only, desktop and celular. Requires the seed's synthetic
// published publication (with permalink: the line only renders with one, see
// EditorialDetailSheet.tsx) with a done worker job and publish_dispatched in
// the same generation/client. Without the fixture nothing can be opened: the
// gap is recorded and the final test fails, after all screenshots above.
for (const device of DEVICES) {
  test(`evidência visual admin ${device} Realizado Automático no detalhe editorial`, async ({ page }, testInfo) => {
    const fixture = readCiFixture();
    const editorial = fixture.editorial;
    if (!editorial) {
      const motivo = `admin ${device}: seed sem publicação editorial sintética (fixture.editorial); Realizado não comprovado.`;
      pendencias.push(motivo);
      testInfo.annotations.push({ type: "pendência", description: motivo });
      concluidos.add(`realizado-admin-${device}`);
      return;
    }
    const auto = editorial.automatico;
    await page.setViewportSize(VIEWPORTS[device]);
    await bloquearAssinaturaDeMiniatura(page);
    await bloquearFallbackLiteralDaMiniatura(page, fixture.users.clientA.id, fixture.internal!.fileId);
    await login(page, "admin");
    const realized = page.waitForResponse((response) => {
      const url = new URL(response.url());
      return response.request().method() === "POST" && url.origin === CI_E2E_API_ORIGIN
        && url.pathname === "/rest/v1/rpc/editorial_publication_realized";
    });
    const query = new URLSearchParams({ client: auto.clientId, content: auto.postId });
    await page.goto("/calendario?" + query.toString());
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByText(auto.title, { exact: true }).first()).toBeVisible();
    // /calendario drops ?content= only when the detail query settles WITHOUT
    // the post (src/pages/EditorialCalendar.tsx, effect after selectedPost).
    // Checked after the detail is open: the post was found, the param stays.
    await expect(page).toHaveURL(new RegExp("/calendario\\?.*content=" + auto.postId));
    const response = await realized;
    // Evidence first: as soon as the real RPC answered and the line is on
    // screen, save the PNG of whatever it shows. Only the assertions below
    // decide success; the PNG alone never marks this case as done.
    const line = dialog.getByTestId("realizado-da-publicacao");
    await expect(line).toBeVisible();
    await expect(line).not.toContainText("conferindo");
    await line.scrollIntoViewIfNeeded();
    await capture(page, testInfo.outputPath(`evidencia-admin-${device}-realizado-automatico.png`));
    expect(response.status(), "Realizado RPC must be the real local read").toBe(200);
    expect(await response.json()).toEqual({
      publication_id: auto.publicationId, realizado: "automatico", motivo: "worker_confirmado",
    });
    await expect(line).toHaveText("Realizado: Automático");
    concluidos.add(`realizado-admin-${device}`);
  });
}

// Last test of the file: fails here, never earlier, so all PNGs above exist.
test("evidência visual: pendências de seed e fixture conferidas ao final", async () => {
  expect([...concluidos].sort(), "Rode o arquivo inteiro: todas as evidências precisam ter rodado antes")
    .toEqual([...ESPERADOS].sort());
  expect(pendencias, "Pendências de seed/fixture (as capturas acima já foram salvas)").toEqual([]);
  expect(miniaturasBloqueadas, "Ao menos uma assinatura de miniatura no Storage local deve ter sido abortada")
    .toBeGreaterThan(0);
});
