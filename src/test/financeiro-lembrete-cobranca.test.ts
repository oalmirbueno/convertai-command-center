import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  perfilElegivel,
  revalidarVinculo,
  tituloDoCiclo,
  vinculoValido,
  type VinculoDaCobranca,
} from "../../supabase/functions/check-renewals/modulos/titulo-renovacao";
import { corpoDoLembrete, executarCiclo } from "../../supabase/functions/check-renewals/modulos/ciclo";
import { decidirEnvio, enviarComRevalidacao } from "../../supabase/functions/process-email-queue/modulos/revalidar-envio";

// ------------------------------------------------------------------ Supabase falso

type Linha = Record<string, unknown>;
type Gancho = (tabela: string, op: string, n: number) => void;

function criarBanco(tabelas: Record<string, Linha[]>) {
  const ops: Array<{ tabela: string; op: string; valores?: unknown }> = [];
  const leituras: Record<string, number> = {};
  const falhas: Record<string, boolean> = {};
  let depois: Gancho = () => {};

  function from(tabela: string) {
    const filtros: Array<(r: Linha) => boolean> = [];
    let op = "select";
    let valores: unknown;
    let unico = false;
    const exec = () => {
      if (falhas[tabela]) return { data: null, error: { message: `${tabela} fora do ar` } };
      const linhas = (tabelas[tabela] ||= []);
      const alvo = linhas.filter((r) => filtros.every((f) => f(r)));
      ops.push({ tabela, op, valores });
      if (op === "insert") {
        for (const v of Array.isArray(valores) ? valores : [valores]) linhas.push({ ...(v as Linha) });
        return { data: null, error: null };
      }
      if (op === "update") {
        for (const r of alvo) Object.assign(r, valores as Linha);
        return { data: alvo, error: null };
      }
      leituras[tabela] = (leituras[tabela] || 0) + 1;
      const copia = alvo.map((r) => ({ ...r }));
      const resp = { data: unico ? copia[0] ?? null : copia, error: null };
      depois(tabela, op, leituras[tabela]);
      return resp;
    };
    const naoNulo = (v: unknown) => v !== null && v !== undefined;
    const b: Record<string, unknown> = {
      select: () => b,
      eq: (c: string, v: unknown) => (filtros.push((r) => r[c] === v), b),
      // SQL: null <> x é nulo, não passa.
      neq: (c: string, v: unknown) => (filtros.push((r) => naoNulo(r[c]) && r[c] !== v), b),
      is: (c: string, v: unknown) => (filtros.push((r) => (r[c] ?? null) === v), b),
      gte: (c: string, v: string) => (filtros.push((r) => naoNulo(r[c]) && String(r[c]) >= v), b),
      lte: (c: string, v: string) => (filtros.push((r) => naoNulo(r[c]) && String(r[c]) <= v), b),
      lt: (c: string, v: string) => (filtros.push((r) => naoNulo(r[c]) && String(r[c]) < v), b),
      in: (c: string, vs: unknown[]) => (filtros.push((r) => vs.includes(r[c])), b),
      update: (v: unknown) => ((op = "update"), (valores = v), b),
      insert: (v: unknown) => ((op = "insert"), (valores = v), b),
      maybeSingle: () => ((unico = true), b),
      then: (ok: (v: unknown) => unknown, erro: (e: unknown) => unknown) => Promise.resolve().then(exec).then(ok, erro),
    };
    return b;
  }
  return {
    supabase: { from },
    tabelas,
    ops,
    leituras,
    falhar: (tabela: string, sim = true) => { falhas[tabela] = sim; },
    aoLer: (g: Gancho) => { depois = g; },
  };
}

// ------------------------------------------------------------------ cenário

const AGORA = new Date("2026-12-14T11:00:00Z");

function perfil(extra: Linha = {}): Linha {
  return {
    id: "c1",
    email: "cliente@exemplo.com",
    full_name: "Ana",
    company_name: "Loja da Ana",
    plan_name: "Growth",
    plan_value: 999,
    plan_renewal_date: "2026-12-17",
    plan_status: "active",
    client_type: "recurring",
    cobranca_pausada: false,
    deleted_at: null,
    overdue_since: null,
    ...extra,
  };
}

