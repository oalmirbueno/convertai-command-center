import { useState } from "react";
import { ExternalLink } from "lucide-react";
import { StatusPill } from "@/components/ds";
import { Secao, botao, juntar, lista, texto } from "@/components/sistema";
import { rotuloDoKpi } from "../data/kpis";
import type { CopyDeOferta, DetalheDoFunil, IcpDeVenda } from "../tipos";
import { PrecoVisivel } from "./ListaDeFunisDeVenda";

function linha(valor: string | null | undefined): string {
  return valor && valor.trim() ? valor : "sem dado";
}

function Bloco({ rotulo, valor }: { rotulo: string; valor: string | null }) {
  return (
    <div className="mt-3">
      <p className={texto.rotulo}>{rotulo}</p>
      <p className={juntar(texto.corpo, "mt-1")}>{linha(valor)}</p>
    </div>
  );
}

export function AbaCopy({ detalhe }: { detalhe: DetalheDoFunil }) {
  const copy: CopyDeOferta = detalhe.copy;
  return (
    <Secao titulo="Copy" recolher={false} descricao="Texto base do mapa">
      <Bloco rotulo="Headline" valor={copy.headline} />
      <Bloco rotulo="Subheadline" valor={copy.subheadline} />
      <div className="mt-3">
        <p className={texto.rotulo}>Bullets</p>
        {copy.bullets.length === 0 ? <p className={juntar(texto.corpo, "mt-1")}>sem dado</p> : (
          <ul className={lista.aberta}>
            {copy.bullets.map((bullet) => <li key={bullet} className={lista.linha}><p className={texto.corpo}>{bullet}</p></li>)}
          </ul>
        )}
      </div>
      <Bloco rotulo="CTA" valor={copy.cta} />
      <Bloco rotulo="Abertura no Direct" valor={copy.aberturaDirect} />
      <Bloco rotulo="Objeção" valor={copy.objecao} />
      <Bloco rotulo="Resposta" valor={copy.resposta} />
      <div className="mt-3">
        <p className={texto.rotulo}>Não dizer</p>
        {copy.naoDizer.length === 0 ? <p className={juntar(texto.corpo, "mt-1")}>sem dado</p> : (
          <ul className={lista.aberta}>
            {copy.naoDizer.map((item) => <li key={item} className={lista.linha}><p className={texto.corpo}>{item}</p></li>)}
          </ul>
        )}
      </div>
      <div className="mt-6">
        <p className={texto.tituloSecao}>Ofertas</p>
        <ul className={juntar(lista.aberta, lista.divisoria, "mt-2")}>
          {detalhe.ofertas.map((oferta) => (
            <li key={oferta.id} className="px-2 py-3" data-oferta={oferta.id}>
              <p className={texto.corpo}>{oferta.nome}</p>
              <p className={juntar(texto.auxiliar, "mt-1")}>{linha(oferta.oQueE)}</p>
              <p className="mt-2"><PrecoVisivel preco={oferta.preco} /></p>
              {oferta.preco.nota && rotuloDoPrecoSeguro(oferta.preco.status) ? (
                <p className={juntar(texto.auxiliar, "mt-1")}>Nota do mapa: {oferta.preco.nota}</p>
              ) : null}
            </li>
          ))}
        </ul>
      </div>
    </Secao>
  );
}

function rotuloDoPrecoSeguro(status: string): boolean {
  return status !== "decisao_almir" && status !== "pendente";
}

function FichaDoIcp({ icp }: { icp: IcpDeVenda }) {
  return (
    <li className="px-2 py-3" data-icp={icp.id}>
      <p className={texto.corpo}>{icp.nome}</p>
      <div className="mt-2 flex flex-wrap items-center">
        <StatusPill tone="neutral">{icp.nivelEvidencia || "sem dado"}</StatusPill>
        <span className={juntar(texto.auxiliar, "ml-2")}>{icp.statusTeste}</span>
      </div>
      <Bloco rotulo="Hipótese de ângulo" valor={icp.hipotese} />
      <Bloco rotulo="Dor" valor={icp.dor} />
      <Bloco rotulo="Gatilho" valor={icp.gatilho} />
      <Bloco rotulo="Objeção" valor={icp.objecao} />
      <Bloco rotulo="Quem decide" valor={icp.quemDecide} />
      <Bloco rotulo="Canal" valor={icp.canal} />
      <Bloco rotulo="Evidência" valor={icp.evidencia} />
      <Bloco rotulo="Faturamento alvo" valor={icp.faturamentoAlvo} />
    </li>
  );
}

export function AbaIcps({ detalhe }: { detalhe: DetalheDoFunil }) {
  return (
    <Secao titulo="ICPs" recolher={false} descricao={`${detalhe.icps.length} no mapa`}>
      <Bloco rotulo="Métrica primária" valor={detalhe.metricaPrimaria} />
      <Bloco rotulo="Métrica secundária" valor={detalhe.metricaSecundaria} />
      <Bloco rotulo="Regra de decisão" valor={detalhe.regraDeDecisao} />
      {detalhe.icps.length === 0 ? <p className={juntar(texto.corpo, "mt-4")}>sem dado</p> : (
        <ul className={juntar(lista.aberta, lista.divisoria, "mt-4")}>
          {detalhe.icps.map((icp) => <FichaDoIcp key={icp.id} icp={icp} />)}
        </ul>
      )}
      {detalhe.descartados.length > 0 && (
        <div className="mt-4">
          <p className={texto.rotulo}>Descartados por ora</p>
          <ul className={lista.aberta}>
            {detalhe.descartados.map((item) => <li key={item} className={lista.linha}><p className={texto.corpo}>{item}</p></li>)}
          </ul>
        </div>
      )}
    </Secao>
  );
}

