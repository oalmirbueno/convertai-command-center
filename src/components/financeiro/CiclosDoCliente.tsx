import { useMemo, useState } from "react";
import { HandCoins } from "lucide-react";
import { toast } from "sonner";
import { EstadoVazio, Secao, SeletorCompacto, botao, campo, juntar, superficie, texto } from "@/components/sistema";
import { StatusPill, type Tone } from "@/components/ds";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { dataDoPortal } from "@/lib/clientes/cobrancaDoPortal";
import { todayBR } from "@/lib/dateBR";
import {
  FILTROS_DE_SITUACAO,
  ORDEM_DOS_GRUPOS,
  ROTULO_DA_SITUACAO,
  ROTULO_DA_SITUACAO_NO_PORTAL,
  ROTULO_DO_GRUPO,
  filtrarHistorico,
  resumirCliente,
  rotuloDaCompetencia,
  somarMeses,
  type ClienteBruto,
  type CobrancaBruta,
  type ExtraBruto,
  type FiltroDeSituacao,
  type GrupoDoTitulo,
  type PlanoDePagamentoBruto,
  type Previsao,
  type SituacaoDoTitulo,
  type Titulo,
} from "@/lib/financeiro/ciclosDoCliente";
import {
  PALAVRA_DE_CONFIRMACAO,
  novaChaveDePerdao,
  perdoarTitulo,
  type PerdaoDoHistorico,
} from "@/lib/financeiro/perdaoDoTitulo";

/**
 * Ciclos do cliente (14/12/2026): mensalidades, adicionais e avulsos/parcelas separados por serviço, com
 * vencidos (competência e vencimento originais), mês atual, próximo mês, previsão do próximo ciclo e
 * histórico filtrável. A mesma peça serve o admin (com perdão auditável) e o portal do cliente (sem dado
 * interno: nada de autor, motivo ou botão; perdoado aparece como "Dispensado").
 */

const dinheiro = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

const TOM_DA_SITUACAO: Record<SituacaoDoTitulo, Tone> = {
  aberto: "warning",
  atrasado: "danger",
  pago: "success",
  pago_em_parte: "info",
  perdoado: "neutral",
  cancelado: "neutral",
};

export interface CiclosDoClienteProps {
  modo: "admin" | "cliente";
  cliente: ClienteBruto;
  cobrancas: CobrancaBruta[];
  planos: PlanoDePagamentoBruto[];
  extras?: ExtraBruto[];
  /** AAAA-MM-DD (São Paulo). */
  hoje?: string;
  /** Admin de verdade (não visualizando como cliente). O servidor valida de novo. */
  podePerdoar?: boolean;
  perdoes?: PerdaoDoHistorico[];
  nomesDosAutores?: Record<string, string>;
  onPerdoado?: () => void | Promise<void>;
}

