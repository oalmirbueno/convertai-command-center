import { useEffect, useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Bookmark, Camera, Circle, FileText, Lightbulb, Loader2, Palette, RefreshCw, RotateCcw, ScrollText, WandSparkles } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { chamarFuncao, dataEHora, padraoDoContexto, TAMANHOS, textoDoErro } from "@/lib/mesa/api";
import { AvisoDeErro, BotaoComCusto, avisarCustoReal } from "./Custo";
import CartaoMarca, { ChipsDaPaleta } from "./ContextoCartaoMarca";
import FotosDoCliente from "./ContextoFotos";
import GaleriaDeReferencias from "./ContextoGaleriaDeReferencias";
import { BarraDoScore } from "./ContextoHub";
// Frente AP (27/09): o que o painel aprendeu com as entregas, os ajustes, as reprovações e os números reais.
import ContextoAprendizados, { SeletorDaOrigem, useAprendizadosDoCliente, type FiltroDosAprendizados } from "./ContextoAprendizados";
import { aprendizadosDoPainel, resumoDosAprendizados } from "./aprendizadosDoPainel";
import { useMesa } from "./MesaContexto";
import type { ParteDoContexto } from "./AbaContexto";
// Frente MC (29/09): tudo aqui é da marca aberta no topo (CME mostra e grava só o da CME).
import { gravarNoKit, useKitDaMesa } from "./kitDaMesa";
import SugestaoDoKitDaMarca from "./ContextoSugestaoDaMarca";
import { fotoDaMarcaAberta, linhaDaMarca } from "../../../supabase/functions/_shared/heranca-da-marca";
import AjudaRecolhida from "@/components/sistema/AjudaRecolhida";
import CabecalhoDePagina from "@/components/sistema/CabecalhoDePagina";
import Etapas from "@/components/sistema/Etapas";
import Painel from "@/components/sistema/Painel";
import { botao, juntar, lista, superficie, texto } from "@/components/sistema/estilos";
import {
  chaveDasReferencias,
  chaveDoAcervo,
  temTexto,
  useAcervo,
  useFontesDoCliente,
  useInvalidarContexto,
  useLeituraDoContexto,
  useReferenciasDoCliente,
  scoreDoConsolidado,
  type KitDoContexto,
  type RespostaDoMontar,
  type SugestaoDaMarcaMontada,
  type SugestoesDoContexto,
} from "./contextoDoCliente";
import { linhasDasDiretrizesParaTela } from "../../../supabase/functions/_shared/diretrizes-da-marca";

// ------------------------------------------------------------------ checklist

export type SituacaoDoItem = "feito" | "parcial" | "falta" | "carregando";

/** Âncoras das seções da aba (o chip do checklist rola até a seção). */
export type SecaoDoContexto = "ctx-marca" | "ctx-referencias" | "ctx-fotos" | "ctx-consolidado" | "ctx-documentos";

export interface ItemDoChecklist {
  chave: string;
  rotulo: string;
  situacao: SituacaoDoItem;
  detalhe: string;
  secao: SecaoDoContexto;
}

export interface EntradaDoChecklist {
  kit: KitDoContexto | null | undefined;
  /** null: ainda lendo. */
  fontes: { papel: string; nome: string }[] | null;
  referencias: { total: number; semLeitura: number } | null;
  acervo: { ativas: number; semDescricao: number } | null;
  documentos: { total: number; identidade: number } | null;
}

/**
 * O que o contexto do cliente já tem e o que falta, em oito itens curtos.
 * Cada item diz de onde vem (a seção da aba); o que ainda está lendo aparece
 * como "carregando" em vez de "falta".
 */
export function montarChecklist(e: EntradaDoChecklist): ItemDoChecklist[] {
  const kit = e.kit || null;
  const paleta = kit && Array.isArray(kit.paleta) ? kit.paleta : [];
  const temLogo = !!(kit && (kit.logo_path || kit.logo_file_id));
  const temAlt = !!(kit && (kit.logo_alt_path || kit.logo_alt_file_id));
  const fontes = e.fontes;
  const temTitulo = !!fontes && fontes.some((f) => f.papel === "titulo");
  const temTextoFonte = !!fontes && fontes.some((f) => f.papel === "texto");
  const refs = e.referencias;
  const acervo = e.acervo;
  const docs = e.documentos;
  return [
    {
      chave: "logo",
      rotulo: "Logo",
      situacao: temLogo ? (temAlt ? "feito" : "parcial") : "falta",
      detalhe: temLogo ? (temAlt ? "Principal e alternativa definidas." : "Falta a logo alternativa.") : "Escolha a logo em qualquer pasta.",
      secao: "ctx-marca",
    },
    {
      chave: "paleta",
      rotulo: "Paleta",
      situacao: paleta.length >= 2 ? "feito" : paleta.length === 1 ? "parcial" : "falta",
      detalhe: paleta.length ? `${paleta.length} ${paleta.length === 1 ? "cor" : "cores"}.` : "Nenhuma cor definida.",
      secao: "ctx-marca",
    },
    {
      chave: "fontes",
      rotulo: "Fontes",
      situacao: !fontes ? "carregando" : temTitulo && temTextoFonte ? "feito" : fontes.length ? "parcial" : "falta",
      detalhe: !fontes
        ? "Lendo as fontes..."
        : fontes.length
          ? `${fontes.map((f) => f.nome).join(", ")}.${temTitulo && temTextoFonte ? "" : temTitulo ? " Falta a de texto." : " Falta a de título."}`
          : "Sem fonte de título e de texto.",
      secao: "ctx-marca",
    },
    {
      chave: "estilo",
      rotulo: "Estilo",
      situacao: temTexto(kit?.estilo) ? "feito" : "falta",
      detalhe: temTexto(kit?.estilo) ? "Estilo visual descrito." : "Como a marca se parece.",
      secao: "ctx-consolidado",
    },
    {
      chave: "regras",
      rotulo: "Regras",
      situacao: temTexto(kit?.regras) ? "feito" : "falta",
      detalhe: temTexto(kit?.regras) ? "Regras definidas." : "O que fazer e o que nunca fazer.",
      secao: "ctx-consolidado",
    },
    {
      chave: "referencias",
      rotulo: "Referências",
      situacao: !refs ? "carregando" : refs.total === 0 ? "falta" : refs.semLeitura === 0 ? "feito" : "parcial",
      detalhe: !refs ? "Lendo as referências..." : refs.total === 0 ? "Nenhuma referência ativa." : `${refs.total - refs.semLeitura} de ${refs.total} lidas.`,
      secao: "ctx-referencias",
    },
    {
      chave: "imagens",
      rotulo: "Fotos reais",
      situacao: !acervo ? "carregando" : acervo.ativas === 0 ? "falta" : acervo.semDescricao === 0 ? "feito" : "parcial",
      detalhe: !acervo
        ? "Lendo o acervo..."
        : acervo.ativas === 0
          ? "Traga as fotos reais do cliente."
          : acervo.semDescricao
            ? `${acervo.ativas} fotos, ${acervo.semDescricao} sem descrição.`
            : `${acervo.ativas} fotos organizadas.`,
      secao: "ctx-fotos",
    },
    {
      chave: "documentos",
      rotulo: "Documentos",
      situacao: !docs ? "carregando" : docs.total === 0 ? "falta" : docs.identidade > 0 ? "feito" : "parcial",
      detalhe: !docs ? "Lendo os documentos..." : docs.total === 0 ? "Envie a identidade em Arquivos." : `${docs.total} lido(s), ${docs.identidade} de identidade.`,
      secao: "ctx-documentos",
    },
  ];
}

