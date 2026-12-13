import { useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2, Lock } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { chamarFuncao, textoDoErro } from "@/lib/mesa/api";
import { useMesa } from "./MesaContexto";
import EstudioReferenciaNaHora from "./EstudioReferenciaNaHora";
import EstudioFidelidadeDaReferencia from "./EstudioFidelidadeDaReferencia";
import EstudioPranchaDaReferencia from "./EstudioPranchaDaReferencia";
import EstudioAdaptarConteudo from "./EstudioAdaptarConteudo";
import EstudioAvisoSemFonte from "./EstudioAvisoSemFonte";
import EstudioRostoDaReferencia from "./EstudioRostoDaReferencia";
import SeletorDeReferencias, { MiniaturasEscolhidas, type AbaDoSeletor } from "./SeletorDeReferencias";
import { gravarTrabalhoNoCache, type TrabalhoGravado } from "./estudioUtil";
import { fidelidadeDaLamina, MAX_REFERENCIAS_DE_ESTILO, papelDaReferencia } from "./fidelidadeDaReferencia";
import type { CardDaDirecao, Trabalho } from "./useItensDoMes";

/**
 * Referências no Estúdio (aba do inspetor), com o seletor único da Mesa: as
 * do cliente (Artes da marca e Referências de composição, destaque primeiro),
 * as pastas do workspace, o banco da agência (páginas de 24) e o Pinterest.
 * A escolha vale para o conjunto ou só para a lâmina selecionada (sobrepõe as
 * do conjunto) e vai para o estúdio pelo "configurar", sem custo. Id do banco
 * da agência leva "g:".
 *
 * Até 3 por alvo (04/12/2026; eram 2): a tela, o configurar e o gerador usam o
 * mesmo teto, e a 4ª nunca é ignorada calada. Escolher não é replicar: no
 * nível Estilo (o padrão) a referência guia só atmosfera, paleta, material e
 * linguagem e a lâmina segue a direção; os níveis Idêntica, Próxima,
 * Inspirada e Criativa recompõem a lâmina pelo layout dela (modo replicar
 * referência), só quando escolhidos. A escolha entra no cache na hora.
 */

export type AlvoDasReferencias = "conjunto" | "lamina";
type AbaDasReferencias = "cliente" | "banco";

const POR_PAGINA = 24;
const PREFIXO_GLOBAL = "g:";
/** Até 3 referências por lâmina ou conjunto (Estilo: todas só estilo; replicando: 1ª estrutura, as outras tratamento). */
export const MAX_NO_ESTUDIO = MAX_REFERENCIAS_DE_ESTILO;

/** O papel de cada escolhida no modo replicar referência, na ordem da escolha (o nível Estilo usa papelDaReferencia). */
export function papelDaEscolhida(indice: number, total: number): string {
  return papelDaReferencia(indice, total, "identica");
}

const iguais = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.indexOf(x) >= 0);

