import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Perdão de saldo (14/12/2026): o pedido do front e o contrato da migration. O ensaio real do banco está em
 * supabase/testes/financeiro_perdao_runner.mjs (PGlite, dados fictícios).
 */

const estado = vi.hoisted(() => ({
  rpc: vi.fn(),
  resposta: { data: null as unknown, error: null as unknown },
  leitura: { data: [] as unknown, error: null as unknown },
}));

vi.mock("@/integrations/supabase/client", () => {
  const q: Record<string, unknown> = {};
  q.select = () => q;
  q.eq = () => q;
  q.order = () => Promise.resolve(estado.leitura);
  return {
    supabase: {
      rpc: (fn: string, args: unknown) => {
        estado.rpc(fn, args);
        return Promise.resolve(estado.resposta);
      },
      from: () => q,
    },
  };
});

import {
  PALAVRA_DE_CONFIRMACAO,
  lerPerdoesDoCliente,
  mensagemDoPerdao,
  novaChaveDePerdao,
  pedidoValido,
  perdoarTitulo,
} from "@/lib/financeiro/perdaoDoTitulo";

const pedido = {
  origem: "cobranca" as const,
  tituloId: "b0000000-0000-4000-8000-000000000001",
  saldoConfirmado: 100,
  confirmacao: PALAVRA_DE_CONFIRMACAO,
  motivo: "Acordo (teste)",
  chave: "perdao:b0000000:chave-fixa-de-teste",
};

beforeEach(() => {
  estado.rpc.mockReset();
  estado.resposta = { data: { id: "pd1", repetido: false, saldo_perdoado: 100 }, error: null };
  estado.leitura = { data: [], error: null };
});

describe("pedido de perdão", () => {
  it("exige a palavra exata e saldo positivo antes de chamar o servidor", async () => {
    expect(pedidoValido({ ...pedido, confirmacao: "perdoar" })).toMatch(/PERDOAR/);
    expect(pedidoValido({ ...pedido, saldoConfirmado: 0 })).toMatch(/saldo/);
    await expect(perdoarTitulo({ ...pedido, confirmacao: "sim" })).rejects.toThrow(/PERDOAR/);
    expect(estado.rpc).not.toHaveBeenCalled();
  });

  it("envia título, saldo confirmado em centavos, confirmação, motivo e chave", async () => {
    const r = await perdoarTitulo({ ...pedido, saldoConfirmado: 99.999 });
    expect(estado.rpc).toHaveBeenCalledWith("financeiro_perdoar_titulo", {
      _origem: "cobranca",
      _titulo_id: pedido.tituloId,
      _saldo_confirmado: 100,
      _confirmacao: "PERDOAR",
      _motivo: "Acordo (teste)",
      _chave: pedido.chave,
    });
    expect(r).toEqual({ id: "pd1", repetido: false, saldoPerdoado: 100 });
  });

  it("traduz o erro do servidor sem expor detalhe técnico", async () => {
    estado.resposta = { data: null, error: { message: "SALDO_MUDOU: saldo atual 90.00" } };
    await expect(perdoarTitulo(pedido)).rejects.toThrow("O saldo deste título mudou. Atualize a tela e confira antes de perdoar.");
    expect(mensagemDoPerdao({ message: "PERDAO_SO_ADMIN" })).toBe("Só o admin pode perdoar saldo.");
    expect(mensagemDoPerdao({ message: "TITULO_JA_PERDOADO" })).toBe("Este título já foi perdoado.");
    expect(mensagemDoPerdao({ code: "PGRST202", message: "Could not find the function public.financeiro_perdoar_titulo" })).toMatch(/depois que a atualização do banco/);
    expect(mensagemDoPerdao({ message: "erro qualquer" })).toMatch(/Nada foi alterado/);
  });

  it("chave de idempotência cabe no limite do banco e muda a cada pedido", () => {
    const a = novaChaveDePerdao(pedido.tituloId);
    const b = novaChaveDePerdao(pedido.tituloId);
    expect(a.length).toBeGreaterThanOrEqual(8);
    expect(a.length).toBeLessThanOrEqual(120);
    expect(a).not.toBe(b);
  });

  it("antes da migração (ou sem permissão) o histórico de perdões vem vazio, sem quebrar a ficha", async () => {
    estado.leitura = { data: null, error: { message: "relation financeiro_perdoes does not exist" } };
    await expect(lerPerdoesDoCliente("c1")).resolves.toEqual([]);
  });
});

