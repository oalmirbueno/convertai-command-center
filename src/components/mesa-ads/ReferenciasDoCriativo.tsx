import { HelpTooltip } from "@/components/ds";
import { useMemo, useRef, useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check, Library, Link2, Loader2, Upload } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { gravarCopiasSemEsperar } from "@/lib/miniaturas";
import { Input } from "@/components/ui/input";
import { useMesa } from "@/components/mesa/MesaContexto";
import ReferenciasDoEstudio, { type AlvoDasReferencias } from "@/components/mesa/ReferenciasDoEstudio";
import type { Trabalho } from "@/components/mesa/useItensDoMes";
import { fidelidadeDaLamina, MAX_REFERENCIAS_DE_ESTILO } from "@/components/mesa/fidelidadeDaReferencia";
import { adicionarPin, ehLinkDePin } from "@/lib/mesa/referencias";
import { chamarFuncao, textoDoErro } from "@/lib/mesa/api";
import { marcaParaGravarAgora } from "@/lib/mesa/marcas";
import {
  capaDaReferencia,
  chavesAds,
  estiloDaReferencia,
  lerReferencias,
  levarReferenciaAoEstudio,
  linkValido,
  nomeDoNicho,
  ordenarParaOCriativo,
  ordenarReferencias,
  rotuloDaOrigem,
  type ReferenciaAds,
} from "./adsApi";
import { Foto, pilula } from "./Comuns";
import { botao, juntar } from "@/components/sistema";

/** Id do estilo visual gravado na direção do criativo (mesa-ads grava { id, nome }). */
export function estiloDoTrabalho(t: Trabalho | null | undefined): string | null {
  const e = t && t.direcao ? (t.direcao as Record<string, unknown>).estilo_visual : null;
  if (typeof e === "string") return e || null;
  const id = e && typeof e === "object" ? (e as Record<string, unknown>).id : null;
  return typeof id === "string" && id ? id : null;
}

/**
 * Referências do criativo no Estúdio Ads (pedido do dono, 25/09): mandar uma
 * referência ali mesmo (enviar imagem ou colar link, Pinterest inclusive) e
 * escolher do banco de anúncios da Mesa Ads (biblioteca da agência, padrões
 * do nicho, anúncios próprios, links), além das abas de sempre do Estúdio
 * (cliente, Workspace, banco da agência e Pinterest). A escolhida entra nas
 * referências do criativo pelo "configurar" do estudio-arte e o gerador a
 * segue de perto ("referência ESCOLHIDA PELA EQUIPE"). Sem IA, sem custo.
 * Com "Também nos formatos irmãos" ligado, vale para o 4:5, o 1:1 e o
 * Stories do mesmo ângulo.
 *
 * Frente CR (27/09): o banco vem na ordem das melhores para este criativo
 * (destaque, depois as do mesmo estilo visual, depois evidência forte).
 */

/** configurar guarda no máximo 3 referências por alvo (04/12/2026: era 4, e o gerador usava 2). */
export const MAX_REFERENCIAS_DO_CRIATIVO = MAX_REFERENCIAS_DE_ESTILO;
const IMAGENS = ["png", "jpg", "jpeg", "webp"];

type FiltroDoBanco = "todas" | "cliente" | "agencia";

/** A escolhida nova entra primeiro; passa de 3, sai a mais antiga (a tela avisa, nunca calada). */
export function juntarReferencia(atuais: string[], nova: string): string[] {
  return [nova].concat(atuais.filter((x) => x !== nova)).slice(0, MAX_REFERENCIAS_DO_CRIATIVO);
}

/** 04/12/2026: a referência que saiu por passar do teto (para o aviso), ou null. */
export function referenciaQueSai(atuais: string[], nova: string): string | null {
  const juntas = [nova].concat(atuais.filter((x) => x !== nova));
  return juntas.length > MAX_REFERENCIAS_DO_CRIATIVO ? juntas[juntas.length - 1] : null;
}