function titulo(extra: Linha = {}): Linha {
  return {
    id: "t1",
    client_id: "c1",
    type: "renewal",
    amount: 1000,
    paid_amount: 0,
    status: "pending",
    due_date: "2026-12-17",
    paid_date: null,
    perdao_id: null,
    currency: "BRL",
    ...extra,
  };
}

function cenario(p: Linha = {}, ts: Linha[] = [titulo()], projetos: Linha[] = []) {
  return criarBanco({ profiles: [perfil(p)], billing: ts, projects: projetos, notifications: [] });
}

function rodar(banco: ReturnType<typeof criarBanco>) {
  const emails: Array<{ email: string | null; vinculo: VinculoDaCobranca; status: string; marco: string }> = [];
  const avisos: string[] = [];
  const pronto = executarCiclo({
    supabase: banco.supabase,
    agora: AGORA,
    enviarEmail: async (pf, v, status, marco) => { emails.push({ email: pf.email, vinculo: v, status, marco }); },
    avisarAdmins: (m) => { avisos.push(m); },
  });
  return pronto.then((resultado) => ({ resultado, emails, avisos }));
}

const VINCULO: VinculoDaCobranca = { billing_id: "t1", client_id: "c1", due_date: "2026-12-17", amount: 1000 };

// ------------------------------------------------------------------ regra do título

describe("título de renovação cobrável", () => {
  it("perfil: só ativo, cobrança não pausada, não apagado e não avulso", () => {
    expect(perfilElegivel(perfil() as never)).toBe(true);
    expect(perfilElegivel(perfil({ cobranca_pausada: true }) as never)).toBe(false);
    expect(perfilElegivel(perfil({ cobranca_pausada: null }) as never)).toBe(false);
    expect(perfilElegivel(perfil({ plan_status: "standby" }) as never)).toBe(false);
    expect(perfilElegivel(perfil({ deleted_at: "2026-12-01" }) as never)).toBe(false);
    expect(perfilElegivel(perfil({ client_type: "one_off" }) as never)).toBe(false);
  });

  it("acha o título do ciclo com o saldo real", async () => {
    const b = cenario({}, [titulo({ paid_amount: 250 })]);
    expect(await tituloDoCiclo(b.supabase, "c1", "2026-12-17")).toEqual({
      tipo: "ok",
      vinculo: { billing_id: "t1", client_id: "c1", due_date: "2026-12-17", amount: 750 },
    });
  });

  it("ignora perdoado, quitado, com baixa, outro tipo, outro ciclo, outra moeda e saldo zero", async () => {
    for (const t of [
      titulo({ perdao_id: "p1" }),
      titulo({ status: "paid" }),
      titulo({ status: "partial", paid_amount: 400 }),
      titulo({ paid_date: "2026-12-10" }),
      titulo({ type: "one_off" }),
      titulo({ due_date: "2027-01-17" }),
      titulo({ currency: "USD" }),
      titulo({ paid_amount: 1000 }),
      titulo({ client_id: "c2" }),
    ]) {
      expect((await tituloDoCiclo(cenario({}, [t]).supabase, "c1", "2026-12-17")).tipo).toBe("nenhum");
    }
  });

  it("não desloca o marco para outro dia do mês", async () => {
    const { emails, avisos } = await rodar(cenario({}, [titulo({ due_date: "2026-12-15" })]));
    expect([emails, avisos]).toEqual([[], []]);
  });
  it("dois títulos cobráveis no mesmo ciclo são ambíguos", async () => {
    const b = cenario({}, [titulo(), titulo({ id: "t2", due_date: "2026-12-02" })]);
    expect(await tituloDoCiclo(b.supabase, "c1", "2026-12-17")).toEqual({ tipo: "ambiguo", quantos: 2 });
  });

  it("vínculo mínimo: quatro campos válidos", () => {
    expect(vinculoValido(VINCULO)).toBe(true);
    expect(vinculoValido({ ...VINCULO, amount: 0 })).toBe(false);
    expect(vinculoValido({ ...VINCULO, amount: "1000" })).toBe(false);
    expect(vinculoValido({ ...VINCULO, due_date: "17/12/2026" })).toBe(false);
    expect(vinculoValido({ ...VINCULO, billing_id: "" })).toBe(false);
    expect(vinculoValido(null)).toBe(false);
  });

  it("o corpo do lembrete leva só o vínculo mínimo e valor/vencimento do título", () => {
    const corpo = corpoDoLembrete(perfil() as never, { ...VINCULO, amount: 750 }, "upcoming", "d-3", { daysUntil: 3 });
    expect(corpo.vinculo).toEqual({ ...VINCULO, amount: 750 });
    expect(Object.keys(corpo.vinculo).sort()).toEqual(["amount", "billing_id", "client_id", "due_date"]);
    expect(corpo.idempotencyKey).toBe("billing-c1-2026-12-17-d-3");
    expect(corpo.templateData.dueDate).toBe("17/12/2026");
    expect(corpo.templateData.amount).toMatch(/750,00/);
    expect(corpo.recipientEmail).toBe("cliente@exemplo.com");
  });
});

