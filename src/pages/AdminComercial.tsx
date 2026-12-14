import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ORIGENS_PAGAS, lerCampanhasDeAnuncio, lerMeuAnuncio, rotuloDaOrigem } from "@/lib/comercial/trafegoPago";
import {
  OFERTAS_V4,
  REGRA_DE_PAGAMENTO_V4,
  chaveDaConfirmacaoV4,
  classificarEntradaV4,
  empresaNormalizada,
  montarMarcadorV4,
  qualificacaoComRotaV4,
  rotaV4,
  type MotivoDaRevisaoV4,
} from "@/lib/comercial/rotasV4";
import {
  Archive,
  ArrowRight,
  Bot,
  Building2,
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  Contact,
  Download,
  Handshake,
  History,
  Inbox,
  KanbanSquare,
  LayoutDashboard,
  ListChecks,
  Megaphone,
  MessageCircle,
  Pencil,
  Radar,
  Plus,
  Route,
  Sparkles,
  StickyNote,
  Target,
  X,
  FileDown,
  FileUp,
} from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useClients } from "@/hooks/useSupabaseData";
import FunilKanban from "@/components/comercial/FunilKanban";
import EmpresasCRM from "@/components/comercial/EmpresasCRM";
import MarketingDaCasa from "@/components/comercial/MarketingDaCasa";
import AgendaComercial from "@/components/comercial/AgendaComercial";
import AtividadesDoLead from "@/components/comercial/AtividadesDoLead";
import CamposDoGanho from "@/components/comercial/CamposDoGanho";
import JanelaDoGanho from "@/components/comercial/JanelaDoGanho";
import Termometro from "@/components/comercial/Termometro";
import { listarEventosDoFunil } from "@/components/comercial/eventosDoFunil";
import { resumoDaOportunidade } from "@/components/comercial/resumoDaOportunidade";
import { temperaturaDoLead, type EventoDoLead } from "@/components/comercial/temperatura";
import { Avatar, CardSurface, Chip, Collapsible, ProgressBar, StatCard, StatGrid, StatusPill } from "@/components/ds";
import DinheiroDoMes from "@/components/comercial/DinheiroDoMes";
import { ehTexto, umaDe, useEstadoDoComercial } from "@/components/comercial/useEstadoDoComercial";
import { useTeamMembers } from "@/hooks/useSupabaseData";
import CamposDoNegocio from "@/components/produto/CamposDoNegocio";
import { rotulosDeValor } from "@/lib/produto/nichos";
import { baseDaCasa, escopoDoCrm, naConta } from "@/lib/comercial/escopo";
import { ImportarCrm, exportarCrm } from "@/components/comercial/ImportarExportarCrm";
import OrigemDoLead from "@/components/ads/OrigemDoLead";
import CaixaDoComercial, { novosNaCaixa, useCaixaDoComercial } from "@/components/comercial/CaixaDoComercial";
import ConversaDoLead from "@/components/comercial/ConversaDoLead";
import AgenteDoLead from "@/components/comercial/AgenteDoLead";
import CampanhasDaMeta from "@/components/comercial/CampanhasDaMeta";
// 25/10/2026: a Máquina de leads (frente da busca de empresas), aberta só na aba dela.
const PosVenda = lazy(() => import("@/features/pos-venda/PosVenda"));
const MaquinaDeLeads = lazy(() => import("@/components/comercial/MaquinaDeLeads"));
import {
  AreaDeTrabalho,
  CabecalhoDePagina,
  CampoDeFormulario,
  Carregando,
  EstadoDeErro,
  EstadoVazio,
  Etapas,
  GrupoDeCampos,
  Painel,
  SeletorCompacto,
  botao,
  campo,
  campoTexto,
  foco,
  juntar,
  texto,
} from "@/components/sistema";
import {
  CANAIS,
  ESTAGIOS,
  METRICAS,
  ORIGENS,
  type Atividade,
  type Campanha,
  type CampoDaEmpresa,
  type Empresa,
  type EstagioId,
  type Lead,
  CAMPOS_DA_EMPRESA,
  anotarNoLead,
  buscarCandidatosV4,
  registrarRetornoV4,
  apagarLead,
  arquivarCampanha,
  arquivarLead,
  dinheiro,
  historicoDoLead,
  importarLeadsDoQuiz,
  kpisDaCampanha,
  listarAtividades,
  listarCampanhas,
  listarContatos,
  listarEmpresas,
  listarLeads,
  CAMPOS_DE_QUALIFICACAO,
  CLASSES_DO_LEAD,
  clientesRecorrentesDoMes,
  listarMetas,
  moverLead,
  estadoDoGanho,
  fechamentoDoEstado,
  ganhoRecusado,
  mesDoGanho,
  nomeDaCampanhaDaMeta,
  previsaoDoMes,
  primeiroDiaDoMes,
  realizadoDoMes,
  diaEmSaoPaulo,
  linhasDeMetaDoMes,
  recebidoDoMes,
  receitaDoMes,
  type RecebidoDoMes,
  caixaDaCasa,
  type CaixaDaCasa,
  resumoDoFunil,
  rotuloDoEstagio,
  salvarCampanha,
  salvarDadosDaEmpresaDoLead,
  salvarLead,
  salvarMeta,
  ultimoErroDoComercial,
} from "@/lib/comercial";

/**
 * Departamento Comercial: a parte da Aceleriq que o cliente nunca vê.
 *
 * O painel inteiro conta o que acontece DEPOIS que o contrato existe. Esta
 * tela é o antes: quem está conversando, quanto está em jogo, o que a casa
 * prometeu a si mesma para o mês e quanto custou aparecer.
 *
 * A regra que sustenta o módulo: **alvo é dado daqui, realizado vem do
 * Financeiro**. A receita do mês não é digitada nesta tela, é lida dos
 * lançamentos. Assim não existe a situação em que o comercial comemora um
 * número que o financeiro não reconhece.
 *
 * Sistema de design (docs/design/SISTEMA.md): título curto com a explicação
 * no "?", ações na linha do título, áreas nas Etapas (a aba continua no
 * endereço), filtros no SeletorCompacto, números numa faixa só e, de 1024 px
 * para cima, só a lista rola (a página não).
 */

type Aba = "pos-venda" | "visao" | "caixa" | "crm" | "leads" | "agenda" | "metas" | "campanhas" | "marketing";

/**
 * O que cada aba e, dita na propria tela (no "?" ao lado do título).
 *
 * Uma linha so por aba, no lugar da frase generica que descrevia o modulo
 * inteiro em todas elas: quem abre Metas quer saber o que Metas faz, nao o
 * que o departamento faz.
 */
const TITULO_DA_ABA: Record<Aba, string> = {
  "pos-venda": "Pagamento, cadastro e atendimento. Fase A: leitura das fontes existentes, sem automação.",
  visao: "O departamento num relance: funil, semana, metas e campanhas. Cada linha abre a sua área.",
  caixa: "Quem o Mercúrio levou adiante: só os que avançaram ou fecharam, com o resumo, os dados e o telefone para você continuar.",
  leads: "A máquina de leads: busca empresas do nicho na cidade, levanta o contato com prova e põe no CRM o que você escolher.",
  crm: "Empresas, pessoas e negócios. Arraste o cartão para mover de etapa; a ficha da empresa guarda o histórico.",
  agenda: "Sua semana: reuniões, ligações e blocos de trabalho. O que vencer chega no sininho às 8h.",
  metas: "O alvo do mês e quanto já saiu. A receita vem do Financeiro, não é digitada aqui.",
  campanhas: "O que a Aceleriq investe para aparecer, e quantos clientes aquilo virou. O lead aponta para a campanha, então o custo por cliente sai sozinho.",
  marketing: "A presença da própria casa: o que está no ar, o que vem por aí e de onde as pessoas chegam.",
};

/**
 * As áreas do departamento, na ordem do menu lateral. 16/10/2026 (dono): abas
 * em ícone na linha do título, como no resto do painel; o nome fica no title
 * e no leitor de tela, e a aberta mostra o nome ao lado do ícone.
 */
const AREAS: Array<{ valor: Aba; rotulo: string; icone: ReactNode }> = [
  { valor: "visao", rotulo: "Visão geral", icone: <LayoutDashboard className="h-4 w-4" /> },
  { valor: "caixa", rotulo: "Caixa do comercial", icone: <Inbox className="h-4 w-4" /> },
  { valor: "crm", rotulo: "CRM", icone: <KanbanSquare className="h-4 w-4" /> },
  { valor: "pos-venda", rotulo: "Pós-venda", icone: <ListChecks className="h-4 w-4" /> },
  { valor: "leads", rotulo: "Máquina de leads", icone: <Radar className="h-4 w-4" /> },
  { valor: "agenda", rotulo: "Agenda", icone: <CalendarClock className="h-4 w-4" /> },
  { valor: "metas", rotulo: "Metas", icone: <Target className="h-4 w-4" /> },
  { valor: "campanhas", rotulo: "Campanhas", icone: <Megaphone className="h-4 w-4" /> },
  { valor: "marketing", rotulo: "Marketing", icone: <Sparkles className="h-4 w-4" /> },
];

/** "Setembro de 2026" (só a primeira letra maiúscula; `capitalize` faria "De"). */
const mesLegivel = (periodo: string) => {
  const [ano, mes] = periodo.split("-").map(Number);
  const texto = new Date(ano, mes - 1, 1).toLocaleDateString("pt-BR", {
    month: "long",
    year: "numeric",
  });
  return texto.charAt(0).toUpperCase() + texto.slice(1);
};

/** "Set. 2026": o mês no celular, onde o título divide a linha com o seletor. */
const mesCurto = (periodo: string) => {
  const [ano, mes] = periodo.split("-").map(Number);
  const nome = new Date(ano, mes - 1, 1).toLocaleDateString("pt-BR", { month: "short" }).replace(".", "");
  return `${nome.charAt(0).toUpperCase()}${nome.slice(1)} ${ano}`;
};

const somarMeses = (periodo: string, passo: number) => {
  const [ano, mes] = periodo.split("-").map(Number);
  const data = new Date(ano, mes - 1 + passo, 1);
  return primeiroDiaDoMes(data);
};

/** O que cada aba é no CRM da empresa cliente (sem a casa, o Mercúrio e o Financeiro). */
const TITULO_DA_ABA_NA_CONTA: Partial<Record<Aba, string>> = {
  visao: "O seu comercial num relance: funil, semana, metas e campanhas. Cada linha abre a sua área.",
  leads: "A máquina de leads: busca empresas do nicho na cidade, levanta o contato com prova e põe no CRM o que você escolher.",
  metas: "O alvo do mês e quanto já saiu. A receita é a soma dos negócios que você marcou como ganhos no mês.",
  campanhas: "O que a empresa investe para aparecer, e quantos clientes aquilo virou. O lead aponta para a campanha, então o custo por cliente sai sozinho.",
};

/** No CRM da empresa: quem está logado, e se ele só pode pegar negócio para si (vendedor em empresa que separa por vendedor). */
const donoPadraoNaConta = (): string => {
  const e = escopoDoCrm();
  return e.modo === "conta" && e.euId ? e.euId : "";
};
const soPegaParaSi = (): boolean => {
  const e = escopoDoCrm();
  return e.modo === "conta" && e.papel === "usuario" && e.distribuiLivre === false;
};
const rotulosDeValorNaConta = () => {
  const e = escopoDoCrm();
  return rotulosDeValor({ nicho: (e.modo === "conta" && e.nicho ? e.nicho : undefined) as never });
};

/** As áreas que existem no CRM da empresa: a Caixa e o Marketing são só da casa. */
const AREAS_FORA_DA_CONTA: Aba[] = ["pos-venda", "visao", "caixa", "marketing"];

/** O nome de cada área no CRM da empresa (o menu lateral do produto leva a cada uma). */
const NOME_DA_AREA_NA_CONTA: Partial<Record<Aba, string>> = { crm: "Funil", leads: "Máquina de leads", agenda: "Agenda", metas: "Metas", campanhas: "Campanhas" };

const ehPeriodo = (v: unknown) => typeof v === "string" && /^\d{4}-\d{2}-01$/.test(v);

