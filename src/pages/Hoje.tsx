import { useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowRight, Bot, CheckCircle2, ExternalLink, Flame, KeyRound, Megaphone, MessageCircle, RefreshCw, ShieldCheck, Sparkles,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import LogoDoCliente, { useIdentidadesDosClientes } from "@/components/admin/LogoDoCliente";
import {
  CabecalhoDePagina, Carregando, EstadoDeErro, EstadoVazio, botao, espaco, foco, juntar, larguraDaMesa, superficie, texto,
} from "@/components/sistema";
import { OverflowMenu, StatCard, StatGrid, StatusPill, type Tone } from "@/components/ds";
import {
  destinoDaCampanha, destinoDoFeito, destinoDoPedido, destinoDoRisco, normalizarResumo, resumoEstaVazio, rpcAusente,
  type ClienteEmRisco, type NivelDoDia, type PedidoDoDia, type ResumoDoDia, type TipoDoPedido,
} from "@/lib/resumoDoDia";
import { lerDecisoesDasMensagens } from "@/lib/mensagensAutomaticas";
import { chaveDoPedidoDoDia, separarArquivados } from "@/lib/precisaArquivo";
import { BotaoArquivar, ListaDeArquivados, useArquivoDoPrecisa } from "@/components/precisa-arquivo/ArquivoDoPrecisa";

/*
 * Hoje (26/10/2026). Decisão do dono: "1 resumo por dia numa tela Hoje + 1
 * aviso no sino". Redesenho da tarde (dono: "mais intuitiva, menos poluída,
 * mais organizadinha; não em lista assim"): os números do dia no topo, e cada
 * coisa vira um cartão numa grade alinhada, com UMA ação (o cartão inteiro é o
 * link). Precisa de você primeiro; clientes sem post com a logo, os dias sem
 * post em destaque e a barra do mês; anúncios em mini-indicadores; o feito de
 * ontem compacto. Os dados saem da RPC resumo_do_dia (src/lib/resumoDoDia.ts).
 */

/** Cartões por seção antes do "Mais N" (lista longa não empurra a tela). */
const POR_SECAO = 8;

const quando = (iso?: string | null) => {
  const d = iso ? new Date(iso) : null;
  return d && Number.isFinite(d.getTime()) ? d.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "";
};

const CARA_DO_PEDIDO: Record<TipoDoPedido, { icone: ReactNode; rotulo: string }> = {
  aprovacao: { icone: <ShieldCheck className="h-4 w-4" aria-hidden="true" />, rotulo: "Aprovação" },
  vinculo: { icone: <Bot className="h-4 w-4" aria-hidden="true" />, rotulo: "Agente pergunta" },
  mensagem: { icone: <MessageCircle className="h-4 w-4" aria-hidden="true" />, rotulo: "Mensagem" },
  anuncio: { icone: <Megaphone className="h-4 w-4" aria-hidden="true" />, rotulo: "Anúncio" },
  acesso: { icone: <KeyRound className="h-4 w-4" aria-hidden="true" />, rotulo: "Acesso" },
  outro: { icone: <ArrowRight className="h-4 w-4" aria-hidden="true" />, rotulo: "Pedido" },
};

const TOM_DO_NIVEL: Record<NivelDoDia, Tone> = { critico: "danger", atencao: "warning", info: "neutral" };
const NOME_DO_NIVEL: Record<NivelDoDia, string> = { critico: "Urgente", atencao: "Atenção", info: "Info" };

/** Cartão-link da grade: a coisa inteira é a ação (1 por cartão). */
const cartaoLink = juntar(superficie.painel, "group flex h-full min-w-0 flex-col p-5 transition-transform duration-200 hover:-translate-y-0.5 active:translate-y-0 sm:p-6", foco);
const grade4 = juntar(espaco.grade, "sm:grid-cols-2 xl:grid-cols-4");

type Leitura = { resumo: ResumoDoDia; ausente: boolean };

/** As quatro abas da tela: cada número do topo abre só a sua parte (15/11, dono: "menos poluído"). */
type AbaDoDia = "precisa" | "calendario" | "anuncios" | "feito";

/** Parte da tela ligada a um número: só a escolhida aparece; as outras ficam no DOM, escondidas. */
function Parte({ aba, ativa, children }: { aba: AbaDoDia; ativa: AbaDoDia; children: ReactNode }) {
  return (
    <section id={`hoje-${aba}`} hidden={aba !== ativa} data-parte-do-dia={aba} className="min-w-0 space-y-6">
      {children}
    </section>
  );
}

const subtitulo = "text-[13px] font-medium leading-5 text-muted-foreground";

export function useResumoDoDia() {
  return useQuery({
    queryKey: ["resumo-do-dia"],
    refetchInterval: 5 * 60_000,
    queryFn: async (): Promise<Leitura> => {
      const { data, error } = await (supabase as any).rpc("resumo_do_dia");
      if (error) {
        if (rpcAusente(error)) return { resumo: normalizarResumo(null), ausente: true };
        throw new Error(error.message);
      }
      return { resumo: normalizarResumo(data), ausente: false };
    },
  });
}

/** "Cliente · Área · assunto": o assunto em destaque, cliente e área em cima. */
function partesDoNome(nome: string): { origem: string; assunto: string } {
  const partes = nome.split(" · ");
  if (partes.length < 2) return { origem: "", assunto: nome };
  return { origem: partes.slice(0, -1).join(" · "), assunto: partes[partes.length - 1] };
}

/** Mostra os primeiros cartões; o resto entra num toque ("Mais N"). */
function Grade<T>({ itens, rotulo, classe = grade4, cartao }: { itens: T[]; rotulo: string; classe?: string; cartao: (x: T) => ReactNode }) {
  const [todas, setTodas] = useState(false);
  const visiveis = todas ? itens : itens.slice(0, POR_SECAO);
  return (
    <>
      <ul className={classe} aria-label={rotulo}>{visiveis.map(cartao)}</ul>
      {itens.length > POR_SECAO && (
        <button type="button" onClick={() => setTodas(!todas)} className={juntar(botao.secundario, "mt-4 h-9")}>
          {todas ? "Mostrar menos" : `Mais ${itens.length - POR_SECAO}`}
        </button>
      )}
    </>
  );
}

/** O cartão é um link interno ou externo (prova); sem destino, só o cartão. */
function CartaoQueLeva({ para, externo, rotulo, compacto = false, children }: { para?: string | null; externo?: string | null; rotulo: string; compacto?: boolean; children: ReactNode }) {
  const classe = juntar(cartaoLink, compacto && "p-4 sm:p-5");
  if (externo) return <a href={externo} target="_blank" rel="noopener noreferrer" className={classe} title={rotulo} aria-label={rotulo}>{children}</a>;
  if (para) return <Link to={para} className={classe} title={rotulo} aria-label={rotulo}>{children}</Link>;
  return <div className={juntar(superficie.painel, "flex h-full min-w-0 flex-col", compacto ? "p-4 sm:p-5" : "p-5 sm:p-6")}>{children}</div>;
}

/** O pé do cartão: o nome da ação e a seta (o cartão inteiro é o clique). */
function PeDaAcao({ rotulo, externo = false }: { rotulo: string; externo?: boolean }) {
  return (
    <span className="mt-auto flex min-w-0 items-center pt-5 text-[13px] font-medium leading-5 text-foreground">
      <span className="min-w-0 flex-1 truncate">{rotulo}</span>
      <span className="ml-2 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-muted transition-colors group-hover:bg-foreground group-hover:text-background">
        {externo ? <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" /> : <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />}
      </span>
    </span>
  );
}

/** Barra do mês: quanto do calendário está pronto, com o tracinho de hoje. */
function BarraDoMes({ pct }: { pct: number | null }) {
  const agora = new Date();
  const diasNoMes = new Date(agora.getFullYear(), agora.getMonth() + 1, 0).getDate();
  const hoje = Math.round((agora.getDate() / diasNoMes) * 100);
  if (pct === null) return <p className={juntar(texto.auxiliar, "mt-5")}>Mês sem leitura do calendário</p>;
  const p = Math.max(0, Math.min(100, Math.round(pct)));
  const cor = p >= hoje ? "bg-success" : p >= hoje - 20 ? "bg-warning" : "bg-destructive";
  return (
    <div className="mt-5 min-w-0" data-barra-do-mes={p}>
      <p className={juntar(texto.auxiliar, "flex items-baseline")}>
        <span>Mês</span>
        <span className="ml-auto tabular-nums"><span className="font-medium text-foreground">{p}%</span> pronto</span>
      </p>
      <div className="relative mt-2 h-2 w-full rounded-full bg-muted" role="img" aria-label={`Calendário do mês ${p}% pronto; hoje é ${hoje}% do mês`} title={`${p}% do mês pronto · hoje = ${hoje}% do mês`}>
        <div className={juntar("h-full rounded-full", cor)} style={{ width: `${p}%` }} />
        <span className="absolute -top-1 h-4 w-0.5 rounded-full bg-foreground" style={{ left: `calc(${hoje}% - 1px)` }} aria-hidden="true" />
      </div>
    </div>
  );
}

function CartaoDeRisco({ c, logo }: { c: ClienteEmRisco; logo: string | null }) {
  const grave = c.diasSemPost !== null && c.diasSemPost >= 7;
  return (
    <li className="min-w-0" data-risco={c.clientId}>
      <CartaoQueLeva para={destinoDoRisco(c)} rotulo={`Abrir a pauta na Mesa: ${c.nome}`}>
        <span className="flex min-w-0 items-start">
          <LogoDoCliente url={logo} clienteId={c.clientId} nome={c.nome} tamanho={44} className="mr-3" />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[15px] font-semibold leading-5 tracking-[-0.01em] text-foreground">{c.nome}</span>
            <span className={juntar(texto.auxiliar, "mt-0.5 block truncate")}>{c.falta || c.situacao}</span>
          </span>
          <span className="ml-3 shrink-0 text-right">
            <span className={juntar(texto.numero, "block text-[32px] leading-9 tracking-[-0.035em]", grave ? "text-destructive" : c.diasSemPost === null ? "text-muted-foreground" : "text-warning")}>{c.diasSemPost === null ? "–" : c.diasSemPost}</span>
            <span className={juntar(texto.etiqueta, "block text-muted-foreground")}>{c.diasSemPost === null ? c.situacao : c.diasSemPost === 1 ? "dia sem post" : "dias sem post"}</span>
          </span>
        </span>
        <BarraDoMes pct={c.pctMes} />
        {c.sugestao && <span className={juntar(texto.auxiliar, "mt-3 flex min-w-0 items-center")}><Sparkles className="mr-1.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" /><span className="min-w-0 truncate">{c.sugestao}</span></span>}
        <PeDaAcao rotulo="Abrir a pauta" />
      </CartaoQueLeva>
    </li>
  );
}

export default function Hoje() {
  const consulta = useResumoDoDia();
  const identidades = useIdentidadesDosClientes();
  const r = consulta.data?.resumo;
  // Cobranças para aprovar e o modelo do lembrete sem aprovação (27/10): só quando pedem decisão.
  const decisoesDasMensagens = useQuery({ queryKey: ["mensagens-automaticas-decisoes"], refetchInterval: 5 * 60_000, queryFn: lerDecisoesDasMensagens });
  const pedidosDasMensagens = normalizarResumo({ precisa_de_voce: decisoesDasMensagens.data ?? [] }).precisaDeVoce;
  const todosOsPedidos = (r?.precisaDeVoce ?? []).concat(pedidosDasMensagens);
  // Arquivo do "Precisa de você" (16/12): só admin; sem a migration, nada some e as ações não aparecem.
  const arquivo = useArquivoDoPrecisa("hoje");
  const separacao = separarArquivados<PedidoDoDia>(todosOsPedidos, chaveDoPedidoDoDia, arquivo.ativo ? arquivo.leitura : null);
  const pedidos = separacao.visiveis;
  const logoDe = (id: string | null) => (id ? identidades.data?.get(id)?.profile_picture_url ?? null : null);
  const navegar = useNavigate();
  const [escolhida, setEscolhida] = useState<AbaDoDia | null>(null);

  const urgentes = r ? r.alertas.filter((a) => a.nivel === "critico").length : 0;
  const anuncios = r ? r.alertas.length + r.mudancas.length : 0;
  // Sem escolha da pessoa, abre a primeira parte que tem alguma coisa.
  const aba: AbaDoDia = escolhida ?? (pedidos.length ? "precisa" : r && (r.clientesEmRisco.length || r.campanhas.length) ? "calendario" : anuncios ? "anuncios" : r && r.feitoOntem.length ? "feito" : "precisa");
  const numero = (qual: AbaDoDia) => ({ variant: aba === qual ? ("accent" as const) : ("default" as const), onClick: () => setEscolhida(qual) });

  return (
    <div className={juntar(larguraDaMesa, espaco.pagina, "pb-10")} data-hoje="">
      <CabecalhoDePagina
        titulo="Hoje"
        descricao={r?.geradoEm ? `Resumo de ${quando(r.geradoEm)}` : consulta.isLoading ? undefined : "Sem resumo ainda"}
        ajuda="Um resumo por dia do trabalho dos agentes: o que só você decide, quem está sem post, o que mudou nos anúncios e o que ficou pronto ontem com prova. Cada cartão leva direto ao lugar certo. O sino avisa uma vez por dia."
        acoes={<>
          <button type="button" onClick={() => void consulta.refetch()} className={juntar(botao.icone, "bg-card shadow-card")} title="Atualizar" aria-label="Atualizar"><RefreshCw className={juntar("h-4 w-4", consulta.isFetching && "animate-spin")} aria-hidden="true" /></button>
          <OverflowMenu items={[
            { label: "Abrir a Execução", icon: <Bot className="h-4 w-4" />, onSelect: () => navegar("/execucao") },
            { label: "Abrir Anúncios hoje", icon: <Megaphone className="h-4 w-4" />, onSelect: () => navegar("/anuncios/hoje") },
          ]} />
        </>}
      />

      {consulta.isLoading ? <Carregando linhas={4} rotulo="Lendo o resumo do dia" />
        : consulta.error ? <EstadoDeErro titulo="Não foi possível ler o resumo do dia." descricao={(consulta.error as Error).message} acao={<button type="button" className={botao.secundario} onClick={() => void consulta.refetch()}>Tentar de novo</button>} />
          : consulta.data?.ausente ? <EstadoVazio titulo="O resumo do dia ainda não chega a este painel." descricao="Falta ligar o resumo no servidor. Enquanto isso, a Execução mostra o que espera você." acao={<Link to="/execucao" className={botao.secundario}>Abrir a Execução</Link>} />
            : !r || (resumoEstaVazio(r) && !pedidosDasMensagens.length) ? <EstadoVazio icone={<CheckCircle2 className="h-5 w-5" />} titulo="Nada para hoje." descricao="Nenhuma decisão pendente, nenhum cliente sem post e nada mudou nos anúncios." />
              : <>
                <div data-numeros-do-dia="" role="group" aria-label="O dia em números: cada número abre a sua parte">
                  <StatGrid cols={4}>
                    <StatCard {...numero("precisa")} label="Precisa de você" value={String(pedidos.length)} icon={<ShieldCheck className="h-4 w-4" />} hint={pedidos.length ? (pedidos.length === 1 ? "decisão sua" : "decisões suas") : "nada esperando"} />
                    <StatCard {...numero("calendario")} label="Clientes sem post" value={String(r.clientesEmRisco.length)} icon={<Flame className="h-4 w-4" />} hint={r.clientesEmRisco.length ? `o pior: ${r.clientesEmRisco[0].diasSemPost ?? "-"} dias` : "calendário em dia"} />
                    <StatCard {...numero("anuncios")} label="Anúncios" value={String(anuncios)} icon={<Megaphone className="h-4 w-4" />} hint={`${urgentes} urgente${urgentes === 1 ? "" : "s"} · ${r.mudancas.length} ${r.mudancas.length === 1 ? "mudança" : "mudanças"}`} />
                    <StatCard {...numero("feito")} label="Feito ontem" value={String(r.feitoOntem.length)} icon={<CheckCircle2 className="h-4 w-4" />} hint="com prova" />
                  </StatGrid>
                </div>

                <Parte aba="precisa" ativa={aba}>
                  {pedidos.length === 0 ? <EstadoVazio compacto titulo="Nada esperando você." descricao="Os agentes seguem sozinhos." /> : (
                    <Grade itens={pedidos} rotulo="Precisa de você" cartao={(p) => {
                      const d = destinoDoPedido(p);
                      const cara = CARA_DO_PEDIDO[p.tipo];
                      const { origem, assunto } = partesDoNome(p.nome);
                      const chaveDoArquivo = arquivo.ativo ? chaveDoPedidoDoDia(p) : null;
                      return (
                        <li key={p.chave} className="relative min-w-0" data-pedido-do-dia={p.tipo}>
                          {chaveDoArquivo && (
                            <BotaoArquivar className="absolute right-3 top-3 z-10 bg-card" assunto={p.nome} onConfirmar={(motivo) => arquivo.arquivar(chaveDoArquivo, motivo)} />
                          )}
                          <CartaoQueLeva para={d.rota} rotulo={`${d.rotulo}: ${p.nome}`}>
                            <span className="flex min-w-0 items-center">
                              <span className="mr-3 flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-warning-soft text-warning">{cara.icone}</span>
                              <span className={juntar(texto.rotulo, "min-w-0 truncate")}>{cara.rotulo}</span>
                            </span>
                            {origem && <span className={juntar(texto.auxiliar, "mt-5 block truncate")}>{origem}</span>}
                            <span className={juntar("mt-1 line-clamp-2 text-[15px] font-semibold leading-5 tracking-[-0.01em] text-foreground [overflow-wrap:anywhere]", !origem && "mt-5")}>{assunto}</span>
                            {p.motivo && <span className={juntar(texto.auxiliar, "mt-1 block truncate")} title={p.motivo}>{p.motivo}</span>}
                            <PeDaAcao rotulo={d.rotulo} />
                          </CartaoQueLeva>
                        </li>
                      );
                    }} />
                  )}
                  {arquivo.ativo && (
                    <ListaDeArquivados
                      itens={separacao.arquivados.map((a) => ({ chave: a.chave, assunto: a.pedido.nome, arquivadoEm: a.info.arquivadoEm, motivo: a.info.motivo }))}
                      onRestaurar={arquivo.restaurar}
                    />
                  )}
                </Parte>

                <Parte aba="calendario" ativa={aba}>
                {r.clientesEmRisco.length === 0 && r.campanhas.length === 0 && <EstadoVazio compacto titulo="Calendário em dia." descricao="Nenhum cliente sem post." />}
                {r.clientesEmRisco.length > 0 && (
                  <div className="min-w-0">
                    <Grade itens={r.clientesEmRisco} rotulo="Clientes sem post" cartao={(c) => <CartaoDeRisco key={c.clientId} c={c} logo={logoDe(c.clientId)} />} />
                  </div>
                )}

                {r.campanhas.length > 0 && (
                  <div className="min-w-0">
                    <h2 className={juntar(subtitulo, "mb-3")}>Dá para fazer campanha</h2>
                    <Grade itens={r.campanhas} rotulo="Dá para fazer campanha" cartao={(c) => (
                      <li key={c.clientId} className="min-w-0" data-campanha-do-dia={c.clientId}>
                        <Link to={destinoDaCampanha(c)} className={juntar(cartaoLink, "flex-row items-center p-4 sm:p-5")} title="Abrir Campanhas" aria-label={`Abrir Campanhas: ${c.nome} · ${c.tema}`}>
                          <LogoDoCliente url={logoDe(c.clientId)} clienteId={c.clientId} nome={c.nome} tamanho={40} className="mr-3" />
                          <span className="min-w-0 flex-1">
                            <span className={juntar(texto.corpo, "flex min-w-0 items-center font-medium")}><Flame className="mr-1.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" /><span className="min-w-0 truncate">{c.tema}</span></span>
                            <span className={juntar(texto.auxiliar, "block truncate")} title={c.porQue || undefined}>{c.nome}{c.porQue ? ` · ${c.porQue}` : ""}</span>
                          </span>
                          <span className="ml-2 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-muted transition-colors group-hover:bg-foreground group-hover:text-background"><ArrowRight className="h-3.5 w-3.5" aria-hidden="true" /></span>
                        </Link>
                      </li>
                    )} />
                  </div>
                )}
                </Parte>

                <Parte aba="anuncios" ativa={aba}>
                {r.alertas.length === 0 && r.mudancas.length === 0 && <EstadoVazio compacto titulo="Nada mudou nos anúncios." />}
                {(r.alertas.length > 0 || r.mudancas.length > 0) && (
                  <div className="min-w-0">
                    <div className={juntar(espaco.grade, "lg:grid-cols-2")}>
                      {r.alertas.length > 0 && (
                        <ul className="min-w-0 space-y-3" aria-label="Alertas dos anúncios">
                          {r.alertas.slice(0, 4).map((a) => (
                            <li key={a.chave} className="min-w-0" data-alerta-do-dia={a.nivel}>
                              <Link to="/anuncios/hoje" className={juntar(cartaoLink, "flex-row items-center p-4 sm:p-5")} title="Abrir Anúncios hoje">
                                <StatusPill tone={TOM_DO_NIVEL[a.nivel]} className="mr-3">{NOME_DO_NIVEL[a.nivel]}</StatusPill>
                                <span className={juntar(texto.corpo, "flex min-w-0 flex-1 items-baseline")}>{a.cliente ? <span className="mr-1 max-w-[45%] shrink-0 truncate font-medium">{a.cliente}</span> : null}<span className="min-w-0 truncate text-muted-foreground">{a.texto}</span></span>
                              </Link>
                            </li>
                          ))}
                          {r.alertas.length > 4 && <li className={texto.auxiliar}>+{r.alertas.length - 4} no Anúncios hoje</li>}
                        </ul>
                      )}
                      {r.mudancas.length > 0 && (
                        <ul className="min-w-0 space-y-3" aria-label="Mudanças nos anúncios">
                          {r.mudancas.slice(0, 4).map((m) => {
                            const prova = m.provaUrl && /^https?:\/\//i.test(m.provaUrl) ? m.provaUrl : null;
                            return (
                              <li key={m.chave} className="min-w-0" data-mudanca-do-dia="">
                                <CartaoQueLeva compacto externo={prova} para="/anuncios/hoje" rotulo={prova ? `Ver a prova: ${m.cliente} · ${m.acao}` : `Abrir Anúncios hoje: ${m.cliente} · ${m.acao}`}>
                                  <span className={juntar(texto.corpo, "flex min-w-0 items-center")}>
                                    <Bot className="mr-2 h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                                    <span className="flex min-w-0 flex-1 items-baseline"><span className="mr-1 max-w-[45%] shrink-0 truncate font-medium">{m.cliente}</span><span className="min-w-0 truncate text-muted-foreground">{m.acao}{m.alvo ? ` ${m.alvo}` : ""}</span></span>
                                    {prova && <ExternalLink className="ml-2 h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />}
                                  </span>
                                  {(m.antes || m.depois) && <span className={juntar(texto.auxiliar, "mt-1 block truncate pl-[22px] tabular-nums")}>{`${m.antes || "-"} → ${m.depois || "-"}`}{m.quem ? ` · ${m.quem}` : ""}</span>}
                                </CartaoQueLeva>
                              </li>
                            );
                          })}
                          {r.mudancas.length > 4 && <li className={texto.auxiliar}>+{r.mudancas.length - 4} no Anúncios hoje</li>}
                        </ul>
                      )}
                    </div>
                  </div>
                )}
                <Link to="/anuncios/hoje" className={juntar(botao.secundario, "h-10")} title="Abrir Anúncios hoje"><Megaphone className="mr-2 h-4 w-4" aria-hidden="true" />Abrir Anúncios hoje</Link>
                </Parte>

                <Parte aba="feito" ativa={aba}>
                  {r.feitoOntem.length === 0 ? <EstadoVazio compacto titulo="Nenhuma entrega com prova ontem." /> : (
                    <Grade itens={r.feitoOntem} rotulo="Feito ontem com prova" classe={juntar(espaco.grade, "sm:grid-cols-2 xl:grid-cols-4")} cartao={(f) => {
                      const d = destinoDoFeito(f);
                      const { origem, assunto } = partesDoNome(f.nome);
                      return (
                        <li key={f.chave} className="min-w-0" data-feito="">
                          <CartaoQueLeva compacto externo={d.externo} para={d.rota} rotulo={`${d.externo ? "Ver a prova" : "Abrir o diário"}: ${f.nome}`}>
                            <span className="flex min-w-0 items-center">
                              <span className="mr-3 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-muted text-success"><CheckCircle2 className="h-4 w-4" aria-hidden="true" /></span>
                              <span className={juntar(texto.corpo, "min-w-0 flex-1 truncate font-semibold")}>{assunto}</span>
                              {d.externo && <ExternalLink className="ml-2 h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />}
                            </span>
                            <span className={juntar(texto.auxiliar, "mt-2 block truncate")}>{[origem, f.agente, quando(f.quando)].filter(Boolean).join(" · ")}</span>
                          </CartaoQueLeva>
                        </li>
                      );
                    }} />
                  )}
                </Parte>
              </>}
    </div>
  );
}
