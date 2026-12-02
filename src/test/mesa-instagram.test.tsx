import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Frente IG (28/09): aba Instagram da Mesa. Regras em código (bio, nome,
 * destaques, grade, redes), o contrato da função mesa-instagram (Jev só duas
 * vezes, sem laço, caminho sempre) e o comportamento das telas.
 */

const mock = vi.hoisted(() => ({ invoke: vi.fn(), download: vi.fn() }));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    functions: { invoke: mock.invoke },
    rpc: vi.fn(),
    from: () => {
      const q: any = {};
      for (const m of ["select", "eq", "in", "order", "limit", "is", "not", "upsert", "update"]) q[m] = () => q;
      q.maybeSingle = async () => ({ data: null, error: null });
      q.then = (ok: any) => Promise.resolve({ data: [], error: null }).then(ok);
      return q;
    },
    storage: {
      from: () => ({
        createSignedUrl: async (c: string) => ({ data: { signedUrl: `https://assinada.test/${c}` }, error: null }),
        download: mock.download,
      }),
    },
  },
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn(), message: vi.fn() } }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ profile: { role: "admin" }, user: { id: "u-1" } }) }));

import { TooltipProvider } from "@/components/ui/tooltip";
import { ConfirmDialogProvider } from "@/components/shared/confirmDialog";
import { MesaProvider, type MesaValor } from "@/components/mesa/MesaContexto";
import type { ModeloIa } from "@/lib/mesa/api";
import {
  caracteres,
  coresDoKit,
  corDoKitOuNulo,
  destaquesLimpos,
  lerEscolha,
  LIMITES_DO_PERFIL,
  nomeDoDestaque,
  perguntasDaBio,
  perguntasDaEscolha,
  promptDaCapa,
  sinaisDaBio,
  sugestoesLimpas,
  vereditoDaBio,
  conhecimentoDoPerfil,
  CANDIDATOS_A_DESTAQUE,
  escolherDestaques,
  MIN_DESTAQUES_SUGERIDOS,
  perguntasDosDestaques,
  poolDeDestaques,
  propostasDaMarca,
  escolherDestaquesDaMarca,
  semNomesDeOutros,
} from "../../supabase/functions/mesa-instagram/modulos/conhecimento-perfil-instagram";
import {
  avisosDaSequencia,
  capaDoTrabalho,
  caminhoDoAgente,
  datasDaSimulacao,
  escolherConta,
  mover,
  mudancasDaSimulacao,
  ordemDoPlano,
  paginaDaApi,
  contasDaMarca,
  marcaDaConta,
  REDES_SOCIAIS,
  trocasDeData,
  usernameDe,
  type ItemPlanejado,
} from "../../supabase/functions/mesa-instagram/modulos/instagram-do-cliente";
import { lerAlvo } from "@/components/mesa/AbaInstagram";
import { usePlanejamento, type Planejamento } from "@/components/mesa/instagram/usePlanejamento";
import { escolherFonteDaMarca } from "@/components/mesa/instagram/fonteDaMarca";
import {
  distribuirAutomatico,
  moverNaOrdem,
  moverParaDia,
  mudancasDoRascunho,
  noFuso,
  ordemPorData,
  semAgendamento,
  travaDoItem,
} from "../components/mesa/instagram/calendario-da-grade";
import { pontosDaLinha } from "@/components/mesa/instagram/MetricasDoPerfil";
import { semanasDoMes } from "@/components/mesa/instagram/ColunaDoCliente";
import { AREAS_DO_PAINEL, AGENTES_DO_PAINEL, blocoDoMapaDoPainel } from "../../supabase/functions/_shared/mapa-do-painel";
import { projetarRascunho } from "../../supabase/functions/_shared/rascunho-editorial";
import PreviaDoPerfil, { bolinhasDosDestaques } from "@/components/mesa/instagram/PreviaDoPerfil";
import BioENome from "@/components/mesa/instagram/BioENome";
import GeradorDeDestaques from "@/components/mesa/instagram/GeradorDeDestaques";
import PlanoDaGrade from "@/components/mesa/instagram/PlanoDaGrade";
import OutrasRedes from "@/components/mesa/instagram/OutrasRedes";
import { proximosPosts } from "@/components/mesa/instagram/ColunaDoCliente";
import { chamarInstagram, chaveDoPainel, marcaDaAba, normalizarPainel, type AnaliseDaBio, type ItemDaGradeNaAba, type PerfilDaAba } from "@/components/mesa/instagram/instagramApi";

const raiz = resolve(__dirname, "../..");
const ler = (rel: string) => readFileSync(resolve(raiz, rel), "utf8");
const CLIENTE = "4dd691a7-d481-451f-800b-5e6b6fdc8721";
const TRAVESSAO = new RegExp("[" + String.fromCharCode(8212, 8211) + "]");

const catalogo: ModeloIa[] = [
  {
    id: "openai:texto", provedor: "openai", modelo_api: "texto", tipo: "texto", rotulo: "Texto",
    preco_entrada_1m: 1, preco_saida_1m: 2, preco_cache_1m: null, preco_imagem: null,
    raciocinio: ["low"], padrao_para: ["estrategista"], ativo: true,
  },
  {
    id: "openai:imagem", provedor: "openai", modelo_api: "imagem", tipo: "imagem", rotulo: "Imagem",
    preco_entrada_1m: 0, preco_saida_1m: 0, preco_cache_1m: null, preco_imagem: { baixa: 0.02, media: 0.05, alta: 0.2 },
    raciocinio: null, padrao_para: ["imagem"], ativo: true,
  },
];

const valorDaMesa = (): MesaValor => ({
  clientId: CLIENTE, clientName: "AcelerIQ", userId: "u-1", isAdmin: true, podeRecarregar: true, saldoUsd: 50,
  catalogo, catalogoCarregando: false, atualizarCusto: vi.fn(), abrirRecarga: vi.fn(), abrirChaves: vi.fn(), abrirModelos: vi.fn(),
});

function montar(filho: any, valor = valorDaMesa()) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MemoryRouter>
      <QueryClientProvider client={qc}>
        <TooltipProvider>
          <ConfirmDialogProvider>
            <MesaProvider valor={valor}>{filho}</MesaProvider>
          </ConfirmDialogProvider>
        </TooltipProvider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

const chamadasDe = (acao: string) =>
  mock.invoke.mock.calls.filter((c: any[]) => c[0] === "mesa-instagram" && c[1] && c[1].body && c[1].body.acao === acao).map((c: any[]) => c[1].body);

beforeEach(() => {
  mock.invoke.mockReset();
  mock.download.mockReset();
});

// ------------------------------------------------------------------ conhecimento: bio