// ------------------------------------------------------------------ check-renewals

describe("check-renewals cobra pelo título", () => {
  it("D-3: e-mail e sino com o saldo do título, não com plan_value", async () => {
    const { emails, avisos, resultado } = await rodar(cenario({}, [titulo({ amount: 1000, paid_amount: 200 })]));
    expect(emails).toEqual([{ email: "cliente@exemplo.com", vinculo: { ...VINCULO, amount: 800 }, status: "upcoming", marco: "d-3" }]);
    expect(avisos).toHaveLength(1);
    expect(avisos[0]).toContain("vence em 3 dias");
    expect(avisos[0]).toMatch(/800,00/);
    expect(resultado.upcoming).toBe(1);
  });

  it("sem título cobrável, cobrança pausada ou ambíguo: nada acontece", async () => {
    for (const b of [
      cenario({}, []),
      cenario({ cobranca_pausada: true }),
      cenario({}, [titulo(), titulo({ id: "t2", due_date: "2026-12-01" })]),
      cenario({}, [titulo({ perdao_id: "p1" })]),
    ]) {
      const { emails, avisos } = await rodar(b);
      expect(emails).toEqual([]);
      expect(avisos).toEqual([]);
      expect(b.ops.filter((o) => o.op !== "select")).toEqual([]);
    }
  });

  it("perdão entre a leitura do título e o e-mail cancela e-mail e sino", async () => {
    const b = cenario();
    b.aoLer((tabela, _op, n) => { if (tabela === "billing" && n === 1) b.tabelas.billing[0].perdao_id = "p1"; });
    const { emails, avisos } = await rodar(b);
    expect(emails).toEqual([]);
    expect(avisos).toEqual([]);
  });

  it("troca do título (novo valor) entre leitura e envio cancela", async () => {
    const b = cenario();
    b.aoLer((tabela, _op, n) => {
      if (tabela === "billing" && n === 1) {
        b.tabelas.billing[0].status = "cancelled";
        b.tabelas.billing.push(titulo({ id: "t9", amount: 1200 }));
      }
    });
    const { emails, avisos } = await rodar(b);
    expect(emails).toEqual([]);
    expect(avisos).toEqual([]);
  });

  it("pausa conta do vencimento do título, não do overdue_since de outra dívida", async () => {
    // Título vencido há 10 dias; overdue_since antigo (outra dívida): não pausa.
    const b = cenario(
      { plan_renewal_date: "2026-12-04", overdue_since: "2026-09-01" },
      [titulo({ due_date: "2026-12-04" })],
      [{ id: "pr1", client_id: "c1", status: "active" }],
    );
    const { resultado } = await rodar(b);
    expect(resultado.paused_projects).toBe(0);
    expect(b.tabelas.projects[0].status).toBe("active");
  });

  it("título vencido há 34 dias pausa, avisa o cliente e marca overdue_since com a data do título", async () => {
    const b = cenario(
      { plan_renewal_date: "2026-11-10" },
      [titulo({ due_date: "2026-11-10" })],
      [{ id: "pr1", client_id: "c1", status: "active" }, { id: "pr2", client_id: "c1", status: "completed" }],
    );
    const { resultado, avisos } = await rodar(b);
    expect(resultado.paused_projects).toBe(1);
    expect(b.tabelas.projects.map((p) => p.status)).toEqual(["paused", "completed"]);
    expect(b.tabelas.profiles[0].overdue_since).toBe("2026-11-10");
    expect(b.tabelas.notifications.map((n) => n.user_id)).toEqual(["c1"]);
    expect(avisos.some((a) => a.includes("pausados por inadimplência (34 dias"))).toBe(true);
  });

  it("pagamento depois da leitura: sem overdue_since, pausa, aviso nem e-mail", async () => {
    const b = cenario(
      { plan_renewal_date: "2026-12-13" },
      [titulo({ due_date: "2026-12-13" })],
      [{ id: "pr1", client_id: "c1", status: "active" }],
    );
    b.aoLer((tabela, _op, n) => { if (tabela === "billing" && n === 1) b.tabelas.billing[0].status = "paid"; });
    const { emails, avisos } = await rodar(b);
    expect(emails).toEqual([]);
    expect(avisos).toEqual([]);
    expect(b.tabelas.profiles[0].overdue_since).toBeNull();
    expect(b.ops.filter((o) => o.op !== "select")).toEqual([]);
  });

  it("pagamento no meio da pausa para de pausar os demais projetos", async () => {
    const b = cenario(
      { plan_renewal_date: "2026-11-10" },
      [titulo({ due_date: "2026-11-10" })],
      [{ id: "pr1", client_id: "c1", status: "active" }, { id: "pr2", client_id: "c1", status: "active" }],
    );
    b.aoLer((tabela) => {
      if (tabela === "projects") b.tabelas.billing[0].status = "paid";
    });
    const { resultado } = await rodar(b);
    expect(resultado.paused_projects).toBe(0);
    expect(b.tabelas.notifications).toEqual([]);
  });

  it("erro ao ler billing: cliente fica de fora, sem efeito", async () => {
    const b = cenario();
    b.falhar("billing");
    const { emails, avisos, resultado } = await rodar(b);
    expect(emails).toEqual([]);
    expect(avisos).toEqual([]);
    expect(resultado.ignorados).toBe(1);
  });

  it("erro ao ler perfis derruba a execução (número pela metade é pior)", async () => {
    const b = cenario();
    b.falhar("profiles");
    await expect(rodar(b)).rejects.toThrow(/profiles indisponível/);
  });
});