export function completude(itens: ItemDoChecklist[]): number {
  if (!itens.length) return 0;
  const pontos = itens.reduce((t, i) => t + (i.situacao === "feito" ? 1 : i.situacao === "parcial" ? 0.5 : 0), 0);
  return Math.round((pontos / itens.length) * 100);
}

// ------------------------------------------------------------------ hubs

/** Score de um item do checklist (100, 50 ou 0); null enquanto lê. */
export function scoreDoItem(item: ItemDoChecklist | undefined): number | null {
  if (!item || item.situacao === "carregando") return null;
  return item.situacao === "feito" ? 100 : item.situacao === "parcial" ? 50 : 0;
}

/** Score de um grupo de itens (média); null enquanto algum ainda lê. */
export function scoreDoGrupo(itens: ItemDoChecklist[], chaves: string[]): number | null {
  const doGrupo = itens.filter((i) => chaves.indexOf(i.chave) >= 0);
  if (!doGrupo.length || doGrupo.some((i) => i.situacao === "carregando")) return null;
  return completude(doGrupo);
}

function Esqueleto({ linhas = 3 }: { linhas?: number }) {
  return (
    <div className="space-y-2" aria-hidden="true">
      {Array.from({ length: linhas }).map((_, i) => (
        <div key={i} className={`h-3 animate-pulse rounded bg-muted ${i === linhas - 1 ? "w-2/3" : "w-full"}`} />
      ))}
    </div>
  );
}

// ------------------------------------------------------------------ consolidado

interface CampoDoConsolidado {
  chave: string;
  rotulo: string;
  texto: string;
  editavel?: boolean;
}

/** Os campos do contexto consolidado na ordem da tela; vazio fica de fora. */
export function camposDoConsolidado(kit: KitDoContexto | null | undefined): { cheios: CampoDoConsolidado[]; vazios: string[] } {
  const c = (kit && kit.contexto) || null;
  const diferenciais = (c && Array.isArray(c.diferenciais) ? c.diferenciais : []).filter(temTexto);
  const tipo = (c && c.tipografia) || null;
  const tipografia = tipo
    ? [temTexto(tipo.titulo) ? `Título: ${tipo.titulo}.` : "", temTexto(tipo.texto) ? `Texto: ${tipo.texto}.` : "", temTexto(tipo.observacao) ? String(tipo.observacao) : ""]
        .filter(Boolean)
        .join(" ")
    : "";
  const todos: CampoDoConsolidado[] = [
    { chave: "negocio", rotulo: "Negócio", texto: (c && c.negocio) || "" },
    { chave: "publico", rotulo: "Público", texto: (c && c.publico) || "" },
    { chave: "oferta", rotulo: "Oferta", texto: (c && c.oferta) || "" },
    { chave: "tom_de_voz", rotulo: "Tom de voz", texto: (c && c.tom_de_voz) || "" },
    { chave: "diferenciais", rotulo: "Diferenciais", texto: diferenciais.map((d) => `• ${d}`).join("\n") },
    { chave: "tipografia", rotulo: "Tipografia", texto: tipografia },
    { chave: "logo", rotulo: "Logo", texto: (c && c.logo && c.logo.descricao) || "" },
    { chave: "estilo", rotulo: "Estilo", texto: (kit && kit.estilo) || "", editavel: true },
    { chave: "regras", rotulo: "Regras", texto: (kit && kit.regras) || "", editavel: true },
  ];
  // Frente CI: as diretrizes do dono aparecem só quando existem (não entram em "Ainda sem").
  const diretrizes: CampoDoConsolidado[] = linhasDasDiretrizesParaTela(c && c.diretrizes).map((l) => ({ chave: l.chave, rotulo: l.rotulo, texto: l.texto }));
  return {
    cheios: todos.filter((t) => temTexto(t.texto)).concat(diretrizes),
    vazios: todos.filter((t) => !temTexto(t.texto)).map((t) => t.rotulo),
  };
}

function CampoRecolhido({ campo, onEditar }: { campo: CampoDoConsolidado; onEditar?: () => void }) {
  const [aberto, setAberto] = useState(false);
  const longo = campo.texto.length > 110 || campo.texto.indexOf("\n") >= 0;
  return (
    <div className={juntar(superficie.poco, "min-w-0 p-2.5")}>
      <div className="mb-0.5 flex min-w-0 items-center justify-between">
        <p className={texto.rotulo}>{campo.rotulo}</p>
        {campo.editavel && onEditar && (
          <button type="button" onClick={onEditar} className="text-[11px] text-muted-foreground hover:text-foreground hover:underline">
            Editar
          </button>
        )}
      </div>
      <p className={`whitespace-pre-line text-[13px] leading-relaxed text-foreground [overflow-wrap:anywhere] ${aberto ? "" : "line-clamp-2"}`}>{campo.texto}</p>
      {longo && (
        <button type="button" onClick={() => setAberto((v) => !v)} className="mt-0.5 text-[12px] font-medium text-primary hover:underline" aria-expanded={aberto}>
          {aberto ? "ver menos" : "ver mais"}
        </button>
      )}
    </div>
  );
}

const NOME_DO_NIVEL: Record<string, string> = { vazio: "vazio", curto: "curto", medio: "quase", completo: "completo" };