export default function CiclosDoCliente({
  modo,
  cliente,
  cobrancas,
  planos,
  extras,
  hoje = todayBR(),
  podePerdoar = false,
  perdoes = [],
  nomesDosAutores = {},
  onPerdoado,
}: CiclosDoClienteProps) {
  const admin = modo === "admin";
  const rotulos = admin ? ROTULO_DA_SITUACAO : ROTULO_DA_SITUACAO_NO_PORTAL;
  const resumo = useMemo(
    () => resumirCliente({ cliente, cobrancas, planos, extras, hoje }),
    [cliente, cobrancas, planos, extras, hoje],
  );
  const [situacao, setSituacao] = useState<FiltroDeSituacao>("todas");
  const [grupo, setGrupo] = useState<GrupoDoTitulo | "todos">("todos");
  const [servico, setServico] = useState<string>("todos");
  const [de, setDe] = useState("");
  const [ate, setAte] = useState("");
  const [perdoando, setPerdoando] = useState<{ titulo: Titulo; chave: string } | null>(null);

  const atual = hoje.slice(0, 7);
  const proximo = somarMeses(atual, 1);
  const servicosDoFiltro = useMemo(() => {
    const vistos = new Map<string, string>();
    for (const t of resumo.titulos) if (grupo === "todos" || t.grupo === grupo) vistos.set(t.servico.chave, t.servico.nome);
    return Array.from(vistos.entries()).map(([valor, rotulo]) => ({ valor, rotulo }));
  }, [resumo.titulos, grupo]);
  const historico = filtrarHistorico(resumo.titulos, { situacao, grupo, servico, de: de || undefined, ate: ate || undefined });
  const t = resumo.totais;

  if (!resumo.titulos.length && !resumo.previsoes.length) {
    return <EstadoVazio compacto titulo="Sem cobrança." descricao="Mensalidades, adicionais e parcelas aparecem aqui." />;
  }

  const linha = (titulo: Titulo, comAcao = true) => (
    <li key={titulo.chave} className="flex min-w-0 items-center py-3" data-titulo={titulo.chave}>
      <div className="mr-3 min-w-0 flex-1">
        <p className={juntar(texto.corpo, "min-w-0 truncate font-medium")}>{titulo.descricao}</p>
        <p className={juntar(texto.auxiliar, "mt-0.5 truncate tabular-nums")}>
          {titulo.servico.nome}
          {titulo.competencia ? ` · competência ${rotuloDaCompetencia(titulo.competencia)}` : ""}
          {titulo.vencimento ? ` · vence ${dataDoPortal(titulo.vencimento)}` : ""}
          {titulo.pagoEm && titulo.recebido > 0 ? ` · pago ${dataDoPortal(titulo.pagoEm)}` : ""}
        </p>
      </div>
      <div className="mr-2 flex shrink-0 flex-col items-end">
        <span className="text-[13px] font-semibold tabular-nums text-foreground">
          {dinheiro(titulo.saldo > 0 ? titulo.saldo : titulo.situacao === "perdoado" ? titulo.perdoado : titulo.recebido || titulo.valor)}
        </span>
        {(titulo.recebido > 0 && titulo.recebido < titulo.valor) || (titulo.saldo > 0 && titulo.saldo < titulo.valor) ? (
          <span className="text-[11px] tabular-nums text-muted-foreground">de {dinheiro(titulo.valor)}{titulo.recebido > 0 ? ` · recebido ${dinheiro(titulo.recebido)}` : ""}</span>
        ) : null}
        <StatusPill tone={TOM_DA_SITUACAO[titulo.situacao]} className="mt-1">{rotulos[titulo.situacao]}</StatusPill>
      </div>
      {admin && podePerdoar && comAcao && titulo.saldo > 0 && (
        <button
          type="button"
          onClick={() => setPerdoando({ titulo, chave: novaChaveDePerdao(titulo.id) })}
          className={juntar(botao.secundario, "h-8 shrink-0 px-2.5")}
          aria-label={`Perdoar saldo de ${titulo.descricao}`}
          title="Perdoar o saldo deste título (não marca como pago)"
        >
          <HandCoins className="h-3.5 w-3.5 sm:mr-1.5" aria-hidden="true" />
          <span className="hidden sm:inline">Perdoar</span>
        </button>
      )}
    </li>
  );

  const linhaDaPrevisao = (p: Previsao) => (
    <li key={p.chave} className="flex min-w-0 items-center py-3" data-previsao={p.chave}>
      <div className="mr-3 min-w-0 flex-1">
        <p className={juntar(texto.corpo, "min-w-0 truncate font-medium")}>{p.servico.nome}</p>
        <p className={juntar(texto.auxiliar, "mt-0.5 truncate tabular-nums")}>
          {ROTULO_DO_GRUPO[p.grupo]} · competência {rotuloDaCompetencia(p.competencia)} · vence {dataDoPortal(p.vencimento)}
        </p>
      </div>
      <div className="flex shrink-0 flex-col items-end">
        <span className="text-[13px] font-semibold tabular-nums text-muted-foreground">{dinheiro(p.valor)}</span>
        <StatusPill tone="neutral" className="mt-1">Previsto</StatusPill>
      </div>
    </li>
  );

  const faixa = (titulo: string, lista: Titulo[], total: number, dado: string) =>
    lista.length > 0 && (
      <Secao titulo={titulo} nivel={3} descricao={`${lista.length} ${lista.length === 1 ? "título" : "títulos"} · ${dinheiro(total)}`} data-faixa={dado}>
        <ul className="divide-y divide-border border-y border-border">{lista.map((x) => linha(x))}</ul>
      </Secao>
    );

  const numeros: Array<{ rotulo: string; valor: number; cor?: string; dica: string }> = [
    { rotulo: "Para ficar em dia", valor: t.paraFicarEmDia, cor: t.paraFicarEmDia > 0 ? "text-destructive" : undefined, dica: "Só o que já venceu, com o saldo líquido." },
    { rotulo: "Este mês", valor: t.mesAtual, dica: "Lançado com vencimento neste mês, ainda no prazo." },
    { rotulo: "Próximo mês", valor: t.proximoMes, dica: "Lançado com vencimento no próximo mês." },
    { rotulo: "Previsto", valor: centavosSomados(t.previstoMesAtual, t.previstoProximoMes), dica: "Próximo ciclo dos serviços ativos ainda sem cobrança. Não é cobrança." },
    ...(admin && t.perdoado > 0 ? [{ rotulo: "Perdoado", valor: t.perdoado, dica: "Saldo perdoado; não entrou no caixa." }] : []),
  ];

  return (
    <div className="min-w-0 space-y-6" data-ciclos-do-cliente={modo}>
      <div role="group" aria-label="Resumo das cobranças" className="grid min-w-0 grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-4">
        {numeros.map((n) => (
          <div key={n.rotulo} className="min-w-0" title={n.dica}>
            <p className="truncate text-[12px] leading-4 text-muted-foreground">{n.rotulo}</p>
            <p className={juntar("mt-1 truncate text-[20px] font-medium leading-7 tabular-nums", n.cor || "text-foreground")} data-total={n.rotulo}>
              {dinheiro(n.valor)}
            </p>
          </div>
        ))}
      </div>

      {/* Por serviço: o mesmo cliente com mensalidade, adicionais e avulsos lado a lado. */}
      <Secao titulo="Por serviço" nivel={3} ajuda="Cada serviço do cliente com o que está em aberto e o que já venceu. Parcial conta só o saldo que falta.">
        <div className="min-w-0 space-y-4">
          {ORDEM_DOS_GRUPOS.map((g) => {
            const gr = resumo.grupos.find((x) => x.grupo === g);
            if (!gr) return null;
            return (
              <div key={g} className={juntar(superficie.poco, "min-w-0 p-3")} data-grupo={g}>
                <div className="flex min-w-0 items-baseline justify-between">
                  <p className={juntar(texto.rotulo, "truncate")}>{gr.rotulo}</p>
                  <p className="ml-3 shrink-0 text-[12px] tabular-nums text-muted-foreground">
                    em aberto {dinheiro(gr.emAberto)}
                    {gr.vencido > 0 ? <span className="text-destructive"> · vencido {dinheiro(gr.vencido)}</span> : null}
                  </p>
                </div>
                <ul className="mt-2 divide-y divide-border">
                  {gr.servicos.map((s) => (
                    <li key={s.servico.chave} className="flex min-w-0 items-center py-2" data-servico={s.servico.chave}>
                      <span className={juntar(texto.corpo, "min-w-0 flex-1 truncate")}>{s.servico.nome}</span>
                      <span className="ml-3 shrink-0 text-[12px] tabular-nums text-muted-foreground">
                        {s.emAberto > 0 ? `em aberto ${dinheiro(s.emAberto)}` : "em dia"}
                        {s.vencido > 0 ? ` · vencido ${dinheiro(s.vencido)}` : ""}
                        {s.previsoes.length ? ` · previsto ${dinheiro(s.previsoes.reduce((x, p) => x + p.valor, 0))}` : ""}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      </Secao>

      {faixa("Vencidos", resumo.faixas.vencido, t.paraFicarEmDia, "vencido")}
      {faixa(`Este mês (${rotuloDaCompetencia(atual)})`, resumo.faixas.mes_atual, t.mesAtual, "mes_atual")}
      {faixa(`Próximo mês (${rotuloDaCompetencia(proximo)})`, resumo.faixas.proximo_mes, t.proximoMes, "proximo_mes")}
      {faixa("Depois", resumo.faixas.futuro, t.futuro, "futuro")}

      <Secao
        titulo="Próximo ciclo"
        nivel={3}
        descricao={resumo.semPrevisao || (resumo.previsoes.length ? `${resumo.previsoes.length} previsto${resumo.previsoes.length === 1 ? "" : "s"}` : "Nada a prever")}
        ajuda="Previsão dos serviços ativos (mensalidade e adicionais mensais) para este mês e o próximo, só onde ainda não há cobrança. Avulso não renova; pausa e encerramento não preveem. Previsão não é cobrança e não entra no total para ficar em dia."
        data-faixa="previsao"
      >
        {resumo.previsoes.length > 0 ? (
          <ul className="divide-y divide-border border-y border-border">{resumo.previsoes.map(linhaDaPrevisao)}</ul>
        ) : null}
      </Secao>

      <Secao titulo="Histórico" nivel={3} descricao={`${historico.length} de ${resumo.titulos.length}`}>
        <div className="mb-3 flex min-w-0 flex-wrap items-center [&>*]:mb-2 [&>*]:mr-2">
          <SeletorCompacto
            rotulo="Situação"
            modo="lista"
            opcoes={FILTROS_DE_SITUACAO.map((f) => ({ valor: f.valor, rotulo: !admin && f.valor === "perdoados" ? "Dispensados" : f.rotulo }))}
            valor={situacao}
            onEscolher={(v) => setSituacao(v as FiltroDeSituacao)}
          />
          <select
            aria-label="Grupo"
            value={grupo}
            onChange={(e) => {
              setGrupo(e.target.value as GrupoDoTitulo | "todos");
              setServico("todos");
            }}
            className={juntar(campo, "h-8 w-auto")}
          >
            <option value="todos">Todos os grupos</option>
            {ORDEM_DOS_GRUPOS.map((g) => (
              <option key={g} value={g}>{ROTULO_DO_GRUPO[g]}</option>
            ))}
          </select>
          <select aria-label="Serviço" value={servico} onChange={(e) => setServico(e.target.value)} className={juntar(campo, "h-8 w-auto max-w-[220px]")}>
            <option value="todos">Todos os serviços</option>
            {servicosDoFiltro.map((s) => (
              <option key={s.valor} value={s.valor}>{s.rotulo}</option>
            ))}
          </select>
          <input type="month" aria-label="Competência de" value={de} onChange={(e) => setDe(e.target.value)} className={juntar(campo, "h-8 w-auto tabular-nums")} />
          <input type="month" aria-label="Competência até" value={ate} onChange={(e) => setAte(e.target.value)} className={juntar(campo, "h-8 w-auto tabular-nums")} />
        </div>
        {historico.length ? (
          <ul className="divide-y divide-border border-y border-border">{historico.map((x) => linha(x, false))}</ul>
        ) : (
          <EstadoVazio compacto titulo="Nada com esses filtros." />
        )}
      </Secao>

      {admin && perdoes.length > 0 && (
        <Secao titulo="Perdões registrados" nivel={3} descricao={`${perdoes.length}`} ajuda="Quem perdoou, quando e por quê. O registro não se apaga. Visível só para a equipe.">
          <ul className="divide-y divide-border border-y border-border">
            {perdoes.map((p) => (
              <li key={p.id} className="py-3" data-perdao={p.id}>
                <p className={juntar(texto.corpo, "truncate font-medium")}>
                  {p.descricao || (p.origem === "parcela" ? "Parcela" : "Cobrança")} · {dinheiro(Number(p.saldo_perdoado) || 0)}
                  {p.desfeito_em ? " (desfeito)" : ""}
                </p>
                <p className={juntar(texto.auxiliar, "mt-0.5 truncate")}>
                  {p.competencia ? `competência ${rotuloDaCompetencia(String(p.competencia).slice(0, 7))} · ` : ""}
                  por {nomesDosAutores[p.perdoado_por] || "admin"} em {dataDoPortal(p.perdoado_em)}
                  {Number(p.recebido_antes) > 0 ? ` · recebido antes ${dinheiro(Number(p.recebido_antes))}` : ""}
                  {p.motivo ? ` · ${p.motivo}` : ""}
                </p>
              </li>
            ))}
          </ul>
        </Secao>
      )}

      {admin && podePerdoar && (
        <DialogoDoPerdao
          key={perdoando?.chave || "fechado"}
          titulo={perdoando?.titulo || null}
          chave={perdoando?.chave || ""}
          onFechar={() => setPerdoando(null)}
          onPerdoado={async () => {
            setPerdoando(null);
            await onPerdoado?.();
          }}
        />
      )}
    </div>
  );
}

function centavosSomados(a: number, b: number) {
  return Math.round((a + b) * 100) / 100;
}

/** Confirmação explícita: título, valores e a palavra PERDOAR. A chave segura o clique duplo. */
function DialogoDoPerdao({ titulo, chave, onFechar, onPerdoado }: { titulo: Titulo | null; chave: string; onFechar: () => void; onPerdoado: () => void | Promise<void> }) {
  // O diálogo remonta a cada título (key = chave): os campos começam vazios e a chave segue a mesma
  // enquanto ele estiver aberto, então clique duplo ou repetição da rede devolvem o mesmo perdão.
  const [palavra, setPalavra] = useState("");
  const [motivo, setMotivo] = useState("");
  const [concordo, setConcordo] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const fechar = () => {
    if (enviando) return;
    onFechar();
  };
  const pronto = !!titulo && concordo && palavra.trim() === PALAVRA_DE_CONFIRMACAO && !enviando;

  const confirmar = async () => {
    if (!titulo || !pronto || !chave) return;
    setEnviando(true);
    try {
      const r = await perdoarTitulo({
        origem: titulo.origem,
        tituloId: titulo.id,
        saldoConfirmado: titulo.saldo,
        confirmacao: palavra,
        motivo,
        chave,
      });
      toast.success(r.repetido ? "Este perdão já estava registrado." : `Saldo de ${dinheiro(r.saldoPerdoado)} perdoado. Nada foi marcado como pago.`);
      await onPerdoado();
    } catch (erro) {
      toast.error(erro instanceof Error ? erro.message : "Não foi possível perdoar agora.");
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Dialog open={!!titulo} onOpenChange={(aberto) => { if (!aberto) fechar(); }}>
      <DialogContent className="max-w-md" onPointerDownOutside={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>Perdoar saldo</DialogTitle>
          <DialogDescription>
            O título sai de abertos e vencidos. Não vira pago, não entra no caixa e o cliente não recebe aviso. O recebido anterior fica no histórico.
          </DialogDescription>
        </DialogHeader>
        {titulo && (
          <div className="min-w-0 space-y-4">
            <div className={juntar(superficie.poco, "space-y-1 p-3 text-[12px] tabular-nums")} data-perdao-titulo={titulo.chave}>
              <p className="truncate text-[13px] font-medium text-foreground">{titulo.descricao}</p>
              <p>{titulo.servico.nome} · {ROTULO_DO_GRUPO[titulo.grupo]}</p>
              <p>Competência {rotuloDaCompetencia(titulo.competencia) || "-"} · vence {dataDoPortal(titulo.vencimento) || "-"}</p>
              <p>Valor {dinheiro(titulo.valor)}{titulo.recebido > 0 ? ` · já recebido ${dinheiro(titulo.recebido)}` : ""}</p>
              <p className="text-[13px] font-semibold text-foreground">Saldo a perdoar: {dinheiro(titulo.saldo)}</p>
            </div>
            <label className="flex items-start text-[13px]">
              <input type="checkbox" checked={concordo} onChange={(e) => setConcordo(e.target.checked)} className="mr-2 mt-0.5" />
              <span>Confirmo perdoar {dinheiro(titulo.saldo)} de “{titulo.descricao}”.</span>
            </label>
            <div>
              <label htmlFor="perdao-motivo" className={texto.rotulo}>Motivo (fica só para a equipe)</label>
              <textarea id="perdao-motivo" value={motivo} maxLength={500} rows={2} onChange={(e) => setMotivo(e.target.value)} className={juntar(campo, "mt-1 h-auto py-2")} />
            </div>
            <div>
              <label htmlFor="perdao-palavra" className={texto.rotulo}>Digite {PALAVRA_DE_CONFIRMACAO} para confirmar</label>
              <input id="perdao-palavra" value={palavra} autoComplete="off" onChange={(e) => setPalavra(e.target.value)} className={juntar(campo, "mt-1")} />
            </div>
            <div className="flex flex-wrap items-center justify-end border-t border-border pt-4 [&>*+*]:ml-2">
              <button type="button" onClick={fechar} disabled={enviando} className={botao.discreto}>Cancelar</button>
              <button type="button" onClick={() => void confirmar()} disabled={!pronto} className={juntar(botao.perigo, "disabled:opacity-50")}>
                {enviando ? "Perdoando..." : `Perdoar ${dinheiro(titulo.saldo)}`}
              </button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