export default function ReferenciasDoCriativo({
  trabalho,
  cardSelecionado,
  irmaos,
  valerParaIrmaos,
  onAtualizar,
}: {
  trabalho: Trabalho;
  cardSelecionado: Parameters<typeof ReferenciasDoEstudio>[0]["cardSelecionado"];
  /** Trabalhos dos formatos irmãos (mesmo ângulo e variação). */
  irmaos: Trabalho[];
  valerParaIrmaos: boolean;
  onAtualizar: () => void;
}) {
  const { clientId } = useMesa();
  const [alvo, setAlvo] = useState<AlvoDasReferencias>("conjunto");
  const [aba, setAba] = useState<"cliente" | "banco">("cliente");
  const [link, setLink] = useState("");
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [filtro, setFiltro] = useState<FiltroDoBanco>("todas");
  const [bancoAberto, setBancoAberto] = useState(true);
  const entrada = useRef<HTMLInputElement>(null);
  const referencias = useQuery({ queryKey: chavesAds.referencias(clientId), queryFn: () => lerReferencias(clientId) });
  const doConjunto = (trabalho.direcao && trabalho.direcao.referencias_ids) || [];

  // Frente CR: as do mesmo estilo visual do criativo vêm logo depois das em destaque (sempre trazer as melhores primeiro).
  const estiloDoCriativo = estiloDoTrabalho(trabalho);
  const banco = useMemo(() => {
    const todas = estiloDoCriativo ? ordenarParaOCriativo(referencias.data || [], estiloDoCriativo) : ordenarReferencias(referencias.data || []);
    return todas.filter((r) => (filtro === "cliente" ? r.client_id !== null : filtro === "agencia" ? r.client_id === null : true)).slice(0, 60);
  }, [referencias.data, filtro, estiloDoCriativo]);

  /** Grava a referência no criativo (e nos irmãos, se ligado). */
  const usarNoCriativo = async (estudioId: string, titulo: string) => {
    const alvos = [trabalho].concat(valerParaIrmaos ? irmaos : []);
    const saiu = referenciaQueSai((trabalho.direcao && trabalho.direcao.referencias_ids) || [], estudioId);
    let feitos = 0;
    const falhas: unknown[] = [];
    for (const t of alvos) {
      const atuais = (t.direcao && t.direcao.referencias_ids) || [];
      try {
        await chamarFuncao("estudio-arte", { acao: "configurar", trabalho_id: t.id, conjunto: { referencias_ids: juntarReferencia(atuais, estudioId) } });
        feitos += 1;
      } catch (e) {
        falhas.push(e);
      }
    }
    onAtualizar();
    if (feitos) {
      toast.success("Referência escolhida para o criativo", {
        description: `${titulo ? `${titulo}. ` : ""}${feitos > 1 ? `Vale para ${feitos} formatos deste ângulo. ` : ""}${fidelidadeDaLamina(null, trabalho.direcao) === "estilo" ? "Entra como estilo (clima, paleta, material) na próxima arte ou ajuste; para refazer o layout dela, escolha Idêntica." : "O gerador segue de perto na próxima arte ou ajuste."}${saiu ? ` Até ${MAX_REFERENCIAS_DO_CRIATIVO}: a mais antiga saiu.` : ""}`,
      });
    }
    if (falhas.length) toast.error("Referência não salva em algum formato", { description: textoDoErro(falhas[0]) });
  };

  const enviarArquivos = async (arquivos: FileList | null) => {
    if (!arquivos || !arquivos.length) return;
    setOcupado("upload");
    try {
      for (let i = 0; i < arquivos.length && i < 2; i++) {
        const f = arquivos[i];
        const ext = (f.name.split(".").pop() || "").toLowerCase();
        if (IMAGENS.indexOf(ext) < 0) {
          toast.error(`${f.name}: envie PNG, JPG ou WEBP.`);
          continue;
        }
        const id = crypto.randomUUID();
        const caminho = `${clientId}/referencias/${id}.${ext}`;
        const { error } = await supabase.storage.from("mesa").upload(caminho, f, { contentType: f.type || `image/${ext}`, upsert: false });
        if (error) throw error;
        gravarCopiasSemEsperar("mesa", caminho, f, { nome: f.name, mime: f.type });
        const { error: erroLinha } = await (supabase as any)
          .from("cliente_referencias")
          // Frente MC: referência enviada com a CME aberta é da CME (nunca vira referência da Acerbi).
          .insert({ id, client_id: clientId, origem: "upload", papel: "tecnica", storage_path: caminho, tags: ["mesa-ads"], ...marcaParaGravarAgora(clientId) });
        if (erroLinha) throw erroLinha;
        await usarNoCriativo(id, f.name);
      }
    } catch (e) {
      toast.error("Referência não enviada", { description: textoDoErro(e) });
    } finally {
      if (entrada.current) entrada.current.value = "";
      setOcupado(null);
    }
  };

  const colarLink = async (e: FormEvent) => {
    e.preventDefault();
    const url = link.trim();
    if (!linkValido(url)) {
      toast.error("Cole um link completo (https://...).");
      return;
    }
    setOcupado("link");
    try {
      if (ehLinkDePin(url)) {
        const r = await adicionarPin(clientId, url);
        await usarNoCriativo(r.id, "Pin do Pinterest");
      } else {
        const r = await levarReferenciaAoEstudio(clientId, { url });
        if (r.aviso) toast.info("Aviso do link", { description: r.aviso });
        await usarNoCriativo(r.id, r.titulo);
      }
      setLink("");
    } catch (erro) {
      toast.error("O link não virou referência", { description: textoDoErro(erro) });
    } finally {
      setOcupado(null);
    }
  };

  const usarDoBanco = async (r: ReferenciaAds) => {
    setOcupado(r.id);
    try {
      const ligada = await levarReferenciaAoEstudio(clientId, { referencia_id: r.id });
      if (ligada.aviso) toast.info("Aviso da referência", { description: ligada.aviso });
      await usarNoCriativo(ligada.id, r.titulo);
    } catch (e) {
      toast.error("Referência não levada ao criativo", { description: textoDoErro(e) });
    } finally {
      setOcupado(null);
    }
  };

  return (
    <div className="min-w-0 space-y-4">
      <section className="min-w-0 space-y-2 rounded-lg border border-border bg-background p-3" aria-label="Mandar uma referência">
        <p className="flex items-center text-[12px] font-medium">
          Mandar uma referência para este criativo
          <HelpTooltip className="ml-1">Envie a imagem ou cole o link (Pinterest, Instagram, Behance, imagem ou página). Ela entra nas escolhidas e o gerador segue de perto.</HelpTooltip>
        </p>
        {valerParaIrmaos && irmaos.length ? <p className="text-[12px] leading-snug text-muted-foreground">{`Vale também para ${irmaos.length} formato(s) irmão(s).`}</p> : null}
        <div className="flex min-w-0 flex-wrap items-center">
          <input ref={entrada} type="file" accept="image/png,image/jpeg,image/webp" multiple className="hidden" onChange={(e) => void enviarArquivos(e.target.files)} aria-label="Enviar imagem de referência" />
          <button className={juntar(botao.icone, "mb-1 mr-2 disabled:opacity-50")} type="button" disabled={ocupado !== null} onClick={() => entrada.current && entrada.current.click()} aria-label="Enviar imagem" title="Enviar imagem">
            {ocupado === "upload" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Upload className="h-4 w-4" aria-hidden="true" />}
          </button>
        </div>
        <form onSubmit={(e) => void colarLink(e)} className="flex min-w-0 items-center">
          <Input value={link} onChange={(e) => setLink(e.target.value)} placeholder="Cole o link da referência" aria-label="Link da referência" className="mr-2 h-8 min-w-0 flex-1 text-[12px]" />
          <button className={juntar(botao.icone, "shrink-0 text-primary disabled:opacity-50")} type="submit" disabled={ocupado !== null || !link.trim()} aria-label="Usar" title="Usar">
            {ocupado === "link" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Link2 className="h-4 w-4" aria-hidden="true" />}
          </button>
        </form>
      </section>

      <section className="min-w-0 rounded-lg border border-border bg-background" aria-label="Banco de anúncios">
        <button type="button" onClick={() => setBancoAberto((v) => !v)} aria-expanded={bancoAberto} className="flex w-full items-center px-3 py-2 text-left">
          <Library className="mr-1.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          <span className="min-w-0 flex-1 text-[12px] font-medium">Banco de anúncios da Mesa Ads</span>
          <span className="text-[11px] text-muted-foreground">{(referencias.data || []).length}</span>
        </button>
        {bancoAberto && (
          <div className="border-t border-border p-2">
            <div className="mb-2 flex flex-wrap" role="group" aria-label="Filtrar o banco de anúncios">
              {(["todas", "cliente", "agencia"] as FiltroDoBanco[]).map((f) => (
                <button key={f} type="button" className={pilula(filtro === f)} onClick={() => setFiltro(f)} aria-pressed={filtro === f}>
                  {f === "todas" ? "Todas" : f === "cliente" ? "Do cliente" : "Agência e nicho"}
                </button>
              ))}
            </div>
            {referencias.isLoading && <p className="px-1 text-[12px] text-muted-foreground">Carregando o banco…</p>}
            {!referencias.isLoading && !banco.length && <p className="px-1 text-[12px] text-muted-foreground">Nada aqui ainda. Traga referências na etapa Referências ou cole um link acima.</p>}
            <ul className="grid grid-cols-2 gap-2 sm:gap-3 lg:max-h-[360px] lg:overflow-y-auto lg:overscroll-contain">
              {banco.map((r) => {
                const capa = capaDaReferencia(r);
                const estilo = estiloDaReferencia(r);
                return (
                  <li key={r.id} className="min-w-0 overflow-hidden rounded-md border border-border bg-card">
                    <div className="relative w-full" style={{ paddingTop: "100%" }}>
                      <div className="absolute inset-0">
                        {capa ? (
                          <Foto src={capa} alt={r.titulo} className="h-full w-full" />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center bg-muted/60 p-2 text-center text-[11px] leading-snug text-foreground/80">
                            {r.ficha.gancho_verbal ? `“${String(r.ficha.gancho_verbal)}”` : rotuloDaOrigem(r.origem)}
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="p-1.5">
                      <p className="truncate text-[12px] font-medium" title={r.titulo}>{r.titulo}</p>
                      <p className="truncate text-[11px] text-muted-foreground">
                        {r.client_id ? rotuloDaOrigem(r.origem) : nomeDoNicho(r) || "Agência"}
                        {estilo ? ` · ${estilo}` : ""}
                        {estiloDoCriativo && estilo === estiloDoCriativo ? " · mesmo estilo" : ""}
                      </p>
                      <button className={juntar(botao.icone, "mt-1 disabled:opacity-50")} type="button" disabled={ocupado !== null} onClick={() => void usarDoBanco(r)} aria-label="Usar neste criativo" title="Usar neste criativo">
                        {ocupado === r.id ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Check className="h-4 w-4" aria-hidden="true" />}
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </section>

      <p className="text-[11px] text-muted-foreground">
        Escolhidas agora: {doConjunto.length} de {MAX_REFERENCIAS_DO_CRIATIVO}. Abaixo, as do cliente, do Workspace, do banco da agência e do Pinterest.
      </p>
      <ReferenciasDoEstudio
        trabalho={trabalho}
        cardSelecionado={cardSelecionado}
        alvo={alvo}
        onAlvo={setAlvo}
        aba={aba}
        onAba={setAba}
        onAtualizar={onAtualizar}
        fidelidadeVisual
      />
    </div>
  );
}
