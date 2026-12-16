import { incluirConcluidas, leituraSimples } from "@/lib/cadernoExecucao";
import { contextoDasExecucoes } from "@/lib/execucaoHistorico";
import { nomeDaTarefaDoBanco, type NomeDaTarefa } from "@/lib/nomeDaTarefa";
import { ultimasAcoesReais } from "@/lib/funcionandoDeVerdade";
import FuncionandoDeVerdade from "@/components/execucao/FuncionandoDeVerdade";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { keepPreviousData, replaceEqualDeep, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import {
  Activity, AlertTriangle, Bot, Building2, CheckCircle2, ChevronRight, ClipboardCopy, Clock, ExternalLink,
  FolderPlus, Network, FileCheck2, FileText, ImagePlus, Inbox, ListChecks, MessageSquareReply, PauseCircle, Play, Radar, RefreshCw, RotateCcw, ShieldAlert, SquareArrowOutUpRight, TrendingUp, Users, Wrench, X, XCircle,
} from "lucide-react";
import type { MovimentoDoOrganograma, NoDoOrganograma } from "@/components/execucao/OrganogramaAgentes";
import { AGENTE_NOVO, ordemParaGravar, passoNoGrupo, type ItemDeOrdem } from "@/lib/hierarquiaDosAgentes";
import ExecucoesRecentes from "@/components/execucao/ExecucoesRecentes";
import ListaPaginada from "@/components/execucao/ListaPaginada";
import TarefaDaExecucao from "@/components/execucao/TarefaDaExecucao";
import type { PedidoAoHermes } from "@/components/execucao/CentralDeAutonomia";
import Departamentos from "@/components/execucao/Departamentos";
import Escritorio from "@/components/execucao/Escritorio";
import { contagensDasAbas, falhaDaExecucao } from "@/lib/execucaoApresentacao";
import { falarComoGente } from "@/lib/falarComoGente";
import { precisaDecisao } from "@/lib/precisaDecisao";
import { vinculoEncerrado } from "@/lib/execucaoVinculos";
import OrdensAutorizadas from "@/components/execucao/OrdensAutorizadas";
import OQueFoiFeito from "@/components/execucao/OQueFoiFeito";
import PedidosDeAcesso from "@/components/acesso/PedidosDeAcesso";
import { useProjects, useTeamMembers } from "@/hooks/useSupabaseData";
import AprovacoesExplicadas from "@/components/execucao/AprovacoesExplicadas";
import PropostasDeResponsavel from "@/components/execucao/PropostasDeResponsavel";
import MesaDeDecisao, { type DecisaoDaMesa, type ItemDaMesa } from "@/components/decisao/MesaDeDecisao";
import CaminhoDaTarefa, { motivoParaGente } from "@/components/execucao/CaminhoDaTarefa";
import ProvaDaEntrega from "@/components/execucao/ProvaDaEntrega";
import EvidenciaVisual from "@/components/execucao/EvidenciaVisual";
import { oQueFoiFeito, tipoDaEntrega } from "@/lib/execucaoHumana";
import { destinoDaEvidencia } from "@/lib/execucaoApresentacao";
import FotoDoCliente from "@/components/clients/FotoDoCliente";
import { BotaoDeTelaCheia, classeDaRaiz, useTelaCheiaDaMesa } from "@/components/mesa/TelaCheiaDaMesa";
import { falaDaMeta } from "@/components/execucao/DestravarAqui";
import {
  ROTULO_ORIGEM, origemDaExecucao, passaNoFiltro,
} from "@/lib/execucaoBadges";
import { MenuDeContexto, type ItemDeMenu } from "@/components/ui/menu-de-contexto";
import { alternarFechadas, areaComecaFechada } from "@/lib/execucaoAreas";
import { excluirTarefa } from "@/lib/taskDelete";
import { IndicadoresDeConclusao, JanelaDoMotivo, TarefasArquivadas, useArquivoDeTarefas, type PedidoDeMotivo } from "@/components/execucao/ArquivoDeTarefas";
import { CONCLUIDA, rotuloConclusao } from "@/lib/tarefasArquivo";
import DonoDaTarefa from "@/components/execucao/DonoDaTarefa";
import PrimeiraLeitura, { EsqueletoDeCartoes } from "@/components/execucao/PrimeiraLeitura";
import { registrarDecisaoDoDono, type ClienteDaDecisao } from "@/lib/decisaoDoVinculo";
import { lazyDiscreto, quandoOcioso } from "@/lib/lazyComPreCarga";
import {
  AjudaRecolhida, AreaDeTrabalho, BarraDeControles, CabecalhoDePagina, CampoDeBusca, Carregando,
  EstadoDeErro, EstadoVazio, Etapas, MenuMais, Painel, RegiaoRolavel, Secao, SeletorCompacto, botao, etiqueta,
  foco, juntar, superficie, texto, useAreaDeTrabalho, useEstadoDaTela,
} from "@/components/sistema";

/**
 * 18/10 (painel otimizado): a Execução abre no Escritório, e a Central, a
 * Performance, a Hierarquia, os Relatórios e as janelas (agente, diário,
 * tarefa, responsável) eram mais da metade do arquivo da tela. Agora cada um
 * baixa quando é aberto e, com a tela parada, todos baixam no ocioso
 * (efeito no começo de AdminExecucao), para a troca de aba seguir instantânea.
 */
const sempre = () => true;
const CentralDeAutonomia = lazyDiscreto("execucao/central", () => import("@/components/execucao/CentralDeAutonomia"), sempre);
const CentralPerformanceMeta = lazyDiscreto("execucao/performance", () => import("@/components/execucao/CentralPerformanceMeta"), sempre);
const OrganogramaAgentes = lazyDiscreto("execucao/hierarquia", () => import("@/components/execucao/OrganogramaAgentes"), sempre);
const RelatorioVisual = lazyDiscreto("execucao/relatorios", () => import("@/components/execucao/RelatorioVisual"), sempre);
const PerfilDoAgente = lazyDiscreto("execucao/perfil-do-agente", () => import("@/components/execucao/PerfilDoAgente"), (p) => Boolean(p.operador));
const EditarAgente = lazyDiscreto("execucao/editar-agente", () => import("@/components/execucao/EditarAgente"), (p) => Boolean(p.agente));
const DiarioDaExecucao = lazyDiscreto("execucao/diario", () => import("@/components/execucao/DiarioDaExecucao"), (p) => p.aberto);
const DefinirResponsavel = lazyDiscreto("execucao/responsavel", () => import("@/components/execucao/DefinirResponsavel"), (p) => p.aberto);
const TaskDetailDrawer = lazyDiscreto("execucao/tarefa", () => import("@/components/admin/TaskDetailDrawer"), sempre);
const PECAS_SOB_DEMANDA = [CentralDeAutonomia, CentralPerformanceMeta, OrganogramaAgentes, RelatorioVisual, PerfilDoAgente, DiarioDaExecucao, DefinirResponsavel, TaskDetailDrawer];

/**
 * Na gaveta do celular a lateral (o resumo) não tem cabeçalho de agente:
 * este X fecha a gaveta. No computador não aparece (a área põe o botão de
 * recolher no vão entre as colunas).
 */
function FecharResumo() {
  const area = useAreaDeTrabalho();
  if (!area || !area.fecharGaveta) return null;
  return (
    <div className="flex shrink-0 justify-end px-1 pb-1">
      <button type="button" onClick={area.fecharGaveta} aria-label="Fechar o resumo" className={juntar(botao.icone, "h-10 w-10")}>
        <X className="h-5 w-5" aria-hidden="true" />
      </button>
    </div>
  );
}

/** Estado de uma execucao do agente, em palavras. */
const RUN_EM_PALAVRAS: Record<string, string> = {
  started: "começou",
  progress: "em andamento",
  done: "concluída",
  review: "esperando sua revisão",
  awaiting_input: "esperando uma resposta sua",
  failed: "falhou",
  timeout: "parou sem dar sinal",
};
const runEmPalavras = (status: unknown) => RUN_EM_PALAVRAS[String(status)] ?? String(status);
import { operatorRunIsStale } from "../../supabase/functions/_shared/operator-freshness";

/** Frente AG3: vínculo só com painel_task_id também acha a tarefa (antes aparecia "(sem tarefa vinculada)"). */
function tarefaDoVinculo<T>(v: { kanban_task_id?: string | null }, tarefas: Map<string, T>): T | null {
  const id = v.kanban_task_id || (v as { painel_task_id?: string | null }).painel_task_id;
  return id ? tarefas.get(String(id)) ?? null : null;
}

/**
 * Execução da equipe: o que os operadores internos (Hermes) estão fazendo,
 * sob qual responsável humano, com que evidência.
 *
 * Três decisões sustentam a tela:
 *
 *  1. O RESPONSÁVEL HUMANO aparece em toda linha e nunca é alterado por
 *     aqui. Operador executa; quem responde pelo trabalho é gente. Uma
 *     tela que mostrasse só o agente ensinaria a esquecer isso.
 *  2. FEITO exige evidência. done sem evidência entra como revisão (o
 *     banco já rebaixa na gravação) e o relatório separa as duas coisas:
 *     "feito" e "feito-que-diz-que-fez" não podem somar juntos.
 *  3. Os RELATÓRIOS saem dos MESMOS dados da tela (vínculos, runs,
 *     auditoria). Relatório gerado de outra fonte discordaria do quadro
 *     na primeira divergência.
 *
 * A área inteira vive atrás da flag `operators_layer`: desligou, sumiu,
 * nada é apagado.
 */

type Vinculo = {
  id: string;
  operator_id: string;
  kanban_task_id: string | null;
  status: string;
  last_action: string | null;
  last_evidence: string | null;
  next_step: string | null;
  block_reason: string | null;
  approval_required: boolean;
  updated_at: string;
  created_at: string;
};

type Operador = {
  id: string;
  slug: string;
  display_name: string;
  role: string;
  status: string;
  scope: string;
  is_coordinator: boolean;
  area: string | null;
  parent_slug: string | null;
  last_run_at: string | null;
  /** Onde o agente roda: hermes, grok ou paperclip (10/11/2026). */
  origem?: string | null;
  display_order?: number | null;
};

/**
 * As abas de cima, e as visões dentro de cada uma.
 *
 * Onze visões numa faixa só viravam uma fileira de pastilhas em que tudo
 * pesava igual — e nada dizia onde começar. Quatro abas separam por
 * PERGUNTA: quem está trabalhando, o que está andando, o que espera
 * decisão minha, e o que já virou relatório.
 *
 * A aba não é decoração: ela é a resposta a "onde eu olho agora".
 */
const ABAS = [
  // 26/10 (dono: "muita coisa para decidir, acaba confundindo"): o que espera você vem primeiro.
  { id: "decisoes", rotulo: "Precisa de você", visoes: ["esperando", "aprovacao", "review", "awaiting_input", "blocked"] },
  { id: "central", rotulo: "Central", visoes: ["central"] },
  { id: "performance", rotulo: "Performance Meta", visoes: ["performance"] },
  { id: "pessoas", rotulo: "Escritório", visoes: ["escritorio", "hierarquia"] },
  { id: "trabalho", rotulo: "Trabalho", visoes: ["atividade", "quadro", "execucoes", "fila", "in_progress", "done", "arquivadas"] },
  { id: "feito", rotulo: "O que foi feito", visoes: [] },
  { id: "relatorios", rotulo: "Relatórios", visoes: ["relatorios"] },
] as const;

/**
 * As abas sobem para a linha do título (15/10, dono: "não o nome, mas sim os
 * ícones; clica e abre com o nome"). Fechada é só o ícone; a aberta mostra o
 * nome e o "?" com o que a aba responde.
 */
const ICONE_DA_ABA: Record<(typeof ABAS)[number]["id"], typeof Radar> = {
  central: Radar,
  performance: TrendingUp,
  pessoas: Users,
  trabalho: ListChecks,
  decisoes: Inbox,
  feito: CheckCircle2,
  relatorios: FileText,
};
const AJUDA_DA_ABA: Record<(typeof ABAS)[number]["id"], string> = {
  central: "Converse com o Gestor (dados do OS, com prova) e com o Hermes ao lado. O que for criado ou citado abre na área ao lado; as ferramentas abrem em pop-up, na lateral ou na área maior. Revisão não conta como feito.",
  performance: "Resultado das campanhas da Meta por cliente, com o que pede ação.",
  pessoas: "Quem são os agentes, em que departamento estão e o que cada um está fazendo.",
  trabalho: "O trabalho dos agentes: tarefas, execuções, fila por operador e o que está em andamento ou em revisão.",
  decisoes: "O que espera você, uma coisa por vez e agrupado por cliente: aprovações, entregas para revisar, respostas que o agente pede e tarefas travadas.",
  feito: "O que já foi entregue, com a prova registrada.",
  relatorios: "Relatórios da operação para ler ou enviar.",
};

const VISOES = [
  { id: "central", rotulo: "Central de Autonomia" },
  { id: "performance", rotulo: "Performance Meta" },
  { id: "escritorio", rotulo: "Escritório" },
  { id: "atividade", rotulo: "Visão geral" },
  { id: "quadro", rotulo: "Tarefas" },
  { id: "execucoes", rotulo: "Execuções externas" },
  { id: "fila", rotulo: "Fila por operador" },
  { id: "in_progress", rotulo: "Em andamento" },
  { id: "done", rotulo: "Concluídas com evidência" },
  // 16/12: só admin e só com a migration 20261216120000 aplicada (visoesDaAba esconde fora disso).
  { id: "arquivadas", rotulo: "Arquivadas" },
  { id: "esperando", rotulo: "Tudo que espera você" },
  { id: "review", rotulo: "Em revisão" },
  { id: "awaiting_input", rotulo: "Aguardando insumo" },
  { id: "blocked", rotulo: "Bloqueadas" },
  { id: "aprovacao", rotulo: "Aprovações pendentes" },
  { id: "hierarquia", rotulo: "Hierarquia" },
  { id: "relatorios", rotulo: "Relatórios" },
] as const;

const STATUS_ROTULO: Record<string, string> = {
  queued: "na fila",
  in_progress: "em andamento",
  done: "concluída",
  review: "em revisão",
  awaiting_input: "aguardando insumo",
  blocked: "bloqueada",
  // 26/10 (migration 20261026120100): rodada sem fato novo depois de 72 h sai da fila.
  parado: "parada sem novidade",
};

/** Onde as áreas recolhidas ficam guardadas entre visitas. */
const AREAS_FECHADAS = "aceleriq-execucao-areas-fechadas";

/*
 * Padrões ESTÁVEIS das leituras (26/10). `data: x = []` cria uma lista nova a cada desenho
 * enquanto a leitura não chega, e todo useMemo que depende dela recalcula sem motivo.
 */
/** v4 (15/11): leituras que a região espera responder UMA vez antes de aparecer (ver PrimeiraLeitura). */
const LEITURAS_DO_RESUMO = [["operador-vinculos"], ["operador-tarefas"], ["operador-runs"], ["operadores-internos"], ["operador-tarefas-disponiveis"]] as const;
const LEITURAS_DO_TRABALHO = [...LEITURAS_DO_RESUMO, ["operador-humanos"], ["execucao-pedidos"], ["aprovacoes-explicadas"], ["propostas-responsavel"], ["pedidos-de-acesso"]] as const;
const SEM_LINHAS: any[] = [];
const SEM_OPERADORES: Operador[] = [];
const SEM_VINCULOS: Vinculo[] = [];
const SEM_DISPONIVEIS: Array<Record<string, any>> = [];
const SEM_NOMES = new Map<string, string>();
const SEM_TAREFAS = new Map<string, any>();

/**
 * Compartilhamento estrutural para o mapa de tarefas: a tarefa igual à anterior volta como o
 * MESMO objeto, e o mapa inteiro volta igual quando nada mudou (a tela não redesenha à toa).
 */
function mesmoMapaDeTarefas(antes: unknown, depois: unknown): unknown {
  if (!(antes instanceof Map) || !(depois instanceof Map)) return depois;
  let igual = antes.size === depois.size;
  const proximo = new Map<string, unknown>();
  for (const [id, linha] of depois) {
    const anterior = antes.get(id);
    const mantida = anterior === undefined ? linha : replaceEqualDeep(anterior, linha);
    if (mantida !== anterior) igual = false;
    proximo.set(id, mantida);
  }
  return igual ? antes : proximo;
}
/** Ids por leitura de tarefas (a URL do PostgREST fica curta). */
const LOTE_DE_IDS = 120;
const NUMEROS_ZERADOS = { fila: 0, andamento: 0, feitas: 0, bloqueadas: 0, revisao: 0, aguardando: 0, comEvidencia: 0, aprovacoes: 0, total: 0 };

/* 26/10: um formatador só (toLocaleString com opções monta um novo a cada cartão desenhado). */
const FORMATO_CURTO = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const dataCurta = (iso?: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : FORMATO_CURTO.format(d);
};

export default function AdminExecucao() {
  const { profile } = useAuth();
  // 19/10 (dono: "opção de ficar em tela cheia na Execução"): mesma tela cheia das mesas; Esc volta.
  const telaCheia = useTelaCheiaDaMesa();
  useEffect(() => quandoOcioso(() => {
    for (const peca of PECAS_SOB_DEMANDA) peca.preCarregar().catch(() => undefined);
  }), []);
  const [searchParams] = useSearchParams();
  const vinculoAlvo = searchParams.get("vinculo");
  const aprovacaoAlvo = searchParams.get("aprovacao");
  // 09/10: o botão "aprovação necessária: decidir" do cartão abre o pedido DAQUELE vínculo (antes só trocava para a
  // lista em que a pessoa já estava, e nada acontecia).
  const [aprovacaoDoCartao, setAprovacaoDoCartao] = useState<string | null>(null);
  const abrirDecisaoDoVinculo = async (linkId: string) => {
    const { data, error } = await (supabase as any).from("operator_approvals").select("id").eq("task_link_id", linkId).in("status", ["pendente", "adiado"]).order("created_at", { ascending: false }).limit(1);
    const id = !error && data && data[0] ? String(data[0].id) : null;
    setVisao("aprovacao");
    if (id) setAprovacaoDoCartao(id);
    else toast.info("Este vínculo só tem a marca antiga de aprovação, sem pedido explicado do agente. Abra o diário para ver o que ele precisa.");
  };
  const propostaAlvo = searchParams.get("proposta");
  const runAlvo = searchParams.get("run") || searchParams.get("execucao");
  const agenteAlvo = searchParams.get("agente");
  const abaAlvo = searchParams.get("aba");
  // Aba e visão ficam guardadas (sair e voltar mantém). O padrão continua
  // sendo o Escritório: é a porta de entrada.
  // 26/10: a Execução abre no que espera você (chave nova: quem tinha o Escritório guardado também abre aqui).
  const [visao, setVisao] = useEstadoDaTela<(typeof VISOES)[number]["id"]>("execucao:visao:v2", "esperando", {
    validar: (v) => VISOES.some((x) => x.id === v),
  });
  const [aba, setAba] = useEstadoDaTela<(typeof ABAS)[number]["id"]>("execucao:aba:v2", "decisoes", {
    validar: (v) => ABAS.some((x) => x.id === v),
  });
  // A tarefa aberta DENTRO da Execução, em pop-up central. Antes isto era
  // window.open numa aba nova: o app inteiro recarregava, e a sensação era
  // de reiniciar em vez de navegar.
  const [tarefaAberta, setTarefaAberta] = useState<any | null>(null);
  const { data: equipe = [] } = useTeamMembers();
  const { data: projetos = [] } = useProjects();
  const [agenteAberto, setAgenteAberto] = useState<Operador | null>(null);
  // Hierarquia editável (10/11/2026): o agente na janela de editar.
  const [agenteEmEdicao, setAgenteEmEdicao] = useState<Operador | null>(null);
  // Ida e volta (16/10): o diário aberto pelo perfil do agente devolve para o perfil ao fechar.
  const [voltarAoAgente, setVoltarAoAgente] = useState<Operador | null>(null);
  const [abaDoAgente, setAbaDoAgente] = useState<string | null>(null);
  const [menuCartao, setMenuCartao] = useState<{ x: number; y: number; v: Vinculo } | null>(null);
  const [menuEncaminhar, setMenuEncaminhar] = useState<{ x: number; y: number; tarefaId: string; titulo: string } | null>(null);
  const [atualizando, setAtualizando] = useState(false);
  const [reconciliando, setReconciliando] = useState(false);
  const [janelaDoMenu, setJanelaDoMenu] = useState<"projeto" | "departamentos" | null>(null);
  const [diarioAberto, setDiarioAberto] = useState<{ linkId: string; titulo?: string; contextoInicial?: { cliente: { id: string; nome: string }; pedido: string }; textoInicial?: string; aba?: string } | null>(null);
  const [responsavelAberto, setResponsavelAberto] = useState<
    { taskId: string; titulo?: string; atual?: string | null } | null>(null);
  /* Estáveis (26/10): as listas memorizadas recebem sempre a mesma função e não redesenham à toa. */
  const abrirDiario = useCallback((linkId: string, titulo?: string) => setDiarioAberto({ linkId, titulo }), []);
  const fecharTarefa = useCallback(() => setTarefaAberta(null), []);
  // Os filtros do centro de comando: 606 tarefas abertas nao cabem numa
  // lista sem recorte. Busca e livre; cliente e prazo sao os dois cortes
  // que o dono realmente usa para decidir onde olhar primeiro.
  // Busca e filtros persistentes (useEstadoDaTela): sair e voltar mantém.
  const [busca, setBusca] = useEstadoDaTela<string>("execucao:busca", "");
  const [filtroCliente, setFiltroCliente] = useEstadoDaTela<string>("execucao:cliente", "", { validar: (v) => typeof v === "string" });
  const [filtroPrazo, setFiltroPrazo] = useEstadoDaTela<"todas" | "vencidas" | "semana">("execucao:prazo", "todas", {
    validar: (v) => v === "todas" || v === "vencidas" || v === "semana",
  });
  /** Vínculo sem tarefa ativa fica no histórico, fora do quadro por padrão. */
  const [mostrarEncerradas, setMostrarEncerradas] = useEstadoDaTela<boolean>("execucao:encerradas", false, { validar: (v) => typeof v === "boolean" });
  const queryClient = useQueryClient();
  /*
   * 16/12 (arquivo de tarefas): a migration 20261216120000 pode não estar no banco ainda.
   * Sem ela, as leituras seguem sem as colunas novas e as ações de arquivo não aparecem.
   * Arquivar e restaurar são só de admin (o banco também recusa os outros).
   */
  const ehAdmin = profile?.role === "admin";
  const { disponivel: arquivoNoBanco, lido: arquivoLido } = useArquivoDeTarefas();
  const podeArquivar = ehAdmin && arquivoNoBanco;
  const [pedidoDeMotivo, setPedidoDeMotivo] = useState<PedidoDeMotivo | null>(null);
  const destacadoRef = useRef<HTMLDivElement | null>(null);
  /**
   * 26/10 (dono: "a execução está muito pesada"): a Central e a Performance têm as próprias
   * leituras; enquanto uma delas está aberta, o quadro (vínculos, execuções, tarefas) não fica
   * relendo a cada 10 s por trás. Volta a ler ao trocar de aba (o dado velho já está na tela).
   */
  const quadroEmPausa = aba === "central" || aba === "performance";
  const estavaEmPausa = useRef(quadroEmPausa);
  useEffect(() => {
    if (estavaEmPausa.current && !quadroEmPausa) {
      for (const chave of ["operador-vinculos", "operador-runs", "execucao-pedidos"]) void queryClient.invalidateQueries({ queryKey: [chave] });
    }
    estavaEmPausa.current = quadroEmPausa;
  }, [quadroEmPausa, queryClient]);
  /** Onde a barra da Central entra, na linha do título (fica null fora da Central). */
  const [barraDaCentral, setBarraDaCentral] = useState<HTMLDivElement | null>(null);

  /**
   * A flag, com a distinção que faltava: DESLIGADA e NÃO-CONSEGUI-LER são
   * estados diferentes.
   *
   * A primeira versão devolvia `false` nos dois casos, e a tela anunciava
   * "a camada está desligada" quando a verdade era outra (a tabela tinha
   * acabado de nascer e o cache do PostgREST ainda não a via). Mensagem
   * errada com ar de certeza é pior que erro cru: manda consertar o que
   * não está quebrado.
   */
  const { data: flag, refetch: relerFlag, isFetching: lendoFlag, isError: flagFalhou } = useQuery({
    queryKey: ["flag-operators-layer"],
    queryFn: async (): Promise<"on" | "off" | "erro"> => {
      const { data, error } = await (supabase as any)
        .from("feature_flags").select("enabled").eq("flag_key", "operators_layer").maybeSingle();
      if (error) return "erro";
      if (!data) return "erro";
      return data.enabled === true ? "on" : "off";
    },
    retry: 2,
  });

  const { data: operadores = SEM_OPERADORES } = useQuery({
    queryKey: ["operadores-internos"],
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from("internal_operators")
        .select("id, slug, display_name, role, status, scope, is_coordinator, last_run_at, area, parent_slug, origem, display_order")
        // A ordem do organograma sai do banco: o Hermes reordena por RPC e
        // o painel obedece, sem deploy no meio.
        .order("display_order", { ascending: true })
        .order("display_name", { ascending: true });
      if (error) throw error;
      return (data || []) as Operador[];
    },
    enabled: flag === "on",
  });

  const { data: vinculos = SEM_VINCULOS, dataUpdatedAt, error: erroVinculos, isLoading: carregandoVinculos } = useQuery({
    queryKey: ["operador-vinculos", vinculoAlvo],
    queryFn: async () => {
      // Consultar e atualizar a tela não alteram execuções nem ordens.
      const { data, error } = await (supabase as any)
        .from("operator_task_links").select("*").order("updated_at", { ascending: false }).limit(300);
      if (error) throw error;
      if (vinculoAlvo && !(data || []).some((v: any) => v.id === vinculoAlvo)) {
        const focused = await (supabase as any).from("operator_task_links").select("*").eq("id", vinculoAlvo).maybeSingle();
        if (focused.error) throw focused.error;
        if (focused.data) data.unshift(focused.data);
      }
      return (data || []) as Vinculo[];
    },
    enabled: flag === "on",
    refetchInterval: quadroEmPausa ? false : 15_000,
  });

  const { data: pedidos = SEM_LINHAS } = useQuery({
    queryKey: ["execucao-pedidos"], enabled: flag === "on",
    queryFn: async () => {
      const { data, error } = await (supabase as any).from("operator_approvals").select("id,task_link_id,client:profiles!operator_approvals_client_id_fkey(company_name,full_name)").in("status", ["pendente", "adiado"]).limit(100);
      if (error) throw error;
      return data || [];
    }, refetchInterval: quadroEmPausa ? false : 30_000,
  });

  const { data: runs = SEM_LINHAS, error: erroRuns } = useQuery({
    queryKey: ["operador-runs", runAlvo],
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from("operator_runs")
        .select("id, operator_id, run_key, task_link_id, status, attempt, started_at, heartbeat_at, timeout_seconds, finished_at, error, detail")
        .order("started_at", { ascending: false }).limit(200);
      if (error) throw error;
      if (runAlvo && !(data || []).some((r: any) => r.id === runAlvo)) {
        const focused = await (supabase as any).from("operator_runs").select("*").eq("id", runAlvo).maybeSingle();
        if (focused.error) throw focused.error;
        if (focused.data) data.unshift(focused.data);
      }
      return contextoDasExecucoes(data || []);
    },
    enabled: flag === "on",
    refetchInterval: quadroEmPausa ? false : 20_000,
  });

  /*
   * 26/10 (dono: "quando eu clico em algumas coisas, está bem bugado"): o link da notificação vale
   * UMA vez. Antes estes efeitos rodavam de novo a cada releitura: a tela voltava sozinha para a
   * visão do link, apagava a busca e os filtros e reabria o perfil do agente que a pessoa fechou.
   */
  const alvosTratados = useRef<{ run?: string; agente?: string; vinculo?: string }>({});
  useEffect(() => {
    if (runAlvo && !vinculoAlvo && alvosTratados.current.run !== runAlvo) {
      alvosTratados.current.run = runAlvo;
      setVisao("execucoes"); setBusca(""); setFiltroCliente(""); setFiltroPrazo("todas");
    }
    if (agenteAlvo && alvosTratados.current.agente !== agenteAlvo) {
      const op = operadores.find(o => o.id === agenteAlvo || o.slug === agenteAlvo);
      if (op) { alvosTratados.current.agente = agenteAlvo; setAgenteAberto(op); }
    }
  }, [runAlvo, vinculoAlvo, agenteAlvo, operadores]);

  // Os dois campos: um vinculo criado pelo painel_task_id tem tarefa, e
  // ignora-lo devolvia uma linha sem contexto nenhum.
  // Ordenados: os vínculos chegam por updated_at, e sem ordenar a chave da
  // consulta mudava a cada vínculo atualizado e a leitura recomeçava sem cache.
  const taskIds = useMemo(
    () => ([...new Set(
      vinculos.flatMap((v) => [v.kanban_task_id, (v as any).painel_task_id]).filter(Boolean),
    )] as string[]).sort(),
    [vinculos],
  );
  /*
   * 26/10 (dono: "pesa, trava"): o Map não ganha o compartilhamento estrutural do React Query,
   * e a cada 30 s todas as tarefas viravam objetos novos (a tela inteira redesenhava). Agora a
   * tarefa que não mudou mantém o mesmo objeto (mesmoMapaDeTarefas). Os ids vão em lotes: 300
   * ids numa URL só passavam de 11 mil caracteres. E a chave nova (chegou um vínculo) mantém o
   * mapa anterior na tela enquanto lê, em vez de apagar nomes e clientes de todos os cartões.
   */
  const { data: tarefas = SEM_TAREFAS, isSuccess: tarefasProntas, isPlaceholderData: tarefasEmTroca } = useQuery({
    queryKey: ["operador-tarefas", taskIds.join(","), arquivoNoBanco],
    queryFn: async () => {
      if (taskIds.length === 0) return new Map<string, any>();
      // FK nomeada: projects aponta para profiles por client_id E por
      // created_by, e sem escolher o caminho a consulta inteira e recusada.
      const lotes: string[][] = [];
      for (let i = 0; i < taskIds.length; i += LOTE_DE_IDS) lotes.push(taskIds.slice(i, i + LOTE_DE_IDS));
      // 16/12: archived_at e completed_at só quando a migration está no banco (sem ela a leitura inteira falharia).
      const colunasDoArquivo = arquivoNoBanco ? ", archived_at, completed_at" : "";
      const respostas = await Promise.all(lotes.map(async (lote) => {
        const { data, error } = await (supabase as any)
          .from("tasks")
          .select(`id, title, status, deleted_at, due_date, assigned_to, project_id, source, ops_node_id, delivery_type, description${colunasDoArquivo}, project:projects!tasks_project_id_fkey(name, client:profiles!projects_client_id_fkey(id, full_name, company_name))`)
          .in("id", lote);
        // Erro nao vira mapa vazio: um mapa vazio faz a tela desenhar tarefa
        // sem projeto nem cliente, como se o dado nao existisse.
        if (error) throw new Error(error.message);
        return (data || []) as any[];
      }));
      const mapa = new Map<string, any>();
      for (const linhas of respostas) for (const t of linhas) mapa.set(String(t.id), t);
      return mapa;
    },
    enabled: flag === "on" && taskIds.length > 0 && arquivoLido,
    placeholderData: keepPreviousData,
    structuralSharing: mesmoMapaDeTarefas as never,
    // 19/10 (dono: "mais rápido"): título e descrição mudam pouco e são a leitura mais pesada da tela.
    refetchInterval: quadroEmPausa ? false : 30_000,
    refetchOnWindowFocus: true,
  });

  const humanIds = useMemo(() => {
    const ids = new Set<string>();
    for (const t of tarefas.values()) if (t?.assigned_to) ids.add(String(t.assigned_to));
    return [...ids].sort();
  }, [tarefas]);
  const { data: humanos = SEM_NOMES } = useQuery({
    queryKey: ["operador-humanos", humanIds.join(",")],
    queryFn: async () => {
      if (humanIds.length === 0) return new Map();
      const { data } = await (supabase as any).from("profiles").select("id, full_name").in("id", humanIds);
      const mapa = new Map<string, string>();
      for (const p of data || []) mapa.set(String(p.id), p.full_name || "(sem nome)");
      return mapa;
    },
    enabled: humanIds.length > 0,
  });

  /**
   * As tarefas do Kanban que ainda não têm operador.
   *
   * Sem isto, a tela vazia dizia só "nada em execução" — verdade que não
   * ajuda. Com isto ela responde a pergunta seguinte: quantas tarefas
   * existem esperando, e QUAIS. É o que liga esta área ao Kanban de
   * verdade em vez de deixá-la como um painel que só sabe falar de si.
   */
  const { data: disponiveis = SEM_DISPONIVEIS } = useQuery({
    queryKey: ["operador-tarefas-disponiveis", arquivoNoBanco],
    queryFn: async () => {
      let consulta = (supabase as any)
        .from("tasks")
        .select("id, title, status, due_date, assigned_to, project:projects!tasks_project_id_fkey(name, client:profiles!projects_client_id_fkey(id, full_name, company_name))")
        .in("status", ["backlog", "todo", "doing", "review"])
        .is("deleted_at", null);
      // 16/12: arquivada não espera operador.
      if (arquivoNoBanco) consulta = consulta.is("archived_at", null);
      const { data, error } = await consulta
        .order("due_date", { ascending: true, nullsFirst: false })
        .limit(200);
      // "Nenhuma tarefa esperando" e uma afirmacao forte. Nao pode sair de
      // uma consulta que falhou.
      if (error) throw new Error(error.message);
      return (data || []) as Array<Record<string, any>>;
    },
    enabled: flag === "on" && arquivoLido,
    refetchInterval: quadroEmPausa ? false : 60_000,
  });

  const opDe = (id: string) => operadores.find((o) => o.id === id);
  const hoje = new Date().toISOString().slice(0, 10);
  /** 26/10 (dono: "ACE com número é confuso"): toda tarefa como "Cliente · Área · assunto"; o código fica no detalhe. */
  const nomeDoVinculo = (v: { operator_id: string; last_action?: string | null; kanban_task_id?: string | null }): NomeDaTarefa => {
    const op = opDe(v.operator_id);
    return nomeDaTarefaDoBanco(tarefaDoVinculo(v, tarefas), { textoSemTarefa: v.last_action ? leituraSimples(String(v.last_action)).resumo : "Tarefa sem título", agente: op?.display_name, areaDoAgente: op?.area });
  };

  /** Os números do quadro, uma vez só: cabeçalho, cartões e vazios usam. */
  // A tarefa concluída/arquivada pode ainda ter um vínculo aguardando insumo.
  // Preservamos seu estado histórico sem apresentá-lo como trabalho ativo.
  const encerrado = (v: Vinculo) => {
    // Enquanto a chave nova lê, o mapa é o anterior: vínculo novo (tarefa ainda não lida) não está encerrado.
    if (tarefasEmTroca && !tarefas.has(String(v.kanban_task_id || (v as any).painel_task_id || ""))) return false;
    return vinculoEncerrado(v, tarefas, tarefasProntas);
  };
  const vinculosAtivos = useMemo(() => vinculos.filter((v) => !encerrado(v)), [vinculos, tarefas, tarefasProntas, tarefasEmTroca, taskIds]);
  const totalEncerradas = vinculos.length - vinculosAtivos.length;
  const diasParado = (v: Vinculo) => Math.floor((Date.now() - new Date(v.updated_at).getTime()) / 86_400_000);
  const ultimoRunDosAgentes = useMemo(() => {
    const datas = operadores.map((o) => o.last_run_at).filter(Boolean).map((d) => new Date(String(d)).getTime());
    return datas.length ? new Date(Math.max(...datas)) : null;
  }, [operadores]);
  const diasSemAgente = ultimoRunDosAgentes ? Math.floor((Date.now() - ultimoRunDosAgentes.getTime()) / 86_400_000) : null;

  const numeros = useMemo(() => {
    const por = (st: string) => vinculosAtivos.filter((v) => v.status === st).length;
    const comOperador = new Set(vinculos.flatMap((v) => [v.kanban_task_id, (v as any).painel_task_id]).filter(Boolean));
    const semOperador = disponiveis.filter((t) => !comOperador.has(String(t.id)));
    return {
      fila: por("queued") + por("in_progress"),
      andamento: por("in_progress"),
      feitas: vinculos.filter((v) => v.status === "done" && v.last_evidence).length,
      revisao: por("review"),
      aguardando: por("awaiting_input"),
      bloqueadas: por("blocked"),
      aprovacoes: vinculosAtivos.filter((v) => precisaDecisao(v)).length,
      kanbanAbertas: disponiveis.length,
      semOperador,
      // Prazo estourado é a única contagem que vale por si: ela decide o dia.
      vencidas: vinculosAtivos.filter((v) => {
        const t = tarefaDoVinculo(v, tarefas);
        return t?.due_date && String(t.due_date) <= hoje && v.status !== "done";
      }).length,
    };
  }, [vinculosAtivos, disponiveis, tarefas, hoje]);

  /*
   * 26/10: os números de cada agente calculados uma vez por releitura. Antes cada chamada refiltrava os 300
   * vínculos nove vezes, e as Áreas chamavam isso por agente, por área, a cada desenho.
   */
  const numerosPorOperador = useMemo(() => {
    const grupos = new Map<string, Vinculo[]>();
    for (const v of vinculosAtivos) {
      const lista = grupos.get(v.operator_id);
      if (lista) lista.push(v); else grupos.set(v.operator_id, [v]);
    }
    const mapa = new Map<string, typeof NUMEROS_ZERADOS>();
    for (const [operatorId, meus] of grupos) {
      mapa.set(operatorId, {
        fila: meus.filter((v) => ["queued", "in_progress"].includes(v.status)).length,
        andamento: meus.filter((v) => v.status === "in_progress").length,
        feitas: meus.filter((v) => v.status === "done").length,
        bloqueadas: meus.filter((v) => v.status === "blocked").length,
        revisao: meus.filter((v) => v.status === "review").length,
        aguardando: meus.filter((v) => v.status === "awaiting_input").length,
        // Evidência é o que separa "feito" de "disse que fez".
        comEvidencia: meus.filter((v) => Boolean(v.last_evidence)).length,
        aprovacoes: meus.filter((v) => precisaDecisao(v)).length,
        total: meus.length,
      });
    }
    return mapa;
  }, [vinculosAtivos]);
  const numerosDoOperador = (operatorId: string) => numerosPorOperador.get(operatorId) ?? NUMEROS_ZERADOS;

  // A notificacao de aprovacao/proposta cai direto no painel certo, e
  // ?aba=diario abre a conversa do vinculo — o deep-link do MCP e este.
  useEffect(() => {
    if (aprovacaoAlvo || propostaAlvo) setVisao("aprovacao");
  }, [aprovacaoAlvo, propostaAlvo]);
  useEffect(() => {
    if (abaAlvo === "performance") { setAba("performance"); setVisao("performance"); }
    if (abaAlvo === "central") { setAba("central"); setVisao("central"); }
    if (abaAlvo === "diario" && vinculoAlvo) {
      setDiarioAberto({ linkId: vinculoAlvo });
    }
  }, [abaAlvo, vinculoAlvo]);

  // A notificação abre direto o vínculo: rola até ele e destaca.
  useEffect(() => {
    if (!vinculoAlvo || vinculos.length === 0 || alvosTratados.current.vinculo === vinculoAlvo) return;
    const alvo = vinculos.find((v) => v.id === vinculoAlvo);
    if (!alvo) return;
    alvosTratados.current.vinculo = vinculoAlvo;
    setBusca(""); setFiltroCliente(""); setFiltroPrazo("todas"); setMostrarEncerradas(true);
    if (["queued", "in_progress"].includes(alvo.status)) setVisao("quadro");
    if (alvo.status !== "in_progress" && alvo.status !== "queued") {
      const direto = VISOES.find((x) => x.id === alvo.status);
      if (direto) setVisao(direto.id);
      else if (alvo.approval_required) setVisao("aprovacao");
    }
    const t = setTimeout(() => destacadoRef.current?.scrollIntoView({ behavior: "smooth", block: "center" }), 300);
    return () => clearTimeout(t);
  }, [vinculoAlvo, vinculos]);

  /**
   * Quantos itens tem cada visao, para o numero aparecer na propria aba.
   *
   * Numa faixa que corre para o lado, metade das abas fica fora da tela; o
   * numero ao lado do rotulo e o que faz valer a pena arrastar ate ela, em
   * vez de arrastar para descobrir que estava vazia.
   */

  /*
   * Quando a visao muda sozinha (notificacao apontando para um vinculo), a
   * aba dona abre sozinha (efeito "a aba segue a visao", abaixo) e as Etapas
   * do sistema trazem a aba aberta para a vista no telefone. A visao dentro
   * da aba fica no seletor ao lado dos filtros, sempre a vista.
   */

  // O filtro roda ANTES das visoes: quadro, fila e listas enxergam o
  // mesmo recorte, senao o numero da aba discorda do conteudo dela.
  const vinculosVisiveis = useMemo(() => {
    const base = incluirConcluidas(visao, mostrarEncerradas) ? vinculos : vinculosAtivos;
    if (!busca.trim() && !filtroCliente && filtroPrazo === "todas") return base;
    return base.filter((v) => {
      const t = tarefaDoVinculo(v, tarefas);
      const cliente = t?.project?.client;
      return passaNoFiltro({
        busca,
        cliente: filtroCliente,
        prazo: filtroPrazo,
        hoje,
        titulo: t?.title ?? v.last_action,
        nomeCliente: cliente ? (cliente.company_name || cliente.full_name) : null,
        nomeProjeto: t?.project?.name ?? null,
        nomeOperador: opDe(v.operator_id)?.display_name ?? null,
        dueDate: t?.due_date ?? null,
        statusFinal: v.status === "done",
      });
    });
  }, [vinculos, vinculosAtivos, mostrarEncerradas, visao, tarefas, busca, filtroCliente, filtroPrazo, hoje]);

  const idsVisiveis = useMemo(() => new Set(vinculosVisiveis.map((v) => v.id)), [vinculosVisiveis]);

  const contagemDaVisao = useMemo(() => {
    const base = vinculosVisiveis;
    const conta = (fn: (v: Vinculo) => boolean) => base.filter(fn).length;
    return {
      quadro: base.length,
      execucoes: runs.length,
      fila: conta((v) => ["queued", "in_progress"].includes(v.status)),
      in_progress: conta((v) => v.status === "in_progress"),
      done: conta((v) => v.status === "done"),
      review: conta((v) => v.status === "review"),
      awaiting_input: conta((v) => v.status === "awaiting_input"),
      blocked: conta((v) => v.status === "blocked"),
      aprovacao: conta((v) => precisaDecisao(v)),
      esperando: conta((v) => ["review", "awaiting_input", "blocked"].includes(v.status) || precisaDecisao(v)),
      hierarquia: operadores.length,
      // Relatorios nao e uma lista de vinculos: numero ali seria invencao.
      relatorios: 0,
    } as Record<string, number>;
  }, [vinculosVisiveis, operadores, runs]);

  /* 26/10: a busca nas execuções serializava as 200 a cada desenho (e duas vezes); agora uma vez por mudança. */
  const runsQueBatemNaBusca = useMemo(() => {
    const termo = busca.trim().toLocaleLowerCase();
    if (!termo) return runs;
    const nomes = new Map(operadores.map((o) => [o.id, o.display_name]));
    return runs.filter((r) => JSON.stringify([r.detail, nomes.get(r.operator_id)]).toLocaleLowerCase().includes(termo));
  }, [runs, busca, operadores]);
  const runsSemVinculo = useMemo(() => runsQueBatemNaBusca.filter((r) => !r.task_link_id), [runsQueBatemNaBusca]);
  const contagemDasAbas = contagensDasAbas(vinculosVisiveis, operadores.length);
  contagemDasAbas.trabalho += !filtroCliente && filtroPrazo === "todas" ? runsSemVinculo.length : 0;

  const pedidosVisiveis = pedidos.filter((p: any) => !filtroCliente || (p.client?.company_name || p.client?.full_name) === filtroCliente);
  contagemDasAbas.decisoes = new Set([
    ...vinculosVisiveis.filter(v => ["review", "awaiting_input", "blocked"].includes(v.status) || precisaDecisao(v)).map(v => v.id),
    ...pedidosVisiveis.map((p: any) => p.task_link_id || p.id),
  ]).size;
  contagemDaVisao.aprovacao = pedidosVisiveis.length;

  const clientesDoQuadro = useMemo(() => {
    const nomes = new Set<string>();
    for (const t of tarefas.values()) {
      const c = t?.project?.client;
      if (c) nomes.add(c.company_name || c.full_name);
    }
    for (const t of disponiveis) {
      const c = (t as any).project?.client;
      if (c) nomes.add(c.company_name || c.full_name);
    }
    return [...nomes].sort();
  }, [tarefas, disponiveis]);

  /** As visões da aba atual: a faixa de baixo só mostra o que pertence a ela. */
  const visoesDaAba = useMemo(() => {
    const alvo = ABAS.find((a) => a.id === aba);
    return VISOES.filter((v) => (alvo?.visoes as readonly string[] | undefined)?.includes(v.id) && (v.id !== "arquivadas" || podeArquivar));
  }, [aba, podeArquivar]);

  /*
   * A aba SEGUE a visão, e não o contrário.
   *
   * Um deep-link de notificação (?aprovacao=...) muda a visão direto. Sem
   * isto a aba ficaria em "Escritório" mostrando conteúdo de "Precisa de
   * você" — a aba diria uma coisa e a tela outra, que é pior do que não
   * ter aba nenhuma.
   */
  // Na abertura, "O que foi feito" guardada fica (ela nao tem visao propria);
  // depois disso, toda troca de visao leva a aba junto.
  const visaoAnterior = useRef<string | null>(null);
  useEffect(() => {
    const primeira = visaoAnterior.current === null;
    visaoAnterior.current = visao;
    if (primeira && aba === "feito") return;
    const dona = ABAS.find((a) => (a.visoes as readonly string[]).includes(visao));
    if (dona && dona.id !== aba) setAba(dona.id);
  }, [visao]);

  const irParaAba = (id: (typeof ABAS)[number]["id"]) => {
    setAba(id);
    const primeira = ABAS.find((a) => a.id === id)?.visoes[0];
    if (primeira) setVisao(primeira as (typeof VISOES)[number]["id"]);
  };

  /** Vai direto a uma visao (linha de "O que pede a sua atencao"), com a aba dona. */
  const irParaVisao = (id: (typeof VISOES)[number]["id"]) => {
    setBusca(""); setFiltroCliente(""); setFiltroPrazo("todas");
    setVisao(id);
    const dona = ABAS.find((a) => (a.visoes as readonly string[]).includes(id));
    if (dona) setAba(dona.id);
  };

  const filtrados = useMemo(() => {
    if (visao === "fila") return vinculosVisiveis.filter((v) => ["queued", "in_progress"].includes(v.status));
    if (visao === "aprovacao") return vinculosVisiveis.filter((v) => precisaDecisao(v));
    if (visao === "done") return vinculosVisiveis.filter((v) => v.status === "done");
    if (visao === "relatorios" || visao === "escritorio" || visao === "arquivadas") return [];
    return vinculosVisiveis.filter((v) => v.status === visao);
  }, [vinculosVisiveis, visao]);

  const nomesDeAgentes = useMemo(
    () => new Map(operadores.map((o) => [o.id, o.display_name])),
    [operadores],
  );
  const titulosDeTarefas = useMemo(() => {
    const m = new Map<string, string>();
    for (const [id, t] of tarefas) if (t?.title) m.set(id, nomeDaTarefaDoBanco(t).texto);
    for (const t of disponiveis) if ((t as any).title && !m.has(String((t as any).id))) m.set(String((t as any).id), nomeDaTarefaDoBanco(t as any).texto);
    return m;
  }, [tarefas, disponiveis]);

  const incidentes = useMemo(
    () => runs.filter((r) => ["failed", "timeout"].includes(String(r.status))),
    [runs],
  );
  const runsSemHeartbeat = runs.filter((run) => operatorRunIsStale(run)).length;

  /* ── Relatórios: gerados dos MESMOS eventos que a tela mostra ── */
  const relatorio = useMemo(() => {
    // 16/12: fechamento diário pelo dia civil de America/Sao_Paulo (completed_at vem em UTC).
    const fmtDiaSP = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" });
    const diaCivilSP = (valor: Date | string | null | undefined): string | null => {
      if (!valor) return null;
      const d = valor instanceof Date ? valor : new Date(String(valor));
      if (Number.isNaN(d.getTime())) return null;
      const partes = fmtDiaSP.formatToParts(d);
      const p = (tipo: string) => partes.find((x) => x.type === tipo)?.value;
      const ano = p("year"), mes = p("month"), dia = p("day");
      return ano && mes && dia ? `${ano}-${mes}-${dia}` : null;
    };
    const agoraFechamento = new Date();
    const hojeSP = diaCivilSP(agoraFechamento);
    const doDia = (iso?: string | null) => {
      const dia = diaCivilSP(iso);
      return Boolean(dia && hojeSP && dia === hojeSP);
    };
    const linha = (v: Vinculo) => {
      const t = tarefaDoVinculo(v, tarefas);
      return [
        "- " + nomeDoVinculo(v).texto + (t?.project?.name ? ` (projeto ${t.project.name})` : ""),
        "  operador: " + (opDe(v.operator_id)?.display_name || "?")
          + " · humano: " + (t?.assigned_to ? (humanos.get(String(t.assigned_to)) || "?") : "sem responsavel")
          + (t?.due_date ? " · prazo: " + t.due_date : ""),
        v.last_evidence ? "  evidencia: " + v.last_evidence : null,
        v.next_step ? "  proximo passo: " + v.next_step : null,
        v.block_reason ? "  bloqueio: " + v.block_reason : null,
        precisaDecisao(v) ? "  DECISAO NECESSARIA do responsavel" : null,
      ].filter(Boolean).join("\n");
    };
    const bloco = (titulo: string, lista: Vinculo[]) =>
      lista.length ? `${titulo} (${lista.length})\n${lista.map(linha).join("\n")}` : `${titulo}: nada`;

    // 16/12: "feito hoje" pela data REAL de conclusão da tarefa (completed_at), nunca v.updated_at.
    // Exige tarefa concluída e evidência; sem a migration ou sem data registrada vira "sem dado".
    const concluidasComEvidencia = arquivoNoBanco
      ? vinculos.filter((v) => {
          const t = tarefaDoVinculo(v, tarefas);
          return v.status === "done" && Boolean(v.last_evidence) && Boolean(t?.status && CONCLUIDA.has(String(t.status)));
        })
      : [];
    const feitasHoje = concluidasComEvidencia.filter((v) => doDia(tarefaDoVinculo(v, tarefas)?.completed_at));
    const concluidasSemData = concluidasComEvidencia.filter((v) => !tarefaDoVinculo(v, tarefas)?.completed_at).length;
    const blocoFeitoHoje = !arquivoNoBanco
      ? "Feito COM evidencia: sem dado (data de conclusao indisponivel)"
      : feitasHoje.length === 0 && concluidasSemData > 0
        ? `Feito COM evidencia: sem dado (${concluidasSemData} concluida(s) sem data registrada)`
        : bloco("Feito COM evidencia", feitasHoje)
          + (concluidasSemData > 0 ? `\n(${concluidasSemData} concluida(s) sem data registrada: sem dado)` : "");
    const emRevisao = vinculosAtivos.filter((v) => v.status === "review");
    const aguardando = vinculosAtivos.filter((v) => v.status === "awaiting_input");
    const bloqueadas = vinculosAtivos.filter((v) => v.status === "blocked");
    const andamento = vinculosAtivos.filter((v) => v.status === "in_progress");
    const prazoCritico = vinculosAtivos.filter((v) => {
      const t = tarefaDoVinculo(v, tarefas);
      return t?.due_date && String(t.due_date) <= hoje && v.status !== "done";
    });

    const abertura = [
      `ABERTURA · ${new Date().toLocaleDateString("pt-BR")}`,
      bloco("Em andamento", andamento),
      bloco("Na fila", vinculosAtivos.filter((v) => v.status === "queued")),
      bloco("Aguardando insumo", aguardando),
    ].join("\n\n");

    const excecoes = [
      `EXCECOES · ${new Date().toLocaleDateString("pt-BR")}`,
      bloco("Bloqueadas", bloqueadas),
      bloco("Prazo critico (vence hoje ou venceu)", prazoCritico),
      bloco("Aprovacoes pendentes", vinculosAtivos.filter((v) => precisaDecisao(v))),
      incidentes.length
        ? `Falhas de execucao (${incidentes.length})\n` + incidentes.slice(0, 10).map((r) =>
            `- ${opDe(String(r.operator_id))?.display_name || "Um agente"} ${runEmPalavras(r.status)}${r.error ? ": " + falhaDaExecucao(r.error) : ""}`,
          ).join("\n")
        : "Falhas de execucao: nenhuma",
    ].join("\n\n");

    const fechamento = [
      `FECHAMENTO · ${agoraFechamento.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}`,
      blocoFeitoHoje,
      bloco("Em revisao (inclui feito sem evidencia)", emRevisao),
      bloco("Aguardando insumo", aguardando),
      bloco("Bloqueado", bloqueadas),
    ].join("\n\n");

    const semanal = [
      `SEMANA DO PILOTO · ate ${new Date().toLocaleDateString("pt-BR")}`,
      bloco("Concluidas com evidencia", vinculos.filter((v) => v.status === "done" && v.last_evidence)),
      bloco("Em revisao", emRevisao),
      bloco("Bloqueadas", bloqueadas),
      `Runs na semana: ${runs.length} · falhas/timeouts: ${incidentes.length}`,
      "Regra do piloto: feito so conta com evidencia verificavel.",
    ].join("\n\n");

    return { abertura, excecoes, fechamento, semanal };
  }, [vinculos, vinculosAtivos, runs, incidentes, tarefas, humanos, operadores, hoje, arquivoNoBanco]);


  const copiar = async (texto: string, rotulo: string) => {
    try {
      await navigator.clipboard.writeText(texto);
      toast.success(`${rotulo} copiado.`);
    } catch {
      toast.error("Não foi possível copiar.");
    }
  };

  /** As colunas do quadro, na ordem em que o trabalho anda. */
  const COLUNAS = [
    { id: "queued", titulo: "Na fila", cor: "bg-muted-foreground" },
    { id: "in_progress", titulo: "Em andamento", cor: "bg-info" },
    { id: "review", titulo: "Em revisão", cor: "bg-warning" },
    { id: "awaiting_input", titulo: "Aguardando insumo", cor: "bg-muted-foreground" },
    { id: "blocked", titulo: "Bloqueada", cor: "bg-destructive" },
    { id: "done", titulo: "Concluída", cor: "bg-success" },
  ] as const;

  /**
   * Atualizar de verdade: recarrega TODAS as consultas da área, não só a
   * lista visível. Um botão que atualiza metade da tela é pior que
   * nenhum, porque ensina a confiar num número que não mudou.
   */
  const atualizarTudo = async () => {
    setAtualizando(true);
    try {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["operador-vinculos"] }),
        queryClient.invalidateQueries({ queryKey: ["operador-runs"] }),
        queryClient.invalidateQueries({ queryKey: ["operadores-internos"] }),
        queryClient.invalidateQueries({ queryKey: ["operador-tarefas-disponiveis"] }),
        queryClient.invalidateQueries({ queryKey: ["operador-tarefas"] }),
        queryClient.invalidateQueries({ queryKey: ["agente-runs"] }),
        queryClient.invalidateQueries({ queryKey: ["agente-trilha"] }),
      ]);
      const keys = ["operador-vinculos", "operador-runs", "operadores-internos", "operador-tarefas-disponiveis", "operador-tarefas"];
      if (keys.some(key => queryClient.getQueryCache().findAll({ queryKey: [key] }).some(query => query.state.status === "error"))) {
        toast.error("Parte do quadro não pôde ser atualizada. Os últimos dados continuam visíveis.");
      } else toast.success("Quadro atualizado.");
    } finally {
      setAtualizando(false);
    }
  };

  const reconciliarExecucoes = async () => {
    if (reconciliando || profile?.role !== "admin") return;
    setReconciliando(true);
    try {
      const result = await supabase.rpc("operator_maintenance_tick");
      if (result.error) throw result.error;
      await atualizarTudo();
      toast.success("Reconciliação registrada. Histórico preservado.");
    } catch {
      toast.error("A reconciliação não foi concluída. Atualize o quadro antes de tentar novamente.");
    } finally { setReconciliando(false); }
  };

  /**
   * A mão humana no quadro. Passa pelo RPC, e não por update solto, para
   * gravar a MESMA trilha imutável das ações do agente: se a mão humana
   * escapasse da auditoria, "quem mudou isso?" ficaria sem resposta
   * justamente nos casos que mais importam.
   */
  /**
   * Entrega uma tarefa do Kanban a um agente.
   *
   * Era aqui que o ciclo travava: o botao antigo copiava o UUID para
   * alguem colar no grupo do Hermes. Isso nao e integracao, e digitacao —
   * e enquanto dependesse disso, o quadro ia continuar zerado. Agora o
   * painel coloca a tarefa na fila do agente, e ele puxa de la.
   *
   * `assigned_to` nao e tocado: oferecer trabalho a um agente nao tira a
   * tarefa de quem responde por ela.
   */
  const encaminharParaAgente = async (tarefaId: string, slug: string, nome: string) => {
    const { data, error } = await (supabase as any).rpc("operator_assign_task", {
      _operator_slug: slug,
      _kanban_task_id: tarefaId,
      _actor: profile?.full_name || "equipe",
      _note: null,
    });
    if (error) {
      toast.error(error.message || "Não foi possível encaminhar.");
      return;
    }
    toast.success(
      data?.ja_existia ? `Já estava na fila de ${nome}.` : `Na fila de ${nome}.`,
    );
    await atualizarTudo();
  };

  const moverVinculo = async (v: Vinculo, novoStatus: string) => {
    if (v.status === novoStatus) return;
    const { error } = await (supabase as any).rpc("operator_human_action", {
      _link_id: v.id,
      _new_status: novoStatus,
      _note: null,
      _resolve_approval: false,
    });
    if (error) {
      toast.error(error.message || "Não foi possível mover.");
      return;
    }
    if (novoStatus === "done") {
      // A régua vale para todos: concluir sem evidência vira revisão, e o
      // banco decide isso — a tela só conta o que aconteceu.
      toast.success(v.last_evidence ? "Movido para concluída." : "Sem evidência: foi para revisão.");
    } else {
      toast.success("Movido.");
    }
    await queryClient.invalidateQueries({ queryKey: ["operador-vinculos"] });
      queryClient.invalidateQueries({ queryKey: ["execucao-pedidos"] });
  };

  const resolverAprovacao = async (v: Vinculo) => {
    const { error } = await (supabase as any).rpc("operator_human_action", {
      _link_id: v.id, _new_status: null, _note: null, _resolve_approval: true,
    });
    if (error) { toast.error(error.message || "Não foi possível resolver."); return; }
    toast.success("Aprovação resolvida.");
    await queryClient.invalidateQueries({ queryKey: ["operador-vinculos"] });
      queryClient.invalidateQueries({ queryKey: ["execucao-pedidos"] });
  };

  const itensDoCartao = (v: Vinculo): ItemDeMenu[] => {
    const t = tarefaDoVinculo(v, tarefas);
    const itens: ItemDeMenu[] = [
      { rotulo: "Ver o agente", acao: () => setAgenteAberto(opDe(v.operator_id) ?? null) },
      {
        rotulo: "Copiar resumo",
        acao: () => void copiar(
          [nomeDoVinculo(v).texto, `operador: ${opDe(v.operator_id)?.display_name || "?"}`,
           `status: ${STATUS_ROTULO[v.status] || v.status}`, v.last_evidence ? `evidencia: ${v.last_evidence}` : null,
           v.next_step ? `proximo passo: ${v.next_step}` : null].filter(Boolean).join("\n"),
          "Resumo",
        ),
      },
    ];
    if (v.kanban_task_id) {
      // A conta da tarefa e de gente. Antes so dava para mexer nisso no
      // Kanban, e aqui o dono via "sem responsavel" sem ter o que fazer.
      itens.push({
        rotulo: t?.assigned_to ? "Trocar responsável humano" : "Definir responsável humano",
        acao: () => setResponsavelAberto({
          taskId: String(v.kanban_task_id),
          titulo: t?.title,
          atual: t?.assigned_to ?? null,
        }),
      });
      itens.push({ rotulo: "Copiar código da tarefa (uso técnico)", acao: () => void copiar(String(v.kanban_task_id), "Código") });
      // 16/12: arquivar não apaga nem muda status/prazo; pede motivo e fica no histórico (só admin).
      if (t && podeArquivar && !t.deleted_at) {
        itens.push(t.archived_at
          ? { rotulo: "Restaurar tarefa…", acao: () => setPedidoDeMotivo({ tipo: "restaurar", taskId: String(t.id), titulo: t.title }) }
          : { rotulo: "Arquivar tarefa…", acao: () => setPedidoDeMotivo({ tipo: "arquivar", taskId: String(t.id), titulo: t.title }) });
      }
      // Excluir aqui e excluir de verdade, pela mesma regra do Kanban: a tarefa
      // sai, o vinculo vira "encerrado" e o diario do cliente guarda o descarte.
      if (t) {
        itens.push({
          rotulo: "Excluir tarefa",
          acao: async () => {
            if (!window.confirm(`Excluir "${t.title}" de vez? Comentários, checklist e anexos vão junto; o diário do cliente guarda que ela foi descartada.`)) return;
            const r = await excluirTarefa({ id: String(t.id), title: t.title, project_id: t.project_id ?? null, source: t.source ?? null, ops_node_id: t.ops_node_id ?? null } as any, { motivo: "excluída pela Execução" });
            if (!r.ok) { toast.error(r.mensagem); return; }
            toast.success("Tarefa excluída. O vínculo do agente ficou como histórico.");
            for (const chave of ["operador-vinculos", "operador-tarefas", "operador-tarefas-disponiveis", "tasks", "execucao"]) void queryClient.invalidateQueries({ queryKey: [chave] });
          },
        });
      }
    }
    itens.push({ separador: true });
    for (const c of COLUNAS) {
      if (c.id === v.status) continue;
      itens.push({ rotulo: `Mover para ${c.titulo}`, acao: () => void moverVinculo(v, c.id) });
    }
    if (precisaDecisao(v)) {
      itens.push({ separador: true });
      itens.push({ rotulo: "Marcar aprovação como resolvida", acao: () => void resolverAprovacao(v) });
    }
    return itens;
  };

  /**
   * Os agentes agrupados pela área que o organograma define.
   *
   * A ordem dentro de cada bloco vem do display_order, que é o mesmo
   * número que o Hermes controla por operator_organize: quem manda na
   * apresentação é o dado, e não a ordem em que o banco devolveu.
   */
  /**
   * Quais áreas ficam abertas.
   *
   * Guardo as FECHADAS, e não as abertas: assim uma área que o Hermes
   * cadastrar amanhã nasce visível em vez de escondida por um estado que
   * não a conhecia.
   *
   * O padrão fecha quem não tem tarefa nenhuma. É o que encurta a tela sem
   * esconder trabalho: nove áreas paradas viravam nove blocos de rolagem
   * antes de chegar no que está andando.
   */
  const [areasFechadas, setAreasFechadas] = useState<Set<string>>(() => {
    try {
      const cru = localStorage.getItem(AREAS_FECHADAS);
      const lido = cru ? JSON.parse(cru) : null;
      return new Set(Array.isArray(lido) ? (lido as string[]) : []);
    } catch {
      return new Set<string>();
    }
  });
  const [escolheuSozinho, setEscolheuSozinho] = useState(false);

  const alternarArea = (area: string, todas?: string[]) => {
    setEscolheuSozinho(true);
    setAreasFechadas((antes) => {
      const proximo = new Set(antes);
      const decidido = alternarFechadas(proximo, area, todas);
      try {
        localStorage.setItem(AREAS_FECHADAS, JSON.stringify([...decidido]));
      } catch { /* sem armazenamento, vale só nesta sessão */ }
      return decidido;
    });
  };

  const agrupadosPorArea = useMemo(() => {
    const porArea = new Map<string, Operador[]>();
    for (const o of operadores) {
      const chave = o.area?.trim() || "Sem área definida";
      const atual = porArea.get(chave);
      if (atual) atual.push(o);
      else porArea.set(chave, [o]);
    }
    return [...porArea.entries()].sort(([a], [b]) =>
      a === "Sem área definida" ? 1 : b === "Sem área definida" ? -1 : a.localeCompare(b, "pt-BR"),
    );
  }, [operadores]);

  /**
   * Está fechada?
   *
   * Enquanto a pessoa não mexeu, vale o padrão: área sem tarefa nenhuma
   * nasce recolhida. Depois do primeiro clique, manda a escolha dela — até
   * para reabrir uma área vazia, se for isso que quiser.
   */
  const estaFechada = (area: string) =>
    areaComecaFechada(
      area,
      agrupadosPorArea.map(([nome, doGrupo]) => ({
        area: nome,
        tarefas: doGrupo.reduce((t, o) => t + numerosDoOperador(o.id).total, 0),
      })),
      areasFechadas,
      escolheuSozinho,
    );

  /**
   * 17/10 (dono: "ver eles trabalhando, o que está acontecendo"): o que cada
   * agente faz AGORA. Primeiro a execução aberta mais recente (a batida do
   * Hermes ou do Paperclip); sem ela, a tarefa em andamento mais recente.
   */
  const agoraDoAgente = useMemo(() => {
    const mapa = new Map<string, { texto: string; desde: string | null }>();
    for (const r of runs as any[]) {
      if (!["started", "progress", "review"].includes(r.status) || mapa.has(r.operator_id)) continue;
      // Execução sem batida há mais de 6 h não é "trabalhando agora": é presa, e aparece no relatório.
      const batida = new Date(r.heartbeat_at || r.started_at || 0).getTime();
      if (!Number.isFinite(batida) || Date.now() - batida > 6 * 3_600_000) continue;
      const texto = r.detail?.title || r.detail?.action || (r.status === "review" ? "Em revisão" : "Executando");
      mapa.set(r.operator_id, { texto: String(texto), desde: r.heartbeat_at || r.started_at || null });
    }
    const emAndamento = vinculosAtivos
      .filter((v) => v.status === "in_progress")
      .sort((a, b) => (a.updated_at < b.updated_at ? 1 : -1));
    for (const v of emAndamento) {
      if (mapa.has(v.operator_id)) continue;
      mapa.set(v.operator_id, { texto: tarefaDoVinculo(v, tarefas) ? nomeDoVinculo(v).texto : v.last_action || "Tarefa em andamento", desde: v.updated_at });
    }
    return mapa;
  }, [runs, vinculosAtivos, tarefas, operadores]);

  /** A faixa "Movimentação agora": as 8 coisas mais recentes, das execuções e das tarefas. */
  const movimentosDoOrganograma: MovimentoDoOrganograma[] = useMemo(() => {
    const nome = (id: string) => operadores.find((o) => o.id === id)?.display_name;
    const tomDe = (status: string): MovimentoDoOrganograma["tom"] =>
      ["started", "progress", "in_progress", "queued", "review"].includes(status) ? "andamento"
        : ["done", "finished", "succeeded", "success"].includes(status) ? "feito"
          : ["blocked", "failed", "error", "timeout"].includes(status) ? "bloqueado" : "outro";
    const lista: MovimentoDoOrganograma[] = [];
    for (const r of runs as any[]) {
      const agente = nome(r.operator_id);
      const quando = r.heartbeat_at || r.finished_at || r.started_at;
      if (!agente || !quando) continue;
      lista.push({ id: `run:${r.id}`, agenteId: r.operator_id, agente, quando, tom: tomDe(r.status), texto: String(r.detail?.title || r.detail?.action || r.error || "Execução") });
    }
    for (const v of vinculos) {
      const agente = nome(v.operator_id);
      if (!agente || !v.updated_at) continue;
      const oQue = v.block_reason || v.last_action || v.next_step || "Tarefa atualizada";
      lista.push({ id: `link:${v.id}`, agenteId: v.operator_id, agente, quando: v.updated_at, tom: tomDe(v.status), texto: tarefaDoVinculo(v, tarefas) ? nomeDoVinculo(v).texto : oQue });
    }
    return lista.sort((a, b) => (a.quando < b.quando ? 1 : -1)).slice(0, 8);
  }, [runs, vinculos, operadores, tarefas]);

  /** Os nós do organograma, montados dos operadores reais. */
  const nosDoOrganograma: NoDoOrganograma[] = useMemo(
    () => operadores.map((o) => {
      const n = numerosDoOperador(o.id);
      const agora = agoraDoAgente.get(o.id);
      return {
        id: o.id,
        nome: o.display_name,
        papel: o.scope,
        nivel: o.is_coordinator ? ("coordenador" as const) : ("operador" as const),
        ativo: o.status === "active",
        emAndamento: n.andamento,
        feitas: n.feitas,
        bloqueadas: n.bloqueadas,
        area: o.area,
        // O chefe aparece pelo NOME, nao pelo slug: quem le o organograma
        // procura "Augusto", nao "augusto-coord".
        chefe: o.parent_slug
          ? operadores.find((p) => p.slug === o.parent_slug)?.display_name ?? o.parent_slug
          : null,
        agora: agora ? agora.texto : null,
        agoraDesde: agora ? agora.desde : null,
        ultimaVez: o.last_run_at,
        funcao: o.role,
        origem: o.origem ?? null,
        aposentado: ["retired", "inactive"].includes(o.status),
        excluido: o.status === "inactive",
        porta: o.slug === "default",
      };
    }),
    [operadores, vinculosAtivos, agoraDoAgente],
  );

  /** Grava a ordem (e a área de quem mudou de área) e relê os agentes. Só o admin passa no banco. */
  const moverAgentes = async (itens: ItemDeOrdem[]) => {
    if (itens.length === 0) return;
    const { error } = await (supabase as any).rpc("operadores_reordenar", { _itens: itens });
    if (error) { toast.error(String(error.message || "").includes("SO_ADMIN") ? "Só o administrador organiza os agentes." : "Não foi possível mover o agente."); return; }
    await queryClient.invalidateQueries({ queryKey: ["operadores-internos"] });
  };
  /** As setas da janela de editar (o arrastar do celular): um passo dentro do grupo à vista. */
  const moverNaArea = async (id: string, sentido: -1 | 1) => {
    const o = operadores.find((x) => x.id === id);
    if (!o) return;
    const aVista = operadores.filter((x) => !["retired", "inactive"].includes(x.status) || x.id === id);
    const grupo = o.is_coordinator ? aVista.filter((x) => x.is_coordinator) : aVista.filter((x) => !x.is_coordinator && (x.area?.trim() || "") === (o.area?.trim() || ""));
    const lista = passoNoGrupo(grupo, id, sentido);
    if (!lista) { toast.info(sentido < 0 ? "Já é o primeiro da área." : "Já é o último da área."); return; }
    await moverAgentes(ordemParaGravar(lista, id));
  };

  /** A última ação real de cada agente, com prova (lateral). */
  const funcionando = useMemo(
    () => ultimasAcoesReais(operadores, vinculos, (v) => nomeDoVinculo(v).texto),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [operadores, vinculos, tarefas],
  );

  if (!["admin", "manager", "design", "traffic"].includes(profile?.role || "")) {
    return <EstadoVazio icone={<ShieldAlert className="h-5 w-5" />} titulo="Esta área é da equipe." />;
  }
  if (flag === "off") {
    return (
      <div className="min-w-0 space-y-5">
        <CabecalhoDePagina titulo="Execução" />
        <EstadoVazio
          icone={<PauseCircle className="h-5 w-5" />}
          titulo="A camada de operadores está desligada."
          descricao={<>Flag <code>operators_layer</code>. Nada foi apagado; religar a flag traz tudo de volta.</>}
        />
      </div>
    );
  }
  if (flag === "erro" || (flag === undefined && flagFalhou)) {
    // A distinção que faltava: não é "desligada", é "não consegui ler".
    return (
      <div className="min-w-0 space-y-5">
        <CabecalhoDePagina titulo="Execução" />
        <EstadoDeErro
          titulo="Não consegui ler a configuração desta área."
          descricao="Isso não quer dizer que ela esteja desligada. Costuma acontecer nos primeiros minutos depois que as tabelas nascem, enquanto a API ainda não as enxerga. Se persistir, confira se a migration dos operadores foi aplicada."
          acao={
            <button type="button" className={botao.secundario} disabled={lendoFlag} onClick={() => void relerFlag()}>
              Tentar de novo
            </button>
          }
        />
      </div>
    );
  }
  if (flag === undefined) {
    // Primeira leitura: esqueleto no lugar da tela, sem piscar números zerados.
    return (
      <div className="min-w-0 space-y-5">
        <CabecalhoDePagina titulo="Execução" />
        <Carregando forma="aba" rotulo="Carregando a execução" />
      </div>
    );
  }

  /**
   * O cartão do trabalho (15/10, dono: "parecem grudados; separe, igual é no
   * Trello, mais visual e mais simples; se eu quiser ver alguma coisa, eu
   * clico nele e abre"). À vista: estado, título, cliente, agente, prazo e um
   * aviso só. O resto (humano, última ação, evidência, próximo passo,
   * bloqueio) fica em "ver mais", sem abrir a tarefa.
   */
  const COR_DO_ESTADO: Record<string, string> = {
    done: "bg-success", blocked: "bg-destructive", review: "bg-warning", awaiting_input: "bg-warning", in_progress: "bg-info", queued: "bg-muted-foreground/60",
  };
  const PASTEL_DO_ESTADO: Record<string, string> = {
    done: "bg-muted text-success", blocked: "bg-danger-soft text-destructive", review: "bg-warning-soft text-warning", awaiting_input: "bg-warning-soft text-warning", in_progress: "bg-info-soft text-info",
  };
  const Cartao = ({ v }: { v: Vinculo }) => {
    const t = tarefaDoVinculo(v, tarefas);
    const op = opDe(v.operator_id);
    const destacado = v.id === vinculoAlvo;
    const prazoVencido = t?.due_date && String(t.due_date) <= hoje && v.status !== "done";
    const origem = origemDaExecucao(v);
    const nome = nomeDoVinculo(v);
    const parado = !encerrado(v) && ["blocked", "awaiting_input", "review", "queued"].includes(v.status) && diasParado(v) >= 3;
    const aviso = v.block_reason && !encerrado(v)
      ? { tom: "text-destructive", texto: `bloqueio: ${falarComoGente(v.block_reason).humano}` }
      : parado
        ? { tom: "text-warning", texto: `parado há ${diasParado(v)} dias${v.status === "awaiting_input" ? ": o agente espera uma resposta sua" : v.status === "review" ? ": esperando sua revisão" : v.status === "queued" ? ": na fila, nenhum agente pegou" : ""}` }
        : encerrado(v)
          ? { tom: "text-muted-foreground", texto: t?.archived_at ? `encerrado: tarefa arquivada em ${dataCurta(t.archived_at)}` : "encerrado: tarefa concluída, arquivada ou excluída" }
          : null;
    // 16/12: data REAL de conclusão (completed_at); concluída antes do registro aparece "sem data registrada".
    const conclusao = t && arquivoNoBanco ? rotuloConclusao(t) : "";
    const temMais = !!(v.last_action || v.last_evidence || v.next_step || nome.codigo || t?.project?.name);
    return (
      <div
        ref={destacado ? destacadoRef : undefined}
        /* Clicar ABRE a tarefa. O cartão só tinha menu de botão direito:
           quem clicava normalmente não via nada acontecer, e a conclusão
           natural era que o quadro estava quebrado. */
        onClick={() => {
          const id = v.kanban_task_id ?? (v as any).painel_task_id;
          if (id) setTarefaAberta(tarefas.get(String(id)) ?? { id });
        }}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key !== "Enter" && e.key !== " ") return;
          e.preventDefault();
          const id = v.kanban_task_id ?? (v as any).painel_task_id;
          if (id) setTarefaAberta(tarefas.get(String(id)) ?? { id });
        }}
        onContextMenu={(e) => { e.preventDefault(); setMenuCartao({ x: e.clientX, y: e.clientY, v }); }}
        className={juntar(
          superficie.painel, "flex h-full min-w-0 cursor-pointer flex-col p-5 transition-colors hover:bg-muted/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          destacado && "ring-2 ring-primary/50",
        )}
      >
        {/* v4 (15/11, passada estrutural): cartão de quadro como nas referências: selo pastel do estado, título, cliente, e no pé a pessoa, o prazo em ficha e as ações em círculo. A data da atualização foi para o "ver mais". */}
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <span className={juntar(etiqueta, "h-6 px-2.5", PASTEL_DO_ESTADO[v.status] || "bg-muted text-muted-foreground")}>
            <span className={juntar("mr-1.5 h-1.5 w-1.5 shrink-0 rounded-full", COR_DO_ESTADO[v.status] || "bg-muted-foreground/60")} aria-hidden="true" />
            {STATUS_ROTULO[v.status] || v.status}
          </span>
          {origem !== "interno" && (
            <span className={juntar(etiqueta, "h-6 px-2.5", origem === "aguardando_almir" ? "bg-warning-soft text-warning" : "bg-danger-soft text-destructive")}>
              {ROTULO_ORIGEM[origem]}
            </span>
          )}
        </div>

        {/* 26/10: "Cliente · Área" e o assunto (lê-se "Cliente · Área · assunto"); o código fica em "ver mais". */}
        <p className="mt-3 line-clamp-2 text-[15px] font-semibold leading-5 tracking-[-0.01em] text-foreground">
          {nome.assunto}
        </p>
        <p className="mt-1 truncate text-[12px] leading-4 text-muted-foreground" title={nome.texto}>{nome.cliente} · {nome.area}</p>

        {aviso && <p className={juntar("mt-2 line-clamp-2 text-[12px] leading-4", aviso.tom)}>{aviso.texto}</p>}
        {conclusao && <p className="mt-1 text-[12px] leading-4 text-muted-foreground" data-conclusao-real="">{conclusao}</p>}

        <div className="mt-auto flex min-w-0 items-center gap-2 pt-4 text-[12px] text-muted-foreground">
          <span className="inline-flex min-w-0 items-center gap-2" title={`humano: ${t?.assigned_to ? humanos.get(String(t.assigned_to)) || "?" : "sem responsável"}`}>
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-muted text-[11px] font-semibold text-muted-foreground" aria-hidden="true">{(op?.display_name || "?").slice(0, 1)}</span>
            <span className="truncate">{op?.display_name || "?"}</span>
          </span>
          {t?.due_date && (
            <span className={juntar("inline-flex h-6 shrink-0 items-center rounded-full border px-2 tabular-nums", prazoVencido ? "border-destructive/40 bg-danger-soft font-semibold text-destructive" : "border-border")} title="prazo">
              <Clock className="mr-1 h-3 w-3" aria-hidden="true" /> {String(t.due_date).split("-").reverse().slice(0, 2).join("/")}
            </span>
          )}
          <span className="ml-auto flex shrink-0 items-center gap-1">
            {precisaDecisao(v) && (
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); void abrirDecisaoDoVinculo(v.id); }}
                className="inline-flex h-8 items-center rounded-full bg-primary px-3 text-[12px] font-semibold text-primary-foreground hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                title="aprovação necessária: decidir"
              >
                <ShieldAlert className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> decidir
              </button>
            )}
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); setDiarioAberto({ linkId: v.id, titulo: nome.texto }); }}
              className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-muted text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              title="Diário: conversar com o agente nesta execução (instrução, contexto, correção)"
              aria-label="diário"
            >
              <MessageSquareReply className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </span>
        </div>

        {temMais && (
          <details
            className="mt-3"
            /* Abrir o detalhe NÃO pode abrir a tarefa: o cartão inteiro é
               clicável, e o clique aqui é outra intenção. */
            onClick={(e) => e.stopPropagation()}
          >
            <summary className="cursor-pointer list-none text-[11px] text-muted-foreground marker:hidden hover:text-foreground">ver mais</summary>
            <div className="mt-1.5 space-y-1.5 text-[12px] text-muted-foreground">
              <p>atualizado {dataCurta(v.updated_at)} · humano: <span className="font-medium text-foreground/80">{t?.assigned_to ? humanos.get(String(t.assigned_to)) || "?" : "sem responsável"}</span>{t?.project?.name ? ` · projeto ${t.project.name}` : ""}{nome.codigo ? ` · código ${nome.codigo}` : ""}</p>
              {v.last_action && <p className="text-foreground/85">{falarComoGente(v.last_action).humano}</p>}
              {v.last_evidence && (() => {
                // Traduz UMA vez: o cartão é redesenhado a cada atualização da fila.
                const ev = falarComoGente(v.last_evidence);
                return (
                  /* A evidência em português, com o log de máquina guardado atrás de
                     um toque. Traduzir é para dar de LER; apagar o original seria
                     trocar um problema por outro pior. */
                  <details>
                    <summary className="cursor-pointer list-none marker:hidden">
                      <span className="break-words">
                        evidência: {v.last_evidence.startsWith("http")
                          ? <a className="break-all text-primary underline" href={v.last_evidence} target="_blank" rel="noopener noreferrer">{v.last_evidence}</a>
                          : ev.humano}
                      </span>
                      {ev.temDetalheTecnico && <span className="ml-1 whitespace-nowrap text-[11px] text-primary/80 underline">detalhe técnico</span>}
                    </summary>
                    {ev.temDetalheTecnico && (
                      <p className={juntar(superficie.poco, "mt-1 break-all p-2 font-mono text-[11px] leading-relaxed text-muted-foreground")}>
                        {ev.original}
                      </p>
                    )}
                  </details>
                );
              })()}
              {v.next_step && <p>próximo passo: {falarComoGente(v.next_step).humano}</p>}
            </div>
          </details>
        )}
      </div>
    );
  };

  /** Lista de vínculos: cartões separados (grade nas listas, pilha nas colunas do quadro). */
  /* "Precisa de você" na mesa de decisão (15/10/2026, pedido do dono): um vínculo por vez, em
     cartão grande. Não há o que aprovar aqui (só nos selos de decisão): o botão principal é
     Responder (abre o diário do agente) ou Decidir; o item sai da mesa quando o estado muda. */
  /* 16/10 (dono: "não tem algo tipo concluir, aprovar ou não aprovar"; "o bloqueado não tem
     informação"): em revisão, a mesa decide de verdade (aprovar e concluir, pedir ajuste,
     reprovar), com o porquê no diário; travada mostra o caminho desenhado e, quando foi só o
     agente que parou de dar sinal, o botão Retomar. */
  const decidirVinculo = async (item: ItemDaMesa, decisao: DecisaoDaMesa, nota: string): Promise<boolean> => {
    if (decisao === "adiado") return false;
    // 19/10: no travado, o "ajuste" da mesa é a resposta ao agente, escrita no próprio cartão.
    const doVinculo = vinculos.find((x) => x.id === item.id);
    if (decisao === "ajuste" && doVinculo && (doVinculo.status === "blocked" || doVinculo.status === "awaiting_input")) return responderVinculo(doVinculo, nota);
    const quem = profile?.full_name || "a equipe";
    const plano = decisao === "aprovado"
      ? { status: "done", nota: `Aprovado por ${quem}.`, entrada: "aprovacao", corpo: nota || "Aprovado. Pode concluir.", resolver: true }
      : decisao === "ajuste"
        ? { status: "in_progress", nota: `Ajuste pedido por ${quem}: ${nota}`.slice(0, 900), entrada: "pedido_revisao", corpo: nota, resolver: false }
        : { status: "in_progress", nota: `Reprovado por ${quem}: ${nota}`.slice(0, 900), entrada: "rejeicao", corpo: nota || "Reprovado. Refazer.", resolver: false };
    const { data, error } = await (supabase as any).rpc("operator_human_action", { _link_id: item.id, _new_status: plano.status, _note: plano.nota, _resolve_approval: plano.resolver });
    if (error) { toast.error(error.message || "Não foi possível decidir."); return false; }
    if (profile?.id && plano.corpo) {
      const r = await (supabase as any).from("operator_participations").insert({ task_link_id: item.id, author_kind: "humano", author_id: profile.id, entry_type: plano.entrada, title: null, body: plano.corpo, attachments: [] });
      if (r.error) toast.error(`A decisão valeu, mas não ficou no diário: ${r.error.message}`);
    }
    const final = (Array.isArray(data) ? data[0] : data)?.status;
    toast.success(decisao === "aprovado" ? (final === "done" ? "Aprovada e concluída." : "Aprovada. Sem comprovação, foi para revisão antes de fechar.") : decisao === "ajuste" ? "Ajuste pedido: voltou para o agente." : "Reprovada: voltou para o agente refazer.");
    void queryClient.invalidateQueries({ queryKey: ["operador-vinculos"] });
    void queryClient.invalidateQueries({ queryKey: ["execucao-pedidos"] });
    return true;
  };
  /* 16/10 (dono: "configurar controle, mas controle do quê? o quê, por quê, onde afeta, o resultado";
     "o agente ainda não anexa a imagem, por quê?"; "se eu aprovar, ele já tem que começar a fazer"):
     pedidos de um toque que vão para o diário como instrução, e Aprovar e seguir, que devolve a
     tarefa para a fila do agente com a autorização (ele executa e volta com o resultado pronto). */
  const PEDIDOS_AO_AGENTE: Record<string, { titulo: string; corpo: string }> = {
    prova: { titulo: "Traga a prova", corpo: "Anexe aqui a entrega pronta: todas as imagens finais em alta qualidade (todas as peças, na ordem), ou o PDF/documento, ou o print do que foi feito. Sem a prova eu não consigo aprovar." },
    explicacao: { titulo: "Explique a tarefa", corpo: "Me explique em português simples, numa mensagem curta: o que é esta tarefa, por que ela existe, onde ela afeta (cliente, conta, site, campanha) e qual resultado ela vai trazer. Depois siga o trabalho." },
  };
  const pedirAoAgente = async (v: Vinculo, qual: keyof typeof PEDIDOS_AO_AGENTE) => {
    if (!profile?.id) return;
    const p = PEDIDOS_AO_AGENTE[qual];
    const r = await (supabase as any).from("operator_participations").insert({ task_link_id: v.id, author_kind: "humano", author_id: profile.id, entry_type: "instrucao", title: p.titulo, body: p.corpo, attachments: [] });
    if (r.error) { toast.error(r.error.message); return; }
    toast.success(qual === "prova" ? "Pedido enviado: o agente vai anexar a entrega aqui." : "Pedido enviado: o agente vai explicar o quê, o porquê e o resultado.");
  };
  /* 26/10 (diagnóstico: "Pode seguir" e "Aprovado: pode seguir" gravavam instrução e devolviam o
     vínculo para a fila; cada toque virava ~100 comentários e um pedido novo ao Revisor; aprovar
     gerava conversa, não trabalho): a decisão é gravada UMA vez, respondendo ao pedido do agente
     (reply_to_entry_id), e libera a execução do único dono do vínculo, sem reenfileirar. Se o
     vínculo já está com quem executa, só registra. */
  const decidirELiberar = async (v: Vinculo, titulo: string, corpo: string, ok: string): Promise<boolean> => {
    if (!profile?.id) { toast.error("Entre de novo para decidir."); return false; }
    try {
      const r = await registrarDecisaoDoDono(supabase as unknown as ClienteDaDecisao, { linkId: v.id, status: v.status, autorId: profile.id, quem: profile?.full_name || "a equipe", titulo, corpo });
      toast.success(r.repetida ? "Essa decisão já estava registrada: nada foi repetido." : r.liberou ? ok : "Decisão registrada: o dono já está executando.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível decidir.");
      return false;
    }
    void queryClient.invalidateQueries({ queryKey: ["operador-vinculos"] });
    void queryClient.invalidateQueries({ queryKey: ["diario", v.id] });
    return true;
  };
  const aprovarESeguir = async (v: Vinculo): Promise<boolean> =>
    decidirELiberar(v, "Aprovado: pode seguir", "Aprovado. Pode executar e voltar com o resultado pronto, com a prova.", "Aprovado: a execução foi liberada para o dono da tarefa.");

  /* 19/10 (dono: "responder e destravar está complexo demais, nem sei o que responder; não tem
     aprovar ali"): o travado decide com um toque. Pode seguir libera o dono com a autorização
     de usar o melhor julgamento; Encerrar fecha sem continuar. 26/10: sem pedir revisor nem
     reenfileirar (a decisão é uma só, respondendo ao pedido do agente). */
  const podeSeguir = async (v: Vinculo): Promise<boolean> =>
    decidirELiberar(v, "Pode seguir", "Pode seguir com o seu melhor julgamento e voltar com o resultado pronto, com a prova.", "Liberado: o dono da tarefa segue e volta com o resultado.");
  /* 19/10 (dono: "eu respondo e já resolvo ali mesmo, sem precisar ir para outro lugar"): a
     resposta escrita no cartão volta a tarefa para a fila do agente e entra no diário. */
  const responderVinculo = async (v: Vinculo, texto: string): Promise<boolean> => {
    const quem = profile?.full_name || "a equipe";
    const { error } = await (supabase as any).rpc("operator_human_action", { _link_id: v.id, _new_status: "queued", _note: `Resposta de ${quem}: ${texto}`.slice(0, 900), _resolve_approval: true });
    if (error) { toast.error(error.message || "Não foi possível responder."); return false; }
    if (profile?.id) {
      const r = await (supabase as any).from("operator_participations").insert({ task_link_id: v.id, author_kind: "humano", author_id: profile.id, entry_type: "resposta_insumo", title: "Resposta do dono", body: texto, attachments: [] });
      if (r.error) toast.error(`A resposta valeu, mas não ficou no diário: ${r.error.message}`);
    }
    toast.success("Resposta enviada: o agente recebe na fila dele e segue.");
    void queryClient.invalidateQueries({ queryKey: ["operador-vinculos"] });
    return true;
  };
  const encerrarVinculo = async (v: Vinculo): Promise<boolean> => {
    const quem = profile?.full_name || "a equipe";
    const { error } = await (supabase as any).rpc("operator_human_action", { _link_id: v.id, _new_status: "done", _note: `Encerrada por ${quem}: não continuar.`, _resolve_approval: true });
    if (error) { toast.error(error.message || "Não foi possível encerrar."); return false; }
    if (profile?.id) await (supabase as any).from("operator_participations").insert({ task_link_id: v.id, author_kind: "humano", author_id: profile.id, entry_type: "decisao", title: null, body: "Encerrada: não continuar.", attachments: [] });
    toast.success("Encerrada: saiu da lista.");
    void queryClient.invalidateQueries({ queryKey: ["operador-vinculos"] });
    return true;
  };

  const retomarVinculo = async (v: Vinculo): Promise<boolean> => {
    const { error } = await (supabase as any).rpc("operator_human_action", { _link_id: v.id, _new_status: "queued", _note: "Retomar do ponto em que parou.", _resolve_approval: false });
    if (error) { toast.error(error.message || "Não foi possível retomar."); return false; }
    toast.success("Voltou para a fila: o agente retoma do ponto em que parou.");
    void queryClient.invalidateQueries({ queryKey: ["operador-vinculos"] });
    return true;
  };

  const itensDosVinculos = (lista: Vinculo[]): ItemDaMesa[] => lista.map((v) => {
    const t = tarefaDoVinculo(v, tarefas);
    const cliente = t?.project?.client;
    const nome = nomeDoVinculo(v);
    const nomeCliente = cliente ? nome.cliente : "Operação interna";
    const op = opDe(v.operator_id);
    const decidir = precisaDecisao(v);
    // A mesa mostra o cliente em cima; o título leva "Área · assunto" (lê-se "Cliente · Área · assunto").
    const titulo = nome.semCliente;
    const prazoVencido = t?.due_date && String(t.due_date) <= hoje && v.status !== "done";
    const travada = v.status === "blocked" || v.status === "awaiting_input";
    const emRevisao = !decidir && v.status === "review";
    const motivo = travada ? motivoParaGente(v.block_reason) : null;
    const fala = motivo ? motivo.texto : v.block_reason ? falarComoGente(v.block_reason).humano : v.last_action ? falarComoGente(v.last_action).humano : null;
    const idTarefa = v.kanban_task_id ?? (v as any).painel_task_id;
    // 16/10 (dono: "o que foi feito de fato? quando é arte, quando são lâminas"): o tipo da entrega
    // e a prova, em vez do texto técnico do agente.
    const tipoDaTarefa = tipoDaEntrega((t as any)?.delivery_type, t?.title);
    const provaVisual = Boolean(v.last_evidence && destinoDaEvidencia(String(v.last_evidence)));
    const feito = oQueFoiFeito({ status: v.status, tipo: tipoDaTarefa, temImagem: provaVisual && /\.(png|jpe?g|webp|gif)/i.test(String(v.last_evidence)), temProva: Boolean(v.last_evidence) });
    const fechada = encerrado(v);
    return {
      id: v.id,
      tipo: fechada ? "Cancelada ou encerrada" : decidir ? "Precisa da sua decisão" : v.status === "blocked" ? "Travada" : v.status === "awaiting_input" ? "Esperando resposta sua" : `${tipoDaTarefa ? `${tipoDaTarefa.charAt(0).toUpperCase()}${tipoDaTarefa.slice(1)} · ` : ""}${STATUS_ROTULO[v.status] || v.status}`,
      tomDoTipo: fechada ? undefined : v.status === "blocked" ? "perigo" : "aviso",
      // A prova em destaque (imagem, print, PDF), que abre ali mesmo para aprovar com contexto.
      midia: (emRevisao || travada) && !fechada ? <ProvaDaEntrega linkId={v.id} ultimaProva={v.last_evidence} aoConversar={() => setDiarioAberto({ linkId: v.id, titulo: nome.texto, aba: "hermes" })} /> : undefined,
      cliente: nomeCliente,
      avatar: <FotoDoCliente nome={nomeCliente} clienteId={cliente?.id ? String(cliente.id) : null} tamanho="sm" />,
      titulo,
      // Travada: o motivo já aparece no desenho ("Parou aqui"); não repete em cima.
      mensagem: fechada
        ? t?.archived_at
          ? `A tarefa foi arquivada em ${dataCurta(t.archived_at)}. Esta execução ficou sobrando e pode sair da lista.`
          : "A tarefa foi cancelada, arquivada ou excluída no Kanban. Esta execução ficou sobrando e pode sair da lista."
        : travada ? null : fala,
      passo: travada || emRevisao ? null : v.next_step ? falarComoGente(v.next_step).humano : null,
      diagrama: travada || emRevisao
        ? <div className="space-y-4">
          {/* 26/10: dono (um só), o que espera de você e o que já foi entregue com prova. */}
          <DonoDaTarefa linkId={v.id} agente={op?.display_name || "Agente sem nome"} />
          {/* Para que serve: o quê, por quê e o resultado, da descrição da tarefa. */}
          <div>
            <p className="text-[12px] font-semibold text-foreground">Sobre esta tarefa</p>
            {(t as any)?.description
              ? <p className="mt-1 line-clamp-4 whitespace-pre-line text-[13px] leading-6 text-foreground/90" title={leituraSimples(String((t as any).description)).resumo}>{leituraSimples(String((t as any).description)).resumo}</p>
              : <p className="mt-1 text-[13px] text-muted-foreground">O agente não explicou o quê, o porquê e o resultado esperado. <button type="button" className="text-primary underline-offset-2 hover:underline" onClick={() => void pedirAoAgente(v, "explicacao")}>Pedir explicação</button></p>}
          </div>
          <CaminhoDaTarefa feito={feito} parou={travada ? fala : null} destrava={v.next_step ? falarComoGente(v.next_step).humano : null} esperaRevisao={emRevisao} />
        </div>
        : undefined,
      sinais: [
        { icone: <Bot className="h-3 w-3" />, texto: op?.display_name || "agente" },
        ...(diasParado(v) >= 1 ? [{ icone: <PauseCircle className="h-3 w-3" />, texto: `parado há ${diasParado(v)} ${diasParado(v) === 1 ? "dia" : "dias"}`, tom: (diasParado(v) >= 3 ? "aviso" : "neutro") as "aviso" | "neutro" }] : []),
        ...(t?.due_date ? [{ icone: <Clock className="h-3 w-3" />, texto: `prazo ${String(t.due_date).split("-").reverse().slice(0, 2).join("/")}`, tom: (prazoVencido ? "perigo" : "neutro") as "perigo" | "neutro" }] : []),
        ...(t && arquivoNoBanco && rotuloConclusao(t) ? [{ icone: <CheckCircle2 className="h-3 w-3" />, texto: rotuloConclusao(t).toLowerCase(), tom: "neutro" as const }] : []),
      ],
      detalhes: <div className="space-y-2 text-[13px]">
        <p>Responsável humano: <span className="text-foreground">{t?.assigned_to ? humanos.get(String(t.assigned_to)) || "?" : "sem responsável"}</span> · agente <span className="text-foreground">{op?.display_name || "?"}</span> · atualizado em {dataCurta(v.updated_at)}{nome.codigo ? <> · código <span className="text-foreground">{nome.codigo}</span></> : null}</p>
        {v.last_action && <p>O que o agente disse por último: <span className="text-foreground">{leituraSimples(String(v.last_action)).resumo}</span></p>}
        {v.next_step && <p>Próximo passo: <span className="text-foreground">{leituraSimples(String(v.next_step)).resumo}</span></p>}
        {/* A prova abre ali mesmo (imagem, documento, site ou tela do painel), sem trocar de tela. */}
        {v.last_evidence && (destinoDaEvidencia(String(v.last_evidence)) ? <div className="max-w-sm"><EvidenciaVisual url={String(v.last_evidence)} nome="Abrir a prova" /></div> : <p>Prova: <span className="text-foreground">{leituraSimples(String(v.last_evidence)).resumo}</span></p>)}
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <button type="button" className="text-primary underline-offset-2 hover:underline" onClick={() => setDiarioAberto({ linkId: v.id, titulo: nome.texto })}>Ver o diário completo</button>
          {idTarefa ? <button type="button" className="inline-flex items-center text-primary underline-offset-2 hover:underline" onClick={() => setTarefaAberta(tarefas.get(String(idTarefa)) ?? { id: idTarefa })}><SquareArrowOutUpRight className="mr-1 h-3.5 w-3.5" aria-hidden="true" />Abrir a tarefa</button> : null}
          {/* 16/12: duplicada ou sem sentido sai de "Precisa de você" sem excluir; motivo obrigatório, só admin. */}
          {podeArquivar && t && !t.deleted_at && !t.archived_at ? <button type="button" className="text-muted-foreground underline-offset-2 hover:text-foreground hover:underline" onClick={() => setPedidoDeMotivo({ tipo: "arquivar", taskId: String(t.id), titulo: t.title })}>Arquivar a tarefa</button> : null}
        </p>
      </div>,
      podeAjuste: emRevisao || travada,
      podeRejeitar: emRevisao,
      rejeitarPedeMotivo: true,
      ...(travada ? {
        rotuloAjuste: "Enviar resposta",
        textosDoAjuste: { botao: "Responder", campo: "Sua resposta ao agente (ele recebe na hora)" },
        sugestoesAjuste: ["Já liberei o acesso, pode tentar de novo", "Siga com o seu melhor julgamento", "Faça só a parte que não depende de mim", "Não fazer isso agora"],
      } : {}),
      /* 19/10 (dono: "fica rodando e não aprova"; "só o que realmente importa"): o que resolve roda
         pela mesa (mostra que salva e o cartão sai na hora); no rodapé ficam no máximo quatro botões. */
      acaoPrincipal: decidir
        ? { rotulo: "Decidir", icone: <ShieldAlert className="h-4 w-4" />, aoClicar: () => void abrirDecisaoDoVinculo(v.id) }
        : emRevisao ? undefined
          : travada && motivo?.retomavel ? { rotulo: "Retomar", icone: <RotateCcw className="h-4 w-4" />, aoClicar: () => retomarVinculo(v) }
            : travada ? { rotulo: "Pode seguir", icone: <Play className="h-4 w-4" />, aoClicar: () => podeSeguir(v) }
              : { rotulo: "Responder", icone: <MessageSquareReply className="h-4 w-4" />, aoClicar: () => setDiarioAberto({ linkId: v.id, titulo: nome.texto }) },
      acoes: [
        ...(emRevisao ? [{ rotulo: "Aprovar e seguir", icone: <Play className="h-4 w-4" />, tom: "sucesso" as const, dica: "Aprova e devolve para o agente executar e trazer pronto", aoClicar: () => aprovarESeguir(v) }] : []),
        ...(travada ? [
          { rotulo: "Concluir", icone: <CheckCircle2 className="h-4 w-4" />, tom: "sucesso" as const, dica: "Fecha a tarefa: está resolvida", aoClicar: () => decidirVinculo({ id: v.id } as ItemDaMesa, "aprovado", "Concluída por você.") },
          { rotulo: "Encerrar", icone: <XCircle className="h-4 w-4" />, tom: "discreto" as const, dica: "Encerra sem continuar", aoClicar: () => encerrarVinculo(v) },
        ] : []),
      ],
      extras: <>
        {emRevisao && !v.last_evidence && <button type="button" onClick={() => void pedirAoAgente(v, "prova")} title="Pede ao agente para anexar a entrega pronta" aria-label="Pedir a prova" className={juntar(botao.discreto, "h-11 px-3")}><ImagePlus className="h-4 w-4 sm:mr-1.5" aria-hidden="true" /><span className="hidden sm:inline">Pedir a prova</span></button>}
        {emRevisao && <button type="button" onClick={() => setDiarioAberto({ linkId: v.id, titulo: nome.texto })} title="Escrever ao agente ou ler o diário" aria-label="Diário" className={juntar(botao.discreto, "h-11 px-3")}><MessageSquareReply className="h-4 w-4 sm:mr-1.5" aria-hidden="true" /><span className="hidden sm:inline">Diário</span></button>}
        {/* Acesso na Meta é clique do dono: o atalho abre o Gerenciador de Negócios. */}
        {travada && falaDaMeta(`${v.block_reason || ""} ${v.next_step || ""}`) && <a href="https://business.facebook.com/settings" target="_blank" rel="noopener noreferrer" title="Liberar a conta ou a Página para a Aceleriq (Atribuir parceiro)" aria-label="Abrir a Meta" className={juntar(botao.discreto, "h-11 px-3")}><ExternalLink className="h-4 w-4 sm:mr-1.5" aria-hidden="true" /><span className="hidden sm:inline">Abrir a Meta</span></a>}
      </>,
    };
  });

  /** Peso de cada estado na mesa: aprovação e entrega pronta antes de resposta e trava. */
  const pesoDaDecisao = (v: Vinculo) => (precisaDecisao(v) ? 0 : v.status === "review" ? 1 : v.status === "awaiting_input" ? 2 : 3);
  const esperandoVoce = vinculosVisiveis
    .filter((v) => ["review", "awaiting_input", "blocked"].includes(v.status) || precisaDecisao(v))
    .map((v) => ({ v, nome: nomeDoVinculo(v) }))
    // Agrupado por cliente; o cliente com a decisão mais urgente vem primeiro.
    .sort((a, b) => {
      return a.nome.cliente.localeCompare(b.nome.cliente, "pt-BR") || pesoDaDecisao(a.v) - pesoDaDecisao(b.v) || (a.v.updated_at < b.v.updated_at ? 1 : -1);
    })
    .map((x) => x.v);

  /*
   * 26/10 (dono: "Trabalho pesa, trava"; "quando eu clico em algumas coisas, está bem bugado"):
   * Cartao e ListaDeCartoes nascem dentro da tela, e usados como <Cartao /> viravam um TIPO novo a
   * cada desenho. A cada releitura (10 s) o React desmontava e remontava os 300 cartões (42 mil
   * desmontagens em 30 s, medido), o "ver mais" aberto fechava sozinho e o clique que caía no meio
   * da troca se perdia. Agora são chamados como função (o React só compara o que mudou) e a lista
   * desenha um lote por vez (ListaPaginada, com "Mostrar mais").
   */
  const ListaDeCartoes = ({ lista, rotulo, pilha = false }: { lista: Vinculo[]; rotulo: string; pilha?: boolean }) => (
    <ListaPaginada
      itens={lista}
      rotulo={rotulo}
      passo={pilha ? 25 : 48}
      chave={(v) => v.id}
      className={pilha ? "space-y-2" : "grid gap-2.5 sm:grid-cols-2 2xl:grid-cols-3"}
      classeDoItem="min-w-0"
      garantir={vinculoAlvo ? (v) => v.id === vinculoAlvo : undefined}
      desenhar={(v) => Cartao({ v })}
    />
  );

  /* O que pede a sua atencao, em frases e na ordem de urgencia. Seis
     caixinhas com numero soltavam sete numeros na cara sem dizer o que
     fazer com eles; aqui cada linha e uma coisa para decidir e leva
     para a visao certa com um toque. */
  const linhasDeAtencao: Array<{ chave: string; texto: string; tom: string; ponto: string; visao: (typeof VISOES)[number]["id"] }> = [];
  if (numeros.aprovacoes > 0) linhasDeAtencao.push({ chave: "aprov", texto: `${numeros.aprovacoes} ${numeros.aprovacoes === 1 ? "ação espera a sua aprovação" : "ações esperam a sua aprovação"}`, tom: "text-warning", ponto: "bg-warning", visao: "aprovacao" });
  if (numeros.vencidas > 0) linhasDeAtencao.push({ chave: "venc", texto: `${numeros.vencidas} ${numeros.vencidas === 1 ? "tarefa passou do prazo" : "tarefas passaram do prazo"}`, tom: "text-destructive", ponto: "bg-destructive", visao: "quadro" });
  if (numeros.aguardando > 0) linhasDeAtencao.push({ chave: "aguard", texto: `${numeros.aguardando} ${numeros.aguardando === 1 ? "agente espera uma resposta sua" : "agentes esperam uma resposta sua"}`, tom: "text-warning", ponto: "bg-warning", visao: "awaiting_input" });
  if (numeros.revisao > 0) linhasDeAtencao.push({ chave: "rev", texto: `${numeros.revisao} ${numeros.revisao === 1 ? "entrega pronta para você revisar" : "entregas prontas para você revisar"}`, tom: "text-warning", ponto: "bg-warning", visao: "review" });
  if (numeros.bloqueadas > 0) linhasDeAtencao.push({ chave: "bloq", texto: `${numeros.bloqueadas} ${numeros.bloqueadas === 1 ? "tarefa travada" : "tarefas travadas"} (o motivo está no cartão)`, tom: "text-destructive", ponto: "bg-destructive", visao: "blocked" });
  // 26/10: andando e feito com prova não pedem nada de você: saem da lista e viram uma linha de estado.

  const atencao = (
    <Secao
      titulo="O que pede a sua atenção"
      descricao={numeros.kanbanAbertas === 0
        ? "Nenhuma tarefa aberta no Kanban agora"
        : `${numeros.kanbanAbertas} ${numeros.kanbanAbertas === 1 ? "tarefa aberta" : "tarefas abertas"} no Kanban${numeros.semOperador.length > 0 ? ` · ${numeros.semOperador.length} ainda sem agente` : " · todas com agente"}`}
    >
      {carregandoVinculos && vinculos.length === 0 ? (
        <Carregando linhas={3} rotulo="Carregando o resumo" />
      ) : linhasDeAtencao.length === 0 ? (
        <EstadoVazio compacto titulo="Nada esperando você agora." />
      ) : (
        /* v4 (15/11, passada estrutural): UM cartão de tinta com o número grande e as frases dentro (sem círculo e sem traço por linha), como o cartão de destaque das referências. */
        <div className={juntar(superficie.painel, superficie.tinta, "overflow-hidden p-5")}>
          <p className="flex min-w-0 items-end">
            <span className="text-[48px] font-medium leading-[48px] tracking-[-0.04em] tabular-nums text-foreground">{contagemDasAbas.decisoes ?? linhasDeAtencao.length}</span>
            <span className="mb-1 ml-2.5 min-w-0 text-[13px] leading-4 text-muted-foreground">esperando<br />você</span>
          </p>
          <ul className="-mx-2 mt-4">
            {linhasDeAtencao.map((l) => (
              <li key={l.chave}>
                <button
                  type="button"
                  onClick={() => irParaVisao(l.visao)}
                  className="group flex w-full min-w-0 items-center rounded-full px-2 py-2 text-left transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                >
                  <span className={juntar("mr-2.5 h-2 w-2 shrink-0 rounded-full", l.ponto)} aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate text-[13px] leading-5 text-foreground" title={l.texto}>{l.texto}</span>
                  <ChevronRight className="ml-2 h-4 w-4 shrink-0 text-muted-foreground transition-colors group-hover:text-foreground" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {(numeros.andamento > 0 || numeros.feitas > 0) && (
        /* Os dois estados que não pedem nada: um cartão claro e o sólido da marca, com o número grande. */
        <p className="mt-3 grid min-w-0 grid-cols-2 gap-3" data-estados-da-execucao="">
          <button type="button" onClick={() => irParaVisao("in_progress")} className={juntar(superficie.painel, "flex min-w-0 flex-col p-4 text-left transition-transform duration-200 hover:-translate-y-0.5", foco)} title="Ver o que está andando">
            <span className="block truncate text-[28px] font-medium leading-9 tracking-[-0.03em] tabular-nums text-foreground">{numeros.andamento}</span>{" "}
            <span className="mt-1 block truncate text-[12px] font-medium leading-4 text-muted-foreground">andando</span>
          </button>
          <button type="button" onClick={() => irParaVisao("done")} className={juntar(superficie.painel, superficie.destaque, "flex min-w-0 flex-col p-4 text-left transition-transform duration-200 hover:-translate-y-0.5", foco)} title="Ver o que foi feito com prova">
            <span className="block truncate text-[28px] font-medium leading-9 tracking-[-0.03em] tabular-nums text-foreground">{numeros.feitas}</span>{" "}
            <span className="mt-1 block truncate text-[12px] font-medium leading-4 text-muted-foreground">feito com prova</span>
          </button>
        </p>
      )}
    </Secao>
  );

  const areasEIncidentes = (
    <div className="space-y-6">
      {incidentes.length > 0 && (
        <Secao titulo={`${incidentes.length} incidente(s) de execução`} recolher="execucao:incidentes" recolhidaDeInicio>
          <ul className="space-y-1.5">
            {incidentes.slice(0, 5).map((r) => (
              <li key={String(r.id)} className="flex min-w-0 items-start text-[12px] leading-5 text-muted-foreground" title={`execução ${String(r.run_key)}`}>
                <AlertTriangle className="mr-1.5 mt-0.5 h-3.5 w-3.5 shrink-0 text-destructive" aria-hidden="true" />
                <span className="min-w-0 [overflow-wrap:anywhere]">
                  <strong className="font-medium text-foreground/85">{opDe(String(r.operator_id))?.display_name || "Um agente"}</strong>{" "}
                  {runEmPalavras(r.status)} {dataCurta(String(r.finished_at || r.started_at))}
                  {r.error ? `: ${falhaDaExecucao(r.error)}` : ""}
                  {r.attempt > 1 ? ` (${r.attempt}ª tentativa)` : ""}
                </span>
              </li>
            ))}
          </ul>
        </Secao>
      )}

      <Secao
        titulo="Áreas"
        descricao={`${operadores.length} ${operadores.length === 1 ? "agente" : "agentes"}`}
        // 26/10: o Escritório e a Hierarquia já mostram os agentes; aqui fica recolhido.
        recolher="execucao:areas-dos-agentes"
        recolhidaDeInicio
        acao={agrupadosPorArea.length > 1 ? (
          <button
            type="button"
            onClick={() => alternarArea("", agrupadosPorArea.map(([a]) => a))}
            className={juntar(botao.discreto, "h-8 px-2 text-[12px]")}
          >
            {agrupadosPorArea.every(([a]) => estaFechada(a)) ? "abrir todas" : "fechar todas"}
          </button>
        ) : undefined}
      >
        {/* AS AREAS COMO FAIXA, e nao como pilha.
            Minha versao anterior recolhia cada area numa barra de largura
            inteira: nove barras quase vazias empilhadas, que polui mais do
            que o problema que eu tinha ido resolver. Recolhido nao pode
            ocupar o mesmo espaco que aberto.
            Agora fechada e uma pastilha, e as nove cabem em duas linhas.
            Aberta vira bloco, logo abaixo. */}
        <div className="-m-0.5 flex flex-wrap items-center [&>*]:m-0.5">
          {agrupadosPorArea.map(([area, doGrupo]) => {
            const emAndamento = doGrupo.reduce((t, o) => t + numerosDoOperador(o.id).andamento, 0);
            const feitas = doGrupo.reduce((t, o) => t + numerosDoOperador(o.id).feitas, 0);
            const bloqueadas = doGrupo.reduce((t, o) => t + numerosDoOperador(o.id).bloqueadas, 0);
            const temMovimento = emAndamento + feitas + bloqueadas > 0;
            const aberta = !estaFechada(area);
            return (
              <button
                key={area}
                type="button"
                onClick={() => alternarArea(area)}
                aria-expanded={aberta}
                title={`${doGrupo.length} ${doGrupo.length === 1 ? "agente" : "agentes"}`}
                className={juntar(
                  "inline-flex items-center rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  aberta
                    ? "border-primary bg-primary/15 text-primary"
                    : "border-border bg-card text-muted-foreground hover:text-foreground",
                )}
              >
                {/* O ponto so aparece onde HA movimento: pintar todas faria a
                    cor deixar de significar alguma coisa. */}
                {temMovimento && (
                  <span className={juntar(
                    "mr-1.5 h-1.5 w-1.5 rounded-full",
                    bloqueadas > 0 ? "bg-destructive" : emAndamento > 0 ? "bg-info" : "bg-success",
                  )} aria-hidden />
                )}
                {area}
                <span className={juntar(
                  "ml-1.5 rounded-full px-1.5 text-[11px] tabular-nums",
                  aberta ? "bg-primary/20" : "bg-muted",
                )}>
                  {doGrupo.length}
                </span>
              </button>
            );
          })}
        </div>

        {/* So as areas ABERTAS viram bloco. Fechada ja disse o que tinha a
            dizer na pastilha acima. Dentro do bloco, os agentes sao linhas
            com divisoria: nada de cartao dentro de cartao. */}
        <div className="mt-3 space-y-3">
          {agrupadosPorArea.filter(([area]) => !estaFechada(area)).map(([area, doGrupo]) => {
            const emAndamentoDaArea = doGrupo.reduce((t, o) => t + numerosDoOperador(o.id).andamento, 0);
            const feitasDaArea = doGrupo.reduce((t, o) => t + numerosDoOperador(o.id).feitas, 0);
            return (
              <section key={area} aria-label={area} className={juntar(superficie.painel, "overflow-hidden")}>
                <div className="flex min-w-0 items-center border-b border-border py-1.5 pl-3.5 pr-1.5">
                  <span className="mr-2 h-3.5 w-1 shrink-0 rounded-full bg-primary" aria-hidden />
                  <h3 className="min-w-0 flex-1 truncate text-[13px] font-semibold text-foreground">{area}</h3>
                  {emAndamentoDaArea > 0 && <span className="ml-2 shrink-0 text-[11px] tabular-nums text-info">{emAndamentoDaArea} em andamento</span>}
                  {feitasDaArea > 0 && <span className="ml-2 shrink-0 text-[11px] tabular-nums text-success">{feitasDaArea} feitas</span>}
                  <button
                    type="button"
                    onClick={() => alternarArea(area)}
                    className={juntar(botao.discreto, "ml-1 h-7 px-2 text-[12px]")}
                  >
                    fechar
                  </button>
                </div>
                <ul className="divide-y divide-border">
                  {doGrupo.map((o) => {
                    const n = numerosDoOperador(o.id);
                    return (
                      <li key={o.id}>
                        <button
                          type="button"
                          onClick={() => setAgenteAberto(o)}
                          className="flex w-full min-w-0 items-start px-3.5 py-2.5 text-left transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                        >
                          <Bot className="mr-2 mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                          <span className="min-w-0 flex-1">
                            <span className="flex min-w-0 items-center">
                              <span className="min-w-0 truncate text-[13px] font-medium text-foreground">{o.display_name}</span>
                              {o.is_coordinator && (
                                <span className={juntar(etiqueta, "ml-1.5 bg-muted text-foreground")}>coordenador</span>
                              )}
                            </span>
                            <span className="block truncate text-[12px] text-muted-foreground">
                              {o.role}{o.scope ? ` · ${o.scope}` : ""}
                            </span>
                            {o.parent_slug && (
                              <span className={juntar(texto.auxiliar, "block truncate")}>
                                responde a {operadores.find((p) => p.slug === o.parent_slug)?.display_name ?? o.parent_slug}
                              </span>
                            )}
                            <span className="mt-1 flex flex-wrap text-[11px] [&>*]:mr-2.5">
                              {n.total === 0 ? (
                                <span className="text-muted-foreground">nenhuma tarefa ainda</span>
                              ) : (
                                <>
                                  {n.andamento > 0 && <span className="text-info">{n.andamento} em andamento</span>}
                                  {n.feitas > 0 && <span className="text-success">{n.feitas} feitas</span>}
                                  {n.bloqueadas > 0 && <span className="text-destructive">{n.bloqueadas} bloqueadas</span>}
                                  {n.revisao > 0 && <span className="text-warning">{n.revisao} em revisão</span>}
                                  {n.comEvidencia > 0 && (
                                    <span className="text-muted-foreground">{n.comEvidencia} com evidência</span>
                                  )}
                                </>
                              )}
                              <span className="text-muted-foreground">
                                {o.last_run_at ? `última execução ${dataCurta(o.last_run_at)}` : "sem execução ainda"}
                              </span>
                            </span>
                          </span>
                          <span
                            className={juntar("ml-2 mt-1.5 h-2 w-2 shrink-0 rounded-full", o.status === "active" ? "bg-success" : "bg-muted-foreground/40")}
                            aria-label={o.status === "active" ? "ativo" : "pausado"}
                          />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}
        </div>
      </Secao>
    </div>
  );

  /**
   * Gestor → Hermes: abre o diário da coordenação com o pedido pronto. O canal
   * é o mesmo do "Pedir criativo" (o consumidor do Hermes lê o diário); quem
   * revisa e envia é o dono. Sem vínculo aberto da coordenação, não finge envio.
   */
  const encaminharAoHermes = (p: PedidoAoHermes) => {
    const coordenadores = operadores.filter((o) => o.is_coordinator || o.slug === "augusto").map((o) => o.id);
    const link = vinculos
      .filter((v) => coordenadores.includes(v.operator_id) && !["cancelled", "done"].includes(v.status))
      .sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)))[0];
    if (!link) { toast.error("A coordenação ainda não tem uma tarefa aberta para receber o pedido. Atribua uma tarefa ao coordenador primeiro."); return; }
    setDiarioAberto({
      linkId: link.id,
      titulo: "Pedido do Gestor à coordenação",
      ...(p.cliente ? { contextoInicial: { cliente: p.cliente, pedido: p.texto } } : { textoInicial: p.texto }),
    });
  };

  /** A visão aberta: o conteúdo que rola na região principal. */
  const conteudoDaVisao = carregandoVinculos && vinculos.length === 0 ? (
    <Carregando linhas={4} rotulo="Carregando o trabalho dos agentes" />
  ) : visao === "central" ? (
    <CentralDeAutonomia
      nomesDeAgentes={nomesDeAgentes}
      titulosDeTarefas={titulosDeTarefas}
      aoAbrirDiario={(id, titulo) => setDiarioAberto({ linkId: id, titulo })}
      aoAbrirAgente={(id) => { const op = opDe(id); if (op) { setAbaDoAgente("conversar"); setAgenteAberto(op); } }}
      aoEncaminhar={encaminharAoHermes}
      barraNoTopo={barraDaCentral}
    />
  ) : visao === "performance" ? (
    <CentralPerformanceMeta aoAbrir={(id, titulo) => setDiarioAberto({ linkId: id, titulo })} />
  ) : visao === "escritorio" ? (
    <Escritorio
      agentes={operadores}
      pendencias={contagemDasAbas.decisoes}
      trabalhos={[...vinculosVisiveis, ...(!filtroCliente && filtroPrazo === "todas" ? [...new Map([...runs].reverse().filter(r => !r.task_link_id).map(r => [r.operator_id, r])).values()].filter(r => ["started", "progress", "review", "awaiting_input", "blocked"].includes(r.status)).map(r => ({ operator_id: r.operator_id, status: ["started", "progress"].includes(r.status) ? "in_progress" : r.status, last_action: r.detail?.title || r.detail?.action || "Execução externa — abra o agente para conferir", updated_at: r.heartbeat_at })) : [])] as any}
      tarefas={tarefas}
      humanos={humanos}
      aoAbrirAgente={(a) => {
        const op = operadores.find((o) => o.id === a.id);
        if (op) setAgenteAberto(op);
      }}
      aoAbrirTarefa={(id) => setTarefaAberta(tarefas.get(String(id)) ?? { id })}
    />
  ) : visao === "hierarquia" ? (
    <OrganogramaAgentes
      nos={nosDoOrganograma}
      movimentos={movimentosDoOrganograma}
      nomeDoDono={profile?.full_name || "Você"}
      podeOrganizar={profile?.role === "admin"}
      aoEditar={(no) => { const op = operadores.find((o) => o.id === no.id); if (op) setAgenteEmEdicao(op); }}
      aoMover={(itens) => void moverAgentes(itens)}
      aoCriar={() => setAgenteEmEdicao({ ...AGENTE_NOVO, last_run_at: null })}
      aoAbrir={(no) => {
        const op = operadores.find((o) => o.id === no.id);
        if (op) setAgenteAberto(op);
        else toast.info(
          no.nivel === "gateway"
            ? "O Hermes é a porta de entrada: a conversa acontece no grupo dele."
            : "Você está no topo: aprova, decide e recebe os relatórios.",
        );
      }}
    />
  ) : visao === "atividade" ? (
    <div className="space-y-5">
      {ListaDeCartoes({ lista: vinculosVisiveis, rotulo: "Tarefas dos agentes" })}
      {!filtroCliente && filtroPrazo === "todas" && <section><h3 className="mb-3 text-[15px] font-semibold">Execuções sem tarefa vinculada</h3><ExecucoesRecentes runs={runsSemVinculo} agentes={operadores} vinculos={vinculos} tarefas={tarefas} destaque={runAlvo} aoConversar={abrirDiario} /></section>}
    </div>
  ) : visao === "execucoes" ? (
    <ExecucoesRecentes runs={filtroCliente || filtroPrazo !== "todas" ? runs.filter(r => idsVisiveis.has(String(r.task_link_id))) : runsQueBatemNaBusca} agentes={operadores} vinculos={vinculos} tarefas={tarefas} destaque={runAlvo} aoConversar={abrirDiario} />
  ) : visao === "arquivadas" ? (
    // 16/12: arquivo de tarefas (só admin, com a migration no banco); a busca e o cliente da barra valem aqui também.
    podeArquivar ? (
      <div className="space-y-5">
        <IndicadoresDeConclusao filtroCliente={filtroCliente} />
        <TarefasArquivadas busca={busca} filtroCliente={filtroCliente} aoRestaurar={setPedidoDeMotivo} />
      </div>
    ) : (
      <EstadoVazio
        compacto
        titulo={ehAdmin ? "O arquivo de tarefas ainda não está disponível neste banco." : "O arquivo de tarefas é só para admin."}
        acao={<button type="button" className={botao.secundario} onClick={() => setVisao("quadro")}>Ver as tarefas</button>}
      />
    )
  ) : visao === "relatorios" ? (
    <RelatorioVisual vinculos={vinculosAtivos} runs={runs} agentes={operadores} tarefas={tarefas} aoAbrir={(id, titulo) => setDiarioAberto({ linkId: id, titulo })} />
  ) : visao === "fila" ? (
    <div className="space-y-6">
      {operadores.filter((o) => !o.is_coordinator).map((o) => {
        const doOperador = filtrados.filter((v) => v.operator_id === o.id);
        return (
          <Secao key={o.id} nivel={3} titulo={o.display_name} descricao={`${doOperador.length} na fila`}>
            {doOperador.length === 0 ? (
              <EstadoVazio
                compacto
                titulo={`${o.display_name} ainda não pegou nenhuma tarefa.`}
                descricao={numeros.semOperador.length > 0 ? `Há ${numeros.semOperador.length} esperando alguém.` : undefined}
              />
            ) : (
              ListaDeCartoes({ lista: doOperador, rotulo: `Fila de ${o.display_name}` })
            )}
          </Secao>
        );
      })}

      {/* Esperando alguém: as tarefas reais do Kanban sem operador, com
          o id pronto para copiar. É o que transforma "está vazio" em
          "comece por aqui" — e o que o Hermes precisa para escolher uma
          tarefa de verdade em vez de inventar. */}
      {numeros.semOperador.length > 0 && (
        <Secao nivel={3} titulo="Esperando um operador" descricao={`${numeros.semOperador.length} no Kanban`}>
          <ul className={juntar(superficie.painel, "divide-y divide-border overflow-hidden")}>
            {numeros.semOperador.slice(0, 8).map((t) => {
              const cliente = t.project?.client;
              const vencida = t.due_date && String(t.due_date) <= hoje;
              return (
                <li key={String(t.id)} className="flex min-w-0 items-center px-3.5 py-2.5">
                  <div className="mr-3 min-w-0 flex-1">
                    <p className="truncate text-[13px] text-foreground">{t.title}</p>
                    <p className={juntar(texto.auxiliar, "truncate")}>
                      {[cliente ? (cliente.company_name || cliente.full_name) : null, t.project?.name]
                        .filter(Boolean).join(" · ") || "sem projeto"}
                      {t.due_date && (
                        <span className={juntar("ml-1", vencida && "font-semibold text-destructive")}>
                          · prazo {t.due_date}
                        </span>
                      )}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => setMenuEncaminhar({
                      x: e.clientX, y: e.clientY,
                      tarefaId: String(t.id), titulo: String(t.title),
                    })}
                    title="Colocar esta tarefa na fila de um agente"
                    className={juntar(botao.secundario, "h-8 px-3 text-[12px] text-primary")}
                  >
                    encaminhar
                  </button>
                  {podeArquivar && (
                    <button
                      type="button"
                      onClick={() => setPedidoDeMotivo({ tipo: "arquivar", taskId: String(t.id), titulo: String(t.title) })}
                      title="Tirar das listas sem excluir (pede motivo)"
                      className={juntar(botao.discreto, "ml-1 h-8 px-2.5 text-[12px]")}
                    >
                      arquivar
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
          {numeros.semOperador.length > 8 && (
            <p className={juntar(texto.auxiliar, "mt-2")}>
              e mais {numeros.semOperador.length - 8} no Kanban.
            </p>
          )}
        </Secao>
      )}
    </div>
  ) : visao === "esperando" ? (
    /* 26/10 (dono: "uma coisa por vez; o que pede decisão primeiro"): tudo que espera você numa
       mesa só, um cartão por vez, agrupado por cliente. Os pedidos explicados do agente vêm antes. */
    <div className="space-y-6">
      <AprovacoesExplicadas
        filtroCliente={filtroCliente}
        nomesDeAgentes={nomesDeAgentes}
        titulosDeTarefas={titulosDeTarefas}
        destaqueId={aprovacaoDoCartao || aprovacaoAlvo}
        aoAbrirDiario={(linkId) => setDiarioAberto({ linkId })}
      />
      {esperandoVoce.length > 0 ? (
        // No celular, o pé da mesa (fixo embaixo) sobe acima do botão "Atenção" da lateral, para um não cobrir o outro.
        <Secao nivel={3} titulo="Tarefas esperando você" className="max-sm:[&_[data-decidir-no-pe]]:bottom-[64px]">
          <MesaDeDecisao rotulo="Tarefas esperando você" itens={itensDosVinculos(esperandoVoce)} onDecidir={decidirVinculo} />
        </Secao>
      ) : pedidosVisiveis.length === 0 ? (
        <EstadoVazio
          compacto
          icone={<CheckCircle2 className="h-5 w-5" />}
          titulo="Nada está parado esperando você"
          acao={<button type="button" className={botao.secundario} onClick={() => irParaAba("pessoas")}>Ver os agentes</button>}
        />
      ) : null}
      <PropostasDeResponsavel
        nomesDeAgentes={nomesDeAgentes}
        titulosDeTarefas={titulosDeTarefas}
        destaqueId={propostaAlvo}
      />
    </div>
  ) : visao === "aprovacao" ? (
    <div className="space-y-6">
      {/* Primeiro os pedidos EXPLICADOS (tabela nova), depois as
          propostas de responsavel, e por ultimo os vinculos que so
          carregam o selo antigo — visiveis para nada ficar invisivel
          enquanto o agente ainda nao migrou para o pedido explicado. */}
      <AprovacoesExplicadas
        filtroCliente={filtroCliente}
        nomesDeAgentes={nomesDeAgentes}
        titulosDeTarefas={titulosDeTarefas}
        destaqueId={aprovacaoDoCartao || aprovacaoAlvo}
        aoAbrirDiario={(linkId) => setDiarioAberto({ linkId })}
      />
      <PropostasDeResponsavel
        nomesDeAgentes={nomesDeAgentes}
        titulosDeTarefas={titulosDeTarefas}
        destaqueId={propostaAlvo}
      />
      {filtrados.length > 0 && (
        <Secao nivel={3} titulo="Vínculos marcados com o selo" descricao={`${filtrados.length}`}>
          <MesaDeDecisao rotulo="Vínculos marcados com o selo" itens={itensDosVinculos(filtrados)} onDecidir={decidirVinculo} />
        </Secao>
      )}
    </div>
  ) : filtrados.length === 0 ? (
    <EstadoVazio
      icone={<PauseCircle className="h-5 w-5" />}
      titulo={<>Nada em {VISOES.find((x) => x.id === visao)?.rotulo.toLowerCase()} agora.</>}
      descricao={numeros.andamento > 0
        ? `${numeros.andamento} tarefa(s) em andamento em outra visão.`
        : `${numeros.kanbanAbertas} tarefas abertas no Kanban esperando execução.`}
    />
  ) : (
    <div className="space-y-3">
      {/* 16/12: na visão de concluídas, o prazo pela data real de conclusão (nunca updated_at). */}
      {visao === "done" && arquivoNoBanco && <IndicadoresDeConclusao filtroCliente={filtroCliente} />}
      {aba === "decisoes" && (visao === "awaiting_input" || visao === "blocked" || visao === "review")
        ? <MesaDeDecisao rotulo={VISOES.find((x) => x.id === visao)?.rotulo || "Vínculos"} itens={itensDosVinculos(filtrados)} onDecidir={decidirVinculo} />
        : ListaDeCartoes({ lista: filtrados, rotulo: VISOES.find((x) => x.id === visao)?.rotulo || "Vínculos" })}
      {visao === "done" && filtrados.some((v) => !v.last_evidence) && (
        <div className="flex items-center text-[12px] text-warning">
          <XCircle className="mr-1.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span className="min-w-0">
            {filtrados.filter((v) => !v.last_evidence).length} concluída(s) sem evidência
          </span>
          <AjudaRecolhida className="ml-1.5" rotulo="Por que isso é um problema?">
            Concluída sem evidência não deveria existir aqui: o banco rebaixa para revisão na gravação.
          </AjudaRecolhida>
        </div>
      )}
    </div>
  );

  /* O quadro: colunas com ROLAGEM PRÓPRIA no computador. Sem isso, uma
     coluna cheia empurra a página inteira e as outras somem de vista. No
     celular as colunas viram seções empilhadas e a página rola normal. */
  const quadro = (
    <div className="min-w-0 space-y-6 lg:flex lg:min-h-0 lg:flex-1 lg:space-y-0 lg:overflow-x-auto lg:pb-3 lg:[&>*+*]:ml-3">
      {COLUNAS.map((c) => {
        const daColuna = vinculosVisiveis.filter((v) => v.status === c.id);
        return (
          <section key={c.id} aria-label={c.titulo} className="min-w-0 lg:flex lg:min-h-0 lg:w-[264px] lg:shrink-0 lg:flex-col">
            <div className="mb-2 flex shrink-0 items-center">
              <span className={juntar("mr-2 h-1.5 w-1.5 shrink-0 rounded-full", c.cor)} aria-hidden="true" />
              <h3 className="min-w-0 truncate text-[13px] font-semibold text-foreground">{c.titulo}</h3>
              <span className={juntar(etiqueta, "ml-auto bg-muted text-muted-foreground")}>{daColuna.length}</span>
            </div>
            {daColuna.length === 0 ? (
              <EstadoVazio compacto titulo="Vazia" />
            ) : (
              <RegiaoRolavel modo="lg" rotulo={`Coluna ${c.titulo}`} memoria={`execucao:quadro:${c.id}`}>
                {ListaDeCartoes({ pilha: true, lista: daColuna, rotulo: c.titulo })}
              </RegiaoRolavel>
            )}
          </section>
        );
      })}
    </div>
  );

  const filtrosAtivos = Boolean(busca.trim() || filtroCliente || filtroPrazo !== "todas");
  const mostraFiltros = aba !== "central" && aba !== "performance" && aba !== "feito" && visao !== "relatorios" && visao !== "hierarquia";
  /** Quantos recortes da linha 2 estão ligados (o número do botão "Filtros"). */
  const recortesLigados = (filtroCliente ? 1 : 0) + (filtroPrazo !== "todas" ? 1 : 0);

  /** A visão dentro da aba: um seletor (mais de 4 opções vira lista). */
  const seletorDeVisao = aba !== "feito" && visoesDaAba.length > 1 ? (
    <SeletorCompacto
      rotulo="Visão"
      valor={visao}
      onEscolher={(v) => setVisao(v as (typeof VISOES)[number]["id"])}
      listaQuandoNaoCabe
      opcoes={visoesDaAba.map((x) => {
        const quantos = contagemDaVisao[x.id] ?? null;
        return { valor: x.id, rotulo: x.rotulo, contador: quantos !== null && quantos > 0 ? quantos : null };
      })}
    />
  ) : null;

  const principal = (
    <div className="flex min-w-0 flex-col lg:min-h-0 lg:flex-1">
      {/* A visão da aba e os recortes numa BarraDeControles (no máximo duas
          linhas). Linha 1: a busca e a visão (um seletor; mais de 4 vira
          lista) e o "..." com limpar e os vínculos encerrados. Linha 2: cliente
          e prazo; se não couberem, viram "Filtros (n)". A busca, o cliente e o
          prazo aplicam antes das visões para número e conteúdo nunca
          discordarem. */}
      {mostraFiltros ? (
        <BarraDeControles
          rotulo="Filtros da Execução"
          className="mt-3 shrink-0"
          // 15/10 (dono): cliente e prazo num botão "Filtros" na linha da busca, sem a segunda linha.
          recolherFiltros="sempre"
          inicio={
            <CampoDeBusca
              valor={busca}
              onMudar={setBusca}
              placeholder="Buscar tarefa, cliente ou agente"
              rotulo="Buscar tarefa, cliente, projeto ou agente"
              className="sm:max-w-[280px]"
            />
          }
          acoes={seletorDeVisao || undefined}
          filtros={
            <>
              <SeletorCompacto
                rotulo="Cliente"
                icone={<Building2 className="h-3.5 w-3.5" />}
                valor={filtroCliente}
                onEscolher={setFiltroCliente}
                modo="lista"
                opcoes={[{ valor: "", rotulo: "Todos os clientes" }].concat(clientesDoQuadro.map((c) => ({ valor: c, rotulo: c })))}
              />
              <SeletorCompacto
                rotulo="Prazo"
                valor={filtroPrazo}
                onEscolher={(v) => setFiltroPrazo(v as typeof filtroPrazo)}
                modo="segmentado"
                listaQuandoNaoCabe
                opcoes={[
                  { valor: "todas", rotulo: "Qualquer prazo" },
                  { valor: "vencidas", rotulo: "Vencidas" },
                  { valor: "semana", rotulo: "Próximos 7 dias" },
                ]}
              />
            </>
          }
          filtrosAtivos={recortesLigados}
          aoLimparFiltros={() => { setFiltroCliente(""); setFiltroPrazo("todas"); }}
          mais={[
            filtrosAtivos && {
              rotulo: `Limpar busca e filtros (${vinculosVisiveis.length}/${vinculos.length})`,
              aoEscolher: () => { setBusca(""); setFiltroCliente(""); setFiltroPrazo("todas"); },
            },
            totalEncerradas > 0 && {
              rotulo: `${mostrarEncerradas ? "Esconder" : "Mostrar"} ${totalEncerradas} vínculo${totalEncerradas === 1 ? "" : "s"} encerrado${totalEncerradas === 1 ? "" : "s"}`,
              dica: "Tarefa concluída, arquivada ou excluída",
              aoEscolher: () => setMostrarEncerradas((v) => !v),
            },
          ]}
        />
      ) : seletorDeVisao ? (
        // Mesmo lugar da barra de filtros (à direita): trocar Escritório por Hierarquia não muda o seletor de lado.
        <div className="mt-3 flex shrink-0 justify-end">{seletorDeVisao}</div>
      ) : null}

      <div className={juntar("flex min-w-0 flex-col lg:min-h-0 lg:flex-1", (mostraFiltros || seletorDeVisao) && "mt-4")}>
        {aba !== "feito" && visao === "quadro" ? (
          quadro
        ) : aba === "central" ? (
          // A Central cuida da própria altura (chat e coluna ao lado rolam cada um por conta própria).
          <div className="flex min-w-0 flex-col lg:min-h-0 lg:flex-1">{conteudoDaVisao}</div>
        ) : (
          <RegiaoRolavel
            modo="lg"
            rotulo="Trabalho dos agentes"
            memoria={`execucao:${aba === "feito" ? "feito" : visao}`}
          >
            {/* v4 (15/11): a região aparece inteira depois da primeira resposta de todas as leituras; antes cada uma empurrava a outra. */}
            <PrimeiraLeitura chaves={LEITURAS_DO_TRABALHO} aguardar={carregandoVinculos && vinculos.length === 0} esqueleto={<EsqueletoDeCartoes rotulo="Carregando o trabalho dos agentes" alturas={[44, 360, 44, 420]} />}>
            <div className="space-y-6 lg:pb-6 lg:pr-1">
              {aba === "feito" && <OQueFoiFeito />}
              {aba === "decisoes" && <PedidosDeAcesso />}
              {aba !== "feito" && conteudoDaVisao}
              {/* O espelho de "precisa de você": o que já saiu das suas mãos e agora
                  espera o agente. Sem isto, autorizar parecia concluir. */}
              {aba === "decisoes" && <OrdensAutorizadas />}
            </div>
            </PrimeiraLeitura>
          </RegiaoRolavel>
        )}
      </div>
    </div>
  );

  return (
    <div className={juntar("min-w-0", telaCheia.cheia && "bg-background px-4 pt-3 md:px-6", classeDaRaiz(telaCheia.cheia))}>
      <CabecalhoDePagina
        titulo="Execução"
        ajuda="Operadores internos executam e relatam; o responsável humano continua sendo quem responde. Feito só conta com evidência. A fila só anda com o Hermes ligado: o painel não dispara agente."
        aoLado={
          <>
            {/* AS ABAS: separam por pergunta. Só o ícone; a aberta mostra o nome e o "?". */}
            <Etapas
              soIcone
              rotulo="Abas da Execução"
              valor={aba}
              onEscolher={(id) => irParaAba(id as (typeof ABAS)[number]["id"])}
              itens={ABAS.map((x) => {
                const quantos = x.id === "performance" || x.id === "central" ? undefined : contagemDasAbas[x.id];
                const Icone = ICONE_DA_ABA[x.id];
                return { valor: x.id, rotulo: x.rotulo, contador: quantos, icone: <Icone className="h-4 w-4" />, ajuda: AJUDA_DA_ABA[x.id] };
              })}
            />
            {/* A barra da Central (período, ferramentas, diário, tela cheia) sobe para cá. */}
            {aba === "central" && <div ref={setBarraDaCentral} className="ml-auto flex min-w-0 items-center pl-3" data-barra-da-central="" />}
          </>
        }
        acoes={
          /* v4 (15/11, passada estrutural): cinco ícones soltos viravam ruído. Fica a tela cheia e um "…" com o resto. */
          <div className="flex items-center gap-1">
            {profile?.role === "admin" && <Departamentos agentes={operadores} janela={janelaDoMenu} aoFechar={() => setJanelaDoMenu(null)} />}
            <MenuMais
              rotulo="Mais ações da Execução"
              itens={[
                { rotulo: atualizando ? "Atualizando…" : "Atualizar", icone: <RefreshCw className={juntar("h-4 w-4", atualizando && "animate-spin")} aria-hidden="true" />, desativado: atualizando, dica: dataUpdatedAt ? `Atualizado ${dataCurta(new Date(dataUpdatedAt).toISOString())}` : "Aguardando a primeira leitura", aoEscolher: () => void atualizarTudo() },
                profile?.role === "admin" && { rotulo: "Novo projeto", icone: <FolderPlus className="h-4 w-4" aria-hidden="true" />, aoEscolher: () => setJanelaDoMenu("projeto") },
                profile?.role === "admin" && { rotulo: "Departamentos", icone: <Network className="h-4 w-4" aria-hidden="true" />, aoEscolher: () => setJanelaDoMenu("departamentos") },
                profile?.role === "admin" && { rotulo: reconciliando ? "Reconciliando…" : "Reconciliar execuções", icone: <Wrench className="h-4 w-4" aria-hidden="true" />, desativado: reconciliando, separadorAntes: true, dica: "Registra timeout de execuções sem sinal e encerra vínculos sem tarefa ativa. Preserva o histórico.", aoEscolher: () => void reconciliarExecucoes() },
              ]}
            />
            <BotaoDeTelaCheia tela={telaCheia} className="h-9 px-2.5" />
          </div>
        }
      />

      {((erroVinculos || erroRuns) || runsSemHeartbeat > 0 || (diasSemAgente !== null && diasSemAgente >= 2)) && (
        <div className="mt-3 space-y-2">
          {(erroVinculos || erroRuns) && (
            <EstadoDeErro
              titulo="Não foi possível ler parte da execução."
              descricao="Os dados exibidos podem estar desatualizados."
              acao={<button type="button" className={juntar(botao.secundario, "h-8 px-3 text-[12px]")} onClick={() => void atualizarTudo()}>Tentar de novo</button>}
            />
          )}
          {runsSemHeartbeat > 0 && (
            <div className="flex items-center text-[12px] text-warning">
              <Clock className="mr-1.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="min-w-0">{runsSemHeartbeat} execução(ões) sem sinal dentro do prazo</span>
              <AjudaRecolhida className="ml-1.5">
                O estado registrado aguarda reconciliação (Reconciliar, no alto da tela).
              </AjudaRecolhida>
            </div>
          )}
          {diasSemAgente !== null && diasSemAgente >= 2 && (
            <p className="flex items-center text-[12px] text-warning">
              <PauseCircle className="mr-1.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              Nenhum agente roda há {diasSemAgente} dias (último em {ultimoRunDosAgentes ? dataCurta(ultimoRunDosAgentes.toISOString()) : "?"})
            </p>
          )}
        </div>
      )}

      {/* Sistema de design (docs/design/SISTEMA.md, 4.3 e 8): no computador a
          área tem a altura da janela; o trabalho (abas e lista) rola de um lado
          e o resumo (atenção, incidentes e áreas) do outro, cada um por conta
          própria. O resumo é a lateral da AreaDeTrabalho: recolhe para o lado
          numa tirinha (lembrado em "execucao-resumo"). No celular a página rola
          normal e o resumo abre pelo botão de baixo, numa gaveta. */}
      <AreaDeTrabalho
        className="mt-5"
        principalRolavel={false}
        rotuloDoPrincipal="Trabalho dos agentes"
        memoria="execucao-resumo"
        rotuloDaLateral="Atenção"
        iconeDaLateral={<ListChecks className="h-4 w-4" />}
        // v4 (15/11, passada estrutural): em Relatórios a faixa de números da própria aba já é o resumo; a lateral repetia os mesmos números.
        lateral={aba === "performance" || aba === "central" || aba === "relatorios" ? undefined :
          <>
            <FecharResumo />
            <RegiaoRolavel modo="sempre" rotulo="Áreas e incidentes" memoria="execucao:areas" className="lg:pr-1">
              <PrimeiraLeitura chaves={LEITURAS_DO_RESUMO} aguardar={carregandoVinculos && vinculos.length === 0} esqueleto={<EsqueletoDeCartoes rotulo="Carregando o resumo" alturas={[48, 300, 92, 260]} className="pb-4" />}>
              <div className="space-y-6 pb-4">
                <div aria-label="O que pede a sua atenção" role="group">
                  {atencao}
                </div>
                <FuncionandoDeVerdade
                  comProva={funcionando.comProva}
                  semProva={funcionando.semProva}
                  aoAbrir={(linkId, titulo) => setDiarioAberto({ linkId, titulo })}
                />
                {areasEIncidentes}
              </div>
              </PrimeiraLeitura>
            </RegiaoRolavel>
          </>
        }
      >
        <section aria-label="Trabalho dos agentes" className="flex min-w-0 flex-col lg:min-h-0 lg:flex-1">
          {principal}
        </section>
      </AreaDeTrabalho>

      {menuEncaminhar && (
        <MenuDeContexto
          x={menuEncaminhar.x}
          y={menuEncaminhar.y}
          itens={[
            { rotulo: `Para quem vai "${menuEncaminhar.titulo.slice(0, 28)}"?` },
            { separador: true },
            ...operadores
              .filter((o) => o.status === "active")
              .map((o) => ({
                rotulo: o.display_name,
                atalho: o.area ?? undefined,
                acao: () => void encaminharParaAgente(
                  menuEncaminhar.tarefaId, o.slug, o.display_name,
                ),
              })),
          ]}
          aoFechar={() => setMenuEncaminhar(null)}
        />
      )}

      {menuCartao && (
        <MenuDeContexto
          x={menuCartao.x}
          y={menuCartao.y}
          itens={itensDoCartao(menuCartao.v)}
          aoFechar={() => setMenuCartao(null)}
        />
      )}

      <PerfilDoAgente
        operador={agenteAberto}
        abaInicial={abaDoAgente}
        vinculos={vinculos}
        tarefas={tarefas}
        aoAbrirDiario={(id, titulo) => { setVoltarAoAgente(agenteAberto); setAgenteAberto(null); setDiarioAberto({ linkId: id, titulo }); }}
        aoFechar={() => { setAgenteAberto(null); setAbaDoAgente(null); }}
      />

      {/* O card do Kanban, aqui dentro: contexto, entrega e histórico sem
          sair da Execução. */}
      {tarefaAberta && (
        // 26/10: a janela abre com a tarefa INTEIRA (a linha do quadro não traz prioridade nem área).
        <TarefaDaExecucao
          key={String(tarefaAberta.id)}
          tarefa={tarefaAberta}
          aoFechar={fecharTarefa}
          desenhar={(completa) => (
            <TaskDetailDrawer
              task={completa}
              teamMembers={equipe as any[]}
              projects={projetos as any[]}
              onClose={fecharTarefa}
            />
          )}
        />
      )}

      <EditarAgente
        agente={agenteEmEdicao}
        todos={operadores}
        aoFechar={() => setAgenteEmEdicao(null)}
        aoMudar={() => queryClient.invalidateQueries({ queryKey: ["operadores-internos"] })}
        aoMoverNaArea={moverNaArea}
      />

      {podeArquivar && <JanelaDoMotivo pedido={pedidoDeMotivo} aoFechar={() => setPedidoDeMotivo(null)} />}

      <DefinirResponsavel
        taskId={responsavelAberto?.taskId ?? null}
        tituloDaTarefa={responsavelAberto?.titulo}
        responsavelAtual={responsavelAberto?.atual}
        aberto={Boolean(responsavelAberto)}
        aoFechar={() => setResponsavelAberto(null)}
      />

      <DiarioDaExecucao
        linkId={diarioAberto?.linkId ?? null}
        titulo={diarioAberto?.titulo || (() => {
          const v = vinculos.find(v => v.id === diarioAberto?.linkId);
          return v && tarefaDoVinculo(v, tarefas) ? nomeDoVinculo(v).texto : undefined;
        })()}
        nomesDeAgentes={nomesDeAgentes}
        aberto={Boolean(diarioAberto)}
        aoFechar={() => { setDiarioAberto(null); if (voltarAoAgente) { setAgenteAberto(voltarAoAgente); setVoltarAoAgente(null); } }}
        contextoInicial={diarioAberto?.contextoInicial}
        textoInicial={diarioAberto?.textoInicial}
        substituirRascunho={Boolean(diarioAberto?.contextoInicial || diarioAberto?.textoInicial)}
        abaInicial={diarioAberto?.aba}
      />
    </div>
  );
}
