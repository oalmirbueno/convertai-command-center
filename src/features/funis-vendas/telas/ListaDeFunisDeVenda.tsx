import { Link } from "react-router-dom";
import { StatusPill } from "@/components/ds";
import { CabecalhoDePagina, Painel, Secao, espaco, juntar, lista, texto } from "@/components/sistema";
import { rotuloPrincipalDoKpi } from "../data/mapear";
import { rotuloDoPreco, statusCurtoDoPreco } from "../data/preco";
import type { ItemDaLista, MapaDaTela, Preco } from "../tipos";

function nomeDoNo(mapa: MapaDaTela, id: string): string {
  return mapa.esteiraMestra.nos.find((no) => no.id === id)?.nome || id;
}

function nomeDoProduto(mapa: MapaDaTela, id: string | null): string {
  if (!id) return "Casa";
  return mapa.funis.find((item) => item.produto.id === id)?.produto.nome || id;
}

function pillDoCanal(canal: ItemDaLista["funil"]["canal"], rotulo: string): string | null {
  const baixo = rotulo.toLowerCase();
  if (canal === "trafego_pago" && /an[uú]ncio|tr[aá]fego|verba/.test(baixo)) return "Tráfego pago";
  if (canal === "landing_page" && /\blp\b|landing|checkout|aceleriq\.|p[aá]gina\s+\//.test(baixo)) return "Landing";
  if (canal === "resposta_direta" && /resposta direta/.test(baixo)) return "Resposta direta";
  if (canal === "whatsapp" && /whatsapp/.test(baixo)) return "WhatsApp";
  if (canal === "direct" && /direct/.test(baixo)) return "Direct";
  return null;
}

function statusCurto(status: string): string {
  const frase = status.split(".")[0]?.trim() || status;
  if (frase.length <= 88) return frase;
  return `${frase.slice(0, 85).trim()}...`;
}

export function PrecoVisivel({ preco }: { preco: Preco | null }) {
  const rotulo = rotuloDoPreco(preco);
  const status = statusCurtoDoPreco(preco);
  return (
    <span data-preco={rotulo}>
      <span className={texto.corpo}>{rotulo}</span>
      {status ? <span className={juntar("ml-2", "inline-flex h-5 items-center rounded-full bg-muted px-2 text-[11px] font-medium text-muted-foreground")}>{status}</span> : null}
    </span>
  );
}

function PainelInformativo({ mapa }: { mapa: MapaDaTela }) {
  const { nos, arestas } = mapa.esteiraMestra;
  return (
    <div className={juntar(espaco.grade, "lg:grid-cols-2")}>
      <Painel
        titulo="Esteira mestra"
        resumo={`${nos.length} passos, ${arestas.length} ligações`}
        recolhidoDeInicio
        ajuda="Caminho da casa, do ímã de lead até os produtos. Só leitura do mapa."
      >
        <ul className={lista.aberta}>
          {arestas.map((aresta) => (
            <li key={`${aresta.de}-${aresta.para}-${aresta.tipo}`} className={lista.linha}>
              <div className="min-w-0">
                <p className={juntar(texto.corpo, "truncate")}>{nomeDoNo(mapa, aresta.de)} → {nomeDoNo(mapa, aresta.para)}</p>
                <p className={juntar(texto.auxiliar, "truncate")}>{aresta.tipo}: {aresta.condicao}</p>
              </div>
            </li>
          ))}
        </ul>
      </Painel>
      <Painel
        titulo="Decisões do Almir"
        resumo={`${mapa.decisoesDoAlmir.length} decisões`}
        recolhidoDeInicio
        ajuda="O que ainda depende do Almir. Preço sem decisão aparece como Decisão do Almir."
      >
        <ul className={lista.aberta}>
          {mapa.decisoesDoAlmir.map((decisao) => (
            <li key={`${decisao.produtoId}-${decisao.decisao}`} className={lista.linha}>
              <div className="min-w-0">
                <p className={texto.corpo}>{decisao.decisao}</p>
                <p className={texto.auxiliar}>{decisao.tipo} · {nomeDoProduto(mapa, decisao.produtoId)}</p>
              </div>
            </li>
          ))}
        </ul>
      </Painel>
      {mapa.conflitos.length > 0 && (
        <Painel
          titulo="Conflitos do mapa"
          resumo={`${mapa.conflitos.length} pontos`}
          recolhidoDeInicio
          ajuda="Números que o mapa não conciliou. A tela não escolhe um deles."
        >
          <ul className={lista.aberta}>
            {mapa.conflitos.map((conflito) => (
              <li key={conflito} className={lista.linha}>
                <p className={texto.corpo}>{conflito}</p>
              </li>
            ))}
          </ul>
        </Painel>
      )}
    </div>
  );
}

function CartaoDoFunil({ item }: { item: ItemDaLista }) {
  return (
    <Painel recolher={false} className="h-full">
      <Link to={`/funis/${item.produto.slug}`} className="block min-w-0 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" data-funil={item.produto.slug}>
        <p className={juntar(texto.tituloSecao, "truncate")}>{item.funil.nome}</p>
        <p className={juntar(texto.auxiliar, "mt-1 truncate")}>{item.funil.canalRotulo}</p>
        <div className="mt-3 flex flex-wrap items-center">
          {pillDoCanal(item.funil.canal, item.funil.canalRotulo) ? (
            <StatusPill tone="neutral">{pillDoCanal(item.funil.canal, item.funil.canalRotulo)}</StatusPill>
          ) : null}
          <span className={juntar(texto.auxiliar, pillDoCanal(item.funil.canal, item.funil.canalRotulo) ? "ml-2" : "")}>{item.icps} ICPs</span>
        </div>
        <p className={juntar(texto.auxiliar, "mt-3 truncate")}>{statusCurto(item.funil.status)}</p>
        <p className={juntar(texto.corpo, "mt-3")} data-kpis={item.produto.slug}>{rotuloPrincipalDoKpi(item.kpis)}</p>
        <p className="mt-2"><PrecoVisivel preco={item.precoPrincipal} /></p>
      </Link>
    </Painel>
  );
}

export default function ListaDeFunisDeVenda({ mapa }: { mapa: MapaDaTela }) {
  const grupos: Array<{ grupo: string; itens: ItemDaLista[] }> = [];
  for (const item of mapa.funis) {
    const atual = grupos.find((grupo) => grupo.grupo === item.produto.grupo);
    if (atual) atual.itens.push(item);
    else grupos.push({ grupo: item.produto.grupo, itens: [item] });
  }
  return (
    <div className={espaco.pagina}>
      <CabecalhoDePagina
        titulo="Funis de venda"
        descricao={mapa.geradoEm ? `Mapa ${mapa.versao || ""} · ${mapa.geradoEm}` : "Mapa local"}
        ajuda="Ofertas, ICPs, canais e esteira da Aceleriq. Nesta fase o mapa é um arquivo do repositório. Anúncio aparece como sem dado."
      />
      <PainelInformativo mapa={mapa} />
      {grupos.map((grupo) => (
        <Secao key={grupo.grupo} titulo={grupo.grupo} recolher={false} descricao={`${grupo.itens.length} funis`}>
          <div className={juntar(espaco.grade, "sm:grid-cols-2 xl:grid-cols-3")}>
            {grupo.itens.map((item) => <CartaoDoFunil key={item.funil.id} item={item} />)}
          </div>
        </Secao>
      ))}
    </div>
  );
}