/** A janela tem pelo menos `px` de largura? Atualiza ao redimensionar e girar. */
function useLarguraMinima(px: number): boolean {
  const medir = () => (typeof window === "undefined" ? false : (window.innerWidth || 0) >= px);
  const [cabe, setCabe] = useState(medir);
  useEffect(() => {
    const aoMudar = () => setCabe(medir());
    window.addEventListener("resize", aoMudar);
    window.addEventListener("orientationchange", aoMudar);
    return () => {
      window.removeEventListener("resize", aoMudar);
      window.removeEventListener("orientationchange", aoMudar);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [px]);
  return cabe;
}

/** Lista vazia estável (um `[]` novo a cada render refaria as contas do funil). */
const SEM_EVENTOS: EventoDoLead[] = [];

const ABAS_VALIDAS: Aba[] = ["pos-venda", "visao", "caixa", "crm", "leads", "agenda", "metas", "campanhas", "marketing"];

/**
 * Botão do cabeçalho: só o ícone, sem borda, com o nome no aria-label e no
 * title (16/10/2026, padrão do painel). O de criar ganha a cor primária.
 */
function BotaoDoCabecalho({
  icone,
  texto: rotulo,
  onClick,
  primario = false,
  desativado = false,
}: {
  icone: ReactNode;
  texto: string;
  onClick: () => void;
  primario?: boolean;
  desativado?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={desativado}
      aria-label={rotulo}
      title={rotulo}
      className={juntar(botao.icone, "disabled:opacity-50", primario && "text-primary hover:text-primary")}
    >
      {icone}
    </button>
  );
}

/** A aba de leitura não monta os hooks legados que buscam contatos completos. */
export default function AdminComercial() {
  const { aba } = useParams<{ aba?: string }>();
  const navigate = useNavigate();
  if (aba === "pos-venda" && !naConta()) {
    return <div className="min-w-0 space-y-6">
      <CabecalhoDePagina titulo="Comercial" ajuda={TITULO_DA_ABA["pos-venda"]} />
      <Etapas rotulo="Áreas do Comercial" itens={AREAS} valor="pos-venda" onEscolher={(value) => navigate(`/comercial/${value}`)} />
      <Suspense fallback={<Carregando forma="grade" linhas={8} />}><PosVenda /></Suspense>
    </div>;
  }
  return <AdminComercialLegado />;
}

function AdminComercialLegado() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  /**
   * A aba mora na URL, não no estado.
   *
   * O menu tem uma entrada para cada área do departamento, e entrada de menu
   * que cai sempre na mesma tela não é área, é enfeite. Com a aba na rota,
   * "Metas" abre em Metas, o voltar do navegador funciona e o link pode ser
   * mandado para alguém.
   */
  const { aba: abaDaUrl } = useParams<{ aba?: string }>();
  const [busca] = useSearchParams();
  // 13/11/2026: a mesma tela é o CRM que a empresa cliente assina. Lá não há
  // Caixa nem Marketing da casa, e Campanhas depende do plano.
  const escopo = escopoDoCrm();
  const conta = escopo.modo === "conta" ? escopo : null;
  const areas = conta
    ? AREAS.filter((a) => AREAS_FORA_DA_CONTA.indexOf(a.valor) < 0 && (a.valor !== "campanhas" || conta.limites.campanhas))
    : AREAS;
  // A porta de entrada é a visão geral: quem clica em "Comercial" quer o
  // estado do departamento, não uma das áreas escolhida por ele.
  const aba: Aba = areas.some((a) => a.valor === abaDaUrl) ? (abaDaUrl as Aba) : conta ? "crm" : "visao";
  const setAba = (proxima: Aba) =>
    conta
      ? navigate(proxima === "visao" ? "/app" : `${conta.base}/${proxima}`)
      : navigate(proxima === "visao" ? baseDaCasa() : `${baseDaCasa()}/${proxima}`);
  // 25/10/2026: o link do sino abre a Caixa com ?item=<id> destacado.
  const itemDaCaixa = busca.get("item");
  const caixa = useCaixaDoComercial(!conta);
  const novosDaCaixa = novosNaCaixa(caixa.data);
  // O mês escolhido fica guardado enquanto o mês do calendário for o mesmo:
  // sair e voltar mantém; no mês seguinte a tela abre no mês novo.
  const mesDeHoje = primeiroDiaDoMes(new Date());
  const [periodo, setPeriodo] = useEstadoDoComercial(`periodo:${mesDeHoje}`, mesDeHoje, { validar: ehPeriodo, esperaMs: 0 });
  const [leadAberto, setLeadAberto] = useState<Lead | null>(null);
  // No produto, "/app/crm/crm?novo=1" (o botão Negócio do painel) já abre o cadastro.
  const [novoLead, setNovoLead] = useState(() => !!conta && busca.get("novo") === "1");
  const [campanhaAberta, setCampanhaAberta] = useState<Campanha | "nova" | null>(null);
  const [pedidoDeEmpresa, setPedidoDeEmpresa] = useState(0);
  const [importarAberto, setImportarAberto] = useState(false);
  // Os filtros do CRM sobem para a linha do título quando cabem (16/10/2026:
  // as áreas viraram ícones nessa mesma linha, então o limite subiu de 1280
  // para 1440 px). Abaixo disso ficam numa fileira só, logo embaixo.
  const filtrosNaLinha = useLarguraMinima(1680);
  // Do sm para cima as áreas moram na linha do título; no celular, logo abaixo.
  const abasNoTitulo = useLarguraMinima(640);
  const [linhaDosFiltros, setLinhaDosFiltros] = useState<HTMLDivElement | null>(null);
  const destinoDosFiltros = aba === "crm" && filtrosNaLinha ? linhaDosFiltros : null;
  /**
   * O CRM tem duas leituras do mesmo dado: o QUADRO (o negocio de agora) e a
   * FICHA (a empresa ao longo do tempo). Sao a mesma area, e nao duas abas:
   * separar em abas faria parecer que sao assuntos diferentes.
   */
  const [visaoDoCrm, setVisaoDoCrm] = useEstadoDoComercial<"negocios" | "empresas">("crm:visao", "negocios", {
    validar: umaDe(["negocios", "empresas"]),
  });

  const { data: leads = [], isLoading: carregandoLeads, isError: erroNosLeads } = useQuery({
    queryKey: ["comercial-leads"],
    queryFn: listarLeads,
  });
  // Só para o diálogo de ganho: ligar o lead ao cadastro é a ponte que deixa
  // o financeiro responder depois quanto aquele lead virou.
  const { data: clientesBrutos } = useClients();
  const clientes = useMemo(
    () =>
      ((conta ? [] : clientesBrutos || []) as Array<Record<string, unknown>>)
        .map((c) => ({
          id: String(c.id),
          nome: String(c.company_name || c.full_name || "Cliente"),
        }))
        .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR")),
    [clientesBrutos, conta],
  );

  const { data: atividades = [], isError: erroNasAtividades } = useQuery({
    queryKey: ["comercial-atividades"],
    queryFn: listarAtividades,
  });
  // A história recente de todos os leads: tempo na etapa e temperatura.
  const { data: eventos = SEM_EVENTOS, isError: erroNosEventos } = useQuery({
    queryKey: ["comercial-eventos"],
    queryFn: listarEventosDoFunil,
  });
  // Quem pode ser dono de um lead: funil de time sem dono é funil de
  // ninguém; dois ligam para o mesmo lead, ou nenhum liga.
  const { data: equipeBruta } = useTeamMembers(!conta);
  const equipe = useMemo(
    () =>
      conta
        ? conta.equipe
        : ((equipeBruta || []) as Array<Record<string, unknown>>).map((m) => ({
            id: String(m.id),
            nome: String(m.full_name || m.email || "Sem nome"),
          })),
    [equipeBruta, conta],
  );

  const { data: empresas = [], isError: erroNasEmpresas } = useQuery({
    queryKey: ["comercial-empresas"],
    queryFn: listarEmpresas,
  });
  const { data: contatos = [], isError: erroNosContatos } = useQuery({
    queryKey: ["comercial-contatos"],
    queryFn: listarContatos,
  });

  const { data: campanhas = [], isLoading: carregandoCampanhas, isError: erroNasCampanhas } = useQuery({
    queryKey: ["comercial-campanhas"],
    queryFn: listarCampanhas,
  });
  // Trocar de mês não troca a tela por esqueleto: o mês anterior fica até o novo chegar.
  const { data: metas = [], isLoading: carregandoMetas, isError: erroNasMetas } = useQuery({
    queryKey: ["comercial-metas", periodo],
    queryFn: () => listarMetas(periodo),
    placeholderData: (anterior) => anterior,
  });

  // O realizado da meta de recorrentes vem do Financeiro, não do funil:
  // cliente recorrente é quem a regra de recorrência cobrou no mês.
  const { data: clientesRecorrentes = 0, isError: erroNosRecorrentes } = useQuery({
    queryKey: ["comercial-clientes-recorrentes", periodo],
    queryFn: () => clientesRecorrentesDoMes(periodo),
    placeholderData: (anterior) => anterior,
  });
  // A receita realizada vem do Financeiro central, nunca daqui.
  // Vem separada por origem (mensalidade, avulso, projeto) para a tela mostrar de onde entrou.
  const { data: recebido, isError: erroNaReceita } = useQuery({
    queryKey: ["comercial-receita", periodo],
    queryFn: () => recebidoDoMes(periodo),
    placeholderData: (anterior) => anterior,
    // O CRM da empresa cliente não tem o Financeiro da casa.
    enabled: !conta,
  });
  // Na empresa cliente o realizado são os ganhos dela (receitaDoMes já sabe disso).
  const { data: receitaDaConta = 0, isError: erroNaReceitaDaConta } = useQuery({
    queryKey: ["comercial-receita-conta", periodo],
    queryFn: () => receitaDoMes(periodo),
    placeholderData: (anterior) => anterior,
    enabled: Boolean(conta),
  });
  const receita = conta ? receitaDaConta : recebido?.total ?? 0;
  // O que saiu no mês e o saldo de hoje, na conta do Fluxo de Caixa do Financeiro.
  const { data: caixaDoFinanceiro, isError: erroNoCaixa } = useQuery({
    queryKey: ["comercial-caixa", periodo],
    queryFn: () => caixaDaCasa(periodo),
    placeholderData: (anterior) => anterior,
    enabled: !conta,
  });

  // Leitura que falhou não vira "lista vazia": a tela avisa e oferece tentar de novo.
  // A receita e os recorrentes do Financeiro também: falha ali mostrava "R$ 0" como dado real.
  const leituraFalhou = erroNosLeads || erroNasAtividades || erroNosEventos || erroNasEmpresas || erroNosContatos || erroNasCampanhas || erroNasMetas || erroNaReceita || erroNaReceitaDaConta || erroNosRecorrentes || erroNoCaixa;

  const recarregar = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ["comercial-leads"] }),
      queryClient.invalidateQueries({ queryKey: ["comercial-campanhas"] }),
      queryClient.invalidateQueries({ queryKey: ["comercial-metas"] }),
      queryClient.invalidateQueries({ queryKey: ["comercial-atividades"] }),
      queryClient.invalidateQueries({ queryKey: ["comercial-eventos"] }),
      queryClient.invalidateQueries({ queryKey: ["comercial-empresas"] }),
      queryClient.invalidateQueries({ queryKey: ["comercial-contatos"] }),
      queryClient.invalidateQueries({ queryKey: ["comercial-receita"] }),
      queryClient.invalidateQueries({ queryKey: ["comercial-caixa"] }),
      queryClient.invalidateQueries({ queryKey: ["comercial-receita-conta"] }),
      queryClient.invalidateQueries({ queryKey: ["comercial-clientes-recorrentes"] }),
    ]);

  const resumo = useMemo(
    () => resumoDoFunil(leads, periodo, new Date().toISOString(), atividades),
    [leads, periodo, atividades],
  );
  const previsao = useMemo(() => previsaoDoMes(leads, periodo), [leads, periodo]);

  const importar = useMutation({
    mutationFn: importarLeadsDoQuiz,
    onSuccess: async (quantos) => {
      await recarregar();
      toast.success(
        quantos === 0
          ? "Nenhum diagnóstico novo para trazer."
          : `${quantos} ${quantos === 1 ? "lead trazido" : "leads trazidos"} do diagnóstico.`,
      );
    },
    onError: () => toast.error("Não foi possível trazer os leads."),
  });

  /* ── O estado de cada área, em uma linha, embaixo do título. ── */
  const compromissosAbertos = atividades.filter((a) => !a.done_at).length;
  const campanhasAtivas = campanhas.filter((c) => c.status === "ativa").length;
  const metasDefinidas = METRICAS.filter((m) => metas.some((meta) => meta.metric === m.id && meta.target > 0)).length;
  // O mês do lead é o dia de São Paulo, não o texto UTC (criado 31/10 às 22h não é de novembro).
  const leadsNoMes = leads.filter((l) => (diaEmSaoPaulo(l.created_at) || "").slice(0, 7) === periodo.slice(0, 7)).length;
  const aviso = (partes: Array<string | false>) => {
    const lista = partes.filter(Boolean) as string[];
    return lista.length ? <span className="text-warning">{lista.join(" · ")}</span> : null;
  };

  let descricao: ReactNode = null;
  if (aba === "visao") {
    // v4 (15/11/2026): carregando, a linha de estado já ocupa o lugar dela (um espaço), para a tela não descer 30 px quando os leads chegam.
    descricao = carregandoLeads ? "\u00a0" : `${resumo.abertos} em conversa · ${resumo.ganhosNoMes} ${resumo.ganhosNoMes === 1 ? "ganho" : "ganhos"} no mês`;
  } else if (aba === "crm") {
    const alerta = aviso([
      resumo.atrasados > 0 && `${resumo.atrasados} ${resumo.atrasados === 1 ? "atrasado" : "atrasados"}`,
      resumo.semProximoPasso > 0 && `${resumo.semProximoPasso} sem próximo passo`,
    ]);
    descricao = carregandoLeads ? "\u00a0" : (
      <>
        {visaoDoCrm === "empresas" ? `${empresas.length} ${empresas.length === 1 ? "empresa" : "empresas"}` : `${resumo.abertos} em aberto`}
        {alerta && visaoDoCrm === "negocios" ? <> · {alerta}</> : null}
      </>
    );
  } else if (aba === "agenda") {
    // O atraso da agenda aparece no próprio calendário (uma vez só).
    descricao = `${compromissosAbertos} ${compromissosAbertos === 1 ? "compromisso em aberto" : "compromissos em aberto"}`;
  } else if (aba === "metas") {
    descricao = `${metasDefinidas} de ${METRICAS.length} metas definidas`;
  } else if (aba === "campanhas") {
    descricao = carregandoCampanhas ? "\u00a0" : `${campanhasAtivas} ${campanhasAtivas === 1 ? "ativa" : "ativas"} de ${campanhas.length}`;
  } else if (aba === "marketing") {
    descricao = `${leadsNoMes} ${leadsNoMes === 1 ? "lead novo" : "leads novos"} no mês`;
  } else if (aba === "caixa") {
    descricao = caixa.isLoading ? undefined : novosDaCaixa ? `${novosDaCaixa} ${novosDaCaixa === 1 ? "novo" : "novos"} para você` : "nada novo";
  } else if (aba === "leads") {
    const daMaquina = leads.filter((l) => l.origin === "maquina_de_leads" || l.origin === "prospeccao").length;
    descricao = `${daMaquina} ${daMaquina === 1 ? "lead de prospecção" : "leads de prospecção"} no CRM`;
  }

  /* ── As ações da área, na linha do título. ── */
  const seletorDeMes = (
    <div className="flex h-9 items-center max-sm:[&>button]:w-7" role="group" aria-label="Mês">
      <button type="button" onClick={() => setPeriodo(somarMeses(periodo, -1))} className={botao.icone} aria-label="Mês anterior" title="Mês anterior">
        <ChevronLeft className="h-4 w-4" aria-hidden="true" />
      </button>
      <span className="min-w-[64px] text-center text-[13px] font-medium tabular-nums text-foreground sm:min-w-[124px] sm:px-1" aria-live="polite">
        <span className="sm:hidden">{mesCurto(periodo)}</span>
        <span className="hidden sm:inline">{mesLegivel(periodo)}</span>
      </span>
      <button type="button" onClick={() => setPeriodo(somarMeses(periodo, 1))} className={botao.icone} aria-label="Próximo mês" title="Próximo mês">
        <ChevronRight className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );

  const acoes = (
    <>
      {/* O mes so aparece onde ele manda: visão geral, metas e marketing
          olham para um mes fechado; CRM e agenda vivem no presente. */}
      {(aba === "visao" || aba === "metas" || aba === "campanhas" || aba === "marketing") && (
        seletorDeMes
      )}
      {/* Os filtros do CRM (Negócios | Empresas, classe e busca) entram aqui
          quando cabem na linha do título. */}
      {aba === "crm" && filtrosNaLinha && <div ref={setLinhaDosFiltros} className="flex min-w-0 items-center" />}
      {aba === "crm" && visaoDoCrm === "negocios" && !conta && (
        <BotaoDoCabecalho
          icone={<Download className="h-4 w-4" aria-hidden="true" />}
          texto="Trazer do diagnóstico"
          onClick={() => importar.mutate()}
          desativado={importar.isPending}
        />
      )}
      {/* 19/11/2026: trazer de outro CRM e levar para fora (CSV), no CRM da casa e no da empresa. */}
      {aba === "crm" && visaoDoCrm === "negocios" && (
        <BotaoDoCabecalho icone={<FileUp className="h-4 w-4" aria-hidden="true" />} texto="Trazer de outro CRM (importar)" onClick={() => setImportarAberto(true)} />
      )}
      {aba === "crm" && visaoDoCrm === "negocios" && (
        <BotaoDoCabecalho icone={<FileDown className="h-4 w-4" aria-hidden="true" />} texto="Exportar o CRM (CSV)" onClick={() => exportarCrm(leads, conta ? "crm" : "crm-aceleriq")} desativado={!leads.length} />
      )}
      {aba === "crm" && visaoDoCrm === "negocios" && (
        <BotaoDoCabecalho primario icone={<Plus className="h-4 w-4" aria-hidden="true" />} texto="Novo lead" onClick={() => setNovoLead(true)} />
      )}
      {aba === "crm" && visaoDoCrm === "empresas" && (
        <BotaoDoCabecalho primario icone={<Plus className="h-4 w-4" aria-hidden="true" />} texto="Nova empresa" onClick={() => setPedidoDeEmpresa((n) => n + 1)} />
      )}
      {aba === "campanhas" && (
        <BotaoDoCabecalho primario icone={<Plus className="h-4 w-4" aria-hidden="true" />} texto="Nova campanha" onClick={() => setCampanhaAberta("nova")} />
      )}
    </>
  );

  // Negócios | Empresas: a navegação secundária do CRM, na fileira dos filtros.
  const leituraDoCrm = (
    <SeletorCompacto
      rotulo="Leitura do CRM"
      opcoes={[
        { valor: "negocios", rotulo: "Negócios", icone: <KanbanSquare className="h-3.5 w-3.5" />, contador: carregandoLeads ? null : resumo.abertos },
        { valor: "empresas", rotulo: "Empresas", icone: <Building2 className="h-3.5 w-3.5" />, contador: empresas.length },
      ]}
      valor={visaoDoCrm}
      onEscolher={(v) => setVisaoDoCrm(v as "negocios" | "empresas")}
    />
  );

  /* As áreas do departamento (as mesmas do menu lateral), em ícone. A aba
     continua no endereço: voltar do navegador e link mandado funcionam igual. */
  const abasDasAreas = (
    <Etapas
      soIcone
      rotulo="Áreas do Comercial"
      itens={areas.map((a) => (a.valor === "caixa" ? { ...a, contador: novosDaCaixa } : a))}
      valor={aba}
      onEscolher={(v) => setAba(v as Aba)}
      className="min-w-0 flex-1"
    />
  );

  return (
    <div className="min-w-0 space-y-6">
      {/* 19/11/2026: no painel o Comercial é o acompanhamento; o trabalho do dia é no CRM novo (/vendas),
          com os mesmos dados. Aqui só aparece o atalho para lá. */}
      {!conta && baseDaCasa() === "/comercial" && (
        <div className="flex min-w-0 flex-wrap items-center rounded-lg border border-primary/25 bg-accent-soft px-4 py-3" data-crm-novo-atalho="">
          <span className="mr-3 min-w-0 flex-1 text-[14px] leading-5">
            <b>O CRM de vendas agora abre na casa nova.</b> Mesmos negócios e o mesmo Rafael, com visual novo, tema escuro e celular.
          </span>
          <Link to={aba === "visao" ? "/vendas" : `/vendas/${aba}`} className={juntar(botao.primario, "my-1 h-9")} data-abrir-crm-novo="">Abrir o CRM de vendas</Link>
        </div>
      )}
      <ImportarCrm aberta={importarAberto} onFechar={() => setImportarAberto(false)} leads={leads} />
      {/* ── Cabecalho: identidade, estado da área e as ações. Os numeros
             ficam com quem os usa, e nao empilhados aqui em cima: cinco
             cartoes iguais no topo de quatro telas diferentes obrigam a ler
             tudo para achar o que importa naquela. ── */}
      <header className="min-w-0">
        <CabecalhoDePagina
          titulo={conta ? NOME_DA_AREA_NA_CONTA[aba] || "CRM" : "Comercial"}
          // 16/10/2026: no celular o cabeçalho fica só com título, "?" e ações.
          descricao={abasNoTitulo ? descricao : undefined}
          ajuda={TITULO_DA_ABA[aba]}
          // No CRM da empresa a explicação da aba não fala da casa, do Mercúrio nem do Financeiro.
          {...(conta && TITULO_DA_ABA_NA_CONTA[aba] ? { ajuda: TITULO_DA_ABA_NA_CONTA[aba] } : {})}
          aoLado={abasNoTitulo && !conta ? abasDasAreas : undefined}
          acoes={acoes}
        />
        {/* Celular: as áreas logo abaixo do título, numa linha que rola. */}
        {!abasNoTitulo && !conta && <div className="mt-3 min-w-0 pb-1">{abasDasAreas}</div>}
      </header>

      {leituraFalhou && (
        <EstadoDeErro
          titulo={conta ? "Não foi possível carregar o CRM." : "Não foi possível carregar o Comercial."}
          descricao="O que aparece abaixo pode estar incompleto."
          acao={
            <button type="button" onClick={() => void recarregar()} className={juntar(botao.secundario, "h-8")}>
              Tentar de novo
            </button>
          }
        />
      )}

      {/* 25/10/2026: o que o Mercúrio levou adiante é a primeira coisa do Comercial. */}
      {aba === "visao" && !conta && novosDaCaixa > 0 && (
        <button
          type="button"
          onClick={() => setAba("caixa")}
          className={juntar("flex min-h-[52px] w-full min-w-0 items-center rounded-full bg-foreground px-2 py-2 pr-5 text-left text-[13px] font-medium text-background transition-opacity hover:opacity-90", foco)}
          data-aviso-da-caixa=""
        >
          <span className="mr-3 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent-solid text-on-accent">
            <Inbox className="h-4 w-4" aria-hidden="true" />
          </span>
          <span className="min-w-0 flex-1 truncate">
            {novosDaCaixa} {novosDaCaixa === 1 ? "lead avançou ou fechou" : "leads avançaram ou fecharam"} com o Mercúrio
          </span>
          <span className="ml-2 inline-flex shrink-0 items-center">Abrir a Caixa<ArrowRight className="ml-1.5 h-3.5 w-3.5" aria-hidden="true" /></span>
        </button>
      )}

      {aba === "caixa" && !conta && <CaixaDoComercial leads={leads} onAbrirLead={setLeadAberto} itemDestacado={itemDaCaixa} />}

      {aba === "leads" && (
        <Suspense fallback={<Carregando />}>
          <MaquinaDeLeads
            aoAbrirLead={(leadId: string) => {
              const achado = leads.filter((l) => l.id === leadId)[0];
              if (achado) setLeadAberto(achado);
              else void recarregar().then(() => {
                const lista = (queryClient.getQueryData(["comercial-leads"]) as Lead[] | undefined) || [];
                const depois = lista.filter((l) => l.id === leadId)[0];
                if (depois) setLeadAberto(depois);
              });
            }}
          />
        </Suspense>
      )}

      {aba === "visao" && (
        <VisaoGeral
          resumo={resumo}
          previsao={previsao}
          receita={receita}
          recebido={recebido}
          caixa={caixaDoFinanceiro}
          clientesRecorrentes={clientesRecorrentes}
          metas={metas}
          leads={leads}
          atividades={atividades}
          campanhas={campanhas}
          periodo={periodo}
          carregando={carregandoLeads}
          onIr={setAba}
        />
      )}

      {aba === "crm" && (
        <NumerosEmCartoes
          tamanho="md"
          // 16/10/2026: no celular o CRM é só o funil (os números estão na Visão geral).
          className="max-sm:hidden"
          rotulo="Números do CRM"
          itens={[
            {
              variante: "accent",
              rotulo: "Em aberto",
              valor: carregandoLeads ? "…" : String(resumo.abertos),
              apoio: resumo.abertos === 1 ? "lead em conversa" : "leads em conversa",
            },
            { variante: "ink", rotulo: "Em jogo", valor: carregandoLeads ? "…" : dinheiro(resumo.valorEmJogo), apoio: "em 12 meses", dica: "Mensalidade x 12 + entrada dos negócios abertos" },
            {
              rotulo: "Previsão do mês",
              valor: carregandoLeads ? "…" : dinheiro(previsao.ponderado),
              /* Previsão feita só sobre quem tem data parece precisa e esconde
                 metade do funil; dizer quantos ficaram de fora impede a conta
                 de virar promessa. */
              apoio: previsao.semData > 0 ? `${previsao.leads} com data, ${previsao.semData} sem` : `${previsao.leads} com data prevista`,
              // Parte do funil que entrou na previsão (com data prevista sobre o total lido).
              razao: previsao.leads + previsao.semData > 0 ? { feito: previsao.leads, total: previsao.leads + previsao.semData, rotulo: "Negócios com data prevista" } : undefined,
            },
            {
              rotulo: "Ganhos no mês",
              valor: carregandoLeads ? "…" : String(resumo.ganhosNoMes),
              apoio: resumo.taxaDeGanho == null ? "nada fechado ainda" : `${Math.round(resumo.taxaDeGanho * 100)}% de aproveitamento`,
              razao: resumo.taxaDeGanho == null ? undefined : { feito: resumo.taxaDeGanho, total: 1, rotulo: "Aproveitamento dos negócios fechados" },
            },
          ]}
        />
      )}

      {aba === "crm" && visaoDoCrm === "empresas" && (
        <div className="min-w-0">
          <EmpresasCRM
            empresas={empresas}
            contatos={contatos}
            leads={leads}
            onAbrirLead={setLeadAberto}
            onMudou={recarregar}
            filtrosAntes={leituraDoCrm}
            pedidoDeNova={pedidoDeEmpresa}
            destinoDosFiltros={destinoDosFiltros}
          />
        </div>
      )}

      {aba === "crm" && visaoDoCrm === "negocios" && (
        <div className="min-w-0">
          <FunilKanban
            leads={leads}
            atividades={atividades}
            eventos={eventos}
            carregando={carregandoLeads}
            clientes={clientes}
            onAbrir={setLeadAberto}
            onNovo={() => setNovoLead(true)}
            onImportar={() => importar.mutate()}
            importando={importar.isPending}
            onMovido={recarregar}
            filtrosAntes={leituraDoCrm}
            destinoDosFiltros={destinoDosFiltros}
          />
        </div>
      )}

      {aba === "agenda" && (
        <AgendaComercial
          atividades={atividades}
          leads={leads}
          onAbrirLead={setLeadAberto}
          onMudou={recarregar}
        />
      )}

      {aba === "metas" && (
        <Metas
          periodo={periodo}
          metas={metas}
          leads={leads}
          receita={receita}
          recebido={recebido}
          caixa={caixaDoFinanceiro}
          clientesRecorrentes={clientesRecorrentes}
          carregando={carregandoLeads || carregandoMetas}
          onSalvo={recarregar}
        />
      )}

      {aba === "marketing" && !conta && (
        <MarketingDaCasa leads={leads} campanhas={campanhas} periodo={periodo} />
      )}

      {aba === "campanhas" && (
        <Marketing
          campanhas={campanhas}
          leads={leads}
          carregando={carregandoCampanhas}
          onNova={() => setCampanhaAberta("nova")}
          onEditar={setCampanhaAberta}
          onArquivar={async (id) => {
            if (await arquivarCampanha(id)) {
              await recarregar();
              toast.success("Campanha arquivada.");
            } else toast.error("Não foi possível arquivar.");
          }}
        />
      )}

      {(leadAberto || novoLead) && (
        <EditorDeLead
          lead={leadAberto}
          campanhas={campanhas}
          equipe={equipe}
          empresas={empresas}
          atividades={atividades}
          eventos={eventos}
          clientes={clientes}
          leads={leads}
          onFechar={() => {
            setLeadAberto(null);
            setNovoLead(false);
          }}
          onSalvo={recarregar}
        />
      )}

      {campanhaAberta && (
        <EditorDeCampanha
          campanha={campanhaAberta === "nova" ? null : campanhaAberta}
          onFechar={() => setCampanhaAberta(null)}
          onSalvo={recarregar}
        />
      )}
    </div>
  );
}