describe("bio: regras em código e o veredito com o Jev", () => {
  it("conta caracteres como o Instagram (emoji conta 1) e acusa limite, hashtag e travessão", () => {
    expect(caracteres("ab😀")).toBe(3);
    const longa = sinaisDaBio("x".repeat(151));
    expect(longa.passouDoLimite).toBe(true);
    const s = sinaisDaBio("Dentista em Curitiba #dente #sorriso #clinica");
    expect(s.hashtags).toBe(3);
    expect(sinaisDaBio("").vazia).toBe(true);
    expect(sinaisDaBio("a " + String.fromCharCode(8212) + " b").temTravessao).toBe(true);
  });

  it("perguntas atômicas: Score com lista de níveis, Noul de sim ou não, e a de fidelidade só com contexto", () => {
    const sem = perguntasDaBio(false);
    const com = perguntasDaBio(true);
    expect(Object.keys(sem).sort()).toEqual(["atende_local", "chamada", "faz", "local", "nome_busca", "prova"]);
    expect(Object.keys(com)).toContain("fiel");
    for (const q of Object.values(com)) {
      if (q.type === "score") {
        expect(Array.isArray(q.criteria)).toBe(true);
        expect(q.criteria.length).toBeGreaterThanOrEqual(2);
        expect(q.criteria.length).toBeLessThanOrEqual(10);
      }
    }
  });

  it("bio boa: diz o que faz, chama, diz onde e bate com o negócio", () => {
    const v = vereditoDaBio(
      { faz: { score: 2.8 }, chamada: { noul: 0.9 }, local: { noul: 0.85 }, atende_local: { noul: 0.9 }, prova: { noul: 0.7 }, fiel: { score: 2.7 }, nome_busca: { noul: 0.8 } },
      sinaisDaBio("Clínica odontológica em Curitiba\nImplante e lente\n+2 mil sorrisos\nAgende no link"),
    );
    expect(v.boa).toBe(true);
    expect(v.pontos_fortes).toContain("diz o que o negócio faz");
    expect(v.nome_pode_melhorar).toBe(false);
  });

  it("bio fraca: não diz o que faz derruba mesmo com o resto bom; cidade só pesa para negócio local", () => {
    const fraca = vereditoDaBio({ faz: { score: 0.6 }, chamada: { noul: 0.9 }, local: { noul: 0.9 }, atende_local: { noul: 0.9 } }, sinaisDaBio("Viva o melhor de você"));
    expect(fraca.boa).toBe(false);
    expect(fraca.motivos.map((m) => m.codigo)).toContain("nao_diz");
    const online = vereditoDaBio({ faz: { score: 2.8 }, chamada: { noul: 0.9 }, local: { noul: 0.05 }, atende_local: { noul: 0.1 }, prova: { noul: 0.8 } }, sinaisDaBio("Curso online de inglês para adultos. Aula ao vivo. Matrícula no link"));
    expect(online.motivos.map((m) => m.codigo)).not.toContain("sem_local");
    expect(online.boa).toBe(true);
    const local = vereditoDaBio({ faz: { score: 2.8 }, chamada: { noul: 0.9 }, local: { noul: 0.05 }, atende_local: { noul: 0.9 }, prova: { noul: 0.8 } }, sinaisDaBio("Padaria artesanal. Pão de fermentação natural. Peça no link"));
    expect(local.motivos.map((m) => m.codigo)).toContain("sem_local");
  });

  it("sem Jev: não afirma que a bio está boa (o Jev é aviso, não trava)", () => {
    const v = vereditoDaBio(null, sinaisDaBio("Qualquer bio"));
    expect(v.sem_jev).toBe(true);
    expect(v.boa).toBe(false);
  });

  it("sugestões: no máximo 3, dentro do limite, sem repetir a atual nem travessão", () => {
    const t = String.fromCharCode(8212);
    const bios = sugestoesLimpas(
      [
        { texto: "Bio atual", por_que: "igual" },
        { texto: "x".repeat(151), por_que: "longa" },
        { texto: `Dentista ${t} Curitiba`, por_que: "ok" },
        { texto: "Dentista em Curitiba", por_que: "repetida sem travessão?" },
        { texto: "B", por_que: "" },
        { texto: "C", por_que: "" },
        { texto: "D", por_que: "" },
      ],
      "bio",
      "Bio atual",
    );
    expect(bios.length).toBe(3);
    expect(bios.every((b) => b.caracteres <= LIMITES_DO_PERFIL.bio && !TRAVESSAO.test(b.texto))).toBe(true);
    expect(bios.map((b) => b.texto)).not.toContain("Bio atual");
    const nomes = sugestoesLimpas([{ texto: "Nome muito comprido que passa de trinta letras", por_que: "" }, { texto: "Aceleriq | Marketing CWB", por_que: "" }], "nome", "");
    expect(nomes.map((n) => n.texto)).toEqual(["Aceleriq | Marketing CWB"]);
  });

  it("escolha: a atual concorre (vencer = 'a bio já está boa'); escolha fora da lista não vale", () => {
    const q = perguntasDaEscolha({ bio: "hoje", nome: "Nome" }, [{ id: "b1", texto: "nova", por_que: "", caracteres: 4 }], []);
    expect(q.bio.type).toBe("choice");
    expect(Object.keys((q.bio as any).criteria)).toEqual(["atual", "b1"]);
    expect(q.nome).toBeUndefined();
    expect(lerEscolha({ choice: "atual", confidence: 0.7, probabilities: { atual: 0.7, b1: 0.3 } }, ["atual", "b1"]).escolha).toBe("atual");
    expect(lerEscolha({ choice: "b9" }, ["atual", "b1"]).escolha).toBeNull();
  });

  it("o conhecimento cita as regras e não tem travessão", () => {
    const k = conhecimentoDoPerfil();
    expect(k).toContain("150");
    expect(k).toContain("Nome entra na busca");
    expect(k).toContain("3:4");
    expect(TRAVESSAO.test(k)).toBe(false);
  });
});

// ------------------------------------------------------------------ destaques

describe("destaques: nome curto e trava da marca", () => {
  it("nome até 15, avisa acima de 10; lista sem repetido e no máximo 7", () => {
    expect(nomeDoDestaque("Depoimentos de clientes").nome.length).toBe(15);
    expect(nomeDoDestaque("Depoimentos").corta).toBe(true);
    expect(nomeDoDestaque("Preços").corta).toBe(false);
    const l = destaquesLimpos(["Serviços", "serviços", "Preços", "A", "B", "C", "D", "E", "F"]);
    expect(l.length).toBe(7);
    expect(l[0]).toEqual({ nome: "Serviços", icone: "lista com três itens" });
  });

  it("só cor do kit entra na capa; o prompt pede ícone sem texto e sem logo", () => {
    const kit = coresDoKit([{ hex: "#0A7C66", nome: "Verde" }, { hex: "azul" }, { hex: "#ffffff" }]);
    expect(kit.map((c) => c.hex)).toEqual(["#0a7c66", "#ffffff"]);
    expect(corDoKitOuNulo("#FF0000", kit)).toBeNull();
    expect(corDoKitOuNulo("#0A7C66", kit)).toBe("#0a7c66");
    const p = promptDaCapa({ nome: "Preços", icone: "etiqueta de preço" }, { fundo: "#0a7c66", desenho: "#ffffff", traco: "linha" }, null);
    expect(p).toContain("#0a7c66");
    expect(p).toContain("#ffffff");
    expect(p).toContain("no text");
    expect(p).toContain("no logo");
  });
});

// ------------------------------------------------------------------ grade, contas, redes, caminho

const item = (id: string, data: string | null, formato = "carrossel"): ItemPlanejado => ({ id, data, formato, origem: "arte", titulo: `Post ${id}` });

describe("grade: ordem de ir ao ar e troca de datas", () => {
  it("ordem salva primeiro, o resto por data (sem data no fim)", () => {
    const itens = [item("a", "2026-10-03T12:00:00Z"), item("b", null), item("c", "2026-10-01T12:00:00Z")];
    expect(ordemDoPlano(itens, ["b"]).map((i) => i.id)).toEqual(["b", "c", "a"]);
    expect(ordemDoPlano(itens, null).map((i) => i.id)).toEqual(["c", "a", "b"]);
  });

  it("reordenar troca as datas só entre quem já tem data", () => {
    const itens = [item("a", "2026-10-01T12:00:00Z"), item("b", null), item("c", "2026-10-03T12:00:00Z")];
    const nova = mover(itens, 2, 0);
    expect(nova.map((i) => i.id)).toEqual(["c", "a", "b"]);
    expect(trocasDeData(nova)).toEqual([
      { id: "c", titulo: "Post c", de: "2026-10-03T12:00:00Z", para: "2026-10-01T12:00:00Z" },
      { id: "a", titulo: "Post a", de: "2026-10-01T12:00:00Z", para: "2026-10-03T12:00:00Z" },
    ]);
    expect(trocasDeData(itens)).toEqual([]);
  });

  it("avisa três do mesmo formato seguidos", () => {
    expect(avisosDaSequencia([item("a", null), item("b", null), item("c", null)]).length).toBe(1);
    expect(avisosDaSequencia([item("a", null), item("b", null, "foto"), item("c", null)]).length).toBe(0);
  });

  it("capa do trabalho: a última versão da primeira lâmina", () => {
    expect(capaDoTrabalho([{ ordem: 2, versao: 3, storage_path: "l2v3" }, { ordem: 1, versao: 1, storage_path: "l1v1" }, { ordem: 1, versao: 2, storage_path: "l1v2" }])).toBe("l1v2");
    expect(capaDoTrabalho(null)).toBeNull();
  });

  it("próximos posts: só os com data de agora em diante, em ordem", () => {
    const base = { formato: "carrossel", origem: "arte" as const, data_confirmada: true, imagem: null, estado: "", peca: null, publicacao: null, dia_da_peca: null, task_id: null };
    const lista = [
      { ...base, id: "1", titulo: "passado", data: "2026-09-01T12:00:00Z" },
      { ...base, id: "2", titulo: "depois", data: "2026-10-05T12:00:00Z" },
      { ...base, id: "3", titulo: "antes", data: "2026-10-02T12:00:00Z" },
      { ...base, id: "4", titulo: "sem", data: null },
    ];
    expect(proximosPosts(lista, new Date("2026-09-28T12:00:00Z")).map((p) => p.titulo)).toEqual(["antes", "depois"]);
  });
});

