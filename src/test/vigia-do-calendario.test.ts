// @vitest-environment node
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { ModuleKind, ScriptTarget, transpileModule } from "typescript";
import { describe, expect, it } from "vitest";
import * as zod from "zod";
import * as seguranca from "../../supabase/functions/_shared/mcp-security";
import * as guardaDoCliente from "../../supabase/functions/_shared/mcp-client-id-guard";
import {
  blocoDasPautas,
  classificar,
  clientesComPautas,
  clientesQueGeram,
  decidirAtrasados,
  descricaoDaTarefa,
  escolherPautas,
  eventoDoItem,
  type FatosDoCliente,
  geraPautas,
  FONTE_DA_TAREFA,
  gravarTarefaSemPisar,
  LIMITE_DO_TEXTO_DA_TAREFA,
  lotesPorColunas,
  ORIGEM_DA_TAREFA,
  projetosParaConferir,
  revisadoPeloOrion,
  sugestaoDoResumo,
  tarefaTerminal,
  textoComProva,
  type HypeDosFatos,
  medir,
  metaDoCliente,
  type Pauta,
  pautasQueValem,
  precisaPreparar,
  primeiroBuraco,
  sequenciaDeFormatos,
  tarefaDaVigiaAberta,
  type TarefaLida,
  tarefasParaConferir,
  temaValeHoje,
  textoComPautasTrocadas,
  tituloDaTarefa,
  urgencia,
} from "../../supabase/functions/agente-calendario/modulos/vigia-do-calendario";
import { normalizarResumo } from "@/lib/resumoDoDia";

/**
 * Vigia do calendário, publicação atrasada, resumo do dia e faxina (26/10/2026). Dono: "não pode o cliente
 * ficar sem postar mais de 3 dias"; "já tem que preparar algo e me avisar"; "enxuto"; "tarefas sem sentido
 * devem sumir". O cálculo é código (sem IA); o banco guarda um estado por cliente e uma tarefa por cliente.
 */

const raiz = resolve(__dirname, "../..");
const ler = (c: string) => readFileSync(resolve(raiz, c), "utf8");
const MIGRATION = ler("supabase/migrations/20261026190000_vigia_do_calendario_e_resumo_do_dia.sql");
const FAXINA = ler("supabase/migrations/20261026190100_faxina_das_tarefas.sql");
const AGENTE = ler("supabase/functions/agente-calendario/index.ts");

/** O corpo de uma função SQL da migration (do create até o $$; final). */
function corpoDaFuncao(sql: string, nome: string): string {
  const i = sql.indexOf(`create or replace function public.${nome}(`);
  expect(i, `função ${nome} na migration`).toBeGreaterThanOrEqual(0);
  const abre = sql.indexOf("$$", i);
  const fecha = sql.indexOf("$$;", abre + 2);
  return sql.slice(i, fecha + 3);
}

const HOJE = "2026-10-26"; // segunda
const FONTE_OFICIAL = "https://feira.exemplo.org/agenda";
const EVENTO_FUTURO = { inicio: "2026-11-07", fim: "2026-11-08", fonte: FONTE_OFICIAL };
const CLIENTE = "33333333-3333-4333-8333-333333333333";

function fatos(parcial: Partial<FatosDoCliente> = {}): FatosDoCliente {
  return { client_id: CLIENTE, nome: "Verzelo", futuros: [], atrasados: [], ...parcial };
}

// ─── 1. Classificação ──────────────────────────────────────────

describe("vigia classifica cada cliente certo", () => {
  it("sem nada nos próximos 14 dias: sem post agendado, preparar o plano de 2 semanas até hoje", () => {
    const f = fatos({ ultimo_post: "2026-10-15" });
    const m = medir(f, HOJE);
    expect(m).toMatchObject({ dias_sem_post: 11, prox14: 0, meta_semana: 3, meta_fonte: "padrao", buraco_em: HOJE });
    const c = classificar(m, f, HOJE);
    expect(c.estado).toBe("sem_post_agendado");
    expect(c.situacao).toBe("sem post agendado");
    expect(c.faltam).toBe(6);
    expect(c.preparar_ate).toBe(HOJE);
    expect(c.motivos).toContain("11 dias sem post");
  });

  it("vai passar de 3 dias sem post nesta semana: 'vai ficar 3 dias sem post em dd/mm'", () => {
    // Postou hoje, próximo só dia 31: 27, 28, 29 sem post (3 dias) e 30 é o primeiro dia acima do limite.
    const f = fatos({ ultimo_post: HOJE, futuros: [{ dia: "2026-10-31", n: 1 }, { dia: "2026-11-03", n: 1 }, { dia: "2026-11-05", n: 1 }, { dia: "2026-11-07", n: 1 }, { dia: "2026-11-08", n: 1 }] });
    const m = medir(f, HOJE);
    expect(m.buraco_em).toBe("2026-10-30");
    const c = classificar(m, f, HOJE);
    expect(c.estado).toBe("vai_ficar_sem_post");
    expect(c.situacao).toBe("vai ficar 3 dias sem post em 30/10");
    expect(c.faltam).toBe(1);
    expect(c.preparar_ate).toBe("2026-10-29");
  });

  it("agendado que passou da hora e não saiu, com o resto do calendário cheio: atrasado", () => {
    const futuros = ["2026-10-27", "2026-10-29", "2026-10-31", "2026-11-02", "2026-11-04", "2026-11-06", "2026-11-08"].map((dia) => ({ dia, n: 1 }));
    const f = fatos({ ultimo_post: "2026-10-24", futuros, atrasados: [{ id: "p1", titulo: "Poda", quando: "2026-10-25T15:00:00Z", status: "planned", conta: true, liberada: false, segurada: false }] });
    const c = classificar(medir(f, HOJE), f, HOJE);
    expect(c.estado).toBe("atrasado");
    expect(c.situacao).toBe("atrasado: agendado não publicado");
    expect(c.motivos.join(" ")).toContain("1 agendado não publicado (desde 25/10)");
    expect(c.faltam).toBe(0);
  });

  it("atrasado que a vigia já pôs no ar não conta mais como atraso", () => {
    const futuros = ["2026-10-27", "2026-10-29", "2026-10-31", "2026-11-02", "2026-11-04", "2026-11-06"].map((dia) => ({ dia, n: 1 }));
    const f = fatos({ ultimo_post: "2026-10-25", futuros, atrasados: [{ id: "p1", titulo: "Poda", quando: "2026-10-24T15:00:00Z", status: "planned", conta: true, liberada: true, segurada: false, tentativa: "agendado" }] });
    expect(classificar(medir(f, HOJE), f, HOJE).estado).toBe("em_dia");
  });

  it("sem buraco mas com menos posts que o plano: calendário abaixo do plano", () => {
    const futuros = ["2026-10-28", "2026-10-31", "2026-11-03", "2026-11-06"].map((dia) => ({ dia, n: 1 }));
    const f = fatos({ ultimo_post: "2026-10-25", futuros });
    const c = classificar(medir(f, HOJE), f, HOJE);
    expect(c.estado).toBe("abaixo_do_plano");
    expect(c.situacao).toBe("calendário abaixo do plano");
    expect(c.faltam).toBe(2);
  });

  it("calendário cheio e sem atraso: em dia, nada a preparar", () => {
    const futuros = ["2026-10-27", "2026-10-29", "2026-10-31", "2026-11-02", "2026-11-04", "2026-11-06", "2026-11-08"].map((dia) => ({ dia, n: 1 }));
    const f = fatos({ ultimo_post: HOJE, futuros });
    const c = classificar(medir(f, HOJE), f, HOJE);
    expect(c).toMatchObject({ estado: "em_dia", faltam: 0, preparar_ate: null });
  });

  it("a meta vem de Posts por mês quando há; senão 3 por semana", () => {
    expect(metaDoCliente(12)).toEqual({ meta: 3, fonte: "plano" });
    expect(metaDoCliente(8)).toEqual({ meta: 2, fonte: "plano" });
    expect(metaDoCliente(null)).toEqual({ meta: 3, fonte: "padrao" });
    const f = fatos({ posts_por_mes: 8, ultimo_post: HOJE, futuros: [{ dia: "2026-10-29", n: 1 }, { dia: "2026-11-01", n: 1 }, { dia: "2026-11-04", n: 1 }, { dia: "2026-11-07", n: 1 }] });
    expect(classificar(medir(f, HOJE), f, HOJE).estado).toBe("em_dia");
  });

  it("buraco: cada dia com post zera a conta; nunca postou = hoje", () => {
    expect(primeiroBuraco(HOJE, "2026-10-23", new Set())).toBe("2026-10-27"); // 24, 25, 26 sem post = 3 dias; o 27 passa
    expect(primeiroBuraco(HOJE, "2026-10-22", new Set())).toBe(HOJE);
    expect(primeiroBuraco(HOJE, "2026-10-24", new Set())).toBe("2026-10-28");
    expect(primeiroBuraco(HOJE, null, new Set([HOJE]))).toBe("2026-10-30");
    expect(primeiroBuraco(HOJE, null, new Set())).toBe(HOJE);
  });

  it("o mais grave prepara primeiro", () => {
    const sem = fatos({ ultimo_post: "2026-10-10" });
    const abaixo = fatos({ ultimo_post: "2026-10-25", futuros: [{ dia: "2026-10-28", n: 1 }, { dia: "2026-10-31", n: 1 }] });
    const u = (f: FatosDoCliente) => { const m = medir(f, HOJE); return urgencia(classificar(m, f, HOJE), m); };
    expect(u(sem)).toBeLessThan(u(abaixo));
  });
});

