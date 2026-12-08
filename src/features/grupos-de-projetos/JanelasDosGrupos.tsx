import { useEffect, useState } from "react";
import { Loader2, Rocket } from "lucide-react";
import { JanelaCentral, botao, campo, juntar, texto } from "@/components/sistema";
import { MAX_NOME_DO_GRUPO } from "./modelo";
import type { ProdutoDoSeed } from "./sugeridos";
import type { GrupoDeProjetos } from "./tipos";

/** Janelas do meio da tela dos grupos: nome (criar e renomear), apagar e montar a partir do seed. */

export function JanelaDoNome({ aberta, inicial, titulo, rotuloDoBotao, onSalvar, onFechar }: { aberta: boolean; inicial: string; titulo: string; rotuloDoBotao: string; onSalvar: (nome: string) => Promise<string | null>; onFechar: () => void }) {
  const [nome, setNome] = useState(inicial);
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  useEffect(() => {
    if (aberta) { setNome(inicial); setErro(null); setSalvando(false); }
  }, [aberta, inicial]);
  const enviar = async () => {
    if (salvando) return;
    setSalvando(true);
    const e = await onSalvar(nome);
    setSalvando(false);
    if (e) setErro(e);
    else onFechar();
  };
  return (
    <JanelaCentral aberta={aberta} onFechar={onFechar} titulo={titulo} largura="sm" data-janela-do-nome="">
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void enviar(); }}>
        <label className={juntar(texto.etiqueta, "block")} htmlFor="nome-do-grupo">Nome do grupo</label>
        <input id="nome-do-grupo" className={juntar(campo, "h-11 text-[15px]")} value={nome} maxLength={MAX_NOME_DO_GRUPO} onChange={(e) => { setNome(e.target.value); setErro(null); }} placeholder="Ex.: Caixa" autoFocus data-campo-do-nome-do-grupo="" />
        {erro ? <p className="text-[13px] text-[#B42318]" role="alert" data-erro-do-grupo="">{erro}</p> : null}
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" className={botao.secundario} onClick={onFechar}>Cancelar</button>
          <button type="submit" className={botao.primario} disabled={salvando || !nome.trim()} data-salvar-nome-do-grupo="">
            {salvando ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden="true" /> : null}
            {rotuloDoBotao}
          </button>
        </div>
      </form>
    </JanelaCentral>
  );
}

export function JanelaDeApagar({ grupo, total, onApagar, onFechar }: { grupo: GrupoDeProjetos | null; total: number; onApagar: (id: string) => Promise<string | null>; onFechar: () => void }) {
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  useEffect(() => { setOcupado(false); setErro(null); }, [grupo]);
  return (
    <JanelaCentral aberta={!!grupo} onFechar={onFechar} titulo={grupo ? `Apagar o grupo “${grupo.nome}”?` : "Apagar grupo"} largura="sm" data-janela-de-apagar-grupo="">
      <div className="space-y-3">
        <p className={texto.corpo}>
          {total > 0 ? `Os ${total} projeto(s) deste grupo vão para “Sem grupo”. ` : "O grupo está vazio. "}
          Nenhum projeto é apagado, só o grupo.
        </p>
        {erro ? <p className="text-[13px] text-[#B42318]" role="alert">{erro}</p> : null}
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" className={botao.secundario} onClick={onFechar}>Cancelar</button>
          <button
            type="button"
            className={juntar(botao.primario, "bg-[#B42318] hover:bg-[#B42318]/90")}
            disabled={ocupado}
            data-confirmar-apagar-grupo=""
            onClick={async () => {
              if (!grupo) return;
              setOcupado(true);
              const e = await onApagar(grupo.id);
              setOcupado(false);
              if (e) setErro(e);
              else onFechar();
            }}
          >
            {ocupado ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden="true" /> : null}
            Apagar o grupo
          </button>
        </div>
      </div>
    </JanelaCentral>
  );
}

export interface ItemDoSeed extends ProdutoDoSeed {
  /** Projeto já montado a partir deste produto (null = ainda não). */
  projetoId: string | null;
}

export function JanelaDoSeed({ grupo, sugeridos, outros, onMontar, onAbrir, onFechar }: { grupo: GrupoDeProjetos | null; sugeridos: ItemDoSeed[]; outros: ItemDoSeed[]; onMontar: (produto: ProdutoDoSeed, grupo: GrupoDeProjetos) => Promise<void>; onAbrir: (projetoId: string) => void; onFechar: () => void }) {
  const [montando, setMontando] = useState<string | null>(null);
  const linha = (p: ItemDoSeed) => (
    <li key={p.id} className="flex items-center gap-3 rounded-[16px] border border-[#E9ECEF] bg-white px-4 py-2.5" data-produto-do-seed={p.id}>
      <span className="min-w-0 flex-1 truncate text-[15px] font-medium text-[#111]">{p.nome}</span>
      {p.projetoId ? (
        <button type="button" className={juntar(botao.secundario, "h-9")} onClick={() => onAbrir(p.projetoId!)} data-abrir-rascunho={p.id}>Abrir rascunho</button>
      ) : (
        <button
          type="button"
          className={juntar(botao.primario, "h-9")}
          disabled={montando !== null}
          data-montar-do-seed={p.id}
          onClick={async () => {
            if (!grupo) return;
            setMontando(p.id);
            try { await onMontar(p, grupo); } finally { setMontando(null); }
          }}
        >
          {montando === p.id ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden="true" /> : <Rocket className="mr-1.5 h-4 w-4" aria-hidden="true" />}
          Montar rascunho
        </button>
      )}
    </li>
  );
  return (
    <JanelaCentral aberta={!!grupo} onFechar={onFechar} titulo={grupo ? `Montar funil a partir do seed · ${grupo.nome}` : "Montar funil"} descricao="Um mapa rascunho por clique, neste grupo." ajuda="Cria um mapa rascunho do produto, neste grupo, com a oferta e o preço do seed de ofertas como estão. Um por vez; nada é criado sem o seu clique." largura="lg" data-janela-do-seed="">
      <div className="space-y-4">
        {sugeridos.length ? <ul className="space-y-2" data-seed-sugeridos="">{sugeridos.map(linha)}</ul> : <p className={texto.auxiliar} data-seed-vazio="">Nenhum produto do seed está previsto para este grupo.</p>}
        {outros.length ? (
          <details className="rounded-[16px] border border-[#E9ECEF] bg-[#FAFAFB] px-4 py-2" data-seed-outros="">
            <summary className="cursor-pointer text-[14px] font-medium text-[#3D4247]">Outros produtos do seed ({outros.length})</summary>
            <ul className="mt-2 space-y-2">{outros.map(linha)}</ul>
          </details>
        ) : null}
      </div>
    </JanelaCentral>
  );
}
