/**
 * Mesa Foto, SEPARAR EM CAMADAS (08/12/2026): o Nano Banana 3 decompõe uma
 * foto em camadas editáveis. Devolve o fundo refeito atrás dos objetos e cada
 * objeto ou texto como PNG transparente (RGBA), todos no tamanho da foto, numa
 * chamada só (o OpenRouter manda várias imagens em message.images).
 *
 * Ação (POST { acao, ... } na função mesa-foto; resposta com fôlego):
 * - camadas_separar { client_id, imagem_id, resolucao?: '1K'|'2K'|'4K', pedido?: string }
 *   ou, para a arte (lâmina) do Estúdio da Mesa: { trabalho_id, ordem, versao?, resolucao?, pedido? }
 *   (sem versao: a última da lâmina). A arte não muda; as camadas vão para o acervo com
 *   as tags 'lamina', 'trabalho:<id>' e 'lamina:<ordem>:v<versao>'.
 *     -> { camadas: [{ ordem, papel: 'fundo'|'camada', imagem, url }], grupo, custo_usd, saldo_usd, uso_id, modelo_id }
 *
 * A original nunca muda: cada camada entra no acervo como derivada
 * (derivada_de = a foto), tags 'camadas', 'camadas:<grupo>', 'camada:<n>' e,
 * nas transparentes, 'sem_fundo' (o Estúdio já trata como recorte). A
 * carteira é a do motor (chamarImagem): saldo conferido antes, custo do
 * provedor registrado depois, uma cobrança pela decomposição inteira.
 */

import { chamarImagem, type Resolucao } from "../_shared/ia-motor.ts";
import { ErroDeRegra, extensaoDe, limpo, sha256Hex, UUID } from "./calculos.ts";
import type { Chamador, FerramentasDaMesa, ImagemDoAcervoLida } from "./ferramentas.ts";
import { dimensoesDoCabecalho } from "./modulos/ferramentas-imagem.ts";

export const MODELO_DAS_CAMADAS = "openrouter:google/gemini-nano-banana-3";
export const ACOES_LONGAS_DAS_CAMADAS = ["camadas_separar", "camadas_salvar", "camadas_versao_da_lamina"];
const PASTA = "Mesa Foto / Camadas";
const LADO_DA_ENTRADA = 2048;
const MAX_CAMADAS = 12;

/** Pedido ao modelo: fundo limpo + cada elemento separado, sem redesenhar nada. */
export function promptDasCamadas(pedido?: string): string {
  const extra = limpo(String(pedido ?? ""), 400);
  return [
    "Decompose the layers in this image.",
    "Return the clean background first (fill in what was behind the objects), then each distinct object and each text block as a separate transparent PNG layer.",
    "Every layer must have exactly the same canvas size and aspect ratio as the input image, with each element at exactly the same position and scale it has in the input, so that stacking the layers reproduces the input image. Do not crop, recenter, rescale or rearrange anything.",
    "Keep every pixel of the subjects exactly as in the original: do not redraw, restyle, retouch or add anything.",
    "Order the element layers from back to front. Also write one line of text in this exact format, one short Brazilian Portuguese name per layer in the same order as the images: LAYERS: Fundo | <name> | <name> (for example: LAYERS: Fundo | Título | Xícara | Croissant).",
    extra ? `Layer guidance from the user: ${extra}` : "",
  ].filter(Boolean).join(" ");
}

/**
 * Nomes que o Nano Banana 3 deu às camadas ("LAYERS: Fundo | Título | Xícara").
 * Sem a linha, volta vazio e a tela chama de "Elemento N".
 */