// ─── 2. Sem duplicar ───────────────────────────────────────────

describe("vigia não duplica alerta nem tarefa", () => {
  it("um estado por cliente: chave client_id e upsert por client_id", () => {
    expect(MIGRATION).toContain("client_id uuid primary key references public.profiles(id) on delete cascade");
    expect(AGENTE).toContain('.from("vigia_calendario_estado").upsert(lote, { onConflict: "client_id", defaultToNull: false })');
  });

  it("o agendador grava a ronda sem apagar estados anteriores", () => {
    const vigia = AGENTE.slice(AGENTE.indexOf("async function vigiaDoCalendarioInterno("), AGENTE.indexOf("const ACOES: Record<string"));
    // Nenhum delete na tabela de estado: quem saiu da ronda mantém a última medição, pautas e sugestão.
    expect(vigia).not.toMatch(/\.from\(\s*"vigia_calendario_estado"\s*\)\s*\.\s*delete\s*\(/);
  });

  it("uma tarefa por cliente: origem vigia:calendario no índice único (projeto + origem) e reaproveitada", () => {
    expect(AGENTE).toContain("origem_externa: ORIGEM_DA_TAREFA");
    expect(AGENTE).toContain("const t = l.f.tarefa ?? null;");
    expect(MIGRATION).toContain("tk.origem_externa = 'vigia:calendario' and tk.deleted_at is null");
    // A tarefa só é reescrita quando algo mudou (sem barulho a cada meia hora).
    expect(AGENTE).toContain("if (t.titulo === titulo && texto(t.descricao ?? \"\") === null && t.due_date === prazo) return t.id;");
  });

  it("preparo (com custo) só com risco e no máximo a cada 5 dias, salvo falta maior", () => {
    const agora = new Date("2026-10-26T12:00:00Z");
    const risco = { estado: "sem_post_agendado" as const, situacao: "", motivos: [], faltam: 4, preparar_ate: HOJE };
    expect(precisaPreparar(risco, null, agora)).toBe(true);
    expect(precisaPreparar(risco, { preparado_em: "2026-10-25T12:00:00Z", preparo: "feito", pautas: new Array(4).fill({}) }, agora)).toBe(false);
    expect(precisaPreparar(risco, { preparado_em: "2026-10-20T12:00:00Z", preparo: "feito", pautas: new Array(4).fill({}) }, agora)).toBe(true);
    expect(precisaPreparar(risco, { preparado_em: "2026-10-26T11:00:00Z", preparo: "parcial", pautas: [] }, agora)).toBe(false);
    expect(precisaPreparar({ ...risco, estado: "em_dia", faltam: 0 }, null, agora)).toBe(false);
    expect(precisaPreparar({ ...risco, estado: "atrasado", faltam: 0 }, null, agora)).toBe(false);
  });

  it("prepara um cliente por chamada e só busca o que está em alta sem a busca da semana e com saldo", () => {
    expect(AGENTE).toContain("const alvo = fila[0] ?? null;");
    expect(AGENTE).toContain("if (autorValido && !alvo.f.hype_desta_semana && temSaldo) {");
  });
});

// ─── 3. Publicar o atrasado: só com aprovação, uma vez ──────────

describe("publicar o atrasado só com aprovação e uma vez", () => {
  const agora = new Date("2026-10-26T18:00:00Z");
  const base = { id: "a", titulo: "Poda", quando: "2026-10-26T09:00:00Z", status: "planned", plataforma: "instagram", conta: true, liberada: true, segurada: false };

  it("planejado, aprovado, com conta, entre 6 h e 7 dias: publica", () => {
    expect(decidirAtrasados([base], agora)[0]).toMatchObject({ acao: "publicar" });
  });

  it("sem aprovação, sem conta, segurado, já tentado, cedo demais ou velho demais: nunca publica", () => {
    const casos = [
      { ...base, liberada: false },
      { ...base, conta: false },
      { ...base, segurada: true },
      { ...base, tentativa: "falhou" },
      { ...base, quando: "2026-10-26T15:00:00Z" },
      { ...base, quando: "2026-10-15T15:00:00Z" },
      { ...base, status: "scheduled" },
      { ...base, plataforma: "facebook" },
    ];
    for (const c of casos) expect(decidirAtrasados([c], agora)[0].acao, JSON.stringify(c)).toBe("avisar");
    expect(decidirAtrasados([{ ...base, liberada: false }], agora)[0].motivo).toBe("falta a aprovação da arte");
  });

  it("no banco: aprovação (arte liberada), não segurado, uma tentativa só, pelo caminho oficial", () => {
    const f = corpoDaFuncao(MIGRATION, "vigia_publicar_atrasado");
    expect(f).toContain("coalesce(public.editorial_file_is_publishable(");
    expect(f).toContain("and not public.mesa_publicacao_segurada(");
    expect(f).toContain("if exists (select 1 from public.vigia_publicacoes_tentadas t where t.publication_id = _publication_id) then");
    expect(f).toContain("'ja_tentado'");
    expect(f).toContain("perform public.transition_editorial_publication_unlocked(_pub.id, 'schedule', _pub.version, _quando, _pub.tz);");
    expect(f).toContain("and p.status = 'planned'");
    expect(f).toContain("p.scheduled_at < now() - interval '6 hours'");
    expect(f).toContain("p.scheduled_at >= now() - interval '7 days'");
    // A tentativa é gravada antes do bloco que pode falhar: a falha fica registrada e não repete.
    expect(f.indexOf("insert into public.vigia_publicacoes_tentadas")).toBeLessThan(f.indexOf("perform public.transition_editorial_publication_unlocked"));
    expect(MIGRATION).toContain("grant execute on function public.vigia_publicar_atrasado(uuid, text) to service_role;");
    expect(MIGRATION).not.toMatch(/grant execute on function public\.vigia_publicar_atrasado\(uuid, text\) to authenticated/);
  });
});

// ─── 4. Pauta pronta ───────────────────────────────────────────

describe("pauta pronta vem do que está em alta, sem repetir nem voltar ao que foi mal", () => {
  const hype = (titulo: string, nota: number | null, extra: Partial<HypeDosFatos> = {}): HypeDosFatos => ({
    semana: "2026-10-26", tipo: "hype", titulo, janela: "esta_semana", formato: "carrossel", nota,
    // Evento confirmado: data futura e a página oficial que a busca leu.
    pauta: { tema: titulo, gancho: `Gancho de ${titulo}`, laminas: ["capa", "dois", "tres", "cta"], legenda: `Legenda de ${titulo}`, evento: EVENTO_FUTURO }, ...extra,
  });
  const comEvento = (titulo: string, evento: unknown, tipo = "hype") => hype(titulo, 8, { tipo, pauta: { tema: titulo, evento } });

  it("maior nota primeiro; vencido, nota baixa, assunto da agenda e tema ruim ficam fora", () => {
    const hypes = [
      hype("Halloween seguro no jardim", 7),
      hype("Black Friday da poda programada", 9),
      hype("Nota baixa demais", 3),
      hype("Hype velho de outubro", 9, { semana: "2026-10-05" }),
      hype("Poda de primavera antes das chuvas", 8),
      hype("Gramado amarelado no calor", 8.5, { tipo: "nicho" }),
    ];
    const p = escolherPautas(hypes, { hoje: HOJE, quantas: 5, temasNaAgenda: ["Poda de primavera antes das chuvas"], evitar: ["Gramado amarelado no calor de outubro"] });
    expect(p.map((x) => x.tema)).toEqual(["Black Friday da poda programada", "Halloween seguro no jardim"]);
    expect(p[0]).toMatchObject({ gancho: "Gancho de Black Friday da poda programada", legenda: "Legenda de Black Friday da poda programada", origem: "hype" });
  });

  it("nos formatos da mistura: a vaga de vídeo leva o tema como vídeo (gravar)", () => {
    const hypes = [hype("Um", 9), hype("Dois", 8, { formato: "estatico" }), hype("Tres", 7)];
    const formatos = sequenciaDeFormatos({ video: 1, carrossel: 1, estatico: 1 }, 3);
    expect(formatos).toEqual(["video", "carrossel", "estatico"]);
    const p = escolherPautas(hypes, { hoje: HOJE, quantas: 3, formatos });
    expect(p.map((x) => x.formato)).toEqual(["video", "carrossel", "estatico"]);
    expect(p.find((x) => x.formato === "estatico")!.tema).toBe("Dois");
    expect(p.find((x) => x.formato === "video")!.laminas.length).toBe(1);
  });

  it("evento só entra com o registro conferido e data depois de hoje", () => {
    const hypes = [
      comEvento("Feira que já passou", { inicio: "2026-10-20", fim: "2026-10-20", fonte: FONTE_OFICIAL }),
      comEvento("Feira que é hoje", { inicio: HOJE, fim: HOJE, fonte: FONTE_OFICIAL }),
      comEvento("Feira sem link", { inicio: "2026-11-07", fim: "2026-11-07", fonte: null }),
      comEvento("Feira sem conferir", { inicio: null, fim: null, fonte: null }),
      comEvento("Feira com link sem https", { inicio: "2026-11-07", fim: "2026-11-07", fonte: "http://feira.exemplo.org/agenda" }),
      comEvento("Feira futura com link conferido", EVENTO_FUTURO),
    ];
    const p = escolherPautas(hypes, { hoje: HOJE, quantas: 6 });
    expect(p.map((x) => x.tema)).toEqual(["Feira futura com link conferido"]);
    expect(p[0].evento).toEqual(EVENTO_FUTURO);
  });

  it("tema comum e nicho sem data seguem; hype antigo sem registro fica fora", () => {
    const hypes = [
      comEvento("Assunto comum da semana", null),
      hype("Trend de nicho antiga", 8, { tipo: "nicho", pauta: { tema: "Trend de nicho antiga" } }),
      hype("Nicho antigo sem pauta", 7, { tipo: "nicho", pauta: null }),
      hype("Hype antigo sem registro", 9, { pauta: { tema: "Hype antigo sem registro" } }),
      hype("Hype antigo sem pauta", 9, { pauta: null }),
      comEvento("Evento de nicho sem conferir", { inicio: null, fim: null, fonte: null }, "nicho"),
    ];
    const p = escolherPautas(hypes, { hoje: HOJE, quantas: 6 });
    expect(p.map((x) => x.tema).sort()).toEqual(["Assunto comum da semana", "Nicho antigo sem pauta", "Trend de nicho antiga"]);
    expect(p.find((x) => x.tema === "Assunto comum da semana")!.evento).toBeNull();
    expect("evento" in p.find((x) => x.tema === "Trend de nicho antiga")!).toBe(false);
  });

  it("o que estava guardado no estado passa pela mesma regra", () => {
    const pauta = (tema: string, extra: Partial<Pauta>): Pauta => ({ tema, gancho: "", formato: "carrossel", legenda: "", laminas: [], origem: "hype", assunto: tema, nota: 8, ...extra });
    const guardadas = [
      pauta("Passou", { evento: { inicio: "2026-10-25", fim: "2026-10-25", fonte: FONTE_OFICIAL } }),
      pauta("Hoje", { evento: { inicio: HOJE, fim: HOJE, fonte: FONTE_OFICIAL } }),
      pauta("Sem link", { evento: { inicio: "2026-11-07", fim: "2026-11-07", fonte: "" } }),
      pauta("Futuro com link", { evento: EVENTO_FUTURO }),
      pauta("Comum", { evento: null }),
      pauta("Hype antigo", {}),
      pauta("Nicho antigo", { origem: "nicho" }),
    ];
    expect(pautasQueValem(guardadas, HOJE).map((p) => p.tema)).toEqual(["Futuro com link", "Comum", "Nicho antigo"]);
    expect(pautasQueValem(null, HOJE)).toEqual([]);
    // No dia do evento a pauta guardada já não vale.
    expect(pautasQueValem(guardadas, EVENTO_FUTURO.inicio).map((p) => p.tema)).toEqual(["Comum", "Nicho antigo"]);
    expect(temaValeHoje({ inicio: "2026-02-30", fim: "2026-02-30", fonte: FONTE_OFICIAL }, "hype", "2026-01-01")).toBe(false);
    // Evento passado continua filtrado, e só para quem está com a geração ligada.
    expect(AGENTE).toContain("const pautas = gera && c.faltam > 0 ? pautasQueValem(f.estado_anterior?.pautas, hoje) : [];");
  });

  it("a busca só confere o evento com data verdadeira e fonte oficial https que ela mesma leu", () => {
    const item = { evento_inicio: "2026-11-07", evento_fim: "2026-11-08", evento_fonte: FONTE_OFICIAL, evento_fonte_primaria: true };
    const lidas = ["https://noticias.exemplo.com/feira", "https://feira.exemplo.org/agenda/?utm_source=busca"];
    const semConferir = { inicio: null, fim: null, fonte: null };
    expect(eventoDoItem(item, lidas)).toEqual(EVENTO_FUTURO);
    expect(eventoDoItem({ ...item, evento_fim: null }, lidas)).toEqual({ ...EVENTO_FUTURO, fim: "2026-11-07" });
    // Tema comum: marcado como atemporal (eh_evento false) e os campos nulos.
    const vazios = { evento_inicio: null, evento_fim: null, evento_fonte: null, evento_fonte_primaria: null };
    expect(eventoDoItem({ eh_evento: false, ...vazios }, lidas)).toBeNull();
    // Evento marcado sem data e sem link, ou item sem a marca e sem dados: sem conferir, fora da pauta e do estado.
    const semDataNemLink = eventoDoItem({ eh_evento: true, ...vazios }, lidas);
    expect(semDataNemLink).toEqual(semConferir);
    expect(eventoDoItem(vazios, lidas)).toEqual(semConferir);
    expect(eventoDoItem({ titulo: "resposta sem os campos" }, lidas)).toEqual(semConferir);
    expect(eventoDoItem({ eh_evento: false, ...vazios, evento_fonte_primaria: true }, lidas)).toEqual(semConferir);
    expect(escolherPautas([comEvento("Show sem data nem link", semDataNemLink), comEvento("Show de nicho sem data nem link", semDataNemLink, "nicho")], { hoje: HOJE, quantas: 6 })).toEqual([]);
    expect(pautasQueValem([{ tema: "Show sem data nem link", gancho: "", formato: "carrossel", legenda: "", laminas: [], origem: "hype", assunto: "Show", nota: 8, evento: semDataNemLink }], HOJE)).toEqual([]);
    // A mesma página pela URL: origem exata (www e porta contam), consulta codificada e âncora.
    expect(eventoDoItem(item, ["https://www.feira.exemplo.org/agenda"])).toEqual(semConferir);
    expect(eventoDoItem(item, ["https://feira.exemplo.org:8443/agenda"])).toEqual(semConferir);
    expect(eventoDoItem(item, ["https://feira.exemplo.org/agenda#datas"])).toEqual(semConferir);
    const comConsulta = { ...item, evento_fonte: "https://feira.exemplo.org/agenda?id=1%26estado=x" };
    expect(eventoDoItem(comConsulta, ["https://feira.exemplo.org/agenda?id=1&estado=x"])).toEqual(semConferir);
    expect(eventoDoItem(comConsulta, ["https://feira.exemplo.org/agenda/?utm_medium=x&id=1%26estado=x"])).toEqual({ ...EVENTO_FUTURO, fonte: comConsulta.evento_fonte });
    // Evento com dado faltando ou fonte duvidosa: gravado sem conferir.
    expect(eventoDoItem({ ...item, evento_fonte_primaria: false }, lidas)).toEqual(semConferir);
    expect(eventoDoItem({ ...item, evento_fonte_primaria: null }, lidas)).toEqual(semConferir);
    expect(eventoDoItem(item, ["https://noticias.exemplo.com/feira"])).toEqual(semConferir);
    expect(eventoDoItem(item, [])).toEqual(semConferir);
    expect(eventoDoItem({ ...item, evento_fonte: "https://feira.exemplo.org/outra-pagina" }, lidas)).toEqual(semConferir);
    expect(eventoDoItem({ ...item, evento_fonte: "http://feira.exemplo.org/agenda" }, ["http://feira.exemplo.org/agenda"])).toEqual(semConferir);
    expect(eventoDoItem({ ...item, evento_fonte: "https://usuario:senha@feira.exemplo.org/agenda" }, ["https://usuario:senha@feira.exemplo.org/agenda", ...lidas])).toEqual(semConferir);
    expect(eventoDoItem({ ...item, evento_fonte: null }, lidas)).toEqual(semConferir);
    expect(eventoDoItem({ ...item, evento_inicio: "2026-02-30" }, lidas)).toEqual(semConferir);
    expect(eventoDoItem({ ...item, evento_inicio: "07/11/2026" }, lidas)).toEqual(semConferir);
    expect(eventoDoItem({ ...item, evento_inicio: null }, lidas)).toEqual(semConferir);
    expect(eventoDoItem({ ...item, evento_fim: "2026-11-01" }, lidas)).toEqual(semConferir);
    // Na função: os campos nas duas listas, a fonte conferida com as páginas da própria busca, sem busca nova.
    expect(AGENTE.split("...CAMPOS_DO_EVENTO,").length - 1).toBe(2);
    expect(AGENTE).toContain("const fontesLidas = (s.fontes ?? []).map((f) => f.url);");
    expect(AGENTE).toContain("evento: eventoDoItem(h, fontesLidas) },");
  });

  it("nunca mais que 6 pautas", () => {
    const nomes = ["Halloween", "Finados", "Proclamação", "Consciência", "Black Friday", "Natal", "Réveillon", "Férias", "Verão", "Chuva", "Podas", "Gramado"];
    const muitas = nomes.map((n, i) => hype(n, 9 - i * 0.1));
    expect(escolherPautas(muitas, { hoje: HOJE, quantas: 10 }).length).toBe(6);
  });
});

// ─── 5. A tarefa: "Cliente · Área · assunto", enxuta ────────────

describe("a tarefa da vigia", () => {
  it("nome no padrão da casa", () => {
    const c = { estado: "sem_post_agendado" as const, situacao: "sem post agendado", motivos: [], faltam: 4, preparar_ate: "2026-10-29" };
    expect(tituloDaTarefa("Verzelo", c, 0)).toBe("Verzelo · Conteúdo · preparar 4 posts até 29/10");
    expect(tituloDaTarefa("Verzelo", { ...c, faltam: 1 }, 0)).toBe("Verzelo · Conteúdo · preparar 1 post até 29/10");
    expect(tituloDaTarefa("Stop", { ...c, estado: "atrasado", faltam: 0, preparar_ate: null }, 2)).toBe("Stop · Conteúdo · resolver 2 agendados que não saíram");
  });

  it("descrição curta com a pauta e o link da Mesa", () => {
    const f = fatos({ ultimo_post: "2026-10-15" });
    const m = medir(f, HOJE);
    const c = classificar(m, f, HOJE);
    const texto = descricaoDaTarefa({
      clientId: CLIENTE, classificacao: c, medida: m, ultimoPost: "2026-10-15",
      pautas: [{ tema: "Poda programada", gancho: "Sua árvore aguenta o verão?", formato: "carrossel", legenda: "Agende.", laminas: [], origem: "hype", assunto: "Verão", nota: 8 }],
      ruins: [{ titulo: "Post institucional" }],
    });
    expect(texto).toContain("Situação: sem post agendado");
    expect(texto).toContain('1. [Carrossel] Poda programada · gancho: "Sua árvore aguenta o verão?"');
    expect(texto).toContain("Faltam 5: use Propor temas no Mês.");
    expect(texto).toContain('Evitar (foram mal, alcance abaixo da metade do normal): "Post institucional".');
    expect(texto).toContain(`Abrir: /mesa?client=${CLIENTE}`);
    expect(texto.length).toBeLessThan(3800);
  });
});

// ─── 5b. O texto da tarefa que já existe ───────────────────────

describe("a vigia não passa por cima do texto que a equipe escreveu na tarefa", () => {
  const pauta = (tema: string, extra: Partial<Pauta> = {}): Pauta => ({ tema, gancho: `Gancho de ${tema}`, formato: "carrossel", legenda: `Legenda de ${tema}`, laminas: [], origem: "nicho", assunto: tema, nota: 8, ...extra });
  const f = fatos({ ultimo_post: "2026-10-15" });
  const m = medir(f, HOJE);
  const c = classificar(m, f, HOJE);
  const descricao = (pautas: Pauta[]) => descricaoDaTarefa({ clientId: CLIENTE, classificacao: c, medida: m, ultimoPost: "2026-10-15", pautas });
  // O estado anterior: uma feira (que venceu) e um tema de nicho.
  const anteriores = [pauta("Feira de ontem", { origem: "hype", evento: { inicio: "2026-10-25", fim: "2026-10-25", fonte: FONTE_OFICIAL } }), pauta("Tema de nicho")];
  const antigo = blocoDasPautas(anteriores, c.faltam, "feito");
  const validas = pautasQueValem(anteriores, HOJE);
  const novo = blocoDasPautas(validas, c.faltam, "feito");
  const gerada = descricao(anteriores);

  type DeMentira = { description: string; versao: number; title: string; status: string; kanban_status: string | null; source: string; origem_externa: string; deleted_at: string | null; project_id: string };
  /**
   * Uma tarefa de mentira: a versão sobe a cada escrita, como o updated_at do banco, e NENHUMA escrita entra
   * sem a versão lida. `depoisDeLer` roda uma vez, logo após a primeira leitura (alguém mexendo no meio).
   */
  function tarefaDeMentira(texto: string, depoisDeLer?: (t: DeMentira) => void, inicial: Partial<DeMentira> = {}) {
    const t: DeMentira = { description: texto, versao: 1, title: "antigo", status: "todo", kanban_status: "todo", source: FONTE_DA_TAREFA, origem_externa: ORIGEM_DA_TAREFA, deleted_at: null, project_id: "projeto-a", ...inicial };
    const escritas: Array<Record<string, unknown>> = [];
    let leituras = 0;
    const io = {
      ler: async (): Promise<TarefaLida> => {
        const { versao, title: _title, ...resto } = t;
        const lida = { ...resto, updated_at: `v${versao}` };
        if (++leituras === 1 && depoisDeLer) { depoisDeLer(t); t.versao++; }
        return lida;
      },
      gravar: async (campos: Record<string, unknown>, versao: string) => {
        if (versao !== `v${t.versao}`) return false;
        escritas.push(campos);
        Object.assign(t, campos);
        t.versao++;
        return true;
      },
    };
    return { t, io, escritas, leituras: () => leituras };
  }

  it("o render não mudou: o trecho da pauta é o mesmo que está dentro do texto da tarefa", () => {
    expect(gerada).toContain(`\n\n${antigo}\n\nAbrir: /mesa?client=${CLIENTE}`);
    expect(antigo.split("\n")[0]).toBe("Pauta pronta (em alta agora; gere e aprove nas Mesas):");
    expect(blocoDasPautas([], 3)).toBe("Sem pauta pronta ainda: use Propor temas no Mês.");
    expect(blocoDasPautas([], 0)).toBe("");
  });

  it("descrição automática conhecida com a pauta guardada vencida: troca só o trecho da pauta", () => {
    expect(validas.map((p) => p.tema)).toEqual(["Tema de nicho"]);
    const texto = textoComPautasTrocadas(gerada, antigo, novo)!;
    expect(texto).toBe(descricao(validas));
    expect(texto).not.toContain("Feira de ontem");
    // Sem mudança na pauta, não há o que gravar.
    expect(textoComPautasTrocadas(texto, novo, novo)).toBeNull();
  });

  it("anotação da equipe fora do trecho da pauta fica; o trecho é trocado", () => {
    const comNota = `Combinado com o cliente: gravar na quinta.\n\n${gerada}\n\nObs. da Ana: usar as fotos novas.`;
    const texto = textoComPautasTrocadas(comNota, antigo, novo)!;
    expect(texto).toBe(comNota.replace(antigo, novo));
    expect(texto.startsWith("Combinado com o cliente: gravar na quinta.\n")).toBe(true);
    expect(texto.endsWith("\nObs. da Ana: usar as fotos novas.")).toBe(true);
    expect(texto).not.toContain("Feira de ontem");
  });

  it("edição manual dentro do trecho, texto reescrito, vazio ou trecho repetido: não mexe", () => {
    expect(textoComPautasTrocadas(gerada.replace("Gancho de Tema de nicho", "Gancho que a equipe reescreveu"), antigo, novo)).toBeNull();
    // Colado na mesma linha do fim do trecho: o trecho inteiro já não é o que a vigia escreveu.
    expect(textoComPautasTrocadas(gerada.replace(antigo, `${antigo} (falar com a Ana)`), antigo, novo)).toBeNull();
    expect(textoComPautasTrocadas(gerada.replace(antigo, `- ${antigo}`), antigo, novo)).toBeNull();
    expect(textoComPautasTrocadas("Texto todo escrito pela equipe.", antigo, novo)).toBeNull();
    expect(textoComPautasTrocadas("", antigo, novo)).toBeNull();
    expect(textoComPautasTrocadas(null, antigo, novo)).toBeNull();
    expect(textoComPautasTrocadas(`${gerada}\n${antigo}`, antigo, novo)).toBeNull();
    // Sem saber o que foi escrito da última vez (estado anterior sem trecho), não há o que reconhecer.
    expect(textoComPautasTrocadas(gerada, "", novo)).toBeNull();
    // O que não cabe não corta o que a equipe escreveu.
    expect(textoComPautasTrocadas(`${gerada}\n${"x".repeat(4000 - gerada.length - 1)}`, antigo, `${antigo}\nmais uma linha`)).toBeNull();
  });

  it("sem edição no meio: grava o texto novo e os outros campos com a versão lida", async () => {
    const { t, io } = tarefaDeMentira(gerada);
    const r = await gravarTarefaSemPisar(io, { title: "novo" }, (atual) => textoComPautasTrocadas(atual, antigo, novo));
    expect(r).toBe("com_texto");
    expect(t).toMatchObject({ title: "novo", description: descricao(validas) });
  });

  it("edição que chega entre a leitura e a escrita: a escrita velha não entra; relê e parte do texto da equipe", async () => {
    const editado = `${gerada}\n\nAnotação que chegou agora.`;
    const a = tarefaDeMentira(gerada, (x) => { x.description = editado; });
    expect(await gravarTarefaSemPisar(a.io, { title: "novo" }, (atual) => textoComPautasTrocadas(atual, antigo, novo))).toBe("com_texto");
    expect(a.leituras()).toBe(2);
    expect(a.t).toMatchObject({ title: "novo", description: editado.replace(antigo, novo) });
    // Texto reescrito pela equipe no meio: fica inteiro; os outros campos só entram com a versão nova.
    const b = tarefaDeMentira(gerada, (x) => { x.description = "Reescrito agora pela equipe."; });
    expect(await gravarTarefaSemPisar(b.io, { title: "novo" }, (atual) => textoComPautasTrocadas(atual, antigo, novo))).toBe("sem_texto");
    expect(b.t).toMatchObject({ title: "novo", description: "Reescrito agora pela equipe." });
    // Mexeram de novo depois da segunda leitura: não há terceira tentativa nem escrita sem comparar.
    const c2 = tarefaDeMentira(gerada);
    const sempreMexendo = { ...c2.io, ler: async () => { const lida = await c2.io.ler(); c2.t.versao++; return lida; } };
    expect(await gravarTarefaSemPisar(sempreMexendo, { title: "novo" }, (atual) => textoComPautasTrocadas(atual, antigo, novo))).toBe("nada");
    expect(c2.escritas).toEqual([]);
    expect(c2.t).toMatchObject({ title: "antigo", description: gerada });
  });

  it("tarefa concluída, cancelada ou arquivada na leitura feita na hora: nenhuma escrita, sem reabrir", async () => {
    for (const terminal of [{ status: "done" }, { status: "cancelled" }, { kanban_status: "Cancelada" }, { kanban_status: "archived" }, { status: "todo", kanban_status: "done" }]) {
      const { t, io, escritas } = tarefaDeMentira(gerada, undefined, terminal);
      const antes = { ...t };
      expect(await gravarTarefaSemPisar(io, { title: "novo", due_date: HOJE }, (atual) => textoComPautasTrocadas(atual, antigo, novo)), JSON.stringify(terminal)).toBe("nada");
      expect(await gravarTarefaSemPisar(io, { status: "done" }, (atual) => textoComProva(atual, "\n\nprova"))).toBe("nada");
      expect(escritas).toEqual([]);
      expect(t).toEqual(antes);
    }
    expect(tarefaTerminal({ status: "todo", kanban_status: null })).toBe(false);
    expect(tarefaTerminal({ status: "in_progress", kanban_status: "review" })).toBe(false);
    expect(tarefaTerminal(null)).toBe(false);
    // Excluída, de outra origem ou fonte, sem versão ou fora do projeto conferido: também não é alvo.
    for (const fora of [{ deleted_at: "2026-10-26T10:00:00Z" }, { origem_externa: "manual" }, { source: "manual" }, { project_id: "projeto-pausado" }]) {
      const { io, escritas } = tarefaDeMentira(gerada, undefined, fora);
      expect(await gravarTarefaSemPisar(io, { title: "novo" }, () => "texto novo", "projeto-a"), JSON.stringify(fora)).toBe("nada");
      expect(escritas).toEqual([]);
    }
    const semVersao = tarefaDeMentira(gerada);
    expect(await gravarTarefaSemPisar({ ...semVersao.io, ler: async () => ({ ...(await semVersao.io.ler()), updated_at: null }) }, { title: "novo" }, () => "texto novo")).toBe("nada");
    expect(semVersao.escritas).toEqual([]);
  });

  it("concorrência: alguém conclui ou cancela entre a leitura e a escrita e a tarefa fica como a pessoa deixou", async () => {
    for (const fechamento of [{ status: "done", kanban_status: "done" }, { status: "cancelled" }, { kanban_status: "cancelled" }, { deleted_at: "2026-10-26T10:00:00Z" }]) {
      const { t, io, escritas } = tarefaDeMentira(gerada, (x) => Object.assign(x, fechamento));
      expect(await gravarTarefaSemPisar(io, { title: "novo", due_date: HOJE }, (atual) => textoComPautasTrocadas(atual, antigo, novo)), JSON.stringify(fechamento)).toBe("nada");
      expect(escritas).toEqual([]);
      expect(t).toMatchObject({ ...fechamento, title: "antigo", description: gerada });
    }
  });

  it("marcador 'Revisado pelo Orion' (qualquer caixa e espaço): o texto fica intacto, inclusive no fechamento", async () => {
    for (const marcador of ["Revisado pelo Orion", "REVISADO PELO ORION", "revisado  pelo\torion", "Revisado\npelo Órion"]) {
      const revisado = `${gerada}\n\n${marcador} em 26/10.`;
      expect(revisadoPeloOrion(revisado), marcador).toBe(true);
      // O trecho da pauta está inteiro e seria trocado, se não fosse o marcador.
      expect(textoComPautasTrocadas(revisado, antigo, novo)).toBeNull();
      const a = tarefaDeMentira(revisado);
      expect(await gravarTarefaSemPisar(a.io, { title: "novo" }, (atual) => atual.replace(antigo, novo))).toBe("sem_texto");
      expect(a.t).toMatchObject({ title: "novo", description: revisado });
      const b = tarefaDeMentira(revisado);
      expect(await gravarTarefaSemPisar(b.io, { status: "done" }, (atual) => textoComProva(atual, "\n\nFechada pelo painel."))).toBe("sem_texto");
      expect(b.t).toMatchObject({ status: "done", description: revisado });
      expect(b.escritas).toEqual([{ status: "done" }]);
      // Sem outro campo para gravar, nada é escrito.
      expect(await gravarTarefaSemPisar(tarefaDeMentira(revisado).io, {}, () => "outro texto")).toBe("nada");
    }
    expect(revisadoPeloOrion(gerada)).toBe(false);
    expect(revisadoPeloOrion("Revisado pela Ana")).toBe(false);
    expect(revisadoPeloOrion(null)).toBe(false);
  });

  it("a edição feita depois da leitura dos fatos é a base: a leitura na hora vale mais que a antiga", async () => {
    const editado = `${gerada}\n\nAnotação anterior à sincronização.`;
    const { t, io } = tarefaDeMentira(editado);
    await gravarTarefaSemPisar(io, { title: "novo" }, (atual) => textoComPautasTrocadas(atual, antigo, novo));
    expect(t.description).toBe(editado.replace(antigo, novo));
  });

  it("texto que não dá para reconhecer: só os outros campos; sem campo nem texto, nada", async () => {
    const manual = "Texto todo escrito pela equipe.";
    const { t, io } = tarefaDeMentira(manual);
    expect(await gravarTarefaSemPisar(io, { title: "novo" }, (atual) => textoComPautasTrocadas(atual, antigo, novo))).toBe("sem_texto");
    expect(t).toMatchObject({ title: "novo", description: manual });
    expect(await gravarTarefaSemPisar(io, {}, () => null)).toBe("nada");
    expect(await gravarTarefaSemPisar({ ...io, ler: async () => null }, { title: "x" }, () => "y")).toBe("nada");
  });

  it("fechamento: a prova entra no texto lido na hora; com edição no meio, relê e a prova vai no texto novo", async () => {
    const prova = "\n\nFechada pelo painel em 26/10: calendário em dia (6 posts nos próximos 14 dias).";
    const a = tarefaDeMentira(`${gerada}\n\nNota da equipe.`);
    expect(await gravarTarefaSemPisar(a.io, { status: "done" }, (atual) => textoComProva(atual, prova))).toBe("com_texto");
    expect(a.t).toMatchObject({ status: "done", description: `${gerada}\n\nNota da equipe.${prova}` });
    const b = tarefaDeMentira(gerada, (x) => { x.description = "Reescrito agora pela equipe."; });
    expect(await gravarTarefaSemPisar(b.io, { status: "done" }, (atual) => textoComProva(atual, prova))).toBe("com_texto");
    expect(b.t).toMatchObject({ status: "done", description: `Reescrito agora pela equipe.${prova}` });
    // Texto manual que não deixa a prova caber: fecha só o status, sem cortar uma letra.
    const longo = "x".repeat(LIMITE_DO_TEXTO_DA_TAREFA - prova.length + 1);
    expect(textoComProva(longo, prova)).toBeNull();
    expect(textoComProva(longo.slice(1), prova)).toHaveLength(LIMITE_DO_TEXTO_DA_TAREFA);
    const d = tarefaDeMentira(longo);
    expect(await gravarTarefaSemPisar(d.io, { status: "done" }, (atual) => textoComProva(atual, prova))).toBe("sem_texto");
    expect(d.t).toMatchObject({ status: "done", description: longo });
  });

  it("na função: trecho antigo pelo estado anterior sem filtrar, escrita comparando a versão lida", () => {
    expect(AGENTE).toContain("const antigo = blocoDasPautas((anterior?.pautas ?? []) as Pauta[], Number(anterior?.faltam ?? 0), anterior?.preparo);");
    expect(AGENTE).toContain("const novo = blocoDasPautas(l.pautas, l.c.faltam, preparo);");
    expect(AGENTE).toContain('servico.from("tasks").select("description, updated_at, status, kanban_status, source, origem_externa, deleted_at, project_id").eq("id", id).maybeSingle()');
    expect(AGENTE).toContain('await gravarTarefaSemPisar(tarefaNoBanco(t.id, l.f.client_id), { status: "done" }, (atual) => textoComProva(atual, prova), t.project_id);');
    // Nenhuma escrita de description na tarefa que já existe fora da gravação com versão.
    const vigia = AGENTE.slice(AGENTE.indexOf("async function vigiaDoCalendarioInterno("), AGENTE.indexOf("const ACOES: Record<string"));
    expect(vigia.split("description:").length - 1).toBe(1);
    expect(vigia).not.toContain("description: `${t.descricao");
    // Um único UPDATE de tarefa, sempre com a versão lida, a origem da vigia e sem excluída; nada de reabrir.
    expect(vigia.split('.from("tasks").update(').length - 1).toBe(1);
    expect(vigia).toContain('servico.from("tasks").update(campos).eq("id", id).eq("updated_at", versao).eq("source", FONTE_DA_TAREFA).eq("origem_externa", ORIGEM_DA_TAREFA).is("deleted_at", null).select("id")');
    expect(vigia).toContain("source: FONTE_DA_TAREFA,\n      origem_externa: ORIGEM_DA_TAREFA,");
    expect(FONTE_DA_TAREFA).toBe("agente:vigia");
    expect(vigia).not.toContain('status: "todo" }');
    expect(vigia).toContain("if (t && tarefaTerminal(t)) return t.id;");
    expect(vigia).toContain("lidos.filter((l) => l.gera && !tarefaTerminal(l.f.tarefa) && precisaPreparar(l.c, l.f.estado_anterior, agora))");
  });
});

// ─── 5c. Geração de pautas separada da ronda ───────────────────

describe("geração de pautas desligada por padrão; a ronda continua para todos", () => {
  const OUTRO = "55555555-5555-4555-8555-555555555555";
  const PROJETO_A = "66666666-6666-4666-8666-666666666666";
  const PROJETO_B = "77777777-7777-4777-8777-777777777777";
  const vigia = AGENTE.slice(AGENTE.indexOf("async function vigiaDoCalendarioInterno("), AGENTE.indexOf("const ACOES: Record<string"));
  const projeto = (extra: Record<string, unknown> = {}) => ({ id: PROJETO_A, client_id: CLIENTE, status: "active", deleted_at: null, ...extra });
  const semTarefa = fatos({ ultimo_post: "2026-10-15", projeto_id: PROJETO_A });

  it("padrão desligado: sem a configuração ninguém gera, e a ronda mede e classifica igual", () => {
    for (const config of [undefined, null, "", " , ,", "*", "todos", "true", "Verzelo", CLIENTE.slice(0, 8)]) {
      const optIn = clientesComPautas(config);
      expect(optIn.size, String(config)).toBe(0);
      expect(projetosParaConferir([semTarefa], optIn)).toEqual([]);
      expect(geraPautas(semTarefa, optIn, [projeto()])).toBe(false);
    }
    // A medida, o alerta e o atraso não dependem da geração.
    const m = medir(semTarefa, HOJE);
    expect(classificar(m, semTarefa, HOJE)).toMatchObject({ estado: "sem_post_agendado", faltam: 6 });
    const atrasado = { id: "a", titulo: "Poda", quando: "2026-10-26T09:00:00Z", status: "planned", plataforma: "instagram", conta: true, liberada: false, segurada: false };
    const decisoes = decidirAtrasados([atrasado], new Date("2026-10-26T18:00:00Z"));
    // Sem pauta na sugestão atual: só o aviso do atraso (ou nada).
    expect(sugestaoDoResumo([], decisoes)).toBe("falta a aprovação da arte");
    expect(sugestaoDoResumo([], [])).toBeNull();
  });

  it("na função: desligado não monta pauta, não chama vigia_dono nem IA, não toca em tarefa e omite pautas e preparo", () => {
    // A simulação vale como lista vazia: sem projeto, tarefa, dono nem cache de pautas.
    expect(vigia).toContain("const optIn = somenteMedir ? new Set<string>() : clientesComPautas(Deno.env.get(CONFIG_DAS_PAUTAS));");
    expect(vigia.indexOf("const somenteMedir = corpo.somente_medir === true;")).toBeLessThan(vigia.indexOf("const optIn = "));
    expect(vigia).toContain("const candidatos = fatos.filter((f) => geraPautas(f, optIn, projetos));");
    expect(vigia).toContain("const geram = clientesQueGeram(candidatos, tarefas);");
    // Uma leitura de tarefas em lote, só dos candidatos que já têm tarefa; se falhar, eles ficam na ronda.
    expect(vigia).toContain("if (tarefasDosCandidatos.length) {");
    expect(vigia.split('.from("tasks").select(').length - 1).toBe(2);
    expect(vigia).toContain('servico.from("tasks").select("id, source, origem_externa, status, kanban_status, deleted_at").in("id", tarefasDosCandidatos)');
    expect(vigia).toMatch(/catch \(e\) \{\s+tarefas = null;/);
    // O filtro vem antes do dono e do cache de pautas.
    expect(vigia.indexOf("const geram = clientesQueGeram(")).toBeLessThan(vigia.indexOf('rpc("vigia_dono")'));
    expect(vigia.indexOf("const geram = clientesQueGeram(")).toBeLessThan(vigia.indexOf("pautasQueValem(f.estado_anterior?.pautas, hoje)"));
    // Uma leitura de projetos em lote, só dos clientes da lista; se falhar, só a ronda.
    expect(vigia.split('.from("projects")').length - 1).toBe(1);
    expect(vigia).toContain('if (projetosDaLista.length) {');
    expect(vigia).toContain('servico.from("projects").select("id, client_id, status, deleted_at").in("id", projetosDaLista)');
    expect(vigia).toMatch(/catch \(e\) \{\s+projetos = null;/);
    // vigia_dono só com alguém ligado; fila do preparo (a única porta da IA) só com geração ligada.
    expect(vigia.split('rpc("vigia_dono")').length - 1).toBe(1);
    expect(vigia.indexOf("if (geram.size && !somenteMedir) {")).toBeGreaterThan(0);
    expect(vigia.indexOf("if (geram.size && !somenteMedir) {")).toBeLessThan(vigia.indexOf('rpc("vigia_dono")'));
    expect(vigia.indexOf("if (alvo) {")).toBeLessThan(vigia.indexOf("await buscarHypes("));
    expect(vigia).toContain("const alvo = fila[0] ?? null;");
    expect(vigia).toContain("if (!l.gera) return null;");
    expect(vigia.indexOf("if (!l.gera) return null;")).toBeLessThan(vigia.indexOf('.from("tasks").insert('));
    expect(vigia).toContain("...(l.gera ? {\n        pautas: l.pautas,");
    // A ronda segue fora da condição: fatos, publicação do atrasado e gravação do estado.
    expect(vigia).toContain('servico.rpc("vigia_calendario_fatos")');
    expect(vigia).toContain('servico.rpc("vigia_publicar_atrasado", { _publication_id: d.id, _motivo: d.motivo })');
    expect(vigia.indexOf('rpc("vigia_publicar_atrasado"')).toBeLessThan(vigia.indexOf("const gera = geram.has(f.client_id);"));
    expect(MIGRATION).toContain("perform cron.schedule('vigia-calendario', '7,37 9-21 * * *'");
  });

  it("estado gravado por conjunto de colunas: quem está desligado não leva pautas nem preparo", () => {
    const ligado = { client_id: CLIENTE, estado: "em_dia", pautas: [], preparo: "nao_precisa" };
    const desligado = { client_id: OUTRO, estado: "sem_post_agendado" };
    const desligadoQueMudou = { client_id: PROJETO_A, estado: "atrasado", mudou_em: "2026-10-26T12:00:00Z" };
    const lotes = lotesPorColunas([ligado, desligado, { ...desligado, client_id: PROJETO_B }, desligadoQueMudou]);
    expect(lotes).toHaveLength(3);
    for (const lote of lotes) expect(new Set(lote.map((l) => Object.keys(l).sort().join(","))).size).toBe(1);
    expect(lotes.flat()).toHaveLength(4);
    for (const l of lotes.flat().filter((x) => x.client_id !== CLIENTE)) {
      expect("pautas" in l).toBe(false);
      expect("preparo" in l).toBe(false);
    }
    expect(lotesPorColunas([])).toEqual([]);
  });

  it("opt-in: só o cliente da lista, com o projeto alvo dele em active ou planning e não excluído", () => {
    const optIn = clientesComPautas(` ${CLIENTE.toUpperCase()} , lixo,`);
    expect([...optIn]).toEqual([CLIENTE]);
    expect(projetosParaConferir([semTarefa, fatos({ client_id: OUTRO, projeto_id: PROJETO_B })], optIn)).toEqual([PROJETO_A]);
    expect(geraPautas(semTarefa, optIn, [projeto()])).toBe(true);
    expect(geraPautas(semTarefa, optIn, [projeto({ status: "planning" })])).toBe(true);
    // Quem não está na lista não gera, mesmo com projeto ativo.
    expect(geraPautas(fatos({ client_id: OUTRO, projeto_id: PROJETO_B }), optIn, [projeto({ id: PROJETO_B, client_id: OUTRO })])).toBe(false);
    // Projeto pausado, concluído, excluído, de outro cliente, não lido ou leitura que falhou: só a ronda.
    for (const extra of [{ status: "paused" }, { status: "completed" }, { status: "cancelled" }, { status: null }, { deleted_at: "2026-10-01T00:00:00Z" }, { client_id: OUTRO }]) {
      expect(geraPautas(semTarefa, optIn, [projeto(extra)]), JSON.stringify(extra)).toBe(false);
    }
    expect(geraPautas(semTarefa, optIn, [])).toBe(false);
    expect(geraPautas(semTarefa, optIn, null)).toBe(false);
    expect(geraPautas(fatos({ projeto_id: null }), optIn, [projeto()])).toBe(false);
  });

  it("o projeto que vale é o da tarefa que já existe; sem tarefa, o candidato da nova", () => {
    const optIn = clientesComPautas(CLIENTE);
    const comTarefa = fatos({ projeto_id: PROJETO_A, tarefa: { id: "t1", project_id: PROJETO_B, titulo: "x", status: "todo" } });
    expect(projetosParaConferir([comTarefa], optIn)).toEqual([PROJETO_B]);
    // A tarefa mora num projeto pausado: o candidato ativo não habilita.
    expect(geraPautas(comTarefa, optIn, [projeto(), projeto({ id: PROJETO_B, status: "paused" })])).toBe(false);
    expect(geraPautas(comTarefa, optIn, [projeto({ status: "paused" }), projeto({ id: PROJETO_B })])).toBe(true);
  });

  it("tarefa concluída, cancelada ou arquivada nos fatos: o cliente sai no filtro, antes de projeto, dono e pautas", () => {
    const optIn = clientesComPautas(CLIENTE);
    for (const fim of [{ status: "done" }, { status: "cancelled" }, { status: "todo", kanban_status: "Cancelada" }, { status: "todo", kanban_status: "archived" }]) {
      const f = fatos({ projeto_id: PROJETO_A, tarefa: { id: "t1", project_id: PROJETO_A, titulo: "x", status: "todo", ...fim } });
      expect(geraPautas(f, optIn, [projeto()]), JSON.stringify(fim)).toBe(false);
      expect(projetosParaConferir([f], optIn)).toEqual([]);
    }
  });

  it("tarefa que já existe só habilita lida agora: da vigia, aberta e não excluída; a coluna do Kanban conta", () => {
    const comTarefa = fatos({ projeto_id: PROJETO_A, tarefa: { id: "t1", project_id: PROJETO_A, titulo: "x", status: "todo" } });
    const novo = fatos({ client_id: OUTRO, projeto_id: PROJETO_B });
    const lida = (extra: Record<string, unknown> = {}) => ({ id: "t1", source: FONTE_DA_TAREFA, origem_externa: ORIGEM_DA_TAREFA, status: "todo", kanban_status: "todo", deleted_at: null, ...extra });
    // Só quem já tem tarefa pede leitura.
    expect(tarefasParaConferir([comTarefa, novo])).toEqual(["t1"]);
    expect(tarefasParaConferir([novo])).toEqual([]);
    expect([...clientesQueGeram([comTarefa, novo], [lida()])]).toEqual([CLIENTE, OUTRO]);
    expect([...clientesQueGeram([comTarefa], [lida({ kanban_status: null })])]).toEqual([CLIENTE]);
    // Cancelada só na coluna do Kanban (os fatos dizem "todo"): fica na ronda. Idem as outras recusas.
    for (const extra of [{ kanban_status: "cancelled" }, { kanban_status: "Cancelada" }, { kanban_status: "done" }, { status: "done" }, { status: "archived" }, { deleted_at: "2026-10-26T10:00:00Z" }, { source: "manual" }, { source: null }, { origem_externa: "manual" }, { id: "outra" }]) {
      expect([...clientesQueGeram([comTarefa, novo], [lida(extra)])], JSON.stringify(extra)).toEqual([OUTRO]);
      if (!("id" in extra)) expect(tarefaDaVigiaAberta(lida(extra))).toBe(false);
    }
    // Tarefa que sumiu ou leitura que falhou: quem tem tarefa cai fora, quem não tem segue.
    expect([...clientesQueGeram([comTarefa, novo], [])]).toEqual([OUTRO]);
    expect([...clientesQueGeram([comTarefa, novo], null)]).toEqual([OUTRO]);
    expect(tarefaDaVigiaAberta(null)).toBe(false);
    expect(tarefaDaVigiaAberta(lida())).toBe(true);
  });
});

// ─── 6. Resumo do dia ───────────────────────────────────────────

describe("resumo do dia: limitado, um aviso por dia, no formato da tela /hoje", () => {
  const interno = corpoDaFuncao(MIGRATION, "resumo_do_dia_interno");

  it("no máximo 10 linhas por seção (campanhas, 5)", () => {
    const limites = interno.match(/\n\s+limit (\d+)\n/g)?.map((x) => Number(x.trim().split(" ")[1])) ?? [];
    expect(limites).toEqual([10, 10, 10, 5, 10, 10]);
  });

  it("devolve as chaves que a tela lê", () => {
    for (const chave of ["'gerado_em'", "'anuncios'", "'mudancas'", "'alertas'", "'calendario'", "'clientes_em_risco'", "'precisa_de_voce'", "'feito_ontem'", "'dias_sem_post'", "'falta'", "'sugestao'", "'prova_url'", "'link_id'", "'aprovacao_id'"]) {
      expect(interno).toContain(chave);
    }
  });

  it("um exemplo no formato do banco passa pelo leitor da tela", () => {
    const r = normalizarResumo({
      gerado_em: "2026-10-26T11:00:00Z",
      anuncios: { mudancas: [{ id: "m1", client_id: CLIENTE, cliente: "Verzelo", acao: "pausar", alvo: "Conjunto A", quem: "paperclip", quando: "2026-10-26T10:00:00Z", prova_url: "https://x" }], alertas: [{ cliente: "Verzelo", nivel: "critico", texto: "CPL subiu" }] },
      calendario: { clientes_em_risco: [{ client_id: CLIENTE, nome: "Verzelo", situacao: "sem post agendado", dias_sem_post: 11, falta: "preparar 6 posts até 26/10", sugestao: "pauta pronta: Carrossel \"Poda\"" }], campanhas: [] },
      precisa_de_voce: [{ id: "p1", tipo: "mensagem", titulo: "Mensagem da semana para aprovar", cliente: "Verzelo", area: "Atendimento", link: "/central/mensagens" }],
      feito_ontem: [{ id: "f1", titulo: "2 posts publicados", cliente: "Verzelo", area: "Conteúdo", quando: "2026-10-25T14:00:00Z", prova_url: "https://instagram.com/p/x" }],
    });
    expect(r.clientesEmRisco[0]).toMatchObject({ clientId: CLIENTE, situacao: "sem post agendado", diasSemPost: 11, falta: "preparar 6 posts até 26/10" });
    expect(r.precisaDeVoce[0].tipo).toBe("mensagem");
    expect(r.mudancas).toHaveLength(1);
    expect(r.feitoOntem[0].provaUrl).toBe("https://instagram.com/p/x");
  });

  it("um aviso por dia, às 8h, só para os admins, com link /hoje; sem nada a dizer, não toca", () => {
    const avisar = corpoDaFuncao(MIGRATION, "resumo_do_dia_avisar");
    expect(avisar).toContain("'ja_avisado_hoje'");
    expect(avisar).toContain("'nada_a_avisar'");
    expect(avisar).toContain("'resumo_do_dia', '/hoje'");
    expect(avisar).toContain("not ilike 'n8n@%'");
    expect(MIGRATION).toContain("perform cron.schedule('resumo-do-dia-aviso', '0 11 * * *'");
    expect(MIGRATION).toContain("perform cron.schedule('vigia-calendario', '7,37 9-21 * * *'");
    expect(MIGRATION).toContain("body := jsonb_build_object('acao', 'vigia_do_calendario_interno')");
    expect(AGENTE).toContain('acao === "vigia_do_calendario_interno") return await vigiaDoCalendarioInterno(servico, corpo);');
  });

  it("a tela é só da equipe; os fatos e o preparo só pela chave de serviço", () => {
    expect(corpoDaFuncao(MIGRATION, "resumo_do_dia")).toContain("not coalesce(public.is_staff(auth.uid()), false)");
    expect(MIGRATION).toContain("revoke all on function public.vigia_calendario_fatos(timestamptz) from public, anon, authenticated;");
    expect(MIGRATION).toContain("revoke all on function public.resumo_do_dia_interno() from public, anon, authenticated;");
  });
});

// ─── 7. Faxina: simula sem alterar ──────────────────────────────

describe("faxina simula sem alterar e encerra sem apagar", () => {
  const faxina = corpoDaFuncao(FAXINA, "faxina_das_tarefas");
  const candidatos = corpoDaFuncao(FAXINA, "faxina_das_tarefas_candidatos");

  it("simular é o padrão e toda escrita fica dentro do 'não simular'", () => {
    expect(FAXINA).toContain("create or replace function public.faxina_das_tarefas(_simular boolean default true)");
    const bloco = faxina.indexOf("if not coalesce(_simular, true) then");
    const fim = faxina.indexOf("end if;", bloco);
    expect(bloco).toBeGreaterThan(0);
    const escritas = [...faxina.matchAll(/\b(insert into|update public\.|delete from|truncate|create temporary)/g)].map((m) => m.index!);
    expect(escritas.length).toBeGreaterThan(0);
    for (const i of escritas) expect(i > bloco && i < fim, `escrita fora do bloco em ${i}`).toBe(true);
    expect(candidatos).toMatch(/\bstable\b/);
    expect(candidatos).not.toMatch(/\b(insert|update|delete)\s/i);
  });

  it("encerra sem apagar: tarefa ganha deleted_at, vínculo vira parado, cópia com o motivo para desfazer", () => {
    expect(faxina).not.toMatch(/delete\s+from/i);
    expect(faxina).toContain("update public.tasks t set deleted_at = now()");
    expect(faxina).toContain("set status = 'parado'");
    expect(faxina).toContain("insert into app_private.arquivo_limpeza (lote, tabela, acao, linha)");
    expect(faxina).toContain("'motivo_da_faxina'");
  });

  it("os quatro motivos e o que fica sempre", () => {
    for (const motivo of ["'duplicada'", "'vencida_automatica'", "'sem_dono_sem_prazo'", "'vinculo_parado'", "'vinculo_sem_tarefa'", "'vinculo_de_tarefa_concluida'", "'vinculo_de_tarefa_encerrada'"]) {
      expect(candidatos).toContain(motivo);
    }
    expect(candidatos).toContain("not like 'client_request:%'");
    expect(candidatos).toContain("<> 'client_feedback'");
    expect(candidatos).toContain("<> 'vigia:calendario'");
    expect(candidatos).toContain("o.created_at < now() - interval '14 days'");
    expect(candidatos).toContain("o.due_date < (select d from hoje) - 7");
    expect(faxina).toContain("has_role(auth.uid(), 'admin'::public.app_role)");
    expect(FAXINA).not.toMatch(/cron\.schedule/);
  });
});

// ─── 8. create_task do MCP: "Cliente · Área · assunto" ──────────

type Consulta = { tabela: string; op: string; valor?: unknown; filtros: Array<[string, string, unknown]> };
function bancoFalso(responder: (q: Consulta) => { data: unknown; error: unknown }) {
  const consultas: Consulta[] = [];
  const from = (tabela: string) => {
    const q: Consulta = { tabela, op: "", filtros: [] };
    consultas.push(q);
    const b: Record<string, unknown> = {};
    const filtro = (nome: string) => (col: string, v?: unknown) => { q.filtros.push([nome, col, v]); return b; };
    Object.assign(b, {
      select: () => { if (!q.op) q.op = "select"; return b; },
      insert: (v: unknown) => { q.op = "insert"; q.valor = v; return b; },
      update: (v: unknown) => { q.op = "update"; q.valor = v; return b; },
      eq: filtro("eq"), neq: filtro("neq"), in: filtro("in"), is: filtro("is"), gte: filtro("gte"), gt: filtro("gt"), lt: filtro("lt"),
      contains: filtro("contains"), not: (c: string, o: string, v: unknown) => { q.filtros.push(["not", c, [o, v]]); return b; },
      order: () => b, limit: () => b, maybeSingle: () => b, single: () => b,
      then: (ok: (v: unknown) => unknown, erro?: (e: unknown) => unknown) => Promise.resolve(responder(q)).then(ok, erro),
    });
    return b;
  };
  return { consultas, banco: { from, rpc: async () => ({ data: null, error: null }) } };
}
function servicoDeEscrita(responder: (q: Consulta) => { data: unknown; error: unknown }) {
  const falso = bancoFalso(responder);
  const js = transpileModule(ler("supabase/functions/_shared/mcp-write-services.ts"), { compilerOptions: { module: ModuleKind.CommonJS, target: ScriptTarget.ES2022 } }).outputText;
  const deps: Record<string, unknown> = {
    "https://esm.sh/@supabase/supabase-js@2.45.4": { createClient: () => falso.banco },
    "https://esm.sh/zod@3.23.8": zod,
    "./mcp-security.ts": seguranca,
    "./mcp-client-id-guard.ts": guardaDoCliente,
  };
  const exp: Record<string, any> = {};
  new Function("exports", "require", "Deno", js)(exp, (n: string) => {
    if (!(n in deps)) throw new Error(`Unexpected dependency: ${n}`);
    return deps[n];
  }, { env: { get: (k: string) => (k === "SUPABASE_URL" ? "https://x.supabase.co" : k === "SUPABASE_SERVICE_ROLE_KEY" ? "chave" : undefined) } });
  return { ...falso, mod: exp };
}
const PROJETO = "44444444-4444-4444-8444-444444444444";
const CTX = { keyId: "532d49bb-9b15-427f-bada-ce4e10bb5092", origin: "mcp", correlationId: "c1", dataScope: { unrestricted: true, clientIds: [], principalUserId: null, source: "api_key" } };

describe("create_task do MCP nasce 'Cliente · Área · assunto'", () => {
  const { mod } = servicoDeEscrita(() => ({ data: [], error: null }));

  it("prefixa o cliente e a área (pelo tipo de entrega ou pelo assunto) só quando falta", () => {
    expect(mod.tituloNoPadraoDaCasa("Pausar conjunto com CPL alto", "Verzelo - Jardins e Poda de árvores")).toBe("Verzelo - Jardins e Poda de árvores · Tráfego · Pausar conjunto com CPL alto");
    expect(mod.tituloNoPadraoDaCasa("Softy — retomar mensagens", "Softy Móveis")).toBe("Softy Móveis · Operação · Retomar mensagens");
    expect(mod.tituloNoPadraoDaCasa("ACE-275 | Meta: arquivar anúncio", "AcelerIQ")).toBe("Aceleriq · Tráfego · ACE-275 | Meta: arquivar anúncio");
    expect(mod.tituloNoPadraoDaCasa("Revisar copy", "Stop Informatica", "carousel")).toBe("Stop Informatica · Conteúdo · Revisar copy");
    expect(mod.tituloNoPadraoDaCasa("Stop Informatica · Site · Trocar banner", "Stop Informatica")).toBe("Stop Informatica · Site · Trocar banner");
    expect(mod.tituloNoPadraoDaCasa("Sem cliente", null)).toBe("Sem cliente");
  });

  it("grava o título no padrão e reconhece a tarefa antiga pelo assunto", async () => {
    const criar = servicoDeEscrita((q) => {
      if (q.tabela === "projects") return { data: { id: PROJETO, client_id: CLIENTE, deleted_at: null }, error: null };
      if (q.tabela === "profiles") return { data: { company_name: "Verzelo", full_name: null }, error: null };
      if (q.tabela === "tasks" && q.op === "insert") return { data: { id: "t-nova" }, error: null };
      return { data: [], error: null };
    });
    await criar.mod.createTask(criar.mod.createTaskSchema.parse({ project_id: PROJETO, title: "Relatório semanal", idempotency_key: "chave-padrao-1" }), CTX);
    const insert = criar.consultas.find((q) => q.tabela === "tasks" && q.op === "insert")!;
    expect((insert.valor as Record<string, unknown>).title).toBe("Verzelo · Relatório · Relatório semanal");

    const antiga = servicoDeEscrita((q) => {
      if (q.tabela === "projects") return { data: { id: PROJETO, client_id: CLIENTE, deleted_at: null }, error: null };
      if (q.tabela === "profiles") return { data: { company_name: "Verzelo", full_name: null }, error: null };
      if (q.tabela === "tasks" && q.op === "select") return { data: [{ id: "t-velha", title: "Verzelo — relatório  semanal", status: "todo" }], error: null };
      return { data: [], error: null };
    });
    const r = await antiga.mod.createTask(antiga.mod.createTaskSchema.parse({ project_id: PROJETO, title: "Relatório semanal", idempotency_key: "chave-padrao-2" }), CTX);
    expect(r).toMatchObject({ ja_existia: true, record: { id: "t-velha" } });
    expect(antiga.consultas.find((q) => q.tabela === "tasks" && q.op === "insert")).toBeUndefined();
  });
});