/* ───────────────────────────── Visão geral ─────────────────────────────── */

/**
 * A capa do departamento. Não inventa número nenhum: cada linha resume a
 * área com os MESMOS dados que ela usa e leva até ela num toque. O menu
 * lateral é o índice; isto aqui é o sumário executivo.
 */
function VisaoGeral({
  resumo,
  previsao,
  receita,
  recebido,
  caixa,
  clientesRecorrentes,
  metas,
  leads,
  atividades,
  campanhas,
  periodo,
  carregando,
  onIr,
}: {
  resumo: ReturnType<typeof resumoDoFunil>;
  previsao: ReturnType<typeof previsaoDoMes>;
  receita: number;
  recebido?: RecebidoDoMes;
  caixa?: CaixaDaCasa;
  clientesRecorrentes: number;
  metas: Array<{ id: string; metric: string; target: number }>;
  leads: Lead[];
  atividades: Atividade[];
  campanhas: Campanha[];
  periodo: string;
  carregando: boolean;
  onIr: (aba: Aba) => void;
}) {
  const proximos = useMemo(() => {
    const agora = Date.now();
    return atividades
      .filter((a) => !a.done_at && a.due_at && new Date(a.due_at).getTime() >= agora)
      .sort((a, b) => (a.due_at < b.due_at ? -1 : 1))
      .slice(0, 4);
  }, [atividades]);

  const nomeDoLead = (id: string | null) =>
    id ? leads.find((l) => l.id === id)?.name || null : null;

  const quando = (iso: string) => {
    const d = new Date(iso);
    return `${d.toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit" })} · ${d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`;
  };

  const mes = periodo.slice(0, 7);
  const ativas = campanhas.filter((c) => c.status === "ativa").length;
  const leadsDeCampanhaNoMes = leads.filter(
    (l) => l.campaign_id && (diaEmSaoPaulo(l.created_at) || "").slice(0, 7) === mes,
  ).length;

  // Com os recorrentes do Financeiro: sem eles a linha ficava sempre em 0 aqui.
  const linhasDeMeta = linhasDeMetaDoMes({ metas, leads, periodo, receitaFinanceiro: receita, clientesRecorrentes });
  const mostrar = (linha: (typeof linhasDeMeta)[number], v: number) =>
    linha.dinheiro ? dinheiro(v) : String(Math.round(v));

  return (
    <AreaDeTrabalho rotuloDoPrincipal="Visão geral do Comercial" memoriaDaRolagem="comercial:visao">
      <div className="min-w-0 space-y-6 sm:space-y-8">
        {/* Os quatro números que resumem o mês do departamento. */}
        <NumerosEmCartoes
          tamanho="lg"
          rotulo="Números do mês"
          itens={[
            {
              variante: "accent",
              icone: <KanbanSquare className="h-5 w-5" />,
              rotulo: "Em conversa",
              valor: carregando ? "…" : String(resumo.abertos),
              apoio: resumo.abertos === 1 ? "lead aberto" : "leads abertos",
            },
            { rotulo: "Em jogo", valor: carregando ? "…" : dinheiro(resumo.valorEmJogo), apoio: "em 12 meses", dica: "Mensalidade x 12 + entrada dos negócios abertos" },
            {
              rotulo: "Previsão do mês",
              valor: carregando ? "…" : dinheiro(previsao.ponderado),
              apoio: previsao.semData > 0 ? `${previsao.leads} com data, ${previsao.semData} sem` : `${previsao.leads} com data prevista`,
              razao: previsao.leads + previsao.semData > 0 ? { feito: previsao.leads, total: previsao.leads + previsao.semData, rotulo: "Negócios com data prevista" } : undefined,
            },
            { variante: "ink", rotulo: "Receita do mês", valor: dinheiro(receita), apoio: naConta() ? "dos ganhos" : "do Financeiro" },
          ]}
        />

        {carregando ? (
          <Carregando rotulo="Carregando o resumo" linhas={5} />
        ) : (
          <section aria-label="Áreas do Comercial" className="min-w-0">
            <ul className="grid min-w-0 grid-flow-row-dense gap-4 sm:gap-5 md:grid-cols-2 xl:grid-cols-3">
              <Bloco titulo="CRM" icone={KanbanSquare} onClick={() => onIr("crm")}>
                <Linha
                  forte={`${resumo.abertos} ${resumo.abertos === 1 ? "negócio aberto" : "negócios abertos"}`}
                  fraca={`${resumo.ganhosNoMes} ${resumo.ganhosNoMes === 1 ? "ganho" : "ganhos"} no mês`}
                />
                {resumo.atrasados > 0 || resumo.semProximoPasso > 0 ? (
                  <span className="block truncate text-[12px] leading-4 text-warning">
                    {resumo.atrasados > 0 && `${resumo.atrasados} com compromisso atrasado`}
                    {resumo.atrasados > 0 && resumo.semProximoPasso > 0 && " · "}
                    {resumo.semProximoPasso > 0 && `${resumo.semProximoPasso} sem próximo passo`}
                  </span>
                ) : (
                  <span className={juntar(texto.auxiliar, "block truncate max-sm:hidden")}>Todo negócio aberto tem um próximo passo marcado.</span>
                )}
              </Bloco>

              <Bloco titulo="Agenda" icone={CalendarClock} onClick={() => onIr("agenda")}>
                {proximos.length === 0 ? (
                  <span className={juntar(texto.auxiliar, "block truncate")}>Nada marcado daqui para a frente.</span>
                ) : (
                  // 16/10/2026: no celular só os dois primeiros.
                  proximos.map((a, i) => (
                    <span key={a.id} className={juntar("flex min-w-0 items-baseline justify-between rounded-md bg-muted/60 px-3 py-2", i >= 2 && "max-sm:hidden")}>
                      <span className={juntar(texto.corpo, "mr-2 min-w-0 truncate")}>
                        {a.title}
                        {nomeDoLead(a.lead_id) ? <span className="text-muted-foreground"> · {nomeDoLead(a.lead_id)}</span> : null}
                      </span>
                      <span className={juntar(texto.auxiliar, "shrink-0 tabular-nums")}>{quando(a.due_at)}</span>
                    </span>
                  ))
                )}
              </Bloco>

              <Bloco titulo="Metas" icone={Target} onClick={() => onIr("metas")} largo>
                <span className="grid min-w-0 gap-x-8 gap-y-4 sm:grid-cols-2 xl:grid-cols-3">
                  {/* 16/10/2026: no celular só as metas definidas. */}
                  {linhasDeMeta.every((linha) => linha.alvo <= 0) && (
                    <span className={juntar(texto.auxiliar, "block truncate sm:hidden")}>Nenhuma meta definida no mês.</span>
                  )}
                  {linhasDeMeta.map((linha) => (
                    <span key={linha.id} className={juntar("block min-w-0", linha.alvo <= 0 && "max-sm:hidden")}>
                      <span className="flex min-w-0 items-baseline justify-between text-[12px] leading-4">
                        <span className="mr-2 min-w-0 truncate text-muted-foreground">{linha.label}</span>
                        <span className="shrink-0 font-semibold tabular-nums text-foreground">
                          {mostrar(linha, linha.feito)}
                          {linha.alvo > 0 ? (
                            <span className="text-muted-foreground"> de {mostrar(linha, linha.alvo)}</span>
                          ) : (
                            <span className="text-muted-foreground"> · sem meta</span>
                          )}
                        </span>
                      </span>
                      {linha.alvo > 0 && <BarraDeProgresso feito={linha.feito} alvo={linha.alvo} fina />}
                    </span>
                  ))}
                </span>
              </Bloco>

              <Bloco titulo="Campanhas" icone={Megaphone} onClick={() => onIr("campanhas")}>
                <Linha
                  forte={`${ativas} ${ativas === 1 ? "campanha ativa" : "campanhas ativas"}`}
                  fraca={
                    leadsDeCampanhaNoMes > 0
                      ? `${leadsDeCampanhaNoMes} ${leadsDeCampanhaNoMes === 1 ? "lead trazido" : "leads trazidos"} no mês`
                      : "nenhum lead de campanha no mês"
                  }
                />
              </Bloco>

              <Bloco titulo="Marketing" icone={Sparkles} onClick={() => onIr("marketing")}>
                <span className={juntar(texto.auxiliar, "block truncate max-sm:hidden")}>No ar, próximos e origem dos leads</span>
              </Bloco>
            </ul>
          </section>
        )}

        {/* v4 C2: entrou, saiu e saldo repetem o Financeiro; ficam recolhidos embaixo, abrem com um toque. */}
        {!naConta() && <DinheiroDoMesRecolhido recebido={recebido} caixa={caixa} />}
      </div>
    </AreaDeTrabalho>
  );
}