describe("contas, redes e o caminho do agente", () => {
  it("@ limpo de link ou arroba; a conta principal é a que tem o nome do cliente", () => {
    expect(usernameDe("https://www.instagram.com/aceleriq/")).toBe("aceleriq");
    expect(usernameDe("@SiteBolt")).toBe("sitebolt");
    expect(usernameDe("nome com espaço")).toBe("");
    const contas = [
      { id: "s", username: "sitebolt", igUserId: "1", nome: null },
      { id: "a", username: "aceleriq", igUserId: "2", nome: null },
    ];
    expect(escolherConta(contas, null, "AcelerIQ")!.id).toBe("a");
    expect(escolherConta(contas, "s", "AcelerIQ")!.id).toBe("s");
    expect(escolherConta([], null, "X")).toBeNull();
  });

  it("cada rede diz o que permite e o que não; o Instagram não edita bio nem destaques", () => {
    const ig = REDES_SOCIAIS.find((r) => r.valor === "instagram")!;
    expect(ig.naoPermite.join(" ")).toContain("Editar bio");
    expect(ig.naoPermite.join(" ")).toContain("destaques");
    for (const r of REDES_SOCIAIS) {
      expect(r.fonte.indexOf("https://")).toBe(0);
      expect(r.permite.length + r.naoPermite.length).toBeGreaterThan(0);
      expect(TRAVESSAO.test(r.permite.concat(r.naoPermite).join(" "))).toBe(false);
    }
  });

  it("o agente sempre deixa o caminho: o bloco, a área citada ou a aba", () => {
    expect(caminhoDoAgente(CLIENTE, "destaques", "")).toEqual({ rotulo: "Ir para Destaques", destino: `/mesa?client=${CLIENTE}&aba=instagram&bloco=destaques` });
    const citado = caminhoDoAgente(CLIENTE, "nenhum", "Isso é na Mesa Ads (/mesa-ads).");
    expect(citado && citado.destino.indexOf("/mesa-ads")).toBe(0);
    expect(caminhoDoAgente(CLIENTE, "nenhum", "ok")).toEqual({ rotulo: "Ir para a aba Redes", destino: `/mesa?client=${CLIENTE}&aba=instagram` });
  });

  it("mapa do painel: a aba vem depois de Contexto e o agente do Instagram mora na Mesa", () => {
    const mesa = AREAS_DO_PAINEL.find((a) => a.chave === "mesa")!;
    expect(mesa.etapas!.slice(0, 2)).toEqual(["contexto", "instagram"]);
    const ag = AGENTES_DO_PAINEL.find((a) => a.chave === "instagram")!;
    expect(ag.funcao).toBe("mesa-instagram");
    expect(blocoDoMapaDoPainel("instagram").length).toBeLessThan(5000); // 30/09: +Mesa Proposta, Identidade, Site, Contratos e Motion no mapa (antes 3600)
  });
});

// ------------------------------------------------------------------ contrato da função e do registro da aba