// ------------------------------------------------------------------ fila

function payload(extra: Linha = {}): Linha {
  return { message_id: "m1", label: "billing-reminder", to: "cliente@exemplo.com", vinculo: { ...VINCULO }, ...extra };
}

describe("process-email-queue confere antes do Resend", () => {
  let enviar: ReturnType<typeof vi.fn>;
  beforeEach(() => { enviar = vi.fn(async () => ({ id: "re_1" })); });

  it("demais e-mails passam direto, sem ler o banco", async () => {
    const b = cenario({ cobranca_pausada: true });
    expect(await enviarComRevalidacao(b.supabase, { label: "welcome", to: "x@y.com" }, enviar)).toEqual({ resultado: "enviado" });
    expect(enviar).toHaveBeenCalledTimes(1);
    expect(b.ops).toEqual([]);
  });

  it("lembrete válido sai uma vez", async () => {
    expect(await enviarComRevalidacao(cenario().supabase, payload(), enviar)).toEqual({ resultado: "enviado" });
    expect(enviar).toHaveBeenCalledTimes(1);
  });

  it("legado sem vínculo e vínculo inválido vão para a DLQ sem enviar", async () => {
    const r1 = await enviarComRevalidacao(cenario().supabase, payload({ vinculo: undefined }), enviar);
    const r2 = await enviarComRevalidacao(cenario().supabase, payload({ vinculo: { billing_id: "t1" } }), enviar);
    expect(r1.resultado).toBe("dlq");
    expect(r2).toEqual({ resultado: "dlq", motivo: "billing-reminder: vinculo_invalido" });
    expect(enviar).not.toHaveBeenCalled();
  });

  it("perdão entre a retirada da fila e o transporte: DLQ, sem Resend", async () => {
    const b = cenario();
    const p = payload(); // retirada: o título ainda estava em aberto
    b.tabelas.billing[0].perdao_id = "p1"; // perdão antes do transporte
    expect(await enviarComRevalidacao(b.supabase, p, enviar)).toEqual({ resultado: "dlq", motivo: "billing-reminder: titulo_sem_saldo_aberto" });
    expect(enviar).not.toHaveBeenCalled();
  });

  it("perdão durante a própria conferência (entre ler o perfil e ler o título) também barra", async () => {
    const b = cenario();
    b.aoLer((tabela) => { if (tabela === "profiles") b.tabelas.billing[0].perdao_id = "p1"; });
    expect((await enviarComRevalidacao(b.supabase, payload(), enviar)).resultado).toBe("dlq");
    expect(enviar).not.toHaveBeenCalled();
  });

  it.each([
    ["pagamento", (b: ReturnType<typeof criarBanco>) => { b.tabelas.billing[0].status = "paid"; }, "titulo_sem_saldo_aberto"],
    ["pagamento parcial (novo título)", (b: ReturnType<typeof criarBanco>) => {
      Object.assign(b.tabelas.billing[0], { status: "partial", paid_amount: 400 });
      b.tabelas.billing.push(titulo({ id: "t2", amount: 600 }));
    }, "titulo_trocado"],
    ["troca de valor", (b: ReturnType<typeof criarBanco>) => { b.tabelas.billing[0].amount = 1100; }, "titulo_trocado"],
    ["troca de vencimento", (b: ReturnType<typeof criarBanco>) => { b.tabelas.billing[0].due_date = "2026-12-20"; }, "titulo_trocado"],
    ["troca de ciclo", (b: ReturnType<typeof criarBanco>) => { b.tabelas.profiles[0].plan_renewal_date = "2027-01-17"; }, "titulo_sem_saldo_aberto"],
    ["troca de destinatário", (b: ReturnType<typeof criarBanco>) => { b.tabelas.profiles[0].email = "outra@exemplo.com"; }, "destinatario_divergente"],
    ["cobrança pausada", (b: ReturnType<typeof criarBanco>) => { b.tabelas.profiles[0].cobranca_pausada = true; }, "perfil_inelegivel"],
    ["plano pausado", (b: ReturnType<typeof criarBanco>) => { b.tabelas.profiles[0].plan_status = "standby"; }, "perfil_inelegivel"],
    ["perfil apagado", (b: ReturnType<typeof criarBanco>) => { b.tabelas.profiles[0].deleted_at = "2026-12-14"; }, "perfil_inelegivel"],
    ["virou avulso", (b: ReturnType<typeof criarBanco>) => { b.tabelas.profiles[0].client_type = "one_off"; }, "perfil_inelegivel"],
    ["título ambíguo", (b: ReturnType<typeof criarBanco>) => { b.tabelas.billing.push(titulo({ id: "t2", due_date: "2026-12-01" })); }, "titulo_ambiguo"],
  ])("%s: DLQ, sem Resend", async (_nome, mexer, motivo) => {
    const b = cenario();
    mexer(b);
    expect(await enviarComRevalidacao(b.supabase, payload(), enviar)).toEqual({ resultado: "dlq", motivo: `billing-reminder: ${motivo}` });
    expect(enviar).not.toHaveBeenCalled();
  });

  it("erro temporário: tenta depois; o retry confere de novo (volta válido ou barra o perdão)", async () => {
    const b = cenario();
    b.falhar("billing");
    expect((await enviarComRevalidacao(b.supabase, payload(), enviar)).resultado).toBe("tentar_depois");
    b.falhar("profiles");
    b.falhar("billing", false);
    expect((await enviarComRevalidacao(b.supabase, payload(), enviar)).resultado).toBe("tentar_depois");
    expect(enviar).not.toHaveBeenCalled();

    b.falhar("profiles", false);
    expect(await enviarComRevalidacao(b.supabase, payload(), enviar)).toEqual({ resultado: "enviado" });
    expect(enviar).toHaveBeenCalledTimes(1);

    // Retry de um envio que falhou no provedor: perdão no intervalo barra.
    b.tabelas.billing[0].perdao_id = "p1";
    expect((await enviarComRevalidacao(b.supabase, payload(), enviar)).resultado).toBe("dlq");
    expect(enviar).toHaveBeenCalledTimes(1);
  });

  it("erro do provedor sobe para o despachante (429/403/retry seguem iguais)", async () => {
    const falha = Object.assign(new Error("429"), { status: 429 });
    await expect(enviarComRevalidacao(cenario().supabase, payload(), async () => { throw falha; })).rejects.toBe(falha);
  });

  it("decidirEnvio e revalidarVinculo concordam no caso válido", async () => {
    const b = cenario();
    expect(await decidirEnvio(b.supabase, payload())).toEqual({ acao: "enviar" });
    const r = await revalidarVinculo(b.supabase, VINCULO, "CLIENTE@exemplo.com ");
    expect(r.ok).toBe(true);
  });
});