/**
 * Os números da área em cartões (rodada ousada, 15/11/2026): número grande, rótulo apagado, um cartão
 * sólido e um de tinta por fileira. `razao` desenha a barra de uma proporção que a tela já calculou
 * (nunca um número novo).
 */
function NumerosEmCartoes({
  rotulo,
  itens,
  tamanho = "lg",
  className,
}: {
  rotulo: string;
  itens: Array<{
    rotulo: string;
    valor: string;
    apoio?: string;
    dica?: string;
    variante?: "default" | "accent" | "ink";
    icone?: ReactNode;
    razao?: { feito: number; total: number; rotulo: string };
  }>;
  tamanho?: "md" | "lg" | "xl";
  className?: string;
}) {
  return (
    <StatGrid cols={4} label={rotulo} className={className}>
      {itens.map((item) => (
        <StatCard
          key={item.rotulo}
          variant={item.variante}
          size={tamanho}
          icon={item.icone}
          label={item.rotulo}
          value={item.valor}
          hint={item.apoio}
          help={item.dica}
          chart={item.razao ? <ProgressBar value={item.razao.feito} max={item.razao.total} tone={item.variante === "accent" ? "current" : 1} striped label={`${item.razao.rotulo}: ${Math.round((item.razao.feito / item.razao.total) * 100)}%`} /> : undefined}
        />
      ))}
    </StatGrid>
  );
}

function Bloco({
  titulo,
  icone: Icone,
  onClick,
  children,
  largo = false,
}: {
  titulo: string;
  icone: React.ComponentType<{ className?: string }>;
  onClick: () => void;
  children: React.ReactNode;
  /** Ocupa a fileira inteira (as metas, que são várias barras). */
  largo?: boolean;
}) {
  return (
    <CardSurface as="li" className={juntar("group relative flex min-w-0 flex-col transition-transform duration-200 hover:-translate-y-0.5", largo && "md:col-span-2 xl:col-span-3")} data-area-do-comercial={titulo}>
      <button type="button" onClick={onClick} aria-label={`Abrir ${titulo}`} className={juntar("flex w-full min-w-0 flex-1 flex-col rounded-[inherit] p-5 text-left sm:p-6", foco)}>
        <span className="flex min-w-0 items-center">
          <span className="mr-3 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-muted text-foreground">
            <Icone className="h-[18px] w-[18px]" />
          </span>
          <span className={juntar(texto.tituloSecao, "min-w-0 flex-1 truncate")}>{titulo}</span>
          <span className="ml-2 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-muted text-foreground transition-colors group-hover:bg-foreground group-hover:text-background">
            <ArrowRight className="h-4 w-4 -rotate-45 transition-transform group-hover:rotate-0" aria-hidden="true" />
          </span>
        </span>
        <span className="mt-5 block min-w-0 space-y-2">{children}</span>
      </button>
    </CardSurface>
  );
}

function Linha({ forte, fraca }: { forte: string; fraca: string }) {
  return (
    <span className="block min-w-0">
      <span className="block min-w-0 truncate text-[24px] font-semibold leading-8 tracking-[-0.02em] tabular-nums text-foreground max-sm:text-[20px] max-sm:leading-7">{forte}</span>
      <span className={juntar(texto.auxiliar, "mt-1 block truncate")}>{fraca}</span>
    </span>
  );
}

function BarraDeProgresso({ feito, alvo, fina = false }: { feito: number; alvo: number; fina?: boolean }) {
  const pct = alvo > 0 ? Math.min(feito / alvo, 1) : 0;
  return (
    <span className={juntar("mt-2 block overflow-hidden rounded-full bg-muted", fina ? "h-1.5" : "h-2.5")}>
      <span
        className={juntar("block h-full rounded-full transition-all", feito >= alvo ? "bg-success" : "bg-primary")}
        style={{ width: `${Math.round(pct * 100)}%` }}
      />
    </span>
  );
}

/* ──────────────────────────────── Metas ─────────────────────────────────── */

function Metas({
  periodo,
  metas,
  leads,
  receita,
  recebido,
  caixa,
  clientesRecorrentes,
  carregando,
  onSalvo,
}: {
  periodo: string;
  metas: Array<{ id: string; metric: string; target: number }>;
  leads: Lead[];
  receita: number;
  recebido?: RecebidoDoMes;
  caixa?: CaixaDaCasa;
  clientesRecorrentes: number;
  carregando: boolean;
  onSalvo: () => Promise<unknown>;
}) {
  const [editando, setEditando] = useState<string | null>(null);
  const [valor, setValor] = useState("");

  const salvar = async (metrica: string) => {
    const alvo = parseFloat(valor.replace(",", "."));
    if (!(alvo > 0)) {
      toast.error("Informe um alvo maior que zero.");
      return;
    }
    if (await salvarMeta({ periodo, metrica, alvo })) {
      await onSalvo();
      setEditando(null);
      toast.success("Meta salva.");
    } else toast.error("Não foi possível salvar a meta.");
  };

  return (
    <AreaDeTrabalho rotuloDoPrincipal="Metas do mês" memoriaDaRolagem="comercial:metas">
      {!naConta() && <DinheiroDoMes recebido={recebido} caixa={caixa} />}
      {carregando ? (
        <Carregando rotulo="Carregando as metas" linhas={5} />
      ) : (
        <section aria-label="Metas do mês" className="mt-6 min-w-0 sm:mt-8">
          <ul className="grid min-w-0 gap-4 sm:grid-cols-2 sm:gap-5 xl:grid-cols-3">
            {METRICAS.map((metrica) => {
              const meta = metas.find((m) => m.metric === metrica.id);
              const feito = realizadoDoMes({
                metrica: metrica.id,
                leads,
                periodo,
                receitaFinanceiro: receita,
                clientesRecorrentes,
              });
              const alvo = meta?.target || 0;
              const mostrar = (v: number) =>
                metrica.dinheiro ? dinheiro(v) : String(Math.round(v));
              const aberta = editando === metrica.id;
              return (
                <CardSurface as="li" padded key={metrica.id} variant={alvo > 0 && feito >= alvo ? "accent" : "default"} className="flex min-w-0 flex-col" data-meta={metrica.id}>
                  <div className="flex min-w-0 items-start">
                    <div className="mr-3 min-w-0 flex-1">
                      <p className="truncate text-[13px] font-medium leading-5 text-muted-foreground">{metrica.label}</p>
                    </div>
                    {alvo > 0 && <Chip tone={feito >= alvo ? "neutral" : "accent"} className="mt-0.5">{Math.round((feito / alvo) * 100)}%</Chip>}
                    {!aberta && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditando(metrica.id);
                          setValor(alvo > 0 ? String(alvo) : "");
                        }}
                        aria-label={alvo > 0 ? `Alterar meta de ${metrica.label}` : `Definir meta de ${metrica.label}`}
                        title={alvo > 0 ? `Alterar meta de ${metrica.label}` : `Definir meta de ${metrica.label}`}
                        className={juntar(botao.icone, "ml-2")}
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                  <p className="mt-4 min-w-0 truncate">
                    <span className="text-[32px] font-semibold leading-10 tracking-[-0.03em] tabular-nums text-foreground max-sm:text-[28px] max-sm:leading-9">{mostrar(feito)}</span>
                    <span className={juntar(texto.auxiliar, "ml-1.5 tabular-nums")}>{alvo > 0 ? ` de ${mostrar(alvo)}` : " · sem meta"}</span>
                  </p>
                  {alvo > 0 && <ProgressBar className="mt-4" value={feito} max={alvo} height={10} tone={feito >= alvo ? "current" : 1} striped label={`${metrica.label}: ${mostrar(feito)} de ${mostrar(alvo)}`} />}
                  {/* De onde vem o número: sem isto, "por que está assim?"
                      não tem resposta na própria tela. */}
                  <p className={juntar(texto.auxiliar, "mt-3 line-clamp-2 max-sm:hidden")}>{metrica.fonte}</p>

                  {aberta && (
                    <form
                      className="mt-4 flex min-w-0 items-center"
                      onSubmit={(e) => {
                        e.preventDefault();
                        void salvar(metrica.id);
                      }}
                    >
                      <input
                        type="number"
                        min="0"
                        step={metrica.dinheiro ? "100" : "1"}
                        value={valor}
                        onChange={(e) => setValor(e.target.value)}
                        placeholder={metrica.dinheiro ? "Alvo em R$" : "Alvo"}
                        aria-label={`Alvo de ${metrica.label}`}
                        className={juntar(campo, "mr-2 sm:max-w-[220px]")}
                        autoFocus
                      />
                      <button type="submit" className={botao.primario}>
                        Salvar
                      </button>
                      <button type="button" onClick={() => setEditando(null)} className={juntar(botao.icone, "ml-1")} aria-label="Cancelar" title="Cancelar">
                        <X className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </form>
                  )}
                </CardSurface>
              );
            })}
          </ul>
        </section>
      )}
    </AreaDeTrabalho>
  );
}