describe("contrato da função mesa-instagram e da aba", () => {
  const f = ler("supabase/functions/mesa-instagram/index.ts");
  const pagina = ler("src/pages/MesaDoCliente.tsx");

  it("Jev em três lugares (julgar a bio, escolher entre as sugestões e pontuar os destaques), sem laço de correção", () => {
    // Rodada 2 (28/09): +1 Jev e +1 texto na sugestão de destaques (o modelo escreve
    // destaques próprios só com "Com IA"; o Jev pontua todos numa chamada só).
    // 12/10/2026: +1 Jev e +1 texto (visão da foto e da grade) no diagnóstico do perfil.
    // 20/10/2026: +1 Jev (Choice do tipo de negócio dos ajustes do app, uma vez por conta).
    expect((f.match(/jevPerguntar\(/g) || []).length).toBe(5);
    expect(f).not.toMatch(/while\s*\(/);
    // O texto gera de uma vez: bio (3 bios e 3 nomes), conversa, destaques com IA e a visão do diagnóstico.
    expect((f.match(/chamarTexto\(/g) || []).length).toBe(4);
    expect((f.match(/chamarImagem\(/g) || []).length).toBe(1);
  });

  it("ações longas com fôlego; token só no servidor; o agente monta o mapa e grava o caminho", () => {
    // 29/09 (AG1): as ações do agente das redes (capas e bio pela conversa) também com fôlego.
    expect(f).toContain('const ACOES_LONGAS = new Set(["bio", "conversar", "gerar_capa", "sugerir_destaques", "executar_acao_agente", "perfil_diagnosticar"]);');
    expect(f).toContain('rpc("mesa_facebook_token"');
    expect(f).toContain('rpc("perfis_instagram_token"');
    expect(f).toContain('blocoDoMapaDoPainel("instagram")');
    expect(f).toContain("anexoDoCaminho(caminho)");
    expect(f).not.toContain("import.meta.main");
    expect(ler("supabase/config.toml")).toMatch(/\[functions\.mesa-instagram\]\s+verify_jwt = true/);
    expect(TRAVESSAO.test(f)).toBe(false);
  });

  it("gerar capa confere a cor no kit e recusa sem paleta (trava da marca)", () => {
    expect(f).toContain('"sem_paleta"');
    expect(f).toContain('"cor_fora_do_kit"');
    expect(f).toContain("corDoKitOuNulo(e.fundo, kit.paleta)");
  });

  it("a Mesa tem oito abas, preserva Redes depois de Contexto e Stories depois de Redes, e inclui Organização com pré-carga", () => {
    expect(pagina).toContain('{ valor: "instagram", rotulo: "Redes" }');
    expect(pagina).toContain('{ valor: "stories", rotulo: "Stories" }');
    const abas = pagina.slice(pagina.indexOf("const ABAS = ["), pagina.indexOf("] as const;"));
    const ordem = (abas.match(/valor: "([a-z]+)"/g) || []).map((x) => x.replace(/valor: "|"/g, ""));
    expect(ordem).toEqual(["contexto", "instagram", "stories", "mes", "campanhas", "estudio", "organizacao", "entrega"]);
    expect(pagina).toContain('lazyComPreCarga("mesa/stories", carregarStories)');
    expect(ler("src/lib/mesa/preCarga.ts")).toContain('stories: () => import("@/components/mesa/AbaStories")');
    expect(pagina).toContain('lazyComPreCarga("mesa/instagram", carregarInstagram)');
    expect(ler("src/lib/mesa/preCarga.ts")).toContain('instagram: () => import("@/components/mesa/AbaInstagram")');
    expect(pagina).toContain('lazyComPreCarga("mesa/organizacao", carregarOrganizacao)');
    expect(ler("src/lib/mesa/preCarga.ts")).toContain('organizacao: () => import("@/components/mesa/AbaOrganizacao")');
  });

  it("o Contexto puxa a logo da foto do perfil pela função, com a conferência do fundo", () => {
    const logos = ler("src/components/mesa/ContextoLogos.tsx");
    expect(logos).toContain('acao: "foto_do_perfil"');
    expect(logos).toContain("await conferir(blob, nome)");
    expect(logos).toContain("Usar como logo");
  });

  it("os arquivos novos da tela não têm travessão em texto", () => {
    for (const arq of [
      "src/components/mesa/AbaInstagram.tsx",
      "src/components/mesa/instagram/PreviaDoPerfil.tsx",
      "src/components/mesa/instagram/BioENome.tsx",
      "src/components/mesa/instagram/GeradorDeDestaques.tsx",
      "src/components/mesa/instagram/PlanoDaGrade.tsx",
      "src/components/mesa/instagram/MetricasDoPerfil.tsx",
      "src/components/mesa/instagram/ColunaDoCliente.tsx",
      "src/components/mesa/instagram/OutrasRedes.tsx",
      "src/components/mesa/instagram/AgenteDoInstagram.tsx",
      "src/components/mesa/instagram/PreviaDaPagina.tsx",
      "src/components/mesa/instagram/SugestaoDeDestaques.tsx",
    ]) {
      expect(TRAVESSAO.test(ler(arq)), arq).toBe(false);
    }
  });
});

// ------------------------------------------------------------------ telas

const perfil: PerfilDaAba = {
  username: "aceleriq",
  nome: "AcelerIQ",
  bio: "Marketing que não para no anúncio.",
  site: "https://aceleriq.com",
  seguidores: 1234,
  seguindo: 50,
  posts: 14,
  foto_url: "https://cdn.test/foto.jpg",
  midias: [
    { id: "m1", formato: "carrossel", imagem: "https://cdn.test/1.jpg", permalink: "https://instagram.com/p/1", data: "2026-09-20T12:00:00Z", curtidas: 10, comentarios: 1, legenda: "um" },
    { id: "m2", formato: "reel", imagem: "https://cdn.test/2.jpg", permalink: "https://instagram.com/p/2", data: "2026-09-18T12:00:00Z", curtidas: 5, comentarios: 0, legenda: "dois" },
  ],
  fonte: "conta_do_cliente",
  lido_em: "2026-09-28T12:00:00Z",
  aviso: null,
};

const planejado = (id: string, data: string | null, extra: Partial<ItemDaGradeNaAba> = {}): ItemDaGradeNaAba => ({
  id,
  titulo: `Post ${id}`,
  formato: "carrossel",
  origem: "arte",
  data,
  data_confirmada: !!data,
  imagem: { bucket: "mesa", caminho: `${CLIENTE}/estudio/${id}.png` },
  estado: "aprovado",
  peca: { id: `t-${id}`, status: "entregue", file_ids: ["f"], publicar_ao_aprovar: false },
  publicacao: null,
  dia_da_peca: null,
  task_id: null,
  ...extra,
});

describe("tela: prévia do perfil", () => {
  it("mostra @, números, nome, bio, link e a grade; na simulação o plano entra por cima", () => {
    const { rerender } = montar(<PreviaDoPerfil perfil={perfil} capas={[]} planejados={[planejado("a", "2026-10-01T12:00:00Z")]} simulando={false} />);
    expect(screen.getByText("@aceleriq")).toBeTruthy();
    expect(screen.getByText("1.234")).toBeTruthy();
    expect(screen.getByText("Marketing que não para no anúncio.")).toBeTruthy();
    expect(screen.getByText("aceleriq.com")).toBeTruthy();
    const grade = screen.getByRole("list", { name: "Grade do perfil" });
    expect(within(grade).getAllByRole("listitem").length).toBe(2);
    // 28/09 (L3, padrão visual: explicação vai para o "?"): na tela fica o estado; a explicação abre no "?".
    expect(screen.getByText("Sem destaques ainda")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Por que os destaques não aparecem" }));
    expect(screen.getByText(/A API do Instagram não entrega os destaques do perfil/)).toBeTruthy();
    rerender(
      <MemoryRouter>
        <QueryClientProvider client={new QueryClient()}>
          <MesaProvider valor={valorDaMesa()}>
            <PreviaDoPerfil perfil={perfil} capas={[]} planejados={[planejado("a", "2026-10-01T12:00:00Z")]} simulando />
          </MesaProvider>
        </QueryClientProvider>
      </MemoryRouter>,
    );
    expect(within(screen.getByRole("list", { name: "Grade do perfil" })).getAllByRole("listitem").length).toBe(3);
    expect(screen.getByText("1º")).toBeTruthy();
  });

  it("as bolinhas dos destaques aparecem: capa gerada com imagem, planejado na cor da marca", () => {
    const capa = { id: "c1", nome: "Preços", icone: "etiqueta", estilo: { fundo: "#0a7c66", desenho: "#ffffff", traco: "linha" as const }, caminho: `${CLIENTE}/instagram/destaques/c1.png` };
    montar(<PreviaDoPerfil perfil={perfil} capas={[capa]} lista={[{ nome: "Serviços", icone: "lista" }, { nome: "Preços", icone: "etiqueta" }]} corDaMarca="#0a7c66" planejados={[]} simulando={false} />);
    const fileira = screen.getByRole("list", { name: "Destaques" });
    const itens = within(fileira).getAllByRole("listitem");
    expect(itens.map((i) => i.getAttribute("data-bolinha"))).toEqual(["planejada", "capa"]);
    expect(within(fileira).getByText("Serviços")).toBeTruthy();
    expect(bolinhasDosDestaques([capa], []).map((b) => b.nome)).toEqual(["Preços"]);
  });
});

const analise = (boa: boolean): AnaliseDaBio => ({
  bio_lida: perfil.bio,
  nome_lido: perfil.nome,
  username: "aceleriq",
  veredito: {
    boa,
    nota: boa ? 0.9 : 0.4,
    motivos: boa ? [] : [{ codigo: "sem_local", texto: "Negócio local sem cidade ou bairro: perde a busca de quem está perto." }],
    pontos_fortes: boa ? ["diz o que o negócio faz", "tem chamada para ação"] : [],
    nome_pode_melhorar: !boa,
    sinais: {},
    sem_jev: false,
  },
  sugestoes: boa
    ? { bios: [], nomes: [], observacao: "" }
    : {
        bios: [
          { id: "b1", texto: "Marketing para negócio local em Curitiba", por_que: "diz a cidade", caracteres: 40 },
          { id: "b2", texto: "Tráfego, sites e vídeos em Curitiba", por_que: "mais direto", caracteres: 36 },
        ],
        nomes: [{ id: "n1", texto: "AcelerIQ | Marketing CWB", por_que: "palavra da busca", caracteres: 24 }],
        observacao: "",
      },
  escolha: boa ? { bio: null, nome: null } : { bio: { escolha: "b2", confianca: 0.6, probabilidades: { atual: 0.1, b1: 0.3, b2: 0.6 } }, nome: { escolha: "n1", confianca: 0.7, probabilidades: { atual: 0.3, n1: 0.7 } } },
  modelo_id: "openai:texto",
  gerado_em: "2026-09-28T12:00:00Z",
});

describe("tela: bio e nome", () => {
  it("bio boa: diz que segue com ela e não mostra sugestões", () => {
    montar(<BioENome perfil={perfil} analise={analise(true)} onAnalise={vi.fn()} />);
    expect(screen.getByText("A bio já está boa, sigo com ela.")).toBeTruthy();
    expect(screen.getByText(/diz o que o negócio faz, tem chamada para ação/)).toBeTruthy();
    expect(screen.queryByText("Bio: antes e depois")).toBeNull();
  });

  it("bio que precisa mudar: motivos, antes e depois com a escolha do Jev, e Copiar", async () => {
    const escrever = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText: escrever }, configurable: true });
    montar(<BioENome perfil={perfil} analise={analise(false)} onAnalise={vi.fn()} />);
    expect(screen.getByText("A bio precisa mudar")).toBeTruthy();
    expect(screen.getByText(/sem cidade ou bairro/)).toBeTruthy();
    expect(screen.getByText("Escolha do Jev 60%")).toBeTruthy();
    // O "Depois" abre com a escolha do Jev (b2).
    const depois = screen.getAllByText("Tráfego, sites e vídeos em Curitiba");
    expect(depois.length).toBe(2);
    fireEvent.click(screen.getByRole("button", { name: "Copiar bio" }));
    await waitFor(() => expect(escrever).toHaveBeenCalledWith("Tráfego, sites e vídeos em Curitiba"));
    // Escolher outra sugestão muda o "Depois".
    fireEvent.click(screen.getByRole("button", { name: /Marketing para negócio local em Curitiba/ }));
    expect(screen.getAllByText("Marketing para negócio local em Curitiba").length).toBe(2);
    expect(screen.getByText("AcelerIQ | Marketing CWB", { selector: "p" })).toBeTruthy();
  });

  it("analisar chama a função com o modelo escolhido", async () => {
    mock.invoke.mockResolvedValue({ data: { analise: analise(true), custo_usd: 0.001 }, error: null });
    const aoAnalisar = vi.fn();
    montar(<BioENome perfil={perfil} analise={null} onAnalise={aoAnalisar} />);
    fireEvent.click(screen.getByRole("button", { name: /Analisar a bio/ }));
    await waitFor(() => expect(aoAnalisar).toHaveBeenCalled());
    expect(chamadasDe("bio")[0]).toMatchObject({ client_id: CLIENTE, modelo_id: "openai:texto", forcar: false });
  });
});

describe("tela: gerador de destaques", () => {
  const paleta = [{ hex: "#0a7c66", nome: "Verde" }, { hex: "#ffffff", nome: "Branco" }];

  it("sem paleta no kit: não gera e leva ao Contexto", () => {
    montar(<GeradorDeDestaques contaId={null} paleta={[]} logo={null} capas={[]} lista={[{ nome: "Preços", icone: "etiqueta" }]} onLista={vi.fn()} onNovaCapa={vi.fn()} onArquivada={vi.fn()} onPedirAoAgente={vi.fn()} nomeDoCliente="AcelerIQ" />);
    expect(screen.getByText(/ainda não tem cores no kit/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Definir a paleta em Contexto" }).getAttribute("href")).toContain("aba=contexto");
    expect(screen.queryByRole("button", { name: /Gerar/ })).toBeNull();
  });

  it("um clique gera as que faltam, uma por vez, com as cores do kit", async () => {
    mock.invoke.mockImplementation(async (_f: string, { body }: any) => ({
      data: { destaque: { id: `id-${body.nome}`, nome: body.nome, icone: body.icone, estilo: body.estilo, caminho: `c/${body.nome}.png` }, custo_usd: 0.02 },
      error: null,
    }));
    const novas: string[] = [];
    montar(
      <GeradorDeDestaques
        contaId="conta-1"
        paleta={paleta}
        logo={null}
        capas={[{ id: "ja", nome: "Sobre", icone: "casa", estilo: { fundo: "#0a7c66", desenho: "#ffffff", traco: "linha" }, caminho: "c/sobre.png" }]}
        lista={[{ nome: "Preços", icone: "etiqueta" }, { nome: "Sobre", icone: "casa" }, { nome: "Onde fica", icone: "mapa" }]}
        onLista={vi.fn()}
        onNovaCapa={(c) => novas.push(c.nome)}
        onArquivada={vi.fn()}
        onPedirAoAgente={vi.fn()}
        nomeDoCliente="AcelerIQ"
      />,
    );
    const botaoGerar = screen.getByRole("button", { name: /Gerar 2 capas/ });
    expect(botaoGerar.textContent).toContain("US$");
    await act(async () => {
      fireEvent.click(botaoGerar);
    });
    await waitFor(() => expect(novas).toEqual(["Preços", "Onde fica"]));
    const pedidos = chamadasDe("gerar_capa");
    expect(pedidos.map((p) => p.nome)).toEqual(["Preços", "Onde fica"]);
    expect(pedidos[0]).toMatchObject({ conta_id: "conta-1", modelo_id: "openai:imagem", qualidade: "baixa", estilo: { fundo: "#0a7c66", desenho: "#ffffff", traco: "linha" } });
  });

  it("avisa nome que corta (mais de 10 letras) e aceita sugestões típicas", () => {
    const aoMudar = vi.fn();
    montar(<GeradorDeDestaques contaId={null} paleta={paleta} logo={null} capas={[]} lista={[{ nome: "Depoimentos", icone: "balão" }]} onLista={aoMudar} onNovaCapa={vi.fn()} onArquivada={vi.fn()} onPedirAoAgente={vi.fn()} nomeDoCliente="AcelerIQ" />);
    expect(screen.getByText("11/10")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "+ Preços" }));
    expect(aoMudar).toHaveBeenCalledWith([{ nome: "Depoimentos", icone: "balão" }, { nome: "Preços", icone: "etiqueta de preço" }]);
  });
});

/** A grade e o simulador com o planejamento de verdade (o mesmo hook da aba). */
function GradeDeTeste({ itens, onPlano }: { itens: ItemDaGradeNaAba[]; onPlano?: (p: Planejamento) => void }) {
  const plano = usePlanejamento({ clientId: CLIENTE, escopo: `${CLIENTE}:-`, itens, onMudou: vi.fn() });
  if (onPlano) onPlano(plano);
  return <PlanoDaGrade plano={plano} podePublicar onVerNaPrevia={vi.fn()} onMudou={vi.fn()} />;
}

describe("tela: grade e simulador (rodada 3, rascunho de datas)", () => {
  beforeEach(() => {
    try {
      window.localStorage.clear();
    } catch {
      /* sem armazenamento */
    }
  });

  it("setas trocam a ordem pelas datas, mostram o antes e depois e o Confirmar agenda pelo Publicar em", async () => {
    mock.invoke.mockResolvedValue({ data: { ok: true }, error: null });
    const itens = [planejado("a", "2026-10-01T14:30:00.000Z"), planejado("b", "2026-10-03T14:30:00.000Z")];
    montar(<GradeDeTeste itens={itens} />);
    expect(screen.getByText(/Nenhuma data para confirmar/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Pôr Post a depois" }));
    expect(await screen.findByText("Antes e depois")).toBeTruthy();
    const ordem = within(screen.getByRole("list", { name: "Posts na ordem de ir ao ar" })).getAllByRole("listitem").map((li) => li.getAttribute("data-item-da-grade"));
    expect(ordem).toEqual(["b", "a"]);
    fireEvent.click(screen.getByRole("button", { name: /Confirmar 2 datas/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Confirmar" }));
    await waitFor(() => expect(mock.invoke.mock.calls.filter((c: any[]) => c[0] === "estudio-arte" && c[1].body.acao === "publicacao_confirmar").length).toBe(2));
    const pedidos = mock.invoke.mock.calls.filter((c: any[]) => c[0] === "estudio-arte").map((c: any[]) => c[1].body);
    expect(pedidos.map((p: any) => [p.trabalho_id, p.publicar_em])).toEqual([
      ["t-b", "2026-10-01T14:30:00.000Z"],
      ["t-a", "2026-10-03T14:30:00.000Z"],
    ]);
  });

  it("agendado na Meta e publicado ficam travados com o motivo", () => {
    const itens = [
      planejado("a", "2026-10-01T14:30:00.000Z", { publicacao: { status: "scheduled", scheduled_at: "2026-10-01T14:30:00.000Z" } }),
      planejado("b", "2026-10-03T14:30:00.000Z"),
    ];
    montar(<GradeDeTeste itens={itens} />);
    expect((screen.getByRole("button", { name: "Pôr Post a depois" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByLabelText(/Já agendado na Meta/)).toBeTruthy();
    expect(screen.getAllByText("Agendado").length).toBeGreaterThan(0);
  });

  it("tirar da simulação é um clique e a troca automática intercala os formatos", async () => {
    let plano: Planejamento | null = null;
    const itens = [
      planejado("a", "2026-10-01T14:30:00.000Z"),
      planejado("b", "2026-10-03T14:30:00.000Z"),
      planejado("c", null, { formato: "foto", origem: "foto" }),
    ];
    montar(<GradeDeTeste itens={itens} onPlano={(p) => (plano = p)} />);
    expect(screen.getByText(/3 de 3 na simulação/)).toBeTruthy();
    fireEvent.click(screen.getByRole("checkbox", { name: "Post c entra na simulação" }));
    expect(screen.getByText(/2 de 3 na simulação/)).toBeTruthy();
    fireEvent.click(screen.getByRole("checkbox", { name: "Post c entra na simulação" }));
    fireEvent.click(screen.getByRole("button", { name: /Trocar datas automaticamente/ }));
    await waitFor(() => expect(plano && plano.mudancas.length).toBeGreaterThan(0));
    const formatos = (plano as unknown as Planejamento).naSimulacao.map((i) => i.formato);
    for (let k = 1; k < formatos.length; k++) expect(formatos[k] === formatos[k - 1] && formatos[k] === formatos[k + 1]).toBe(false);
  });

  it("sem posts prontos: explica de onde eles vêm", () => {
    montar(<GradeDeTeste itens={[]} />);
    // 28/09 (L3, padrão visual: explicação vai para o "?"): na tela fica o estado; de onde vêm abre no "?".
    expect(screen.getByText("Nenhum post pronto para ir ao ar")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "O que aparece aqui" }));
    expect(screen.getByText(/Agenda, do Estúdio e os posts de fotos da Mesa Foto/)).toBeTruthy();
  });
});

describe("calendário da grade (regras em código)", () => {
  const base = (id: string, data: string | null, formato = "carrossel", extra: Record<string, unknown> = {}) => ({ id, titulo: id, formato, origem: "arte", data, peca: { id: `t-${id}` }, publicacao: null, ...extra });

  it("travado só o agendado na Meta ou publicado; sem peça move mas não agenda", () => {
    expect(travaDoItem(base("a", null, "x", { publicacao: { status: "published" } }))).toMatch(/publicado/);
    expect(travaDoItem(base("a", null, "x", { peca: { entrega_status: "agendado" } }))).toMatch(/agendado/);
    expect(travaDoItem(base("a", null))).toBeNull();
    expect(semAgendamento({ ...base("s", null), origem: "simulado", peca: null })).toMatch(/simulação/);
    expect(semAgendamento({ ...base("g", null), origem: "agenda", peca: null })).toMatch(/Agenda/);
  });

  it("mover para o dia mantém a hora no fuso de São Paulo; a troca automática pula o dia travado", () => {
    const r = moverParaDia(base("a", "2026-10-01T14:30:00.000Z"), "2026-10-07", {}, "11:30");
    expect(r.a).toBe("2026-10-07T14:30:00.000Z");
    const itens = [
      base("t", "2026-10-02T14:30:00.000Z", "estatico", { publicacao: { status: "scheduled" } }),
      base("a", "2026-10-01T14:30:00.000Z", "carrossel"),
      base("b", "2026-10-02T15:30:00.000Z", "carrossel"),
      base("c", null, "foto"),
    ];
    const novo = distribuirAutomatico(itens, {}, { inicio: "2026-09-29T14:30:00.000Z", horaDoFormato: () => "11:30", agora: new Date("2026-09-28T12:00:00Z") });
    const dias = Object.keys(novo).map((k) => noFuso(novo[k]).dia);
    expect(dias.indexOf("2026-10-02")).toBe(-1);
    expect(Object.keys(novo).every((k) => noFuso(novo[k]).hora === "11:30")).toBe(true);
    expect(mudancasDoRascunho(itens, novo).every((m) => m.id !== "t")).toBe(true);
  });

  it("ordem por data e troca na ordem: sem data no fim, no mesmo ritmo", () => {
    const itens = [base("a", "2026-10-01T14:30:00.000Z"), base("b", "2026-10-03T14:30:00.000Z"), base("c", null)];
    expect(ordemPorData(itens, {}).map((i) => i.id)).toEqual(["a", "b", "c"]);
    const r = moverNaOrdem(itens, 2, 0, {}, "2026-09-29T14:30:00.000Z");
    expect(ordemPorData(itens, r).map((i) => i.id)).toEqual(["c", "a", "b"]);
    expect(r.b).toBe("2026-10-05T14:30:00.000Z");
  });
});

describe("marcas: Acerbi e CME nunca se misturam", () => {
  const marcas = [
    { id: "m-acerbi", project_id: "p-acerbi", principal: true, nome: "Acerbi" },
    { id: "m-cme", project_id: "p-cme", principal: false, nome: "CME" },
  ];
  const contas = [{ id: "ig-acerbi" }, { id: "ig-cme" }, { id: "fb-acerbi" }, { id: "fb-cme" }, { id: "solta" }];
  const ligacoes = [
    { external_account_id: "ig-acerbi", project_id: "p-acerbi" },
    { external_account_id: "ig-cme", project_id: "p-cme" },
    { external_account_id: "fb-acerbi", project_id: "p-acerbi" },
    { external_account_id: "fb-cme", project_id: "p-cme" },
  ];

  it("cada marca vê só as contas e páginas dela; a principal fica com as soltas", () => {
    expect(contasDaMarca(contas, ligacoes, marcas[0], marcas).map((c) => c.id)).toEqual(["ig-acerbi", "fb-acerbi", "solta"]);
    expect(contasDaMarca(contas, ligacoes, marcas[1], marcas).map((c) => c.id)).toEqual(["ig-cme", "fb-cme"]);
    expect(contasDaMarca(contas, ligacoes, null, []).length).toBe(5);
    expect(marcaDaConta("ig-cme", ligacoes, marcas)!.id).toBe("m-cme");
  });

  it("o servidor recusa conta de outra marca e filtra grade, kit e contexto pela marca", () => {
    const f = ler("supabase/functions/mesa-instagram/index.ts");
    expect(f).toContain('"conta_de_outra_marca"');
    expect(f).toContain("contasDaMarca(todasAsContas, ligacoes, marca, marcas)");
    expect(f).toContain("gradePlanejada(c.clientId, c.marca, c.marcas)");
    expect(f).toContain("kitDoCliente(c.clientId, c.marca)");
    expect(f).toContain("lerContextoDaMarca(servico(), clientId, marca)");
    // A @ repetida sem id vira apelido da conta que ficou (a ligação dela vale para a conta).
    expect(f).toContain("apelidos[l.id] = porUsuario[u].id;");
  });

  it("a tela manda a marca em todo pedido e separa o cache por marca", async () => {
    const { definirMarcaAtual, limparMarcaAtual } = await import("@/lib/mesa/marcas");
    const dono = {};
    definirMarcaAtual(CLIENTE, { id: "m-cme", principal: false }, dono);
    mock.invoke.mockResolvedValue({ data: { ok: true }, error: null });
    await chamarInstagram("painel", CLIENTE, { conta_id: "ig-cme" });
    expect(chamadasDe("painel")[0]).toMatchObject({ marca_id: "m-cme", conta_id: "ig-cme" });
    expect(chaveDoPainel(CLIENTE, "ig-cme", marcaDaAba(CLIENTE))).toEqual(["mesa", "instagram", CLIENTE, "m-cme", "ig-cme"]);
    limparMarcaAtual(dono);
    expect(marcaDaAba(CLIENTE)).toBe("-");
  });
});

describe("destaques da marca (rodada 3)", () => {
  it("as propostas próprias vêm primeiro; os típicos só completam; nomes de outros clientes saem", () => {
    const proprios = propostasDaMarca([
      { nome: "Seu grau", icone: "armação de óculos", para: "exame e lentes", etapa: 1, conceito: "armação em linha na cor da marca" },
      { nome: "Serviços", icone: "x", etapa: 1 },
      { nome: "Outubro Rosa", icone: "laço", etapa: 3 },
      { nome: "Quem usa", icone: "rosto sorrindo", etapa: 2 },
      { nome: "Na Rua XV", icone: "fachada", etapa: 5 },
    ]);
    expect(proprios.map((p) => p.nome)).toEqual(["Seu grau", "Outubro Rosa", "Quem usa", "Na Rua XV"]);
    expect(proprios[0].conceito).toContain("armação");
    const respostas: Record<string, { score: number }> = {};
    proprios.concat(CANDIDATOS_A_DESTAQUE).forEach((_, i) => (respostas[`d${i}`] = { score: i < proprios.length ? 2.6 : 2.9 }));
    const escolhidos = escolherDestaquesDaMarca(proprios, CANDIDATOS_A_DESTAQUE, respostas as any);
    expect(escolhidos.map((d) => d.nome)).toEqual(["Seu grau", "Quem usa", "Outubro Rosa", "Na Rua XV"]);
    expect(semNomesDeOutros(proprios, ["Seu grau", "Contato"]).map((p) => p.nome)).toEqual(proprios.map((p) => p.nome));
    expect(semNomesDeOutros(proprios.concat([{ nome: "Mais um", icone: "x", para: "", etapa: 3 as const }]), ["seu grau"]).map((p) => p.nome)).not.toContain("Seu grau");
  });

  it("o pedido ao modelo usa campanhas, posts que funcionaram, kit e a lista EVITE; a capa leva o conceito", () => {
    const f = ler("supabase/functions/mesa-instagram/index.ts");
    expect(f).toContain("CAMPANHAS ATIVAS");
    expect(f).toContain("POSTS QUE MAIS FUNCIONARAM");
    expect(f).toContain("EVITE (já usados em outros clientes)");
    expect(promptDaCapa({ nome: "Seu grau", icone: "armação", conceito: "armação de óculos em linha" }, { fundo: "#0a7c66", desenho: "#ffffff", traco: "linha" }, null)).toContain("armação de óculos em linha");
  });

  it("estilo tipográfico só com a fonte da marca (nunca outra)", () => {
    expect(escolherFonteDaMarca([{ id: "1", nome: "Outra", papel: "texto", storage_path: "a", marca_id: "m-acerbi" }, { id: "2", nome: "Da CME", papel: "titulo", storage_path: "b", marca_id: "m-cme" }], { id: "m-cme", principal: false })!.nome).toBe("Da CME");
    expect(escolherFonteDaMarca([], null)).toBeNull();
  });
});

describe("tela: outras redes", () => {
  it("TikTok diz o que falta (app aprovado) e guarda o @ à mão", async () => {
    mock.invoke.mockResolvedValue({ data: { rede: { id: "r1", rede: "tiktok", endereco: "@cliente" } }, error: null });
    const aoMudar = vi.fn();
    montar(<OutrasRedes rede="tiktok" painel={normalizarPainel({ redes: { adicionadas: [], conectadas: [] } })} onMudou={aoMudar} />);
    expect(screen.getByText(/exige app aprovado no TikTok/)).toBeTruthy();
    fireEvent.change(screen.getByRole("textbox", { name: /@ ou link da conta de TikTok/ }), { target: { value: " @cliente " } });
    fireEvent.click(screen.getByRole("button", { name: /Adicionar/ }));
    await waitFor(() => expect(aoMudar).toHaveBeenCalled());
    expect(chamadasDe("adicionar_rede")[0]).toMatchObject({ rede: "tiktok", endereco: "@cliente" });
  });
});

function painelFalso() {
  return {
    contas: [{ id: "a", username: "aceleriq", conectada: true }, { id: "s", username: "sitebolt", conectada: true }],
    paginas: [{ id: "fb1", nome: "AcelerIQ Página", conectada: true }],
    conta_id: "a",
    perfil,
    grade: { itens: [planejado("x", "2099-10-01T12:00:00Z")], ordem: [] },
    bio_analise: null,
    kit: { paleta: [{ hex: "#0a7c66" }], estilo: null, logo: null },
    resumo: { nome: "AcelerIQ", negocio: "Agência de marketing para negócio local", publico: "", oferta: "", tom_de_voz: "", diferenciais: [] },
    capas: [],
    redes: { adicionadas: [], conectadas: [{ rede: "instagram", endereco: "@aceleriq" }] },
    mensagens: [],
    sql_pendente: false,
    aviso_sql: null,
  };
}

describe("tela: a aba inteira", () => {
  it("abre o post editorial com a data e a legenda do rascunho na Simulação", async () => {
    const { default: AbaInstagram } = await import("@/components/mesa/AbaInstagram");
    const legenda = "Foto de exemplo \u2014 crédito\n\nFonte: https://example.test/foto\nLicença: https://creativecommons.org/licenses/by-sa/3.0/\n\n#postdeteste";
    const rascunho = projetarRascunho(
      { titulo: "Foto de exemplo", legenda: "Legenda anterior", data: null, data_confirmada: false },
      {
        rascunho_legenda: legenda,
        rascunho_planejado_em: "2026-12-16T14:00:00Z",
        rascunho_versao: 1,
        rascunho_post_versao: 1,
      },
      {
        production_status: "ready",
        version: 1,
        arquivo: { visibility: "internal", agency_approval_status: "not_requested", approval_status: "none" },
        publicacoes: [],
      },
    );
    const item = {
      ...planejado("rascunho", null, { origem: "agenda", peca: null, estado: "ready" }),
      ...rascunho,
    };
    const painel = painelFalso();
    painel.grade.itens = [item];
    mock.invoke.mockImplementation(async (_funcao: string, { body }) =>
      body.acao === "painel" ? { data: painel, error: null } : { data: { destaques: [] }, error: null },
    );

    montar(<AbaInstagram />, { ...valorDaMesa(), clientId: "ce8704aa-c54b-4142-8cf5-048a8f714523" });
    const modo = await screen.findByRole("tablist", { name: "Como ver o perfil" });
    fireEvent.click(within(modo).getByRole("tab", { name: /^Simulação/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Abrir Foto de exemplo" }));

    const modal = screen.getByRole("dialog");
    expect(within(modal).getByText("Simulação: 16/12 11:00")).toBeTruthy();
    expect(within(modal).getByText((_, node) => node?.textContent === legenda, { selector: "p" })).toBeTruthy();
    expect(await within(modal).findAllByRole("img", { name: "Lâmina 1 de Foto de exemplo" })).toHaveLength(1);
    expect(within(modal).queryByRole("button", { name: "Publicar em" })).toBeNull();
    expect(semAgendamento({ ...item, peca: { id: "trabalho-interno" } })).toBe("A data deste rascunho é só para a simulação.");
  });

  it("lê o painel uma vez, mostra os blocos e a coluna do cliente, e abre o bloco do caminho (?bloco=)", async () => {
    const { default: AbaInstagram } = await import("@/components/mesa/AbaInstagram");
    mock.invoke.mockImplementation(async (_f: string, { body }: any) => {
      if (body.acao === "painel") return { data: painelFalso(), error: null };
      if (body.acao === "sugerir_destaques") {
        return {
          data: {
            destaques: [
              { nome: "Serviços", icone: "lista", para: "", etapa: 1, nota: 2.9 },
              { nome: "Resultados", icone: "gráfico", para: "", etapa: 2, nota: 2.7 },
              { nome: "Dúvidas", icone: "interrogação", para: "", etapa: 4, nota: 2.1 },
              { nome: "Contato", icone: "balão", para: "", etapa: 5, nota: 2 },
            ],
            custo_usd: 0.0002,
            com_ia: false,
            sem_jev: false,
          },
          error: null,
        };
      }
      return { data: { ok: true }, error: null };
    });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <MemoryRouter initialEntries={[`/mesa?client=${CLIENTE}&aba=instagram&bloco=destaques`]}>
        <QueryClientProvider client={qc}>
          <TooltipProvider>
            <ConfirmDialogProvider>
              <MesaProvider valor={valorDaMesa()}>
                <AbaInstagram />
              </MesaProvider>
            </ConfirmDialogProvider>
          </TooltipProvider>
        </QueryClientProvider>
      </MemoryRouter>,
    );
    // O bloco do caminho abre a ferramenta: o gerador de destaques aparece.
    // 28/09 (L3, padrão visual): a explicação do gerador mora no "?"; o botão dele prova que o gerador abriu.
    expect(await screen.findByRole("button", { name: "Como subir os destaques" })).toBeTruthy();
    expect(chamadasDe("painel").length).toBe(1);
    expect(chamadasDe("painel")[0]).toMatchObject({ client_id: CLIENTE });
    // Contas no topo: as duas do Instagram e a página do Facebook; a principal aberta.
    expect(screen.getByRole("tab", { name: "Instagram @aceleriq" }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByRole("tab", { name: "Instagram @sitebolt" })).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Facebook AcelerIQ Página" })).toBeTruthy();
    // Publicado e Simulação no topo da prévia, com a leitura e o atualizar.
    expect(screen.getByRole("button", { name: "Ler de novo agora" })).toBeTruthy();
    expect(screen.getByText(/lido às/)).toBeTruthy();
    // Sem lista e sem capas, a sugestão de destaques já vem (Jev) e vira bolinha na prévia.
    await waitFor(() => expect(chamadasDe("sugerir_destaques").length).toBe(1));
    expect(chamadasDe("sugerir_destaques")[0]).toMatchObject({ com_ia: false, conta_id: "a" });
    await waitFor(() => expect(within(screen.getByRole("list", { name: "Destaques" })).getAllByRole("listitem").length).toBe(4));
    // Resumo abre ali dentro, sem sair da aba.
    fireEvent.click(screen.getByRole("button", { name: "Resumo" }));
    expect(await screen.findByText("Agência de marketing para negócio local")).toBeTruthy();
    expect(screen.getByRole("link", { name: /Contexto completo/ })).toBeTruthy();
  });

  it("a página do Facebook abre na mesma aba, com o que a API permite", async () => {
    const { default: AbaInstagram } = await import("@/components/mesa/AbaInstagram");
    mock.invoke.mockImplementation(async (_f: string, { body }: any) => {
      if (body.acao === "painel") return { data: painelFalso(), error: null };
      if (body.acao === "pagina") {
        return {
          data: { pagina_id: "fb1", pagina: { id: "222", nome: "AcelerIQ Página", categoria: "Agência de marketing", sobre: "Marketing para negócio local.", site: "https://aceleriq.com", link: "https://facebook.com/aceleriq", seguidores: 320, curtidas: 300, foto_url: null, capa_url: null, posts: [{ id: "p1", texto: "Post da página", imagem: null, data: "2026-09-20T12:00:00Z", link: "https://facebook.com/p1" }], lido_em: "2026-09-28T12:00:00Z", aviso: null } },
          error: null,
        };
      }
      return { data: { destaques: [], custo_usd: 0 }, error: null };
    });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <MemoryRouter initialEntries={[`/mesa?client=${CLIENTE}&aba=instagram`]}>
        <QueryClientProvider client={qc}>
          <TooltipProvider>
            <ConfirmDialogProvider>
              <MesaProvider valor={valorDaMesa()}>
                <AbaInstagram />
              </MesaProvider>
            </ConfirmDialogProvider>
          </TooltipProvider>
        </QueryClientProvider>
      </MemoryRouter>,
    );
    fireEvent.click(await screen.findByRole("tab", { name: "Facebook AcelerIQ Página" }));
    expect(await screen.findByText("Marketing para negócio local.")).toBeTruthy();
    expect(screen.getByText("Post da página")).toBeTruthy();
    expect(screen.getByText(/320 seguidores/)).toBeTruthy();
    expect(chamadasDe("pagina")[0]).toMatchObject({ pagina_id: "fb1" });
    expect(screen.getByText(/O que dá para fazer hoje/)).toBeTruthy();
  });
});

describe("rodada 2: regras em código", () => {
  it("destaques: o Jev escolhe de 4 a 6, na ordem da visita; sem Jev, a ordem padrão", () => {
    const pool = poolDeDestaques([{ nome: "Cases", icone: "troféu", para: "clientes atendidos", etapa: 2 }, { nome: "Serviços", icone: "x", etapa: 1 }]);
    expect(pool.length).toBe(CANDIDATOS_A_DESTAQUE.length + 1);
    const q = perguntasDosDestaques(pool);
    expect(Object.keys(q).length).toBe(pool.length);
    expect((q.d0 as any).criteria.length).toBe(4);
    const respostas: Record<string, { score: number }> = {};
    pool.forEach((c, i) => (respostas[`d${i}`] = { score: ["Onde fica", "Serviços", "Cases", "Dúvidas", "Preços"].indexOf(c.nome) >= 0 ? 2.8 : 0.5 }));
    const escolhidos = escolherDestaques(pool, respostas);
    expect(escolhidos.map((d) => d.nome)).toEqual(["Serviços", "Cases", "Preços", "Dúvidas", "Onde fica"]);
    expect(escolherDestaques(pool, null).map((d) => d.nome)).toEqual(["Serviços", "Sobre", "Clientes", "Preços", "Dúvidas", "Onde fica"]);
    // Poucos acima da nota mínima: completa até 4 pelos melhores.
    const fracos: Record<string, { score: number }> = {};
    pool.forEach((_, i) => (fracos[`d${i}`] = { score: i === 0 ? 2 : 1 }));
    expect(escolherDestaques(pool, fracos).length).toBe(MIN_DESTAQUES_SUGERIDOS);
  });

  it("simulação: só a data muda; datas trocam na ordem e quem não tem data ganha no mesmo ritmo", () => {
    const itens: ItemPlanejado[] = [
      { id: "c", data: "2026-10-05T14:30:00.000Z", formato: "carrossel", origem: "arte", titulo: "C" },
      { id: "a", data: "2026-10-01T14:30:00.000Z", formato: "estatico", origem: "arte", titulo: "A" },
      { id: "n", data: null, formato: "foto", origem: "foto", titulo: "N" },
    ];
    const datas = datasDaSimulacao(itens, "2026-09-29T14:30:00.000Z");
    expect(datas).toEqual([
      { id: "c", data: "2026-10-01T14:30:00.000Z" },
      { id: "a", data: "2026-10-05T14:30:00.000Z" },
      { id: "n", data: "2026-10-09T14:30:00.000Z" },
    ]);
    expect(mudancasDaSimulacao(itens, "2026-09-29T14:30:00.000Z").map((m) => [m.id, m.de === null])).toEqual([["c", false], ["a", false], ["n", true]]);
    // Ninguém com data: começa no início, de 2 em 2 dias.
    expect(datasDaSimulacao([{ ...itens[2] }, { ...itens[2], id: "m" }], "2026-09-29T14:30:00.000Z").map((d) => d.data)).toEqual(["2026-09-29T14:30:00.000Z", "2026-10-01T14:30:00.000Z"]);
  });

  it("página do Facebook: campos da API viram a prévia, sem travessão", () => {
    const t = String.fromCharCode(8212);
    const p = paginaDaApi(
      { id: "1", name: `Aceleriq ${t} Marketing`, category: "Agência", about: "Sobre", followers_count: 10, fan_count: 9, picture: { data: { url: "https://f/p.jpg" } }, cover: { source: "https://f/c.jpg" } },
      { data: [{ id: "p1", message: "Oi", created_time: "2026-09-01T00:00:00+0000", full_picture: "https://f/i.jpg", permalink_url: "https://f/p1" }] },
    );
    expect(p.nome).toBe("Aceleriq , Marketing");
    expect(p.seguidores).toBe(10);
    expect(p.foto_url).toBe("https://f/p.jpg");
    expect(p.capa_url).toBe("https://f/c.jpg");
    expect(p.posts[0]).toMatchObject({ id: "p1", texto: "Oi", imagem: "https://f/i.jpg" });
  });

  it("agenda do painel, linha das métricas e o alvo do topo", () => {
    const set26 = semanasDoMes(2026, 8);
    expect(set26[0][0]).toBeNull();
    expect(set26[0][1]).toBe("2026-09-01");
    expect(set26.every((s) => s.length === 7)).toBe(true);
    expect(pontosDaLinha([1, 2, 3], 100, 10)).toBe("0,10 50,5 100,0");
    expect(pontosDaLinha([5], 100, 10)).toBe("");
    expect(lerAlvo("fb:abc")).toEqual({ tipo: "facebook", id: "abc" });
    expect(lerAlvo("rede:tiktok")).toEqual({ tipo: "rede", rede: "tiktok" });
    expect(lerAlvo("rede:orkut")).toEqual({ tipo: "instagram", id: null });
    expect(lerAlvo("ig:x")).toEqual({ tipo: "instagram", id: "x" });
  });

  it("prévia em tempo real: relê a cada 3 minutos com a aba visível e ao voltar para a janela", () => {
    const api = ler("src/components/mesa/instagram/instagramApi.ts");
    expect(api).toContain("export const RELER_PERFIL_MS = 3 * 60_000;");
    expect(api).toContain("refetchInterval: RELER_PERFIL_MS,");
    expect(api).toContain("refetchIntervalInBackground: false,");
    expect(api).toContain("refetchOnWindowFocus: true,");
    const aba = ler("src/components/mesa/AbaInstagram.tsx");
    expect(aba).toContain('principalRolavel={false}');
    expect(aba).toContain("<RegiaoRolavel");
  });
});

describe("fluidez (rodada 3): trocar de conta não pisca", () => {
  it("troca de conta mantém a tela até a nova chegar, sem esqueleto, e conta os commits", async () => {
    const { Profiler } = await import("react");
    const { default: AbaInstagram } = await import("@/components/mesa/AbaInstagram");
    try {
      window.localStorage.clear();
    } catch {
      /* sem armazenamento */
    }
    let soltar: (() => void) | null = null;
    mock.invoke.mockImplementation(async (_f: string, { body }: any) => {
      if (body.acao === "painel") {
        if (body.conta_id === "s") {
          await new Promise<void>((ok) => (soltar = ok));
          return { data: { ...painelFalso(), conta_id: "s", perfil: { ...perfil, username: "sitebolt", bio: "Sites que vendem." } }, error: null };
        }
        return { data: painelFalso(), error: null };
      }
      return { data: { destaques: [], custo_usd: 0 }, error: null };
    });
    let commits = 0;
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <MemoryRouter initialEntries={[`/mesa?client=${CLIENTE}&aba=instagram`]}>
        <QueryClientProvider client={qc}>
          <TooltipProvider>
            <ConfirmDialogProvider>
              <MesaProvider valor={valorDaMesa()}>
                <Profiler id="aba" onRender={() => (commits += 1)}>
                  <AbaInstagram />
                </Profiler>
              </MesaProvider>
            </ConfirmDialogProvider>
          </TooltipProvider>
        </QueryClientProvider>
      </MemoryRouter>,
    );
    expect((await screen.findAllByText("Marketing que não para no anúncio.")).length).toBeGreaterThan(0);
    const antes = commits;
    const t0 = Date.now();
    fireEvent.click(screen.getByRole("tab", { name: "Instagram @sitebolt" }));
    // Enquanto a outra conta chega: nada de esqueleto, a prévia anterior segue na tela.
    expect(screen.queryByLabelText("Lendo as redes do cliente")).toBeNull();
    expect(document.querySelector("[data-bio-atual]")!.textContent).toBe("Marketing que não para no anúncio.");
    await waitFor(() => expect(soltar).not.toBeNull());
    await act(async () => {
      (soltar as unknown as () => void)();
    });
    await waitFor(() => expect(document.querySelector("[data-bio-atual]")!.textContent).toBe("Sites que vendem."));
    expect(screen.queryByLabelText("Lendo as redes do cliente")).toBeNull();
    const trocou = commits - antes;
    console.log(`[fluidez] troca de conta: ${trocou} commits, ${Date.now() - t0} ms no teste`);
    expect(trocou).toBeLessThan(40);
  });

  it("telas cheias ficam no endereço (&vista=) e o Voltar volta para a prévia", async () => {
    const { default: AbaInstagram } = await import("@/components/mesa/AbaInstagram");
    mock.invoke.mockImplementation(async (_f: string, { body }: any) => (body.acao === "painel" ? { data: painelFalso(), error: null } : { data: { destaques: [], custo_usd: 0 }, error: null }));
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <MemoryRouter initialEntries={[`/mesa?client=${CLIENTE}&aba=instagram&vista=agenda`]}>
        <QueryClientProvider client={qc}>
          <TooltipProvider>
            <ConfirmDialogProvider>
              <MesaProvider valor={valorDaMesa()}>
                <AbaInstagram />
              </MesaProvider>
            </ConfirmDialogProvider>
          </TooltipProvider>
        </QueryClientProvider>
      </MemoryRouter>,
    );
    expect(await screen.findByRole("button", { name: /Voltar à prévia/ })).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Agenda", selected: true })).toBeTruthy();
    expect(document.querySelector("[data-tela-agenda]")).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: "Pastas e arquivos" }));
    expect(document.querySelector("[data-tela-do-cliente='arquivos']")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Voltar à prévia/ }));
    expect((await screen.findAllByText("Marketing que não para no anúncio.")).length).toBeGreaterThan(0);
    expect(document.querySelector("[data-tela-do-cliente]")).toBeNull();
  });
});
