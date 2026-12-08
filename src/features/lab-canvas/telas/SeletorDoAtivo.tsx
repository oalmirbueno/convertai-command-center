import { ArrowUpRight, Copy, Link2, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { useLinksDoCliente } from "@/lib/linksDoCliente";
import { ROTULO_DA_REDE, ROTULO_DO_GRUPO } from "../../../../supabase/functions/mcp-server/modulos/links-do-cliente";
import { ativoDaEtapa, escolhaDaEtapa, escolhasComAtivo, linkDaEscolha, type EscolhaDoAtivo } from "../ativos";
import type { EtapaDoMapa } from "../tipos";

/**
 * Leva C (t146u): escolher o produto, o grupo/comunidade ou a rede da BASE do cliente
 * (Links e ativos do cadastro). O link entra sozinho e segue a base: mudou lá, muda aqui.
 */

interface Props {
  etapa: EtapaDoMapa;
  clienteId: string | null;
  onMudar: (parcial: Partial<EtapaDoMapa>) => void;
  /** Nó de página já mostra o link na barra de cima: sem repetir. */
  semLink?: boolean;
}

const SELECT = "h-11 w-full rounded-xl border border-[#E4E7EA] bg-white px-3 text-[14px] text-[#111] outline-none focus:border-[#111] focus:ring-2 focus:ring-[#00A500]/50";

const dominio = (u: string | null | undefined) => String(u || "").replace(/^https?:\/\/(www\.)?/, "").replace(/\/+$/, "");

export default function SeletorDoAtivo({ etapa: e, clienteId, onMudar, semLink }: Props) {
  const tipo = ativoDaEtapa(e.tipo);
  const { links, redes, carregando } = useLinksDoCliente(clienteId);
  if (!tipo) return null;
  const escolha = escolhaDaEtapa(e);
  const vivo = linkDaEscolha(escolha, links, redes);

  type Opcao = { id: string; rotulo: string; link: string | null };
  let opcoes: Opcao[] = [];
  let titulo = "";
  if (tipo.tipo === "produto") {
    titulo = tipo.campo === "checkout" ? "Produto (checkout da base)" : "Produto (página da base)";
    opcoes = links.produtos.map((p) => {
      const link = tipo.campo === "checkout" ? p.checkout || p.landing : p.landing || p.checkout;
      return { id: p.id, rotulo: `${p.nome}${link ? ` · ${dominio(link)}` : " · sem link"}`, link };
    });
  } else if (tipo.tipo === "grupo") {
    titulo = "Grupo ou comunidade (da base)";
    opcoes = links.grupos.map((g) => ({ id: g.id, rotulo: `${g.nome || ROTULO_DO_GRUPO[g.tipo]} · ${ROTULO_DO_GRUPO[g.tipo]}`, link: g.link }));
  } else {
    const daRede = redes.filter((r) => r.rede === tipo.rede);
    const lista = daRede.length ? daRede : redes;
    titulo = `${tipo.rede ? ROTULO_DA_REDE[tipo.rede] : "Rede"} (da base)`;
    opcoes = lista.map((r) => ({ id: r.id, rotulo: `${ROTULO_DA_REDE[r.rede]} · ${r.usuario ? `@${r.usuario}` : dominio(r.link)}${r.origem === "conexao" ? " (conexão)" : ""}`, link: r.link }));
  }

  const escolher = (id: string) => {
    if (!id) { onMudar({ escolhas: escolhasComAtivo(e, null) }); return; }
    const nova: EscolhaDoAtivo = { tipo: tipo.tipo, id, ...(tipo.campo ? { campo: tipo.campo } : {}) };
    const l = linkDaEscolha(nova, links, redes);
    onMudar({ escolhas: escolhasComAtivo(e, nova), ...(l && l.link ? { url: l.link } : {}) });
  };
  const cadastro = clienteId ? `/clientes?client=${encodeURIComponent(clienteId)}&section=links` : "/clientes";
  const perdida = !!escolha && !vivo;

  return (
    <div className="rounded-xl bg-[#F6F7F8] p-3" data-seletor-do-ativo={tipo.tipo}>
      <div className="mb-2 flex items-center justify-between">
        <span className="flex items-center text-[13px] font-semibold text-[#2B2F33]"><Link2 className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />{titulo}</span>
        <a href={cadastro} className="text-[12px] font-semibold text-[#007A00] hover:underline" data-cadastrar-na-base="">{opcoes.length ? "Editar na base" : "Cadastrar na base"}</a>
      </div>
      {!clienteId ? (
        <p className="text-[13px] text-[#4A5057]">Escolha o dono do mapa no topo para puxar os links da base.</p>
      ) : carregando ? (
        <p className="flex items-center text-[13px] text-[#4A5057]"><Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden="true" />Lendo a base…</p>
      ) : opcoes.length ? (
        <select className={SELECT} value={escolha && !perdida ? escolha.id : ""} onChange={(v) => escolher(v.target.value)} aria-label={titulo} data-escolha-do-ativo="">
          <option value="">Escolher da base…</option>
          {opcoes.map((o) => <option key={o.id} value={o.id}>{o.rotulo}</option>)}
        </select>
      ) : (
        <p className="text-[13px] text-[#4A5057]">Nada cadastrado ainda. Cadastre uma vez e todo nó puxa daqui.</p>
      )}
      {perdida ? <p className="mt-2 rounded-xl bg-[#FFF6E5] px-3 py-2 text-[12px] text-[#7A5600]">O item escolhido saiu da base. Escolha outro.</p> : null}
      {vivo && vivo.link && !semLink ? (
        <div className="mt-2 flex items-center rounded-xl bg-[#F1FBF1] px-3 py-2" data-link-puxado="">
          <span className="min-w-0 flex-1 truncate text-[13px] text-[#0B5D0B]" title={vivo.link}>{vivo.link}</span>
          <button type="button" className="ml-2 rounded-lg p-1 text-[#0B5D0B] hover:bg-white" aria-label="Copiar o link" onClick={() => { void navigator.clipboard?.writeText(vivo.link || "").then(() => toast.success("Link copiado")).catch(() => undefined); }}><Copy className="h-3.5 w-3.5" /></button>
          <a href={vivo.link} target="_blank" rel="noopener noreferrer" className="ml-1 rounded-lg p-1 text-[#0B5D0B] hover:bg-white" aria-label="Abrir o link"><ArrowUpRight className="h-3.5 w-3.5" /></a>
        </div>
      ) : null}
    </div>
  );
}