/* ─────────────────────────────── Campanhas ──────────────────────────────── */

function Marketing({
  campanhas,
  leads,
  carregando,
  onNova,
  onEditar,
  onArquivar,
}: {
  campanhas: Campanha[];
  leads: Lead[];
  carregando: boolean;
  onNova: () => void;
  onEditar: (c: Campanha) => void;
  onArquivar: (id: string) => void;
}) {
  return (
    <AreaDeTrabalho rotuloDoPrincipal="Campanhas" memoriaDaRolagem="comercial:campanhas">
      {carregando ? (
        <Carregando rotulo="Carregando as campanhas" linhas={4} />
      ) : campanhas.length === 0 ? (
        <EstadoVazio
          icone={<Megaphone className="h-5 w-5" />}
          titulo="Nenhuma campanha registrada"
          descricao="O que a casa investe para aparecer, e quantos leads e contratos aquilo virou."
          acao={
            <button type="button" onClick={onNova} className={botao.secundario}>
              Nova campanha
            </button>
          }
        />
      ) : (
        <Painel semEspaco as="section" aria-label="Campanhas">
          {/* Cabeçalho da tabela (do md para cima); no celular cada linha empilha. */}
          <div className="mx-3 mt-3 hidden grid-cols-[minmax(0,1fr)_repeat(4,120px)_56px] items-center gap-x-3 rounded-md bg-muted/60 px-4 py-2.5 md:grid" aria-hidden="true">
            <span className={texto.rotulo}>Campanha</span>
            <span className={juntar(texto.rotulo, "text-right")}>Investido</span>
            <span className={juntar(texto.rotulo, "text-right")}>Leads</span>
            <span className={juntar(texto.rotulo, "text-right")}>Custo por lead</span>
            <span className={juntar(texto.rotulo, "text-right")}>Custo por cliente</span>
            <span />
          </div>
          <ul className="px-3 pb-2">
            {campanhas.map((campanha) => {
              const kpi = kpisDaCampanha(campanha, leads);
              const numeros = [
                { rotulo: "Investido", valor: dinheiro(kpi.investido) },
                { rotulo: "Leads", valor: String(kpi.leads) },
                { rotulo: "Custo por lead", valor: kpi.custoPorLead == null ? "sem dado" : dinheiro(kpi.custoPorLead) },
                { rotulo: "Custo por cliente", valor: kpi.custoPorCliente == null ? "sem dado" : dinheiro(kpi.custoPorCliente) },
              ];
              const ganhos =
                kpi.ganhos > 0
                  ? `${kpi.ganhos} ${kpi.ganhos === 1 ? "contrato fechado" : "contratos fechados"} · ${dinheiro(kpi.mrrGanho)}/mês${
                      kpi.entradaGanha > 0 ? ` + ${dinheiro(kpi.entradaGanha)} de entrada` : ""
                    }${
                      /* Contrato que dura se paga em doze meses; medir só o
                         primeiro faria toda campanha parecer prejuízo. */
                      kpi.retornoAnual != null ? ` · devolve ${kpi.retornoAnual.toFixed(1)}× no primeiro ano` : ""
                    }`
                  : null;
              return (
                <li key={campanha.id} className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 rounded-md px-4 py-4 transition-colors hover:bg-muted/50 md:grid-cols-[minmax(0,1fr)_repeat(4,120px)_56px]">
                  <button type="button" onClick={() => onEditar(campanha)} className={juntar("flex min-w-0 items-center rounded-sm text-left", foco)} aria-label={`Editar campanha ${campanha.name}`}>
                    <Avatar icon={<Megaphone className="h-4 w-4" />} tone={campanha.status === "ativa" ? "solid" : "neutral"} className="mr-3" />
                    <span className="block min-w-0 flex-1">
                    <span className="flex min-w-0 items-center">
                      <span className="min-w-0 truncate text-[15px] font-semibold leading-5 tracking-[-0.01em] text-foreground">{campanha.name}</span>
                      <StatusPill tone={campanha.status === "ativa" ? "success" : "neutral"} className="ml-2">{campanha.status}</StatusPill>
                    </span>
                    <span className={juntar(texto.auxiliar, "mt-0.5 block truncate")}>
                      {campanha.channel}
                    </span>
                    {ganhos && (
                      <span className="block truncate text-[12px] leading-4 text-success" title={ganhos}>
                        {ganhos}
                      </span>
                    )}
                    </span>
                  </button>
                  {numeros.map((n) => (
                    <span key={n.rotulo} className="hidden text-right text-[13px] font-medium tabular-nums text-foreground md:block">
                      {n.valor}
                    </span>
                  ))}
                  <span className="flex justify-end md:order-none">
                    <button type="button" onClick={() => onArquivar(campanha.id)} className={botao.icone} aria-label={`Arquivar campanha ${campanha.name}`} title={`Arquivar campanha ${campanha.name}`}>
                      <Archive className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </span>
                  {/* Celular: os quatro números numa grade embaixo do nome.
                      16/10/2026: abaixo de 640 px só investido e leads. */}
                  <dl className="col-span-2 mt-3 grid grid-cols-2 gap-x-4 gap-y-2 rounded-md bg-muted/60 p-3 md:hidden">
                    {numeros.map((n, i) => (
                      <div key={n.rotulo} className={juntar("min-w-0", i >= 2 && "max-sm:hidden")}>
                        <dt className={texto.rotulo}>{n.rotulo}</dt>
                        <dd className="truncate text-[15px] font-semibold tabular-nums text-foreground">{n.valor}</dd>
                      </div>
                    ))}
                  </dl>
                </li>
              );
            })}
          </ul>
        </Painel>
      )}
    </AreaDeTrabalho>
  );
}

/* ─────────────────────────── Rota V4 da nova entrada ─────────────────────────── */

/** Por que a entrada V4 vai para revisão (nada é criado nem fundido). */
const MENSAGEM_DA_REVISAO_V4: Record<MotivoDaRevisaoV4, (n: number) => string> = {
  rota_invalida: () => "Rota V4 desconhecida. Escolha uma das 12 rotas; nada foi gravado.",
  sem_empresa: () => "Rota V4 exige a empresa. Sem empresa fica em revisão; nada foi criado.",
  sem_necessidade: () => "Rota V4 exige a necessidade do cliente, em texto (nome de oferta ou ângulo não vale). Sem ela fica em revisão; nada foi criado.",
  varias_correspondencias: (n) => `Há ${n} negócios desta empresa com a mesma necessidade. Revise e registre no certo; nada foi criado nem fundido.`,
  legado: (n) => `Esta empresa já tem ${n === 1 ? "um negócio antigo" : `${n} negócios antigos`} sem identidade V4. Revise antes; nada foi criado nem fundido.`,
  nomes_colidentes: (n) => `${n} negócios têm nomes de empresa que colidem nesta chave. Revise qual é qual; nada foi criado nem fundido.`,
};

type CandidatoV4 = { id: string; name: string; company: string | null; stage?: string | null; archived_at?: string | null; qualificacao?: Record<string, unknown> | null };

