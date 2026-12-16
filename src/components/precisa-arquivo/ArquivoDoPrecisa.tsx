import { useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, ArchiveRestore, ChevronDown } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { JanelaCentral, botao, campoTexto, foco, juntar, texto } from "@/components/sistema";
import {
  MOTIVO_MAXIMO, MOTIVO_MINIMO, arquivarPedido, lerArquivados, motivoValido, quandoArquivado, restaurarPedido,
  type ClienteRpc, type LeituraDoArquivo, type ListaDoPrecisa,
} from "@/lib/precisaArquivo";

/*
 * Arquivo do "Precisa de você" (16/12/2026): só admin vê e usa. Arquivar não
 * resolve nem aprova; restaurar devolve o item à lista. Sem a migration, a
 * leitura volta indisponível e nada aqui aparece (a lista fica como antes).
 */

export const chaveDaConsultaDoArquivo = (lista: ListaDoPrecisa) => ["precisa-arquivo", lista] as const;

export type ArquivoDaLista = {
  /** Admin e migration no banco: pode esconder e mostrar as ações. */
  ativo: boolean;
  leitura: LeituraDoArquivo | null;
  arquivar: (chave: string, motivo: string) => Promise<void>;
  restaurar: (chave: string, motivo: string) => Promise<void>;
};

export function useArquivoDoPrecisa(lista: ListaDoPrecisa): ArquivoDaLista {
  const { profile } = useAuth();
  const admin = profile?.role === "admin";
  const qc = useQueryClient();
  const cliente = supabase as unknown as ClienteRpc;
  const consulta = useQuery({
    queryKey: chaveDaConsultaDoArquivo(lista),
    enabled: admin,
    refetchInterval: 5 * 60_000,
    queryFn: () => lerArquivados(cliente, lista),
  });
  const leitura = admin ? consulta.data ?? null : null;
  const depois = () => qc.invalidateQueries({ queryKey: chaveDaConsultaDoArquivo(lista) });
  return {
    ativo: admin && leitura?.disponivel === true,
    leitura,
    arquivar: async (chave, motivo) => { await arquivarPedido(cliente, lista, chave, motivo); await depois(); },
    restaurar: async (chave, motivo) => { await restaurarPedido(cliente, lista, chave, motivo); await depois(); },
  };
}

type Acao = "arquivar" | "restaurar";

/** Janela com motivo obrigatório. A data é do servidor; aqui só se escreve o porquê. */
export function JanelaDoMotivo({ acao, assunto, aberta, onFechar, onConfirmar }: {
  acao: Acao; assunto: string; aberta: boolean; onFechar: () => void; onConfirmar: (motivo: string) => Promise<void>;
}) {
  const [motivo, setMotivo] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const valido = motivoValido(motivo);
  const fechar = () => { if (enviando) return; setMotivo(""); setErro(null); onFechar(); };
  const confirmar = async () => {
    if (!valido || enviando) return;
    setEnviando(true);
    setErro(null);
    try {
      await onConfirmar(motivo.trim());
      setMotivo("");
      onFechar();
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não foi possível gravar.");
    } finally {
      setEnviando(false);
    }
  };
  const arquivar = acao === "arquivar";
  return (
    <JanelaCentral
      aberta={aberta}
      onFechar={fechar}
      largura="sm"
      icone={arquivar ? <Archive className="h-4 w-4" /> : <ArchiveRestore className="h-4 w-4" />}
      titulo={arquivar ? "Arquivar da lista" : "Restaurar na lista"}
      descricao={assunto}
      ajuda={arquivar
        ? "Só tira este pedido da lista. Não resolve, não aprova e não muda nada na origem. Um pedido novo aparece normalmente. Dá para restaurar."
        : "O pedido volta para a lista. Nada na origem muda."}
      rodape={
        <button type="button" className={juntar(botao.primario, foco)} onClick={() => void confirmar()} disabled={!valido || enviando} data-confirmar-arquivo={acao}>
          {enviando ? "Gravando..." : arquivar ? "Arquivar" : "Restaurar"}
        </button>
      }
    >
      <label className="block min-w-0">
        <span className={juntar(texto.rotulo, "mb-1.5 block")}>Motivo (obrigatório)</span>
        <textarea
          className={campoTexto}
          value={motivo}
          maxLength={MOTIVO_MAXIMO}
          onChange={(e) => setMotivo(e.target.value)}
          placeholder={arquivar ? "Ex.: já tratado por telefone com o cliente" : "Ex.: voltou a precisar de decisão"}
          aria-required="true"
          data-motivo-do-arquivo=""
        />
      </label>
      <p className={juntar(texto.auxiliar, "mt-1.5")}>Mínimo de {MOTIVO_MINIMO} caracteres. Fica registrado com a data do servidor e quem fez.</p>
      {erro && <p className="mt-2 text-[13px] text-destructive" role="alert" data-erro-do-arquivo="">{erro}</p>}
    </JanelaCentral>
  );
}

