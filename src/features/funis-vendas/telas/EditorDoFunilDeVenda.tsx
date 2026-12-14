import { useMemo } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { PillTabs, type PillTab } from "@/components/ds";
import { CabecalhoDePagina, botao, juntar, texto } from "@/components/sistema";
import { enderecoNoLaboratorio } from "../data/repositorioLocal";
import type { DetalheDoFunil } from "../tipos";
import AbaEsteira from "./AbaEsteira";
import { AbaCopy, AbaCriativos, AbaIcps, AbaIntegracoes, AbaKpis, AbaLanding } from "./AbasDeLeitura";

const ABAS = ["esteira", "copy", "icps", "landing", "criativos", "kpis", "integracoes"] as const;
type Aba = (typeof ABAS)[number];

const ROTULOS: Record<Aba, string> = {
  esteira: "Esteira",
  copy: "Copy",
  icps: "ICPs",
  landing: "Landing",
  criativos: "Criativos e canais",
  kpis: "KPIs",
  integracoes: "Integrações",
};

function abaValida(valor: string | null): Aba {
  return ABAS.includes(valor as Aba) ? valor as Aba : "esteira";
}

export default function EditorDoFunilDeVenda({ detalhe }: { detalhe: DetalheDoFunil }) {
  const [busca, setBusca] = useSearchParams();
  const aba = abaValida(busca.get("aba"));
  const abas: PillTab<Aba>[] = useMemo(
    () => ABAS.map((valor) => ({
      value: valor,
      label: ROTULOS[valor],
      count: valor === "icps" ? detalhe.icps.length : undefined,
    })),
    [detalhe.icps.length],
  );

  return (
    <div className="min-w-0 space-y-6">
      <CabecalhoDePagina
        titulo={detalhe.funil.nome}
        descricao={detalhe.produto.grupo}
        voltar={{ para: "/funis", rotulo: "Funis" }}
        ajuda="Editor do funil de venda. A esteira reordena só neste navegador. As outras abas leem o mapa."
        acoes={detalhe.funil.labProjetoId ? (
          <Link className={botao.primario} to={enderecoNoLaboratorio(detalhe.funil.labProjetoId)} data-abrir-laboratorio={detalhe.funil.labProjetoId}>
            Abrir no Laboratório
          </Link>
        ) : null}
      />
      <p className={juntar(texto.auxiliar, "truncate")}>{detalhe.funil.canalRotulo}</p>
      <PillTabs
        label="Abas do funil de venda"
        tabs={abas}
        value={aba}
        onChange={(valor) => {
          const proxima = new URLSearchParams(busca);
          if (valor === "esteira") proxima.delete("aba");
          else proxima.set("aba", valor);
          setBusca(proxima, { replace: true });
        }}
      />
      <div data-aba={aba}>
        {aba === "esteira" && <AbaEsteira detalhe={detalhe} />}
        {aba === "copy" && <AbaCopy detalhe={detalhe} />}
        {aba === "icps" && <AbaIcps detalhe={detalhe} />}
        {aba === "landing" && <AbaLanding detalhe={detalhe} />}
        {aba === "criativos" && <AbaCriativos detalhe={detalhe} />}
        {aba === "kpis" && <AbaKpis detalhe={detalhe} />}
        {aba === "integracoes" && <AbaIntegracoes detalhe={detalhe} />}
      </div>
    </div>
  );
}