/** Seleção da rota V4 no Novo lead da agência: necessidade explícita, retorno só com confirmação, revisão sem criar. */
export function RotaV4DaEntrada({
  valor,
  necessidade,
  confirmacao,
  empresa,
  leads,
  aoMudarRota,
  aoMudarNecessidade,
  aoConfirmar,
}: {
  valor: string;
  necessidade: string;
  /** Chave da confirmação já dada (`<lead>|<empresa>|<necessidade>`) ou vazio. */
  confirmacao: string;
  empresa: string;
  leads: Lead[];
  aoMudarRota: (rota: string) => void;
  aoMudarNecessidade: (texto: string) => void;
  aoConfirmar: (chave: string) => void;
}) {
  const rota = rotaV4(valor);
  const chaveDaEmpresa = empresaNormalizada(empresa);
  // Arquivados e fechados também contam: a lista da tela não traz arquivados, o banco traz.
  const { data: doBanco = [] } = useQuery({
    queryKey: ["comercial-rota-v4-candidatos", chaveDaEmpresa],
    queryFn: async () => (await buscarCandidatosV4(chaveDaEmpresa)) || [],
    enabled: !!rota && !!chaveDaEmpresa,
    staleTime: 30_000,
  });
  const candidatos: CandidatoV4[] = [...(leads as unknown as CandidatoV4[]), ...doBanco];
  const classe = rota ? classificarEntradaV4({ company: empresa, necessidade, rota: rota.id }, candidatos) : null;
  const chaveDoRetorno = classe && classe.tipo === "retorno" ? chaveDaConfirmacaoV4(classe.lead.id, classe.empresa, classe.necessidade) : "";
  return (
    <div className="min-w-0 border-t border-border pt-4" data-rota-v4-da-entrada="">
      <CampoDeFormulario rotulo="Rota V4 (nova entrada)" ajuda="Interno: grava versão, origem, rota, vigência e a identidade (empresa + necessidade). Não muda campanha, produto, preço nem fila.">
        <select value={valor} onChange={(e) => aoMudarRota(e.target.value)} className={campo} data-seletor-rota-v4="">
          <option value="">Sem rota (como antes)</option>
          {OFERTAS_V4.map((o) => (
            <optgroup key={o.id} label={o.nome}>
              {o.angulos.map((a) => (
                <option key={a.id} value={`${o.id}.${a.id}`}>
                  {o.nome} · {a.rotulo}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </CampoDeFormulario>
      {rota && (
        <div className="mt-3">
          <CampoDeFormulario rotulo="Necessidade do cliente (obrigatória)" ajuda="O problema dele, em texto. Não é a oferta nem o ângulo. Com a empresa, identifica a oportunidade.">
            <input value={necessidade} onChange={(e) => aoMudarNecessidade(e.target.value)} className={campo} maxLength={160} data-necessidade-v4="" />
          </CampoDeFormulario>
        </div>
      )}
      {classe && classe.tipo === "retorno" && (
        <label className={juntar(texto.auxiliar, "mt-2 flex items-start")} data-retorno-v4={classe.lead.id}>
          <input type="checkbox" className="mr-2 mt-0.5" checked={!!chaveDoRetorno && confirmacao === chaveDoRetorno} onChange={(e) => aoConfirmar(e.target.checked ? chaveDoRetorno : "")} data-confirmar-retorno-v4="" />
          <span>
            Mesma empresa e necessidade de um negócio existente: <b>{classe.lead.name || "sem nome"}</b> · {classe.lead.company || "sem empresa"} · etapa {classe.lead.stage || "?"}
            {classe.lead.archived_at ? " · arquivado" : ""} · id {classe.lead.id}. Confirmo que é este negócio: registrar o retorno nele (sem criar outro; origem, dono, etapa e arquivamento ficam como estão).
          </span>
        </label>
      )}
      {classe && classe.tipo === "revisao" && (
        <p className={juntar(texto.auxiliar, "mt-2 text-warning")} data-revisao-v4={classe.motivo}>
          {MENSAGEM_DA_REVISAO_V4[classe.motivo](classe.leads.length)}
        </p>
      )}
      {rota && (
        <p className={juntar(texto.auxiliar, "mt-2")} data-regra-pagamento-v4="">
          {REGRA_DE_PAGAMENTO_V4}
        </p>
      )}
    </div>
  );
}

/* ───────────────────────────── Editor de lead ───────────────────────────── */

type ParteDoLead = "contato" | "negocio" | "qualificacao" | "notas" | "andamento" | "conversa" | "agente" | "historia";

/** As abas do editor de lead; andamento e história só existem com o lead salvo. */
const PARTES_DO_LEAD: Array<{ valor: ParteDoLead; rotulo: string; icone: ReactNode; soComLead?: boolean }> = [
  { valor: "contato", rotulo: "Contato e empresa", icone: <Contact className="h-4 w-4" /> },
  { valor: "negocio", rotulo: "Negócio", icone: <Handshake className="h-4 w-4" /> },
  { valor: "qualificacao", rotulo: "Qualificação", icone: <ListChecks className="h-4 w-4" /> },
  { valor: "notas", rotulo: "Notas", icone: <StickyNote className="h-4 w-4" /> },
  { valor: "andamento", rotulo: "Proposta, etapa e atividades", icone: <Route className="h-4 w-4" />, soComLead: true },
  { valor: "conversa", rotulo: "Conversa", icone: <MessageCircle className="h-4 w-4" />, soComLead: true },
  { valor: "agente", rotulo: "Agente", icone: <Bot className="h-4 w-4" />, soComLead: true },
  { valor: "historia", rotulo: "História", icone: <History className="h-4 w-4" />, soComLead: true },
];

type FormDoLead = {
  name: string;
  company: string;
  email: string;
  whatsapp: string;
  origin: string;
  campaign_id: string;
  /** 30/11/2026: a campanha de anúncio (Meta) que trouxe o lead. */
  ads_campaign_id: string;
  monthly_value: string;
  one_off_value: string;
  expected_close_date: string;
  owner_id: string;
  campos: Record<string, unknown>;
  notes: string;
  classe: string;
  qualificacao: Record<string, string>;
  org: Record<CampoDaEmpresa, string>;
  /** 14/12/2026: rota V4 da NOVA entrada (só Comercial da agência). Vira marcador interno; não vai ao cliente. */
  rota_v4?: string;
  /** Texto explícito da necessidade do cliente (não é a oferta). Vira chave normalizada. */
  rota_v4_necessidade?: string;
  /** Confirmação do retorno: `<lead>|<empresa>|<necessidade>`. Some ao mudar empresa, necessidade ou rota. */
  rota_v4_retorno?: string;
};

export function EditorDeLead({
  lead,
  campanhas,
  equipe,
  empresas,
  atividades,
  eventos,
  clientes = [],
  leads = [],
  onFechar,
  onSalvo,
}: {
  lead: Lead | null;
  /** Os negócios já carregados: para reconhecer o retorno (mesma empresa + necessidade) na rota V4. */
  leads?: Lead[];
  campanhas: Campanha[];
  equipe: Array<{ id: string; nome: string }>;
  empresas: Empresa[];
  atividades: Atividade[];
  eventos: EventoDoLead[];
  /** Os clientes do painel, para ligar o lead ganho ao cadastro (o mesmo seletor do quadro). */
  clientes?: Array<{ id: string; nome: string }>;
  onFechar: () => void;
  onSalvo: () => Promise<unknown>;
}) {
  const empresaDoLead = lead?.organization_id ? empresas.find((e) => e.id === lead.organization_id) ?? null : null;
  const { data: campanhasDeAnuncio = [] } = useQuery({ queryKey: ["crm-campanhas-de-anuncio"], queryFn: lerCampanhasDeAnuncio, staleTime: 300_000 });
  // 30/11/2026: o anúncio que leva ao WhatsApp de quem está criando o lead (a campanha já sai certa).
  const { data: meuAnuncio = [] } = useQuery({ queryKey: ["crm-meu-anuncio"], queryFn: lerMeuAnuncio, staleTime: 300_000, enabled: naConta() });
  const anuncioDaVez = meuAnuncio[0] || null;
  const formDoBanco = (): FormDoLead => ({
    name: lead?.name || "",
    company: lead?.company || "",
    email: lead?.email || "",
    whatsapp: lead?.whatsapp || "",
    origin: lead?.origin || "manual",
    campaign_id: lead?.campaign_id || "",
    ads_campaign_id: lead?.ads_campaign_id || "",
    monthly_value: String(lead?.monthly_value || ""),
    one_off_value: String(lead?.one_off_value || ""),
    expected_close_date: lead?.expected_close_date || "",
    owner_id: lead?.owner_id || (naConta() && !lead ? donoPadraoNaConta() : ""),
    campos: ((lead as { campos?: Record<string, unknown> | null } | null)?.campos || {}) as Record<string, unknown>,
    notes: lead?.notes || "",
    classe: lead?.classe || "",
    qualificacao: { ...(lead?.qualificacao || {}) } as Record<string, string>,
    org: Object.fromEntries(
      CAMPOS_DA_EMPRESA.map((campo) => [campo.id, String((empresaDoLead as unknown as Record<string, unknown> | null)?.[campo.id] ?? "")]),
    ) as Record<CampoDaEmpresa, string>,
  });
  // Lead NOVO: o que foi digitado e não criado volta ao reabrir (rascunho no
  // navegador). Lead que já existe não usa rascunho: fechar já salva, e um
  // rascunho velho por cima do banco apagaria o que o agente/MCP gravou.
  const [rascunhoNovo, setRascunhoNovo, esquecerRascunhoNovo] = useEstadoDoComercial<FormDoLead | null>("rascunho:lead:novo", null, {
    validar: (v) => !!v && typeof v === "object",
    esperaMs: 300,
  });
  const [form, setFormNaTela] = useState<FormDoLead>(() => {
    const base = formDoBanco();
    if (lead || !rascunhoNovo) return base;
    return {
      ...base,
      ...rascunhoNovo,
      // Confirmação de retorno nunca volta do rascunho: é da sessão em que foi dada.
      rota_v4_retorno: "",
      qualificacao: { ...base.qualificacao, ...(rascunhoNovo.qualificacao || {}) },
      org: { ...base.org, ...(rascunhoNovo.org || {}) },
    };
  });
  const setForm = (novo: FormDoLead) => {
    // Mudou empresa, necessidade ou rota: a confirmação de retorno dada antes deixa de valer.
    const mudouIdentidade = novo.company !== form.company || (novo.rota_v4_necessidade || "") !== (form.rota_v4_necessidade || "") || (novo.rota_v4 || "") !== (form.rota_v4 || "");
    const final = mudouIdentidade && novo.rota_v4_retorno ? { ...novo, rota_v4_retorno: "" } : novo;
    setFormNaTela(final);
    if (!lead) setRascunhoNovo({ ...final, rota_v4_retorno: "" });
  };
  const veioDoAnuncio = (ORIGENS_PAGAS as readonly string[]).indexOf(form.origin) >= 0;
  const [apagando, setApagando] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [nota, setNota, esquecerNota] = useEstadoDoComercial(`rascunho:nota:${lead?.id || "novo"}`, "", { validar: ehTexto });
  const [motivo, setMotivo] = useEstadoDoComercial(`rascunho:motivo:${lead?.id || "novo"}`, "", { validar: ehTexto });
  // Cliente do painel para o "Ganho" pela janela. Sem isto o ganho daqui gravava won_client_id nulo:
  // a ponte com o Financeiro e o "Gerar proposta" ficavam sem cliente (o quadro já perguntava).
  const [janelaDoGanho, setJanelaDoGanho] = useState(false);
  // 05/11/2026: entrada parcelada e início da mensalidade, ao fechar e para corrigir um ganho que já existe.
  const mesDoFechamento = mesDoGanho(lead || { stage: "novo", closed_at: null }, diaEmSaoPaulo(new Date().toISOString()) || new Date().toISOString().slice(0, 10));
  const [comoFoi, setComoFoi] = useState(() => estadoDoGanho({ one_off_value: Number(lead?.one_off_value) || 0, entrada_recebida: lead?.entrada_recebida, entrada_parcelas: lead?.entrada_parcelas, mensalidade_inicio: lead?.mensalidade_inicio }, mesDoFechamento));
  const [corrigindoGanho, setCorrigindoGanho] = useState(false);
  const valoresDoFormulario = { one_off_value: Number(form.one_off_value) || 0, monthly_value: Number(form.monthly_value) || 0 };
  const corrigirGanho = async () => {
    if (!lead) return;
    const fechado = fechamentoDoEstado(valoresDoFormulario, comoFoi, mesDoFechamento);
    if (ganhoRecusado(fechado)) return void toast.error(fechado.erro);
    setCorrigindoGanho(true);
    const id = await salvarLead({ id: lead.id, name: lead.name, ...fechado });
    setCorrigindoGanho(false);
    if (!id) return void toast.error(`Não foi possível salvar.${ultimoErroDoComercial() ? ` ${ultimoErroDoComercial()}` : ""}`);
    await onSalvo();
    toast.success("Ganho atualizado.");
  };
  // O que estava no banco quando o editor abriu: e contra isto que se sabe se
  // ha edicao por salvar (a barra de salvar avisa, e fechar nao perde nada).
  const [formInicial] = useState(() => JSON.stringify(formDoBanco()));
  const sujo = JSON.stringify(form) !== formInicial;

  const { data: historico = [] } = useQuery({
    queryKey: ["comercial-historico", lead?.id],
    queryFn: () => historicoDoLead(lead!.id),
    enabled: Boolean(lead?.id),
  });

  // Um clique por vez: o segundo clique (ou Enter) durante a gravação não cria nem registra de novo.
  const gravandoAgora = useRef(false);
  const salvar = async (opcoes?: { manterAberto?: boolean }) => {
    if (gravandoAgora.current) return false;
    gravandoAgora.current = true;
    try {
      return await salvarUmaVez(opcoes);
    } finally {
      gravandoAgora.current = false;
    }
  };
  const salvarUmaVez = async (opcoes?: { manterAberto?: boolean }) => {
    if (form.name.trim().length < 2) {
      toast.error("O lead precisa de um nome.");
      return false;
    }
    // 14/12/2026: rota V4 só na NOVA entrada do Comercial da agência. Não mexe em campaign_id,
    // produto_slug, valores, dono nem fila: só acrescenta marcador e identidade na qualificação.
    const rotaDaEntrada = !lead && !naConta() && form.rota_v4 ? rotaV4(form.rota_v4) : null;
    let qualificacaoParaGravar = form.qualificacao;
    if (rotaDaEntrada) {
      const marcador = montarMarcadorV4(rotaDaEntrada.id, form.origin);
      if (!marcador) return false;
      // Confere de novo no banco (inclusive arquivados/fechados) antes de decidir.
      setSalvando(true);
      const doBanco = await buscarCandidatosV4(empresaNormalizada(form.company));
      setSalvando(false);
      if (doBanco === null) {
        toast.error(`Não foi possível conferir os negócios desta empresa; nada foi gravado.${ultimoErroDoComercial() ? ` ${ultimoErroDoComercial()}` : ""}`);
        return false;
      }
      const classe = classificarEntradaV4({ company: form.company, necessidade: form.rota_v4_necessidade, rota: rotaDaEntrada.id }, [...leads, ...doBanco]);
      if (classe.tipo === "revisao") {
        toast.error(MENSAGEM_DA_REVISAO_V4[classe.motivo](classe.leads.length));
        return false;
      }
      if (classe.tipo === "retorno") {
        if (form.rota_v4_retorno !== chaveDaConfirmacaoV4(classe.lead.id, classe.empresa, classe.necessidade)) {
          toast.error("Mesma empresa e necessidade de um negócio existente. Confirme abaixo da rota que é esse negócio para registrar o retorno; nada foi criado.");
          return false;
        }
        setSalvando(true);
        const ok = await registrarRetornoV4(classe.lead.id, marcador, { empresa: classe.empresa, necessidade: classe.necessidade });
        if (ok) await anotarNoLead(classe.lead.id, `Retorno pela rota ${rotaDaEntrada.rotulo}, confirmado pelo operador. Origem e oportunidade preservadas.`);
        setSalvando(false);
        if (!ok) {
          setForm({ ...form, rota_v4_retorno: "" });
          toast.error(`Não foi possível registrar o retorno.${ultimoErroDoComercial() ? ` ${ultimoErroDoComercial()}` : ""}`);
          return false;
        }
        esquecerRascunhoNovo();
        await onSalvo();
        toast.success(`Retorno de ${classe.lead.company || classe.lead.name}: registrado no negócio que já existe, sem duplicar.`);
        if (!opcoes?.manterAberto) onFechar();
        return true;
      }
      qualificacaoParaGravar = qualificacaoComRotaV4(form.qualificacao, marcador, { empresa: classe.empresa, necessidade: classe.necessidade });
    }
    setSalvando(true);
    const id = await salvarLead({
      id: lead?.id,
      name: form.name,
      company: form.company,
      email: form.email,
      whatsapp: form.whatsapp,
      origin: form.origin,
      campaign_id: form.campaign_id || null,
      ads_campaign_id: form.ads_campaign_id || null,
      // A etapa só vai na criação. Na edição, a etapa da hora em que a janela
      // abriu desfazia o movimento feito no meio-tempo (Mercúrio, outra
      // pessoa), até tirando o lead de "ganho". Mudar de etapa é com moverLead.
      ...(lead ? {} : { stage: "novo" }),
      monthly_value: Number(form.monthly_value) || 0,
      one_off_value: Number(form.one_off_value) || 0,
      expected_close_date: form.expected_close_date || null,
      owner_id: form.owner_id || null,
      ...(naConta() ? { campos: form.campos } : {}),
      notes: form.notes,
      classe: form.classe || null,
      qualificacao: qualificacaoParaGravar,
    } as never);
    setSalvando(false);
    if (!id) {
      toast.error(`Não foi possível salvar o lead.${ultimoErroDoComercial() ? ` ${ultimoErroDoComercial()}` : ""}`);
      return false;
    }
    // A ficha da empresa ja existe a esta altura (o banco a cria ao gravar o
    // lead). Vai para ela so o campo que mudou.
    const inicialDaEmpresa = (JSON.parse(formInicial) as typeof form).org;
    const mudouNaEmpresa = Object.fromEntries(
      Object.entries(form.org).filter(([campo, valor]) => valor !== inicialDaEmpresa[campo as CampoDaEmpresa]),
    ) as Partial<Record<CampoDaEmpresa, string>>;
    if (Object.keys(mudouNaEmpresa).length > 0 && !(await salvarDadosDaEmpresaDoLead(id, mudouNaEmpresa))) {
      toast.error(`O lead foi salvo, mas os dados da empresa não.${ultimoErroDoComercial() ? ` ${ultimoErroDoComercial()}` : ""}`);
    }
    if (!lead) esquecerRascunhoNovo();
    await onSalvo();
    toast.success(lead ? "Alterações salvas." : "Lead criado.");
    if (!opcoes?.manterAberto) onFechar();
    return true;
  };

  // Fechar com edicao pendente salva sozinho: a pessoa editava, fechava no X
  // e a edicao sumia sem aviso (o botao de salvar ficava no meio da janela).
  const fechar = async () => {
    if (lead && sujo && !salvando) {
      const ok = await salvar();
      if (!ok) return;
      return;
    }
    onFechar();
  };

  const mover = async (para: EstagioId) => {
    if (!lead) return;
    if (para === "perdido" && motivo.trim().length < 3) {
      toast.error("Diga em uma linha por que foi perdido. É o que ensina o próximo.");
      return;
    }
    // Edição pendente vai antes: mover fechava a janela e a edição sumia.
    // Salva mantendo a janela aberta; se não salvar, não move.
    if (sujo) {
      if (salvando) return;
      const salvou = await salvar({ manterAberto: true });
      if (!salvou) return;
    }
    // O ganho pede o cadastro: a mesma janela do quadro. No CRM da empresa
    // não há cadastro da casa: o ganho é só a etapa, com os valores do negócio.
    if (para === "ganho" && !naConta()) return void setJanelaDoGanho(true);
    if (await moverLead({ lead, paraEstagio: para, motivo })) {
      setMotivo("");
      await onSalvo();
      toast.success(`Movido para ${rotuloDoEstagio(para)}.`);
      onFechar();
    } else toast.error(`Não foi possível mover.${ultimoErroDoComercial() ? ` ${ultimoErroDoComercial()}` : ""}`);
  };

  const temDadosDaEmpresa = Object.values(form.org).some(Boolean);
  /**
   * 16/10/2026 (dono): as partes do lead em abas de ícone, uma por vez, no
   * lugar da janela comprida com tudo empilhado. O formulário é um só: trocar
   * de aba não perde nada, e salvar continua mandando só o que mudou.
   */
  const [parte, setParte] = useState<ParteDoLead>("contato");
  // No CRM da empresa não existe o agente da casa.
  const partes = PARTES_DO_LEAD.filter((p) => (lead || !p.soComLead) && !(naConta() && p.valor === "agente"));

  return (
    <Dialog open onOpenChange={(aberto) => { if (!aberto) void fechar(); }}>
      {/* Sem espaço embaixo: a barra de salvar gruda rente ao pé da janela. */}
      <DialogContent className="max-h-[92vh] w-[calc(100vw-1.5rem)] max-w-4xl overflow-y-auto pb-0">
        <DialogHeader>
          <DialogTitle className="truncate pr-6 text-[15px]">{lead ? lead.name : "Novo lead"}</DialogTitle>
          {lead && <p className={texto.auxiliar}>{rotuloDoEstagio(lead.stage)}{lead.company ? ` · ${lead.company}` : ""}</p>}
          {lead && <ResumoNoTopoDoLead lead={lead} atividades={atividades} eventos={eventos} />}
          {/* De qual anúncio veio (origem do clique gravada pelo formulário do site). */}
          {lead && !naConta() && <OrigemDoLead lead={lead} />}
          {lead && !naConta() && lead.stage === "ganho" && !lead.won_client_id && (
            <div className="mt-2 flex min-w-0 flex-wrap items-center justify-between rounded-md border border-warning/40 bg-warning/10 px-3 py-2" data-ganho-sem-cadastro="">
              <p className={juntar(texto.corpo, "mr-3 min-w-0")}>Ganho sem cadastro: o cliente não está em Clientes nem no Financeiro.</p>
              <button type="button" onClick={() => setJanelaDoGanho(true)} className={botao.primario}>Cadastrar cliente</button>
            </div>
          )}
          {/* 25/10/2026: a campanha da Meta ligada sem link de anúncio (ligada pelo agente ou pela campanha). */}
          {lead && lead.ads_campaign_id && !lead.origem_clique && <CampanhaDaMetaDoLead campaignId={lead.ads_campaign_id} />}
        </DialogHeader>
        <Etapas
          soIcone
          rotulo="Partes do lead"
          itens={partes.map((p) => ({ valor: p.valor, rotulo: p.rotulo, icone: p.icone }))}
          valor={parte}
          onEscolher={(v) => setParte(v as ParteDoLead)}
          className="-mt-1 min-w-0 border-b border-border pb-1"
        />

        <div className="min-w-0 space-y-5">
          {parte === "contato" && (
          <>
          <GrupoDeCampos>
            <CampoDeFormulario rotulo="Nome" obrigatorio>
              <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={campo} />
            </CampoDeFormulario>
            <CampoDeFormulario rotulo="Empresa" ajuda="A ficha da empresa nasce sozinha no banco quando este campo está preenchido.">
              <input value={form.company} onChange={(e) => setForm({ ...form, company: e.target.value })} className={campo} />
            </CampoDeFormulario>
            <CampoDeFormulario rotulo="E-mail">
              <input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className={campo} />
            </CampoDeFormulario>
            <CampoDeFormulario rotulo="WhatsApp">
              <input value={form.whatsapp} onChange={(e) => setForm({ ...form, whatsapp: e.target.value })} className={campo} />
            </CampoDeFormulario>
          </GrupoDeCampos>
          {/* 30/11/2026: um toque diz que o lead veio do anúncio e já marca a campanha do vendedor. */}
          {naConta() && (
            <div className="flex min-w-0 flex-wrap items-center [&>*]:mb-2 [&>*]:mr-2" data-veio-do-anuncio="">
              <span className={juntar(texto.auxiliar, "w-full sm:w-auto")}>De onde veio?</span>
              <button
                type="button"
                aria-pressed={veioDoAnuncio}
                onClick={() => setForm({ ...form, origin: "trafego_pago", ads_campaign_id: form.ads_campaign_id || (anuncioDaVez ? anuncioDaVez.campaign_id : "") })}
                className={juntar(veioDoAnuncio ? botao.primario : botao.secundario, "h-9")}
                title={anuncioDaVez ? `Marca a campanha ${anuncioDaVez.campanha}` : "Marca como tráfego pago"}
              >
                <Megaphone className="mr-1.5 h-4 w-4" aria-hidden="true" />
                Veio do anúncio
              </button>
              <button
                type="button"
                aria-pressed={!veioDoAnuncio}
                onClick={() => setForm({ ...form, origin: veioDoAnuncio ? "manual" : form.origin, ads_campaign_id: "" })}
                className={juntar(!veioDoAnuncio ? botao.primario : botao.secundario, "h-9")}
              >
                Não veio de anúncio
              </button>
              {veioDoAnuncio && (form.ads_campaign_id ? (
                <span className={juntar(texto.auxiliar, "min-w-0 truncate")}>
                  Campanha: {campanhasDeAnuncio.find((c) => c.campaign_id === form.ads_campaign_id)?.nome || meuAnuncio.find((c) => c.campaign_id === form.ads_campaign_id)?.campanha || form.ads_campaign_id} (muda em Negócio)
                </span>
              ) : (
                <span className={juntar(texto.auxiliar, "text-warning")}>Escolha a campanha em Negócio</span>
              ))}
            </div>
          )}

          {/* 14/12/2026: rota V4 da nova entrada (Comercial da agência). Interno: vai como marcador
              na qualificação, com versão, origem e vigência; não muda campanha, produto, preço nem fila. */}
          {!naConta() && !lead && (
            <RotaV4DaEntrada
              valor={form.rota_v4 || ""}
              necessidade={form.rota_v4_necessidade || ""}
              confirmacao={form.rota_v4_retorno || ""}
              empresa={form.company}
              leads={leads}
              aoMudarRota={(rota_v4) => setForm({ ...form, rota_v4 })}
              aoMudarNecessidade={(rota_v4_necessidade) => setForm({ ...form, rota_v4_necessidade })}
              aoConfirmar={(rota_v4_retorno) => setForm({ ...form, rota_v4_retorno })}
            />
          )}

          {/* A ficha da empresa nasce sozinha quando "Empresa" esta preenchida;
              aqui se completa o contexto dela sem sair do lead. Campo proprio
              e o que deixa achar depois; "Notas" vira deposito. */}
          {form.company.trim().length > 1 && (
            <details className="group min-w-0 border-t border-border pt-4" open={temDadosDaEmpresa}>
              <summary className={juntar("flex cursor-pointer list-none items-center rounded-sm", foco)}>
                <ChevronRight className="mr-1 h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-90" aria-hidden="true" />
                <span className={juntar(texto.tituloSecao, "min-w-0 truncate text-[14px]")}>
                  Dados da empresa · <span className="font-normal text-muted-foreground">{empresaDoLead ? "ficha ligada" : "a ficha é criada ao salvar"}</span>
                </span>
              </summary>
              <GrupoDeCampos className="mt-3">
                {CAMPOS_DA_EMPRESA.map((campoDaEmpresa) => (
                  <CampoDeFormulario key={campoDaEmpresa.id} rotulo={campoDaEmpresa.label}>
                    <input
                      value={form.org[campoDaEmpresa.id] || ""}
                      onChange={(e) => setForm({ ...form, org: { ...form.org, [campoDaEmpresa.id]: e.target.value } })}
                      placeholder={campoDaEmpresa.dica}
                      className={campo}
                    />
                  </CampoDeFormulario>
                ))}
              </GrupoDeCampos>
            </details>
          )}
          </>
          )}

          {parte === "negocio" && (
          <GrupoDeCampos titulo="Negócio">
            {/* A classe é a primeira pergunta: com quem estamos falando. O
                vazio é "não confirmado" de propósito, nunca preenchido por
                padrão: classe chutada mente melhor que campo em branco. */}
            {!naConta() && (
            <CampoDeFormulario rotulo="Classe da oportunidade">
              <select
                value={form.classe || "nao_confirmado"}
                onChange={(e) => setForm({ ...form, classe: e.target.value === "nao_confirmado" ? "" : e.target.value })}
                className={campo}
              >
                <option value="nao_confirmado">não confirmado</option>
                {CLASSES_DO_LEAD.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </CampoDeFormulario>
            )}
            {/* Dono e data prevista: sem o primeiro, dois ligam para o mesmo
                lead ou nenhum liga; sem o segundo, não existe previsão, só
                a soma do funil inteiro, inclusive o que fecha ano que vem. */}
            <CampoDeFormulario rotulo={naConta() ? "Responsável" : "Dono"} ajuda={naConta() && soPegaParaSi() ? "Quem repassa para outra pessoa é o gerente." : undefined}>
              <select
                value={form.owner_id || "ninguem"}
                onChange={(e) => setForm({ ...form, owner_id: e.target.value === "ninguem" ? "" : e.target.value })}
                className={campo}
              >
                <option value="ninguem">{naConta() ? "Sem responsável" : "Sem dono"}</option>
                {equipe.filter((pessoa) => !soPegaParaSi() || pessoa.id === donoPadraoNaConta() || pessoa.id === form.owner_id).map((pessoa) => (
                  <option key={pessoa.id} value={pessoa.id}>
                    {pessoa.nome}
                  </option>
                ))}
              </select>
            </CampoDeFormulario>
            {/* Separados porque é assim que a casa vende: somar os dois faria
                a meta de mensalidade nova mentir sempre que houvesse projeto. */}
            <CampoDeFormulario rotulo={naConta() ? `${rotulosDeValorNaConta().mensal} (R$)` : "Mensalidade (R$)"}>
              <input type="number" min="0" step="50" value={form.monthly_value} onChange={(e) => setForm({ ...form, monthly_value: e.target.value })} className={campo} />
            </CampoDeFormulario>
            <CampoDeFormulario rotulo={naConta() ? `${rotulosDeValorNaConta().avulso} (R$)` : "Entrada / projeto (R$)"}>
              <input type="number" min="0" step="50" value={form.one_off_value} onChange={(e) => setForm({ ...form, one_off_value: e.target.value })} className={campo} />
            </CampoDeFormulario>
            <CampoDeFormulario rotulo="Previsão de fechamento">
              <input type="date" value={form.expected_close_date} onChange={(e) => setForm({ ...form, expected_close_date: e.target.value })} className={campo} />
            </CampoDeFormulario>
            <CampoDeFormulario rotulo="Origem">
              <select
                value={form.origin}
                onChange={(e) => setForm({ ...form, origin: e.target.value, ...((ORIGENS_PAGAS as readonly string[]).indexOf(e.target.value) < 0 ? { ads_campaign_id: "" } : {}) })}
                className={campo}
              >
                {(ORIGENS as readonly string[]).concat((ORIGENS as readonly string[]).indexOf(form.origin) < 0 ? [form.origin] : []).map((o) => (
                  <option key={o} value={o}>
                    {rotuloDaOrigem(o)}
                  </option>
                ))}
              </select>
            </CampoDeFormulario>
            {/* 30/11/2026: veio de anúncio? Qual campanha (as da gestão de tráfego da Aceleriq). */}
            {(ORIGENS_PAGAS as readonly string[]).indexOf(form.origin) >= 0 && campanhasDeAnuncio.length > 0 && (
              <CampoDeFormulario rotulo="Campanha do anúncio" largo>
                <select value={form.ads_campaign_id} onChange={(e) => setForm({ ...form, ads_campaign_id: e.target.value })} className={campo} data-campanha-do-anuncio="">
                  <option value="">Não sei qual</option>
                  {campanhasDeAnuncio.concat(form.ads_campaign_id && !campanhasDeAnuncio.some((c) => c.campaign_id === form.ads_campaign_id) ? [{ campaign_id: form.ads_campaign_id, nome: form.ads_campaign_id, situacao: null }] : []).map((c) => (
                    <option key={c.campaign_id} value={c.campaign_id}>
                      {c.nome}{c.situacao === "ACTIVE" ? " (no ar)" : ""}
                    </option>
                  ))}
                </select>
              </CampoDeFormulario>
            )}
            <CampoDeFormulario rotulo="Campanha" largo>
              <select
                value={form.campaign_id || "nenhuma"}
                onChange={(e) => setForm({ ...form, campaign_id: e.target.value === "nenhuma" ? "" : e.target.value })}
                className={campo}
              >
                <option value="nenhuma">Nenhuma</option>
                {campanhas.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </CampoDeFormulario>
          </GrupoDeCampos>
          )}

          {parte === "qualificacao" && (
          <GrupoDeCampos titulo="Qualificação" descricao="vazio significa não confirmado">
            {CAMPOS_DE_QUALIFICACAO.map((campoDeQualificacao) => (
              <CampoDeFormulario key={campoDeQualificacao.id} rotulo={campoDeQualificacao.label}>
                {/* Area de texto: qualificacao boa e frase inteira, nao palavra. */}
                <textarea
                  value={form.qualificacao[campoDeQualificacao.id] || ""}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      qualificacao: {
                        ...form.qualificacao,
                        [campoDeQualificacao.id]: e.target.value,
                      },
                    })
                  }
                  placeholder={campoDeQualificacao.dica}
                  rows={2}
                  className={juntar(campoTexto, "min-h-[60px] resize-y")}
                />
              </CampoDeFormulario>
            ))}
          </GrupoDeCampos>
          )}
          {parte === "negocio" && naConta() && <CamposDoNegocio valores={form.campos} aoMudar={(campos) => setForm({ ...form, campos })} />}

          {parte === "notas" && (
          <GrupoDeCampos colunas={1}>
            <CampoDeFormulario rotulo="Notas">
              <textarea
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                rows={5}
                placeholder="O que não coube nos campos acima: histórico, observações, rascunho de abordagem"
                className={juntar(campoTexto, "resize-y")}
              />
            </CampoDeFormulario>
          </GrupoDeCampos>
          )}

          {lead && parte === "andamento" && (
            <>
              {/* Frente PRO: a proposta deste lead na Mesa Proposta (com o cliente quando o lead já tem ficha). */}
              {!naConta() && (
              <section className="flex min-w-0 items-center justify-between" aria-label="Proposta">
                <h3 className={juntar(texto.tituloSecao, "min-w-0 truncate")}>Proposta</h3>
                <Link
                  to={`/mesa-proposta?lead=${encodeURIComponent(lead.id)}${lead.won_client_id ? `&client=${encodeURIComponent(lead.won_client_id)}` : ""}&etapa=contexto`}
                  className={botao.secundario}
                >
                  Gerar proposta
                </Link>
              </section>
              )}
              <section className={juntar(!naConta() && "border-t border-border pt-4")} aria-label="Mover de etapa">
                <h3 className={juntar(texto.tituloSecao, "mb-2")}>Mover para</h3>
                <div className="-m-1 flex flex-wrap [&>*]:m-1">
                  {ESTAGIOS.filter((e) => e.id !== lead.stage).map((estagio) => (
                    <button
                      key={estagio.id}
                      type="button"
                      onClick={() => void mover(estagio.id as EstagioId)}
                      title={estagio.ajuda}
                      className={juntar(
                        "toque-compacto inline-flex h-8 items-center rounded-full border px-3 text-[13px] font-medium transition-colors",
                        foco,
                        estagio.id === "ganho"
                          ? "border-success/40 text-success hover:bg-success/10"
                          : estagio.id === "perdido"
                            ? "border-destructive/40 text-destructive hover:bg-destructive/10"
                            : "border-border text-muted-foreground hover:bg-muted hover:text-foreground",
                      )}
                    >
                      <ArrowRight className="mr-1 h-3 w-3" aria-hidden="true" />
                      {rotuloDoEstagio(estagio.id)}
                    </button>
                  ))}
                </div>
                {/* Motivo da perda é o único campo que ensina o próximo lead. */}
                <input
                  value={motivo}
                  onChange={(e) => setMotivo(e.target.value)}
                  placeholder="Motivo (obrigatório para marcar como perdido)"
                  aria-label="Motivo da perda"
                  className={juntar(campo, "mt-2")}
                />
                {lead.stage === "ganho" && lead.won_client_id && (valoresDoFormulario.one_off_value > 0 || valoresDoFormulario.monthly_value > 0) && (
                  <div className="mt-3 min-w-0" data-como-foi-o-ganho="">
                    <h3 className={juntar(texto.tituloSecao, "mb-2")}>Como foi o ganho</h3>
                    <CamposDoGanho entrada={valoresDoFormulario.one_off_value} mensalidade={valoresDoFormulario.monthly_value} mes={mesDoFechamento} estado={comoFoi} onMudar={setComoFoi} />
                    <p className={juntar(texto.auxiliar, "mt-2")}>Corrige os números do CRM. Cobrança já lançada se ajusta no Financeiro.</p>
                    <button type="button" onClick={() => void corrigirGanho()} disabled={corrigindoGanho} className={juntar(botao.secundario, "mt-2")}>
                      {corrigindoGanho ? "Salvando..." : "Salvar como foi o ganho"}
                    </button>
                  </div>
                )}
              </section>

              <AtividadesDoLead
                leadId={lead.id}
                donoPadrao={lead.owner_id}
                onMudou={() => void onSalvo()}
              />
            </>
          )}

          {lead && parte === "conversa" && <ConversaDoLead leadId={lead.id} nomeDoLead={lead.name} />}

          {lead && parte === "agente" && <AgenteDoLead lead={lead} aoMudar={onSalvo} />}

          {lead && parte === "historia" && (
            <>
              <section aria-label="História do lead">
                <h3 className={juntar(texto.tituloSecao, "mb-2")}>História</h3>
                <form
                  className="flex min-w-0 items-center"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (await anotarNoLead(lead.id, nota)) {
                      esquecerNota();
                      toast.success("Anotado.");
                    } else toast.error("Escreva um pouco mais.");
                  }}
                >
                  <input
                    value={nota}
                    onChange={(e) => setNota(e.target.value)}
                    placeholder="Registrar uma conversa…"
                    aria-label="Registrar uma conversa"
                    className={juntar(campo, "mr-2")}
                  />
                  <button type="submit" className={botao.secundario}>
                    Anotar
                  </button>
                </form>
                {historico.length === 0 ? (
                  <p className={juntar(texto.auxiliar, "mt-2")}>Nada registrado ainda.</p>
                ) : (
                  <ul className="mt-2">
                    {historico.map((evento) => (
                      <li key={evento.id} className={juntar(texto.corpo, "py-2 text-muted-foreground")}>
                        <span className="font-medium text-foreground">
                          {evento.kind === "stage"
                            ? `${rotuloDoEstagio(evento.from_stage || "")} → ${rotuloDoEstagio(evento.to_stage || "")}`
                            : evento.kind === "agente"
                              ? "Agente"
                              : "Nota"}
                        </span>
                        {evento.note ? ` · ${evento.note}` : ""}
                        <span className="ml-1.5 text-[12px] tabular-nums opacity-70">
                          {new Date(evento.created_at).toLocaleDateString("pt-BR")}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </>
          )}

          {/* Barra de salvar grudada no pe da janela: aparece em qualquer ponto
              da rolagem e diz quando ha edicao por salvar. Apagar, arquivar e
              perder (em "Mover para") são três coisas diferentes. */}
          <div className="sticky bottom-0 z-10 -mx-6 flex min-w-0 flex-wrap items-center border-t border-border bg-background/95 px-6 py-3 backdrop-blur [&>*]:my-0.5">
            {lead && (
              // Apagar pede dois toques: o primeiro arma, o segundo apaga. Some
              // com o lead, a agenda e a historia dele; a ficha da empresa fica.
              <button
                type="button"
                onClick={async () => {
                  if (!apagando) { setApagando(true); return; }
                  if (await apagarLead(lead.id)) {
                    await onSalvo();
                    toast.success("Lead apagado.");
                    onFechar();
                  } else {
                    setApagando(false);
                    toast.error(`Não foi possível apagar.${ultimoErroDoComercial() ? ` ${ultimoErroDoComercial()}` : ""}`);
                  }
                }}
                onBlur={() => setApagando(false)}
                className={apagando ? juntar(botao.primario, "mr-2 bg-destructive text-destructive-foreground hover:bg-destructive/90") : juntar(botao.perigo, "mr-2")}
              >
                {apagando ? "Confirmar apagar" : "Apagar"}
              </button>
            )}
            {lead && (
              <button
                type="button"
                onClick={async () => {
                  if (await arquivarLead(lead.id)) {
                    await onSalvo();
                    toast.success("Lead arquivado.");
                    onFechar();
                  } else toast.error("Não foi possível arquivar.");
                }}
                className={botao.secundario}
              >
                Arquivar
              </button>
            )}
            {!lead && sujo && (
              <button
                type="button"
                onClick={() => {
                  esquecerRascunhoNovo();
                  setFormNaTela(formDoBanco());
                }}
                className={botao.discreto}
              >
                Limpar
              </button>
            )}
            <button
              type="button"
              onClick={() => void salvar()}
              disabled={salvando}
              className={juntar(botao.primario, "ml-auto")}
            >
              {salvando ? "Salvando…" : lead ? (sujo ? "Salvar alterações •" : "Salvar alterações") : "Criar lead"}
            </button>
          </div>
        </div>
      </DialogContent>
      {janelaDoGanho && lead && (
        <JanelaDoGanho
          lead={{ ...lead, ...valoresDoFormulario }}
          clientes={clientes}
          onCancelar={() => setJanelaDoGanho(false)}
          onConcluido={async () => {
            setJanelaDoGanho(false);
            await onSalvo();
            onFechar();
          }}
        />
      )}
    </Dialog>
  );
}

/** A campanha da Meta do lead, pelo nome (25/10/2026). */
function CampanhaDaMetaDoLead({ campaignId }: { campaignId: string }) {
  const { data: nome } = useQuery({ queryKey: ["comercial-campanha-da-meta", campaignId], queryFn: () => nomeDaCampanhaDaMeta(campaignId), staleTime: 300_000 });
  return (
    <p className={juntar(texto.auxiliar, "truncate")} data-campanha-da-meta={campaignId}>
      <Megaphone className="mr-1 inline h-3.5 w-3.5" aria-hidden="true" />
      Campanha da Meta: {nome || campaignId}
    </p>
  );
}

/**
 * O resumo rápido no topo da janela do lead: temperatura (com o porquê no
 * title), valor, chance, tempo na etapa e o próximo passo com o quando. O
 * mesmo cálculo do cartão do funil (resumoDaOportunidade e temperatura.ts).
 */
function ResumoNoTopoDoLead({ lead, atividades, eventos }: { lead: Lead; atividades: Atividade[]; eventos: EventoDoLead[] }) {
  const agoraIso = new Date().toISOString();
  const resumo = resumoDaOportunidade(lead, atividades, eventos, agoraIso);
  const temperatura = temperaturaDoLead(lead, atividades, eventos, agoraIso);
  return (
    <div className="-m-1 flex min-w-0 flex-wrap items-center text-[12px] tabular-nums text-muted-foreground [&>*]:m-1" aria-label="Resumo da oportunidade">
      <span className="min-w-0 text-[18px] font-semibold leading-6 tracking-[-0.02em] text-foreground">{resumo.valor}</span>
      <Termometro temperatura={temperatura} />
      <span className="inline-flex h-6 min-w-0 items-center rounded-full bg-muted px-2.5 font-medium text-foreground" title="Chance de fechar nesta etapa">{resumo.chance}% de chance</span>
      <span className="inline-flex h-6 min-w-0 items-center rounded-full bg-muted px-2.5">{resumo.tempoNaEtapa}</span>
      {resumo.proximoPasso ? (
        <span className={juntar("inline-flex h-6 min-w-0 max-w-full items-center rounded-full px-2.5", resumo.atrasado ? "bg-warning-soft font-medium text-warning" : "bg-accent-soft text-primary")} title={resumo.proximoPasso}>
          <span className="min-w-0 truncate">
            Próximo: {resumo.proximoPasso}
            {resumo.quando ? ` · ${resumo.quando}` : ""}
          </span>
        </span>
      ) : (
        <span className="min-w-0 italic text-muted-foreground/70">sem próximo passo</span>
      )}
    </div>
  );
}

function EditorDeCampanha({
  campanha,
  onFechar,
  onSalvo,
}: {
  campanha: Campanha | null;
  onFechar: () => void;
  onSalvo: () => Promise<unknown>;
}) {
  const base = {
    name: campanha?.name || "",
    channel: campanha?.channel || "meta",
    status: campanha?.status || "ativa",
    starts_on: campanha?.starts_on || "",
    ends_on: campanha?.ends_on || "",
    budget: String(campanha?.budget || ""),
    spent: String(campanha?.spent || ""),
    goal: campanha?.goal || "",
    meta_campaign_ids: (campanha?.meta_campaign_ids || []) as string[],
    mercurio_ativo: !!campanha?.mercurio_ativo,
  };
  // Campanha NOVA: o que foi digitado e não salvo volta ao reabrir.
  const [rascunhoNovo, setRascunhoNovo, esquecerRascunhoNovo] = useEstadoDoComercial<typeof base | null>("rascunho:campanha:nova", null, {
    validar: (v) => !!v && typeof v === "object",
    esperaMs: 300,
  });
  const [form, setFormNaTela] = useState(() => (!campanha && rascunhoNovo ? { ...base, ...rascunhoNovo } : base));
  const setForm = (novo: typeof base) => {
    setFormNaTela(novo);
    if (!campanha) setRascunhoNovo(novo);
  };
  const [salvando, setSalvando] = useState(false);

  const salvar = async () => {
    if (form.name.trim().length < 2) {
      toast.error("A campanha precisa de um nome.");
      return;
    }
    setSalvando(true);
    const ok = await salvarCampanha({
      id: campanha?.id,
      name: form.name,
      channel: form.channel,
      status: form.status,
      starts_on: form.starts_on || null,
      ends_on: form.ends_on || null,
      budget: Number(form.budget) || 0,
      spent: Number(form.spent) || 0,
      goal: form.goal,
      meta_campaign_ids: form.meta_campaign_ids || [],
      mercurio_ativo: !!form.mercurio_ativo,
    } as never);
    setSalvando(false);
    if (!ok) {
      toast.error("Não foi possível salvar.");
      return;
    }
    if (!campanha) esquecerRascunhoNovo();
    await onSalvo();
    toast.success("Campanha salva.");
    onFechar();
  };

  return (
    <Dialog open onOpenChange={(aberto) => !aberto && onFechar()}>
      <DialogContent className="max-h-[92vh] w-[calc(100vw-1.5rem)] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="truncate pr-6 text-[15px]">{campanha ? campanha.name : "Nova campanha"}</DialogTitle>
        </DialogHeader>
        <GrupoDeCampos>
          <CampoDeFormulario rotulo="Nome" obrigatorio largo>
            <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={campo} />
          </CampoDeFormulario>
          <CampoDeFormulario rotulo="Canal">
            <select value={form.channel} onChange={(e) => setForm({ ...form, channel: e.target.value })} className={campo}>
              {CANAIS.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </CampoDeFormulario>
          <CampoDeFormulario rotulo="Situação">
            <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })} className={campo}>
              <option value="planejada">planejada</option>
              <option value="ativa">ativa</option>
              <option value="encerrada">encerrada</option>
            </select>
          </CampoDeFormulario>
          <CampoDeFormulario rotulo="Orçamento (R$)">
            <input type="number" min="0" value={form.budget} onChange={(e) => setForm({ ...form, budget: e.target.value })} className={campo} />
          </CampoDeFormulario>
          <CampoDeFormulario rotulo="Investido (R$)">
            <input type="number" min="0" value={form.spent} onChange={(e) => setForm({ ...form, spent: e.target.value })} className={campo} />
          </CampoDeFormulario>
          <CampoDeFormulario rotulo="Início">
            <input type="date" value={form.starts_on} onChange={(e) => setForm({ ...form, starts_on: e.target.value })} className={campo} />
          </CampoDeFormulario>
          <CampoDeFormulario rotulo="Fim">
            <input type="date" value={form.ends_on} onChange={(e) => setForm({ ...form, ends_on: e.target.value })} className={campo} />
          </CampoDeFormulario>
          <CampoDeFormulario rotulo="Objetivo" largo>
            <input value={form.goal} onChange={(e) => setForm({ ...form, goal: e.target.value })} placeholder="O que esta campanha precisa entregar" className={campo} />
          </CampoDeFormulario>
        </GrupoDeCampos>
        {!naConta() && (
        <CampanhasDaMeta
          selecionadas={form.meta_campaign_ids || []}
          aoMudar={(ids) => setForm({ ...form, meta_campaign_ids: ids })}
          mercurioAtivo={!!form.mercurio_ativo}
          aoMudarMercurio={(v) => setForm({ ...form, mercurio_ativo: v })}
        />
        )}
        <div className="flex items-center justify-end [&>*+*]:ml-2">
          <button type="button" onClick={onFechar} className={botao.secundario}>
            Cancelar
          </button>
          <button type="button" onClick={() => void salvar()} disabled={salvando} className={botao.primario}>
            Salvar campanha
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** v4 C2: entrou, saiu e saldo repetem o Financeiro; na visão geral ficam recolhidos embaixo e abrem com um toque. */
function DinheiroDoMesRecolhido(props: Parameters<typeof DinheiroDoMes>[0]) {
  return (
    <Collapsible title="Dinheiro do mês" storageKey="comercial:visao:dinheiro" defaultOpen={false} summary="entrou, saiu e de onde veio">
      <DinheiroDoMes {...props} />
    </Collapsible>
  );
}