describe("contrato da migration do perdão", () => {
  const sql = readFileSync(resolve(__dirname, "../../supabase/migrations/20261214181400_financeiro_ciclos_e_perdao.sql"), "utf8");
  const rpc = sql.slice(sql.indexOf("CREATE OR REPLACE FUNCTION public.financeiro_perdoar_titulo"), sql.indexOf("-- ───────────────────────── 5)"));

  it("tem preflight antes de qualquer mudança", () => {
    expect(sql.indexOf("PREFLIGHT_FINANCEIRO")).toBeGreaterThan(-1);
    expect(sql.indexOf("PREFLIGHT_FINANCEIRO")).toBeLessThan(sql.indexOf("CREATE TABLE IF NOT EXISTS public.financeiro_perdoes"));
  });

  it("só admin autenticado, validado no servidor", () => {
    expect(rpc).toContain("SECURITY DEFINER");
    expect(rpc).toContain("SET search_path TO ''");
    expect(rpc).toContain("IF _uid IS NULL THEN");
    expect(rpc).toContain("public.has_role(_uid, 'admin'::public.app_role)");
    expect(sql).toContain("REVOKE ALL ON FUNCTION public.financeiro_perdoar_titulo(text, uuid, numeric, text, text, text) FROM PUBLIC, anon;");
    expect(sql).toContain("REVOKE ALL ON FUNCTION app_private.financeiro_desfazer_perdao(uuid, text, uuid) FROM PUBLIC, anon, authenticated;");
  });

  it("confirma título e saldo, trava linha e corrida, e impede duplicação", () => {
    expect(rpc).toContain("_confirmacao IS DISTINCT FROM 'PERDOAR'");
    expect(rpc).toContain("SALDO_MUDOU");
    expect(rpc).toContain("FOR UPDATE");
    expect(rpc).toContain("pg_advisory_xact_lock");
    expect(sql).toContain("financeiro_perdoes_titulo_ativo_uidx");
    expect(sql).toContain("financeiro_perdoes_chave_uidx");
  });

  it("não marca pago, não mexe no caixa e não avisa ninguém", () => {
    expect(rpc).not.toMatch(/status\s*=\s*'paid'/);
    expect(rpc).not.toMatch(/paid_date\s*=/);
    expect(rpc).not.toMatch(/paid_amount\s*=/);
    expect(sql).not.toMatch(/financial_entries|financial_settlements|public\.expenses/);
    expect(rpc).not.toMatch(/notif|mensagem_automatica|net\.http|send-|whatsapp|email/i);
    expect(sql).not.toMatch(/net\.http|enqueue_email|send-transactional|insert\s+into\s+(public\.)?(notifications|mensagem_automatica)\b/i);
  });

  it("parcela com recebido continua partial (recebido no caixa) e ganha perdao_id", () => {
    expect(rpc).toContain("CASE WHEN _recebido > 0 THEN _i.status ELSE 'forgiven' END");
  });

  it("protege gravação direta e mantém o registro append-only", () => {
    expect(sql).toContain("CREATE TRIGGER billing_protege_perdao");
    expect(sql).toContain("CREATE TRIGGER payment_installments_protege_perdao");
    expect(sql).toContain("PERDAO_SO_PELO_SERVIDOR");
    expect(sql).toContain("TITULO_PERDOADO_E_HISTORICO");
    expect(sql).toContain("CREATE TRIGGER financeiro_perdoes_append_only");
    expect(sql).toContain("GRANT SELECT ON public.financeiro_perdoes TO authenticated;");
    expect(sql).not.toMatch(/GRANT (INSERT|UPDATE|DELETE|ALL)[^;]*financeiro_perdoes/);
  });

  it("leitura do registro só para admin (o cliente não vê dado interno)", () => {
    expect(sql).toMatch(/CREATE POLICY financeiro_perdoes_admin_le ON public\.financeiro_perdoes\s+FOR SELECT TO authenticated\s+USING \(public\.has_role\(\(SELECT auth\.uid\(\)\), 'admin'::public\.app_role\)\)/);
  });

  it("é incremental: não apaga nem reescreve dado existente", () => {
    expect(sql).not.toMatch(/DROP TABLE|TRUNCATE|DELETE FROM public\.billing|UPDATE public\.billing SET[^;]*WHERE[^;]*status\s*=\s*'pending'\s*;/i);
    expect(sql).toContain("ADD COLUMN IF NOT EXISTS perdao_id");
  });
});