/** Botão pequeno de arquivar (fica fora do link do cartão). */
export function BotaoArquivar({ assunto, onConfirmar, className }: { assunto: string; onConfirmar: (motivo: string) => Promise<void>; className?: string }) {
  const [aberta, setAberta] = useState(false);
  return (
    <>
      <button type="button" className={juntar(botao.icone, className)} onClick={() => setAberta(true)} title="Arquivar da lista" aria-label={`Arquivar da lista: ${assunto}`} data-arquivar-pedido="">
        <Archive className="h-4 w-4" aria-hidden="true" />
      </button>
      <JanelaDoMotivo acao="arquivar" assunto={assunto} aberta={aberta} onFechar={() => setAberta(false)} onConfirmar={onConfirmar} />
    </>
  );
}

export type ItemArquivado = { chave: string; assunto: string; detalhe?: ReactNode; arquivadoEm: string; motivo: string | null };

/** "Arquivados (N)": recolhido por padrão; cada item mostra data, motivo e Restaurar. */
export function ListaDeArquivados({ itens, onRestaurar, className }: { itens: ItemArquivado[]; onRestaurar: (chave: string, motivo: string) => Promise<void>; className?: string }) {
  const [aberta, setAberta] = useState(false);
  const [restaurando, setRestaurando] = useState<ItemArquivado | null>(null);
  if (itens.length === 0) return null;
  return (
    <div className={juntar("min-w-0", className)} data-arquivados-do-precisa={itens.length}>
      <button type="button" onClick={() => setAberta(!aberta)} aria-expanded={aberta} className={juntar(botao.secundario, "h-9")} data-abrir-arquivados="">
        <Archive className="mr-2 h-4 w-4" aria-hidden="true" />
        Arquivados ({itens.length})
        <ChevronDown className={juntar("ml-1.5 h-4 w-4 transition-transform", aberta && "rotate-180")} aria-hidden="true" />
      </button>
      {aberta && (
        <ul className="mt-3 divide-y divide-border rounded-md border border-border bg-card" aria-label="Pedidos arquivados">
          {itens.map((i) => (
            <li key={i.chave} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3" data-arquivado={i.chave}>
              <div className="min-w-0 flex-1 basis-64">
                <p className="break-words text-[13px] font-medium leading-5 text-foreground">{i.assunto}</p>
                {i.detalhe}
                <p className={juntar(texto.auxiliar, "mt-0.5 break-words")}>
                  Arquivado em {quandoArquivado(i.arquivadoEm)}{i.motivo ? ` · ${i.motivo}` : ""}
                </p>
              </div>
              <button type="button" className={juntar(botao.secundario, "h-8 shrink-0")} onClick={() => setRestaurando(i)} aria-label={`Restaurar: ${i.assunto}`} data-restaurar-pedido={i.chave}>
                <ArchiveRestore className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                Restaurar
              </button>
            </li>
          ))}
        </ul>
      )}
      <JanelaDoMotivo
        acao="restaurar"
        assunto={restaurando?.assunto ?? ""}
        aberta={restaurando !== null}
        onFechar={() => setRestaurando(null)}
        onConfirmar={(motivo) => (restaurando ? onRestaurar(restaurando.chave, motivo) : Promise.resolve())}
      />
    </div>
  );
}