export default function ReferenciasDoEstudio({
  trabalho,
  cardSelecionado,
  alvo,
  onAlvo,
  aba,
  onAba,
  onAtualizar,
  entregue = false,
  onReabrir,
  referenciaNaHora = false,
  extrasDoEstudio = false,
  fidelidadeVisual = false,
}: {
  trabalho: Trabalho;
  /** Trabalho entregue: a escolha não salva até reabrir (antes a tela marcava e o servidor recusava calado). */
  entregue?: boolean;
  onReabrir?: () => void;
  cardSelecionado: CardDaDirecao | null;
  alvo: AlvoDasReferencias;
  onAlvo: (a: AlvoDasReferencias) => void;
  aba: AbaDasReferencias;
  onAba: (a: AbaDasReferencias) => void;
  onAtualizar: () => void;
  /**
   * Referência na hora (26/09): arrastar, escolher arquivo, colar a imagem ou
   * o link (Ctrl+V no painel), entrando na hora como escolhida do alvo. O
   * Estúdio liga; quem não liga (Estúdio Ads) segue igual.
   */
  referenciaNaHora?: boolean;
  /**
   * Frente E (25/09 à noite): a fidelidade à referência (Idêntica, Próxima,
   * Inspirada, Criativa) e os quadros da referência prancha. Só o Estúdio liga;
   * quem não liga (Estúdio Ads) segue igual.
   */
  extrasDoEstudio?: boolean;
  /**
   * 04/12/2026: só o controle da fidelidade VISUAL à referência (Estilo, Idêntica...), sem os extras do
   * Estúdio (adaptar a copy, rosto, prancha, fonte). A Arte Ads liga; o Estúdio usa extrasDoEstudio.
   */
  fidelidadeVisual?: boolean;
}) {
  const { clientId } = useMesa();
  const queryClient = useQueryClient();
  const [rascunho, setRascunho] = useState<string[] | null>(null);
  const [salvando, setSalvando] = useState(0);
  // Pastas do workspace e Pinterest ficam só nesta tela; cliente e banco seguem guardados pelo Estúdio.
  const [abaLocal, setAbaLocal] = useState<AbaDoSeletor | null>(null);
  const fila = useRef<Promise<void>>(Promise.resolve());

  const alvoReal: AlvoDasReferencias = alvo === "lamina" && cardSelecionado ? "lamina" : "conjunto";
  const doConjunto = trabalho.direcao?.referencias_ids || [];
  const daLamina = cardSelecionado?.referencias_ids || [];
  const atual = alvoReal === "lamina" ? daLamina : doConjunto;
  const escolhidas = rascunho || atual;

  // O banco já tem a escolha: o rascunho sai de cena.
  useEffect(() => {
    if (rascunho && iguais(rascunho, atual)) setRascunho(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [atual.join("|")]);
  useEffect(() => { setRascunho(null); }, [alvoReal, cardSelecionado?.ordem]);

  /** Grava a lista inteira; as gravações seguem em fila, a última vence. */
  const gravar = (lista: string[]) => {
    if (entregue) {
      toast.error("Trabalho entregue: as referências não mudam", {
        description: "Reabra para corrigir; a entrega anterior fica no histórico.",
        ...(onReabrir ? { action: { label: "Reabrir", onClick: onReabrir } } : {}),
      });
      return;
    }
    setRascunho(lista);
    const alvoDaVez = alvoReal;
    const ordem = cardSelecionado ? cardSelecionado.ordem : null;
    setSalvando((n) => n + 1);
    fila.current = fila.current.then(async () => {
      try {
        const r = await chamarFuncao<{ trabalho?: TrabalhoGravado; avisos_das_referencias?: string[] }>("estudio-arte", {
          acao: "configurar",
          trabalho_id: trabalho.id,
          ...(alvoDaVez === "lamina" && ordem !== null
            ? { card: { ordem, referencias_ids: lista } }
            : { conjunto: { referencias_ids: lista } }),
        });
        gravarTrabalhoNoCache(queryClient, clientId, r && r.trabalho);
        // 04/12/2026: a 4ª em diante não é cortada calada: o servidor avisa e a tela mostra.
        if (r && r.avisos_das_referencias && r.avisos_das_referencias.length) toast.warning("Referências", { description: r.avisos_das_referencias.join(" ") });
        onAtualizar();
      } catch (e) {
        setRascunho(null);
        toast.error("Referências não salvas", { description: textoDoErro(e) });
      } finally {
        setSalvando((n) => n - 1);
      }
    });
  };

  /** Escolhas sem custo da frente E (fidelidade, papéis dos quadros), pelo mesmo configurar. */
  const salvarConfig = async (corpo: Record<string, unknown>) => {
    const r = await chamarFuncao<{ trabalho?: TrabalhoGravado }>("estudio-arte", { acao: "configurar", trabalho_id: trabalho.id, ...corpo });
    gravarTrabalhoNoCache(queryClient, clientId, r && r.trabalho);
    onAtualizar();
  };

  // 04/12/2026: o nível que vale no alvo (Estilo é o padrão); os textos da tela seguem ele, nunca "replica" no Estilo.
  const nivel = fidelidadeDaLamina(alvoReal === "lamina" ? cardSelecionado : null, trabalho.direcao);
  const soEstilo = nivel === "estilo";
  const resumo = useMemo(() => {
    if (alvoReal === "lamina") {
      return daLamina.length
        ? `A lâmina ${cardSelecionado?.ordem} usa só estas, no lugar das do conjunto.`
        : `A lâmina ${cardSelecionado?.ordem} usa as do conjunto. Escolha aqui para ela ter as próprias.`;
    }
    return doConjunto.length
      ? soEstilo
        ? "O gerador usa estas só como estilo (clima, paleta, material e linguagem) em todas as lâminas que não têm as próprias; a composição é a da direção."
        : "O gerador replica estas de perto em todas as lâminas que não têm as próprias."
      : "Nenhuma escolhida: o estúdio escolhe sozinho entre as do cliente, as em destaque primeiro, sem replicar layout.";
  }, [alvoReal, daLamina.length, doConjunto.length, cardSelecionado?.ordem, soEstilo]);

  const doBanco = escolhidas.filter((id) => id.indexOf(PREFIXO_GLOBAL) === 0).length;
  const abaDoSeletor: AbaDoSeletor = abaLocal || aba;

  return (
    <div className="min-w-0 space-y-4">
      {entregue && (
        <div className="flex min-w-0 items-start rounded-lg border border-warning/50 bg-warning/10 px-3 py-2.5 text-[12px] leading-snug" role="status">
          <Lock className="mr-2 mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" />
          <span className="min-w-0 flex-1">Trabalho entregue: as referências não mudam. Reabra para corrigir.</span>
          {onReabrir && (
            <Button type="button" size="sm" variant="outline" className="ml-2 h-7 shrink-0 px-2 text-[12px]" onClick={onReabrir}>
              Reabrir
            </Button>
          )}
        </div>
      )}
      <div className="grid grid-cols-2 gap-1 rounded-lg border border-border bg-background p-1">
        <button
          type="button"
          onClick={() => onAlvo("conjunto")}
          aria-pressed={alvoReal === "conjunto"}
          className={`h-8 min-w-0 truncate rounded-md px-2 text-[12px] transition-colors ${alvoReal === "conjunto" ? "bg-secondary font-medium text-foreground ring-1 ring-border" : "text-muted-foreground hover:text-foreground"}`}
        >
          Conjunto ({doConjunto.length})
        </button>
        <button
          type="button"
          onClick={() => onAlvo("lamina")}
          disabled={!cardSelecionado}
          aria-pressed={alvoReal === "lamina"}
          className={`h-8 min-w-0 truncate rounded-md px-2 text-[12px] transition-colors disabled:opacity-50 ${alvoReal === "lamina" ? "bg-secondary font-medium text-foreground ring-1 ring-border" : "text-muted-foreground hover:text-foreground"}`}
        >
          {cardSelecionado ? `Só a lâmina ${cardSelecionado.ordem} (${daLamina.length})` : "Só uma lâmina"}
        </button>
      </div>

      <div className="space-y-2">
        <div className="flex min-w-0 items-start">
          <p className="min-w-0 flex-1 text-[12px] leading-relaxed text-muted-foreground">
            {resumo}
            {escolhidas.length > 0 && doBanco > 0 ? ` ${doBanco} do banco da agência.` : ""}
          </p>
          {salvando > 0 && <Loader2 className="ml-2 mt-0.5 h-4 w-4 shrink-0 animate-spin text-muted-foreground" />}
          {alvoReal === "lamina" && daLamina.length > 0 && (
            <Button type="button" size="sm" variant="ghost" className="ml-1 h-7 shrink-0 px-2 text-[12px]" onClick={() => gravar([])}>
              Usar as do conjunto
            </Button>
          )}
        </div>
        <MiniaturasEscolhidas ids={escolhidas} colunas={5} onTirar={(id) => gravar(escolhidas.filter((x) => x !== id))} />
        {referenciaNaHora && (
          <EstudioReferenciaNaHora
            escolhidas={escolhidas}
            onGravar={gravar}
            alvoRotulo={alvoReal === "lamina" && cardSelecionado ? `lâmina ${cardSelecionado.ordem}` : "conjunto"}
            bloqueado={entregue}
            motivoDoBloqueio="Trabalho entregue: as referências não mudam. Reabra para corrigir."
            ouvirColarNaJanela
          />
        )}
        {escolhidas.length > 0 && (
          <p className="text-[11px] leading-snug text-muted-foreground" data-papel-das-referencias={nivel}>
            {soEstilo
              ? `Estilo: ${escolhidas.length === 1 ? "a referência dá" : "as referências dão"} só o clima, a paleta, o material e a linguagem; a composição, a cena e o texto vêm da direção. Para refazer o layout dela, escolha Idêntica na fidelidade.`
              : escolhidas.length === 1
              ? "A lâmina segue o layout desta referência, com as cores, as fontes e a logo da marca, o texto exato e a foto da lâmina."
              : "A 1ª dá a estrutura e o layout; as outras dão o tratamento da imagem e os elementos gráficos."}
          </p>
        )}
        {/* 04/12/2026: a Arte Ads mostra só a fidelidade visual (sem os extras do Estúdio). */}
        {fidelidadeVisual && !extrasDoEstudio && escolhidas.length > 0 && (
          <div className="min-w-0 pt-1" data-fidelidade-visual="">
            <p className="mb-1 text-[11px] font-medium text-muted-foreground">
              Fidelidade visual à referência{alvoReal === "lamina" && cardSelecionado ? ` (lâmina ${cardSelecionado.ordem})` : " (criativo)"}
            </p>
            <EstudioFidelidadeDaReferencia
              alvo={alvoReal}
              ordem={cardSelecionado ? cardSelecionado.ordem : undefined}
              escolha={alvoReal === "lamina" && cardSelecionado ? cardSelecionado.fidelidade_referencia : trabalho.direcao?.fidelidade_referencia}
              doTrabalho={trabalho.direcao?.fidelidade_referencia}
              bloqueado={entregue}
              onSalvar={salvarConfig}
            />
          </div>
        )}
        {extrasDoEstudio && escolhidas.length > 0 && (
          <div className="min-w-0 space-y-2 pt-1">
            <div className="min-w-0">
              <p className="mb-1 text-[11px] font-medium text-muted-foreground">
                Fidelidade à referência{alvoReal === "lamina" && cardSelecionado ? ` (lâmina ${cardSelecionado.ordem})` : " (trabalho)"}
              </p>
              <EstudioFidelidadeDaReferencia
                alvo={alvoReal}
                ordem={cardSelecionado ? cardSelecionado.ordem : undefined}
                escolha={alvoReal === "lamina" && cardSelecionado ? cardSelecionado.fidelidade_referencia : trabalho.direcao?.fidelidade_referencia}
                doTrabalho={trabalho.direcao?.fidelidade_referencia}
                bloqueado={entregue}
                onSalvar={salvarConfig}
              />
            </div>
            {/* Frente R (26/09): estética da referência, conteúdo da copy, e o rosto da pessoa (por trabalho). */}
            <EstudioAdaptarConteudo direcao={trabalho.direcao} bloqueado={entregue} onSalvar={salvarConfig} />
            <EstudioAvisoSemFonte clientId={clientId} />
            <EstudioRostoDaReferencia trabalhoId={trabalho.id} clientId={clientId} direcao={trabalho.direcao} bloqueado={entregue} onSalvar={salvarConfig} />
            {escolhidas.map((id, i) => (
              <EstudioPranchaDaReferencia
                key={id}
                trabalhoId={trabalho.id}
                referenciaId={id}
                rotulo={escolhidas.length > 1 ? `${i + 1}ª referência` : "referência"}
                bloqueado={entregue}
                onSalvar={salvarConfig}
              />
            ))}
          </div>
        )}
        {/* Frente R2 (26/09): sem referência, o rosto vale na lâmina normal quando a direção pede pessoa. */}
        {extrasDoEstudio && escolhidas.length === 0 && (
          <div className="min-w-0 pt-1">
            <EstudioRostoDaReferencia trabalhoId={trabalho.id} clientId={clientId} direcao={trabalho.direcao} bloqueado={entregue} onSalvar={salvarConfig} />
          </div>
        )}
      </div>

      <SeletorDeReferencias
        selecionados={escolhidas}
        onChange={gravar}
        max={MAX_NO_ESTUDIO}
        modo="escolher"
        colunas={3}
        porPagina={POR_PAGINA}
        alturaMax="520px"
        aba={abaDoSeletor}
        onAba={(a) => {
          if (a === "cliente" || a === "banco") {
            setAbaLocal(null);
            onAba(a);
          } else setAbaLocal(a);
        }}
      />
    </div>
  );
}
