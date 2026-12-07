import { readdirSync, readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { chaveDoEscopo, definirEscopoDoCrm, limitesDoPlano, naConta, tabelaDoCrm } from "@/lib/comercial/escopo";
import { avisoDaConta, diasAte, mensalidadePrevista, type EstadoDoProduto, type PlanoDoProduto } from "@/lib/produto/api";
import EscolhaDePlano from "@/components/produto/EscolhaDePlano";
import { precisaCriarSenha, senhaAceita } from "@/components/produto/CriarSenha";
import { resumirCrm } from "@/components/produto/InicioDoProduto";
import { CORES_DA_EMPRESA, contrasteDaCor, lerAparencia, variaveisDaCor } from "@/lib/produto/aparencia";
import { registrosParaPublicar } from "@/components/produto/casa/EmailDaCasa";
import { nomeDoMes, resultadoDoMes, somarMeses } from "@/components/produto/casa/FaturamentoDoProduto";
import { situacaoDaConta } from "@/components/produto/casa/ContasDaCasa";
import {
  cancelarAssinaturaNoAsaas,
  contaDaReferencia,
  criarCheckoutDaAssinatura,
  descricaoDosItens,
  estadoDaCobranca,
  itensValidos,
  lerPagamento,
  mudarValorDaAssinatura,
  totalDosItens,
} from "../../supabase/functions/produto/modulos/asaas";
import { avaliar } from "../../supabase/functions/produto/modulos/dns";

/**
 * Produto CRM e E-mail (13/11/2026): as regras que não podem quebrar sem
 * ninguém ver. Dado de uma empresa nunca vira dado da casa, a mensalidade da
 * tela é a do banco, o cartão não passa pelo servidor e o aviso do Asaas só
 * vale conferido.
 */

const raiz = resolve(__dirname, "../..");
const ler = (rel: string) => readFileSync(resolve(raiz, rel), "utf8");

const ESCOPO_DA_CONTA = {
  modo: "conta" as const,
  contaId: "11111111-1111-4111-8111-111111111111",
  base: "/app/crm",
  equipe: [],
  limites: limitesDoPlano({ maquina_buscas_mes: 5 }),
  maquinaNoMes: 0,
};

afterEach(() => definirEscopoDoCrm(null));

describe("escopo do CRM", () => {
  it("na casa o nome da tabela não muda", () => {
    expect(naConta()).toBe(false);
    expect(tabelaDoCrm("commercial_leads")).toBe("commercial_leads");
    expect(tabelaDoCrm("commercial_handoffs")).toBe("commercial_handoffs");
    expect(chaveDoEscopo()).toBe("casa");
  });

  it("na empresa cada tabela vai para a gêmea com conta_id", () => {
    definirEscopoDoCrm(ESCOPO_DA_CONTA);
    expect(naConta()).toBe(true);
    expect(tabelaDoCrm("commercial_leads")).toBe("crm_leads");
    expect(tabelaDoCrm("commercial_lead_messages")).toBe("crm_lead_messages");
    expect(chaveDoEscopo()).toBe(`conta:${ESCOPO_DA_CONTA.contaId}`);
  });

  it("tabela que só existe na casa falha alto dentro de uma empresa", () => {
    definirEscopoDoCrm(ESCOPO_DA_CONTA);
    expect(() => tabelaDoCrm("commercial_handoffs")).toThrow();
    expect(() => tabelaDoCrm("commercial_facts")).toThrow();
  });

  it("a camada de dados do Comercial não chama tabela espelhada pelo nome fixo", () => {
    const espelhadas = /\.from\("commercial_(leads|organizations|contacts|activities|lead_events|campaigns|goals|lead_messages)"\)/;
    for (const arquivo of ["src/lib/comercial.ts", "src/lib/comercial/mercurio.ts", "src/components/comercial/eventosDoFunil.ts"]) {
      expect(espelhadas.test(ler(arquivo)), arquivo).toBe(false);
    }
  });

  it("a meta do mês é única por empresa: o salvar aponta para a chave certa em cada escopo", () => {
    const dados = ler("src/lib/comercial.ts");
    expect(dados).toContain('onConflict: naConta() ? "conta_id,period,metric" : "period,metric"');
    expect(ler("supabase/migrations/20261113120000_produto_crm_e_email.sql")).toContain("on public.crm_goals (conta_id, period, metric)");
  });

  it("limites do plano malformados caem no padrão fechado", () => {
    expect(limitesDoPlano(null).maquina_buscas_mes).toBe(0);
    expect(limitesDoPlano({ maquina_google_maps: "sim" }).maquina_google_maps).toBe(false);
    expect(limitesDoPlano({ maquina_limite_por_busca: 0 }).maquina_limite_por_busca).toBe(1);
  });
});

const PLANO: PlanoDoProduto = {
  id: "starter", nome: "Starter", resumo: "", preco_usuario: 49.9, minimo_usuarios: 1, recursos: ["Funil"],
  limites: limitesDoPlano({ maquina_buscas_mes: 5 }), email_caixas_incluidas: 0, destaque: false, ativo: true, ordem: 1,
};
const PRO: PlanoDoProduto = { ...PLANO, id: "pro", nome: "Pro", preco_usuario: 79.9, email_caixas_incluidas: 5, destaque: true };
const CONFIG = { email_mensal: 39.9, email_caixas_no_mensal: 5, email_caixa_extra: 14.9 };

describe("mensalidade", () => {
  it("três usuários no Starter custam 149,70", () => {
    const m = mensalidadePrevista({ plano: PLANO, usuarios: 3 });
    expect(m.total).toBe(149.7);
    expect(m.itens).toHaveLength(1);
    expect(m.itens[0]).toMatchObject({ chave: "crm", quantidade: 3, unitario: 49.9 });
  });

  it("o e-mail entra com a mensalidade e as caixas além das incluídas", () => {
    const m = mensalidadePrevista({ plano: PLANO, usuarios: 2, email: true, caixas: 7, config: CONFIG });
    expect(m.itens.map((i) => i.chave)).toEqual(["crm", "email", "email_caixa_extra"]);
    expect(m.total).toBe(Math.round((2 * 49.9 + 39.9 + 2 * 14.9) * 100) / 100);
  });

  it("plano que inclui e-mail não cobra a mensalidade do e-mail", () => {
    const m = mensalidadePrevista({ plano: PRO, usuarios: 2, email: true, caixas: 5, config: CONFIG });
    expect(m.itens.map((i) => i.chave)).toEqual(["crm"]);
    const comExtra = mensalidadePrevista({ plano: PRO, usuarios: 2, email: true, caixas: 6, config: CONFIG });
    expect(comExtra.itens.map((i) => i.chave)).toEqual(["crm", "email_caixa_extra"]);
  });

  it("só e-mail, sem CRM, cobra só o e-mail", () => {
    const m = mensalidadePrevista({ plano: PLANO, usuarios: 1, crm: false, email: true, caixas: 5, config: CONFIG });
    expect(m.total).toBe(39.9);
  });

  it("a regra do banco é a mesma da tela", () => {
    const sql = ler("supabase/migrations/20261113120000_produto_crm_e_email.sql");
    expect(sql).toContain("create or replace function public.produto_itens_da_conta");
    expect(sql).toContain("'email_caixa_extra'");
    expect(sql).toContain("email_caixas_no_mensal");
  });
});

function estado(parte: Partial<EstadoDoProduto["conta"]> & { estado: NonNullable<EstadoDoProduto["conta"]>["estado"] }, liberada: boolean, papel: "admin" | "usuario" = "admin"): EstadoDoProduto {
  return {
    conta: {
      id: "c", nome: "Empresa", plano_id: "starter", usuarios_contratados: 2, crm_ativo: true, email_ativo: false, email_caixas_contratadas: 0,
      teste_ate: null, atrasada_desde: null, acesso_ate: null, visibilidade: "todos", aparencia: {}, documento: null, email_cobranca: null, telefone: null,
      cobranca_por: "assinatura", tem_painel: false, perfil: {}, ...parte,
    },
    eu: { membro_id: "m", papel, nome: "Ana", email: "ana@exemplo.com", cargo: "", gerente_id: null },
    plano: null, liberada, crm: liberada, email: false, dono_da_casa: false, pagamentos_ativos: true, tolerancia_dias: 5, teste_dias: 7,
    equipe: [], maquina_no_mes: 0, assinatura: null, convite: null,
    ve_tudo: true, avisos_novos: 0, crm_da_empresa: null,
  };
}

describe("aviso da conta", () => {
  const agora = new Date("2026-11-13T12:00:00-03:00").getTime();
  it("conta ativa não mostra aviso", () => {
    expect(avisoDaConta(estado({ estado: "ativa" }, true), agora)).toBeNull();
  });
  it("teste diz quantos dias faltam e chama para assinar só quem administra", () => {
    const a = avisoDaConta(estado({ estado: "teste", teste_ate: "2026-11-18T12:00:00-03:00" }, true), agora);
    expect(a && a.texto).toBe("Faltam 5 dias de teste.");
    expect(a && a.acao).toBe("Assinar");
    const u = avisoDaConta(estado({ estado: "teste", teste_ate: "2026-11-18T12:00:00-03:00" }, true, "usuario"), agora);
    expect(u && u.acao).toBeNull();
  });
  it("teste vencido e atraso sem acesso viram perigo", () => {
    expect(avisoDaConta(estado({ estado: "teste", teste_ate: "2026-11-01T12:00:00-03:00" }, false), agora)).toMatchObject({ tom: "perigo" });
    expect(avisoDaConta(estado({ estado: "atrasada" }, false), agora)).toMatchObject({ tom: "perigo", acao: "Regularizar" });
    expect(avisoDaConta(estado({ estado: "atrasada" }, true), agora)).toMatchObject({ tom: "alerta" });
  });
  it("CRM pelo plano atrasado avisa o atraso e a data da pausa, sem cortar", () => {
    const a = avisoDaConta(estado({ estado: "atrasada", cobranca_por: "plano", atrasada_desde: "2026-11-10T03:00:00Z", acesso_ate: "2026-11-16T03:00:00Z" }, true), agora);
    expect(a && a.tom).toBe("alerta");
    expect(a && a.texto).toContain("atrasada há 3 dias");
    expect(a && a.texto).toContain("pausados em 3 dias (16/11)");
    const depois = avisoDaConta(estado({ estado: "atrasada", cobranca_por: "plano", atrasada_desde: "2026-11-01T03:00:00Z", acesso_ate: "2026-11-07T03:00:00Z" }, true), agora);
    expect(depois && depois.texto).toContain("evitar a pausa");
  });
  it("dias até uma data nunca ficam negativos", () => {
    expect(diasAte("2026-11-01T00:00:00Z", agora)).toBe(0);
    expect(diasAte(null, agora)).toBe(0);
  });
});

describe("Asaas: assinatura sem ver o cartão", () => {
  const TOKEN = "$aact_hmlg_teste";
  const itens = itensValidos([
    { chave: "crm", nome: "CRM Starter", quantidade: 3, unitario: 49.9 },
    { chave: "lixo", nome: "Sem valor", quantidade: 0, unitario: 10 },
  ]);

  it("itens sem quantidade ou valor ficam de fora e o total fecha", () => {
    expect(itens).toHaveLength(1);
    expect(totalDosItens(itens)).toBe(149.7);
    expect(descricaoDosItens(itens)).toBe("CRM Starter x 3");
  });

  it("o checkout é recorrente, no cartão, e não leva nenhum dado de cartão", async () => {
    const pedidos: Array<{ url: string; corpo: Record<string, unknown> }> = [];
    const buscar = async (url: string, init?: RequestInit) => {
      pedidos.push({ url, corpo: JSON.parse(String(init && init.body)) });
      return new Response(JSON.stringify({ id: "chk_1", link: "https://sandbox.asaas.com/checkoutSession/show/chk_1" }), { status: 200 });
    };
    const r = await criarCheckoutDaAssinatura(TOKEN, buscar, { clienteId: "cus_1", itens, referencia: "conta:abc", voltarPara: "https://aceleriq.online/app/conta", agora: new Date("2026-11-13T15:00:00Z") });
    expect(r.id).toBe("chk_1");
    expect(pedidos[0].url).toBe("https://api-sandbox.asaas.com/v3/checkouts");
    const corpo = pedidos[0].corpo;
    expect(corpo.billingTypes).toEqual(["CREDIT_CARD"]);
    expect(corpo.chargeTypes).toEqual(["RECURRENT"]);
    expect((corpo.subscription as { cycle: string }).cycle).toBe("MONTHLY");
    expect((corpo.items as Array<{ quantity: number; value: number }>)[0]).toMatchObject({ quantity: 3, value: 49.9 });
    expect(JSON.stringify(corpo)).not.toMatch(/creditCard|cardNumber|ccv|holderName/i);
    expect((corpo.callback as { successUrl: string }).successUrl).toContain("/app/conta?pagamento=ok");
  });

  it("checkout sem link do Asaas é erro, não sucesso", async () => {
    const buscar = async () => new Response(JSON.stringify({ id: "chk_1" }), { status: 200 });
    await expect(criarCheckoutDaAssinatura(TOKEN, buscar, { clienteId: "cus_1", itens, referencia: "conta:abc", voltarPara: "https://x", agora: new Date() })).rejects.toThrow();
  });

  it("mudança de valor só vale se o Asaas devolver o valor novo", async () => {
    const aceita = async () => new Response(JSON.stringify({ id: "sub_1", value: 199.6, status: "ACTIVE" }), { status: 200 });
    const ignora = async () => new Response(JSON.stringify({ id: "sub_1", value: 149.7, status: "ACTIVE" }), { status: 200 });
    await expect(mudarValorDaAssinatura(TOKEN, aceita, "sub_1", { valor: 199.6, descricao: "x" })).resolves.toMatchObject({ valor: 199.6 });
    await expect(mudarValorDaAssinatura(TOKEN, ignora, "sub_1", { valor: 199.6, descricao: "x" })).rejects.toThrow();
  });

  it("id que não é de assinatura nem chega ao Asaas", async () => {
    let chamou = false;
    const buscar = async () => {
      chamou = true;
      return new Response("{}", { status: 200 });
    };
    expect(await cancelarAssinaturaNoAsaas(TOKEN, buscar, "../payments/pay_1")).toBe(false);
    expect(chamou).toBe(false);
  });

  it("o estado da cobrança vem do status do Asaas", () => {
    expect(estadoDaCobranca("CONFIRMED")).toBe("paga");
    expect(estadoDaCobranca("RECEIVED")).toBe("paga");
    expect(estadoDaCobranca("OVERDUE")).toBe("atrasada");
    expect(estadoDaCobranca("REFUNDED")).toBe("estornada");
    expect(estadoDaCobranca("PENDING")).toBe("aberta");
    expect(estadoDaCobranca("CONFIRMED", true)).toBe("cancelada");
  });

  it("a referência liga a cobrança à empresa, e só no formato certo", () => {
    const id = "11111111-1111-4111-8111-111111111111";
    expect(contaDaReferencia(`conta:${id}`)).toEqual({ contaId: id, tipo: "mensalidade" });
    expect(contaDaReferencia(`conta:${id}:migracao`)).toEqual({ contaId: id, tipo: "migracao" });
    expect(contaDaReferencia(`lead:${id}`)).toBeNull();
    expect(contaDaReferencia(null)).toBeNull();
  });

  it("do cartão só ficam os quatro últimos dígitos", () => {
    const p = lerPagamento({ id: "pay_1", value: 149.7, netValue: 144.2, status: "CONFIRMED", subscription: "sub_1", creditCard: { creditCardNumber: "8829", creditCardBrand: "VISA", creditCardToken: "tok" } });
    expect(p.cartao_final).toBe("8829");
    expect(p.assinatura_id).toBe("sub_1");
    expect(p.liquido).toBe(144.2);
    expect(JSON.stringify(p)).not.toContain("tok");
  });

  it("o aviso do Asaas confere o token, a origem da cobrança e o próprio Asaas", () => {
    const webhook = ler("supabase/functions/produto-asaas-webhook/index.ts");
    expect(webhook).toContain('req.headers.get("asaas-access-token")');
    expect(webhook).toContain("lerPagamentoNoAsaas");
    expect(webhook).toContain('"cobranca_de_fora"');
    expect(webhook).toContain("produto_eventos");
    expect(ler("supabase/config.toml")).toMatch(/\[functions\.produto-asaas-webhook\]\s+verify_jwt = false/);
    expect(ler("supabase/config.toml")).toMatch(/\[functions\.produto\]\s+verify_jwt = true/);
  });
});

describe("saúde do domínio de e-mail", () => {
  const agora = new Date("2026-11-13T12:00:00Z");
  const base = { dominio: "exemplo.com.br", provedor: "zoho" as const, seletor: "zmail", agora };

  it("Zoho configurado por inteiro fica pronto", () => {
    const c = avaliar({
      ...base,
      mx: ["10 mx.zoho.com", "20 mx2.zoho.com", "50 mx3.zoho.com"],
      txt: ["v=spf1 include:zoho.com ~all", "google-site-verification=abc"],
      dkim: ["v=DKIM1; k=rsa; p=MIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQKBgQC"],
      dmarc: ["v=DMARC1; p=quarantine; rua=mailto:dmarc@exemplo.com.br"],
    });
    expect(c.pronto).toBe(true);
    expect(c.itens.map((i) => i.estado)).toEqual(["certo", "certo", "certo", "certo"]);
  });

  it("e-mail ainda no provedor antigo aparece como falta, com a explicação", () => {
    const c = avaliar({ ...base, mx: ["10 mx.uhserver.com"], txt: ["v=spf1 ?all"], dkim: [], dmarc: [] });
    expect(c.pronto).toBe(false);
    const porChave = (k: string) => c.itens.filter((i) => i.chave === k)[0];
    expect(porChave("mx").estado).toBe("falta");
    expect(porChave("mx").explicacao).toContain("provedor antigo");
    expect(porChave("spf").estado).toBe("atencao");
    expect(porChave("dkim").estado).toBe("falta");
    expect(porChave("dmarc").estado).toBe("falta");
  });

  it("dois SPF e MX misturado pedem atenção", () => {
    const c = avaliar({ ...base, mx: ["10 mx.zoho.com", "20 mx.uhserver.com"], txt: ["v=spf1 include:zoho.com ~all", "v=spf1 a mx ~all"], dkim: [], dmarc: ["v=DMARC1; p=none"] });
    const porChave = (k: string) => c.itens.filter((i) => i.chave === k)[0];
    expect(porChave("mx").estado).toBe("atencao");
    expect(porChave("spf").estado).toBe("atencao");
    expect(porChave("spf").explicacao).toContain("mais de um SPF");
    expect(porChave("dmarc").estado).toBe("atencao");
  });

  it("os registros para publicar seguem o provedor e o domínio", () => {
    const zoho = registrosParaPublicar({ dominio: "exemplo.com.br", provedor: "zoho", dkim_seletor: null });
    expect(zoho).toContain("mx.zoho.com.");
    expect(zoho).toContain("include:zohomail.com");
    expect(zoho).toContain("zmail._domainkey.exemplo.com.br.");
    expect(zoho).toContain("_dmarc.exemplo.com.br.");
    expect(registrosParaPublicar({ dominio: "exemplo.com.br", provedor: "google", dkim_seletor: "s1" })).toContain("s1._domainkey.exemplo.com.br.");
  });
});

describe("a casa", () => {
  it("o resultado do mês é o recebido menos o custo total", () => {
    expect(resultadoDoMes({ recebido: 1000, custo_total: 312.45 })).toBe(687.55);
    expect(resultadoDoMes({ recebido: 0, custo_total: 50 })).toBe(-50);
  });

  it("o custo total não soma a taxa do Asaas duas vezes", () => {
    const sql = ler("supabase/migrations/20261113120000_produto_crm_e_email.sql");
    const linha = sql.split("\n").filter((l) => l.indexOf("'custo_total'") >= 0)[0];
    expect(linha).toContain("_custos");
    expect(linha).not.toContain("_liquido");
  });

  it("os meses andam certo na virada do ano", () => {
    expect(somarMeses("2026-12-01", 1)).toBe("2027-01-01");
    expect(somarMeses("2026-01-01", -1)).toBe("2025-12-01");
    expect(nomeDoMes("2026-11-01")).toBe("Novembro de 2026");
  });

  it("a situação da empresa na lista diz o que importa", () => {
    const agora = new Date("2026-11-13T12:00:00-03:00").getTime();
    const c = { estado: "teste", teste_ate: "2026-11-16T12:00:00-03:00", liberada: true, acesso_ate: null } as never;
    expect(situacaoDaConta(c, agora)).toBe("teste, 3 dias");
    expect(situacaoDaConta({ estado: "teste", teste_ate: "2026-11-01T00:00:00Z", liberada: false, acesso_ate: null } as never, agora)).toBe("teste vencido");
    expect(situacaoDaConta({ estado: "atrasada", liberada: false, teste_ate: null, acesso_ate: null } as never, agora)).toBe("atrasada, sem acesso");
  });
});

describe("primeira entrada", () => {
  it("só quem entrou por convite e ainda não criou senha vê a janela", () => {
    expect(precisaCriarSenha(null)).toBe(false);
    expect(precisaCriarSenha({ invited_at: null, user_metadata: {} })).toBe(false);
    expect(precisaCriarSenha({ invited_at: "2026-11-13T10:00:00Z", user_metadata: {} })).toBe(true);
    expect(precisaCriarSenha({ invited_at: "2026-11-13T10:00:00Z", user_metadata: { produto_senha: true } })).toBe(false);
  });
  it("a senha pede tamanho, maiúscula, minúscula e número", () => {
    expect(senhaAceita("curta1A")).toBe(false);
    expect(senhaAceita("semnumeroABC")).toBe(false);
    expect(senhaAceita("Empresa2026ok")).toBe(true);
  });
});

describe("personalização da empresa", () => {
  it("verde ou nada escolhido não mexe no tema do painel", () => {
    expect(variaveisDaCor(undefined, "dark")).toEqual({});
    expect(variaveisDaCor("verde", "light")).toEqual({});
  });

  it("cada cor tem um tom para o escuro e outro para o claro, com texto legível no botão", () => {
    const azul = CORES_DA_EMPRESA.filter((c) => c.id === "azul")[0];
    expect(variaveisDaCor("azul", "dark")["--primary"]).toBe(azul.escuro);
    expect(variaveisDaCor("azul", "light")["--primary"]).toBe(azul.claro);
    expect(variaveisDaCor("azul", "light")["--primary-foreground"]).toBe("0 0% 100%");
    expect(variaveisDaCor("laranja", "dark")["--primary-foreground"]).toBe("0 0% 5%");
    // 19/11: no escuro o branco reprovava em azul, roxo e rosa; no claro, laranja e ciano levam texto escuro.
    expect(variaveisDaCor("azul", "dark")["--primary-foreground"]).toBe("0 0% 5%");
    expect(variaveisDaCor("rosa", "dark")["--on-accent"]).toBe("0 0% 5%");
    expect(variaveisDaCor("laranja", "light")["--primary-foreground"]).toBe("0 0% 5%");
    expect(variaveisDaCor("rosa", "light")["--primary-text"]).toBe("336 78% 40%");
    expect(variaveisDaCor("roxo", "light")["--primary-text"]).toBe(CORES_DA_EMPRESA.filter((c) => c.id === "roxo")[0].claro);
    expect(CORES_DA_EMPRESA.map((c) => c.id)).toEqual(["verde", "azul", "roxo", "laranja", "rosa", "ciano"]);
    // O cartão de tinta (.ds-ink) também troca o destaque: sem segundo verde ao lado da cor escolhida.
    for (const c of CORES_DA_EMPRESA.slice(1)) {
      for (const tema of ["dark", "light"] as const) {
        const [h] = variaveisDaCor(c.id, tema)["--card-ink-accent"].split(" ");
        expect(h).toBe((tema === "dark" ? c.tomDoTextoNoClaro || c.claro : c.escuro).split(" ")[0]);
      }
    }
  });

  it("toda cor passa a WCAG AA nos dois temas: texto no botão 4,5, botão 3 contra fundo e cartão, tom de texto 4,5", () => {
    for (const tema of ["dark", "light"] as const) {
      for (const c of CORES_DA_EMPRESA) {
        const r = contrasteDaCor(c.id, tema);
        expect(r.botao, `${c.id} ${tema} botão`).toBeGreaterThanOrEqual(4.5);
        // 19/11 o verde do claro era exceção (2,59 e 2,91); a paleta 2027 (02/12, preview) põe ônix no claro e não sobra exceção.
        expect(r.fundo, `${c.id} ${tema} fundo`).toBeGreaterThanOrEqual(3);
        expect(r.cartao, `${c.id} ${tema} cartão`).toBeGreaterThanOrEqual(3);
        expect(r.texto, `${c.id} ${tema} texto`).toBeGreaterThanOrEqual(4.5);
        expect(["AA", "AAA"]).toContain(r.notaBotao);
      }
    }
  });

  it("contrasteDaCor mede o que a tela mostra", () => {
    // Paleta 2027: no claro o "verde" (padrão do painel) é botão ônix com texto lima.
    const verdeClaro = contrasteDaCor("verde", "light");
    expect(verdeClaro.fundo).toBeCloseTo(15.97, 1);
    expect(verdeClaro.cartao).toBeCloseTo(18.88, 1);
    expect(verdeClaro.notaBotao).toBe("AAA");
    expect(contrasteDaCor(undefined, "dark")).toEqual(contrasteDaCor("verde", "dark"));
    expect(contrasteDaCor("verde", "dark").notaBotao).toBe("AAA");
  });

  it("só entra cor da lista e logo que é imagem", () => {
    expect(lerAparencia({ cor: "roxo", nome_curto: "  Imob  ", logo: "data:image/png;base64,AAAA" })).toEqual({ cor: "roxo", nome_curto: "Imob", logo: "data:image/png;base64,AAAA" });
    expect(lerAparencia({ cor: "vermelho", logo: "javascript:alert(1)" })).toEqual({});
    expect(lerAparencia({ logo: "data:text/html;base64,AAAA" })).toEqual({});
    expect(lerAparencia(null)).toEqual({});
  });

  it("o banco aceita a mesma lista de cores da tela", () => {
    const sql = ler("supabase/migrations/20261113120000_produto_crm_e_email.sql");
    expect(sql).toContain("('verde', 'azul', 'roxo', 'laranja', 'rosa', 'ciano')");
    expect(sql).toContain("produto_aparencia_valida");
  });

  it("o topo do produto tem o botão de tema e não usa a tag header, que o tema claro do painel pinta de branco", () => {
    const casca = ler("src/pages/ProdutoApp.tsx");
    expect(casca).toContain("data-trocar-tema");
    expect(casca).toContain('role="banner"');
    expect(casca.indexOf("<header ")).toBe(-1);
  });
});

describe("resumo do início", () => {
  const agora = new Date("2026-11-13T15:00:00-03:00").getTime();
  const lead = (id: string, stage: string, mensal: number, extra: Partial<{ closed_at: string; owner_id: string | null }> = {}) => ({
    id, name: `Pessoa ${id}`, company: `Empresa ${id}`, stage, monthly_value: mensal, one_off_value: 0,
    closed_at: extra.closed_at || null, owner_id: extra.owner_id === undefined ? "u1" : extra.owner_id, created_at: `2026-11-0${id}T10:00:00-03:00`,
  });
  const leads = [lead("1", "novo", 100), lead("2", "novo", 200, { owner_id: null }), lead("3", "proposta", 300), lead("4", "ganho", 500, { closed_at: "2026-11-10T10:00:00-03:00" }), lead("5", "perdido", 900)];
  const compromissos = [
    { id: "a", title: "Ligar", due_at: "2026-11-12T10:00:00-03:00", lead_id: "1" },
    { id: "b", title: "Reunião", due_at: "2026-11-13T16:00:00-03:00", lead_id: "3" },
    { id: "c", title: "Amanhã", due_at: "2026-11-14T09:00:00-03:00", lead_id: null },
  ];

  it("separa aberto de fechado, soma o valor do ano e conta o ganho do mês", () => {
    const r = resumirCrm(leads, compromissos, true, agora);
    expect(r.abertos).toBe(3);
    expect(r.emJogo).toBe((100 + 200 + 300) * 12);
    expect(r.ganhosNoMes).toBe(1);
    expect(r.semDono).toBe(1);
    expect(r.etapas.map((e) => e.quantos)).toEqual([2, 0, 0, 1, 0]);
  });

  it("para hoje: o atrasado vem primeiro e o de amanhã fica de fora", () => {
    const r = resumirCrm(leads, compromissos, false, agora);
    expect(r.atrasados).toBe(1);
    expect(r.hoje).toBe(1);
    expect(r.compromissos.map((c) => c.id)).toEqual(["a", "b"]);
    expect(r.compromissos[0]).toMatchObject({ atrasado: true, lead: "Empresa 1" });
  });

  it("os mais novos primeiro", () => {
    expect(resumirCrm(leads, [], false, agora).recentes.map((l) => l.id)).toEqual(["5", "4", "3", "2", "1"]);
  });
});

describe("escolha de plano", () => {
  it("mostra o preço por usuário e não deixa contratar menos que a equipe", () => {
    const usuarios: number[] = [];
    const planos: string[] = [];
    render(<EscolhaDePlano planos={[PLANO, PRO]} plano="starter" usuarios={3} minimoDeUsuarios={3} onPlano={(p) => planos.push(p)} onUsuarios={(n) => usuarios.push(n)} atual="starter" />);
    expect(screen.getByText("Plano atual")).toBeTruthy();
    expect(screen.getByText("Mais completo")).toBeTruthy();
    expect((screen.getByLabelText("Menos um usuário") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByLabelText("Mais um usuário"));
    expect(usuarios).toEqual([4]);
    fireEvent.click(screen.getByRole("radio", { name: /Pro/ }));
    expect(planos).toEqual(["pro"]);
  });
});

describe("banco do produto", () => {
  const sql = ler("supabase/migrations/20261113120000_produto_crm_e_email.sql");

  it("toda tabela do CRM da empresa tem RLS, conta_id e política por conta", () => {
    for (const t of ["crm_leads", "crm_organizations", "crm_contacts", "crm_activities", "crm_lead_events", "crm_campaigns", "crm_goals", "crm_lead_messages"]) {
      expect(sql, t).toContain(`'${t}'`);
    }
    expect(sql).toContain("add column if not exists conta_id uuid not null default public.crm_conta_atual()");
    expect(sql).toContain("enable row level security");
    expect(sql).toContain('create policy "crm da conta" on public.crm_leads');
    expect(sql).toContain("crm_conta_nao_muda");
  });

  it("o cliente não escreve direto nas tabelas da conta: só a casa administra, e ele lê", () => {
    expect(sql).toContain('create policy "produto dono administra"');
    expect(sql).not.toMatch(/create policy "produto (conta da pessoa|colegas|admin da conta le|email da conta)"[^;]*for (all|insert|update|delete)/);
  });

  it("ninguém sem login lê nada além dos planos à venda", () => {
    const concessoes = sql.split("\n").filter((l) => /\bto anon\b/.test(l) && /grant /.test(l));
    expect(concessoes).toEqual(["  grant select on public.produto_planos to anon;"]);
  });

  it("uma pessoa trabalha numa empresa só, e a empresa precisa de quem administre", () => {
    expect(sql).toContain("produto_membros_um_por_pessoa");
    expect(sql).toContain("A empresa precisa de pelo menos uma pessoa administradora.");
  });

  it("a cobrança começa desligada", () => {
    expect(sql).toMatch(/pagamentos_ativos boolean not null default false/);
  });
});

describe("arquivos do produto", () => {
  const pastas = ["src/components/produto", "src/lib/produto", "supabase/functions/produto", "supabase/functions/produto-asaas-webhook"];
  const soltos = [
    "src/pages/ProdutoApp.tsx", "src/pages/ProdutoLanding.tsx", "src/pages/AdminProduto.tsx", "src/hooks/useProduto.ts", "src/lib/comercial/escopo.ts",
    "supabase/functions/_shared/transactional-email-templates/produto-convite.tsx",
    "supabase/migrations/20261113120000_produto_crm_e_email.sql",
  ];
  const andar = (dir: string): string[] =>
    readdirSync(resolve(raiz, dir)).reduce((lista: string[], nome) => {
      const rel = `${dir}/${nome}`;
      return lista.concat(statSync(resolve(raiz, rel)).isDirectory() ? andar(rel) : [rel]);
    }, []);
  const arquivos = pastas.reduce((l: string[], p) => l.concat(andar(p)), []).concat(soltos);

  it("sem travessão e compatíveis com navegador antigo", () => {
    const travessao = String.fromCharCode(0x2014);
    for (const arquivo of arquivos) {
      const texto = ler(arquivo);
      expect(texto.indexOf(travessao), `${arquivo}: travessão`).toBe(-1);
      if (/\.tsx?$/.test(arquivo) && arquivo.indexOf("supabase/") !== 0) {
        expect(/\(\?<[=!]/.test(texto), `${arquivo}: lookbehind`).toBe(false);
        expect(/\\p\{/.test(texto), `${arquivo}: classe Unicode`).toBe(false);
        expect(/\.at\(/.test(texto), `${arquivo}: .at()`).toBe(false);
        expect(/Object\.hasOwn\(/.test(texto), `${arquivo}: Object.hasOwn`).toBe(false);
      }
    }
  });

  it("as telas não usam gap em flex", () => {
    for (const arquivo of arquivos.filter((a) => /\.tsx$/.test(a) && a.indexOf("src/") === 0)) {
      const classes = ler(arquivo).match(/"[^"\n]*\bflex\b[^"\n]*"/g) || [];
      for (const c of classes) {
        if (/\bgrid\b/.test(c)) continue;
        expect(/(^|[\s"])gap-/.test(c), `${arquivo}: ${c}`).toBe(false);
      }
    }
  });
});
