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
export const ACOES_LONGAS_DAS_CAMADAS = ["camadas_separar"];
const PASTA = "Mesa Foto / Camadas";
const LADO_DA_ENTRADA = 2048;
const MAX_CAMADAS = 12;

/** Pedido ao modelo: fundo limpo + cada elemento separado, sem redesenhar nada. */
export function promptDasCamadas(pedido?: string): string {
  const extra = limpo(String(pedido ?? ""), 400);
  return [
    "Decompose the layers in this image.",
    "Return the clean background first (fill in what was behind the objects), then each distinct object and each text block as a separate transparent PNG layer, same size and position as in the original.",
    "Keep every pixel of the subjects exactly as in the original: do not redraw, restyle, retouch or add anything.",
    extra ? `Layer guidance from the user: ${extra}` : "",
  ].filter(Boolean).join(" ");
}

export function lerResolucaoDasCamadas(v: unknown): Resolucao {
  return v === "1K" || v === "4K" ? v : "2K";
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
    const grupo = crypto.randomUUID();
    const saida = await chamarImagem({
      clientId,
      modeloId: MODELO_DAS_CAMADAS,
      prompt: promptDasCamadas(corpo.pedido as string | undefined),
      referencias: [entrada],
      qualidade: "alta",
      tamanho: img.largura && img.altura ? `${img.largura}x${img.altura}` : "1024x1024",
      resolucao: lerResolucaoDasCamadas(corpo.resolucao),
      mesmoModelo: true,
      referencia: { tipo: "camadas", id: grupo },
      criadoPor: ch.userId,
      tarefa: "estudio",
      agente: "gerador_imagem",
    });

    const todas = [{ bytes: saida.png, mime: saida.mime }, ...(saida.extras ?? [])].slice(0, MAX_CAMADAS);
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
        nome: limpo(`${img.nome} (${papel === "fundo" ? "fundo" : `camada ${i}`})`, 160),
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

  return {
    acoes: { camadas_separar: separar } as Record<string, (ch: Chamador, corpo: Record<string, unknown>) => Promise<Response>>,
  };
}