// ------------------------------------------------------------------ fios no código das funções (Deno/npm não roda no Vitest)

describe("fios nas Edge Functions", () => {
  const raiz = resolve(__dirname, "../..");
  const ler = (rel: string) => readFileSync(resolve(raiz, rel), "utf8");

  it("send-transactional-email: vínculo só para billing-reminder, só de servidor, e vai no payload", () => {
    const f = ler("supabase/functions/send-transactional-email/index.ts");
    expect(f).toContain("const TEMPLATE_COM_VINCULO = 'billing-reminder'");
    expect(f).toContain("const chamadaDeServidor = internalCron || callerToken === supabaseServiceKey");
    expect(f).toContain("if (!vinculoValido(vinculoBruto))");
    expect(f).toContain("...(vinculo ? { vinculo } : {}),");
    // Bloqueio vem antes de qualquer gravação ou enfileiramento.
    expect(f.indexOf("if (!chamadaDeServidor)")).toBeLessThan(f.indexOf("from('email_send_log')"));
    expect(f).not.toMatch(/_shared\/[^'"]*titulo/);
  });

  it("process-email-queue: o único sendResendEmail passa pela conferência", () => {
    const f = ler("supabase/functions/process-email-queue/index.ts");
    expect(f.match(/sendResendEmail\(/g)).toHaveLength(1);
    const conferencia = f.indexOf("enviarComRevalidacao(supabase, payload, () =>");
    expect(conferencia).toBeGreaterThan(0);
    expect(f.indexOf("sendResendEmail(")).toBeGreaterThan(conferencia);
    const dlq = f.slice(f.indexOf("envio.resultado === 'dlq'"), f.indexOf("envio.resultado === 'tentar_depois'"));
    expect(dlq).toContain("moveToDlq(");
    expect(dlq).not.toContain("'sent'");
  });

  it("check-renewals: lembrete com vínculo e segredo interno", () => {
    const f = ler("supabase/functions/check-renewals/index.ts");
    expect(f).toContain("headers: cabecalhosDoEmailInterno()");
    expect(f).toContain("body: corpoDoLembrete(c, vinculo, status, milestone, extra)");
    expect(f).not.toContain("plan_value");
  });
});