/** Painel do score: número, barra e o que falta para subir. */
function PainelDoScore({ kit }: { kit: KitDoContexto | null | undefined }) {
  const r = scoreDoConsolidado(kit);
  const [todas, setTodas] = useState(false);
  const faltas = todas ? r.faltas : r.faltas.slice(0, 4);
  return (
    <div className="grid min-w-0 grid-cols-1 gap-3 rounded-md bg-muted/40 p-3 md:grid-cols-[180px_minmax(0,1fr)]">
      <div className="min-w-0">
        <p className={texto.rotulo}>Score do contexto</p>
        <p className="mt-0.5 flex items-baseline">
          <span className={texto.numero}>{r.score}</span>
          <span className="ml-1 text-[12px] text-muted-foreground">de 100</span>
        </p>
        <div className="mt-2 flex items-center">
          <BarraDoScore score={r.score} />
        </div>
        <p className={juntar(texto.auxiliar, "mt-1.5")}>
          {r.completos} de {r.campos.length} campos completos
        </p>
        <ul className="mt-2 flex min-w-0 flex-wrap" aria-label="Campos do score">
          {r.campos.map((c) => (
            <li
              key={c.chave}
              title={`${c.rotulo}: ${NOME_DO_NIVEL[c.nivel]} (${c.pontos} de ${c.peso})`}
              className={`mb-1 mr-1 rounded-full px-1.5 py-px text-[11px] ${
                c.nivel === "completo" ? "bg-success/15 text-foreground" : c.nivel === "vazio" ? "bg-card text-muted-foreground" : "bg-warning/15 text-foreground"
              }`}
            >
              {c.rotulo}
            </li>
          ))}
        </ul>
      </div>
      <div className="min-w-0">
        <div className="flex min-w-0 items-center">
          <p className={texto.rotulo}>Para subir o score</p>
          <AjudaRecolhida className="ml-1" rotulo="Como subir o score">
            Conte ao agente de contexto ao lado (dá para falar no microfone) ou clique em Atualizar contexto. O agente segue aprendendo com cada conversa.
          </AjudaRecolhida>
        </div>
        {r.faltas.length === 0 ? (
          <p className="mt-1.5 text-[13px] text-foreground">Contexto completo.</p>
        ) : (
          <>
            <ul className="mt-1.5 space-y-1">
              {faltas.map((f) => (
                <li key={f.chave} className="flex min-w-0 items-start text-[13px] leading-snug">
                  <span className="mr-2 mt-px shrink-0 rounded-full bg-card px-1.5 py-px text-[11px] font-semibold tabular-nums text-foreground">+{f.ganho}</span>
                  <span className="min-w-0 text-foreground [overflow-wrap:anywhere]">{f.texto}</span>
                </li>
              ))}
            </ul>
            {r.faltas.length > 4 && (
              <button type="button" onClick={() => setTodas((v) => !v)} className="mt-2 text-[12px] font-medium text-foreground hover:underline" aria-expanded={todas}>
                {todas ? "Ver menos" : `Ver as ${r.faltas.length}`}
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function CorpoDoConsolidado({ kit, carregando, onEditar }: { kit: KitDoContexto | null | undefined; carregando: boolean; onEditar?: () => void }) {
  const { cheios, vazios } = camposDoConsolidado(kit);
  const fontesLidas = ((kit && kit.contexto && Array.isArray(kit.contexto.fontes_lidas) ? kit.contexto.fontes_lidas : []) as string[]).filter(temTexto);
  const [verFontes, setVerFontes] = useState(false);
  if (carregando && !kit) {
    return (
      <div className="grid grid-cols-1 gap-2 sm:gap-3 sm:grid-cols-2">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className={juntar(superficie.poco, "p-2.5")}>
            <Esqueleto linhas={2} />
          </div>
        ))}
      </div>
    );
  }
  return (
    <div className="min-w-0 space-y-3">
      <PainelDoScore kit={kit} />
      {cheios.length === 0 ? (
        <p className="text-[13px] text-muted-foreground">Ainda não há contexto montado.</p>
      ) : (
        // Sem rolagem própria (28/09): quem rola é a área de trabalho; cada campo já vem em duas linhas.
        <div className="grid min-w-0 grid-cols-1 items-start gap-2 sm:gap-3 sm:grid-cols-2">
          {cheios.map((campo) => (
            <CampoRecolhido key={campo.chave} campo={campo} onEditar={onEditar} />
          ))}
        </div>
      )}
      <div className="flex min-w-0 flex-wrap items-center justify-between">
        {cheios.length > 0 && vazios.length > 0 ? (
          <p className={juntar(texto.auxiliar, "mr-2 min-w-0 truncate")} title={`Ainda sem: ${vazios.join(", ")}`}>Ainda sem: {vazios.join(", ")}</p>
        ) : (
          <span />
        )}
        {fontesLidas.length > 0 && (
          <button type="button" onClick={() => setVerFontes((v) => !v)} className="shrink-0 text-[12px] font-medium text-foreground hover:underline" aria-expanded={verFontes}>
            {verFontes ? "Esconder fontes lidas" : `Ver as ${fontesLidas.length} fontes lidas`}
          </button>
        )}
      </div>
      {verFontes && (
        <ul className="flex min-w-0 flex-wrap">
          {fontesLidas.map((f) => (
            <li key={f} className="mb-1 mr-1 min-w-0 max-w-full truncate rounded-full bg-muted px-2.5 py-1 text-[11px] text-muted-foreground" title={f}>
              {f}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ sugestões

/** Sugestões do montar para campos que a equipe já tinha preenchido. */
function SugestoesPendentes({
  sugestoes,
  kit,
  aplicando,
  onAplicar,
  onIgnorar,
}: {
  sugestoes: SugestoesDoContexto;
  kit: KitDoContexto | null | undefined;
  aplicando: string | null;
  onAplicar: (campo: keyof SugestoesDoContexto) => void;
  onIgnorar: (campo: keyof SugestoesDoContexto) => void;
}) {
  const campos = (["paleta", "estilo", "regras"] as (keyof SugestoesDoContexto)[]).filter((k) => sugestoes[k] !== undefined);
  if (!campos.length) return null;
  const rotulos: Record<string, string> = { paleta: "Paleta", estilo: "Estilo visual", regras: "Regras" };
  return (
    // Lista que é uma coisa só (28/09): um Painel, a explicação no "?", itens separados por traço.
    <Painel
      as="section"
      titulo="Sugestões do agente"
      descricao={`${campos.length} ${campos.length === 1 ? "campo" : "campos"}`}
      ajuda="A equipe já tinha preenchido estes campos, então o agente não trocou nada. Aplique o que fizer sentido."
      className="border-border"
    >
      <ul className={juntar(lista.divisoria, "min-w-0")}>
        {campos.map((campo) => (
          <li key={campo} className="min-w-0 space-y-2 py-2.5 first:pt-0 last:pb-0">
            <p className={texto.rotulo}>{rotulos[campo]}</p>
            {campo === "paleta" ? (
              <div className="space-y-1.5">
                <ChipsDaPaleta paleta={sugestoes.paleta || []} />
                {kit && Array.isArray(kit.paleta) && kit.paleta.length > 0 && (
                  <p className="text-[11px] text-muted-foreground [overflow-wrap:anywhere]">Hoje: {kit.paleta.map((c) => c.hex).join(", ")}</p>
                )}
              </div>
            ) : (
              <div className="space-y-1">
                <p className="line-clamp-4 whitespace-pre-wrap text-[13px] leading-relaxed [overflow-wrap:anywhere]">{String(sugestoes[campo] || "")}</p>
                {temTexto(campo === "estilo" ? kit?.estilo : kit?.regras) && (
                  <p className="line-clamp-2 text-[11px] text-muted-foreground [overflow-wrap:anywhere]">
                    Hoje: {campo === "estilo" ? kit?.estilo : kit?.regras}
                  </p>
                )}
              </div>
            )}
            <div className="flex flex-wrap justify-end">
              <Button type="button" size="sm" variant="ghost" className="mr-2 h-7 text-[12px]" onClick={() => onIgnorar(campo)} disabled={aplicando === campo}>
                Ignorar
              </Button>
              {/* Um primário por área: cada sugestão tem o seu Aplicar, então ele é secundário. */}
              <Button type="button" size="sm" variant="outline" className="h-7 text-[12px]" onClick={() => onAplicar(campo)} disabled={!!aplicando}>
                {aplicando === campo && <Loader2 className="mr-1 h-3 w-3 animate-spin" />}
                Aplicar
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </Painel>
  );
}

// ------------------------------------------------------------------ tela

const RESUMO_DA_LOGO: Record<SituacaoDoItem, string> = {
  feito: "logo e alternativa",
  parcial: "logo sem alternativa",
  falta: "sem logo",
  carregando: "",
};

const ROTULO_DO_CAMPO_DO_SCORE: Record<string, string> = {
  negocio: "negócio",
  publico: "público",
  oferta: "oferta",
  tom_de_voz: "tom de voz",
  diferenciais: "diferenciais",
  tipografia: "tipografia",
  logo: "logo",
  estilo: "estilo",
  regras: "regras",
};

// ------------------------------------------------------------------ abas

/**
 * Abas do Contexto (dono, 16/10: "está um embaixo do outro; poderia ter abas
 * aqui em cima"). Uma parte por vez, em ícone (o nome fica no title e no
 * leitor de tela; a aberta mostra o nome e o "?"). As seis primeiras são
 * desta coluna; as outras (segundo cérebro, plano, perfis, MCP, editar em
 * detalhe) chegam da AbaContexto em `abasDeFora` e o conteúdo vem em
 * `children`. O valor de cada aba é o id da antiga seção (ctx-...), então o
 * checklist e quem guardava a seção continuam valendo.
 */
export type AbaDoContexto =
  | "ctx-marca"
  | "ctx-consolidado"
  | "ctx-referencias"
  | "ctx-fotos"
  | "ctx-aprendizados"
  | "ctx-documentos"
  | "ctx-cerebro"
  | "ctx-plano"
  | "ctx-links"
  | "ctx-perfis"
  | "ctx-mcp"
  | "ctx-detalhes";

const TODAS_AS_ABAS: AbaDoContexto[] = [
  "ctx-marca",
  "ctx-consolidado",
  "ctx-referencias",
  "ctx-fotos",
  "ctx-aprendizados",
  "ctx-documentos",
  "ctx-cerebro",
  "ctx-plano",
  "ctx-links",
  "ctx-perfis",
  "ctx-mcp",
  "ctx-detalhes",
];

export const ehAbaDoContexto = (v: unknown): v is AbaDoContexto => typeof v === "string" && TODAS_AS_ABAS.indexOf(v as AbaDoContexto) >= 0;

/** Aba vinda de fora (AbaContexto): nome, ícone e a explicação do "?". */
export interface AbaDeFora {
  valor: AbaDoContexto;
  rotulo: string;
  icone: ReactNode;
  ajuda: string;
}

/** Itens do checklist que cada aba desta coluna resume (o número na aba é o que falta). */
const ITENS_DA_ABA: Partial<Record<AbaDoContexto, string[]>> = {
  "ctx-marca": ["logo", "paleta", "fontes"],
  "ctx-consolidado": ["estilo", "regras"],
  "ctx-referencias": ["referencias"],
  "ctx-fotos": ["imagens"],
  "ctx-documentos": ["documentos"],
};

/** Quantos itens da aba ainda faltam (falta ou em parte); null enquanto lê. */
export function faltasDaAba(itens: ItemDoChecklist[], chaves: string[]): number | null {
  const daAba = itens.filter((i) => chaves.indexOf(i.chave) >= 0);
  if (!daAba.length || daAba.some((i) => i.situacao === "carregando")) return null;
  return daAba.filter((i) => i.situacao !== "feito").length;
}

/** Barra fina de completude na linha do título (o detalhe de cada item fica no "?" de cada aba). */
function BarraDeCompletude({ itens }: { itens: ItemDoChecklist[] }) {
  const pct = completude(itens);
  const feitos = itens.filter((i) => i.situacao === "feito").length;
  return (
    <div className="flex min-w-0 flex-1 items-center" title={`Completude do contexto: ${feitos} de ${itens.length} itens completos`}>
      <div
        className="h-2 min-w-[32px] max-w-[160px] flex-1 overflow-hidden rounded-full bg-muted"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        aria-label={`Completude do contexto: ${feitos} de ${itens.length} itens completos`}
      >
        <div className={`h-full rounded-full transition-all ${pct >= 100 ? "bg-success" : "bg-primary"}`} style={{ width: `${pct}%` }} />
      </div>
      <span className="ml-2 shrink-0 text-[12px] font-semibold tabular-nums text-muted-foreground">{pct}%</span>
    </div>
  );
}

/**
 * Coluna principal da aba Contexto: título com a completude e as ações, as
 * abas em ícone logo abaixo e UMA parte por vez (Marca, Contexto
 * consolidado, Referências, Fotos reais, Aprendizados, Documentos e as que
 * vêm de fora). Sem rolar até a seção: trocar de aba troca o conteúdo, e cada
 * aba guarda a própria rolagem (AbaContexto). Cada parte lê o que precisa
 * direto do banco; o "ler" do agente (documentos, candidatos a logo,
 * pendências) chega em até ~1,5 s e nunca esconde a tela inteira.
 */
export default function ContextoAutomatico({
  onIrPara,
  aba = "ctx-marca",
  onAba,
  abasDeFora = [],
  acaoDaAba,
  children,
}: {
  onIrPara?: (parte: ParteDoContexto) => void;
  /** A aba aberta. */
  aba?: AbaDoContexto;
  onAba?: (aba: AbaDoContexto) => void;
  /** Abas cujo conteúdo vem em `children` (AbaContexto). */
  abasDeFora?: AbaDeFora[];
  /** Controle da aba aberta (ex.: a parte do "Editar em detalhe"), na linha das abas. */
  acaoDaAba?: ReactNode;
  /** Conteúdo das abas de fora. */
  children?: ReactNode;
} = {}) {
  const { clientId, clientName, catalogo, atualizarCusto, userId } = useMesa();
  const queryClient = useQueryClient();
  const kitQuery = useKitDaMesa();
  const marca = kitQuery.marca;
  const daMarca = kitQuery.daMarca;
  const leitura = useLeituraDoContexto(clientId, marca ? marca.id : null);
  const fontesTodas = useFontesDoCliente(clientId);
  const acervoTodo = useAcervo(clientId);
  const referenciasTodas = useReferenciasDoCliente(clientId);
  // Contagens e checklist só com o que é da marca aberta (regra única, heranca-da-marca).
  const fontes = { ...fontesTodas, data: fontesTodas.data ? fontesTodas.data.filter((f) => linhaDaMarca(f.marca_id, marca)) : fontesTodas.data };
  const acervo = { ...acervoTodo, data: acervoTodo.data ? acervoTodo.data.filter((i) => fotoDaMarcaAberta(i.tags, marca)) : acervoTodo.data };
  const referencias = { ...referenciasTodas, data: referenciasTodas.data ? referenciasTodas.data.filter((r) => linhaDaMarca(r.marca_id, marca)) : referenciasTodas.data };
  const [montadaPorMarca, setMontadaPorMarca] = useState<Record<string, SugestaoDaMarcaMontada>>({});
  const invalidar = useInvalidarContexto();
  const montados = useRef<Record<string, boolean>>({});
  const relidos = useRef<Record<string, boolean>>({});
  const [montandoPara, setMontandoPara] = useState<string | null>(null);
  const [erroDoMontar, setErroDoMontar] = useState<{ clientId: string; erro: unknown } | null>(null);
  const [sugestoesPorCliente, setSugestoesPorCliente] = useState<Record<string, SugestoesDoContexto>>({});
  const [aplicando, setAplicando] = useState<string | null>(null);
  const aprendizados = useAprendizadosDoCliente(clientId);
  const [filtroDosAprendizados, setFiltroDosAprendizados] = useState<FiltroDosAprendizados>("todos");

  const dados = leitura.data;
  // O kit da tabela responde antes do "ler"; o do "ler" cobre enquanto isso.
  const kit: KitDoContexto | null = kitQuery.data !== undefined ? kitQuery.data : dados ? dados.kit : null;
  const carregandoKit = kitQuery.isLoading && !dados;
  const sugestoes = sugestoesPorCliente[clientId] || {};
  const montando = montandoPara === clientId;
  const temMaterial = !!dados && (dados.encontrado.documentos.length > 0 || dados.encontrado.tem_dossie || dados.encontrado.artes_aprovadas > 0);
  const contextoMontado = !!(kit && kit.contexto_atualizado_em);

  const refsAtivas = referencias.data ? referencias.data.filter((r) => r.ativa) : null;
  const acervoAtivas = acervo.data ? acervo.data.filter((i) => i.ativa) : null;
  const documentos = dados ? dados.encontrado.documentos : null;
  const itens = montarChecklist({
    kit,
    fontes: fontes.data ? fontes.data : dados ? dados.fontes : null,
    referencias: refsAtivas
      ? { total: refsAtivas.length, semLeitura: refsAtivas.filter((r) => !(r.leitura && r.leitura.trim())).length }
      : dados
        ? { total: dados.encontrado.referencias.total, semLeitura: dados.encontrado.referencias.sem_leitura }
        : referencias.isError
          ? { total: 0, semLeitura: 0 }
          : null,
    acervo: acervoAtivas
      ? { ativas: acervoAtivas.length, semDescricao: acervoAtivas.filter((i) => !(i.descricao && i.descricao.trim())).length }
      : acervo.isError
        ? { ativas: 0, semDescricao: 0 }
        : null,
    documentos: documentos ? { total: documentos.length, identidade: documentos.filter((d) => d.prioridade).length } : leitura.isError ? { total: 0, identidade: 0 } : null,
  });

  const lacunas: string[] = [];
  const todasAsLacunas = (dados ? dados.lacunas : []).concat(kit && kit.contexto && Array.isArray(kit.contexto.lacunas) ? kit.contexto.lacunas : []);
  for (const l of todasAsLacunas) {
    if (temTexto(l) && lacunas.indexOf(l) < 0) lacunas.push(l);
  }

  const depoisDeMontar = (alvo: string, data: RespostaDoMontar | null) => {
    const s = (data && data.sugestoes) || {};
    const limpas: SugestoesDoContexto = {};
    if (Array.isArray(s.paleta) && s.paleta.length) limpas.paleta = s.paleta;
    if (temTexto(s.estilo)) limpas.estilo = s.estilo;
    if (temTexto(s.regras)) limpas.regras = s.regras;
    // Sem montagem nova (só leu as referências pendentes): as sugestões que
    // ainda estão na tela continuam.
    const semMontagem = !!(data && data.ja_atualizado);
    if (!semMontagem) setSugestoesPorCliente((p) => ({ ...p, [alvo]: limpas }));
    // Frente MC: montar com outra marca aberta volta como sugestão para ela (Confirmar e Desfazer).
    const daMarcaMontada = data && data.sugestao_da_marca;
    if (daMarcaMontada && daMarcaMontada.marca_id) setMontadaPorMarca((p) => ({ ...p, [daMarcaMontada.marca_id]: daMarcaMontada }));
    const f = data && data.fontes_escolhidas;
    if (f && temTexto(f.titulo)) {
      toast.success("Fontes escolhidas da biblioteca", {
        description: `Título: ${f.titulo}. Texto: ${f.texto}.${temTexto(f.porque) ? ` ${f.porque}` : ""}`,
      });
    }
    invalidar(alvo);
  };

  const montarSozinho = async (alvo: string) => {
    setMontandoPara(alvo);
    setErroDoMontar(null);
    try {
      const data = await chamarFuncao<RespostaDoMontar>("agente-contexto", { acao: "montar", client_id: alvo });
      avisarCustoReal("Contexto montado com o que o cliente já tem", data, atualizarCusto);
      depoisDeMontar(alvo, data);
    } catch (e) {
      setErroDoMontar({ clientId: alvo, erro: e });
    } finally {
      setMontandoPara((atual) => (atual === alvo ? null : atual));
    }
  };

  // Contexto nunca montado e há material: monta sozinho, uma vez por cliente.
  useEffect(() => {
    if (!dados || !clientId) return;
    // Outra marca aberta: montar gasta e vira sugestão; só pelo botão, nunca sozinho.
    if (daMarca) return;
    if (dados.kit && dados.kit.contexto_atualizado_em) return;
    if (montados.current[clientId]) return;
    if (!temMaterial) return;
    montados.current[clientId] = true;
    void montarSozinho(clientId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dados, clientId, daMarca]);

  // Referências novas entraram na leitura: a galeria relê. O "ler" termina a
  // sincronização em segundo plano, então relê uma vez alguns segundos depois.
  useEffect(() => {
    if (!dados || !clientId) return;
    if (dados.encontrado.sincronizadas_agora > 0) {
      void queryClient.invalidateQueries({ queryKey: chaveDasReferencias(clientId) });
    }
    if (relidos.current[clientId]) return;
    const alvo = clientId;
    // A marca entra só quando a releitura roda: os dados chegam primeiro do
    // cache do navegador e de novo do banco logo depois, e cada chegada
    // cancela o relógio anterior. Marcando antes, a releitura nunca rodava.
    const t = window.setTimeout(() => {
      relidos.current[alvo] = true;
      void queryClient.invalidateQueries({ queryKey: chaveDasReferencias(alvo) });
      void queryClient.invalidateQueries({ queryKey: chaveDoAcervo(alvo) });
    }, 6000);
    return () => window.clearTimeout(t);
  }, [dados, clientId, queryClient]);

  const tirarSugestao = (alvo: string, campo: keyof SugestoesDoContexto) =>
    setSugestoesPorCliente((p) => {
      const atual = { ...(p[alvo] || {}) };
      delete atual[campo];
      return { ...p, [alvo]: atual };
    });

  const aplicarSugestao = async (campo: keyof SugestoesDoContexto) => {
    const alvo = clientId;
    setAplicando(campo);
    try {
      // Grava onde a marca aberta manda (CME: linha dela; nunca o kit da Acerbi).
      await gravarNoKit(kitQuery.alvo, { [campo]: sugestoes[campo] }, userId);
      tirarSugestao(alvo, campo);
      toast.success("Sugestão aplicada");
      invalidar(alvo);
    } catch (e) {
      toast.error("Sugestão não aplicada", { description: textoDoErro(e) });
    } finally {
      setAplicando(null);
    }
  };

  const modeloDoContexto = padraoDoContexto(catalogo);
  const docs = documentos || [];
  const docsDeIdentidade = docs.filter((d) => d.prioridade).length;
  const consolidado = scoreDoConsolidado(kit);
  const item = (chave: string) => itens.find((i) => i.chave === chave);
  const paletaDoKit = kit && Array.isArray(kit.paleta) ? kit.paleta : [];
  const fontesDoResumo = item("fontes");

  // O que cada aba diz no "?" (o antigo resumo do hub) e o score dela.
  const comScore = (score: number | null | undefined, resumo: string) => (typeof score === "number" ? `Score ${score} de 100. ${resumo}` : resumo);
  const resumoDaMarca = carregandoKit
    ? "Lendo a marca..."
    : [
        paletaDoKit.length ? `${paletaDoKit.length} ${paletaDoKit.length === 1 ? "cor" : "cores"}` : "sem paleta",
        RESUMO_DA_LOGO[(item("logo") || { situacao: "falta" }).situacao],
        fontesDoResumo && fontesDoResumo.situacao !== "carregando" ? fontesDoResumo.detalhe.replace(/\.$/, "") : "",
      ]
        .filter(Boolean)
        .join(" · ");
  const resumoDoConsolidado =
    carregandoKit && !kit
      ? "Lendo..."
      : `${consolidado.completos} de ${consolidado.campos.length} campos completos${
          consolidado.faltas.length ? ` · falta: ${consolidado.faltas.slice(0, 3).map((f) => ROTULO_DO_CAMPO_DO_SCORE[f.chave] || f.chave).join(", ")}` : ""
        }`;
  const resumoDasReferencias = refsAtivas
    ? refsAtivas.length
      ? `${refsAtivas.length} em uso pelo diretor de arte · ${(item("referencias") || { detalhe: "" }).detalhe.replace(/\.$/, "")}`
      : "Nenhuma em uso"
    : "Lendo...";
  const resumoDosDocumentos = documentos
    ? `${documentos.length ? `${documentos.length} lido(s), ${docsDeIdentidade} de identidade` : "Nenhum documento em Arquivos"} · ${
        lacunas.length ? `${lacunas.length} ${lacunas.length === 1 ? "pendência" : "pendências"}` : "nada pendente"
      }`
    : leitura.isError
      ? "Não foi possível ler agora"
      : "Lendo...";

  const proprias: { valor: AbaDoContexto; rotulo: string; icone: ReactNode; ajuda: string; contador: number | null }[] = [
    {
      valor: "ctx-marca",
      rotulo: "Marca",
      icone: <Palette className="h-4 w-4" />,
      ajuda: comScore(scoreDoGrupo(itens, ["logo", "paleta", "fontes"]), resumoDaMarca),
      contador: faltasDaAba(itens, ITENS_DA_ABA["ctx-marca"] || []),
    },
    {
      valor: "ctx-consolidado",
      rotulo: "Contexto consolidado",
      icone: <ScrollText className="h-4 w-4" />,
      ajuda: comScore(carregandoKit && !kit ? null : consolidado.score, resumoDoConsolidado),
      contador: faltasDaAba(itens, ITENS_DA_ABA["ctx-consolidado"] || []),
    },
    {
      valor: "ctx-referencias",
      rotulo: "Referências",
      icone: <Bookmark className="h-4 w-4" />,
      ajuda: comScore(scoreDoItem(item("referencias")), resumoDasReferencias),
      contador: faltasDaAba(itens, ITENS_DA_ABA["ctx-referencias"] || []),
    },
    {
      valor: "ctx-fotos",
      rotulo: "Fotos reais",
      icone: <Camera className="h-4 w-4" />,
      ajuda: comScore(scoreDoItem(item("imagens")), (item("imagens") || { detalhe: "" }).detalhe),
      contador: faltasDaAba(itens, ITENS_DA_ABA["ctx-fotos"] || []),
    },
    {
      valor: "ctx-aprendizados",
      rotulo: "O que o painel aprendeu",
      icone: <Lightbulb className="h-4 w-4" />,
      ajuda: aprendizados.data ? resumoDosAprendizados(aprendizadosDoPainel(aprendizados.data)) : aprendizados.isError ? "Não foi possível ler agora" : "Lendo...",
      contador: null,
    },
    {
      valor: "ctx-documentos",
      rotulo: "Documentos e pendências",
      icone: <FileText className="h-4 w-4" />,
      ajuda: `${comScore(scoreDoItem(item("documentos")), resumoDosDocumentos)} Envie o manual de marca, o posicionamento ou a apresentação em Arquivos: o agente lê sozinho e aponta o que falta.`,
      contador: dados || kit ? lacunas.length : null,
    },
  ];
  const abas = proprias
    .map((a) => ({ valor: a.valor, rotulo: a.rotulo, icone: a.icone, ajuda: a.ajuda, dica: `${a.rotulo}: ${a.ajuda}`, contador: a.contador }))
    .concat(abasDeFora.map((a) => ({ valor: a.valor, rotulo: a.rotulo, icone: a.icone, ajuda: a.ajuda, dica: a.rotulo, contador: null })));
  const aberta: AbaDoContexto = abas.some((a) => a.valor === aba) ? aba : "ctx-marca";
  const daColuna = proprias.some((a) => a.valor === aberta);

  return (
    <div className="min-w-0 space-y-4">
      {/* Título, completude e ações numa linha; a explicação e o estado da montagem ficam no "?". */}
      <CabecalhoDePagina
        nivel={2}
        titulo="Contexto"
        ajuda={`O que a Mesa já sabe ${clientName ? `de ${clientName}` : "do cliente"}: montado sozinho com documentos, dossiê, artes aprovadas e referências. Complete e corrija conversando com o agente ao lado. ${
          leitura.isLoading ? "Lendo o que o painel já tem." : contextoMontado ? `Montado ${dataEHora(kit!.contexto_atualizado_em!)}.` : "Contexto ainda não montado."
        }`}
        aoLado={<BarraDeCompletude itens={itens} />}
        acoes={
          <>
            <button
              type="button"
              className={botao.icone}
              onClick={() => {
                void leitura.refetch();
                void kitQuery.refetch();
                void referencias.refetch();
              }}
              disabled={leitura.isFetching}
              aria-label="Ler de novo"
              title={`Ler de novo (sem custo)${contextoMontado ? `. Montado ${dataEHora(kit!.contexto_atualizado_em!)}` : ""}`}
            >
              <RefreshCw className={`h-4 w-4 ${leitura.isFetching ? "animate-spin" : ""}`} />
            </button>
            <BotaoComCusto
              rotulo={
                <>
                  <WandSparkles className="h-4 w-4" aria-hidden="true" />
                  <span className="sr-only">{daMarca && marca ? `Montar contexto da ${marca.nome}` : contextoMontado ? "Atualizar contexto" : "Montar contexto"}</span>
                </>
              }
              titulo={daMarca && marca ? `Montar o contexto da ${marca.nome}` : contextoMontado ? "Atualizar o contexto" : "Montar o contexto"}
              descricao={
                daMarca && marca
                  ? `O agente lê só os documentos, as artes e o dossiê do projeto da ${marca.nome} e devolve contexto, cores, estilo, regras e tom como sugestão. Nada é gravado sem o seu Confirmar.`
                  : "A montagem automática roda só na primeira vez. Aqui o agente lê de novo os documentos, o dossiê, as artes aprovadas e as referências sem leitura. O que a equipe já preencheu não é trocado: vira sugestão."
              }
              variant="ghost"
              // relative: o nome só para leitor de tela (sr-only, absoluto) fica preso ao botão e não alarga a página no celular.
              className="relative h-8 px-2 text-[12px]"
              disabled={!dados || montando}
              partes={() => [
                { modeloId: modeloDoContexto?.id, tipo: "texto", tokensEntrada: TAMANHOS.montarContexto.entrada, tokensSaida: TAMANHOS.montarContexto.saida },
              ]}
              // Frente LR: "Atualizar" refaz a montagem de verdade (sem o atualizar, o servidor só lia as pendentes quando não havia fonte nova).
              executar={() => chamarFuncao<RespostaDoMontar>("agente-contexto", { acao: "montar", client_id: clientId, ...(contextoMontado ? { atualizar: true } : {}) })}
              aoConcluir={(data) => depoisDeMontar(clientId, data)}
            />
          </>
        }
      />

      {/* As partes em ícone, uma por vez; o número é o que ainda falta naquela parte. */}
      <div className="flex min-w-0 items-center">
        <Etapas
          soIcone
          rotulo="Partes do contexto"
          className="min-w-0 flex-1"
          itens={abas.map((a) => ({
            valor: a.valor,
            rotulo: a.rotulo,
            dica: a.dica,
            icone: a.icone,
            ajuda: a.ajuda,
            contador: a.contador,
            dados: { "data-aba-do-contexto": a.valor },
          }))}
          valor={aberta}
          onEscolher={(v) => onAba?.(v as AbaDoContexto)}
        />
        {aberta === "ctx-aprendizados" ? (
          <div className="ml-2 flex shrink-0 items-center">
            <SeletorDaOrigem valor={filtroDosAprendizados} onEscolher={setFiltroDosAprendizados} />
          </div>
        ) : acaoDaAba ? (
          <div className="ml-2 flex min-w-0 shrink-0 items-center">{acaoDaAba}</div>
        ) : null}
      </div>

      {daMarca && marca && (
        <SugestaoDoKitDaMarca
          marca={marca}
          alvo={kitQuery.alvo}
          kit={kit}
          montada={montadaPorMarca[marca.id] || null}
          onDescartarMontada={() =>
            setMontadaPorMarca((p) => {
              const n = { ...p };
              delete n[marca.id];
              return n;
            })
          }
        />
      )}

      {montando && (
        // v4: aviso passageiro flutua por cima (não empurra a paleta para baixo e de volta).
        <p className="absolute z-10 flex max-w-[calc(100%-2rem)] items-center rounded-full bg-card px-3 py-1.5 text-[12px] text-muted-foreground shadow-card" role="status">
          <Loader2 className="mr-2 h-3.5 w-3.5 shrink-0 animate-spin" />
          <span className="min-w-0 truncate">Montando o contexto...</span>
        </p>
      )}
      {erroDoMontar && erroDoMontar.clientId === clientId && <AvisoDeErro erro={erroDoMontar.erro} />}
      {leitura.isError && (
        <div className={juntar(superficie.poco, "flex min-w-0 items-center p-3")}>
          <div className="min-w-0 flex-1">
            <AvisoDeErro erro={leitura.error} />
          </div>
          <button type="button" className={juntar(botao.icone, "ml-2")} onClick={() => void leitura.refetch()} aria-label="Tentar de novo" title="Tentar de novo">
            <RotateCcw className="h-4 w-4" />
          </button>
        </div>
      )}
      {dados && !kitQuery.isLoading && !temMaterial && !contextoMontado && (
        <div className="flex min-w-0 items-center text-[12px] text-muted-foreground">
          <p className="min-w-0 truncate">Sem documentos, dossiê nem artes aprovadas no painel</p>
          <AjudaRecolhida className="ml-1" rotulo="Como começar o contexto">
            Envie a identidade em Arquivos ou conte ao agente de contexto o que já sabe da marca.
          </AjudaRecolhida>
        </div>
      )}

      <SugestoesPendentes
        sugestoes={sugestoes}
        kit={kit}
        aplicando={aplicando}
        onAplicar={(campo) => void aplicarSugestao(campo)}
        onIgnorar={(campo) => tirarSugestao(clientId, campo)}
      />

      {/* A parte aberta. Cada uma mantém o id da antiga seção (âncora e testes). */}
      {aberta === "ctx-marca" && (
        <section id="ctx-marca" aria-label="Marca" className="min-w-0">
          {/* v4: até o kit da tabela chegar fica o esqueleto (o kit provisório do "ler" trocava a paleta duas vezes e a tela pulava). */}
          <CartaoMarca
            kit={kitQuery.isLoading ? null : kit}
            candidatos={dados ? dados.candidatos_a_logo : []}
            carregando={carregandoKit || kitQuery.isLoading}
            onEditar={onIrPara ? () => onIrPara("marca") : undefined}
          />
        </section>
      )}

      {aberta === "ctx-consolidado" && (
        <section id="ctx-consolidado" aria-label="Contexto consolidado" className="min-w-0">
          <CorpoDoConsolidado kit={kit} carregando={carregandoKit} onEditar={onIrPara ? () => onIrPara("marca") : undefined} />
        </section>
      )}

      {aberta === "ctx-referencias" && (
        <section id="ctx-referencias" aria-label="Referências" className="min-w-0">
          <GaleriaDeReferencias
            contextoMontado={contextoMontado}
            onGerenciar={onIrPara ? () => onIrPara("referencias") : undefined}
            aoLer={(data) => depoisDeMontar(clientId, data)}
          />
        </section>
      )}

      {aberta === "ctx-fotos" && (
        <section id="ctx-fotos" aria-label="Fotos reais" className="min-w-0">
          <FotosDoCliente onOrganizar={onIrPara ? () => onIrPara("imagens") : undefined} />
        </section>
      )}

      {aberta === "ctx-aprendizados" && (
        <section id="ctx-aprendizados" aria-label="O que o painel aprendeu" className="min-w-0">
          <ContextoAprendizados clientId={clientId} filtro={filtroDosAprendizados} onFiltro={setFiltroDosAprendizados} />
        </section>
      )}

      {aberta === "ctx-documentos" && (
        <section id="ctx-documentos" aria-label="Documentos e pendências" className="grid min-w-0 grid-cols-1 gap-4 md:grid-cols-2">
          <div className="min-w-0">
            <p className={juntar(texto.rotulo, "mb-1.5")}>Documentos</p>
            {dados && (
              <p className={juntar(texto.auxiliar, "mb-2 truncate")}>
                Dossiê {dados.encontrado.tem_dossie ? "lido" : "ainda não existe"} · {dados.encontrado.artes_aprovadas} artes aprovadas
              </p>
            )}
            {!documentos ? (
              <Esqueleto linhas={3} />
            ) : documentos.length === 0 ? (
              <p className="text-[12px] text-muted-foreground">Nenhum documento em Arquivos.</p>
            ) : (
              <ul className="space-y-1">
                {documentos.map((d) => (
                  <li key={d.file_id} className="flex min-w-0 items-center rounded-lg px-1.5 py-1 text-[13px] hover:bg-muted/50">
                    <FileText className="mr-2 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                    <span className="min-w-0 flex-1 truncate" title={d.nome}>{d.nome}</span>
                    {d.prioridade && <span className="ml-2 shrink-0 rounded-full bg-primary px-1.5 py-0.5 text-[11px] text-primary-foreground">identidade</span>}
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="min-w-0">
            <p className={juntar(texto.rotulo, "mb-1.5")}>Pendências do agente</p>
            {!(dados || kit) ? (
              <Esqueleto linhas={2} />
            ) : lacunas.length === 0 ? (
              <p className="text-[12px] text-muted-foreground">O agente não aponta nada faltando.</p>
            ) : (
              <ul className="space-y-1.5">
                {lacunas.map((l) => (
                  <li key={l} className="flex min-w-0 items-start text-[13px] leading-relaxed">
                    <Circle className="mr-2 mt-1.5 h-2.5 w-2.5 shrink-0 text-muted-foreground" />
                    <span className="min-w-0 [overflow-wrap:anywhere]">{l}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      )}

      {!daColuna && <div className="min-w-0">{children}</div>}
    </div>
  );
}