export function nomesDasCamadas(texto?: string | null): string[] {
  const m = /LAYERS\s*:\s*([^\r\n]+)/i.exec(String(texto ?? ""));
  if (!m) return [];
  return m[1].split("|").map((n) => n.replace(/[*_`"()<>[\]]/g, "").trim().slice(0, 40)).map((n) => (n ? n.charAt(0).toUpperCase() + n.slice(1) : ""));
}

/**
 * 1K por padrão (08/12): em 2K o OpenRouter devolve ~70 MB de JSON (4 camadas em
 * base64) e a função estoura a memória (SyntaxError no parse). Em 1K: ~19 MB, ~26 s,
 * ~US$ 0,14. 2K só quando pedido; 4K não (não cabe).
 */
export function lerResolucaoDasCamadas(v: unknown): Resolucao {
  return v === "2K" ? "2K" : "1K";
}

/** Imagem enviada pelo editor (data URL ou base64): PNG ou JPEG, até 15 MB. */
export function imagemDoEditor(v: unknown): { bytes: Uint8Array; mime: string } {
  const bruto = String(v ?? "").replace(/^data:[^;]+;base64,/, "").replace(/\s+/g, "");
  if (!bruto || bruto.length > 21_000_000) throw new ErroDeRegra(400, "imagem_invalida", "Envie a imagem editada (PNG ou JPEG, até 15 MB).");
  let bytes: Uint8Array;
  try {
    bytes = Uint8Array.from(atob(bruto), (c) => c.charCodeAt(0));
  } catch {
    throw new ErroDeRegra(400, "imagem_invalida", "A imagem editada não veio em base64.");
  }
  const png = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  const jpg = bytes[0] === 0xff && bytes[1] === 0xd8;
  if (!png && !jpg) throw new ErroDeRegra(400, "imagem_invalida", "A imagem editada precisa ser PNG ou JPEG.");
  return { bytes, mime: png ? "image/png" : "image/jpeg" };
}

/** PNG com canal alfa (tipo de cor 4 ou 6 no IHDR): é camada transparente. */
export function pngComAlfa(b: Uint8Array): boolean {
  return b.length > 26 && b[0] === 0x89 && b[1] === 0x50 && (b[25] === 6 || b[25] === 4);
}

export function acoesDasCamadas(f: FerramentasDaMesa) {
  const db = () => f.servico();

  type Origem = {
    clientId: string;
    img: Pick<ImagemDoAcervoLida, "storage_bucket" | "storage_path" | "nome" | "largura" | "altura" | "categoria" | "kit_id" | "tags">;
    /** Foto do acervo (derivada_de) ou null quando a origem é a arte do Estúdio. */
    derivadaDe: string | null;
    pastaDaChave: string;
    tagsDaOrigem: string[];
  };

  /** Arte (lâmina) do Estúdio da Mesa: estudio_trabalhos.cards[], bucket mesa. */
  async function origemDaLamina(ch: Chamador, corpo: Record<string, unknown>): Promise<Origem> {
    const trabalhoId = String(corpo.trabalho_id ?? "").trim();
    if (!UUID.test(trabalhoId)) throw new ErroDeRegra(400, "trabalho_invalido", "trabalho_id precisa ser um UUID.");
    const { data, error } = await db().from("estudio_trabalhos").select("id, client_id, cards").eq("id", trabalhoId).maybeSingle();
    if (error) throw new ErroDeRegra(503, "trabalho_indisponivel", "Não foi possível ler o trabalho do estúdio.");
    const t = data as { id: string; client_id: string; cards: unknown } | null;
    if (!t) throw new ErroDeRegra(404, "trabalho_inexistente", "Trabalho do estúdio não encontrado.");
    await f.garantirAcesso(ch, t.client_id);
    const ordem = Number(corpo.ordem);
    const cards = (Array.isArray(t.cards) ? t.cards : []) as Array<{ ordem: number; versao: number; storage_path: string }>;
    const daLamina = cards.filter((c) => c && c.ordem === ordem && typeof c.storage_path === "string" && c.storage_path);
    if (!daLamina.length) throw new ErroDeRegra(404, "lamina_sem_arte", "Esta lâmina ainda não tem arte gerada.");
    const versao = Number(corpo.versao);
    const card = Number.isFinite(versao) && versao > 0
      ? daLamina.find((c) => c.versao === versao)
      : daLamina.reduce((a, b) => (b.versao > a.versao ? b : a));
    if (!card) throw new ErroDeRegra(404, "versao_inexistente", "Esta versão da lâmina não existe.");
    return {
      clientId: t.client_id,
      img: { storage_bucket: "mesa", storage_path: card.storage_path, nome: `Lâmina ${card.ordem} v${card.versao}`, largura: null, altura: null, categoria: null, kit_id: null, tags: [] },
      derivadaDe: null,
      pastaDaChave: `lamina-${t.id.slice(0, 8)}-${card.ordem}-v${card.versao}`,
      tagsDaOrigem: ["lamina", `trabalho:${t.id}`, `lamina:${card.ordem}:v${card.versao}`],
    };
  }

  async function origemDoAcervo(ch: Chamador, corpo: Record<string, unknown>): Promise<Origem> {
    const clientId = String(corpo.client_id ?? "").trim();
    await f.garantirAcesso(ch, clientId);
    const imagemId = String(corpo.imagem_id ?? "").trim();
    if (!UUID.test(imagemId)) throw new ErroDeRegra(400, "imagem_id_invalido", "imagem_id precisa ser um UUID.");
    const [img] = await f.lerImagens(clientId, [imagemId]);
    if (!img) throw new ErroDeRegra(404, "imagem_inexistente", "Esta imagem não está no acervo do cliente.");
    return { clientId, img, derivadaDe: img.id, pastaDaChave: img.id, tagsDaOrigem: [] };
  }

  async function separar(ch: Chamador, corpo: Record<string, unknown>): Promise<Response> {
    const { clientId, img, derivadaDe, pastaDaChave, tagsDaOrigem } = corpo.trabalho_id
      ? await origemDaLamina(ch, corpo)
      : await origemDoAcervo(ch, corpo);

    const entrada = await f.baixarReduzida(img.storage_bucket, img.storage_path, LADO_DA_ENTRADA, img.nome);
    const medida = img.largura && img.altura ? { largura: img.largura, altura: img.altura } : dimensoesDoCabecalho(entrada.bytes);
    const tamanhoDaOrigem = medida ? `${medida.largura}x${medida.altura}` : "1088x1360";
    const grupo = crypto.randomUUID();
    const saida = await chamarImagem({
      clientId,
      modeloId: MODELO_DAS_CAMADAS,
      prompt: promptDasCamadas(corpo.pedido as string | undefined),
      referencias: [entrada],
      qualidade: "alta",
      // Proporção da origem SEMPRE (08/12: sem ela a lâmina 4:5 saía em 1:1 e o modelo recompunha tudo fora do lugar).
      tamanho: tamanhoDaOrigem,
      resolucao: lerResolucaoDasCamadas(corpo.resolucao),
      mesmoModelo: true,
      referencia: { tipo: "camadas", id: grupo },
      criadoPor: ch.userId,
      tarefa: "estudio",
      agente: "gerador_imagem",
    }).catch((e) => {
      console.error("[mesa-foto] camadas: o gerador falhou", { nome: e instanceof Error ? e.name : "?", msg: e instanceof Error ? e.message.slice(0, 200) : "" });
      throw e;
    });

    const todas = [{ bytes: saida.png, mime: saida.mime }, ...(saida.extras ?? [])].slice(0, MAX_CAMADAS);
    const nomes = nomesDasCamadas(saida.texto);
    const herdadas = (img.tags ?? []).filter((t) => !/^(upscale|sem_fundo|preparo:|fundo:|motor:|camada|camadas)/.test(t));
    const gravadas: Array<{ ordem: number; papel: "fundo" | "camada"; imagem: ImagemDoAcervoLida & { url: string | null }; url: string | null }> = [];
    for (let i = 0; i < todas.length; i++) {
      const c = todas[i];
      const alfa = pngComAlfa(c.bytes);
      const papel: "fundo" | "camada" = i === 0 && !alfa ? "fundo" : "camada";
      const dim = dimensoesDoCabecalho(c.bytes);
      const caminho = `${clientId}/foto/camadas/${pastaDaChave}/${grupo.slice(0, 8)}-${String(i).padStart(2, "0")}-${papel}.${extensaoDe(c.mime)}`;
      await f.salvarNoMesa(caminho, c.bytes, c.mime);
      const { data, error } = await db().from("cliente_imagens").insert({
        client_id: clientId,
        origem: "mesa_foto",
        storage_bucket: "mesa",
        storage_path: caminho,
        nome: limpo(`${img.nome} (${papel === "fundo" ? "fundo" : nomes[i] && !/^fundo$/i.test(nomes[i]) ? nomes[i] : `camada ${i}`})`, 160),
        pasta: PASTA,
        categoria: img.categoria,
        tags: Array.from(new Set([...herdadas, ...tagsDaOrigem, "mesa_foto", "camadas", `camadas:${grupo}`, `camada:${i}`, ...(alfa ? ["sem_fundo"] : []), "motor:google/gemini-nano-banana-3"])),
        descricao: limpo(papel === "fundo"
          ? "Fundo refeito pelo Nano Banana 3 atrás dos objetos (separar em camadas). Confira as áreas reconstruídas."
          : "Camada transparente separada pelo Nano Banana 3, no tamanho e posição da foto original.", 1000),
        derivada_de: derivadaDe,
        gerada: papel === "fundo",
        modo: "preservar",
        kit_id: img.kit_id,
        sha256: await sha256Hex(c.bytes),
        largura: dim?.largura ?? null,
        altura: dim?.altura ?? null,
        aprovada: false,
      }).select(f.camposImagem).single();
      if (error || !data) {
        await db().storage.from("mesa").remove([caminho]).catch(() => {});
        // Mesmo arquivo já no acervo (sha256 único): segue sem duplicar.
        if ((error as { code?: string } | null)?.code === "23505") continue;
        throw new ErroDeRegra(503, "gravacao_falhou", `As camadas foram geradas e cobradas, mas a camada ${i} não entrou no acervo.`, {
          uso_id: saida.usoId,
          custo_usd: saida.custoUsd,
          gravadas: gravadas.length,
        });
      }
      const lida = data as unknown as ImagemDoAcervoLida;
      const url = await f.urlAssinada(lida.storage_bucket, lida.storage_path);
      gravadas.push({ ordem: i, papel, imagem: { ...lida, url }, url });
    }

    return f.json({
      camadas: gravadas,
      grupo,
      modelo_id: saida.modeloId,
      custo_usd: saida.custoUsd,
      saldo_usd: saida.saldoUsd,
      uso_id: saida.usoId,
      avisos: [
        ...(saida.avisos ?? []),
        ...(todas.length < 2 ? ["O modelo devolveu uma imagem só: a foto pode não ter elementos separáveis."] : []),
      ],
    });
  }

  /** Camadas já separadas desta origem (o grupo mais novo): reabrir o editor sem pagar de novo. */
  async function listar(ch: Chamador, corpo: Record<string, unknown>): Promise<Response> {
    const o = corpo.trabalho_id ? await origemDaLamina(ch, corpo) : await origemDoAcervo(ch, corpo);
    let q = db().from("cliente_imagens").select(f.camposImagem).eq("client_id", o.clientId).eq("ativa", true).contains("tags", ["camadas"]);
    // Lâmina: qualquer versão da mesma lâmina (editar de novo depois de salvar a versão nova).
    q = o.derivadaDe ? q.eq("derivada_de", o.derivadaDe) : q.contains("tags", [o.tagsDaOrigem[1]]);
    const { data, error } = await q.order("criado_em", { ascending: false }).limit(120);
    if (error) throw new ErroDeRegra(503, "acervo_indisponivel", "Não foi possível ler o acervo do cliente.");
    const prefixoDaLamina = o.derivadaDe ? null : o.tagsDaOrigem[2].replace(/v\d+$/, "");
    const lista = ((data ?? []) as unknown as ImagemDoAcervoLida[])
      .filter((i) => !prefixoDaLamina || (i.tags ?? []).some((t) => t.startsWith(prefixoDaLamina)));
    const grupoDe = (i: ImagemDoAcervoLida) => (i.tags ?? []).find((t) => t.startsWith("camadas:"))?.slice(8) ?? "";
    const grupo = lista.length ? grupoDe(lista[0]) : "";
    const ordemDe = (i: ImagemDoAcervoLida) => Number((i.tags ?? []).find((t) => t.startsWith("camada:"))?.slice(7) ?? 0);
    const doGrupo = lista.filter((i) => grupo && grupoDe(i) === grupo).sort((a, b) => ordemDe(a) - ordemDe(b));
    const camadas = await Promise.all(doGrupo.map(async (i) => {
      const url = await f.urlAssinada(i.storage_bucket, i.storage_path);
      const ordem = ordemDe(i);
      return { ordem, papel: ordem === 0 && (i.tags ?? []).indexOf("sem_fundo") < 0 ? "fundo" : "camada", imagem: { ...i, url }, url };
    }));
    const origem = await f.urlAssinada(o.img.storage_bucket, o.img.storage_path);
    return f.json({ camadas, grupo, origem_url: origem, custo_usd: 0 });
  }

  /** Composição do editor (Mesa Foto): vira uma imagem nova no acervo; a original e as camadas ficam. */
  async function salvar(ch: Chamador, corpo: Record<string, unknown>): Promise<Response> {
    const o = await origemDoAcervo(ch, corpo);
    const { bytes, mime } = imagemDoEditor(corpo.imagem);
    const dim = dimensoesDoCabecalho(bytes);
    const caminho = `${o.clientId}/foto/camadas/${o.pastaDaChave}/editada-${crypto.randomUUID().slice(0, 8)}.${extensaoDe(mime)}`;
    await f.salvarNoMesa(caminho, bytes, mime);
    const herdadas = (o.img.tags ?? []).filter((t) => !/^(upscale|sem_fundo|preparo:|fundo:|motor:|camada|camadas)/.test(t));
    const { data, error } = await db().from("cliente_imagens").insert({
      client_id: o.clientId,
      origem: "mesa_foto",
      storage_bucket: "mesa",
      storage_path: caminho,
      nome: limpo(`${o.img.nome} (editada nas camadas)`, 160),
      pasta: PASTA,
      categoria: o.img.categoria,
      tags: Array.from(new Set([...herdadas, "mesa_foto", "editada_nas_camadas"])),
      descricao: "Composição feita no editor de camadas (mover, redimensionar, excluir elementos). A original não mudou.",
      derivada_de: o.derivadaDe,
      gerada: false,
      modo: "preservar",
      kit_id: o.img.kit_id,
      sha256: await sha256Hex(bytes),
      largura: dim?.largura ?? null,
      altura: dim?.altura ?? null,
      aprovada: false,
    }).select(f.camposImagem).single();
    if (error || !data) {
      await db().storage.from("mesa").remove([caminho]).catch(() => {});
      if ((error as { code?: string } | null)?.code === "23505") throw new ErroDeRegra(409, "sem_mudanca", "Esta composição é igual a uma imagem que já está no acervo.");
      throw new ErroDeRegra(503, "gravacao_falhou", "A imagem editada não entrou no acervo. Tente de novo.");
    }
    const lida = data as unknown as ImagemDoAcervoLida;
    const url = await f.urlAssinada(lida.storage_bucket, lida.storage_path);
    return f.json({ imagem: { ...lida, url }, url, custo_usd: 0 });
  }

  /**
   * A arte recomposta no editor vira a VERSÃO SEGUINTE da lâmina do Estúdio (a anterior fica;
   * "desfazer versão" volta). Mora aqui e não no estudio-arte porque ele está no limite de 5 MB
   * do deploy. Grava igual ao estudio-arte: mesmo caminho no bucket, versão acrescentada com
   * trava otimista em atualizado_em, conferência pendente, custo zero.
   */
  async function versaoDaLamina(ch: Chamador, corpo: Record<string, unknown>): Promise<Response> {
    const trabalhoId = String(corpo.trabalho_id ?? "").trim();
    if (!UUID.test(trabalhoId)) throw new ErroDeRegra(400, "trabalho_invalido", "trabalho_id precisa ser um UUID.");
    const ordem = Number(corpo.ordem);
    if (!Number.isInteger(ordem) || ordem < 1) throw new ErroDeRegra(400, "ordem_invalida", "Diga qual lâmina (ordem).");
    const { bytes, mime } = imagemDoEditor(corpo.imagem);
    type Versao = { ordem: number; versao: number; storage_path: string };
    type T = { id: string; client_id: string; cards: Versao[] | null; status: string | null; entrega_status: string | null; atualizado_em: string };
    const ler = async (): Promise<T> => {
      const { data, error } = await db().from("estudio_trabalhos").select("id, client_id, cards, status, entrega_status, atualizado_em").eq("id", trabalhoId).maybeSingle();
      if (error) throw new ErroDeRegra(503, "trabalho_indisponivel", "Não foi possível ler o trabalho do estúdio.");
      if (!data) throw new ErroDeRegra(404, "trabalho_inexistente", "Trabalho do estúdio não encontrado.");
      return data as unknown as T;
    };
    const t0 = await ler();
    await f.garantirAcesso(ch, t0.client_id);
    if (t0.status === "entregue" || t0.entrega_status === "agendado") {
      throw new ErroDeRegra(409, "trabalho_entregue", "Trabalho entregue: reabra para editar a lâmina.");
    }
    const daLamina = (t: T) => (Array.isArray(t.cards) ? t.cards : []).filter((c) => c && c.ordem === ordem);
    if (!daLamina(t0).length) throw new ErroDeRegra(409, "card_sem_versao", "Gere esta lâmina antes de editar as camadas.");
    // Mesmo caminho do estudio-arte; upsert:false acha a próxima versão livre.
    let caminho = "";
    let versao = Math.max(0, ...daLamina(t0).map((c) => c.versao)) + 1;
    for (let v = versao; v < versao + 5 && !caminho; v++) {
      const tentativa = `${t0.client_id}/estudio/${t0.id}/card-${ordem}-v${v}.png`;
      const { error } = await db().storage.from("mesa").upload(tentativa, new Blob([new Uint8Array(bytes)], { type: mime }), { contentType: mime, upsert: false });
      if (!error) {
        caminho = tentativa;
        versao = v;
      } else if (!/exist|duplicate|409/i.test(`${error.message} ${(error as { statusCode?: unknown }).statusCode ?? ""}`)) break;
    }
    if (!caminho) throw new ErroDeRegra(503, "armazenamento_falhou", "Não foi possível guardar a arte editada.");
    const nova = {
      ordem,
      versao,
      storage_path: caminho,
      origem: "ajuste",
      instrucao: limpo(String(corpo.descricao ?? ""), 300) || "Editada nas camadas (elementos movidos, redimensionados ou excluídos).",
      referencias: [],
      verificacao: { pendente: true },
      custo_usd: 0,
      uso_ids: [],
      criado_em: new Date().toISOString(),
      criado_por: ch.userId,
      modo: "camadas",
    };
    for (let tentativa = 0; tentativa < 6; tentativa++) {
      const atual = tentativa === 0 ? t0 : await ler();
      const { data, error } = await db().from("estudio_trabalhos")
        .update({ cards: [...(Array.isArray(atual.cards) ? atual.cards : []), nova] })
        .eq("id", atual.id).eq("atualizado_em", atual.atualizado_em).select("id").maybeSingle();
      if (error) break;
      if (data) {
        const url = await f.urlAssinada("mesa", caminho);
        return f.json({ trabalho_id: t0.id, ordem, versao, storage_path: caminho, url, custo_usd: 0, proximo_passo: "conferir_card" });
      }
    }
    await db().storage.from("mesa").remove([caminho]).catch(() => {});
    throw new ErroDeRegra(409, "conflito_de_gravacao", "A lâmina mudou ao mesmo tempo. Tente salvar de novo.");
  }

  return {
    acoes: { camadas_separar: separar, camadas_listar: listar, camadas_salvar: salvar, camadas_versao_da_lamina: versaoDaLamina } as Record<string, (ch: Chamador, corpo: Record<string, unknown>) => Promise<Response>>,
  };
}