export function AbaLanding({ detalhe }: { detalhe: DetalheDoFunil }) {
  const [bloqueou, setBloqueou] = useState(false);
  return (
    <Secao titulo="Landing" recolher={false} descricao={detalhe.landingRotulo || "sem dado"}>
      {!detalhe.landingUrl ? <p className={texto.corpo}>sem dado</p> : (
        <div>
          <p className={texto.auxiliar}>Se a página ficar em branco, o site bloqueou a exibição aqui.</p>
          <a className={juntar(botao.secundario, "mt-3")} href={detalhe.landingUrl} target="_blank" rel="noreferrer">
            <ExternalLink className="mr-2 h-4 w-4" aria-hidden="true" />
            Abrir em nova aba
          </a>
          {bloqueou ? <p className={juntar(texto.corpo, "mt-3")}>O site bloqueou o embed.</p> : null}
          <iframe
            title={`Landing de ${detalhe.funil.nome}`}
            src={detalhe.landingUrl}
            sandbox="allow-scripts allow-popups"
            referrerPolicy="no-referrer"
            className="mt-4 h-96 w-full rounded-md border border-border"
            onError={() => setBloqueou(true)}
          />
        </div>
      )}
    </Secao>
  );
}

export function AbaCriativos({ detalhe }: { detalhe: DetalheDoFunil }) {
  return (
    <div className="grid min-w-0 gap-6 lg:grid-cols-2">
      <Secao titulo="Canais" recolher={false} descricao={`${detalhe.canais.length} no mapa`}>
        {detalhe.canais.length === 0 ? <p className={texto.corpo}>sem dado</p> : (
          <ul className={juntar(lista.aberta, lista.divisoria)}>
            {detalhe.canais.map((canal) => (
              <li key={canal.canal} className="px-2 py-3">
                <p className={texto.corpo}>{canal.canal}</p>
                <p className={juntar(texto.auxiliar, "mt-1")}>{linha(canal.papel)}</p>
                <p className={juntar(texto.auxiliar, "mt-1")}>{linha(canal.observacao)}</p>
              </li>
            ))}
          </ul>
        )}
      </Secao>
      <Secao titulo="Criativos" recolher={false} descricao={`${detalhe.criativos.length} no mapa`}>
        {detalhe.criativos.length === 0 ? <p className={texto.corpo}>sem dado</p> : (
          <ul className={juntar(lista.aberta, lista.divisoria)}>
            {detalhe.criativos.map((criativo) => (
              <li key={criativo.formato} className="px-2 py-3">
                <p className={texto.corpo}>{criativo.formato}</p>
                <p className={juntar(texto.auxiliar, "mt-1")}>{linha(criativo.angulo)}</p>
              </li>
            ))}
          </ul>
        )}
      </Secao>
    </div>
  );
}

export function AbaKpis({ detalhe }: { detalhe: DetalheDoFunil }) {
  const anuncio = detalhe.kpis.filter((kpi) => kpi.fonte === "ads");
  const manuais = detalhe.kpis.filter((kpi) => kpi.fonte !== "ads");
  return (
    <Secao titulo="KPIs" recolher={false} descricao="Anúncio sem dado nesta fase">
      <ul className={juntar(lista.aberta, lista.divisoria)} data-kpis-do-funil={detalhe.funil.id}>
        {anuncio.map((kpi) => (
          <li key={kpi.id} className={lista.linha} data-kpi={kpi.id}>
            <div className="min-w-0 flex-1">
              <p className={texto.corpo}>{kpi.nome}</p>
              <p className={texto.auxiliar}>fonte {kpi.fonte}</p>
            </div>
            <span className={texto.corpo} data-valor-kpi={rotuloDoKpi(kpi)}>{rotuloDoKpi(kpi)}</span>
            {kpi.marca ? <span className="ml-2"><StatusPill tone="warning">{kpi.marca}</StatusPill></span> : null}
          </li>
        ))}
      </ul>
      {manuais.length > 0 && (
        <div className="mt-4">
          <p className={texto.rotulo}>Métricas do plano de teste</p>
          <ul className={lista.aberta}>
            {manuais.map((kpi) => (
              <li key={kpi.id} className={lista.linha}>
                <div className="min-w-0 flex-1">
                  <p className={texto.corpo}>{kpi.nome}</p>
                </div>
                <span className={juntar(texto.auxiliar, "ml-3")}>{rotuloDoKpi(kpi)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Secao>
  );
}

export function AbaIntegracoes({ detalhe }: { detalhe: DetalheDoFunil }) {
  return (
    <Secao titulo="Integrações" recolher={false} descricao="Sem ação nesta fase">
      <div className="grid min-w-0 gap-4 sm:grid-cols-2">
        {detalhe.integracoes.map((item) => (
          <article key={item.tipo} className="min-w-0 rounded-md border border-border p-4" data-integracao={item.tipo}>
            <p className={texto.rotulo}>{item.tipo === "hermes" ? "Hermes" : "n8n"}</p>
            <p className={juntar(texto.tituloSecao, "mt-1")}>{item.nome}</p>
            <p className="mt-2"><StatusPill tone="neutral">{item.modo}</StatusPill></p>
            <p className={juntar(texto.auxiliar, "mt-3")}>{linha(item.detalhe)}</p>
          </article>
        ))}
      </div>
    </Secao>
  );
}
