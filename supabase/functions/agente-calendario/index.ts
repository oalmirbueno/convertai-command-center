import { direcaoComRoteiro } from "./roteiro-no-estudio.ts";
import { AVISO_DA_LINHA_DO_TEMPO, campanhaArquivada, camposDoArquivo, faltaColunaDoArquivo, temLinhaDoTempo, validarPeriodoDaCampanha } from "../_shared/arquivo-da-campanha.ts";
// 22/10: projeto ativo do cliente quando a proposta não tem projeto (o "Criar e gravar" falhava com project_id vazio).
import { projetoAtivoDoCliente } from "./modulos/projeto-ativo.ts";
import { conferirDatasDoPeriodo, ErroDoPeriodoDoPedido, janelaDoPedidoComLimite } from "./modulos/periodo-do-pedido.ts";
import { concluirPeriodoSemItens } from "./modulos/pedido-vazio-do-periodo.ts";
import { blocoDoHype, blocoDoNichoAgora, contarSinais, hypesQueValem, type HypeQueVale, type SinaisDoNicho } from "./modulos/hype-no-conteudo.ts";
import { assuntosDoNicho, assuntoValido, CACHE_DAS_NOTICIAS_MS, CacheCurto, datasParaOJev, filtrarPorRecencia, julgarNoticias, LIMITE_DE_NOTICIAS, lerRssDeNoticias, NIVEIS_DA_DATA, ordenarPeloCabe, perguntasDoCabe, recenciaValida, ROTULO_DO_NIVEL_DA_DATA, urlDoGoogleNoticias, type Noticia } from "./modulos/trending-noticias.ts";
import { lerSinaisDoMundo } from "../mesa-roteiros/modulos/sinais-do-mundo.ts";
// 23/10 (COPY-V): a skill "copy viral do nicho" (contexto forte, ganchos do banco e guia da casa) e o modelo da copy.
import { escolherComViralidade, modeloDaCopy, nichosEmTexto, prepararCopyViral } from "../estudio-arte/modulos/copy-viral-servidor.ts";
import { fotoRealDaPeca, gravarMidia, planejarMidia, type DepsDaMidia, type PlanoDaMidia } from "./modulos/midia-da-peca.ts";
import { itensDoOpenverse, urlDoOpenverse } from "../mesa-foto/calculos.ts";
import { blocoDosPerfis, lerPerfisParaOPrompt, type PerfilNoPrompt } from "../_shared/perfis-no-prompt.ts";
import { ehHype, encaixarNaAgenda, type Ocupacao, regraDoCliente, type RegraDoDia } from "../_shared/agenda-inteligente.ts";
import { resumoDoRecibo } from "./resultado-da-agenda.ts";
import { ORIENTACAO_DA_REVISAO, PERGUNTAS_DO_MES, contratoDoPedido, pecasNoEscopo, formatosAusentes, PRIORIDADE_DO_PEDIDO } from "./pedido-do-mes.ts";
import { gravarAnexosConfirmados } from "./gravacao-confirmada.ts";
import { criarLoteNaAgenda } from "./criar-lote-na-agenda.ts";
import { camposDoFormato, tituloDaReescrita, gravarPassosDoFormato, desfazerPassosDoFormato, type PassoDoFormato } from "./mudanca-de-formato.ts";
import { promptAtualDoMes, CAPACIDADES_DO_MES, podeAplicarDireto, atualizarConfirmado, ErroDeGravacao } from "./execucao-do-mes.ts";
import { normalizarVideoDaPauta, ESQUEMA_VIDEO_DA_PAUTA, ORIENTACAO_VIDEO_DA_PAUTA, type DirecaoDeVideoDaPauta } from "../_shared/video-da-pauta.ts";
/**
 * agente-calendario: o estrategista editorial da Mesa do cliente
 * (docs/mesa-do-cliente/SPEC.md, secao 4).
 *
 * Acoes (POST { acao, ... }, so equipe com acesso ao cliente):
 * - propor_temas { client_id, periodo_inicio, periodo_fim, frequencia, objetivo?,
 *   oferta?, regiao?, project_id?, modelo_id?, raciocinio? }: monta o contexto
 *   real do cliente, pesquisa na web, devolve diagnostico e 8 a 15 temas; o Jev
 *   da nota de aderencia ao objetivo e de potencial de salvamento e
 *   compartilhamento de cada tema. Cria calendario_propostas com status temas
 *   e abre a conversa do agente. Frente O (26/09): uma quarta chamada, em
 *   paralelo, faz a pesquisa do mês (web dirigida ao nicho, datas do Brasil,
 *   leitura do perfil da Mesa Ads) e grava parametros.diagnostico_estruturado
 *   (diagnostico.ts); `diagnostico` fica em texto curto. Os temas não esperam
 *   a pesquisa mais que GRACA_DO_DIAGNOSTICO_MS.
 * - escolher_temas { proposta_id, temas: string[] }: marca os temas escolhidos.
 * - detalhar { proposta_id, modelo_id?, raciocinio? }: gera os itens completos
 *   dos temas escolhidos (todos os campos do prompt, roteiro de cada card,
 *   ilustracao, estilo, carrossel infinito). Datas so de segunda a sexta dentro
 *   do periodo, calculadas aqui no codigo. Formato so carrossel ou estatico.
 *   Os lotes rodam em paralelo para caber no tempo da funcao; um lote que falha
 *   deixa a proposta em detalhando e a proxima chamada so refaz o que falta.
 * - conversar { proposta_id, mensagem }: aplica o pedido na proposta (saida em
 *   JSON), grava as mensagens e devolve a proposta atualizada e a resposta.
 * - gravar { proposta_id, project_id }: cria os itens na agenda pelo mesmo
 *   servico do MCP (createEditorialItem), idempotente por proposta mais indice
 *   do item, preserva o que existe, guarda task_ids, status gravada e registra
 *   na memoria do agente o que foi escolhido e descartado.
 * - planejar_mes { client_id, mensagem, mes, proposta_id?, anexos?, modelo_id?,
 *   raciocinio? }: o agente do mes conversando sobre o planejamento do mes e dos
 *   proximos (prompt geral do cliente mais publicado, aprovado, metricas,
 *   campanhas, hypes e agenda). O que a conversa decide vira o plano combinado
 *   do mes (agente_memoria, "Plano do mês AAAA-MM:"), que propor_temas e
 *   detalhar seguem. Mudanca na proposta volta so como sugestao (anexo mudanca).
 * - aplicar_mudanca { mensagem_id, descartar? }: aplica (ou descarta) a sugestao.
 * - tirar_item / repor_item { proposta_id, tema_id, ... }: apaga um conteudo da
 *   proposta antes de gravar e desfaz.
 * - arquivar_item_agenda / restaurar_item_agenda { client_id, task_id, ... }:
 *   tira da agenda um conteudo gravado (deleted_at, com desfazer), nunca o
 *   aprovado, agendado ou publicado; com arte feita pede confirmar_arte.
 * - conteudo_rapido { client_id, pedido, campanha_id?, data?, formato?, tipo?,
 *   framework? } (25/09): uma chamada rápida escreve UM conteúdo e ele já entra
 *   no dia do calendário (gravar), com direção pronta no Estúdio.
 * - trocar_angulo { proposta_id, tema_id } (27/09, frente AP): refaz só esta
 *   pauta com um ângulo novo, sem repetir o post parecido da memória editorial.
 * - editar_item { proposta_id, tema_id, campos }: a equipe muda um conteúdo da
 *   proposta à mão (sem IA); o que já está na agenda não muda.
 * - campanha_conteudos { campanha_id, quantidade?, tipos?, frameworks?,
 *   formato? }: os conteúdos da campanha na hora, em lotes paralelos, pelo
 *   arco da campanha; a equipe escolhe e manda para a agenda (gravar com tema_ids).
 * - gravar aceita tema_ids (só os escolhidos) e grava os itens em paralelo.
 *
 * Velocidade (25/09): raciocínio padrão medium (era o mais alto, max), temas em
 * três frentes paralelas (uma por fase), detalhar em lotes de 2 com 8 ao mesmo
 * tempo e gravação a cada lote, contexto em JSON compacto e enxuto onde só se
 * escreve. As respostas trazem tempos_ms de cada etapa.
 *
 * Regras: contexto so com dado real (nunca inventar); toda leitura e escrita
 * presa ao client_id da proposta; nenhuma falha responde 200.
 */

import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import { carregarModelo, chamarImagem, chamarTexto, cobrarJev, IaMotorErro, modeloPadrao, type ImagemEntrada, type ModeloIa } from "../_shared/ia-motor.ts";
import { reduzidaSemTransformacao } from "../_shared/imagem-reduzida.ts";
import { blocoDoMapaDoPainel } from "../_shared/mapa-do-painel.ts";
import { recortarDossie } from "../_shared/dossie-recortado.ts";
import {
  avisoDasImagensDeFora,
  avisoDoPeriodoCurto,
  base64DasImagens,
  dataCurta,
  FOLGA_DO_ANEXO,
  IMAGENS_LIDAS_AO_MESMO_TEMPO,
  imagensNoTetoDaChamada,
  LADO_DA_FOTO_LIDA,
  LADO_DO_ANEXO,
  MAX_BYTES_ANEXO,
  MAX_BYTES_FOTO_LIDA,
  MAX_BYTES_ORIGINAL,
  MAX_PIXELS_ANEXO_NA_FUNCAO,
  MAX_PIXELS_FOTO_NA_FUNCAO,
  periodoDosConteudosDaCampanha,
  quantidadeDaCampanha,
  respostaComAvisos,
} from "./tetos-do-pedido.ts";
import { jevPerguntar, JevErro, notaScore, type PerguntaJev } from "../_shared/jev.ts";
// Frente AE (28/09): tipos de campanha (promoção, lançamento, data comemorativa...), cada um com identidade e selo próprios.
import { blocoDoTipoParaOEstrategista, perguntaDoTipoDaCampanha, tipoDaCampanha, tipoPelaResposta, tipoValido, TIPOS_DE_CAMPANHA, type TipoDeCampanha } from "../_shared/tipos-de-campanha.ts";
import {
  createEditorialItem,
  createEditorialItemSchema,
  deterministicEditorialTaskId,
  requestIdFromTaskSource,
  WriteError,
  type WriteCtx,
} from "../_shared/mcp-write-services.ts";
import { auditLog } from "../_shared/mcp-audit.ts";
import { direcaoDoRoteiro } from "../_shared/direcao-arte.ts";
import { aplicarFotosDoPlano, pecasDoPlanoGravado } from "../_shared/fotos-do-plano.ts";
export { aplicarFotosDoPlano, pecasDoPlanoGravado };
// Frente MF (27/09): formato do perfil (só fotos, só artes ou alternar) e a mesa de cada item.
import { lerFormatoDoPerfil, marcarMesasDoPlano, reservarPostsDoPlano, textoDoPerfilParaOPlano } from "./mesa-do-item.ts";
import {
  blocoDaMarca,
  campanhaDaMarca,
  contasDaMarcaDoCliente,
  fotoDaMarca,
  kitComMarca,
  lerMarcaParaDirecaoDaMarca,
  type MarcaDoCliente,
  marcasDoCliente,
  projetosDoClienteNaMarca,
  resolverMarca,
} from "../_shared/marca.ts";
import { contextoCompletoParaPrompt } from "../_shared/contexto-completo-da-marca.ts";
// Frente MC (29/09): conta, dossiê, números e agenda da marca aberta (a CME não lê o @ nem os números da Acerbi).
import { projetoDaMarcaAberta } from "../_shared/heranca-da-marca.ts";
import { respostaComFolego } from "../_shared/resposta-com-folego.ts";
import {
  conferirLaminas,
  DESCRICAO_DO_TEXTO_DA_LAMINA,
  PALAVRAS_DA_CAPA,
  PALAVRAS_DO_APOIO,
  PALAVRAS_DO_TITULO,
  REGRA_DE_MENOS_TEXTO,
  textoDoAviso,
} from "../_shared/menos-texto-nas-laminas.ts";
// Frente CPY: o motor de copy da casa (limpeza e conferência da legenda, sem rede).
import { REGRA_DA_LEGENDA_NO_PLANO } from "../_shared/motor-de-copy.ts";
import { legendaDoItem } from "./modulos/legenda-do-item.ts";
// 12/10/2026: regras do carrossel (até 10 pela API, loop na 1ª, um pedido na última) e as legendas do plano pelo Jev.
import { avisosDoCarrossel, MAX_LAMINAS_PELA_API } from "../_shared/regras-do-carrossel.ts";
import { conferirLegendasComJev } from "./modulos/legendas-com-jev.ts";
import { lerConferencia, perguntasDaConferencia, type PecaParaConferir } from "./modulos/conferencia-da-campanha.ts";
import { normalizarPadrao, type PadraoDaCampanha } from "../_shared/padrao-da-campanha.ts";
import { blocoDoTomDaCampanha, nichoRegulado, ofertaInformada, tomDaCampanha } from "./modulos/tom-da-campanha.ts";
import { blocoDoEsquema, esquemaDaCampanha, esquemaPorId } from "./modulos/esquemas-de-campanha.ts";
// 22/10/2026: a linha do tempo da campanha (fases e datas em código; o modelo só escreve o conteúdo).
import { blocoDaLinhaDoTempo, calcularLinhaDoTempo, faseDaEtapa, faseNaData, type LinhaDoTempo, normalizarLinhaDoTempo, vagasDasPecas, type VagaDaPeca } from "./modulos/linha-do-tempo.ts";
import { type ConteudoDaPonta, conteudoDasPontas, ESQUEMA_DAS_PONTAS, itensDaReorganizacao, reorganizarPecas } from "./modulos/reorganizar-campanha.ts";
import { direcaoDoRoteiro as direcaoDoRoteiroDeVideo, ESQUEMA_DO_ROTEIRO_DE_VIDEO, normalizarRoteiroDeVideo, normalizarVideoPronto, type RoteiroDeVideo, type VideoProntoDaPeca } from "./modulos/roteiro-de-video.ts";
import {
  ajusteDaResposta,
  ESQUEMA_DAS_VERSOES_DO_ROTEIRO,
  ESQUEMA_DO_AJUSTE_DO_ROTEIRO,
  estadoDaEscolhaDoRoteiro,
  lerEscolhaDoRoteiro,
  normalizarCriatividade,
  normalizarDuracaoPedida,
  normalizarEstilo,
  normalizarOpcoesDoRoteiro,
  type OpcoesDoRoteiro,
  perguntaDaEscolhaDoRoteiro,
  tarefaDoAgenteDeRoteiro,
  tarefaDoAjusteDoRoteiro,
  versoesDaResposta,
} from "./modulos/agente-de-roteiro.ts";
import { blocoDoMercado, ESQUEMA_DO_MERCADO, mercadoComFonte, type MercadoDaCampanha, normalizarMercado } from "./modulos/mercado-da-campanha.ts";
import { ESQUEMA_DAS_REFERENCIAS_VIRAIS, focoDaBusca, pedidoDaBuscaViral, referenciasComFonte } from "./modulos/referencias-virais-de-video.ts";
import { aplicarMudanca as aplicarMudancaDaCampanha, ESQUEMA_DA_MUDANCA, type ItemDaMudanca, type ItemDaSerie, itensDaMudanca, itensEscolhidos, pecasComApelido as pecasDaCampanhaComApelido, REGRAS_DA_MUDANCA, type VersaoDaCampanha, versoesDaCampanha } from "./modulos/mudanca-da-campanha.ts";
// 12/10/2026: moldes dos posts que mais performaram (múltiplo do perfil + fórmula do gancho pelo Jev).
import { blocoDosMoldes, type Molde, moldesDosVencedores, type PostDoMolde } from "./modulos/moldes.ts";
// 02/10: refazer uma proposta no servidor (chamada interna com a chave de serviço e o x-cron-secret).
import {
  ACAO_REFAZER_INTERNO,
  autorizarChamadaInterna,
  corpoDoLoteRefeito,
  criadorPodeRefazer,
  type ItemAntigo,
  type LinhaRefeita,
  linhasDaPropostaAntiga,
  orientacaoDaMensagem,
  periodoGuardadoDaProposta,
} from "./modulos/refazer-interno.ts";
import { chave } from "../_shared/chaves.ts";
// 02/10: peça de foto (formato "foto", contrato com a Mesa Foto) e cadência pedida conferida semana a semana.
import {
  direcaoDeFotoCompleta,
  type DirecaoDeFoto,
  entregaDaPecaDeFoto,
  ESQUEMA_DA_DIRECAO_DE_FOTO,
  faltasDaDirecao,
  formatoDoMes,
  FORMATOS_DO_MES,
  linhasDaDirecaoDeFoto,
  normalizarDirecaoDeFoto,
  tituloDaPecaDeFoto,
} from "./modulos/peca-de-foto.ts";
import {
  type CadenciaDoMes,
  cadenciaDasFontes,
  cadenciaDosNumeros,
  conferirPlano,
  type ConferenciaDoMes,
  encaixarNaGrade,
  fraseDaCadencia,
  gradeDoMes,
  pareceTutorial,
  pendenciasDosItens,
  REGRAS_DE_CONTEUDO_DO_MES,
  textoDoAjuste,
  type VagaDoMes,
  formatoParaVaga,
  normalizarCadencia,
  temasNasVagas,
  aplicarAjusteDoPlano,
  formatoDaVaga,
  type ItemDoAjuste,
  pedidoPontual,
} from "./modulos/cadencia-do-mes.ts";
import { ESQUEMA_DA_MIDIA_DA_PECA, GANCHO_NO_VIDEO_DA_PAUTA, LINHA_SEM_FOTO_REAL, tipoDeMidia } from "./modulos/midia-da-peca-regras.ts";
import { blocoDaMistura, cadenciaDoNicho, comMisturaDoNicho, falaDaSugestao, misturaDoMes, perfilDaMistura, perfilDaResposta, perfilPorRegra, perguntaDaMistura, perguntasDasTrocas, type PerfilDeMistura, semanasDoPeriodo, trocasParaMisturar, mixDoPerfil } from "./modulos/mistura-do-nicho.ts";
import { blocoDasPautas, classificar, clientesComPautas, clientesQueGeram, CONFIG_DAS_PAUTAS, decidirAtrasados, descricaoDaTarefa, escolherPautas, eventoDoItem, type FatosDoCliente, FONTE_DA_TAREFA, geraPautas, gravarTarefaSemPisar, lotesPorColunas, medir, ORIGEM_DA_TAREFA, type Pauta, pautasQueValem, precisaPreparar, type ProjetoLido, projetosParaConferir, sequenciaDeFormatos, somarDias as somarDiasDaVigia, sugestaoDoResumo, type TarefaConferida, type TarefaLida, tarefasParaConferir, tarefaTerminal, textoComPautasTrocadas, textoComProva, tituloDaTarefa, urgencia } from "./modulos/vigia-do-calendario.ts";
import { escolherEspacos, type PecaSemData } from "./modulos/agenda-sozinha.ts";
// 24/10: a escolha de formatos da preparação (Stories e os dois caminhos do vídeo) e a troca de peças.
import { blocoDaEscolha, cadenciaComEscolha, caminhoDoNicho, caminhoDoVideo, caminhosDosVideos, descricaoDosStories, formatoDaOpcao, formatosNaEscolha, fraseDosStories, IDS_DAS_OPCOES, mixDaEscolha, normalizarEscolha, opcaoDoItem, opcaoDoTexto, ROTULO_DA_OPCAO, ROTULO_DO_CAMINHO, storiesDoPlano, tituloDosStories, type CaminhoDoVideo, type OpcaoDoMes, type StoryPlanejado } from "./modulos/escolha-do-mes.ts";
import { entregaDaOpcao, escopoDaEsteira, formatosDasOpcoes, fraseDaTrocaFeita, OPCOES_POR_TROCA, passosDaTroca, pedidoDaTroca, perguntasDaTroca, protecaoDaPeca, recomendadaDaTroca, trabalhoLivre, type PecaDaEsteira, type SituacaoDaPeca } from "./modulos/troca-da-peca.ts";
import {
  acaoDeAtualizarPublico,
  blocoDaDecisaoDoPublico,
  blocoDosArquivos,
  caberNoOrcamento,
  decidirPublico,
  estadoDoPublico,
  estimarTokens,
  MAX_CHARS_DO_MCP_NO_MES,
  MAX_CHARS_DO_MCP_NOS_GERADORES,
  MAX_CHARS_MENSAGEM_DO_MES,
  MAX_CHARS_POR_MENSAGEM_DO_HISTORICO,
  MAX_MENSAGENS_DO_HISTORICO,
  MESES_DA_AGENDA_LONGA,
  MODELO_DO_AGENTE_DO_MES,
  lotesDaCriacao,
  normalizarArquivos,
  normalizarCriacao,
  pedidoParaCriar,
  PAPEL_DO_AGENTE_DO_MES,
  PERGUNTAS_DO_PUBLICO,
  raciocinioDoMes,
  REGRAS_DO_AGENTE_DO_MES,
  resumoDosArquivos,
  TETO_TOKENS_DO_PEDIDO,
  TURNOS_COM_ARQUIVOS,
  type ArquivoLido,
  type CriacaoDeConteudos,
  type DecisaoDoPublico,
  type ItemParaCriar,
} from "./agente-mes-v2.ts";
import { contextoMcpAtivo, itensMcpDoCliente, paraATela, FONTES_MCP, TABELA_DOS_ITENS_MCP, type FonteMcp } from "../_shared/contexto-mcp.ts";
import {
  acaoGuardadaNaMensagem,
  confirmarAcaoGuardada,
  desfazerAcaoGuardada,
  ErroDaAcao,
  textoDoResultado,
  type ResultadoDoItem,
} from "../_shared/acoes-do-agente.ts";
import {
  blocoDaAgendaParaAcoes,
  campanhasComApelido,
  normalizarAcoesNaAgenda,
  normalizarGeracao,
  pecasComApelido,
  REGRA_DAS_ACOES_NA_AGENDA,
  type AcaoNaAgenda,
  type CampanhaComApelido,
  type CampanhaDaAgenda,
  type CamposDeTexto,
  type EdicaoDeTexto,
  type PecaComApelido,
  type PecaDaAgenda,
  diasDaPropostaLivre,
  janelaDoPedidoLivre,
  MAX_PECAS_NA_AGENDA_LONGA,
} from "./acoes-agenda.ts";
import {
  acaoComEscolha,
  blocoDoAlvo,
  candidatasDoPedido,
  decidirRoteamento,
  juntarAlvoNaAcao,
  perguntaDaIntencao,
  perguntasDoPedido,
  resolverAlvo,
  type AcaoComAlvo,
  type AlvoDoPedido,
  type DecisaoDoRoteamento,
} from "./alvo-citado.ts";
import {
  AGENTE_ESCOLHE,
  arcoDaCampanha,
  BASE_DO_ESTRATEGISTA,
  blocoDaEscolhaEditorial,
  escolhaVazia,
  estruturaDoConteudo,
  IDS_DOS_FRAMEWORKS,
  IDS_DOS_TIPOS,
  lerEscolhaEditorial,
  normalizarFramework,
  normalizarTipo,
  REGRA_DO_CARROSSEL,
  REGRA_DO_ESTATICO,
  rotuloEditorial,
  type EscolhaEditorial,
} from "../_shared/conhecimento-conteudo.ts";
import { conhecimentoCalendarioPara, type MomentoDoCalendario } from "../_shared/conhecimento-dos-agentes.ts";
import { resumoDoCerebro } from "../_shared/cerebro-nas-mesas.ts";
import { datasDoPeriodo, pautasDePesquisa, type DataSazonal } from "../_shared/conhecimento-social.ts";
import { hojeEmSaoPaulo, lerDesempenhoDoCliente, lerEvolucao, somarDiasIso } from "../_shared/evolucao.ts";
// Frente AP (27/09): memória editorial (nunca repetir, ângulo novo em sequência, números reais) e a checagem com o Jev.
import {
  blocoDaMemoriaEditorial,
  candidatosParecidos,
  chavesDaPauta,
  decidirEvolucao,
  type EvolucaoDaPauta,
  type MemoriaEditorial,
  montarMemoriaEditorial,
  normalizarEvolucao,
  type PautaParaChecar,
  perguntasDeRepeticao,
  type RespostaDeChoice,
} from "./modulos/memoria-editorial.ts";
import { DIVERSIDADE_NO_PLANO, variarAgoraNoMes } from "./modulos/diversidade-do-mes.ts";
import {
  diagnosticoDasFrentes,
  type DiagnosticoEstruturado,
  ESQUEMA_DIAGNOSTICO,
  GRACA_DO_DIAGNOSTICO_MS,
  normalizarDiagnostico,
  pedidoDoDiagnostico,
  resumoDoPerfil,
  textoCurtoDoDiagnostico,
  urlsDoTexto,
} from "./diagnostico.ts";
// Frente FS (29/09): leitura ou gravação que falha segue opcional, mas fica no log com o motivo.
import { registrarFalha } from "../_shared/falha-registrada.ts";
import { fecharNucleo, INSTRUCAO_DO_NUCLEO_DAS_MESAS, prepararNucleo } from "../_shared/nucleo-das-mesas.ts";
// Frente SPP (30/09): o método da casa (superpoderes) nas conversas e nas gerações do Mês e das campanhas.
import { comMetodosUsados, fecharComMetodo, type Momento, superpoderesPara } from "../_shared/superpoderes.ts";
// Frente AG1 (29/09): o agente aprende com cada pedido (regra duradoura pelo Jev) e diz as regras que seguiu.
import { anexoDasRegrasSeguidas, blocoDasRegras, esquemaComAprendizado, REGRA_DO_APRENDIZADO_NO_PROMPT, regraDoModelo, regrasSeguidasDoModelo } from "../_shared/aprendizado-do-pedido.ts";
import { aprenderComOPedido, lerRegrasDoDono } from "../_shared/aprendizado-nos-agentes.ts";
import { historicoParaOModelo, hojeParaOAgente } from "../_shared/conversa-segura.ts";
import { acoesDoSelo, type CampanhaDoSelo } from "./selo-da-campanha.ts";
// 22/10/2026: trilha e efeitos da campanha (ElevenLabs Music e Sound Effects; suno desligado).
import { acoesDaTrilha, type CampanhaDaTrilha } from "./modulos/trilha-da-campanha.ts";
import { acoesDaNarracao, type CampanhaDaNarracao, type PropostaDaNarracao } from "./modulos/narracao-da-campanha.ts";
import { trilhaDoBriefing } from "./modulos/trilha-da-campanha-regras.ts";
import { acaoDoSeloNaConversa, blocoDoSeloParaOEstrategista, type PedidoDoSeloNaConversa } from "./selo-na-conversa.ts";
import { falaDoSelo, type IntencaoDoSelo } from "../_shared/selo-da-campanha.ts";
import { acaoDaConversaDaCampanha, CAMPOS_DA_CAMPANHA_NA_CONVERSA, type CampanhaAtual, camposDaCampanhaNaConversa, mudancasDaCampanha, patchParaVoltar } from "./campanha-na-conversa.ts";
import { PREFLIGHT_CACHE } from "../_shared/cors.ts";
import { baseDoAgente } from "../_shared/base-do-agente.ts";

/**
 * Tempo limite de cada chamada de texto do calendário: propor temas e detalhar o
 * mês com raciocínio alto passam dos 120 s padrão do motor (Outubro, Novembro e
 * Dezembro caíram em 504 em 24/09/2026). A função responde com fôlego.
 */
const TIMEOUT_CALENDARIO_MS = 300_000;

/**
 * Orçamento de uma ação longa (25/09): a plataforma mata a função no relógio
 * de 400 s e, antes, o detalhar só gravava no fim; um mês com raciocínio máximo
 * passava do relógio e NADA entrava no mês. Agora cada lote grava ao terminar e,
 * depois deste tempo, nenhum lote novo começa: a resposta volta com `faltam` e a
 * próxima chamada faz só o resto.
 */
const ORCAMENTO_DA_ACAO_MS = 200_000;

/** Raciocínio padrão sem escolha da equipe (25/09): medium escreve igual e responde várias vezes mais rápido que max. */
const RACIOCINIO_PADRAO = "medium";

/** Conteúdo rápido: uma chamada, raciocínio baixo. */
const RACIOCINIO_RAPIDO = "low";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  ...PREFLIGHT_CACHE,
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATA = /^\d{4}-\d{2}-\d{2}$/;
const AGENTE = "estrategista";
const REF_TIPO = "calendario_proposta";

// Principal fixo do backend para a escrita na agenda. O id da tarefa nasce de
// principal + chave de idempotencia (deterministicEditorialTaskId), entao com
// um principal fixo a mesma proposta e o mesmo item geram sempre a mesma
// tarefa, seja quem for da equipe que clicar em gravar de novo. Quem pediu
// fica no registro de auditoria (mcp_audit_log).
export const PRINCIPAL_MESA = "mesa:agente-calendario";

// Tema por lote no detalhamento e quantos lotes rodam ao mesmo tempo. Dois
// temas por lote e oito ao mesmo tempo (25/09): um mês de até 16 temas sai numa
// onda só, e cada chamada escreve metade do que escrevia (resposta mais curta).
const TEMAS_POR_LOTE = 2;
const LOTES_EM_PARALELO = 8;

// Gravar na agenda: itens em paralelo (antes, um por vez).
const GRAVACOES_EM_PARALELO = 5;

// Limite da descricao do item editorial (createEditorialItemSchema).
const LIMITE_DESCRICAO = 4000;

// 02/10: "foto" é a peça de foto feita na Mesa Foto (modulos/peca-de-foto.ts); a entrega da tarefa
// segue a lista do MCP (sem "foto"): entregaDaPecaDeFoto escolhe carrossel ou post único.
export const FORMATOS = ["carrossel", "estatico", "foto", "video"] as const;
type Formato = typeof FORMATOS[number];
const FORMATO_PARA_ENTREGA: Record<Formato, "carousel" | "static" | "video"> = { carrossel: "carousel", estatico: "static", foto: "carousel", video: "video" };
/** Entrega da tarefa do item na Agenda. */
const entregaDoItem = (item: Pick<Item, "formato" | "foto">) => (item.formato === "foto" ? entregaDaPecaDeFoto(item.foto) : FORMATO_PARA_ENTREGA[item.formato]);

const OBJETIVOS = [
  "viralizacao_descoberta",
  "conscientizacao_educacao",
  "autoridade_confianca",
  "engajamento_relacionamento",
  "conversao_vendas",
] as const;
const ROTULO_OBJETIVO: Record<string, string> = {
  viralizacao_descoberta: "Viralização e descoberta",
  conscientizacao_educacao: "Conscientização e educação",
  autoridade_confianca: "Autoridade e confiança",
  engajamento_relacionamento: "Engajamento e relacionamento",
  conversao_vendas: "Conversão e vendas",
};
const ROTULO_FASE: Record<string, string> = {
  "1": "Fase 1: descoberta, identificação do problema e reconhecimento da marca",
  "2": "Fase 2: educação, diferenciais, funcionamento, localização e quebra de objeções",
  "3": "Fase 3: provas, benefícios, ofertas, conversão, recorrência e indicação",
};

// ------------------------------------------------------------------ tipos

type Tema = {
  id: string;
  tema: string;
  pilar: string;
  fase: string;
  objetivo: string;
  por_que: string;
  formato_sugerido: Formato;
  sazonal: boolean;
  data_sazonal: string | null;
  jev: { aderencia: number | null; potencial: number | null } | null;
  escolhido: boolean;
  /** Tipo de conteúdo e framework (_shared/conhecimento-conteudo.ts); "" quando o modelo não declarou. */
  tipo_editorial?: string;
  framework?: string;
};

type Card = { ordem: number; funcao: string; texto: string; ilustracao: string; estilo: string };

type Item = {
  /** Frente MF: a mesa que faz o item (foto: Mesa Foto; arte: Estúdio), pelo formato do perfil. */
  mesa?: "foto" | "arte" | "video" | null;
  tema_id: string;
  data: string;
  formato: Formato;
  pilar: string;
  fase: string;
  publico: string;
  tema: string;
  gancho: string;
  resumo: string;
  copy: string;
  cta: string;
  objetivo: string;
  metrica_principal: string;
  palavra_chave: string;
  termo_regional: string | null;
  /** 17/10: o hype, o assunto em alta no nicho ou o movimento sobre um concorrente que a pauta usa ("" = nenhum). */
  gancho_do_momento?: string;
  status: string;
  tipo_conteudo: "principal" | "extra_sazonal";
  carrossel_infinito: boolean;
  cards: Card[];
  // Preenchido no gravar: a tarefa da agenda deste item (criada ou ja
  // existente). O estudio-arte acha o roteiro dos cards por itens[].task_id.
  task_id?: string | null;
  /** Campanha (mesa_campanhas) a que o conteúdo pertence; o Estúdio segue a identidade dela. */
  campanha_id?: string | null;
  /** Tipo de conteúdo e framework que o roteiro segue. */
  tipo_editorial?: string;
  framework?: string;
  /** Instrução de arte da equipe (ex.: "troque o céu por pôr do sol"); vai para a direção do Estúdio. */
  instrucao_arte?: string;
  /** Etapa da campanha (aquecimento, lançamento...), só em conteúdo de campanha. */
  etapa?: string;
  /** Lâminas que passaram do limite de palavras e foram encurtadas no código (menos-texto-nas-laminas.ts). */
  avisos_de_texto?: string[];
  /** Frente AP: o ângulo desta pauta (passo seguinte, erro comum, caso real...). */
  angulo?: string;
  /** Frente AP: apelido da memória editorial que esta pauta continua (E7), como o modelo marcou. */
  continua_de?: string | null;
  /** Frente AP: tema novo, ângulo novo de um post anterior ou repetição (código + Jev). */
  evolucao?: EvolucaoDaPauta;
  /** 02/10: peça de foto (formato "foto"): a direção para a Mesa Foto, no contrato de modulos/peca-de-foto.ts. */
  foto?: DirecaoDeFoto | null;
  video?: DirecaoDeVideoDaPauta | null;
  /** 22/10/2026: o roteiro da peça de vídeo da campanha (gancho, cenas, falas, texto na tela, duração e trilha). */
  roteiro_video?: RoteiroDeVideo | null;
  /** 23/10/2026: as versões do agente de roteiro, para a pessoa escolher ali mesmo (mesmo saindo da tela). */
  roteiro_opcoes?: OpcoesDoRoteiro | null;
  /** 23/10/2026: o vídeo pronto da peça (enviado na campanha ou escolhido no Workspace). */
  video_pronto?: VideoProntoDaPeca | null;
  /** Título do item (peça de foto: o tema, como a Mesa Foto lê). */
  titulo?: string;
  /** 24/10: o caminho do vídeo (gravar com roteiro ou gerar com IA); a peça abre nele. */
  caminho_video?: CaminhoDoVideo | null;
  /** 24/10: a peça virou a sequência de Stories do dia (troca); a tarefa é "story" e abre na aba Stories. */
  stories?: boolean;
};

type Proposta = {
  id: string;
  client_id: string;
  project_id: string | null;
  periodo_inicio: string;
  periodo_fim: string;
  parametros: Record<string, unknown>;
  status: string;
  diagnostico: string | null;
  temas: Tema[];
  itens: Item[];
  conversa_id: string | null;
  task_ids: string[];
  criado_por: string | null;
  criado_em: string;
  gravada_em: string | null;
  /** Tocado pelo gatilho a cada mudança: a sugestão do agente só vale sobre a versão que ela leu. */
  atualizado_em?: string;
  /** 24/10: o cliente posta no sábado e no domingo (mesa_cliente_config.postar_fim_de_semana); só na memória, nunca gravado. */
  _fim_de_semana?: boolean;
};

/**
 * Quem chamou. `interno`: chamada interna (refazer_proposta_interno), sem
 * sessão; o acesso do autor ao cliente já foi conferido do lado do serviço e
 * vale só para esse cliente.
 */
type Chamador = { userId: string; token: string; interno?: { clientId: string } };

class ErroHttp extends Error {
  constructor(public status: number, public codigo: string, mensagem: string, public extra: Record<string, unknown> = {}) {
    super(mensagem);
  }
}

// ------------------------------------------------------------------ datas

/** Dia da semana de uma data YYYY-MM-DD (0 domingo, 6 sabado), sem fuso. */
function diaDaSemana(data: string): number {
  return new Date(`${data}T12:00:00.000Z`).getUTCDay();
}

export function ehDiaUtil(data: string): boolean {
  if (!DATA.test(data)) return false;
  const d = diaDaSemana(data);
  return d >= 1 && d <= 5;
}

/** Dias corridos entre duas datas AAAA-MM-DD (fim incluído). */
export function diasEntre(inicio: string, fim: string): number {
  return Math.round((Date.parse(`${fim}T00:00:00Z`) - Date.parse(`${inicio}T00:00:00Z`)) / 86_400_000) + 1;
}

function somarDias(data: string, n: number): string {
  const d = new Date(`${data}T12:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/**
 * Todos os dias de segunda a sexta do periodo, em ordem. 24/10: cliente com
 * postar_fim_de_semana = true ganha também o sábado e o domingo.
 */
export function diasUteisDoPeriodo(inicio: string, fim: string, fimDeSemana = false): string[] {
  const dias: string[] = [];
  for (let d = inicio; d <= fim && dias.length < 400; d = somarDias(d, 1)) {
    if (ehDiaUtil(d) || (fimDeSemana && DATA.test(d))) dias.push(d);
  }
  return dias;
}

/** 24/10: o cliente posta no fim de semana? (mesa_cliente_config.postar_fim_de_semana; sem linha ou erro, não). */
export async function fimDeSemanaDoCliente(servico: SupabaseClient, clientId: string): Promise<boolean> {
  if (!UUID.test(String(clientId || ""))) return false;
  try {
    const { data } = await servico.from("mesa_cliente_config").select("postar_fim_de_semana").eq("client_id", clientId).maybeSingle();
    return (data as { postar_fim_de_semana?: boolean } | null)?.postar_fim_de_semana === true;
  } catch {
    return false;
  }
}

/**
 * Leva uma data para um dia util dentro do periodo: mantem se ja for; senao o
 * proximo dia util do periodo; sem proximo, o anterior mais perto.
 */
export function normalizarDataUtil(data: string | null | undefined, uteis: string[]): string {
  if (uteis.length === 0) throw new ErroHttp(400, "periodo_sem_dia_util", "O período não tem nenhum dia de segunda a sexta.");
  const d = typeof data === "string" && DATA.test(data) ? data : "";
  if (d && uteis.includes(d)) return d;
  if (!d) return uteis[0];
  const proximo = uteis.find((u) => u >= d);
  return proximo ?? uteis[uteis.length - 1];
}

/**
 * Distribui n publicacoes pelos dias uteis, espalhadas de forma regular.
 * Prefere dias sem item editorial ja existente quando ha dias livres bastantes.
 */
export function distribuirDatas(n: number, uteis: string[], ocupados: Set<string>): string[] {
  if (uteis.length === 0) throw new ErroHttp(400, "periodo_sem_dia_util", "O período não tem nenhum dia de segunda a sexta.");
  const livres = uteis.filter((d) => !ocupados.has(d));
  const base = livres.length >= n ? livres : uteis;
  const out: string[] = [];
  for (let i = 0; i < n; i++) out.push(base[Math.floor((i * base.length) / Math.max(n, 1))]);
  return out;
}

/**
 * 17/10: as datas propostas (espalhadas) passam pela agenda inteligente: ficam quando o dia cabe no limite do
 * cliente; senão vão para o próximo espaço livre do período. Uma leva grande se espalha em vez de empilhar.
 */
export function datasPelaAgenda(propostas: string[], uteis: string[], ctx: Pick<Contexto, "ocupacao" | "regraDoDia">): string[] {
  if (!uteis.length) return propostas;
  const hoje = hojeSaoPaulo();
  return encaixarNaAgenda(propostas.map((d) => ({ data: d, hype: false })), ctx.ocupacao, { hoje, inicio: uteis[0], fim: uteis[uteis.length - 1], regra: ctx.regraDoDia })
    .map((e) => e.data);
}

/** As datas que o pedido cita (AAAA-MM-DD, DD/MM, DD/MM/AAAA, "hoje", "amanhã"): essas a equipe escolheu. */
export function datasCitadas(mensagem: string, hoje: string): Set<string> {
  const t = String(mensagem || "").toLowerCase();
  const saida = new Set<string>();
  const ano = Number(hoje.slice(0, 4));
  for (const m of t.match(/\b\d{4}-\d{2}-\d{2}\b/g) || []) saida.add(m);
  const re = /\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(t))) {
    const d = Number(m[1]), mes = Number(m[2]);
    if (d < 1 || d > 31 || mes < 1 || mes > 12) continue;
    let a = m[3] ? Number(m[3].length === 2 ? `20${m[3]}` : m[3]) : ano;
    const iso = (x: number) => `${x}-${String(mes).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    // Sem ano e já passou: é o do ano que vem.
    if (!m[3] && iso(a) < hoje) a += 1;
    saida.add(iso(a));
  }
  if (/\bhoje\b/.test(t)) saida.add(hoje);
  if (/\bamanh[aã]\b/.test(t)) saida.add(somarDias(hoje, 1));
  return saida;
}

// ------------------------------------------------------------ normalizacao

const texto = (v: unknown, max = 2000) => (typeof v === "string" ? v.trim().slice(0, max) : "");

function normalizarFormato(v: unknown, cards: unknown[]): Formato {
  // 02/10: foto, fotos, ensaio e foto de produto são peça de foto (Mesa Foto).
  const f = formatoDoMes(v);
  if (f) return f;
  // Outro formato sem contrato (como story) vira carrossel
  // quando ha mais de um card, senao estatico.
  return cards.length > 1 ? "carrossel" : "estatico";
}

function normalizarObjetivo(v: unknown): string {
  const s = String(v ?? "");
  return (OBJETIVOS as readonly string[]).includes(s) ? s : "conscientizacao_educacao";
}

function normalizarFase(v: unknown): string {
  const s = String(v ?? "").replace(/\D/g, "");
  return s === "1" || s === "2" || s === "3" ? s : "2";
}

function normalizarCards(v: unknown, formato: Formato, avisos: string[] = []): Card[] {
  const lista = Array.isArray(v) ? v : [];
  let cards = lista
    .map((c, i) => {
      const o = (c ?? {}) as Record<string, unknown>;
      return {
        ordem: Number.isFinite(Number(o.ordem)) ? Number(o.ordem) : i + 1,
        funcao: texto(o.funcao, 200),
        texto: texto(o.texto, 1200),
        ilustracao: texto(o.ilustracao, 800),
        estilo: texto(o.estilo, 600),
      };
    })
    .filter((c) => c.texto || c.ilustracao)
    .sort((a, b) => a.ordem - b.ordem);
  if (formato === "estatico") cards = cards.slice(0, 1);
  // 12/10/2026: carrossel até 10 lâminas (a API do Instagram não publica mais que isso; a entrega travava
  // lá na frente) e os avisos de estrutura do carrossel (aviso, nunca reescrita).
  if (formato === "carrossel") {
    for (const a of avisosDoCarrossel(cards)) avisos.push(a);
    cards = cards.slice(0, MAX_LAMINAS_PELA_API);
  }
  // Menos texto nas lâminas: o que ainda passa do limite sai cortado no fim de frase, com aviso (sem nova chamada).
  const conferido = conferirLaminas(cards.slice(0, 20).map((c, i) => ({ ...c, ordem: i + 1 })));
  for (const a of conferido.avisos) avisos.push(textoDoAviso(a));
  return conferido.cards;
}

/**
 * Legenda do item pelo motor de copy: sem travessão, espaços e aspas limpos,
 * no teto do Instagram, e os avisos que importam no Mês (clichê de IA,
 * promessa proibida, tamanho, gancho longo; CTA só quando o item não tem um).
 */
export function copyDoItem(copy: unknown, cta: unknown): { texto: string; avisos: string[] } {
  // A regra mora no motor (legendaDoItem, testada no vitest); aqui só o recorte de tamanho do Mês.
  return legendaDoItem(texto(copy, 2400), !!texto(cta, 300));
}

export function normalizarItem(bruto: unknown, uteis: string[], dataPadrao?: string): Item {
  const o = (bruto ?? {}) as Record<string, unknown>;
  const cardsBrutos = Array.isArray(o.cards) ? o.cards : [];
  const formato = normalizarFormato(o.formato, cardsBrutos);
  const avisosDeTexto: string[] = [];
  const cards = normalizarCards(cardsBrutos, formato, avisosDeTexto);
  const tipo = String(o.tipo_conteudo ?? "") === "extra_sazonal" ? "extra_sazonal" : "principal";
  // Frente CPY: a legenda passa pelo motor de copy (limpeza da casa e conferência em código, como aviso; sem nova chamada).
  const legenda = copyDoItem(o.copy, o.cta);
  for (const a of legenda.avisos) avisosDeTexto.push(a);
  return {
    tema_id: texto(o.tema_id, 40),
    // Data sempre de segunda a sexta dentro do periodo.
    data: normalizarDataUtil(dataPadrao ?? (o.data as string), uteis),
    formato,
    pilar: texto(o.pilar, 200),
    fase: normalizarFase(o.fase),
    publico: texto(o.publico, 400),
    tema: texto(o.tema, 200),
    gancho: texto(o.gancho, 400),
    resumo: texto(o.resumo, 1200),
    copy: legenda.texto,
    cta: texto(o.cta, 300),
    objetivo: normalizarObjetivo(o.objetivo),
    metrica_principal: texto(o.metrica_principal, 200),
    palavra_chave: texto(o.palavra_chave, 120),
    termo_regional: texto(o.termo_regional, 120) || null,
    gancho_do_momento: texto(o.gancho_do_momento, 200),
    status: texto(o.status, 60) || "planejado",
    tipo_conteudo: tipo,
    carrossel_infinito: formato === "carrossel" && o.carrossel_infinito === true,
    cards,
    tipo_editorial: normalizarTipo(o.tipo_editorial),
    framework: normalizarFramework(o.framework),
    ...(texto(o.instrucao_arte, 600) ? { instrucao_arte: texto(o.instrucao_arte, 600) } : {}),
    ...(texto(o.etapa, 60) ? { etapa: texto(o.etapa, 60) } : {}),
    ...(avisosDeTexto.length ? { avisos_de_texto: avisosDeTexto } : {}),
    // Frente AP: ângulo e relação com a memória editorial (vazios: o item fica como antes).
    ...(texto(o.angulo, 120) ? { angulo: texto(o.angulo, 120) } : {}),
    ...(/^E\d{1,3}$/i.test(texto(o.continua_de, 8)) ? { continua_de: texto(o.continua_de, 8).toUpperCase() } : {}),
    ...(normalizarEvolucao(o.evolucao) ? { evolucao: normalizarEvolucao(o.evolucao)! } : {}),
    // 02/10: peça de foto vai para a Mesa Foto com a direção do contrato (e o título, como os outros itens).
    ...(formato === "video" ? { mesa: "video" as const, video: normalizarVideoDaPauta(o.video) } : {}),
    // 24/10: o caminho do vídeo (gravar com roteiro ou gerar com IA), quando o item já nasce com ele.
    ...(formato === "video" && caminhoDoVideo(o.caminho_video) ? { caminho_video: caminhoDoVideo(o.caminho_video) } : {}),
    ...(formato === "video" && normalizarRoteiroDeVideo(o.roteiro_video) ? { roteiro_video: normalizarRoteiroDeVideo(o.roteiro_video) } : {}),
    ...(formato === "video" && normalizarOpcoesDoRoteiro(o.roteiro_opcoes) ? { roteiro_opcoes: normalizarOpcoesDoRoteiro(o.roteiro_opcoes) } : {}),
    ...(formato === "video" && normalizarVideoPronto(o.video_pronto) ? { video_pronto: normalizarVideoPronto(o.video_pronto) } : {}),
    ...(formato === "foto"
      ? { mesa: "foto" as const, titulo: texto(o.tema, 200), foto: normalizarDirecaoDeFoto(o.foto, { tema: texto(o.tema, 200), objetivo: texto(o.resumo, 300) }) }
      : {}),
  };
}

/**
 * Troca o formato de um item (sem IA): foto ganha a direção (a que tinha ou um
 * ponto de partida concreto pelo tema) e vai para a Mesa Foto; carrossel e
 * estático voltam para o Estúdio. Estático fica com uma lâmina.
 */
export function itemNoFormato(item: Item, formato: Formato): Item {
  const novo: Item = { ...item, formato };
  if (formato === "video") { novo.mesa = "video"; novo.video = normalizarVideoDaPauta(item.video); novo.cards = []; novo.carrossel_infinito = false; delete novo.foto; return novo; }
  delete novo.video;
  delete novo.caminho_video;
  if (novo.mesa === "video") novo.mesa = null;
  if (formato === "foto") {
    novo.mesa = "foto";
    novo.titulo = item.tema;
    novo.foto = direcaoDeFotoCompleta(normalizarDirecaoDeFoto(item.foto, { tema: item.tema, objetivo: item.resumo }), item.tema);
    novo.carrossel_infinito = false;
    return novo;
  }
  delete novo.foto;
  delete novo.titulo;
  if (item.mesa === "foto") novo.mesa = null;
  if (formato === "estatico") {
    novo.cards = item.cards.slice(0, 1);
    novo.carrossel_infinito = false;
  }
  return novo;
}

/**
 * O que a equipe já pôs no item e o modelo não reescreve: a tarefa da agenda,
 * a campanha e a instrução de arte seguem pelo tema_id quando o item volta de
 * uma conversa.
 */
export function manterDoAnterior(itens: Item[], anteriores: Item[]): Item[] {
  const porTema = new Map(anteriores.map((i) => [i.tema_id, i]));
  return itens.map((i) => {
    const a = porTema.get(i.tema_id);
    if (!a) return i;
    const out: Item = { ...i };
    if (!out.task_id && a.task_id) out.task_id = a.task_id;
    if (!out.campanha_id && a.campanha_id) out.campanha_id = a.campanha_id;
    if (!out.instrucao_arte && a.instrucao_arte) out.instrucao_arte = a.instrucao_arte;
    if (!out.etapa && a.etapa) out.etapa = a.etapa;
    if (!out.tipo_editorial && a.tipo_editorial) out.tipo_editorial = a.tipo_editorial;
    if (!out.framework && a.framework) out.framework = a.framework;
    // Frente AP: a checagem da memória editorial fica enquanto o tema e o gancho não mudam.
    if (!out.evolucao && a.evolucao && out.tema === a.tema && out.gancho === a.gancho) out.evolucao = a.evolucao;
    if (!out.angulo && a.angulo) out.angulo = a.angulo;
    // 02/10: a direção da foto que a equipe ou o ajuste já fecharam segue quando o modelo volta sem ela.
    if (out.formato === "foto" && a.formato === "foto" && a.foto && faltasDaDirecao(out.foto).length && !faltasDaDirecao(a.foto).length) out.foto = a.foto;
    return out;
  });
}

function normalizarTema(bruto: unknown, id: string, anterior?: Tema): Tema {
  const o = (bruto ?? {}) as Record<string, unknown>;
  // 02/10: o tema pode sugerir peça de foto (Mesa Foto).
  const sugerido = formatoDoMes(o.formato_sugerido);
  const fmt: Formato = sugerido === "foto" || sugerido === "estatico" || sugerido === "video" ? sugerido : "carrossel";
  return {
    id,
    tema: texto(o.tema, 200),
    pilar: texto(o.pilar, 200),
    fase: normalizarFase(o.fase),
    objetivo: normalizarObjetivo(o.objetivo),
    por_que: texto(o.por_que, 1200),
    formato_sugerido: fmt,
    sazonal: o.sazonal === true,
    data_sazonal: typeof o.data_sazonal === "string" && DATA.test(o.data_sazonal) ? o.data_sazonal : null,
    jev: anterior?.jev ?? null,
    escolhido: typeof o.escolhido === "boolean" ? o.escolhido : anterior?.escolhido ?? false,
    tipo_editorial: normalizarTipo(o.tipo_editorial) || anterior?.tipo_editorial || "",
    framework: normalizarFramework(o.framework) || anterior?.framework || "",
  };
}

// ------------------------------------------------------------ esquemas JSON
// Saida estrita: todo campo obrigatorio, sem campo extra; opcional vira null.

const S = (type: string | string[], extra: Record<string, unknown> = {}) => ({ type, ...extra });
const obj = (props: Record<string, unknown>) => ({
  type: "object",
  properties: props,
  required: Object.keys(props),
  additionalProperties: false,
});

const ESQUEMA_TEMA = obj({
  id: S("string"),
  tema: S("string"),
  pilar: S("string"),
  fase: S("string", { enum: ["1", "2", "3"] }),
  objetivo: S("string", { enum: [...OBJETIVOS] }),
  por_que: S("string"),
  formato_sugerido: S("string", { enum: [...FORMATOS] }),
  sazonal: S("boolean"),
  data_sazonal: S(["string", "null"]),
  tipo_editorial: S("string", { enum: [...IDS_DOS_TIPOS] }),
  framework: S("string", { enum: [...IDS_DOS_FRAMEWORKS] }),
});

const ESQUEMA_CARD = obj({
  ordem: S("integer"),
  funcao: S("string"),
  texto: S("string", { description: DESCRICAO_DO_TEXTO_DA_LAMINA }),
  ilustracao: S("string"),
  estilo: S("string"),
});

const ESQUEMA_ITEM = obj({
  tema_id: S("string"),
  data: S("string"),
  formato: S("string", { enum: [...FORMATOS] }),
  pilar: S("string"),
  fase: S("string", { enum: ["1", "2", "3"] }),
  publico: S("string"),
  tema: S("string"),
  gancho: S("string"),
  resumo: S("string"),
  copy: S("string"),
  cta: S("string"),
  objetivo: S("string", { enum: [...OBJETIVOS] }),
  metrica_principal: S("string"),
  palavra_chave: S("string"),
  termo_regional: S(["string", "null"]),
  gancho_do_momento: S("string"),
  status: S("string"),
  tipo_conteudo: S("string", { enum: ["principal", "extra_sazonal"] }),
  carrossel_infinito: S("boolean"),
  cards: { type: "array", items: ESQUEMA_CARD },
  tipo_editorial: S("string", { enum: [...IDS_DOS_TIPOS] }),
  framework: S("string", { enum: [...IDS_DOS_FRAMEWORKS] }),
  // Frente AP: o ângulo do conteúdo e a relação com a memória editorial (sequência de evolução).
  angulo: S("string", { description: "O ângulo deste conteúdo em poucas palavras (ex.: desejo, decisão, objeção, ocasião, erro comum, caso real, prova)." }),
  continua_de: S(["string", "null"], { description: "Apelido do item da MEMÓRIA EDITORIAL que este conteúdo continua com ângulo novo (ex.: E7); null quando é tema novo." }),
  // 02/10: peça de foto (formato foto): a direção para a Mesa Foto; null nos outros formatos.
  video: ESQUEMA_VIDEO_DA_PAUTA,
  foto: { ...ESQUEMA_DA_DIRECAO_DE_FOTO, type: ["object", "null"], description: "Só no formato foto: a direção concreta da foto real (produto, ângulos, cenário, luz). Nos outros formatos, null." },
});

export const ESQUEMA_TEMAS = {
  nome: "temas_do_periodo",
  schema: obj({
    diagnostico: S("string"),
    publicos_prioritarios: { type: "array", items: S("string") },
    pilares: { type: "array", items: S("string") },
    pesquisa: S("string"),
    hipoteses: { type: "array", items: S("string") },
    temas: { type: "array", items: ESQUEMA_TEMA },
  }),
};

const ESQUEMA_ITENS = {
  nome: "itens_detalhados",
  schema: obj({ itens: { type: "array", items: ESQUEMA_ITEM } }),
};

const ESQUEMA_CONVERSA = {
  nome: "ajuste_da_proposta",
  schema: obj({
    resposta: S("string"),
    diagnostico: S(["string", "null"]),
    temas: { type: ["array", "null"], items: ESQUEMA_TEMA },
    itens: { type: ["array", "null"], items: ESQUEMA_ITEM },
  }),
};

// ------------------------------------------------------------ banco e acesso

function clienteServico(): SupabaseClient {
  return createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** Cliente do banco com o JWT de quem chamou: can_access_client le auth.uid(). */
function clienteDoChamador(token: string): SupabaseClient {
  return createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

async function identificar(req: Request, servico: SupabaseClient): Promise<Chamador> {
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!token) throw new ErroHttp(401, "sessao_expirada", "Sessão expirada. Entre de novo no painel.");
  const { data: user } = await servico.auth.getUser(token);
  const userId = user?.user?.id;
  if (!userId) throw new ErroHttp(401, "sessao_expirada", "Sessão expirada. Entre de novo no painel.");
  const { data: staff, error } = await servico.rpc("is_staff", { _user_id: userId });
  if (error) throw new ErroHttp(503, "autorizacao_indisponivel", "Não foi possível conferir a permissão agora.");
  if (staff !== true) throw new ErroHttp(403, "somente_equipe", "Somente a equipe usa o estrategista.");
  return { userId, token };
}

/** Equipe com acesso ao cliente, conferido no banco com o JWT de quem chamou. */
async function exigirAcessoAoCliente(chamador: Chamador, clientId: string) {
  if (!UUID.test(clientId)) throw new ErroHttp(400, "client_id_invalido", "client_id precisa ser um UUID.");
  // Chamada interna: o autor foi conferido no serviço (is_staff e a regra de can_access_client) só para este cliente.
  if (chamador.interno) {
    if (chamador.interno.clientId === clientId) return;
    throw new ErroHttp(403, "sem_acesso_ao_cliente", "A chamada interna vale só para o cliente da proposta.");
  }
  const { data, error } = await clienteDoChamador(chamador.token).rpc("can_access_client", { _client_id: clientId });
  if (error) throw new ErroHttp(503, "autorizacao_indisponivel", "Não foi possível conferir o acesso ao cliente agora.");
  if (data !== true) throw new ErroHttp(403, "sem_acesso_ao_cliente", "Você não tem acesso a este cliente.");
}

/**
 * Dias úteis que valem para a proposta. Pedido livre e conteúdo rápido nascem
 * com o período dos próprios itens (às vezes um dia só); ajustar a data precisa
 * da janela do pedido (acoes-agenda.ts, diasDaPropostaLivre): de hoje (ou do
 * início, se antes) até 30 dias depois de hoje, esticada até a última data
 * citada no pedido e até o último conteúdo. Antes somava 30 dias ao FIM e a
 * janela transbordava sem motivo (anti-bug 26/09, AB2).
 */
function diasUteisDaProposta(p: Proposta): string[] {
  const fds = p._fim_de_semana === true;
  const origem = String((p.parametros ?? {}).origem ?? "");
  const periodo = p.parametros?.periodo_pedido as { inicio?: unknown; fim?: unknown } | null | undefined;
  if (periodo !== undefined) {
    if (!periodo || typeof periodo !== "object" || typeof periodo.inicio !== "string" || periodo.fim === undefined) throw new ErroHttp(400, "periodo_do_pedido_invalido", "O período desta proposta está incompleto. Gere uma nova proposta.");
    try { return janelaDoPedidoComLimite(periodo.inicio, "", periodo.fim, undefined, fds).uteis; }
    catch (e) {
      if (e instanceof ErroDoPeriodoDoPedido) throw new ErroHttp(400, e.codigo, e.message);
      throw e;
    }
  }
  if (origem !== "pedido_livre" && origem !== "conteudo_rapido") return diasUteisDoPeriodo(p.periodo_inicio, p.periodo_fim, fds);
  return diasDaPropostaLivre({ periodo_inicio: p.periodo_inicio, periodo_fim: p.periodo_fim, mensagem: p.parametros.mensagem }, hojeSaoPaulo(), fds);
}

async function carregarProposta(servico: SupabaseClient, id: unknown): Promise<Proposta> {
  const pid = String(id ?? "");
  if (!UUID.test(pid)) throw new ErroHttp(400, "proposta_id_invalido", "proposta_id precisa ser um UUID.");
  const { data, error } = await servico.from("calendario_propostas").select("*").eq("id", pid).maybeSingle();
  if (error) throw new ErroHttp(500, "proposta_indisponivel", "Não foi possível ler a proposta.");
  if (!data) throw new ErroHttp(404, "proposta_inexistente", "Proposta não encontrada.");
  const p = data as Proposta;
  p.temas = Array.isArray(p.temas) ? p.temas : [];
  p.itens = Array.isArray(p.itens) ? p.itens : [];
  p.parametros = (p.parametros ?? {}) as Record<string, unknown>;
  p.task_ids = Array.isArray(p.task_ids) ? p.task_ids : [];
  p._fim_de_semana = await fimDeSemanaDoCliente(servico, p.client_id);
  return p;
}

/** Atualiza a proposta sempre presa ao client_id dela. */
async function salvarProposta(servico: SupabaseClient, p: Proposta, campos: Record<string, unknown>): Promise<Proposta> {
  // 12/10/2026: a proposta que fica pronta tem as legendas conferidas pelo Jev (avisos, nunca reescrita).
  if (campos.status === "pronta" && Array.isArray(campos.itens)) {
    await conferirLegendasComJev(servico, campos.itens as Item[], { clientId: p.client_id, criadoPor: p.criado_por ?? null, referenciaId: p.id });
  }
  const { data, error } = await servico
    .from("calendario_propostas")
    .update(campos)
    .eq("id", p.id)
    .eq("client_id", p.client_id)
    .select("*")
    .single();
  if (error || !data) throw new ErroHttp(500, "proposta_nao_salva", "Não foi possível salvar a proposta.");
  const salva = data as Proposta;
  salva._fim_de_semana = p._fim_de_semana;
  return salva;
}

async function garantirConversa(servico: SupabaseClient, p: Proposta, userId: string): Promise<string> {
  if (p.conversa_id) return p.conversa_id;
  const { data, error } = await servico
    .from("agente_conversas")
    .insert({ client_id: p.client_id, agente: AGENTE, referencia_tipo: REF_TIPO, referencia_id: p.id, criado_por: userId })
    .select("id")
    .single();
  if (error || !data) throw new ErroHttp(500, "conversa_nao_criada", "Não foi possível abrir a conversa do agente.");
  await salvarProposta(servico, p, { conversa_id: data.id });
  p.conversa_id = data.id;
  return data.id;
}

async function registrarMensagens(
  servico: SupabaseClient,
  conversaId: string,
  clientId: string,
  msgs: Array<{ papel: "usuario" | "agente" | "sistema"; conteudo: string; uso_id?: string | null; anexos?: unknown[] }>,
  exigirPersistencia = false,
) {
  const base = Date.now();
  const linhas = msgs
    .filter((m) => m.conteudo.trim())
    .map((m, i) => ({
      conversa_id: conversaId,
      client_id: clientId,
      criado_em: new Date(base + i).toISOString(),
      papel: m.papel,
      conteudo: m.conteudo.slice(0, 20000),
      anexos: m.anexos ?? [],
      uso_id: m.uso_id ?? null,
    }));
  if (linhas.length === 0) return;
  // 29/09: uma segunda tentativa antes de desistir (a conversa sem a mensagem é o "some" que o dono viu).
  for (let tentativa = 0; tentativa < 2; tentativa++) {
    const { error } = await servico.from("agente_mensagens").insert(linhas);
    if (!error) return;
    console.error("[agente-calendario] mensagens nao gravadas", { conversa_id: conversaId, code: error.code, tentativa, motivo: String(error.message || "").slice(0, 200) });
  }
  if (exigirPersistencia) throw new ErroHttp(503, "mensagem_nao_gravada", "O agente respondeu, mas não foi possível guardar a explicação na conversa. Atualize o histórico antes de fazer outro pedido.");
}

// ------------------------------------------------------------ contexto real

type Contexto = {
  cliente: { nome: string; instagram: string | null };
  dossie: string | null;
  movimentos: unknown[];
  metricas: { posts: { melhores_por_alcance: unknown[]; melhores_por_salvamento_e_compartilhamento: unknown[]; piores_por_alcance: unknown[]; total_lidos: number }; semanas: unknown[] };
  agenda_no_periodo: { tarefas: unknown[]; posts: unknown[] };
  titulos_recentes: string[];
  kit_marca: unknown | null;
  memoria: Array<{ tipo: string; texto: string }>;
  /** Frente H: resumo do cérebro (calendário, campanha e copy), sem o "Plano do mês"; null quando a leitura falhou. */
  cerebro: string | null;
  /** O que a conversa com o agente do mês combinou para cada mês (o mais novo de cada mês). */
  planos: Array<{ mes: string; texto: string }>;
  /** 12/10/2026: moldes dos posts que mais performaram (forma, não texto), para reaproveitar. */
  moldes?: Molde[];
  datasOcupadas: Set<string>;
  /** 17/10: cada post já marcado no período (dia, hora e se é de hype) e a regra do dia do cliente. */
  ocupacao: Ocupacao[];
  regraDoDia: RegraDoDia;
  prompt: string;
  /** Marca por projeto (ex.: Acerbi ou CME, _shared/marca.ts); ausente no cliente sem marca. */
  marca?: string | null;
  /** Itens do MCP que a equipe deixou valendo (orientações, dossiê, memórias, arquivos), já em texto (_shared/contexto-mcp.ts). */
  mcp?: string;
  /** Frente AP: todos os temas do cliente (planejados, gravados e publicados, com números); null quando a leitura falhou. */
  memoriaEditorial?: MemoriaEditorial | null;
  /** Frente MF: formato do perfil do cliente (fotos, artes ou alternar). */
  formatoDoPerfil?: string | null;
  /** Frente SYNC: estratégia aprovada da marca (tom e tagline), briefing mais novo e decisões do conselho (contexto completo da marca). */
  contextoCompleto?: string | null;
  /** 17/10: hype e o que está em alta no nicho que ainda valem para o período (modulos/hype-no-conteudo.ts). */
  hype?: HypeQueVale | null;
  /** 17/10: perfis de referência e concorrentes do Instagram (padrão, posts que funcionaram, o que o concorrente postou agora). */
  perfis?: PerfilNoPrompt[] | null;
  /** 23/10 (COPY-V): o bloco da skill "copy viral do nicho" (contexto forte, ganchos do banco e guia); vazio quando não leu. */
  copyViral?: string | null;
};

/**
 * Frente AP (27/09): a memória editorial do cliente, de todos os meses, lida
 * do painel (propostas, agenda, publicações e métricas dos posts). Falha vira
 * null: o agente segue sem a memória, como antes.
 */
async function lerMemoriaEditorial(servico: SupabaseClient, clientId: string, projectIds: string[], soDosProjetos = false): Promise<MemoriaEditorial | null> {
  try {
    const ha365 = new Date(Date.now() - 365 * 86_400_000).toISOString();
    const vazio = Promise.resolve({ data: [] as unknown[], error: null });
    const [propostas, tarefas, internos, posts, arquivadas] = await Promise.all([
      servico.from("calendario_propostas").select("id, project_id, status, criado_em, itens").eq("client_id", clientId).neq("status", "descartada")
        .order("criado_em", { ascending: false }).limit(40),
      projectIds.length
        ? servico.from("tasks").select("id, title, due_date, delivery_type, status").in("project_id", projectIds)
          .in("delivery_type", ["carousel", "static", "design", "reel", "video", "short"]).is("deleted_at", null)
          .order("due_date", { ascending: false }).limit(300)
        : vazio,
      servico.from("editorial_post_internal").select("post_id, task_id").eq("client_id", clientId).not("task_id", "is", null).limit(500),
      servico.from("social_post_metrics").select("media_id, media_type, caption, permalink, posted_at, reach, saved, shares, comments_count, like_count")
        .eq("client_id", clientId).gte("posted_at", ha365).order("posted_at", { ascending: false }).limit(300),
      // Peças apagadas (e as que o refazer tirou antes de gerar de novo) não contam como tema já feito.
      projectIds.length
        ? servico.from("tasks").select("id").in("project_id", projectIds).not("deleted_at", "is", null).gte("deleted_at", ha365).limit(1000)
        : vazio,
    ]);
    const tarefaDoPost = new Map(((internos.data ?? []) as Array<{ post_id: string; task_id: string | null }>).filter((x) => x.task_id).map((x) => [x.post_id, x.task_id as string]));
    const postIds = Array.from(tarefaDoPost.keys()).slice(0, 300);
    const { data: pubs } = postIds.length
      ? await servico.from("editorial_publications").select("post_id, external_post_id, permalink, published_at").eq("client_id", clientId).eq("status", "published").in("post_id", postIds)
      : { data: [] as unknown[] };
    return montarMemoriaEditorial({
      // Marca por projeto (Acerbi e CME): só as propostas dos projetos da marca.
      propostas: ((propostas.data ?? []) as Array<{ id: string; project_id: string | null; status: string; criado_em: string; itens: unknown }>)
        .filter((p) => !soDosProjetos || (!!p.project_id && projectIds.indexOf(p.project_id) >= 0)),
      tarefas: (tarefas.data ?? []) as Array<{ id: string; title: string; due_date: string | null; delivery_type: string | null; status: string | null }>,
      publicacoes: ((pubs ?? []) as Array<{ post_id: string; external_post_id: string | null; permalink: string | null; published_at: string | null }>)
        .map((p) => ({ task_id: tarefaDoPost.get(p.post_id) ?? null, external_post_id: p.external_post_id, permalink: p.permalink, published_at: p.published_at })),
      posts: (posts.data ?? []) as Array<{ media_id: string }>,
      tarefasArquivadas: ((arquivadas.data ?? []) as Array<{ id: string }>).map((t) => t.id),
    });
  } catch (e) {
    console.error("[agente-calendario] memoria editorial", { erro: e instanceof Error ? e.message : "desconhecido" });
    return null;
  }
}

/** Custo e avisos da checagem da memória editorial. */
type ResultadoDaChecagem = { custo: number; checadas: number; repetidas: number; erro: string | null };

/** Uma frase para a resposta quando alguma pauta parece repetir post já feito (sem repetição: null). */
export function avisoDaChecagem(c: Pick<ResultadoDaChecagem, "repetidas">): string | null {
  if (!c.repetidas) return null;
  return c.repetidas === 1
    ? "1 pauta parece repetir um post já feito: está marcada no cartão, com Trocar ângulo."
    : `${c.repetidas} pautas parecem repetir posts já feitos: estão marcadas nos cartões, com Trocar ângulo.`;
}

/**
 * Frente AP: marca cada pauta como tema novo, ângulo novo de um post anterior
 * ou repetição. Parecidos em código; com parecido, UM pedido ao Jev para todas
 * as pautas (Choice: repetição / ângulo novo / tema diferente, e de qual post).
 * Sem laço: a pauta repetida volta marcada, com o aviso, e a equipe troca o
 * ângulo só dela (trocar_angulo). Custo do Jev na carteira do cliente.
 * Muda os itens no lugar; `alvo` escolhe quais (o resto fica como está).
 */
async function checarEvolucao(
  itens: Item[],
  memoria: MemoriaEditorial | null | undefined,
  c: { clientId: string; propostaId?: string | null; referencia: { tipo: string; id: string }; criadoPor: string; alvo?: (i: Item) => boolean },
): Promise<ResultadoDaChecagem> {
  const alvos = itens.filter((i) => i.tema && (!c.alvo || c.alvo(i)));
  if (!alvos.length || !memoria || !memoria.temas.length) {
    // Sem memória (cliente sem histórico): nada muda no item.
    return { custo: 0, checadas: 0, repetidas: 0, erro: null };
  }
  const pautas = alvos.map((i) => {
    const pauta: PautaParaChecar = {
      tema: i.tema,
      gancho: i.gancho,
      angulo: i.angulo ?? null,
      pilar: i.pilar,
      formato: i.formato,
      continua_de: i.continua_de ?? null,
      chaves: c.propostaId ? chavesDaPauta(c.propostaId, i) : i.task_id ? [`task:${i.task_id}`] : [],
    };
    return { item: i, pauta, parecidos: candidatosParecidos(pauta, memoria) };
  });
  const perguntas = perguntasDeRepeticao(pautas.map((p) => ({ pauta: p.pauta, parecidos: p.parecidos })));
  let respostas: Record<string, RespostaDeChoice> | null = null;
  let custo = 0;
  let erro: string | null = null;
  if (perguntas.indices.length) {
    try {
      const r = await jevPerguntar({ state: perguntas.state, questions: perguntas.questions as Record<string, PerguntaJev> });
      respostas = r.answers as Record<string, RespostaDeChoice>;
      const cobrado = await cobrarJev(r, { clientId: c.clientId, tarefa: "calendario", referencia: c.referencia, criadoPor: c.criadoPor }).catch(() => null);
      custo = cobrado ? cobrado.custoUsd : 0;
    } catch (e) {
      // Frente FS: o código já vai para a tela; o motivo agora também fica no log.
      console.error("agente-calendario: jev falhou", { motivo: String((e as Error)?.message ?? e).slice(0, 300) });
      erro = e instanceof JevErro ? e.codigo : "jev_indisponivel";
    }
  }
  let repetidas = 0;
  pautas.forEach((p, i) => {
    const k = perguntas.indices.indexOf(i);
    const r = k >= 0 && respostas ? { relacao: respostas[`relacao_${k}`], base: respostas[`base_${k}`] } : null;
    const ev = decidirEvolucao(p.pauta, p.parecidos, r, k >= 0 ? perguntas.mapas[k] : null);
    if (ev.tipo === "repeticao") repetidas++;
    p.item.evolucao = ev;
    if (!p.item.angulo && ev.angulo) p.item.angulo = ev.angulo;
  });
  return { custo, checadas: pautas.length, repetidas, erro };
}

const corta = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : v ?? null);

// ------------------------------------------------------------ plano combinado

/**
 * O plano de cada mês que a equipe combina conversando com o agente do mês
 * mora na memória do estrategista (agente_memoria), uma linha ativa por mês,
 * com o texto começando por "Plano do mês AAAA-MM:". Assim ele entra no
 * contexto de todas as ações (propor temas, detalhar, conversar) sem tabela nova.
 */
export const PREFIXO_PLANO = "Plano do mês ";
const MES_DO_PLANO = /^Plano do mês (\d{4}-\d{2}):/;

export function mesDoPlano(t: string): string | null {
  const m = MES_DO_PLANO.exec(String(t ?? ""));
  return m ? m[1] : null;
}

/** O plano mais novo de cada mês, na ordem em que chegaram (mais novo primeiro). */
export function planosUnicos(linhas: Array<{ texto: string }>): Array<{ mes: string; texto: string }> {
  const vistos = new Set<string>();
  const saida: Array<{ mes: string; texto: string }> = [];
  for (const l of linhas) {
    const mes = mesDoPlano(l.texto);
    if (!mes || vistos.has(mes)) continue;
    vistos.add(mes);
    saida.push({ mes, texto: l.texto });
  }
  return saida;
}

/** Bloco do plano combinado para o mês do período (vazio quando não há). */
export function blocoDoPlano(ctx: Pick<Contexto, "planos">, inicio: string): string {
  const plano = ctx.planos.find((p) => p.mes === inicio.slice(0, 7));
  if (!plano) return "";
  return `\n\nPLANO COMBINADO COM A EQUIPE PARA ESTE MÊS (decidido na conversa com o agente do mês; siga, a não ser que o pedido desta execução diga outra coisa):\n${plano.texto}`;
}

/**
 * Monta o contexto do estrategista so com dado real do banco. O que nao existe
 * vai como vazio ou null, nunca preenchido.
 */
async function montarContexto(
  servico: SupabaseClient,
  clientId: string,
  inicio: string,
  fim: string,
  marcaDoPedido: MarcaDoCliente | null | Promise<MarcaDoCliente | null> = null,
  opcoes: { limiteMcp?: number; pedido?: string } = {},
): Promise<Contexto> {
  // 17/10 (dono: "cada um tendo uma base de aprendizado"): o que o dono ensinou ao agente do Mês e a pesquisa
  // semanal trouxe (base-dos-agentes). Soma ao prompt; sem ficha, o prompt sai igual.
  const baseP = baseDoAgente(servico, { agente: "mes.estrategista", clientId, pedido: opcoes.pedido ?? "", tarefa: "calendario", referencia: { tipo: "cliente", id: clientId } });
  // Itens do MCP ativos para o cliente: todos os geradores leem (o agente do Mês lê com teto maior, à parte).
  const limiteMcp = opcoes.limiteMcp ?? MAX_CHARS_DO_MCP_NOS_GERADORES;
  const mcpP = limiteMcp > 0 ? contextoMcpAtivo(servico, clientId, limiteMcp) : Promise.resolve({ texto: "", ativos: 0 });
  const marca = await marcaDoPedido;
  const hoje = new Date();
  const ha60 = new Date(hoje.getTime() - 60 * 86_400_000).toISOString();
  const ha180 = new Date(hoje.getTime() - 180 * 86_400_000).toISOString();

  const { data: projetos } = await servico
    .from("projects")
    .select("id")
    .eq("client_id", clientId)
    .is("deleted_at", null)
    .limit(200);
  // Com marca por projeto (Acerbi e CME), a agenda e os títulos são só os projetos da marca.
  const projectIds = await projetosDoClienteNaMarca(servico, clientId, marca, (projetos ?? []).map((p: { id: string }) => p.id));
  // Frente AP: memória editorial (todos os meses), lida junto.
  const memoriaEditorialP = lerMemoriaEditorial(servico, clientId, projectIds, !!marca);
  // Frente MC: contas (Instagram) da marca; null = sem marca, sem filtro. Outra marca sem conta: nenhuma.
  const [contasDaMarca, marcasDoMes] = marca
    ? await Promise.all([contasDaMarcaDoCliente(servico, clientId, marca), marcasDoCliente(servico, clientId)])
    : [null, []];
  const SEM_CONTA = "00000000-0000-0000-0000-000000000000";
  // deno-lint-ignore no-explicit-any
  const soContas = (q: any): any => (contasDaMarca ? q.in("external_account_id", contasDaMarca.length ? contasDaMarca : [SEM_CONTA]) : q);

  // Frente H: cérebro do cliente (calendário, campanha e copy), lido junto; o "Plano do mês" segue pelo caminho próprio.
  const cerebroP = resumoDoCerebro(servico, clientId, ["calendario", "campanha", "copy"], { limite: 2000, manter: (f) => !mesDoPlano(f.texto) });
  // Frente MF: o formato do perfil (sem a coluna, "artes": o de sempre).
  const perfilP = lerFormatoDoPerfil(servico, clientId);
  // Frente SYNC: o que faltava do contexto completo da marca (estratégia aprovada com tom e tagline, briefing mais novo e decisões do conselho).
  const completoP = contextoCompletoParaPrompt(servico, clientId, marca, { area: "calendario", partes: ["estrategia", "briefing", "decisoes"], semTitulo: true, teto: 5000 })
    .then((c) => c.bloco || null, (e) => (registrarFalha("agente-calendario: contexto completo não lido", e), null));
  // 17/10: a busca de hype mais nova; só o que ainda vale para o período entra no pedido (o conteúdo nasce tematizado).
  const hypeP = Promise.resolve(
    servico.from("mesa_hypes").select("semana, resumo, itens").eq("client_id", clientId).order("semana", { ascending: false }).limit(1).maybeSingle(),
  ).then(({ data }) => hypesQueValem(data as { semana: string; resumo: string | null; itens: unknown } | null, { inicio, fim }), (e) => (registrarFalha("agente-calendario: hypes não lidos", e), null));
  // 17/10: a regra do dia do cliente (posts comuns e de hype por dia, horas entre eles); sem linha, a padrão.
  const regraP = Promise.resolve(
    servico.from("mesa_cliente_config").select("posts_por_dia, hypes_por_dia, horas_entre_posts, postar_fim_de_semana").eq("client_id", clientId).maybeSingle(),
  ).then(({ data }) => regraDoCliente(data), () => regraDoCliente(null));
  // 17/10: referências e concorrentes do Instagram da marca aberta (só leitura do banco; nunca lança).
  const perfisP = lerPerfisParaOPrompt(servico, clientId, marca ? { id: marca.id, principal: marca.principal } : null);
  // 23/10 (COPY-V): temas, pautas, lâminas e legendas do Mês com contexto forte e os ganchos vencedores do nicho (nunca lança).
  const copyViralP = prepararCopyViral(servico, { clientId, formato: "lamina_capa", n: 12, semente: `${inicio}:${opcoes.pedido ?? ""}` })
    .then((c) => c.bloco || null, (e) => (registrarFalha("agente-calendario: copy viral não lida", e), null));
  const [
    perfil,
    conta,
    dossie,
    movimentos,
    posts,
    semanas,
    tarefasPeriodo,
    tarefasRecentes,
    postsEditoriais,
    kit,
    memoria,
    prompts,
    planos,
  ] = await Promise.all([
    servico.from("profiles").select("full_name, company_name").eq("id", clientId).maybeSingle(),
    contasDaMarca
      ? servico.from("external_accounts").select("handle, display_name").eq("client_id", clientId).eq("platform", "instagram").eq("status", "active")
        .in("id", contasDaMarca.length ? contasDaMarca : [SEM_CONTA]).limit(1)
      : servico.from("external_accounts").select("handle, display_name").eq("client_id", clientId).eq("platform", "instagram").eq("status", "active").limit(1),
    // Dossie geral atual: contexto, sem projeto. Frente MC: outra marca lê o dossiê do projeto dela.
    marca && !marca.principal
      ? servico.from("client_dossiers").select("content, summary, version, effective_at")
        .eq("client_id", clientId).eq("is_current", true).eq("project_id", marca.project_id ?? SEM_CONTA)
        .order("effective_at", { ascending: false }).limit(1).maybeSingle()
      : servico.from("client_dossiers").select("content, summary, version, effective_at")
        .eq("client_id", clientId).eq("dossier_type", "contexto").eq("is_current", true).is("project_id", null).maybeSingle(),
    // SECURITY DEFINER com confianca de backend: chamada pelo cliente de servico.
    servico.rpc("movimentos_do_cliente", { _client_id: clientId, _desde: ha60, _ate: hoje.toISOString(), _somente_visiveis: false }),
    soContas(servico.from("social_post_metrics")
      .select("media_type, caption, permalink, posted_at, like_count, comments_count, reach, saved, shares, total_interactions, views")
      .eq("client_id", clientId).gte("posted_at", ha180)).order("posted_at", { ascending: false }).limit(300),
    soContas(servico.from("social_metrics_weekly")
      .select("week_start, week_end, followers, reach, profile_views, accounts_engaged, total_interactions")
      .eq("client_id", clientId)).order("week_start", { ascending: false }).limit(8),
    projectIds.length
      ? servico.from("tasks").select("title, delivery_type, due_date, status, description")
        .in("project_id", projectIds).not("delivery_type", "is", null).is("deleted_at", null)
        .gte("due_date", inicio).lte("due_date", fim).order("due_date").limit(200)
      : Promise.resolve({ data: [] as unknown[], error: null }),
    projectIds.length
      ? servico.from("tasks").select("title, due_date")
        .in("project_id", projectIds).in("delivery_type", ["carousel", "static", "design"]).is("deleted_at", null)
        .gte("due_date", ha60.slice(0, 10)).lt("due_date", inicio).order("due_date", { ascending: false }).limit(60)
      : Promise.resolve({ data: [] as unknown[], error: null }),
    servico.from("editorial_posts")
      .select("title, content_type, objective, production_status, project_id, editorial_publications(scheduled_at, status)")
      .eq("client_id", clientId).is("archived_at", null).order("created_at", { ascending: false }).limit(100),
    servico.from("cliente_kit_marca").select("paleta, estilo, regras, contexto").eq("client_id", clientId).maybeSingle(),
    servico.from("agente_memoria").select("tipo, texto").eq("client_id", clientId).eq("agente", AGENTE).eq("ativa", true)
      .order("criado_em", { ascending: false }).limit(60),
    servico.from("agente_prompts").select("client_id, conteudo, versao").eq("agente", AGENTE).eq("ativo", true)
      .or(`client_id.is.null,client_id.eq.${clientId}`),
    // Planos combinados na conversa do agente do mês (uma linha ativa por mês).
    servico.from("agente_memoria").select("texto, criado_em").eq("client_id", clientId).eq("agente", AGENTE).eq("ativa", true)
      .like("texto", `${PREFIXO_PLANO}%`).order("criado_em", { ascending: false }).limit(24),
  ]);

  // Prompt efetivo: global ativo + complemento ativo do cliente.
  const linhasPrompt = (prompts.data ?? []) as Array<{ client_id: string | null; conteudo: string }>;
  const global = linhasPrompt.find((l) => l.client_id === null)?.conteudo?.trim();
  if (!global) {
    throw new ErroHttp(409, "prompt_global_ausente", "Não há prompt global ativo do estrategista em agente_prompts.");
  }
  const complemento = linhasPrompt.find((l) => l.client_id === clientId)?.conteudo?.trim();
  // A base de técnica (tipos, frameworks, ganchos, ângulos, provas, CTA) soma ao
  // prompt do banco; nenhuma regra do prompt global nem do complemento sai.
  const prompt = `${complemento ? `${global}\n\nCOMPLEMENTO DESTE CLIENTE:\n${complemento}` : global}\n\n${BASE_DO_ESTRATEGISTA}`;

  // Metricas de post: melhores e piores, so dos posts que tem o numero.
  type Post = { media_type: string | null; caption: string | null; permalink: string | null; posted_at: string | null; like_count: number | null; comments_count: number | null; reach: number | null; saved: number | null; shares: number | null; total_interactions: number | null };
  const lista = ((posts.data ?? []) as Post[]).map((p) => ({ ...p, caption: corta(p.caption, 220) as string | null }));
  // 12/10/2026: o molde dos vencedores (1,5x ou mais do normal do perfil), com a legenda inteira e o Jev da fórmula.
  const moldesP = moldesDosVencedores((posts.data ?? []) as PostDoMolde[], async (pedido) => {
    const r = await jevPerguntar({ state: pedido.state, questions: pedido.questions as Record<string, PerguntaJev> });
    await cobrarJev(r, { clientId, tarefa: "calendario", referencia: { tipo: "cliente", id: clientId }, criadoPor: null }).catch(() => null);
    return r as { answers: Record<string, unknown> };
  });
  const comAlcance = lista.filter((p) => typeof p.reach === "number");
  const porAlcance = [...comAlcance].sort((a, b) => (b.reach ?? 0) - (a.reach ?? 0));
  const comSalvamento = lista.filter((p) => typeof p.saved === "number" || typeof p.shares === "number");
  const porSalvamento = [...comSalvamento].sort((a, b) => ((b.saved ?? 0) + (b.shares ?? 0)) - ((a.saved ?? 0) + (a.shares ?? 0)));

  // Itens editoriais do periodo: tarefas e publicacoes agendadas no periodo.
  type PostEd = { title: string; content_type: string; objective: string | null; production_status: string; project_id?: string | null; editorial_publications: Array<{ scheduled_at: string | null; status: string }> | null };
  const postsNoPeriodo = ((postsEditoriais.data ?? []) as PostEd[])
    // Frente MC: só a agenda da marca aberta.
    .filter((p) => projetoDaMarcaAberta(p.project_id ?? null, marca, marcasDoMes))
    .map((p) => ({
      titulo: p.title,
      formato: p.content_type,
      objetivo: p.objective,
      producao: p.production_status,
      publicacoes: (p.editorial_publications ?? []).filter((x) => x.scheduled_at && x.scheduled_at.slice(0, 10) >= inicio && x.scheduled_at.slice(0, 10) <= fim),
    }))
    .filter((p) => p.publicacoes.length > 0);

  const tarefasComTexto = (tarefasPeriodo.data ?? []) as Array<{ title: string; delivery_type: string; due_date: string; status: string; description?: string | null }>;
  // A descrição só serve para saber se o post é de hype (linha "Gancho do momento:"); não vai para o pedido.
  const tarefas = tarefasComTexto.map(({ description: _d, ...t }) => t);
  // 17/10: a ocupação do período para a agenda inteligente: um post por tarefa; a hora vem da publicação do dia.
  const ocupacao: Ocupacao[] = tarefasComTexto.filter((t) => t.due_date).map((t) => ({
    data: t.due_date,
    hora: null,
    hype: ehHype((/Gancho do momento:\s*([^\n]+)/.exec(String(t.description || "")) || [])[1]),
  }));
  for (const pub of postsNoPeriodo.flatMap((p) => p.publicacoes)) {
    const quando = Date.parse(String(pub.scheduled_at));
    if (!Number.isFinite(quando)) continue;
    const local = new Date(quando - 3 * 3600_000).toISOString();
    const data = local.slice(0, 10);
    const hora = local.slice(11, 16);
    const semHora = ocupacao.find((o) => o.data === data && !o.hora);
    if (semHora) semHora.hora = hora;
    else ocupacao.push({ data, hora, hype: false });
  }
  const datasOcupadas = new Set<string>([
    ...tarefas.map((t) => t.due_date).filter(Boolean),
    ...postsNoPeriodo.flatMap((p) => p.publicacoes.map((x) => String(x.scheduled_at).slice(0, 10))),
  ]);

  const perfilDados = perfil.data as { full_name: string | null; company_name: string | null } | null;
  const contaIg = ((conta.data ?? []) as Array<{ handle: string | null; display_name: string }>)[0];
  const dossieDados = dossie.data as { content: string; summary: string | null; version: number; effective_at: string } | null;

  return {
    cliente: {
      nome: perfilDados?.company_name?.trim() || perfilDados?.full_name?.trim() || "Cliente sem nome no cadastro",
      instagram: contaIg?.handle ? `@${contaIg.handle.replace(/^@/, "")}` : null,
    },
    dossie: dossieDados ? `Versão ${dossieDados.version} (${String(dossieDados.effective_at).slice(0, 10)}):\n${recortarDossie(dossieDados.content, 14000)}` : null,
    movimentos: ((movimentos.data ?? []) as Array<Record<string, unknown>>).slice(0, 150).map((m) => ({
      quando: String(m.quando ?? "").slice(0, 10),
      tipo: m.tipo,
      titulo: corta(m.titulo, 160),
      detalhe: corta(m.detalhe, 200),
    })),
    metricas: {
      posts: {
        melhores_por_alcance: porAlcance.slice(0, 5),
        melhores_por_salvamento_e_compartilhamento: porSalvamento.slice(0, 5),
        piores_por_alcance: porAlcance.slice(-5).reverse(),
        total_lidos: lista.length,
      },
      semanas: semanas.data ?? [],
    },
    agenda_no_periodo: { tarefas, posts: postsNoPeriodo },
    titulos_recentes: ((tarefasRecentes.data ?? []) as Array<{ title: string }>).map((t) => t.title).slice(0, 60),
    // Marca por projeto: kit da marca por cima do do cliente (sem marca, o mesmo objeto).
    kit_marca: kitComMarca((kit.data as Record<string, unknown> | null) ?? null, marca),
    ...(marca ? { marca: blocoDaMarca(marca, await marcasDoCliente(servico, clientId)) } : {}),
    // O plano do mês vai em campo próprio (planos), não misturado na memória.
    memoria: ((memoria.data ?? []) as Array<{ tipo: string; texto: string }>).filter((m) => !mesDoPlano(m.texto)),
    cerebro: await cerebroP.then((c) => (c.falhou ? null : c.texto)),
    planos: planosUnicos((planos.data ?? []) as Array<{ texto: string }>),
    datasOcupadas,
    ocupacao,
    regraDoDia: await regraP,
    prompt: ((b) => (b ? `${prompt}\n\n${b}` : prompt))((await baseP).bloco),
    mcp: (await mcpP).texto,
    memoriaEditorial: await memoriaEditorialP,
    moldes: await moldesP,
    formatoDoPerfil: await perfilP,
    contextoCompleto: await completoP,
    hype: await hypeP,
    perfis: await perfisP,
    copyViral: await copyViralP,
  };
}

/**
 * Contexto do cliente no pedido. JSON compacto (sem recuo: o recuo era ~15% dos
 * tokens de entrada). `enxuto` (detalhar, conteúdo rápido, lotes da campanha):
 * o que escrever um post precisa, sem os 150 movimentos e com o dossiê menor;
 * o diagnóstico feito nos temas vai junto no pedido.
 */
function contextoEmTexto(ctx: Contexto, p: { inicio: string; fim: string; parametros: Record<string, unknown> }, opcoes: { enxuto?: boolean; semHype?: boolean } = {}): string {
  const enxuto = opcoes.enxuto === true;
  const dados = {
    cliente: ctx.cliente.nome,
    instagram: ctx.cliente.instagram,
    periodo: { inicio: p.inicio, fim: p.fim },
    frequencia: p.parametros.frequencia ?? null,
    objetivo_principal: p.parametros.objetivo ?? null,
    oferta_principal: p.parametros.oferta ?? null,
    regiao: p.parametros.regiao ?? null,
    dossie_geral_atual: enxuto && ctx.dossie ? recortarDossie(ctx.dossie, 6000) : ctx.dossie,
    movimentos_ultimos_60_dias: enxuto ? ctx.movimentos.slice(0, 25) : ctx.movimentos,
    metricas_instagram: enxuto
      ? { posts: { melhores_por_salvamento_e_compartilhamento: ctx.metricas.posts.melhores_por_salvamento_e_compartilhamento.slice(0, 3), total_lidos: ctx.metricas.posts.total_lidos } }
      : ctx.metricas,
    agenda_ja_existente_no_periodo: ctx.agenda_no_periodo,
    titulos_publicados_ou_planejados_nos_ultimos_60_dias: enxuto ? ctx.titulos_recentes.slice(0, 30) : ctx.titulos_recentes,
    kit_de_marca: ctx.kit_marca,
    // Marca por projeto (Acerbi e CME): só aparece no cliente com marca cadastrada.
    ...(ctx.marca ? { marca_deste_conteudo: ctx.marca } : {}),
    // Frente H: o resumo do cérebro no lugar da lista crua; a lista só volta se o cérebro não respondeu.
    ...(ctx.cerebro === null ? { memoria_do_estrategista: ctx.memoria } : { cerebro_do_cliente: ctx.cerebro || null }),
    planos_combinados_com_a_equipe: ctx.planos,
    // Frente SYNC: estratégia aprovada (tom e tagline valem em todo texto), briefing mais novo e decisões do conselho.
    ...(ctx.contextoCompleto ? { estrategia_briefing_e_decisoes_da_marca: enxuto ? ctx.contextoCompleto.slice(0, 2500) : ctx.contextoCompleto } : {}),
    // Frente MF: só fotos ou alternar (só artes fica fora: o pedido segue como sempre).
    ...(textoDoPerfilParaOPlano((ctx.formatoDoPerfil || "artes") as "fotos" | "artes" | "alternar") ? { formato_do_perfil: textoDoPerfilParaOPlano((ctx.formatoDoPerfil || "artes") as "fotos" | "artes" | "alternar") } : {}),
  };
  // Frente AP: memória editorial (sem histórico, vazia: o pedido fica como antes).
  const memoria = blocoDaMemoriaEditorial(ctx.memoriaEditorial, { enxuto });
  // 02/10: a forma também não repete (formato das últimas pautas; regras em modulos/diversidade-do-mes.ts).
  const variar = variarAgoraNoMes(ctx.memoriaEditorial);
  const moldes = blocoDosMoldes(ctx.moldes ?? []);
  // 17/10: o hype da semana em toda geração (a própria busca de hype não lê o anterior).
  const hype = opcoes.semHype ? "" : blocoDoHype(ctx.hype);
  // 17/10: referências e concorrentes em toda geração (antecipar, responder, ocupar ou liderar; misturar, nunca copiar).
  const perfis = blocoDosPerfis(ctx.perfis, "conteudo", { enxuto });
  return `DADOS REAIS DO CLIENTE (JSON, lidos do painel agora; campo vazio ou null significa que o dado não existe no painel):\n${JSON.stringify(dados)}${ctx.mcp ? `\n${ctx.mcp}` : ""}${memoria ? `\n\n${memoria}` : ""}${moldes ? `\n\n${moldes}` : ""}${variar ? `\n\n${variar}` : ""}${perfis ? `\n\n${perfis}` : ""}${hype ? `\n\n${hype}` : ""}${ctx.copyViral ? `\n\n${ctx.copyViral}` : ""}`;
}

/** Relógio simples das etapas de uma ação (vai na resposta como tempos_ms e no log). */
function relogio() {
  const inicio = Date.now();
  const marcas: Record<string, number> = {};
  let ultimo = inicio;
  return {
    marcar(etapa: string) {
      const agora = Date.now();
      marcas[etapa] = (marcas[etapa] ?? 0) + (agora - ultimo);
      ultimo = agora;
    },
    decorrido: () => Date.now() - inicio,
    tempos(): Record<string, number> {
      return { ...marcas, total: Date.now() - inicio };
    },
  };
}

const REGRAS_DE_SAIDA = `
REGRAS DESTA EXECUÇÃO NO PAINEL:
- Use somente os dados reais recebidos e o que a pesquisa na web trouxer. Nunca invente métrica, resultado, diferencial ou informação local. Dado ausente vira hipótese declarada.
${CAPACIDADES_DO_MES}
- Formatos permitidos: carrossel, post estático, foto e vídeo rápido. Respeite o formato pedido.
${ORIENTACAO_VIDEO_DA_PAUTA}
${GANCHO_NO_VIDEO_DA_PAUTA}
- Publicações só de segunda a sexta, dentro do período.
- Evite repetir temas que já estão na agenda do período ou nos títulos recentes.
- Siga a memória do estrategista (preferências, aprendizados e o que evitar).
- Siga o cérebro do cliente (cerebro_do_cliente): o que evitar, ajustes pedidos, reprovações com motivo e o que performou; regra do dono vale sobre sugestão sua.
- Português do Brasil, sem travessões.
- Cada tema e conteúdo declara tipo_editorial e framework (ids da base de técnica); o roteiro segue o framework.
- O CONTEXTO VINDO DO MCP (itens ativos) é contexto do cliente: siga.
${REGRA_DE_MENOS_TEXTO}
${DIVERSIDADE_NO_PLANO}
- Responda somente com o JSON pedido.`;

/** Base de marketing de cada momento (Frente H), com teto: calendário editorial ou plano de campanha, voz, títulos, CTA e anti-genérico. */
const CONHECIMENTO_DO_CALENDARIO: Record<MomentoDoCalendario, string> = {
  mes: conhecimentoCalendarioPara("mes").texto,
  campanha: conhecimentoCalendarioPara("campanha").texto,
  // Frente O (26/09): temas e diagnóstico com os blocos de social media (conhecimento-social.ts).
  temas: conhecimentoCalendarioPara("temas").texto,
  diagnostico: conhecimentoCalendarioPara("diagnostico").texto,
};

/**
 * Mapa do painel (frente AG) para as CONVERSAS do agente do Mês (chave "mes" em
 * AGENTES_DO_PAINEL): ele sabe onde fica cada área e aponta a certa. As
 * gerações (temas, detalhar, pedido livre, campanha, hypes) não levam: custo e
 * foco (anti-bug 26/09, AB2).
 */
const MAPA_DO_PAINEL_NA_CONVERSA = blocoDoMapaDoPainel("mes");

/**
 * Sistema do estrategista (COMO-INTEGRAR, opção 1): o prompt do banco (global,
 * complemento do cliente e base de técnica) inteiro, a base de marketing do
 * momento e as regras de saída, que continuam por último. Na conversa, o mapa
 * do painel entra antes das regras de saída.
 */
function sistemaDoCalendario(ctx: Pick<Contexto, "prompt">, momento: MomentoDoCalendario, uso: "geracao" | "conversa" = "geracao"): string {
  if (uso === "conversa") return `${promptAtualDoMes(ctx.prompt)}\n\n${CONHECIMENTO_DO_CALENDARIO[momento]}\n\n${MAPA_DO_PAINEL_NA_CONVERSA}\n${REGRAS_DE_SAIDA}`;
  return `${promptAtualDoMes(ctx.prompt)}\n\n${CONHECIMENTO_DO_CALENDARIO[momento]}\n${REGRAS_DE_SAIDA}`;
}

/**
 * Frente SPP (30/09): o método da casa nas gerações do Mês e das campanhas (o
 * código escolhe: critério de aceite e prova). Nunca lança; a chave da mesa
 * fica em cache de 60 s, então não soma espera.
 */
function metodoDaGeracao(servico: SupabaseClient, momento: Momento = "gerar") {
  return superpoderesPara(servico, { agente: "calendario.gerar", momento });
}

/** Frentes do propor_temas em paralelo: uma por fase, com a parte de temas de cada uma. */
const FRENTES_DE_TEMAS: Array<{ fase: "1" | "2" | "3"; parte: number }> = [
  { fase: "1", parte: 0.3 },
  { fase: "2", parte: 0.4 },
  { fase: "3", parte: 0.3 },
];

/** Quantos temas cada frente propõe (a fase 2 fica com o resto, para somar exato). */
export function temasPorFrente(maximo: number, minimo = 8): Array<{ fase: "1" | "2" | "3"; min: number; max: number }> {
  const m1 = Math.max(2, Math.floor(maximo * FRENTES_DE_TEMAS[0].parte));
  const m3 = Math.max(2, Math.floor(maximo * FRENTES_DE_TEMAS[2].parte));
  const m2 = Math.max(2, maximo - m1 - m3);
  const n1 = Math.max(2, Math.floor(minimo * FRENTES_DE_TEMAS[0].parte));
  const n3 = Math.max(2, Math.floor(minimo * FRENTES_DE_TEMAS[2].parte));
  const n2 = Math.max(2, minimo - n1 - n3);
  return [
    { fase: "1", min: Math.min(n1, m1), max: m1 },
    { fase: "2", min: Math.min(n2, m2), max: m2 },
    { fase: "3", min: Math.min(n3, m3), max: m3 },
  ];
}

/** Pool simples: roda `tarefas` com até `limite` ao mesmo tempo; `parar` impede começar novas. */
async function emParalelo<T>(
  total: number,
  limite: number,
  tarefa: (i: number) => Promise<T>,
  parar: () => boolean = () => false,
): Promise<Array<PromiseSettledResult<T> | undefined>> {
  const resultados: Array<PromiseSettledResult<T> | undefined> = new Array(total);
  let proximo = 0;
  const trabalhador = async () => {
    while (proximo < total) {
      if (parar()) return;
      const i = proximo++;
      try {
        resultados[i] = { status: "fulfilled", value: await tarefa(i) };
      } catch (reason) {
        resultados[i] = { status: "rejected", reason };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limite, total) }, trabalhador));
  return resultados;
}

// ------------------------------------------------------------ modelo e erros

/**
 * Raciocinio padrao quando o usuario nao escolhe (25/09): medium, com ou sem
 * pesquisa na web. Antes era o mais alto aceito (max no GPT-6 Sol): cada lote
 * do detalhar levava minutos e o mes inteiro passava do relogio da funcao.
 * Modelo sem medium fica no nivel aceito mais perto de baixo para cima; a
 * escolha explicita do usuario sempre prevalece.
 */
export function raciocinioPadrao(aceitos: string[], _pesquisaWeb = false, preferido: string = RACIOCINIO_PADRAO): string | undefined {
  if (!aceitos.length) return undefined;
  if (aceitos.includes(preferido)) return preferido;
  const ordem = ["none", "minimal", "low", "medium", "high", "xhigh", "max"];
  const alvo = ordem.indexOf(preferido);
  const acima = aceitos.filter((n) => ordem.indexOf(n) >= alvo).sort((a, b) => ordem.indexOf(a) - ordem.indexOf(b));
  return acima[0] || aceitos[aceitos.length - 1] || undefined;
}

async function resolverModelo(
  modeloId: unknown,
  raciocinio: unknown,
  opcoes: { pesquisaWeb?: boolean; preferido?: string } = {},
): Promise<{ modelo: ModeloIa; raciocinio: string | undefined; raciocinioExplicito: boolean }> {
  let modelo: ModeloIa | null;
  if (typeof modeloId === "string" && modeloId.trim()) modelo = await carregarModelo(modeloId.trim(), "texto");
  else modelo = await modeloPadrao(AGENTE);
  if (!modelo) throw new ErroHttp(409, "sem_modelo_padrao", "Nenhum modelo do catálogo está marcado como padrão do estrategista.");
  const explicito = typeof raciocinio === "string" && raciocinio.trim() ? raciocinio.trim() : null;
  const r = explicito ?? raciocinioPadrao(modelo.raciocinio ?? [], opcoes.pesquisaWeb === true, opcoes.preferido);
  return { modelo, raciocinio: r || undefined, raciocinioExplicito: explicito !== null };
}

/**
 * 23/10 (COPY-V): o modelo de quem ESCREVE o conteúdo (detalhar, pedido livre e
 * conteúdos da campanha): o "Modelo da copy" (o pedido em modelo_copy_id, o
 * lembrado do cliente ou o marcado "copy" no catálogo, o melhor para copy),
 * com o raciocínio próprio (raciocinio_copy) ou o padrão dele. Sem nenhum, o
 * modelo e o raciocínio de antes. Temas, plano e conversa seguem no estrategista.
 */
async function modeloDaEscrita(
  servico: SupabaseClient,
  clientId: string,
  corpo: Record<string, unknown>,
  antes: { modelo: unknown; raciocinio: unknown },
): Promise<{ modelo: ModeloIa; raciocinio: string | undefined; raciocinioExplicito: boolean }> {
  const daCopy = await modeloDaCopy(servico, clientId, corpo.modelo_copy_id).catch((e) => (registrarFalha("agente-calendario: modelo da copy não lido", e, { client_id: clientId }), null));
  if (daCopy) return await resolverModelo(daCopy.id, typeof corpo.raciocinio_copy === "string" ? corpo.raciocinio_copy : undefined);
  return await resolverModelo(antes.modelo, antes.raciocinio);
}

/**
 * Modelo do agente do Mês (dono, 26/09: "mais de 1 milhão de tokens e o Sol 6
 * alto"): o pedido explícito; senão o marcado no catálogo com o papel
 * "agente_mes"; senão o GPT-6 Sol (openrouter:openai/gpt-6-sol). Raciocínio
 * alto. Só este agente: o padrão do estrategista das outras telas não muda.
 */
async function resolverModeloDoMes(modeloId: unknown, raciocinio: unknown): Promise<{ modelo: ModeloIa; raciocinio: string | undefined }> {
  let modelo: ModeloIa | null = null;
  if (typeof modeloId === "string" && modeloId.trim()) modelo = await carregarModelo(modeloId.trim(), "texto");
  if (!modelo) modelo = await modeloPadrao(PAPEL_DO_AGENTE_DO_MES);
  if (!modelo) modelo = await carregarModelo(MODELO_DO_AGENTE_DO_MES, "texto").catch((e) => (registrarFalha("agente-calendario: carregarModelo falhou", e), null));
  if (!modelo) {
    console.warn("[agente-calendario] GPT-6 Sol fora do catálogo; agente do mês no modelo do estrategista");
    modelo = await modeloPadrao(AGENTE);
  }
  if (!modelo) throw new ErroHttp(409, "sem_modelo_padrao", "Nenhum modelo do catálogo está ativo para o agente do mês.");
  return { modelo, raciocinio: raciocinioDoMes(modelo.raciocinio ?? [], raciocinio) };
}

/**
 * Modelo do conteúdo rápido: o padrão "estrategista_rapido" do catálogo quando
 * existir (docs/mesa/migrations/20260925150000_mesa_modelo_rapido.sql); sem
 * ele, o do estrategista. Raciocínio baixo (o nível aceito mais perto).
 */
async function resolverModeloRapido(modeloId: unknown): Promise<{ modelo: ModeloIa; raciocinio: string | undefined }> {
  let modelo: ModeloIa | null = null;
  if (typeof modeloId === "string" && modeloId.trim()) modelo = await carregarModelo(modeloId.trim(), "texto");
  if (!modelo) modelo = (await modeloPadrao("estrategista_rapido")) ?? (await modeloPadrao(AGENTE));
  if (!modelo) throw new ErroHttp(409, "sem_modelo_padrao", "Nenhum modelo do catálogo está marcado como padrão do estrategista.");
  return { modelo, raciocinio: raciocinioPadrao(modelo.raciocinio ?? [], false, RACIOCINIO_RAPIDO) };
}

// Mensagens claras para os erros de dinheiro e chave. Nunca 200.
const MENSAGEM_ERRO_MOTOR: Record<string, { status: number; mensagem: string }> = {
  saldo_insuficiente: { status: 402, mensagem: "Saldo insuficiente na carteira de IA deste cliente. Peça a recarga a um admin ou manager." },
  cota_da_chave_esgotada: { status: 402, mensagem: "A cota do mês da chave de IA deste cliente acabou. Ajuste a cota ou aguarde o próximo mês." },
  cliente_sem_chave: { status: 403, mensagem: "Este cliente não tem chave de IA própria e o uso da chave da agência está desligado para ele." },
  provedor_sem_chave: { status: 403, mensagem: "O provedor deste modelo está sem chave de API configurada. Escolha outro modelo ou peça a configuração da chave." },
};

function respostaDeErro(err: unknown): Response {
  if (err instanceof ErroDeGravacao) return json({ error: err.codigo, mensagem: err.message }, err.status);
  if (err instanceof ErroHttp) return json({ error: err.codigo, mensagem: err.message, ...err.extra }, err.status);
  if (err instanceof IaMotorErro) {
    const conhecido = MENSAGEM_ERRO_MOTOR[err.codigo];
    const status = conhecido?.status ?? (err.status >= 400 ? err.status : 500);
    return json({ ...err.paraJson(), mensagem: conhecido?.mensagem ?? err.message }, status);
  }
  if (err instanceof WriteError) {
    const status = err.code === "forbidden" ? 403 : err.code === "not_found" ? 404 : err.code === "conflict" ? 409 : 400;
    return json({ error: `agenda_${err.code}`, mensagem: err.message }, status);
  }
  console.error("[agente-calendario] erro inesperado", { nome: err instanceof Error ? err.name : "desconhecido" });
  return json({ error: "erro_interno", mensagem: "Falha inesperada no estrategista." }, 500);
}

// ------------------------------------------------------------ Jev

const NIVEIS_ADERENCIA = [
  "O tema não tem relação com o objetivo principal nem com a oferta do cliente.",
  "O tema toca o nicho do cliente, mas quase não ajuda o objetivo principal.",
  "O tema ajuda o objetivo principal de forma indireta, em algum momento da jornada.",
  "O tema serve claramente ao objetivo principal e conversa com a oferta do cliente.",
  "O tema é um caminho direto e específico para o objetivo principal, feito sob medida para este cliente e esta região.",
];

const NIVEIS_POTENCIAL = [
  "Conteúdo genérico, que ninguém salvaria nem mandaria para alguém.",
  "Pouco útil fora do momento; salvamento e envio só por acaso.",
  "Útil para parte do público; algumas pessoas salvariam ou mandariam para alguém.",
  "Resolve uma dúvida real com informação aplicável; boa chance de ser salvo e enviado.",
  "Referência prática ou identificação forte que o público guarda e manda para outras pessoas de propósito.",
];

/** Normaliza a nota do Score (0 a niveis-1) para 0 a 10 com uma casa. */
const notaDe0a10 = (n: number | null, niveis: number) => (n == null ? null : Math.round((n / (niveis - 1)) * 100) / 10);

/**
 * O Jev pontua cada tema em duas dimensoes, com Score de niveis ordenados.
 * Falha do Jev nao derruba a proposta (os temas ja custaram): nota fica null.
 */
async function pontuarTemasComJev(
  temas: Tema[],
  base: { cliente: string; objetivo: unknown; oferta: unknown; regiao: unknown; diagnostico: string | null },
  cobranca: { clientId: string; propostaId: string; criadoPor: string },
): Promise<{ temas: Tema[]; jev_erro: string | null; custo: number }> {
  if (temas.length === 0) return { temas, jev_erro: null, custo: 0 };
  const state = {
    cliente: base.cliente,
    objetivo_principal: base.objetivo ?? "não informado",
    oferta_principal: base.oferta ?? "não informada",
    regiao: base.regiao ?? "não informada",
    diagnostico: base.diagnostico ?? "",
    temas: temas.map((t) => ({ tema: t.tema, pilar: t.pilar, objetivo_do_post: ROTULO_OBJETIVO[t.objetivo], por_que: t.por_que })),
  };
  const questions: Record<string, PerguntaJev> = {};
  temas.forEach((_, i) => {
    questions[`aderencia_${i}`] = {
      type: "score",
      instructions: `Quanto o tema \`temas[${i}]\` serve ao \`objetivo_principal\` do cliente, considerando a \`oferta_principal\`, a \`regiao\` e o \`diagnostico\`?`,
      criteria: NIVEIS_ADERENCIA,
    };
    questions[`potencial_${i}`] = {
      type: "score",
      instructions: `Como carrossel ou post estático no Instagram, quanto o tema \`temas[${i}]\` tende a ser salvo e compartilhado pelo público deste cliente?`,
      criteria: NIVEIS_POTENCIAL,
    };
  });
  try {
    const r = await jevPerguntar({ state, questions });
    const cobrado = await cobrarJev(r, {
      clientId: cobranca.clientId,
      tarefa: "calendario",
      referencia: { tipo: REF_TIPO, id: cobranca.propostaId },
      criadoPor: cobranca.criadoPor,
    });
    return {
      custo: cobrado?.custoUsd ?? 0,
      temas: temas.map((t, i) => ({
        ...t,
        jev: {
          aderencia: notaDe0a10(notaScore(r.answers[`aderencia_${i}`]), NIVEIS_ADERENCIA.length),
          potencial: notaDe0a10(notaScore(r.answers[`potencial_${i}`]), NIVEIS_POTENCIAL.length),
        },
      })),
      jev_erro: null,
    };
  } catch (err) {
    const codigo = err instanceof JevErro ? err.codigo : "jev_falhou";
    console.error("[agente-calendario] jev falhou", { codigo });
    return { temas, jev_erro: codigo, custo: 0 };
  }
}

// ------------------------------------------------------------ pesquisa do mês (Frente O)

type ResultadoDaPesquisa = {
  estruturado: DiagnosticoEstruturado | null;
  usoId: string | null;
  custo: number;
  saldo: number | null;
  erro: string | null;
  tempo_ms: number;
};

/**
 * Leitura do perfil dos últimos 90 dias pelas regras da Mesa Ads
 * (_shared/evolucao.ts): orgânico e anúncios, só leitura. Falha não derruba
 * a pesquisa: volta o motivo e o modelo declara o limite.
 */
async function leituraDoPerfil(servico: SupabaseClient, clientId: string): Promise<{ perfil: unknown | null; erro: string | null }> {
  try {
    const hoje = hojeEmSaoPaulo();
    const periodo = { inicio: somarDiasIso(hoje, -89), fim: hoje, dias: 90 };
    const d = await lerDesempenhoDoCliente(servico, clientId, periodo);
    const leitura = lerEvolucao({ periodo: { inicio: periodo.inicio, fim: periodo.fim }, anuncios: d._anuncios, posts: d._posts });
    return { perfil: resumoDoPerfil(d, leitura), erro: null };
  } catch (err) {
    console.error("[agente-calendario] leitura do perfil falhou", { nome: err instanceof Error ? err.name : "desconhecido" });
    return { perfil: null, erro: "leitura do perfil indisponível" };
  }
}

/**
 * A pesquisa do mês: quarta chamada do propor_temas, em paralelo com as três
 * frentes de temas. Pesquisa na web dirigida ao nicho, datas do Brasil
 * calculadas no código, leitura do perfil e o mesmo contexto das frentes;
 * devolve o diagnóstico em JSON. Nunca lança: erro volta em `erro`.
 */
async function pesquisaDoMes(
  servico: SupabaseClient,
  e: {
    clientId: string;
    propostaId: string;
    criadoPor: string;
    modeloId: string;
    raciocinio: string | undefined;
    ctx: Contexto;
    contexto: string;
    pedido: string;
    inicio: string;
    datas: DataSazonal[];
    parametros: Record<string, unknown>;
  },
): Promise<ResultadoDaPesquisa> {
  const t0 = Date.now();
  try {
    const { perfil, erro: perfilErro } = await leituraDoPerfil(servico, e.clientId);
    const pedido = pedidoDoDiagnostico({
      pedido: e.pedido,
      plano: blocoDoPlano(e.ctx, e.inicio),
      datas: e.datas,
      pautas: pautasDePesquisa({ inicio: e.inicio, regiao: e.parametros.regiao, oferta: e.parametros.oferta, objetivo: e.parametros.objetivo, datas: e.datas }),
      perfil: perfil && e.ctx.marca ? { ...(perfil as Record<string, unknown>), escopo: "perfil inteiro do cliente (todas as marcas)" } : perfil,
      perfilErro,
    });
    const saida = await chamarTexto({
      clientId: e.clientId,
      tarefa: "calendario",
      agente: AGENTE,
      modeloId: e.modeloId,
      timeoutMs: TIMEOUT_CALENDARIO_MS,
      sistema: sistemaDoCalendario(e.ctx, "diagnostico"),
      metodo: await metodoDaGeracao(servico),
      mensagens: [{ papel: "usuario", conteudo: `${e.contexto}\n\n${pedido}` }],
      raciocinio: e.raciocinio,
      pesquisaWeb: true,
      esquemaJson: ESQUEMA_DIAGNOSTICO,
      referencia: { tipo: REF_TIPO, id: e.propostaId },
      criadoPor: e.criadoPor,
    });
    const estruturado = normalizarDiagnostico(saida.json, { origem: "pesquisa", fontesExtras: urlsDoTexto(saida.texto) });
    return { estruturado, usoId: saida.usoId, custo: saida.custoUsd, saldo: saida.saldoUsd, erro: estruturado ? null : "diagnostico_vazio", tempo_ms: Date.now() - t0 };
  } catch (err) {
    const codigo = err instanceof IaMotorErro ? err.codigo : err instanceof ErroHttp ? err.codigo : "pesquisa_falhou";
    console.error("[agente-calendario] pesquisa do mês falhou", { codigo });
    return { estruturado: null, usoId: null, custo: 0, saldo: null, erro: codigo, tempo_ms: Date.now() - t0 };
  }
}

/** Espera a promessa até `ms`; depois disso devolve null e ela segue sozinha. */
function comGraca<T>(p: Promise<T>, ms: number): Promise<T | null> {
  let relogio: ReturnType<typeof setTimeout> | undefined;
  const limite = new Promise<null>((ok) => {
    relogio = setTimeout(() => ok(null), ms);
  });
  return Promise.race([p, limite]).finally(() => clearTimeout(relogio));
}

/**
 * Pesquisa que chegou depois da resposta: grava o diagnóstico estruturado na
 * proposta sem pisar no que a conversa já mudou (o texto só troca se ainda é
 * o que o propor_temas gravou).
 */
async function gravarPesquisaAtrasada(servico: SupabaseClient, propostaId: string, clientId: string, textoGravado: string, r: ResultadoDaPesquisa) {
  const { data } = await servico.from("calendario_propostas").select("parametros, diagnostico").eq("id", propostaId).eq("client_id", clientId).maybeSingle();
  if (!data) return;
  const atual = (data as { parametros: Record<string, unknown> | null; diagnostico: string | null });
  const parametros = { ...(atual.parametros ?? {}) };
  const campos: Record<string, unknown> = {};
  if (r.estruturado) {
    const mesmoTexto = (atual.diagnostico ?? "") === textoGravado;
    const novoTexto = mesmoTexto ? textoCurtoDoDiagnostico(r.estruturado) : (atual.diagnostico ?? "");
    parametros.diagnostico_estruturado = { ...r.estruturado, texto_base: novoTexto };
    parametros.diagnostico_estado = "pronto";
    delete parametros.diagnostico_erro;
    if (mesmoTexto && novoTexto) campos.diagnostico = novoTexto;
  } else {
    parametros.diagnostico_estado = "falhou";
    parametros.diagnostico_erro = r.erro;
  }
  campos.parametros = parametros;
  await servico.from("calendario_propostas").update(campos).eq("id", propostaId).eq("client_id", clientId);
}

// ------------------------------------------------------------ acoes

async function proporTemas(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const tempo = relogio();
  const clientId = String(corpo.client_id ?? "");
  await exigirAcessoAoCliente(chamador, clientId);
  const inicio = String(corpo.periodo_inicio ?? "");
  const fim = String(corpo.periodo_fim ?? "");
  if (!DATA.test(inicio) || !DATA.test(fim) || fim < inicio) {
    throw new ErroHttp(400, "periodo_invalido", "Informe periodo_inicio e periodo_fim (AAAA-MM-DD), com o fim depois do início.");
  }
  // Um mês por chamada: período longo com pesquisa na web estoura o tempo do
  // provedor. Para vários meses, a tela chama mês a mês.
  if (diasEntre(inicio, fim) > 31) {
    throw new ErroHttp(400, "periodo_longo", "Planeje até 31 dias por vez. Para vários meses, use Planejar vários meses: o estrategista faz um mês de cada vez.");
  }
  const uteis = diasUteisDoPeriodo(inicio, fim, await fimDeSemanaDoCliente(servico, clientId));
  if (uteis.length === 0) throw new ErroHttp(400, "periodo_sem_dia_util", "O período não tem nenhum dia de segunda a sexta.");
  const frequencia = Number(corpo.frequencia);
  if (!Number.isFinite(frequencia) || frequencia < 1 || frequencia > 200) {
    throw new ErroHttp(400, "frequencia_invalida", "Informe a frequência: quantas publicações no período.");
  }
  let projectId: string | null = null;
  if (corpo.project_id != null && corpo.project_id !== "") {
    projectId = String(corpo.project_id);
    await exigirProjetoDoCliente(servico, projectId, clientId);
  }
  // Marca por projeto (Acerbi e CME): a proposta nasce no projeto da marca escolhida.
  const marcaDaProposta = await marcaDaChamada(servico, clientId, corpo, projectId);
  if (!projectId && marcaDaProposta?.project_id) projectId = marcaDaProposta.project_id;
  // A tela pode mandar o id da proposta para acompanhar os temas chegando.
  const idPedido = typeof corpo.proposta_id === "string" && UUID.test(corpo.proposta_id) ? corpo.proposta_id : null;
  if (idPedido) {
    const { data: ja } = await servico.from("calendario_propostas").select("id").eq("id", idPedido).maybeSingle();
    if (ja) throw new ErroHttp(409, "proposta_ja_existe", "Esta proposta já foi criada. Atualize a tela.");
  }
  const escolha = lerEscolhaEditorial(corpo);

  // Com pesquisa na web o padrao e medium; a escolha explicita prevalece.
  const { modelo, raciocinio, raciocinioExplicito } = await resolverModelo(corpo.modelo_id, corpo.raciocinio, { pesquisaWeb: true });
  const parametros: Record<string, unknown> = {
    frequencia: Math.round(frequencia),
    objetivo: texto(corpo.objetivo, 500) || null,
    oferta: texto(corpo.oferta, 500) || null,
    regiao: texto(corpo.regiao, 500) || null,
    modelo: modelo.id,
    // So a escolha do usuario vira parametro da proposta; o padrao de cada
    // etapa (com ou sem pesquisa) e decidido de novo em cada chamada.
    raciocinio: raciocinioExplicito ? raciocinio : null,
    raciocinio_temas: raciocinio ?? null,
    tipos: escolha.tipos,
    frameworks: escolha.frameworks,
  };

  const misturaP = misturaDoCliente(servico, clientId, { referencia: { tipo: REF_TIPO, id: idPedido ?? clientId }, criadoPor: chamador.userId });
  const ctx = await montarContexto(servico, clientId, inicio, fim, marcaDaProposta);
  tempo.marcar("contexto");
  // 02/10: a cadência pedida (tela ou plano combinado do mês) vira a grade de datas e formatos do detalhar.
  // 23/10 (dono: "diversificar e mesclar, não ficar somente carrossel e arte"): sem a mistura pedida, a do nicho
  // (o Jev escolhe o perfil do negócio; o código faz os números e a grade) vale para o mês inteiro.
  const cadenciaPedida = normalizarCadencia(corpo.cadencia) ?? cadenciaDasFontes([{ texto: blocoDoPlano(ctx, inicio), fonte: "plano" }]);
  const misturaDoNicho = await misturaP;
  const cadenciaDoNichoOuPedida = cadenciaPedida
    ? comMisturaDoNicho(cadenciaPedida, misturaDoNicho.perfil, misturaDoNicho.formatoDoPerfil)
    : cadenciaDoNicho(frequencia, inicio, fim, misturaDoNicho.perfil, misturaDoNicho.formatoDoPerfil);
  // 24/10 (dono: "só entram Story e vídeos com roteiro ou IA para selecionar quando eu for preparar"): os formatos
  // escolhidos na preparação mandam sobre o nicho e o plano; o nicho só dá o peso de cada um.
  const formatosEscolhidos = normalizarEscolha(corpo.formatos);
  const cadenciaDoMes = formatosEscolhidos.length
    ? cadenciaComEscolha(cadenciaDoNichoOuPedida, misturaDoNicho.perfil, formatosEscolhidos, misturaDoNicho.formatoDoPerfil)
    : cadenciaDoNichoOuPedida;
  parametros.cadencia = cadenciaDoMes;
  parametros.mistura = { perfil: misturaDoNicho.perfil.id, fonte: misturaDoNicho.fonte };
  if (formatosEscolhidos.length) parametros.escolha = formatosEscolhidos;

  // A proposta e a conversa nascem antes das chamadas: o uso de IA ja fica
  // ligado a proposta e a tela acompanha os temas chegando (status temas).
  const propostaId = idPedido ?? crypto.randomUUID();
  const { data: conversa, error: erroConversa } = await servico
    .from("agente_conversas")
    .insert({ client_id: clientId, agente: AGENTE, referencia_tipo: REF_TIPO, referencia_id: propostaId, criado_por: chamador.userId })
    .select("id")
    .single();
  if (erroConversa || !conversa) throw new ErroHttp(500, "conversa_nao_criada", "Não foi possível abrir a conversa do agente.");
  const { error: erroNova } = await servico.from("calendario_propostas").insert({
    id: propostaId,
    client_id: clientId,
    project_id: projectId,
    periodo_inicio: inicio,
    periodo_fim: fim,
    // Frente O: a pesquisa do mês nasce "gerando"; a tela mostra o aviso até o diagnóstico chegar.
    parametros: { ...parametros, gerando_temas: true, diagnostico_estado: "gerando" },
    status: "temas",
    diagnostico: null,
    temas: [],
    itens: [],
    conversa_id: conversa.id,
    criado_por: chamador.userId,
  });
  if (erroNova) {
    await servico.from("agente_conversas").delete().eq("id", conversa.id).eq("client_id", clientId);
    throw new ErroHttp(500, "proposta_nao_salva", "Não foi possível abrir a proposta.");
  }
  const desfazer = async () => {
    // Sem nenhum tema, a proposta e a conversa abertas ficam orfas: apaga (so as desta chamada).
    await servico.from("calendario_propostas").delete().eq("id", propostaId).eq("client_id", clientId);
    await servico.from("agente_conversas").delete().eq("id", conversa.id).eq("client_id", clientId);
  };

  // Temas pela frequência pedida: meta de mais de 15 posts no mês não cabia em 15 temas.
  const maxTemas = Math.min(30, Math.max(15, Math.round(Number(parametros.frequencia) || 0)));
  const pedido = `Proponha de 8 a ${maxTemas} temas para o período de ${inicio} a ${fim}, com ${parametros.frequencia} publicações no período.`
    + (parametros.objetivo ? ` Objetivo principal: ${parametros.objetivo}.` : "")
    + (parametros.oferta ? ` Oferta principal: ${parametros.oferta}.` : "")
    + (parametros.regiao ? ` Região: ${parametros.regiao}.` : "")
    + (cadenciaDoMes && cadenciaDoMes.mix
      ? ` Cadência do mês: ${fraseDaCadencia(cadenciaDoMes)}; proponha temas em cada formato nessa proporção (formato_sugerido foto, video, carrossel ou estatico).
${blocoDaMistura(misturaDoNicho.perfil, cadenciaDoMes.mix)}`
      : "")
    + (formatosEscolhidos.length ? `\n${blocoDaEscolha(formatosEscolhidos)}` : "")
    + `
${REGRAS_DE_CONTEUDO_DO_MES}
${ORIENTACAO_VIDEO_DA_PAUTA}`;

  // Três frentes em paralelo (uma por fase), cada uma com a sua parte dos
  // temas: cada resposta é um terço do tamanho e as três correm juntas.
  const frentes = temasPorFrente(maxTemas);
  const contexto = contextoEmTexto(ctx, { inicio, fim, parametros });
  const blocoEditorial = blocoDaEscolhaEditorial(escolha);

  // Frente O (26/09): a pesquisa do mês corre ao lado das três frentes de
  // temas, com o mesmo contexto; nunca bloqueia os temas e nunca lança.
  const datasDoMes = datasDoPeriodo(inicio, fim);
  const pesquisaP = pesquisaDoMes(servico, {
    clientId,
    propostaId,
    criadoPor: chamador.userId,
    modeloId: modelo.id,
    raciocinio,
    ctx,
    contexto,
    pedido,
    inicio,
    datas: datasDoMes,
    parametros,
  });
  const instrucaoDa = (f: { fase: string; min: number; max: number }, principal: boolean) => `${contexto}

TAREFA: ${pedido}${blocoDoPlano(ctx, inicio)}
ESTA CHAMADA cuida só da ${ROTULO_FASE[f.fase]}. Outras duas chamadas, ao mesmo tempo, cuidam das outras fases: proponha de ${f.min} a ${f.max} temas (mire ${f.max}) só desta fase, todos com fase ${f.fase}.
Antes, pesquise na web dúvidas, buscas, comportamentos, datas sazonais e oportunidades do nicho e da região deste cliente que sirvam a esta fase.
Datas do Brasil no período e logo depois (calculadas no código; use só as que se ligam a este cliente): ${datasDoMes.length ? datasDoMes.map((d) => `${d.data} ${d.nome}`).join("; ") : "nenhuma"}.
Devolva:
- diagnostico: ${principal ? "diagnóstico resumido a partir dos dados reais (melhores e piores conteúdos, o que as métricas mostram, o que falta)." : "no máximo 2 frases (a chamada da fase 1 faz o diagnóstico completo)."}
- publicos_prioritarios e pilares.
- pesquisa: o que a pesquisa na web trouxe de útil para esta fase, com as fontes (links) usadas.
- hipoteses: o que precisou ser suposto por falta de dado.
- temas: cada um com id (t1, t2, ...), tema, pilar, fase (${f.fase}), objetivo (um só), por_que (ligado a dado real ou à pesquisa), formato_sugerido (carrossel, estatico, foto ou video; estático para aviso, oferta e prova; foto para produto, pessoa ou ambiente real), sazonal, data_sazonal (AAAA-MM-DD ou null), tipo_editorial e framework.
Varie tipo, framework, gancho e ângulo entre os temas; nada genérico que serviria para qualquer empresa.

${blocoEditorial}`;

  // Temas que chegam, na ordem das fases; a proposta mostra conforme chegam.
  const porFase = new Map<string, Tema[]>();
  const brutosPorFase = new Map<string, Record<string, unknown>>();
  const usos: string[] = [];
  let custo = 0;
  let saldo: number | null = null;
  let reserva: string | null = null;
  let fila: Promise<unknown> = Promise.resolve();
  const juntar = () => frentes.flatMap((f) => porFase.get(f.fase) ?? []).map((t, i) => ({ ...t, id: `t${i + 1}` }));
  const mostrarParcial = () => {
    const temasAgora = juntar();
    const r1 = brutosPorFase.get("1") ?? brutosPorFase.values().next().value ?? {};
    fila = fila.then(() => servico.from("calendario_propostas").update({ temas: temasAgora, diagnostico: texto(r1.diagnostico, 6000) || null })
      .eq("id", propostaId).eq("client_id", clientId)).catch((e) => (registrarFalha("agente-calendario: then falhou", e), undefined));
    return fila;
  };

  // Pesquisa que termina antes das frentes aparece na proposta na hora.
  let pesquisaPronta: ResultadoDaPesquisa | null = null;
  let respondendo = false;
  pesquisaP.then((r) => {
    pesquisaPronta = r;
    // Depois da graça quem grava é gravarPesquisaAtrasada (sem pisar na proposta final).
    if (!r.estruturado || respondendo) return;
    fila = fila.then(() => servico.from("calendario_propostas")
      .update({ parametros: { ...parametros, gerando_temas: true, diagnostico_estado: "pronto", diagnostico_estruturado: r.estruturado } })
      .eq("id", propostaId).eq("client_id", clientId)).catch((e) => (registrarFalha("agente-calendario: then falhou", e), undefined));
  });

  const resultados = await Promise.allSettled(frentes.map(async (f, k) => {
    const saida = await chamarTexto({
      clientId,
      tarefa: "calendario",
      agente: AGENTE,
      modeloId: modelo.id,
      timeoutMs: TIMEOUT_CALENDARIO_MS,
      sistema: sistemaDoCalendario(ctx, "temas"),
      metodo: await metodoDaGeracao(servico),
      mensagens: [{ papel: "usuario", conteudo: instrucaoDa(f, k === 0) }],
      raciocinio,
      pesquisaWeb: true,
      esquemaJson: ESQUEMA_TEMAS,
      referencia: { tipo: REF_TIPO, id: propostaId },
      criadoPor: chamador.userId,
    });
    usos.push(saida.usoId);
    custo += saida.custoUsd;
    saldo = saida.saldoUsd;
    if (saida.reservaUsada) reserva = saida.reservaUsada;
    const r = (saida.json ?? {}) as Record<string, unknown>;
    brutosPorFase.set(f.fase, r);
    const brutos = Array.isArray(r.temas) ? r.temas : [];
    porFase.set(f.fase, brutos.slice(0, f.max).map((t, i) => ({ ...normalizarTema(t, `t${i + 1}`), fase: f.fase })).filter((t) => t.tema));
    await mostrarParcial();
  }));
  tempo.marcar("temas");
  await fila;

  const falhas = resultados.filter((r): r is PromiseRejectedResult => r.status === "rejected");
  // Frente LR: o motivo de cada frente que falhou fica no log (a tela recebe o aviso).
  for (const f of falhas) console.error("agente-calendario: frente dos temas falhou", { erro: String((f.reason as Error)?.message ?? f.reason) });
  if (porFase.size === 0 || juntar().length === 0) {
    // Sem temas a proposta sai; a pesquisa em andamento não acha mais a linha para gravar.
    await desfazer();
    if (falhas[0]) throw falhas[0].reason;
    throw new ErroHttp(502, "temas_vazios", "O estrategista não devolveu temas. Tente de novo.");
  }

  let temas = juntar();
  // Diagnóstico da fase 1 (a completa); públicos, pilares, pesquisa e hipóteses das três, sem repetir.
  const principal = brutosPorFase.get("1") ?? brutosPorFase.values().next().value ?? {};
  const juntos = (campo: string) => {
    const vistos: string[] = [];
    for (const f of frentes) {
      const r = brutosPorFase.get(f.fase);
      for (const v of Array.isArray(r?.[campo]) ? (r?.[campo] as unknown[]) : []) {
        const s = String(v ?? "").trim();
        if (s && vistos.indexOf(s) < 0) vistos.push(s);
      }
    }
    return vistos;
  };
  const pesquisas = frentes.map((f) => texto(brutosPorFase.get(f.fase)?.pesquisa, 1600)).filter(Boolean);
  const publicos = juntos("publicos_prioritarios");
  const pilares = juntos("pilares");
  const hipoteses = juntos("hipoteses");
  // Texto das frentes (o de antes): vai ao Jev e fica de reserva se a pesquisa do mês não chegar.
  const diagnosticoDasFrentesTexto = [
    texto(principal.diagnostico, 6000),
    publicos.length ? `Públicos prioritários: ${publicos.join("; ")}.` : "",
    pilares.length ? `Pilares: ${pilares.join("; ")}.` : "",
    pesquisas.length ? `Pesquisa: ${pesquisas.join("\n").slice(0, 4000)}` : "",
    hipoteses.length ? `Hipóteses (dado indisponível): ${hipoteses.join("; ")}.` : "",
  ].filter(Boolean).join("\n\n");

  // O Jev e a espera curta pela pesquisa do mês correm juntos: os temas não esperam mais que a graça.
  const [jev, pesquisa] = await Promise.all([
    pontuarTemasComJev(temas, {
      cliente: ctx.cliente.nome,
      objetivo: parametros.objetivo,
      oferta: parametros.oferta,
      regiao: parametros.regiao,
      diagnostico: diagnosticoDasFrentesTexto,
    }, { clientId, propostaId, criadoPor: chamador.userId }),
    pesquisaPronta ? Promise.resolve(pesquisaPronta) : comGraca(pesquisaP, GRACA_DO_DIAGNOSTICO_MS),
  ]);
  respondendo = true;
  tempo.marcar("jev_e_pesquisa");
  await fila;

  // Diagnóstico estruturado: o da pesquisa; sem ela, o montado das frentes (origem "frentes").
  const estruturado: DiagnosticoEstruturado | null = pesquisa?.estruturado ?? diagnosticoDasFrentes({
    textoFase1: texto(principal.diagnostico, 6000),
    temas,
    pesquisas,
    hipoteses,
    motivo: pesquisa
      ? "A pesquisa do mês falhou; este resumo veio das frentes de temas."
      : "A pesquisa do mês ainda não terminou; este resumo veio das frentes de temas e o completo entra quando ela terminar.",
  });
  const diagnostico = pesquisa?.estruturado
    ? textoCurtoDoDiagnostico(pesquisa.estruturado, { publicos, pilares, hipoteses })
    : diagnosticoDasFrentesTexto;
  if (estruturado) parametros.diagnostico_estruturado = { ...estruturado, texto_base: diagnostico };
  parametros.diagnostico_estado = pesquisa?.estruturado ? "pronto" : pesquisa ? "falhou" : "atrasado";
  if (pesquisa?.erro) parametros.diagnostico_erro = pesquisa.erro;
  if (pesquisa) {
    custo += pesquisa.custo;
    if (pesquisa.saldo != null) saldo = pesquisa.saldo;
    if (pesquisa.usoId) usos.push(pesquisa.usoId);
  } else {
    // Chegou depois da resposta: grava sozinha quando terminar (a função segue viva com waitUntil).
    const tarde = pesquisaP.then((r) => gravarPesquisaAtrasada(servico, propostaId, clientId, diagnostico, r)).catch((e) => (registrarFalha("agente-calendario: then falhou", e), undefined));
    (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime?.waitUntil?.(tarde);
  }
  temas = jev.temas;
  if (jev.jev_erro) parametros.jev_erro = jev.jev_erro;
  const avisos: string[] = [];
  if (temas.length < 8) avisos.push(`O modelo devolveu ${temas.length} temas (o pedido era de 8 a ${maxTemas}).`);
  if (falhas.length) {
    const fases = frentes.filter((f) => !porFase.has(f.fase)).map((f) => f.fase).join(" e ");
    avisos.push(`A frente da fase ${fases} falhou; os temas das outras fases ficaram. Peça mais temas na conversa se precisar.`);
  }
  if (avisos.length) parametros.aviso = avisos.join(" ");
  parametros.tempos_ms = tempo.tempos();

  const { data: proposta, error } = await servico
    .from("calendario_propostas")
    .update({ parametros, status: "temas", diagnostico, temas })
    .eq("id", propostaId)
    .eq("client_id", clientId)
    .select("*")
    .single();
  if (error || !proposta) throw new ErroHttp(500, "proposta_nao_salva", "Os temas foram gerados, mas a proposta não foi salva.", { uso_id: usos[0] ?? null });

  await registrarMensagens(servico, conversa.id, clientId, [
    { papel: "usuario", conteudo: pedido },
    {
      papel: "agente",
      conteudo: `${diagnostico}\n\nTemas:\n${temas.map((t) => `${t.id}. ${t.tema} (${ROTULO_OBJETIVO[t.objetivo]}, fase ${t.fase}${t.tipo_editorial || t.framework ? `, ${rotuloEditorial(t.tipo_editorial ?? "", t.framework ?? "")}` : ""})`).join("\n")}`,
      uso_id: usos[0] ?? null,
      anexos: usos.slice(1).map((id) => ({ uso_id: id })),
    },
  ]);
  const tempos = tempo.tempos();
  console.log("[agente-calendario] propor_temas", { proposta_id: propostaId, temas: temas.length, raciocinio, tempos_ms: tempos });

  return json({ proposta, custo_usd: Math.round((custo + jev.custo) * 1e6) / 1e6, saldo_usd: saldo, jev_erro: jev.jev_erro, reserva_usada: reserva, tempos_ms: tempos, frentes_com_falha: falhas.length });
}

async function escolherTemas(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const p = await carregarProposta(servico, corpo.proposta_id);
  await exigirAcessoAoCliente(chamador, p.client_id);
  exigirEditavel(p);
  const ids = Array.isArray(corpo.temas) ? corpo.temas.map(String) : [];
  const validos = new Set(p.temas.map((t) => t.id));
  const escolhidos = new Set(ids.filter((id) => validos.has(id)));
  if (escolhidos.size === 0) throw new ErroHttp(400, "nenhum_tema_valido", "Escolha ao menos um tema da proposta.");

  const temas = p.temas.map((t) => ({ ...t, escolhido: escolhidos.has(t.id) }));
  // Itens de temas que deixaram de ser escolhidos saem; os outros ficam.
  const itens = p.itens.filter((i) => escolhidos.has(i.tema_id));
  const faltam = [...escolhidos].filter((id) => !itens.some((i) => i.tema_id === id));
  const status = itens.length > 0 && faltam.length === 0 ? "pronta" : itens.length > 0 ? "detalhando" : "temas";
  const atualizada = await salvarProposta(servico, p, { temas, itens, status });

  const conversaId = await garantirConversa(servico, atualizada, chamador.userId);
  await registrarMensagens(servico, conversaId, p.client_id, [
    { papel: "usuario", conteudo: `Temas escolhidos: ${temas.filter((t) => t.escolhido).map((t) => t.tema).join("; ")}.` },
  ]);
  return json({ proposta: atualizada });
}

const ESQUEMA_SEM_TUTORIAL = {
  nome: "temas_sem_tutorial",
  schema: obj({ itens: { type: "array", items: obj({ tema_id: S("string"), tema: S("string"), gancho: S("string") }) } }),
};

/**
 * Tema ou gancho com cara de tutorial ("entenda", "o que é", "como funciona",
 * "passo a passo"...) volta para o modelo rápido reescrever direto, no desejo,
 * decisão, objeção ou ocasião do cliente. Uma chamada, só os marcados; falha
 * não trava (fica como estava e vai para o log).
 */
async function corrigirTutoriais(
  chamador: Chamador,
  clientId: string,
  itens: Item[],
  referencia: { tipo: string; id: string },
  alvo: (i: Item) => boolean = () => true,
): Promise<{ itens: Item[]; custo: number; reescritos: number }> {
  const marcados = itens.filter((i) => alvo(i) && (pareceTutorial(i.tema) || pareceTutorial(i.gancho)));
  if (!marcados.length) return { itens, custo: 0, reescritos: 0 };
  try {
    const { modelo, raciocinio } = await resolverModeloRapido(undefined);
    const s = await chamarTexto({
      clientId,
      tarefa: "calendario",
      agente: AGENTE,
      modeloId: modelo.id,
      timeoutMs: TIMEOUT_CALENDARIO_MS,
      sistema: "Você reescreve títulos de posts do Instagram. Responda só o JSON pedido, em português do Brasil, sem travessão.",
      mensagens: [{
        papel: "usuario",
        conteudo: `${REGRAS_DE_CONTEUDO_DO_MES}
${ORIENTACAO_VIDEO_DA_PAUTA}

Estes títulos têm cara de tutorial. Reescreva cada tema e gancho direto, na linguagem do cliente, no que ele procura (desejo, decisão, objeção, ocasião), mantendo o assunto e o tema_id:
${marcados.map((i) => `- ${i.tema_id} · ${i.formato} · tema "${i.tema}" · gancho "${i.gancho}"`).join("\n")}`,
      }],
      raciocinio,
      esquemaJson: ESQUEMA_SEM_TUTORIAL,
      referencia,
      criadoPor: chamador.userId,
    });
    const novos = new Map<string, { tema: string; gancho: string }>();
    const brutos = Array.isArray((s.json as Record<string, unknown>)?.itens) ? (s.json as { itens: unknown[] }).itens : [];
    for (const b of brutos) {
      const o = (b ?? {}) as Record<string, unknown>;
      const tema = texto(o.tema, 200);
      if (tema && !pareceTutorial(tema)) novos.set(texto(o.tema_id, 40), { tema, gancho: texto(o.gancho, 400) });
    }
    let reescritos = 0;
    const saida = itens.map((i) => {
      const n = marcados.indexOf(i) >= 0 ? novos.get(i.tema_id) : undefined;
      if (!n) return i;
      reescritos++;
      return { ...i, tema: n.tema, gancho: n.gancho && !pareceTutorial(n.gancho) ? n.gancho : i.gancho, ...(i.formato === "foto" ? { titulo: n.tema } : {}) };
    });
    return { itens: saida, custo: s.custoUsd, reescritos };
  } catch (e) {
    registrarFalha("agente-calendario: reescrever títulos de tutorial falhou", e, { client_id: clientId });
    return { itens, custo: 0, reescritos: 0 };
  }
}

async function detalhar(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const tempo = relogio();
  const p = await carregarProposta(servico, corpo.proposta_id);
  await exigirAcessoAoCliente(chamador, p.client_id);
  exigirEditavel(p);
  const escolhidos = p.temas.filter((t) => t.escolhido);
  if (escolhidos.length === 0) throw new ErroHttp(409, "sem_tema_escolhido", "Escolha os temas antes de detalhar.");

  const uteis = diasUteisDoPeriodo(p.periodo_inicio, p.periodo_fim, p._fim_de_semana === true);
  const ctx = await montarContexto(servico, p.client_id, p.periodo_inicio, p.periodo_fim, await marcaDaChamada(servico, p.client_id, corpo, p.project_id));
  // 23/10 (COPY-V): quem escreve os conteúdos é o "Modelo da copy"; sem ele, o do estrategista, como antes.
  const { modelo, raciocinio } = await modeloDaEscrita(servico, p.client_id, corpo, {
    modelo: corpo.modelo_id ?? p.parametros.modelo,
    raciocinio: corpo.raciocinio ?? p.parametros.raciocinio,
  });
  tempo.marcar("contexto");

  // Datas calculadas no codigo, em ordem de fase: so segunda a sexta.
  const ordenados = [...escolhidos].sort((a, b) => a.fase.localeCompare(b.fase));
  // 17/10: as datas espalhadas passam pela agenda inteligente (limite de posts por dia do cliente).
  const datas = datasPelaAgenda(distribuirDatas(ordenados.length, uteis, ctx.datasOcupadas), uteis, ctx);
  const dataDoTema = new Map<string, string>();
  ordenados.forEach((t, i) => {
    // Tema sazonal com data util dentro do periodo fica na propria data.
    const d = t.sazonal && t.data_sazonal && uteis.includes(t.data_sazonal) ? t.data_sazonal : datas[i];
    dataDoTema.set(t.id, d);
  });
  // 02/10: com cadência pedida (parametros.cadencia), datas e formatos saem da grade (3 por semana:
  // segunda, quarta e sexta; 2 fotos e 1 carrossel) e o item segue a vaga.
  const cadencia = normalizarCadencia(p.parametros.cadencia);
  const grade = cadencia ? gradeDoMes(cadencia, p.periodo_inicio, p.periodo_fim, hojeSaoPaulo()) : [];
  const formatoDoTema = new Map<string, Formato>();
  if (grade.length) {
    const vagas = temasNasVagas(ordenados, grade);
    vagas.forEach((v, id) => {
      dataDoTema.set(id, v.data);
      const t = ordenados.find((x) => x.id === id);
      formatoDoTema.set(id, formatoParaVaga(t ? t.formato_sugerido : null, v));
    });
  }
  // 24/10: cada vídeo nasce com o caminho (gravar com roteiro ou gerar com IA): a divisão escolhida na preparação
  // ou, com o perfil do nicho guardado, o caminho do nicho. Proposta antiga sem nada disso fica como era.
  const perfilGuardado = (p.parametros.mistura as { perfil?: unknown } | undefined)?.perfil;
  const caminhoDoTema = new Map<string, CaminhoDoVideo>();
  if ((cadencia && cadencia.videos) || typeof perfilGuardado === "string") {
    const deVideo = ordenados.filter((t) => (formatoDoTema.get(t.id) ?? t.formato_sugerido) === "video")
      .sort((a, b) => String(dataDoTema.get(a.id) || "").localeCompare(String(dataDoTema.get(b.id) || "")));
    const caminhos = caminhosDosVideos(deVideo.length, cadencia ? cadencia.videos : null, perfilDaMistura(typeof perfilGuardado === "string" ? perfilGuardado : null));
    deVideo.forEach((t, k) => caminhoDoTema.set(t.id, caminhos[k]));
  }
  const escolhaDoPlano = normalizarEscolha(cadencia ? cadencia.escolha : null);

  const jaFeitos = new Map(p.itens.filter((i) => escolhidos.some((t) => t.id === i.tema_id)).map((i) => [i.tema_id, i]));
  const pendentes = ordenados.filter((t) => !jaFeitos.has(t.id));

  await salvarProposta(servico, p, { status: "detalhando" });

  const lotes: Tema[][] = [];
  for (let i = 0; i < pendentes.length; i += TEMAS_POR_LOTE) lotes.push(pendentes.slice(i, i + TEMAS_POR_LOTE));

  // Contexto enxuto: o diagnóstico dos temas já leu o contexto inteiro e vai junto.
  const base = `${contextoEmTexto(ctx, { inicio: p.periodo_inicio, fim: p.periodo_fim, parametros: p.parametros }, { enxuto: true })}${blocoDoPlano(ctx, p.periodo_inicio)}

DIAGNÓSTICO JÁ FEITO:
${p.diagnostico ?? ""}

TODOS OS TEMAS ESCOLHIDOS (para não repetir estrutura nem gancho entre eles):
${ordenados.map((t) => `${t.id}. ${t.tema} (fase ${t.fase}, ${ROTULO_OBJETIVO[t.objetivo]}${t.tipo_editorial || t.framework ? `, ${rotuloEditorial(t.tipo_editorial ?? "", t.framework ?? "")}` : ""})`).join("\n")}

TEMAS DESCARTADOS PELA EQUIPE (não usar):
${p.temas.filter((t) => !t.escolhido).map((t) => `- ${t.tema}`).join("\n") || "- nenhum"}${escolhaDoPlano.length ? `\n\n${blocoDaEscolha(escolhaDoPlano)}` : ""}`;

  const usos: string[] = [];
  let custo = 0;
  let saldo: number | null = null;

  // Cada lote grava ao terminar (em fila, sem um apagar o outro): o que ficou
  // pronto entra na proposta mesmo se a função cair no relógio de 400 s.
  const prontos = new Map<string, Item>(jaFeitos);
  let fila: Promise<unknown> = Promise.resolve();
  const gravarParcial = () => {
    const agora = [...prontos.values()].sort((a, b) => a.data.localeCompare(b.data));
    fila = fila.then(() => servico.from("calendario_propostas").update({ itens: agora }).eq("id", p.id).eq("client_id", p.client_id)).catch((e) => (registrarFalha("agente-calendario: then falhou", e), undefined));
    return fila;
  };

  const rodarLote = async (lote: Tema[]) => {
    const pedido = `${base}

TAREFA: detalhe uma publicação para cada tema abaixo, com todos os campos do calendário, no formato e na data indicados.
${lote.map((t) => `- tema_id ${t.id}: "${t.tema}" | pilar ${t.pilar} | fase ${t.fase} | objetivo ${t.objetivo} | formato ${formatoDoTema.get(t.id) ?? `sugerido ${t.formato_sugerido}`}${caminhoDoTema.get(t.id) ? ` (${ROTULO_DO_CAMINHO[caminhoDoTema.get(t.id)!]})` : ""} | data ${dataDoTema.get(t.id)} | tipo_editorial ${t.tipo_editorial || AGENTE_ESCOLHE} | framework ${t.framework || AGENTE_ESCOLHE} | por que: ${t.por_que}\n  Estrutura: ${estruturaDoConteudo(t.tipo_editorial ?? "", t.framework ?? "", t.formato_sugerido)}`).join("\n")}
Regras dos itens:
${ORIENTACAO_VIDEO_DA_PAUTA}
- formato: o indicado no tema: carrossel, estatico, foto ou video (peça de foto real feita na Mesa Foto: produto, pessoa ou ambiente, sem arte; preencha foto com a direção concreta e use os cards para descrever cada foto, uma por card). Fora do formato foto, foto é null. Estático tem exatamente 1 card.
- cards: roteiro de cada card em ordem (ordem, funcao como capa, desenvolvimento ou CTA final, texto exato do card, ilustracao que acompanha, estilo visual respeitando o kit de marca). A história é uma só: a capa abre uma tensão com um gancho forte, cada card avança um passo e prepara o próximo com texto corrido e conectivos, nunca frases soltas; o CTA fecha a história. As ilustracoes formam UMA série pela identidade (paleta, tratamento, luz e sistema gráfico), mas cada card mostra uma imagem NOVA que ilustra o que ele diz (pessoa em ação, objeto ou detalhe, tela real da ferramenta, número ou gráfico, produto, cena ampla), alternando o tipo de imagem; nunca dois cards seguidos com o mesmo sujeito, pessoa protagonista em no máximo 2 cards e nada da capa repetido com outro ângulo; prefira foto real do cliente quando o contexto tiver. Quantidade de cards pelo conteúdo: o mínimo que conta a história, em geral 4 a 6; 7 ou mais só quando o conteúdo pede. Nunca escreva o nome da marca no texto dos cards. Não repita tema, gancho nem imagem de posts recentes.
- tipo_editorial e framework: os do tema (ou, com "${AGENTE_ESCOLHE}", o que mais serve); a funcao de cada card nomeia o passo do framework (ex.: "capa: atenção", "desejo", "CTA").
- ${REGRA_DO_CARROSSEL}
- ${REGRA_DO_ESTATICO}
- carrossel_infinito: true quando o carrossel for uma cena panorâmica contínua (o fundo atravessa os cards e o último se liga ao primeiro) e isso fizer sentido para o tema.
- copy: a legenda completa do post. ${REGRA_DA_LEGENDA_NO_PLANO}
- data: use exatamente a data indicada para o tema.
- tipo_conteudo: extra_sazonal só para conteúdo de data sazonal marcado como extra; senão principal.
- status: planejado.
${REGRAS_DE_CONTEUDO_DO_MES}
${ORIENTACAO_VIDEO_DA_PAUTA}`;
    const s = await chamarTexto({
      clientId: p.client_id,
      tarefa: "calendario",
      agente: AGENTE,
      modeloId: modelo.id,
      timeoutMs: TIMEOUT_CALENDARIO_MS,
      sistema: sistemaDoCalendario(ctx, "mes"),
      metodo: await metodoDaGeracao(servico),
      mensagens: [{ papel: "usuario", conteudo: pedido }],
      raciocinio,
      esquemaJson: ESQUEMA_ITENS,
      referencia: { tipo: REF_TIPO, id: p.id },
      criadoPor: chamador.userId,
    });
    usos.push(s.usoId);
    custo += s.custoUsd;
    saldo = s.saldoUsd;
    const brutos = Array.isArray((s.json as Record<string, unknown>)?.itens) ? (s.json as { itens: unknown[] }).itens : [];
    const novos: Item[] = [];
    for (const t of lote) {
      const bruto = brutos.find((b) => String((b as Record<string, unknown>)?.tema_id ?? "") === t.id) ?? brutos[lote.indexOf(t)];
      if (!bruto) continue;
      const lido = normalizarItem(bruto, uteis, dataDoTema.get(t.id));
      // 02/10: o formato da vaga vale (foto vira peça de foto com direção; arte volta ao Estúdio).
      const formatoDaGrade = formatoDoTema.get(t.id);
      const item = formatoDaGrade && lido.formato !== formatoDaGrade ? itemNoFormato(lido, formatoDaGrade) : lido;
      item.tema_id = t.id;
      if (item.formato === "video" && caminhoDoTema.get(t.id)) item.caminho_video = caminhoDoTema.get(t.id);
      if (!item.tema) item.tema = t.tema;
      if (!item.tipo_editorial) item.tipo_editorial = t.tipo_editorial ?? "";
      if (!item.framework) item.framework = t.framework ?? "";
      novos.push(item);
      prontos.set(item.tema_id, item);
    }
    if (novos.length) await gravarParcial();
    return novos;
  };

  // Pool: ate LOTES_EM_PARALELO chamadas ao mesmo tempo; depois do orçamento, nenhum lote novo começa.
  const resultados = await emParalelo(lotes.length, LOTES_EM_PARALELO, (i) => rodarLote(lotes[i]), () => tempo.decorrido() > ORCAMENTO_DA_ACAO_MS);
  await fila;
  tempo.marcar("lotes");

  const novos = resultados.flatMap((r) => (r && r.status === "fulfilled" ? r.value : []));
  const falha = resultados.find((r) => r && r.status === "rejected") as PromiseRejectedResult | undefined;
  const parouPeloTempo = resultados.some((r) => r === undefined);

  const itens = [...prontos.values()]
    .map((i) => ({ ...i, data: normalizarDataUtil(i.data, uteis) }))
    .sort((a, b) => a.data.localeCompare(b.data));
  // Frente AP: as publicações novas passam pela memória editorial (um pedido ao Jev para todas, sem laço).
  const temasNovos = new Set(novos.map((i) => i.tema_id));
  const checagem = await checarEvolucao(itens, ctx.memoriaEditorial, {
    clientId: p.client_id,
    propostaId: p.id,
    referencia: { tipo: REF_TIPO, id: p.id },
    criadoPor: chamador.userId,
    alvo: (i) => temasNovos.has(i.tema_id) && !i.evolucao,
  });
  custo += checagem.custo;
  tempo.marcar("memoria");
  const faltam = ordenados.filter((t) => !itens.some((i) => i.tema_id === t.id)).map((t) => t.id);
  const status = faltam.length === 0 ? "pronta" : "detalhando";
  // 02/10: título com cara de tutorial volta para o modelo rápido reescrever (uma vez, sem laço).
  const semTutorial = await corrigirTutoriais(chamador, p.client_id, itens, { tipo: REF_TIPO, id: p.id }, (i) => temasNovos.has(i.tema_id));
  custo += semTutorial.custo;
  // 02/10: a conferência da cadência (por semana ISO) fica na proposta e na conversa.
  const conferencia = cadencia && faltam.length === 0 ? conferirPlano(semTutorial.itens, cadencia, grade.length ? grade : null) : null;
  const atualizada = await salvarProposta(servico, p, {
    itens: semTutorial.itens,
    status,
    ...(conferencia ? { parametros: { ...p.parametros, conferencia: { ok: conferencia.ok, frase: conferencia.frase, problemas: conferencia.problemas } } } : {}),
  });

  const conversaId = await garantirConversa(servico, atualizada, chamador.userId);
  await registrarMensagens(servico, conversaId, p.client_id, [
    {
      papel: "agente",
      conteudo: `Detalhei ${novos.length} publicação(ões).${faltam.length ? ` Faltam: ${faltam.join(", ")}.` : " Proposta pronta para revisar e gravar."}${conferencia ? ` Conferido: ${conferencia.frase}` : ""}`,
      uso_id: usos[0] ?? null,
      anexos: usos.slice(1).map((id) => ({ uso_id: id })),
    },
  ]);
  const tempos = tempo.tempos();
  console.log("[agente-calendario] detalhar", { proposta_id: p.id, lotes: lotes.length, novos: novos.length, faltam: faltam.length, raciocinio, tempos_ms: tempos });

  if (falha) {
    // Parte ficou salva; a proxima chamada so refaz o que falta. Nunca 200.
    const resposta = respostaDeErro(falha.reason);
    const corpoErro = await resposta.json();
    return json({ ...corpoErro, proposta: atualizada, faltam, custo_usd: custo, saldo_usd: saldo, tempos_ms: tempos }, resposta.status);
  }
  return json({ proposta: atualizada, faltam, conferencia, custo_usd: custo, saldo_usd: saldo, tempos_ms: tempos, parou_pelo_tempo: parouPeloTempo });
}

async function conversar(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const p = await carregarProposta(servico, corpo.proposta_id);
  await exigirAcessoAoCliente(chamador, p.client_id);
  exigirEditavel(p);
  const mensagem = texto(corpo.mensagem, 4000);
  if (!mensagem) throw new ErroHttp(400, "mensagem_vazia", "Escreva o ajuste que você quer na proposta.");

  const uteis = diasUteisDaProposta(p);
  // Frente SPP: o Jev escolhe o método da casa em paralelo com a leitura do contexto (nunca lança).
  const spP = superpoderesPara(servico, { agente: "calendario.conversa", pedido: mensagem });
  const ctx = await montarContexto(servico, p.client_id, p.periodo_inicio, p.periodo_fim, await marcaDaChamada(servico, p.client_id, corpo, p.project_id), { pedido: mensagem });
  const { modelo, raciocinio } = await resolverModelo(corpo.modelo_id ?? p.parametros.modelo, corpo.raciocinio ?? p.parametros.raciocinio);
  const conversaId = await garantirConversa(servico, p, chamador.userId);

  const { data: historico } = await servico
    .from("agente_mensagens")
    .select("papel, conteudo")
    .eq("conversa_id", conversaId)
    .eq("client_id", p.client_id)
    .order("criado_em", { ascending: false })
    .limit(20);
  const anteriores = ((historico ?? []) as Array<{ papel: string; conteudo: string }>)
    .reverse()
    .filter((m) => m.papel === "usuario" || m.papel === "agente")
    .map((m) => ({ papel: m.papel as "usuario" | "agente", conteudo: m.conteudo.slice(0, 4000) }));

  const pedido = `${contextoEmTexto(ctx, { inicio: p.periodo_inicio, fim: p.periodo_fim, parametros: p.parametros })}

PROPOSTA ATUAL (JSON):
${JSON.stringify({ status: p.status, diagnostico: p.diagnostico, temas: p.temas, itens: p.itens })}

PEDIDO DA EQUIPE: ${mensagem}

Aplique o pedido na proposta. Devolva:
- resposta: o que você mudou, em poucas linhas.
- diagnostico: o novo texto só se ele mudou; senão null.
- temas: a lista COMPLETA de temas atualizada só se algum tema mudou (mantenha os ids; tema novo recebe id novo); senão null.
- itens: a lista COMPLETA de itens atualizada só se algum item mudou; senão null.
Datas só de segunda a sexta entre ${p.periodo_inicio} e ${p.periodo_fim}. Formato carrossel, estatico, foto ou video (peça de foto da Mesa Foto, com a direção em foto).`;

  const saida = await chamarTexto({
    clientId: p.client_id,
    tarefa: "conversa",
    agente: AGENTE,
    modeloId: modelo.id,
    timeoutMs: TIMEOUT_CALENDARIO_MS,
    sistema: sistemaDoCalendario(ctx, "mes", "conversa"),
    mensagens: [...anteriores, { papel: "usuario", conteudo: pedido }],
    raciocinio,
    esquemaJson: ESQUEMA_CONVERSA,
    referencia: { tipo: REF_TIPO, id: p.id },
    criadoPor: chamador.userId,
    metodo: await spP,
  });

  const r = (saida.json ?? {}) as Record<string, unknown>;
  const campos: Record<string, unknown> = {};
  const ajustes: string[] = [];
  let custoJev = 0;

  if (typeof r.diagnostico === "string" && r.diagnostico.trim()) campos.diagnostico = r.diagnostico.trim().slice(0, 12000);

  if (Array.isArray(r.temas)) {
    const porId = new Map(p.temas.map((t) => [t.id, t]));
    const usados = new Set<string>();
    let seq = p.temas.length;
    let temas = r.temas.slice(0, 30).map((bruto) => {
      let id = texto((bruto as Record<string, unknown>)?.id, 40);
      if (!id || usados.has(id)) id = `t${++seq}`;
      usados.add(id);
      return normalizarTema(bruto, id, porId.get(id));
    }).filter((t) => t.tema);
    // Tema novo ou com texto mudado ganha nota nova do Jev.
    const mudados = temas.filter((t) => porId.get(t.id)?.tema !== t.tema);
    if (mudados.length) {
      const j = await pontuarTemasComJev(mudados, {
        cliente: ctx.cliente.nome,
        objetivo: p.parametros.objetivo,
        oferta: p.parametros.oferta,
        regiao: p.parametros.regiao,
        diagnostico: (campos.diagnostico as string) ?? p.diagnostico,
      }, { clientId: p.client_id, propostaId: p.id, criadoPor: chamador.userId });
      custoJev += j.custo;
      const notas = new Map(j.temas.map((t) => [t.id, t.jev]));
      temas = temas.map((t) => (notas.has(t.id) ? { ...t, jev: notas.get(t.id) ?? null } : t));
    }
    campos.temas = temas;
  }

  if (Array.isArray(r.itens)) {
    // Item ja gravado em tentativa parcial mantem o task_id pelo tema.
    const tarefaDoTema = new Map(p.itens.filter((i) => i.task_id).map((i) => [i.tema_id, i.task_id]));
    const itens = r.itens.slice(0, 200).map((bruto) => {
      const original = String((bruto as Record<string, unknown>)?.data ?? "");
      const item = normalizarItem(bruto, uteis);
      if (tarefaDoTema.has(item.tema_id)) item.task_id = tarefaDoTema.get(item.tema_id) ?? null;
      // O vínculo com a campanha é da proposta: ajuste na conversa não perde.
      if (typeof p.parametros.campanha_id === "string") item.campanha_id = p.parametros.campanha_id;
      if (original && original !== item.data) ajustes.push(`"${item.tema}" foi de ${original} para ${item.data} (só segunda a sexta dentro do período).`);
      return item;
    }).filter((i) => i.tema);
    campos.itens = manterDoAnterior(itens, p.itens).sort((a, b) => a.data.localeCompare(b.data));
    // Frente AP: só a pauta nova ou mudada passa pela memória editorial (a que não mudou mantém o selo).
    const checagem = await checarEvolucao(campos.itens as Item[], ctx.memoriaEditorial, {
      clientId: p.client_id,
      propostaId: p.id,
      referencia: { tipo: REF_TIPO, id: p.id },
      criadoPor: chamador.userId,
      alvo: (i) => !i.evolucao,
    });
    custoJev += checagem.custo;
    // Pedido livre: o período acompanha as datas dos itens (a data pode ter mudado).
    if (String(p.parametros.origem ?? "") === "pedido_livre" && itens.length) {
      campos.periodo_inicio = (campos.itens as Item[])[0].data;
      campos.periodo_fim = (campos.itens as Item[])[(campos.itens as Item[]).length - 1].data;
    }
  }

  const atualizada = Object.keys(campos).length ? await salvarProposta(servico, p, campos) : p;
  // Frente SPP: a prova confere se o que a resposta diz feito foi mesmo aplicado (só aviso).
  const fechado = await fecharComMetodo(servico, { usoId: saida.usoId, metodo: await spP, resposta: [texto(r.resposta, 4000) || "Ajuste aplicado.", ...ajustes].join("\n"), declarados: undefined, acaoFeita: Object.keys(campos).length > 0 });
  const resposta = fechado.resposta;
  // Revisão 30/09: o anexo "Método:" vai gravado com a mensagem do agente e na resposta (a conversa da proposta mostra).
  await registrarMensagens(servico, conversaId, p.client_id, [
    { papel: "usuario", conteudo: mensagem },
    { papel: "agente", conteudo: resposta, uso_id: saida.usoId, anexos: fechado.anexo ? [fechado.anexo] : undefined },
  ]);
  return json({ proposta: atualizada, resposta, metodo: fechado.anexo, custo_usd: Math.round((saida.custoUsd + custoJev) * 1e6) / 1e6, saldo_usd: saida.saldoUsd, reserva_usada: saida.reservaUsada ?? null });
}

// ------------------------------------------------------------ gravar

async function exigirProjetoDoCliente(servico: SupabaseClient, projectId: string, clientId: string) {
  if (!UUID.test(projectId)) throw new ErroHttp(400, "project_id_invalido", "project_id precisa ser um UUID.");
  const { data, error } = await servico.from("projects").select("id, client_id, deleted_at").eq("id", projectId).maybeSingle();
  if (error) throw new ErroHttp(500, "projeto_indisponivel", "Não foi possível ler o projeto.");
  if (!data || data.deleted_at || data.client_id !== clientId) {
    throw new ErroHttp(404, "projeto_de_outro_cliente", "O projeto não existe ou não é deste cliente.");
  }
}

function exigirEditavel(p: Proposta) {
  if (p.status === "gravada") throw new ErroHttp(409, "proposta_gravada", "Esta proposta já foi gravada na agenda. Crie uma nova proposta para mudar o período.");
  if (p.status === "descartada") throw new ErroHttp(409, "proposta_descartada", "Esta proposta foi descartada.");
}

/** Descricao legivel do item, com todo o conteudo estruturado, cabendo no limite. */
/** Contexto da campanha no texto da tarefa: briefing antes do roteiro e a foto escolhida em cada card. */
export type CampanhaNoItem = { linhas: string[]; fotoDoCard: (temaId: string, ordem: number) => string | null };

export function descricaoDoItem(item: Item, propostaId: string, indice: number, campanha?: CampanhaNoItem | null): string {
  const linhas: string[] = [
    `Tema: ${item.tema}`,
    `Formato: ${item.formato === "video" ? "Vídeo rápido (Estúdio)" : item.formato === "foto" ? `Peça de foto (Mesa Foto, ${item.foto ? item.foto.quantidade : 4} fotos)` : item.formato === "carrossel" ? `Carrossel${item.carrossel_infinito ? " (carrossel infinito)" : ""}` : "Post estático"}`,
    `Tipo: ${item.tipo_conteudo === "extra_sazonal" ? "extra sazonal" : "conteúdo principal"}`,
    `${ROTULO_FASE[item.fase] ?? `Fase ${item.fase}`}`,
    `Pilar: ${item.pilar}`,
    `Público: ${item.publico}`,
    `Objetivo: ${ROTULO_OBJETIVO[item.objetivo] ?? item.objetivo}`,
    `Métrica principal: ${item.metrica_principal}`,
    `Palavra-chave: ${item.palavra_chave}`,
  ];
  if (item.termo_regional) linhas.push(`Termo regional: ${item.termo_regional}`);
  // 17/10: a linha que o raio-x do mês conta (hype, nicho ou concorrente) e a memória editorial guarda com os números.
  if (item.gancho_do_momento) linhas.push(`Gancho do momento: ${item.gancho_do_momento}`);
  const editorial = rotuloEditorial(item.tipo_editorial ?? "", item.framework ?? "");
  if (editorial) linhas.push(`Tipo e framework: ${editorial}`);
  if (item.etapa) linhas.push(`Etapa da campanha: ${item.etapa}`);
  linhas.push("", `Gancho: ${item.gancho}`, "", `Resumo: ${item.resumo}`);
  if (item.instrucao_arte) linhas.push("", `Instrução de arte da equipe: ${item.instrucao_arte}`);
  if (campanha && campanha.linhas.length) linhas.push("", ...campanha.linhas);
  // 02/10: peça de foto leva a direção para a Mesa Foto (assunto, ângulos, cenário, luz, pessoa, quantidade).
  // 24/10: o caminho do vídeo vai junto (o Estúdio abre a peça nele).
  if (item.formato === "video" && item.caminho_video) linhas.push("", `Caminho do vídeo: ${ROTULO_DO_CAMINHO[item.caminho_video]}`);
  if (item.formato === "video" && item.video) linhas.push("", `Estilo de vídeo: ${item.video.estilo}`, `Direção do vídeo: ${item.video.prompt}`, `Narração: ${item.video.narracao}`, `Referências: ${item.video.referencias.join(", ")}`);
  if (item.formato === "foto" && item.foto) linhas.push("", "Direção da foto (Mesa Foto):", ...linhasDaDirecaoDeFoto(item.foto));
  if (item.formato !== "foto" || item.cards.length) linhas.push("", item.formato === "foto" ? "Fotos do post:" : "Roteiro dos cards:");
  for (const c of item.cards) {
    linhas.push(`Card ${c.ordem}${c.funcao ? ` (${c.funcao})` : ""}: ${c.texto}`);
    if (c.ilustracao) linhas.push(`  Ilustração: ${c.ilustracao}`);
    if (c.estilo) linhas.push(`  Estilo: ${c.estilo}`);
    const foto = campanha ? campanha.fotoDoCard(item.tema_id, c.ordem) : null;
    if (foto) linhas.push(`  Foto da campanha: ${foto}`);
  }
  linhas.push("", `CTA: ${item.cta}`, "", `Legenda (copy):\n${item.copy}`, "", `Origem: Mesa do cliente, proposta ${propostaId}, item ${indice + 1}.`);
  const completo = linhas.join("\n").trim();
  if (completo.length <= LIMITE_DESCRICAO) return completo;
  // Sem espaco: a origem fica no fim e o meio e cortado com aviso.
  const origem = `\n\n[Texto cortado para caber na agenda. Completo na proposta ${propostaId}, item ${indice + 1}.]`;
  return completo.slice(0, LIMITE_DESCRICAO - origem.length).trimEnd() + origem;
}

const tituloNormal = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

/**
 * Copia o task_id do resultado do gravar para cada item, pelo indice. Mantem
 * o task_id que o item ja tinha quando esta tentativa nao achou nada.
 */
export function itensComTaskId(itens: Item[], resultado: Array<{ indice: number; task_id: string | null }>): Item[] {
  const porIndice = new Map(resultado.map((r) => [r.indice, r.task_id]));
  return itens.map((item, i) => ({ ...item, task_id: porIndice.get(i) ?? item.task_id ?? null }));
}

/**
 * 24/10: vídeo sem caminho ganha o da divisão escolhida na preparação ou, com o perfil do nicho guardado na
 * proposta, o do nicho (gravar com roteiro ou gerar com IA). Proposta antiga sem nada disso fica como era.
 */
export function marcarCaminhosDosVideos(itens: Item[], parametros: Record<string, unknown>): void {
  const cad = normalizarCadencia(parametros.cadencia);
  const perfilId = (parametros.mistura as { perfil?: unknown } | undefined)?.perfil;
  if (!(cad && cad.videos) && typeof perfilId !== "string") return;
  const sem = itens.filter((i) => i.formato === "video" && !i.caminho_video).sort((a, b) => String(a.data).localeCompare(String(b.data)));
  const caminhos = caminhosDosVideos(sem.length, cad ? cad.videos : null, perfilDaMistura(typeof perfilId === "string" ? perfilId : null));
  sem.forEach((i, k) => (i.caminho_video = caminhos[k]));
}

/** Os Stories planejados guardados na proposta (ou, sem lista, os da cadência sobre os itens gravados). */
export function storiesDaProposta(parametros: Record<string, unknown>, itens: Array<Pick<Item, "data" | "tema" | "tema_id" | "task_id">>): StoryPlanejado[] {
  const lista = Array.isArray(parametros.stories_planejados) ? (parametros.stories_planejados as Array<Record<string, unknown>>) : [];
  const lidos = lista
    .map((x) => ({ tema_id: texto(x && x.tema_id, 12), data: texto(x && x.data, 10), tema: texto(x && x.tema, 180), base: texto(x && x.base, 40) || null }))
    .filter((x) => /^s\d{1,3}$/.test(x.tema_id) && DATA.test(x.data) && x.tema);
  if (lidos.length) return lidos;
  const cad = normalizarCadencia(parametros.cadencia);
  return cad && cad.stories ? storiesDoPlano(itens.filter((i) => !!i.task_id), cad.stories) : [];
}

/**
 * 24/10: os Stories do mês entram na agenda junto com os posts: uma tarefa "Stories: tema" (entrega story) no
 * dia do post que puxa. A peça abre na aba Stories já com o tema (o gerador é o da aba Stories). Idempotente pela
 * chave do story; o que já entrou fica em parametros.stories_gravados.
 */
async function gravarStoriesDoPlano(
  servico: SupabaseClient,
  chamador: Chamador,
  p: Proposta,
  projectId: string,
  itens: Item[],
  dataScope: WriteCtx["dataScope"],
): Promise<{ gravados: Record<string, string>; criados: number; erros: number }> {
  const ja = p.parametros.stories_gravados && typeof p.parametros.stories_gravados === "object" ? { ...(p.parametros.stories_gravados as Record<string, string>) } : {};
  const plano = storiesDaProposta(p.parametros, itens);
  let criados = 0;
  let erros = 0;
  for (const st of plano) {
    if (ja[st.tema_id]) continue;
    const base = st.base ? itens.find((i) => i.tema_id === st.base) || null : null;
    // O story vai junto com o post que puxa: post ainda fora da agenda, story espera.
    if (st.base && (!base || !base.task_id)) continue;
    const data = base ? base.data : st.data;
    const idempotencyKey = `mesa-cal:${p.id}:${st.tema_id}`;
    const correlationId = crypto.randomUUID();
    const ctx: WriteCtx = { keyId: PRINCIPAL_MESA, origin: "mesa:agente-calendario", correlationId, dataScope, resultRefHolder: {} };
    const entrada = {
      client_id: p.client_id,
      project_id: projectId,
      title: tituloDosStories(st.tema),
      description: descricaoDosStories({ tema: st.tema, data }, p.id),
      format: "story" as const,
      due_date: data,
      priority: "medium" as const,
      idempotency_key: idempotencyKey,
    };
    const inicio = Date.now();
    try {
      const r = await createEditorialItem(createEditorialItemSchema.parse(entrada), ctx);
      ja[st.tema_id] = String((r.record as Record<string, unknown>).id);
      if (!r.replayed) criados++;
      await auditLog({
        correlationId, toolName: "aceleriq_create_editorial_item", origin: "mesa:agente-calendario",
        keyId: `${PRINCIPAL_MESA}:${chamador.userId}`, scopes: ["editorial:write"],
        input: { ...entrada, description: "[stories da proposta]", proposta_id: p.id, pedido_por: chamador.userId },
        success: true, statusCode: 200, durationMs: Date.now() - inicio, resultRef: ja[st.tema_id],
      });
    } catch (err) {
      if (err instanceof WriteError && err.code === "conflict") {
        ja[st.tema_id] = await deterministicEditorialTaskId(PRINCIPAL_MESA, idempotencyKey);
      } else {
        erros++;
        registrarFalha("agente-calendario: stories do plano não entraram na agenda", err, { proposta_id: p.id, story: st.tema_id });
      }
    }
  }
  return { gravados: ja, criados, erros };
}

/**
 * gravar { proposta_id, project_id?, tema_ids? }: sem tema_ids grava tudo o que
 * falta; com tema_ids grava só os escolhidos (campanha: "Mandar para a
 * agenda"). A proposta só vira gravada quando todos os itens têm tarefa.
 */
async function gravar(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const p = await carregarProposta(servico, corpo.proposta_id);
  await exigirAcessoAoCliente(chamador, p.client_id);
  if (p.status === "descartada") throw new ErroHttp(409, "proposta_descartada", "Esta proposta foi descartada.");
  if (p.status !== "pronta" && p.status !== "gravada") {
    throw new ErroHttp(409, "proposta_nao_pronta", "Detalhe todos os temas escolhidos antes de gravar na agenda.");
  }
  // Sem projeto na tela nem na proposta: o projeto da marca escolhida (Acerbi ou CME), quando o cliente tem marca.
  const marcaDoGravar = corpo.project_id == null && p.project_id == null ? await marcaDaChamada(servico, p.client_id, corpo, null) : null;
  // 22/10: sem projeto na tela, na proposta nem na marca (cliente de uma marca só), o "Criar e gravar" caía em
  // "project_id precisa ser um UUID". Agora vale o projeto ativo mais recente do cliente, como na Mesa Ads.
  let projectId = String(corpo.project_id ?? p.project_id ?? marcaDoGravar?.project_id ?? "");
  if (!projectId) {
    projectId = (await projetoAtivoDoCliente(servico, p.client_id)) ?? "";
    if (!projectId) throw new ErroHttp(409, "cliente_sem_projeto", "Este cliente não tem projeto ativo. Crie um projeto no cadastro do cliente para gravar na agenda.");
  }
  await exigirProjetoDoCliente(servico, projectId, p.client_id);
  if (p.itens.length === 0) throw new ErroHttp(409, "proposta_sem_itens", "A proposta não tem itens para gravar.");
  const temaIds = Array.isArray(corpo.tema_ids) ? corpo.tema_ids.map((x) => String(x ?? "")).filter(Boolean) : null;
  const r = await gravarItens(servico, chamador, p, projectId, temaIds);
  return json(r.corpo, r.status);
}

/** Grava os itens (todos, ou os de temaIds) na agenda pelo serviço do MCP. */
async function gravarItens(
  servico: SupabaseClient,
  chamador: Chamador,
  p: Proposta,
  projectId: string,
  temaIds: string[] | null,
): Promise<{ status: number; corpo: Record<string, unknown> }> {
  const tempo = relogio();
  const uteis = diasUteisDaProposta(p);
  // 24/10: vídeo sem caminho ganha o seu antes de entrar na agenda (a descrição e o Estúdio leem).
  marcarCaminhosDosVideos(p.itens, p.parametros);
  const alvo = temaIds && temaIds.length ? new Set(temaIds) : null;
  const indices = p.itens.map((_, i) => i).filter((i) => !alvo || alvo.has(p.itens[i].tema_id));
  if (!indices.length) throw new ErroHttp(400, "nenhum_item_escolhido", "Escolha ao menos um conteúdo desta proposta.");

  // Itens que ja existem na agenda do cliente (mesmo titulo na mesma data) nao
  // sao recriados: preserva o que existe. A janela cobre as datas dos itens.
  const datasDosItens = indices.map((i) => normalizarDataUtil(p.itens[i].data, uteis)).sort();
  const deData = datasDosItens[0] < p.periodo_inicio ? datasDosItens[0] : p.periodo_inicio;
  const ateData = datasDosItens[datasDosItens.length - 1] > p.periodo_fim ? datasDosItens[datasDosItens.length - 1] : p.periodo_fim;
  const { data: projetos } = await servico.from("projects").select("id").eq("client_id", p.client_id).is("deleted_at", null).limit(200);
  const projectIds = (projetos ?? []).map((x: { id: string }) => x.id);
  const { data: existentes } = projectIds.length
    ? await servico.from("tasks").select("id, title, due_date")
      .in("project_id", projectIds).is("deleted_at", null)
      .gte("due_date", deData).lte("due_date", ateData).limit(1000)
    : { data: [] as Array<{ id: string; title: string; due_date: string }> };
  const jaNaAgenda = (existentes ?? []) as Array<{ id: string; title: string; due_date: string }>;

  // Contexto de escrita do MCP (WriteCtx): principal fixo do backend, escopo
  // so deste cliente (o acesso de quem chamou ja foi conferido no banco).
  const dataScope = {
    unrestricted: false,
    clientIds: [p.client_id],
    principalUserId: chamador.userId,
    // Sessao Supabase Auth, o mesmo tipo de identidade do caminho OAuth do MCP.
    source: "oauth" as const,
  };

  const taskIds: string[] = [];
  const resultado: Array<{ indice: number; tema: string; data: string; task_id: string | null; situacao: string; erro?: string }> = [];

  // Conteúdo de campanha: o briefing e a foto de cada card entram no texto da tarefa (o Estúdio lê).
  const idDaCampanha = typeof p.parametros.campanha_id === "string" && UUID.test(p.parametros.campanha_id) ? p.parametros.campanha_id : null;
  const campanhaDaProposta = idDaCampanha ? await carregarCampanha(servico, idDaCampanha).catch((e) => (registrarFalha("agente-calendario: carregarCampanha falhou", e), null)) : null;
  const campanhaNoItem = campanhaDaProposta && campanhaDaProposta.client_id === p.client_id
    ? await campanhaNaAgenda(servico, campanhaDaProposta).catch((e) => (registrarFalha("agente-calendario: campanhaNaAgenda falhou", e), null))
    : null;
  tempo.marcar("leituras");

  const gravarUm = async (i: number) => {
    const item = p.itens[i];
    // 02/10: a peça de foto entra na Agenda como "Peça de foto: ..." (a lista de entregas não tem "foto").
    const titulo = item.formato === "foto" ? tituloDaPecaDeFoto(item.tema || `Publicação ${i + 1}`) : (item.tema || `Publicação ${i + 1}`).slice(0, 200);
    // Já está na agenda (gravado antes, inclusive por seleção): não mexe.
    if (item.task_id) {
      resultado.push({ indice: i, tema: titulo, data: item.data, task_id: item.task_id, situacao: "ja_gravado" });
      return;
    }
    const data = normalizarDataUtil(item.data, uteis);
    // Chave pelo tema (estável quando a equipe muda datas e a ordem dos itens).
    const idempotencyKey = `mesa-cal:${p.id}:${item.tema_id || i}`;
    const idPrevisto = await deterministicEditorialTaskId(PRINCIPAL_MESA, idempotencyKey);

    const duplicado = jaNaAgenda.find((t) => t.id !== idPrevisto && t.due_date === data && tituloNormal(t.title) === tituloNormal(titulo));
    if (duplicado) {
      resultado.push({ indice: i, tema: titulo, data, task_id: duplicado.id, situacao: "ja_existia" });
      return;
    }

    const correlationId = crypto.randomUUID();
    const resultRefHolder: { value?: string } = {};
    const ctx: WriteCtx = { keyId: PRINCIPAL_MESA, origin: "mesa:agente-calendario", correlationId, dataScope, resultRefHolder };
    const entrada = {
      client_id: p.client_id,
      project_id: projectId,
      title: titulo,
      description: descricaoDoItem({ ...item, data }, p.id, i, campanhaNoItem),
      format: entregaDoItem(item),
      due_date: data,
      priority: "medium" as const,
      idempotency_key: idempotencyKey,
    };
    const inicio = Date.now();
    try {
      const parsed = createEditorialItemSchema.parse(entrada);
      const r = await createEditorialItem(parsed, ctx);
      const id = String((r.record as Record<string, unknown>).id);
      taskIds.push(id);
      resultado.push({ indice: i, tema: titulo, data, task_id: id, situacao: r.replayed ? "ja_gravado" : "criado" });
      await auditLog({
        correlationId, toolName: "aceleriq_create_editorial_item", origin: "mesa:agente-calendario",
        keyId: `${PRINCIPAL_MESA}:${chamador.userId}`, scopes: ["editorial:write"],
        input: { ...entrada, description: "[item da proposta]", proposta_id: p.id, pedido_por: chamador.userId },
        success: true, statusCode: 200, durationMs: Date.now() - inicio, resultRef: id,
      });
    } catch (err) {
      const conflito = err instanceof WriteError && err.code === "conflict";
      const msg = err instanceof Error ? err.message : String(err);
      if (conflito) {
        // O item ja foi gravado antes e mudou depois na conversa: preserva o
        // que esta na agenda e aponta a tarefa existente.
        taskIds.push(idPrevisto);
        resultado.push({ indice: i, tema: titulo, data, task_id: idPrevisto, situacao: "ja_gravado_com_outro_conteudo" });
      } else {
        resultado.push({ indice: i, tema: titulo, data, task_id: null, situacao: "erro", erro: msg.slice(0, 300) });
      }
      await auditLog({
        correlationId, toolName: "aceleriq_create_editorial_item", origin: "mesa:agente-calendario",
        keyId: `${PRINCIPAL_MESA}:${chamador.userId}`, scopes: ["editorial:write"],
        input: { ...entrada, description: "[item da proposta]", proposta_id: p.id, pedido_por: chamador.userId },
        success: false, statusCode: conflito ? 409 : 500, durationMs: Date.now() - inicio,
        errorCode: conflito ? "conflict" : "handler_error", errorMessage: msg,
      });
    }
  };
  // Em paralelo (cada item tem a sua chave): antes era um de cada vez.
  await emParalelo(indices.length, GRAVACOES_EM_PARALELO, (k) => gravarUm(indices[k]));
  resultado.sort((a, b) => a.indice - b.indice);
  tempo.marcar("agenda");

  const erros = resultado.filter((r) => r.situacao === "erro");
  // Pulados por ja existirem tambem entram: o estudio usa a tarefa existente.
  const todos = [...new Set([...p.task_ids, ...taskIds, ...resultado.map((r) => r.task_id).filter((id): id is string => !!id)])];
  // task_id dentro de cada item: criado, ja gravado ou ja existente; null so
  // quando nada foi criado nem encontrado. O estudio acha o roteiro por aqui.
  const itensComTarefa = itensComTaskId(p.itens, resultado);
  // 02/10: plano com peça de foto tem a mistura decidida (pedido do dono): foto vai para a Mesa Foto e o
  // resto fica no Estúdio, sem o equilíbrio do perfil trocar a mesa de um carrossel pedido.
  if (itensComTarefa.some((i) => i.formato === "foto")) {
    for (const i of itensComTarefa) if (!i.mesa) i.mesa = i.formato === "foto" ? "foto" : "arte";
  }
  // Frente MF: cada item ganha a mesa que o faz, pelo formato do perfil (alternar: o Jev escolhe, o código equilibra).
  const mesasDoPlano = await marcarMesasDoPlano(servico, p.client_id, itensComTarefa.filter((i) => i.formato !== "video"), { referencia: { tipo: REF_TIPO, id: p.id }, criadoPor: chamador.userId })
    .catch((e) => {
      // Frente LR: sem a marcação, todos os itens ficam "arte"; a falha vai para o log.
      console.error("agente-calendario: mesas do plano não marcadas (itens ficam como arte)", { clientId: p.client_id, erro: String((e as Error)?.message ?? e) });
      return { perfil: "artes", custo: 0, fonte: "perfil" as const };
    });

  if (erros.length > 0) {
    // Parcial: guarda o que entrou e continua pronta para nova tentativa
    // (idempotente). Nunca 200.
    const atualizada = await salvarProposta(servico, p, { task_ids: todos, itens: itensComTarefa, project_id: projectId });
    return {
      status: erros.length === indices.length ? 500 : 409,
      corpo: {
        error: "gravacao_parcial",
        mensagem: `${erros.length} de ${indices.length} itens não entraram na agenda. Tente gravar de novo; o que já entrou não duplica.`,
        proposta: atualizada,
        itens: resultado,
      },
    };
  }

  // Gravada só quando todo item tem tarefa; com seleção, o resto espera na proposta.
  const faltamNaAgenda = itensComTarefa.filter((i) => !i.task_id).length;
  const completa = faltamNaAgenda === 0;
  // 24/10: os Stories planejados na preparação entram com os posts que puxam (nunca derrubam a gravação).
  const stories = await gravarStoriesDoPlano(servico, chamador, p, projectId, itensComTarefa, dataScope)
    .catch((e) => (registrarFalha("agente-calendario: stories do plano falharam", e, { proposta_id: p.id }), null));
  const comStories = stories && Object.keys(stories.gravados).length ? { parametros: { ...p.parametros, stories_gravados: stories.gravados } } : {};
  const atualizada = await salvarProposta(servico, p, {
    task_ids: todos,
    itens: itensComTarefa,
    project_id: projectId,
    ...comStories,
    ...(completa ? { status: "gravada", gravada_em: p.gravada_em ?? new Date().toISOString() } : {}),
  });

  if (!completa) {
    // Gravação por seleção: o Estúdio (estudio-arte) e a Agenda do mês acham o
    // roteiro em proposta gravada que contém o task_id. Os itens que entraram
    // agora ganham um espelho gravado; a proposta original segue pronta, com o
    // resto esperando a equipe.
    const entraram = itensComTarefa.filter((it, k) => it.task_id && indices.indexOf(k) >= 0);
    if (entraram.length) {
      const { error: erroEspelho } = await servico.from("calendario_propostas").insert({
        client_id: p.client_id,
        project_id: projectId,
        periodo_inicio: entraram.map((i) => i.data).sort()[0],
        periodo_fim: entraram.map((i) => i.data).sort()[entraram.length - 1],
        parametros: { ...p.parametros, origem: `${String(p.parametros.origem ?? "estrategista")}_gravada`, espelho_de: p.id },
        status: "gravada",
        diagnostico: null,
        temas: [],
        itens: entraram,
        task_ids: entraram.map((i) => i.task_id),
        criado_por: chamador.userId,
        gravada_em: new Date().toISOString(),
      });
      if (erroEspelho) console.error("[agente-calendario] espelho gravado nao criado", { proposta_id: p.id, code: erroEspelho.code });
    }
  }
  if (completa) await registrarMemoriaDaEscolha(servico, p);
  if (completa && typeof p.parametros.campanha_id === "string" && UUID.test(p.parametros.campanha_id)) {
    await servico.from("mesa_campanhas").update({ status: "gravada" }).eq("id", p.parametros.campanha_id).eq("client_id", p.client_id);
  }
  // Cada item com roteiro já chega dirigido no Estúdio (sem custo de IA). Frente MF: item de fotos
  // não ganha direção de arte; ganha o post de fotos reservado, que abre na Mesa Foto.
  const direcoes = await criarDirecoesDoRoteiro(servico, p.client_id, itensComTarefa.filter((i) => i.mesa !== "foto" && i.formato !== "video"), chamador.userId);
  const postsDeFotos = await reservarPostsDoPlano(servico, p.client_id, itensComTarefa, chamador.userId);
  tempo.marcar("direcoes");

  const conversaId = await garantirConversa(servico, atualizada, chamador.userId);
  const criados = resultado.filter((r) => r.situacao === "criado").length;
  await registrarMensagens(servico, conversaId, p.client_id, [
    { papel: "sistema", conteudo: `Gravado na agenda: ${criados} criado(s), ${resultado.length - criados} já existia(m). ${direcoes} com direção de arte pronta no Estúdio.${postsDeFotos ? ` ${postsDeFotos} ${postsDeFotos === 1 ? "post de fotos espera" : "posts de fotos esperam"} as fotos na Mesa Foto.` : ""}${faltamNaAgenda ? ` ${faltamNaAgenda} ainda na proposta.` : ""}` },
  ]);
  const tempos = tempo.tempos();
  console.log("[agente-calendario] gravar", { proposta_id: p.id, itens: indices.length, criados, tempos_ms: tempos });

  return { status: 200, corpo: { proposta: atualizada, itens: resultado, direcoes_prontas: direcoes, posts_de_fotos: postsDeFotos, formato_do_perfil: mesasDoPlano.perfil, faltam_na_agenda: faltamNaAgenda, stories_na_agenda: stories ? Object.keys(stories.gravados).length : 0, tempos_ms: tempos } };
}

/** Memoria do estrategista: o que a equipe escolheu e o que descartou. Uma vez por proposta. */
async function registrarMemoriaDaEscolha(servico: SupabaseClient, p: Proposta) {
  const { data: ja } = await servico
    .from("agente_memoria")
    .select("id")
    .eq("client_id", p.client_id)
    .eq("agente", AGENTE)
    .eq("referencia_id", p.id)
    .limit(1);
  if ((ja ?? []).length > 0) return;
  const periodo = `${p.periodo_inicio} a ${p.periodo_fim}`;
  const escolhidos = p.temas.filter((t) => t.escolhido).map((t) => `${t.tema} (${ROTULO_OBJETIVO[t.objetivo] ?? t.objetivo})`);
  const descartados = p.temas.filter((t) => !t.escolhido).map((t) => t.tema);
  const linhas: Array<Record<string, unknown>> = [];
  if (escolhidos.length) {
    linhas.push({
      client_id: p.client_id, agente: AGENTE, tipo: "preferencia", origem: "aprovacao", referencia_id: p.id,
      texto: `Temas escolhidos pela equipe para ${periodo}: ${escolhidos.join("; ")}.`.slice(0, 4000),
    });
  }
  if (descartados.length) {
    linhas.push({
      client_id: p.client_id, agente: AGENTE, tipo: "aprendizado", origem: "aprovacao", referencia_id: p.id,
      texto: `Temas propostos e descartados pela equipe para ${periodo}: ${descartados.join("; ")}.`.slice(0, 4000),
    });
  }
  if (linhas.length === 0) return;
  const { error } = await servico.from("agente_memoria").insert(linhas);
  if (error) console.error("[agente-calendario] memoria nao gravada", { proposta_id: p.id, code: error.code });
}

// ------------------------------------------------------------ porta

// ------------------------------------------------ direção pronta no estúdio

const FORMATOS_COM_ARTE = new Set(["carousel", "static", "design"]);

/**
 * Cada item gravado com roteiro de cards vira um trabalho do estúdio já
 * dirigido (status dirigido), montado em código a partir do roteiro, sem
 * custo de IA. Quando a equipe abre o item no Estúdio, é só gerar.
 * Item que já tem trabalho não ganha outro.
 */
// aplicarFotosDoPlano e pecasDoPlanoGravado moraram aqui até 25/09; agora são
// de _shared/fotos-do-plano.ts (o Estúdio usa as mesmas no preparar).

async function criarDirecoesDoRoteiro(
  servico: SupabaseClient,
  clientId: string,
  itens: Item[],
  userId: string,
): Promise<number> {
  const comTarefa = itens.filter((i) => i.task_id && Array.isArray(i.cards) && i.cards.length);
  if (!comTarefa.length) return 0;
  const ids = comTarefa.map((i) => i.task_id!) as string[];
  const [{ data: existentes }, { data: tarefas }, marca, modeloImagem] = await Promise.all([
    servico.from("estudio_trabalhos").select("task_id").eq("client_id", clientId).in("task_id", ids),
    servico.from("tasks").select("id, delivery_type, deleted_at").in("id", ids),
    // Marca pelo projeto dos itens (Acerbi ou CME); cliente sem marca: a do cliente, como antes.
    resolverMarca(servico, clientId, { task_id: ids[0] }).then((m) => lerMarcaParaDirecaoDaMarca(servico, clientId, m)),
    modeloPadrao("imagem"),
  ]);
  if (!modeloImagem) return 0;
  const jaTem = new Set(((existentes as { task_id: string }[] | null) ?? []).map((e) => e.task_id));
  const idsCampanha = [...new Set(comTarefa.map((i) => i.campanha_id).filter((x): x is string => !!x && UUID.test(x)))];
  // select * : antes do SQL de 25/09 a campanha vem sem plano_imagens e segue sem foto.
  const { data: campanhasBrutas } = idsCampanha.length
    ? await servico.from("mesa_campanhas").select("*").eq("client_id", clientId).in("id", idsCampanha)
    : { data: [] };
  const campanhas = new Map(((campanhasBrutas as Campanha[] | null) ?? []).map((x) => [x.id, x]));
  // Fotos do plano de imagens de cada campanha (conferidas no acervo do cliente).
  const pecasPorCampanha = new Map(Array.from(campanhas.values()).map((c) => [c.id, pecasDoPlanoGravado(c.plano_imagens)]));
  const idsDasFotos = [...new Set(Array.from(pecasPorCampanha.values()).flatMap((l) => l.map((p) => p.imagem_id)))];
  const fotosDoPlano = new Map((await fotosDoAcervoPorId(servico, clientId, idsDasFotos)).map((f) => [f.id, f]));
  const formato = new Map(((tarefas as { id: string; delivery_type: string; deleted_at: string | null }[] | null) ?? [])
    .filter((t) => !t.deleted_at)
    .map((t) => [t.id, t.delivery_type]));
  const linhas: Record<string, unknown>[] = [];
  for (const item of comTarefa) {
    const tipo = formato.get(item.task_id!);
    if (!tipo || !FORMATOS_COM_ARTE.has(tipo) || jaTem.has(item.task_id!)) continue;
    const campanha = item.campanha_id ? campanhas.get(item.campanha_id) : undefined;
    // A instrução de arte da equipe (ex.: trocar o céu) entra no conceito e,
    // no estático, no estilo da lâmina: o Estúdio já nasce com ela.
    const instrucao = texto(item.instrucao_arte, 600);
    const cardsDoRoteiro = instrucao && tipo !== "carousel"
      ? item.cards.map((c, i) => (i === 0 ? { ...c, estilo: [c.estilo, `Instrução da equipe: ${instrucao}`].filter(Boolean).join("; ") } : c))
      : item.cards;
    const direcao = direcaoDoRoteiro(cardsDoRoteiro, marca, {
      postUnico: tipo !== "carousel",
      carrosselInfinito: !!item.carrossel_infinito,
      conceito: `${instrucao ? `Instrução de arte da equipe: ${instrucao}. ` : ""}${item.tema}. ${item.resumo}${campanha ? ` Campanha "${campanha.nome}": ${String(campanha.identidade?.tema_visual ?? "")}` : ""}`.slice(0, 900),
      levaLogo: (ordem, total) => ordem === 1 || ordem === total,
    });
    if (!direcao.cards.length) continue;
    if (campanha) {
      (direcao as Record<string, unknown>).campanha_id = campanha.id;
      aplicarFotosDoPlano(direcao, item.tema_id, pecasPorCampanha.get(campanha.id) ?? [], fotosDoPlano);
    }
    linhas.push({
      client_id: clientId,
      task_id: item.task_id,
      status: "dirigido",
      direcao,
      modelo_imagem_id: modeloImagem.id,
      qualidade: "media",
      cards: [],
      custo_usd: 0,
      criado_por: userId,
    });
  }
  if (!linhas.length) return 0;
  const { error } = await servico.from("estudio_trabalhos").insert(linhas);
  if (error) {
    console.error("agente-calendario: direcoes nao criadas", { client_id: clientId, erro: error.message });
    return 0;
  }
  return linhas.length;
}

// ---------------------------------------------- completar itens da agenda

const MAX_ITENS_COMPLETAR = 12;

/**
 * completar_itens { client_id, task_ids }: itens que já estão na Agenda (vindos
 * de qualquer lugar) ganham o roteiro completo do estrategista (gancho, copy e
 * cada card) e a direção pronta no Estúdio. O roteiro fica numa proposta
 * gravada com esses task_ids, que é onde o estúdio procura.
 */
async function completarItens(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const clientId = String(corpo.client_id ?? "");
  if (!UUID.test(clientId)) throw new ErroHttp(400, "cliente_invalido", "Cliente inválido.");
  await exigirAcessoAoCliente(chamador, clientId);
  const pedidos = (Array.isArray(corpo.task_ids) ? corpo.task_ids : []).map(String).filter((id) => UUID.test(id));
  if (!pedidos.length) throw new ErroHttp(400, "sem_itens", "Escolha os itens da agenda que o agente deve completar.");
  if (pedidos.length > MAX_ITENS_COMPLETAR) throw new ErroHttp(400, "itens_demais", `Complete até ${MAX_ITENS_COMPLETAR} itens por vez.`);

  const { data: tarefasBrutas } = await servico
    .from("tasks")
    .select("id, title, description, delivery_type, due_date, deleted_at, project_id")
    .in("id", pedidos);
  const tarefas = ((tarefasBrutas as { id: string; title: string; description: string | null; delivery_type: string; due_date: string | null; deleted_at: string | null; project_id: string }[] | null) ?? [])
    .filter((t) => !t.deleted_at && FORMATOS_COM_ARTE.has(t.delivery_type));
  if (!tarefas.length) throw new ErroHttp(409, "sem_itens_de_arte", "Nenhum dos itens escolhidos é carrossel ou post estático.");
  const { data: projetos } = await servico.from("projects").select("id, client_id").in("id", [...new Set(tarefas.map((t) => t.project_id))]);
  const doCliente = new Set(((projetos as { id: string; client_id: string }[] | null) ?? []).filter((p) => p.client_id === clientId).map((p) => p.id));
  const validas = tarefas.filter((t) => doCliente.has(t.project_id));
  if (!validas.length) throw new ErroHttp(403, "itens_de_outro_cliente", "Os itens escolhidos não são deste cliente.");

  const datas = validas.map((t) => t.due_date).filter((d): d is string => !!d && DATA.test(d)).sort();
  const inicio = datas[0] ?? new Date().toISOString().slice(0, 10);
  const fim = datas[datas.length - 1] ?? inicio;
  const uteis = diasUteisDoPeriodo(inicio, fim, await fimDeSemanaDoCliente(servico, clientId));
  const ctx = await montarContexto(servico, clientId, inicio, fim, marcaDaChamada(servico, clientId, corpo));
  const { modelo, raciocinio } = await resolverModelo(corpo.modelo_id, corpo.raciocinio ?? "medium");

  const pedido = `${contextoEmTexto(ctx, { inicio, fim, parametros: {} })}

TAREFA: estes itens JÁ ESTÃO na agenda do cliente. Complete cada um com todos os campos do calendário, mantendo o tema, a data e o formato de cada item (não troque o assunto). O roteiro de cada card precisa estar pronto para o diretor de arte: texto exato de cada card (curto, com hierarquia clara), ilustração concreta e estilo visual no sistema da marca.
${validas.map((t, i) => `- tema_id i${i}: "${t.title}" | formato ${t.delivery_type === "carousel" ? "carrossel" : "estatico"} | data ${t.due_date ?? inicio} | o que já existe: ${(t.description ?? "").replace(/\s+/g, " ").slice(0, 900) || "só o título"}`).join("\n")}
Regras dos itens:
${ORIENTACAO_VIDEO_DA_PAUTA}
- formato: carrossel ou estatico, igual ao do item. Estático tem exatamente 1 card.
- cards: roteiro de cada card em ordem (ordem, funcao como capa, desenvolvimento ou CTA final, texto exato do card, ilustracao, estilo). A história é uma só: a capa abre uma tensão com um gancho forte, cada card avança um passo e prepara o próximo com texto corrido e conectivos, nunca frases soltas; o CTA fecha a história. As ilustracoes formam UMA série pela identidade (paleta, tratamento, luz e sistema gráfico), mas cada card mostra uma imagem NOVA que ilustra o que ele diz (pessoa em ação, objeto ou detalhe, tela real da ferramenta, número ou gráfico, produto, cena ampla), alternando o tipo de imagem; nunca dois cards seguidos com o mesmo sujeito, pessoa protagonista em no máximo 2 cards e nada da capa repetido com outro ângulo; prefira foto real do cliente quando o contexto tiver. Quantidade de cards pelo conteúdo: o mínimo que conta a história, em geral 4 a 6; 7 ou mais só quando o conteúdo pede. Nunca escreva o nome da marca no texto dos cards. Não repita tema, gancho nem imagem de posts recentes.
- carrossel_infinito: true quando o carrossel for uma cena panorâmica contínua (o fundo atravessa os cards e o último se liga ao primeiro) e isso fizer sentido.
- copy: a legenda completa do post. ${REGRA_DA_LEGENDA_NO_PLANO}
- data: exatamente a data do item.
- tipo_conteudo: principal.
- status: planejado.`;

  const s = await chamarTexto({
    clientId,
    tarefa: "calendario",
    agente: AGENTE,
    modeloId: modelo.id,
    timeoutMs: TIMEOUT_CALENDARIO_MS,
    sistema: sistemaDoCalendario(ctx, "mes"),
    metodo: await metodoDaGeracao(servico),
    mensagens: [{ papel: "usuario", conteudo: pedido }],
    raciocinio,
    esquemaJson: ESQUEMA_ITENS,
    criadoPor: chamador.userId,
  });
  const brutos = Array.isArray((s.json as Record<string, unknown>)?.itens) ? (s.json as { itens: unknown[] }).itens : [];
  const itens: Item[] = [];
  validas.forEach((t, i) => {
    const bruto = brutos.find((b) => String((b as Record<string, unknown>)?.tema_id ?? "") === `i${i}`) ?? brutos[i];
    if (!bruto) return;
    const item = normalizarItem(bruto, uteis.length ? uteis : [inicio], t.due_date ?? inicio);
    item.tema_id = `i${i}`;
    item.task_id = t.id;
    item.data = t.due_date ?? item.data;
    item.formato = t.delivery_type === "carousel" ? "carrossel" : "estatico";
    if (!item.tema) item.tema = t.title;
    itens.push(item);
  });
  if (!itens.length) {
    throw new ErroHttp(502, "itens_vazios", "O estrategista não devolveu os itens. Tente de novo.", { uso_id: s.usoId });
  }

  const { data: proposta, error } = await servico
    .from("calendario_propostas")
    .insert({
      client_id: clientId,
      project_id: validas[0].project_id,
      periodo_inicio: inicio,
      periodo_fim: fim,
      parametros: { origem: "completar_itens" },
      status: "gravada",
      diagnostico: null,
      temas: [],
      itens,
      task_ids: itens.map((i) => i.task_id),
      criado_por: chamador.userId,
      gravada_em: new Date().toISOString(),
    })
    .select("*")
    .single();
  if (error) throw new ErroHttp(503, "proposta_nao_gravada", "O roteiro foi escrito, mas não foi gravado. Tente de novo.", { uso_id: s.usoId });

  const direcoes = await criarDirecoesDoRoteiro(servico, clientId, itens, chamador.userId);
  return json({ proposta, itens, direcoes_prontas: direcoes, custo_usd: s.custoUsd, saldo_usd: s.saldoUsd, reserva_usada: s.reservaUsada ?? null });
}

// ------------------------------------------- agente do mês, hypes e campanhas

const MAX_ANEXOS_PEDIDO = 6;
const REF_AGENTE_DO_MES = "agente_do_mes";

/** Hoje no fuso de São Paulo (AAAA-MM-DD). */
function hojeSaoPaulo(): string {
  const agora = new Date(Date.now() - 3 * 3600_000);
  return agora.toISOString().slice(0, 10);
}

/** Segunda-feira da semana de uma data. */
function segundaDaSemana(data: string): string {
  const d = diaDaSemana(data);
  return somarDias(data, d === 0 ? -6 : 1 - d);
}

function mimeDaImagem(b: Uint8Array): string | null {
  if (b.length < 12) return null;
  if (b[0] === 0x89 && b[1] === 0x50) return "image/png";
  if (b[0] === 0xff && b[1] === 0xd8) return "image/jpeg";
  if (b[0] === 0x52 && b[1] === 0x49 && b[8] === 0x57 && b[9] === 0x45) return "image/webp";
  return null;
}

/** Lê a lista com poucas ao mesmo tempo (memória da função); a leitura que falha vira null. Mesma ordem. */
async function lerAosPoucos<T, R>(lista: T[], ler: (x: T, i: number) => Promise<R | null>): Promise<Array<R | null>> {
  const r = await emParalelo(lista.length, IMAGENS_LIDAS_AO_MESMO_TEMPO, (i) => ler(lista[i], i));
  return lista.map((_, i) => {
    const x = r[i];
    return x && x.status === "fulfilled" ? x.value : null;
  });
}

/**
 * Um anexo reduzido para o modelo ler (lado maior 2048, com folga): o próprio
 * arquivo quando já cabe, a cópia leve do painel ou a pedida à copias-leves.
 * Nunca abre aqui o original grande; null quando não deu.
 */
async function anexoParaLeitura(servico: SupabaseClient, caminho: string): Promise<{ bytes: Uint8Array; mime: string } | null> {
  try {
    const r = await reduzidaSemTransformacao(servico, "mesa", caminho, LADO_DO_ANEXO, LADO_DO_ANEXO, {
      folga: FOLGA_DO_ANEXO,
      maxBytes: MAX_BYTES_ORIGINAL,
      pedirCopia: true,
      maxPixels: MAX_PIXELS_ANEXO_NA_FUNCAO,
    });
    // cabe: false traz os bytes do ORIGINAL, grande demais para abrir aqui: não vão ao modelo.
    const mime = r && r.cabe ? mimeDaImagem(r.bytes) : null;
    if (!r || !mime || r.bytes.byteLength > MAX_BYTES_ANEXO) return null;
    return { bytes: r.bytes, mime };
  } catch {
    return null;
  }
}

type AnexosDoPedido = {
  imagens: ImagemEntrada[];
  caminhos: string[];
  ilegiveis: number;
  acimaDoTeto: number;
  /** Quantos anexos ficaram de fora (ilegíveis ou acima do teto). */
  fora: number;
  /** Aviso para a equipe e para o modelo; null quando todos entraram. */
  aviso: string | null;
};

/**
 * Imagens anexadas ao pedido (prints, fotos): a tela sobe no bucket mesa em
 * <cliente>/pedidos/; aqui só entra caminho do próprio cliente. Anti-bug 26/09
 * (AB2): antes o anexo cru de até 12 MB ia inteiro (6 anexos, até 72 MB na
 * memória e acima do teto do provedor). Agora cada um vem reduzido
 * (anexoParaLeitura), poucos ao mesmo tempo, e o total respeita o teto de 24
 * MB de base64 por chamada ao modelo. O que não coube fica de fora com aviso.
 */
async function baixarAnexos(servico: SupabaseClient, clientId: string, bruto: unknown): Promise<AnexosDoPedido> {
  const caminhos = (Array.isArray(bruto) ? bruto : [])
    .map((c) => String(c ?? ""))
    .filter((c) => c.startsWith(`${clientId}/`) && c.indexOf("..") < 0)
    .slice(0, MAX_ANEXOS_PEDIDO);
  const lidos = await lerAosPoucos(caminhos, (c) => anexoParaLeitura(servico, c));
  const noTeto = imagensNoTetoDaChamada(lidos);
  const imagens: ImagemEntrada[] = [];
  const validos: string[] = [];
  for (const i of noTeto.ficam) {
    const img = lidos[i]!;
    imagens.push({ bytes: img.bytes, mime: img.mime, nome: `anexo-${imagens.length + 1}.${img.mime.split("/")[1]}` });
    validos.push(caminhos[i]);
  }
  const fora = noTeto.ilegiveis + noTeto.acimaDoTeto;
  if (fora) console.warn("[agente-calendario] anexos de fora", { client_id: clientId, ilegiveis: noTeto.ilegiveis, acima_do_teto: noTeto.acimaDoTeto });
  return { imagens, caminhos: validos, ilegiveis: noTeto.ilegiveis, acimaDoTeto: noTeto.acimaDoTeto, fora, aviso: avisoDasImagensDeFora(noTeto, "anexo") };
}

/**
 * Anexos que vão depois de outras imagens na mesma mensagem (as fotos da
 * campanha vêm antes): corta do fim pelo teto que sobrou e refaz o aviso.
 */
function anexosDepoisDe(a: AnexosDoPedido, jaNaChamada: number): AnexosDoPedido {
  const noTeto = imagensNoTetoDaChamada(a.imagens, jaNaChamada);
  if (!noTeto.acimaDoTeto) return a;
  const acimaDoTeto = a.acimaDoTeto + noTeto.acimaDoTeto;
  return {
    imagens: noTeto.ficam.map((i) => a.imagens[i]),
    caminhos: noTeto.ficam.map((i) => a.caminhos[i]),
    ilegiveis: a.ilegiveis,
    acimaDoTeto,
    fora: a.ilegiveis + acimaDoTeto,
    aviso: avisoDasImagensDeFora({ ilegiveis: a.ilegiveis, acimaDoTeto }, "anexo"),
  };
}

/** Linha do prompt quando algo ficou de fora: o modelo não responde como se tivesse visto. */
const notaDoSistema = (aviso: string | null) => (aviso ? `\n(Aviso do sistema: ${aviso})\n` : "");

/**
 * Projeto de social do cliente (para gravar sem perguntar), o mais recente.
 * Com marca por projeto (Acerbi e CME): o projeto da marca; sem ele, o mais
 * recente que não é de outra marca.
 */
async function projetoSocialDoCliente(
  servico: SupabaseClient,
  clientId: string,
  marcaDoPedido: MarcaDoCliente | null | Promise<MarcaDoCliente | null> = null,
): Promise<string | null> {
  const marca = await marcaDoPedido;
  if (marca?.project_id) return marca.project_id;
  const { data } = await servico
    .from("projects")
    .select("id")
    .eq("client_id", clientId)
    .eq("project_type", "social_media")
    .is("deleted_at", null)
    .order("created_at", { ascending: false })
    .limit(marca ? 20 : 1);
  const ids = ((data as { id: string }[] | null) ?? []).map((p) => p.id);
  return (await projetosDoClienteNaMarca(servico, clientId, marca, ids))[0] ?? null;
}

/**
 * Marca da chamada (_shared/marca.ts): o projeto da proposta ou do pedido
 * manda; depois o marca_id que a casca das mesas manda. Cliente sem marca:
 * null, e nada muda.
 */
function marcaDaChamada(servico: SupabaseClient, clientId: string, corpo: Record<string, unknown>, projectId?: string | null): Promise<MarcaDoCliente | null> {
  // Mesma chamada lida duas vezes (contexto e projeto do mês): uma leitura só.
  const memo = projectId === undefined ? marcasPorCorpo.get(corpo) : undefined;
  if (memo && memo.clientId === clientId) return memo.marca;
  const marca = resolverMarca(servico, clientId, { project_id: projectId ?? corpo.project_id, marca_id: corpo.marca_id });
  if (projectId === undefined) marcasPorCorpo.set(corpo, { clientId, marca });
  return marca;
}
const marcasPorCorpo = new WeakMap<Record<string, unknown>, { clientId: string; marca: Promise<MarcaDoCliente | null> }>();

async function conversaDoAgenteDoMes(servico: SupabaseClient, clientId: string, userId: string): Promise<string> {
  const { data } = await servico
    .from("agente_conversas")
    .select("id")
    .eq("client_id", clientId)
    .eq("agente", AGENTE)
    .eq("referencia_tipo", REF_AGENTE_DO_MES)
    .is("arquivada_em", null)
    .order("criado_em", { ascending: false })
    .limit(1);
  const existente = ((data as { id: string }[] | null) ?? [])[0]?.id;
  if (existente) return existente;
  const { data: nova, error } = await servico
    .from("agente_conversas")
    .insert({ client_id: clientId, agente: AGENTE, referencia_tipo: REF_AGENTE_DO_MES, criado_por: userId })
    .select("id")
    .single();
  if (error || !nova) throw new ErroHttp(500, "conversa_nao_criada", "Não foi possível abrir a conversa do agente do mês.");
  return nova.id;
}

type Campanha = {
  id: string;
  client_id: string;
  nome: string;
  pedido: string | null;
  objetivo: string | null;
  periodo_inicio: string | null;
  periodo_fim: string | null;
  conceito: string | null;
  identidade: Record<string, unknown>;
  referencias_ids: string[];
  selo_path: string | null;
  proposta_id: string | null;
  status: string;
  custo_usd: number;
  /** Colunas de 25/09 (docs/mesa/migrations/20260925120000_mesa_campanhas_completas.sql); ausentes antes do SQL. */
  briefing?: Record<string, unknown> | null;
  imagens?: unknown;
  plano_imagens?: Record<string, unknown> | null;
};

async function carregarCampanha(servico: SupabaseClient, id: unknown): Promise<Campanha> {
  const cid = String(id ?? "");
  if (!UUID.test(cid)) throw new ErroHttp(400, "campanha_invalida", "Campanha inválida.");
  const { data, error } = await servico.from("mesa_campanhas").select("*").eq("id", cid).maybeSingle();
  if (error) throw new ErroHttp(500, "campanha_indisponivel", "Não foi possível ler a campanha.");
  if (!data) throw new ErroHttp(404, "campanha_inexistente", "Campanha não encontrada.");
  return data as Campanha;
}

/** Soma no custo da campanha sem perder parcela quando duas ações terminam juntas (compara e troca). */
async function somarCustoDaCampanha(servico: SupabaseClient, id: string, clientId: string, valor: number) {
  if (!(valor > 0)) return;
  for (let tentativa = 0; tentativa < 6; tentativa++) {
    const { data } = await servico.from("mesa_campanhas").select("custo_usd").eq("id", id).eq("client_id", clientId).maybeSingle();
    if (!data) return;
    const atual = Number((data as { custo_usd: number | string }).custo_usd) || 0;
    const novo = Math.round((atual + valor) * 1e6) / 1e6;
    const { data: feito } = await servico.from("mesa_campanhas").update({ custo_usd: novo })
      .eq("id", id).eq("client_id", clientId).eq("custo_usd", (data as { custo_usd: number | string }).custo_usd).select("id").maybeSingle();
    if (feito) return;
  }
  console.error("[agente-calendario] custo da campanha nao somado", { campanha_id: id, valor });
}

// ------------------------------- campanha completa: briefing, imagens e plano

const MAX_IMAGENS_CAMPANHA = 12;
const PAPEIS_DA_IMAGEM = ["heroi", "apoio", "ambiente"] as const;
type PapelDaImagem = typeof PAPEIS_DA_IMAGEM[number];
const ROTULO_DO_PAPEL: Record<PapelDaImagem, string> = {
  heroi: "produto herói",
  apoio: "apoio",
  ambiente: "ambiente",
};

type ImagemDaCampanha = { imagem_id: string; papel: PapelDaImagem; nota: string };

type BriefingDaCampanha = {
  produtos: { nome: string; por_que: string; imagem_id?: string; caminho?: string; preco?: string; preco_promocional?: string; link?: string; destaque?: boolean }[];
  oferta: string;
  mensagem_central: string;
  publico: string;
  provas: string[];
  tom: string;
  cta: string;
  /** 21/10/2026: canais escolhidos pela equipe (Feed, Stories, Reels...). Só aparece quando há. */
  canais?: string[];
  /** 21/10/2026: a mistura de formatos da campanha e os stories planejados (só aparecem quando há). */
  formatos?: FormatosDaCampanha;
  stories?: StoryDaCampanha[];
  /** 22/10/2026: vínculo opcional com uma campanha de anúncios (ads_campaigns.campaign_id). */
  ads?: { campaign_id: string; nome: string; vinculado_em: string };
  /** 22/10/2026: o padrão visual da campanha (a referência lida uma vez; _shared/padrao-da-campanha.ts). */
  padrao?: PadraoDaCampanha;
  conducao?: string;
  refazer?: string[];
  versoes?: VersaoDaCampanha[];
  /** 22/10/2026: tom comercial, esquema da ocasião e o que o mercado está fazendo. */
  tom_da_campanha?: string;
  esquema?: string;
  mercado?: MercadoDaCampanha;
  /** 22/10/2026: as fases com as datas (calculadas em código; linha-do-tempo.ts). */
  linha_do_tempo?: LinhaDoTempo;
};

type FormatosDaCampanha = { posts: number; carrosseis: number; stories: number; videos: number };
type StoryDaCampanha = { tema_id: string; data: string; etapa: string; tema: string; gancho: string; telas: string[]; sequencia_id?: string | null };

/** Mistura de formatos (até 8 por formato; a série de feed cabe em 12). Null quando não há nada. */
export function formatosDaCampanha(v: unknown): FormatosDaCampanha | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const n = (x: unknown) => Math.max(0, Math.min(8, Math.round(Number(x) || 0)));
  const f = { posts: n(o.posts), carrosseis: n(o.carrosseis), stories: n(o.stories), videos: n(o.videos) };
  let excesso = f.posts + f.carrosseis + f.videos - 12;
  for (const k of ["posts", "carrosseis", "videos"] as const) {
    if (excesso <= 0) break;
    const tira = Math.min(excesso, f[k]);
    f[k] -= tira;
    excesso -= tira;
  }
  return f.posts + f.carrosseis + f.stories + f.videos ? f : null;
}

/** Stories planejados da campanha (até 8). */
export function storiesDaCampanha(v: unknown): StoryDaCampanha[] {
  return (Array.isArray(v) ? v : [])
    .map((x, i) => {
      const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
      const data = texto(o.data, 10);
      return {
        tema_id: texto(o.tema_id, 40) || `s${i + 1}`,
        data: DATA.test(data) ? data : "",
        etapa: texto(o.etapa, 60),
        tema: texto(o.tema, 200),
        gancho: texto(o.gancho, 300),
        telas: (Array.isArray(o.telas) ? o.telas : []).map((t) => texto(t, 300)).filter(Boolean).slice(0, 10),
        ...(texto(o.sequencia_id, 64) ? { sequencia_id: texto(o.sequencia_id, 64) } : {}),
      };
    })
    .filter((x) => x.tema)
    .slice(0, 8);
}

/** O que só a equipe (ou a criação) põe no briefing: o ajuste e a conversa do agente nunca apagam. */
function extrasDoBriefing(v: unknown): Partial<BriefingDaCampanha> {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const f = formatosDaCampanha(o.formatos);
  const st = storiesDaCampanha(o.stories);
  const ads = (o.ads && typeof o.ads === "object" ? o.ads : null) as Record<string, unknown> | null;
  const campaignId = ads ? texto(ads.campaign_id, 64) : "";
  return {
    ...canaisDoBriefing(o.canais),
    ...(f ? { formatos: f } : {}),
    ...(st.length ? { stories: st } : {}),
    ...(campaignId ? { ads: { campaign_id: campaignId, nome: texto(ads?.nome, 160), vinculado_em: texto(ads?.vinculado_em, 40) } } : {}),
    ...(normalizarPadrao(o.padrao) ? { padrao: normalizarPadrao(o.padrao) as PadraoDaCampanha } : {}),
    // 22/10/2026: a condução (agente da campanha), as peças a refazer e o índice das versões.
    ...(texto(o.conducao, 600) ? { conducao: texto(o.conducao, 600) } : {}),
    ...(Array.isArray(o.refazer) && o.refazer.length ? { refazer: (o.refazer as unknown[]).map((x) => texto(x, 40)).filter(Boolean).slice(0, 40) } : {}),
    ...(versoesDaCampanha(o.versoes).length ? { versoes: versoesDaCampanha(o.versoes) } : {}),
    ...(o.tom_da_campanha ? { tom_da_campanha: tomDaCampanha(o.tom_da_campanha) } : {}),
    ...(trilhaDoBriefing(o.trilha) ? { trilha: trilhaDoBriefing(o.trilha) } : {}),
    ...(texto(o.esquema, 40) ? { esquema: texto(o.esquema, 40) } : {}),
    ...(normalizarMercado(o.mercado) ? { mercado: normalizarMercado(o.mercado) as MercadoDaCampanha } : {}),
    ...(normalizarLinhaDoTempo(o.linha_do_tempo) ? { linha_do_tempo: normalizarLinhaDoTempo(o.linha_do_tempo) as LinhaDoTempo } : {}),
  };
}

/** Os posts comuns que o calendário já tem por dia (a regra de posts por dia do cliente conta com eles). */
function ocupacaoComumPorDia(ctx: Pick<Contexto, "ocupacao">, mais: string[] = []): Record<string, number> {
  const saida: Record<string, number> = {};
  ctx.ocupacao.filter((o) => !o.hype).forEach((o) => { saida[o.data] = (saida[o.data] || 0) + 1; });
  mais.forEach((d) => { saida[d] = (saida[d] || 0) + 1; });
  return saida;
}

/** Quantas peças cabem bem na linha (sem escolha da equipe): de 4 a 8, pelos dias úteis da janela. */
function pecasPadraoDaLinha(linha: LinhaDoTempo): number {
  const uteis = diasUteisDoPeriodo(linha.inicio, linha.fim).length;
  return Math.max(Math.min(4, Math.max(2, uteis)), Math.min(8, Math.ceil(uteis * 0.7)));
}

/**
 * A linha do tempo pedida na criação: data do evento (sem ela, o fim da oferta), "começar N dias antes" (sem,
 * o início escolhido ou o padrão do tipo) e o fim.
 */
export function linhaDaCriacao(corpo: Record<string, unknown>, esquema: string, hoje: string): LinhaDoTempo {
  const evento = typeof corpo.data_evento === "string" && DATA.test(corpo.data_evento) ? corpo.data_evento : null;
  const inicioPedido = typeof corpo.periodo_inicio === "string" && DATA.test(corpo.periodo_inicio) ? corpo.periodo_inicio : null;
  const fimPedido = typeof corpo.periodo_fim === "string" && DATA.test(corpo.periodo_fim) ? corpo.periodo_fim : null;
  const diasAntes = corpo.dias_antes !== undefined && corpo.dias_antes !== null && Number.isFinite(Number(corpo.dias_antes)) ? Number(corpo.dias_antes) : null;
  if (evento) return calcularLinhaDoTempo({ esquema, evento, diasAntes, inicio: inicioPedido, fim: fimPedido, hoje });
  // Sem data do evento: o evento é o fim (o último dia da oferta) e a janela é a escolhida.
  const inicio = inicioPedido || hoje;
  const fim = fimPedido && fimPedido >= inicio ? fimPedido : somarDias(inicio, 21);
  return calcularLinhaDoTempo({ esquema, evento: fim, diasAntes, inicio, fim, hoje });
}

/** Linha do acervo (cliente_imagens) que a campanha usa. */
type FotoDaCampanha = {
  id: string;
  storage_bucket: string;
  storage_path: string;
  nome: string;
  pasta: string | null;
  categoria: string | null;
  tags: string[] | null;
  descricao: string | null;
  origem: string | null;
};

const CAMPOS_FOTO = "id, storage_bucket, storage_path, nome, pasta, categoria, tags, descricao, origem";

export function normalizarBriefing(bruto: unknown): BriefingDaCampanha {
  const o = (bruto && typeof bruto === "object" ? bruto : {}) as Record<string, unknown>;
  const produtos = (Array.isArray(o.produtos) ? o.produtos : [])
    .map((p) => {
      const x = (p && typeof p === "object" ? p : { nome: p }) as Record<string, unknown>;
      // 22/10/2026: o produto da campanha com foto (acervo ou enviada), preço, promoção, link e destaque.
      const imagem = typeof x.imagem_id === "string" && UUID.test(x.imagem_id) ? x.imagem_id : "";
      const caminho = typeof x.caminho === "string" && x.caminho.indexOf("..") < 0 ? x.caminho.slice(0, 300) : "";
      return {
        nome: texto(x.nome, 120),
        por_que: texto(x.por_que, 500),
        ...(imagem ? { imagem_id: imagem } : {}),
        ...(caminho ? { caminho } : {}),
        ...(texto(x.preco, 40) ? { preco: texto(x.preco, 40) } : {}),
        ...(texto(x.preco_promocional, 40) ? { preco_promocional: texto(x.preco_promocional, 40) } : {}),
        ...(texto(x.link, 400).indexOf("https://") === 0 ? { link: texto(x.link, 400) } : {}),
        ...(x.destaque === true ? { destaque: true } : {}),
      };
    })
    .filter((p) => p.nome)
    .slice(0, 8);
  const provas = (Array.isArray(o.provas) ? o.provas : []).map((p) => texto(p, 300)).filter(Boolean).slice(0, 6);
  return {
    produtos,
    oferta: texto(o.oferta, 600),
    mensagem_central: texto(o.mensagem_central, 400),
    publico: texto(o.publico, 600),
    provas,
    tom: texto(o.tom, 300),
    cta: texto(o.cta, 200),
    ...extrasDoBriefing(o),
  };
}

/** Canais da campanha (até 8, sem repetir); vazio não entra no objeto (o briefing antigo segue igual). */
function canaisDoBriefing(v: unknown): { canais?: string[] } {
  const lista: string[] = [];
  for (const c of Array.isArray(v) ? v : []) {
    const t = texto(c, 40);
    if (t && lista.indexOf(t) < 0) lista.push(t);
  }
  return lista.length ? { canais: lista.slice(0, 8) } : {};
}

/** O que a equipe definiu vale sobre o que o estrategista sugeriu (campo vazio não apaga). */
export function juntarBriefing(daIa: BriefingDaCampanha, daEquipe: BriefingDaCampanha): BriefingDaCampanha {
  return {
    produtos: daEquipe.produtos.length ? daEquipe.produtos : daIa.produtos,
    oferta: daEquipe.oferta || daIa.oferta,
    mensagem_central: daEquipe.mensagem_central || daIa.mensagem_central,
    publico: daEquipe.publico || daIa.publico,
    provas: daEquipe.provas.length ? daEquipe.provas : daIa.provas,
    tom: daEquipe.tom || daIa.tom,
    cta: daEquipe.cta || daIa.cta,
    ...canaisDoBriefing(daEquipe.canais && daEquipe.canais.length ? daEquipe.canais : daIa.canais),
    ...(daEquipe.formatos || daIa.formatos ? { formatos: daEquipe.formatos || daIa.formatos } : {}),
    ...(daEquipe.stories && daEquipe.stories.length ? { stories: daEquipe.stories } : daIa.stories && daIa.stories.length ? { stories: daIa.stories } : {}),
  };
}

const briefingVazio = (b: BriefingDaCampanha) =>
  !b.produtos.length && !b.oferta && !b.mensagem_central && !b.publico && !b.provas.length && !b.tom && !b.cta;

/** Imagens da campanha: só UUID, sem repetir, papel conhecido, até 12. */
export function normalizarImagensDaCampanha(bruto: unknown): ImagemDaCampanha[] {
  const vistas = new Set<string>();
  const saida: ImagemDaCampanha[] = [];
  for (const x of Array.isArray(bruto) ? bruto : []) {
    const o = (x && typeof x === "object" ? x : { imagem_id: x }) as Record<string, unknown>;
    const id = String(o.imagem_id ?? o.id ?? "").trim().toLowerCase();
    if (!UUID.test(id) || vistas.has(id)) continue;
    vistas.add(id);
    const papel = (PAPEIS_DA_IMAGEM as readonly string[]).includes(String(o.papel)) ? String(o.papel) as PapelDaImagem : "apoio";
    saida.push({ imagem_id: id, papel, nota: texto(o.nota, 400) });
    if (saida.length >= MAX_IMAGENS_CAMPANHA) break;
  }
  return saida;
}

/**
 * Assinatura do plano: imagens da campanha (id:papel) e conteúdos (tema_id:
 * quantidade de cards). A tela calcula igual (campanhasApi.assinaturaDoPlano)
 * e avisa quando o plano ficou velho.
 */
export function assinaturaDoPlano(imagens: { imagem_id: string; papel?: string }[], itens: { tema_id?: string | null; cards?: unknown[] | null }[]): string {
  const a = imagens.map((i) => `${i.imagem_id}:${i.papel || ""}`).sort().join(",");
  const b = itens.map((i) => `${i.tema_id || ""}:${Array.isArray(i.cards) ? i.cards.length : 0}`).sort().join(",");
  return `${a}|${b}`;
}

/** Referência baixada da internet (Mesa Foto) não é publicável: não entra na campanha. */
const fotoNaoPublicavel = (f: FotoDaCampanha) => (f.tags ?? []).some((t) => t === "nao_publicar" || t === "referencia_web");

/** As linhas do acervo pelos ids, só do cliente e ativas, na ordem pedida. */
async function fotosDoAcervoPorId(servico: SupabaseClient, clientId: string, ids: string[]): Promise<FotoDaCampanha[]> {
  const validos = ids.filter((i) => UUID.test(i)).slice(0, 40);
  if (!validos.length) return [];
  const { data } = await servico.from("cliente_imagens").select(CAMPOS_FOTO).eq("client_id", clientId).eq("ativa", true).in("id", validos);
  const achadas = (data as FotoDaCampanha[] | null) ?? [];
  return validos.map((i) => achadas.find((a) => a.id === i)).filter((a): a is FotoDaCampanha => !!a && !fotoNaoPublicavel(a));
}

/** Imagens gravadas na campanha que ainda existem no acervo, com a linha do acervo junto. */
async function fotosDaCampanha(servico: SupabaseClient, c: Campanha): Promise<{ imagem: ImagemDaCampanha; foto: FotoDaCampanha }[]> {
  const imagens = normalizarImagensDaCampanha(c.imagens);
  if (!imagens.length) return [];
  const fotos = await fotosDoAcervoPorId(servico, c.client_id, imagens.map((i) => i.imagem_id));
  return imagens
    .map((imagem) => ({ imagem, foto: fotos.find((f) => f.id === imagem.imagem_id) }))
    .filter((x): x is { imagem: ImagemDaCampanha; foto: FotoDaCampanha } => !!x.foto);
}

/** Sem imagem escolhida, o plano olha o acervo: fotos reais recentes (sem logo, arte pronta nem referência da internet). */
async function fotosDoAcervoParaOPlano(servico: SupabaseClient, clientId: string, limite = 10, marca: MarcaDoCliente | null = null): Promise<FotoDaCampanha[]> {
  const { data } = await servico
    .from("cliente_imagens")
    .select(CAMPOS_FOTO)
    .eq("client_id", clientId)
    .eq("ativa", true)
    .or("categoria.is.null,categoria.not.in.(logo,arte)")
    .order("atualizado_em", { ascending: false })
    .limit(40);
  const ordem = ["produto", "ambiente", "pessoa", "antes_depois", "detalhe", "equipe", "fachada"];
  return ((data as FotoDaCampanha[] | null) ?? [])
    // Frente MC: só as fotos da marca da campanha (etiqueta marca:<id>; sem etiqueta, só a principal).
    .filter((f) => fotoDaMarca((f as { tags?: string[] | null }).tags ?? null, marca))
    .filter((f) => !fotoNaoPublicavel(f))
    .sort((a, b) => {
      const ia = ordem.indexOf(a.categoria || ""), ib = ordem.indexOf(b.categoria || "");
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    })
    .slice(0, limite);
}

/**
 * Foto reduzida para o modelo ler (lado maior 768). Desde 26/09 sem a
 * transformação do Storage (cota estourada): a miniatura gravada pelo painel
 * ao lado do original, o original quando já cabe ou é pequeno (até 0,7 MP), ou
 * a cópia pedida à copias-leves (_shared/imagem-reduzida.ts, pedirCopia).
 * Anti-bug 26/09 (AB2): saiu a queda que abria o original aqui (até 25 MP,
 * 12 fotos de uma vez passavam dos 2 s de CPU); a foto que não coube fica de
 * fora (null) e quem chamou avisa (avisoDasImagensDeFora).
 */
async function fotoParaLeitura(servico: SupabaseClient, f: FotoDaCampanha, nome: string): Promise<ImagemEntrada | null> {
  try {
    const r = await reduzidaSemTransformacao(servico, f.storage_bucket || "mesa", f.storage_path, LADO_DA_FOTO_LIDA, LADO_DA_FOTO_LIDA, {
      maxBytes: MAX_BYTES_ORIGINAL,
      pedirCopia: true,
      maxPixels: MAX_PIXELS_FOTO_NA_FUNCAO,
    });
    // cabe: false traz os bytes do ORIGINAL, grande demais para abrir aqui: não vão ao modelo.
    const mime = r && r.cabe ? mimeDaImagem(r.bytes) : null;
    if (r && mime && r.bytes.byteLength <= MAX_BYTES_FOTO_LIDA) return { bytes: r.bytes, mime, nome: `${nome}.${mime.split("/")[1]}` };
  } catch {
    // fica de fora
  }
  return null;
}

/** Catálogo das fotos para o prompt: código curto (F1, F2...) em vez do UUID, que o modelo troca. */
function catalogoDasFotos(fotos: { foto: FotoDaCampanha; imagem?: ImagemDaCampanha | null }[]) {
  return fotos.map((x, i) => ({
    foto: `F${i + 1}`,
    nome: texto(x.foto.nome, 120),
    papel_na_campanha: x.imagem ? ROTULO_DO_PAPEL[x.imagem.papel] : "do acervo (não escolhida pela equipe)",
    por_que_a_equipe_escolheu: x.imagem?.nota || null,
    categoria: x.foto.categoria,
    pasta: x.foto.pasta,
    descricao_do_acervo: texto(x.foto.descricao, 300) || null,
  }));
}

const ESQUEMA_BRIEFING = obj({
  produtos: { type: "array", items: obj({ nome: S("string"), por_que: S("string") }) },
  oferta: S("string"),
  mensagem_central: S("string"),
  publico: S("string"),
  provas: { type: "array", items: S("string") },
  tom: S("string"),
  cta: S("string"),
});

const ESQUEMA_PLANO_IMAGENS = obj({
  resumo: S("string"),
  analise: { type: "array", items: obj({ foto: S("string"), o_que_mostra: S("string"), forca: S("string"), serve_para: S("string") }) },
  pecas: {
    type: "array",
    items: obj({
      item: S("integer"),
      ordem: S("integer"),
      candidatas: { type: "array", items: S("string") },
      uso: S("string", { enum: ["fundo", "elemento"] }),
      por_que: S("string"),
    }),
  },
  lacunas: { type: "array", items: S("string") },
});

const REGRAS_DO_PLANO_DE_IMAGENS = `Regras do plano_imagens (fotos reais da campanha, citadas pelo código F1, F2...):
- analise: uma linha por foto que você recebeu: o_que_mostra (o que se vê de verdade, sem inventar), forca (o que ela tem de melhor para vender o produto ou a mensagem) e serve_para (capa, oferta, prova, ambiente, detalhe do produto, bastidor...).
- pecas: uma linha por lâmina que deve usar foto real. item é a posição (1, 2, 3...) do conteúdo na lista de conteúdos; ordem é a ordem do card. candidatas: de 1 a 3 códigos de foto, a melhor primeiro. uso: fundo (a foto é a base da lâmina, fica como está, e o texto vai numa área calma dela) ou elemento (o produto recortado entra na composição desenhada). por_que: em 1 ou 2 frases, por que esta foto nesta lâmina, ligando o produto em foco, a mensagem central e o texto do card.
- O produto herói vai na capa e na lâmina da oferta; foto de ambiente vai nas lâminas de contexto; foto de apoio em prova e detalhe. Siga a nota da equipe sobre cada foto.
- Nunca a mesma foto como fundo em duas lâminas do mesmo conteúdo. Lâmina que a foto não serve fica fora (não force).
- Carrossel contínuo (carrossel_infinito true) é uma cena panorâmica desenhada: ali use no máximo uso elemento, nunca fundo.
- lacunas: as fotos que faltam para a campanha ficar completa (ex.: produto em uso, embalagem de perto, cliente real), em frases curtas. Sem fotos, analise e pecas vazias e diga nas lacunas o que fotografar.`;

type PecaDoPlano = {
  tema_id: string;
  ordem: number;
  imagem_id: string | null;
  candidatas: string[];
  uso: "fundo" | "elemento";
  por_que: string;
  escolha: "estrategista" | "jev";
  confianca: number | null;
  aviso: string | null;
};

type PlanoDeImagens = {
  gerado_em: string;
  assinatura: string;
  fonte: "campanha" | "acervo";
  resumo: string;
  analise: { imagem_id: string; o_que_mostra: string; forca: string; serve_para: string }[];
  pecas: PecaDoPlano[];
  lacunas: string[];
  jev_erro: string | null;
};

/**
 * Plano do modelo em ids reais: código de foto desconhecido sai, item e card
 * precisam existir, uma linha por lâmina, e nunca a mesma foto como fundo em
 * duas lâminas do mesmo conteúdo. Carrossel contínuo não recebe fundo.
 */
export function normalizarPlanoDeImagens(
  bruto: unknown,
  codigos: Map<string, string>,
  itens: { tema_id: string; carrossel_infinito?: boolean; cards: { ordem: number }[] }[],
  base: { assinatura: string; fonte: "campanha" | "acervo" },
): PlanoDeImagens {
  const o = (bruto && typeof bruto === "object" ? bruto : {}) as Record<string, unknown>;
  const idDe = (c: unknown) => codigos.get(String(c ?? "").trim().toUpperCase()) ?? null;
  const analise = (Array.isArray(o.analise) ? o.analise : [])
    .map((a) => {
      const x = (a ?? {}) as Record<string, unknown>;
      return { imagem_id: idDe(x.foto) ?? "", o_que_mostra: texto(x.o_que_mostra, 400), forca: texto(x.forca, 300), serve_para: texto(x.serve_para, 200) };
    })
    .filter((a, i, l) => a.imagem_id && l.findIndex((b) => b.imagem_id === a.imagem_id) === i);
  const vistas = new Set<string>();
  const pecas: PecaDoPlano[] = [];
  for (const p of Array.isArray(o.pecas) ? o.pecas : []) {
    const x = (p ?? {}) as Record<string, unknown>;
    const item = itens[Number(x.item) - 1];
    if (!item) continue;
    const ordem = Number(x.ordem);
    const nCards = Math.max(item.cards.length, 1);
    if (!Number.isInteger(ordem) || ordem < 1 || ordem > nCards) continue;
    const chave = `${item.tema_id}:${ordem}`;
    if (vistas.has(chave)) continue;
    const candidatas = (Array.isArray(x.candidatas) ? x.candidatas : []).map(idDe).filter((id): id is string => !!id)
      .filter((id, i, l) => l.indexOf(id) === i).slice(0, 3);
    if (!candidatas.length) continue;
    vistas.add(chave);
    pecas.push({
      tema_id: item.tema_id,
      ordem,
      imagem_id: candidatas[0],
      candidatas,
      uso: item.carrossel_infinito ? "elemento" : x.uso === "elemento" ? "elemento" : "fundo",
      por_que: texto(x.por_que, 500),
      escolha: "estrategista",
      confianca: null,
      aviso: null,
    });
  }
  return {
    gerado_em: new Date().toISOString(),
    assinatura: base.assinatura,
    fonte: base.fonte,
    resumo: texto(o.resumo, 1200),
    analise,
    pecas: semFundoRepetido(pecas),
    lacunas: (Array.isArray(o.lacunas) ? o.lacunas : []).map((l) => texto(l, 300)).filter(Boolean).slice(0, 8),
    jev_erro: null,
  };
}

/** A mesma foto não vira fundo de duas lâminas do mesmo conteúdo: passa para a próxima candidata livre. */
export function semFundoRepetido(pecas: PecaDoPlano[]): PecaDoPlano[] {
  const usadas = new Map<string, Set<string>>();
  return pecas
    .slice()
    .sort((a, b) => (a.tema_id === b.tema_id ? a.ordem - b.ordem : a.tema_id.localeCompare(b.tema_id)))
    .map((p) => {
      if (p.uso !== "fundo" || !p.imagem_id) return p;
      const doItem = usadas.get(p.tema_id) ?? new Set<string>();
      usadas.set(p.tema_id, doItem);
      if (!doItem.has(p.imagem_id)) {
        doItem.add(p.imagem_id);
        return p;
      }
      const livre = p.candidatas.find((c) => !doItem.has(c)) ?? null;
      if (livre) doItem.add(livre);
      return { ...p, imagem_id: livre, aviso: livre ? p.aviso : "A foto escolhida já é fundo de outra lâmina deste conteúdo; esta lâmina fica sem foto." };
    });
}

/**
 * Onde há mais de uma foto candidata para a lâmina, o Jev escolhe (Choice)
 * entre elas, com "nenhuma" como saída. Regra em código: a escolha do Jev só
 * troca a do estrategista com probabilidade de pelo menos 0,5; "nenhuma" com
 * 0,6 ou mais vira aviso na lâmina (a foto fica, a equipe decide). Falha do
 * Jev não derruba o plano: fica a ordem do estrategista e o código do erro.
 */
async function decidirFotosComJev(
  plano: PlanoDeImagens,
  contexto: {
    campanha: Record<string, unknown>;
    fotos: Map<string, { codigo: string; descricao: string }>;
    itens: Item[];
  },
  cobranca: { clientId: string; campanhaId: string; criadoPor: string },
): Promise<{ plano: PlanoDeImagens; custo: number }> {
  const alvos = plano.pecas.map((p, i) => ({ p, i })).filter(({ p }) => p.candidatas.length >= 2).slice(0, 40);
  if (!alvos.length) return { plano, custo: 0 };
  const laminas: Record<string, unknown>[] = [];
  const questions: Record<string, PerguntaJev> = {};
  alvos.forEach(({ p }, k) => {
    const item = contexto.itens.find((it) => it.tema_id === p.tema_id);
    const card = item?.cards.find((c) => c.ordem === p.ordem);
    laminas.push({
      conteudo: item?.tema ?? "",
      formato: item?.formato ?? "",
      funcao_da_lamina: card?.funcao || (p.ordem === 1 ? "capa" : "conteúdo"),
      texto_da_lamina: card?.texto ?? "",
      ilustracao_prevista: card?.ilustracao ?? "",
      uso_da_foto: p.uso === "fundo" ? "a foto é a base da lâmina e o texto vai por cima numa área calma" : "o produto da foto entra recortado na composição",
    });
    const criteria: Record<string, unknown> = {};
    for (const id of p.candidatas) {
      const f = contexto.fotos.get(id);
      if (f) criteria[f.codigo] = f.descricao;
    }
    criteria.nenhuma = "Nenhuma destas fotos combina com o texto e a função desta lâmina; melhor sem foto real.";
    if (Object.keys(criteria).length < 3) return;
    questions[`foto_${k}`] = {
      type: "choice",
      instructions: `Qual foto real do cliente serve melhor para a lâmina \`laminas[${k}]\` desta campanha, pensando no produto em foco, na mensagem central (\`campanha.briefing\`) e no texto e na função da lâmina?`,
      criteria,
    };
  });
  if (!Object.keys(questions).length) return { plano, custo: 0 };
  const idDoCodigo = new Map(Array.from(contexto.fotos.entries()).map(([id, f]) => [f.codigo, id]));
  try {
    const r = await jevPerguntar({ state: { campanha: contexto.campanha, laminas }, questions });
    const cobrado = await cobrarJev(r, {
      clientId: cobranca.clientId,
      tarefa: "calendario",
      referencia: { tipo: "mesa_campanha", id: cobranca.campanhaId },
      criadoPor: cobranca.criadoPor,
    });
    const pecas = plano.pecas.slice();
    alvos.forEach(({ p, i }, k) => {
      const resposta = r.answers[`foto_${k}`];
      if (!resposta || typeof resposta.choice !== "string") return;
      const prob = resposta.probabilities ?? {};
      const escolhida = resposta.choice;
      const pEscolhida = Number(prob[escolhida] ?? resposta.confidence ?? 0);
      if (escolhida === "nenhuma") {
        if (pEscolhida >= 0.6) pecas[i] = { ...p, confianca: Math.round(pEscolhida * 100) / 100, aviso: "O Jev acha que nenhuma das fotos serve bem a esta lâmina. Confira antes de gerar." };
        return;
      }
      const id = idDoCodigo.get(escolhida);
      if (!id || p.candidatas.indexOf(id) < 0) return;
      if (id !== p.imagem_id && pEscolhida >= 0.5) {
        pecas[i] = { ...p, imagem_id: id, escolha: "jev", confianca: Math.round(pEscolhida * 100) / 100 };
      } else {
        pecas[i] = { ...p, confianca: Math.round(Number(prob[p.imagem_id ?? ""] ?? pEscolhida) * 100) / 100 };
      }
    });
    return { plano: { ...plano, pecas: semFundoRepetido(pecas), jev_erro: null }, custo: cobrado?.custoUsd ?? 0 };
  } catch (err) {
    const codigo = err instanceof JevErro ? err.codigo : "jev_falhou";
    console.error("[agente-calendario] jev do plano de imagens falhou", { codigo });
    return { plano: { ...plano, jev_erro: codigo }, custo: 0 };
  }
}

/** Descrição curta da foto para o Jev: a análise do estrategista, o papel e a nota da equipe. */
function descricoesDasFotos(
  plano: PlanoDeImagens,
  fotos: { foto: FotoDaCampanha; imagem?: ImagemDaCampanha | null }[],
): Map<string, { codigo: string; descricao: string }> {
  const mapa = new Map<string, { codigo: string; descricao: string }>();
  fotos.forEach((x, i) => {
    const a = plano.analise.find((y) => y.imagem_id === x.foto.id);
    const partes = [
      a?.o_que_mostra || x.foto.descricao || x.foto.nome,
      a?.forca ? `Força: ${a.forca}` : "",
      x.imagem ? `Papel na campanha: ${ROTULO_DO_PAPEL[x.imagem.papel]}` : "",
      x.imagem?.nota ? `Nota da equipe: ${x.imagem.nota}` : "",
    ].filter(Boolean);
    mapa.set(x.foto.id, { codigo: `F${i + 1}`, descricao: texto(partes.join(". "), 600) });
  });
  return mapa;
}

/**
 * O que a campanha leva para a tarefa da agenda: o briefing antes do roteiro
 * e, em cada card, a foto escolhida no plano (nome, id do acervo, uso e por
 * quê). O diretor de arte do Estúdio lê este texto (roteiro_e_contexto).
 */
async function campanhaNaAgenda(servico: SupabaseClient, c: Campanha): Promise<CampanhaNoItem> {
  const b = normalizarBriefing(c.briefing);
  const linhas: string[] = [`Campanha: ${c.nome}`];
  if (c.objetivo) linhas.push(`Objetivo da campanha: ${c.objetivo}`);
  if (b.produtos.length) linhas.push(`Produto(s) em foco: ${b.produtos.map((p) => (p.por_que ? `${p.nome} (${p.por_que})` : p.nome)).join("; ")}`);
  if (b.oferta) linhas.push(`Oferta: ${b.oferta}`);
  if (b.mensagem_central) linhas.push(`Mensagem central: ${b.mensagem_central}`);
  if (b.publico) linhas.push(`Público da campanha: ${b.publico}`);
  if (b.provas.length) linhas.push(`Provas: ${b.provas.join("; ")}`);
  if (b.tom) linhas.push(`Tom: ${b.tom}`);
  if (b.cta) linhas.push(`CTA da campanha: ${b.cta}`);
  const pecas = pecasDoPlanoGravado(c.plano_imagens);
  const fotos = await fotosDoAcervoPorId(servico, c.client_id, [...new Set(pecas.map((p) => p.imagem_id))]);
  const nomes = new Map(fotos.map((f) => [f.id, f.nome]));
  const porCard = new Map<string, string>();
  for (const p of pecas) {
    const nome = nomes.get(p.imagem_id);
    if (!nome) continue;
    porCard.set(`${p.tema_id}:${p.ordem}`, texto(`${nome} (acervo ${p.imagem_id}; ${p.uso === "fundo" ? "foto de fundo, usada como está" : "produto recortado como elemento"}). Por quê: ${p.por_que}`, 600));
  }
  return { linhas, fotoDoCard: (temaId, ordem) => porCard.get(`${temaId}:${ordem}`) ?? null };
}

/** Erro de coluna que ainda não existe (SQL de 25/09 não aplicado). */
const faltaColunaNova = (e: { code?: string; message?: string } | null | undefined) =>
  !!e && (e.code === "42703" || e.code === "PGRST204" || /briefing|plano_imagens|imagens/.test(String(e.message ?? "")));

const resumoDaCampanha = (c: Campanha, fotos: { imagem: ImagemDaCampanha; foto: FotoDaCampanha }[] = []) => {
  const briefing = normalizarBriefing(c.briefing);
  return {
    nome: c.nome,
    objetivo: c.objetivo,
    conceito: c.conceito,
    identidade: c.identidade,
    periodo: { inicio: c.periodo_inicio, fim: c.periodo_fim },
    briefing: briefingVazio(briefing) ? null : briefing,
    imagens_da_campanha: fotos.length
      ? fotos.map((x) => ({
        nome: texto(x.foto.nome, 120),
        papel: ROTULO_DO_PAPEL[x.imagem.papel],
        por_que: x.imagem.nota || null,
        descricao: texto(x.foto.descricao, 240) || null,
      }))
      : null,
  };
};

const REGRAS_DOS_ITENS = `Regras dos itens:
${ORIENTACAO_VIDEO_DA_PAUTA}
- formato: carrossel, estatico, foto ou video (peça de foto real feita na Mesa Foto: produto, pessoa ou ambiente, sem arte; preencha foto com a direção concreta e use os cards para descrever cada foto, uma por card). Fora do formato foto, foto é null. Estático tem exatamente 1 card.
- cards: roteiro de cada card em ordem (ordem, funcao como capa, desenvolvimento ou CTA final, texto exato do card, ilustracao, estilo). A história é uma só: a capa abre uma tensão com um gancho forte, cada card avança um passo e prepara o próximo com texto corrido e conectivos, nunca frases soltas; o CTA fecha a história. As ilustracoes formam UMA série pela identidade (paleta, tratamento, luz e sistema gráfico), mas cada card mostra uma imagem NOVA que ilustra o que ele diz (pessoa em ação, objeto ou detalhe, tela real da ferramenta, número ou gráfico, produto, cena ampla), alternando o tipo de imagem; nunca dois cards seguidos com o mesmo sujeito, pessoa protagonista em no máximo 2 cards e nada da capa repetido com outro ângulo; prefira foto real do cliente quando o contexto tiver. Entre itens diferentes do plano, a ilustracao e o estilo mudam (cenário, roupa, luz, tipo de peça), com a cor da marca só como acento. Quantidade de cards pelo conteúdo: o mínimo que conta a história, em geral 4 a 6. Nunca escreva o nome da marca no texto dos cards.
- carrossel_infinito: true quando o carrossel for uma cena panorâmica contínua e isso fizer sentido.
- copy: a legenda completa do post. O texto longo (explicação, detalhes, lista) mora aqui, nunca nas lâminas. ${REGRA_DA_LEGENDA_NO_PLANO}
- Menos texto nas lâminas: capa só com o gancho curto (até ${PALAVRAS_DA_CAPA} palavras); cada lâmina seguinte com UMA ideia, título curto (até ${PALAVRAS_DO_TITULO} palavras) na 1ª linha e apoio curto (até ${PALAVRAS_DO_APOIO} palavras) na 2ª, em sequência passo a passo até o CTA; linguagem clara para o cliente final, sem jargão. Confira cada lâmina antes de responder e reescreva agora a que passar.
- tipo_conteudo: principal (ou extra_sazonal para data comemorativa).
- status: planejado.
- tipo_editorial e framework: um de cada, pela base de técnica; a funcao de cada card nomeia o passo do framework.
- ${REGRA_DO_CARROSSEL}
- ${REGRA_DO_ESTATICO}
${REGRAS_DE_CONTEUDO_DO_MES}
${ORIENTACAO_VIDEO_DA_PAUTA}`;

const ESQUEMA_PEDIDO = {
  nome: "pedido_do_mes",
  schema: esquemaComAprendizado(obj({
    resposta: S("string"),
    itens: { type: "array", items: ESQUEMA_ITEM },
  })),
};

type PecaDoLote = { data: string; formato: Formato; tema: string; foto: DirecaoDeFoto | null; video?: DirecaoDeVideoDaPauta | null };

/** As linhas do lote do "Criar conteúdos" (corpo.pecas): data, formato, tema e a direção da foto. */
export function lerPecasDoLote(bruto: unknown): PecaDoLote[] {
  const saida: PecaDoLote[] = [];
  for (const b of (Array.isArray(bruto) ? bruto : []).slice(0, 12)) {
    const o = (b ?? {}) as Record<string, unknown>;
    const data = texto(o.data, 10);
    const formato = formatoDoMes(o.formato);
    if (!DATA.test(data) || !formato) continue;
    const tema = texto(o.tema, 200);
    saida.push({ data, formato, tema, ...(formato === "video" ? { video: normalizarVideoDaPauta(o.video) } : {}), foto: formato === "foto" ? normalizarDirecaoDeFoto(o.foto, { tema }) : null });
  }
  return saida.sort((a, b) => a.data.localeCompare(b.data));
}

/**
 * Cada item do lote fica na data e no formato da sua linha (na ordem das
 * datas); a peça de foto leva a direção da linha (ou a do modelo, se a da
 * linha estiver incompleta) e sempre sai concreta.
 */
export function aplicarPecasDoLote(itens: Item[], pecas: PecaDoLote[], uteis: string[]): Item[] {
  const ordenados = itens.slice().sort((a, b) => a.data.localeCompare(b.data));
  return ordenados.map((item, k) => {
    const peca = pecas[k];
    if (!peca) return item;
    let novo: Item = { ...item, data: normalizarDataUtil(peca.data, uteis) };
    if (novo.formato !== peca.formato) novo = itemNoFormato(novo, peca.formato);
    if (peca.formato === "video") { novo.video = peca.video || novo.video || normalizarVideoDaPauta(null); novo.mesa = "video"; }
    if (peca.formato === "foto") {
      const daLinha = peca.foto;
      const doModelo = novo.foto ?? null;
      const melhor = daLinha && faltasDaDirecao(daLinha).length <= faltasDaDirecao(doModelo).length ? daLinha : doModelo ?? daLinha;
      novo.foto = direcaoDeFotoCompleta(normalizarDirecaoDeFoto(melhor, { tema: novo.tema }), novo.tema);
      novo.mesa = "foto";
      novo.titulo = novo.tema;
    }
    return novo;
  });
}

/**
 * pedido_livre { client_id, mensagem, anexos?, data_inicio?, campanha_id?, pecas? }:
 * o agente do mês. A equipe pede em linguagem livre ("prepare três conteúdos
 * para a campanha X", "a agenda de hoje", "arte de depoimentos com estes
 * prints do Google") e o estrategista devolve os itens prontos numa proposta
 * pronta para gravar (gravar / conversar continuam iguais).
 */
/** O hype que originou o pedido ("Usar a pauta"): o gancho exato, como a tela grava e lê. */
export function ganchoDoHypeDoPedido(bruto: unknown): string | null {
  if (!bruto || typeof bruto !== "object") return null;
  const h = bruto as Record<string, unknown>;
  const titulo = texto(h.titulo, 160);
  if (titulo.length < 3) return null;
  return `${h.tipo === "nicho" ? "Nicho" : "Hype"}: ${titulo}`;
}

async function pedidoLivre(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const clientId = String(corpo.client_id ?? "");
  await exigirAcessoAoCliente(chamador, clientId);
  // 60 mil caracteres: o refazer e o criar do agente do Mês mandam 12 linhas com a referência de cada uma.
  const mensagem = texto(corpo.mensagem, 60_000);
  if (!mensagem) throw new ErroHttp(400, "mensagem_vazia", "Escreva o que você quer que o agente prepare.");
  // Frente AM (28/09): "mude/troque/corrija esse conteúdo" digitado no modo Criar vinha para cá e virava
  // pauta nova (Mirante Luz, 15 pautas criadas e nenhuma peça mudada). Só a mensagem que a equipe digitou
  // passa por aqui (rotear: true); o refazer e o criar em lotes do próprio agente não.
  if (corpo.rotear === true) {
    const rota = await rotaDoPedidoLivre(servico, chamador, clientId, mensagem);
    if (rota.mudar) {
      const r = await planejarMes(servico, chamador, { ...corpo, acao: "planejar_mes", mes: mesDoPedido(corpo.mes) || hojeSaoPaulo().slice(0, 7), roteado: true });
      const dados = (await r.json()) as Record<string, unknown>;
      return json({ ...dados, roteado_para: "planejar_mes", rota });
    }
  }
  const arquivosDoPedido = normalizarArquivos(corpo.arquivos);
  if (corpo.data_fim !== undefined && (typeof corpo.data_inicio !== "string" || !DATA.test(corpo.data_inicio))) throw new ErroHttp(400, "periodo_do_pedido_invalido", "Informe o início do período escolhido.");
  const inicio = typeof corpo.data_inicio === "string" && DATA.test(corpo.data_inicio) ? corpo.data_inicio : hojeSaoPaulo();
  let periodoDoPedido: { fim: string; uteis: string[] };
  try { periodoDoPedido = janelaDoPedidoComLimite(inicio, mensagem, corpo.data_fim, corpo.mes, await fimDeSemanaDoCliente(servico, clientId)); }
  catch (e) {
    if (e instanceof ErroDoPeriodoDoPedido) throw new ErroHttp(400, e.codigo, e.message);
    throw e;
  }
  const { fim, uteis } = periodoDoPedido;

  const campanha = corpo.campanha_id ? await carregarCampanha(servico, corpo.campanha_id) : null;
  if (campanha && campanha.client_id !== clientId) throw new ErroHttp(403, "campanha_de_outro_cliente", "A campanha não é deste cliente.");
  const escolhaDoPedido = lerEscolhaEditorial(corpo);
  // 24/10: os formatos escolhidos no Novo calendário (Stories e os dois caminhos do vídeo) mandam sobre o nicho.
  // O lote do "Criar conteúdos" já vem com o formato de cada linha e não passa por aqui.
  const formatosEscolhidos = lerPecasDoLote(corpo.pecas).length ? [] : normalizarEscolha(corpo.formatos);
  const misturaDoPedidoP = formatosEscolhidos.length ? misturaDoCliente(servico, clientId, { referencia: { tipo: REF_AGENTE_DO_MES, id: clientId }, criadoPor: chamador.userId }) : null;

  const [ctx, anexos, projectId, conversaId, fotosDaCamp] = await Promise.all([
    montarContexto(servico, clientId, inicio, fim, marcaDaChamada(servico, clientId, corpo), { pedido: mensagem }),
    baixarAnexos(servico, clientId, corpo.anexos),
    projetoSocialDoCliente(servico, clientId, marcaDaChamada(servico, clientId, corpo)),
    conversaDoAgenteDoMes(servico, clientId, chamador.userId),
    campanha ? fotosDaCampanha(servico, campanha) : Promise.resolve([]),
  ]);
  // 23/10 (COPY-V): o pedido livre escreve conteúdo: "Modelo da copy" quando houver.
  const { modelo, raciocinio } = await modeloDaEscrita(servico, clientId, corpo, { modelo: corpo.modelo_id, raciocinio: corpo.raciocinio ?? "medium" });

  const [{ data: historico }, regras] = await Promise.all([
    servico
      .from("agente_mensagens")
      .select("papel, conteudo, anexos")
      .eq("conversa_id", conversaId)
      .order("criado_em", { ascending: false })
      .limit(12),
    // Frente AG1: as regras que o dono já ensinou valem também para os conteúdos novos.
    lerRegrasDoDono(servico, clientId, { areas: ["calendario", "campanha", "copy"], marcaId: corpo.marca_id }),
  ]);
  // Com o estado dos cartões e os registros do painel (o agente sabe o que já foi gravado ou desfeito).
  const anteriores = historicoParaOModelo(((historico ?? []) as Array<{ papel: string; conteudo: string; anexos: unknown }>).slice().reverse(), { max: 10, maxChars: 2000 });

  const pedido = `${contextoEmTexto(ctx, { inicio, fim, parametros: {} })}
${blocoDasRegras(regras)}
${campanha ? `\nCAMPANHA DESTES CONTEÚDOS (siga o conceito, a identidade e o briefing: produto em foco, oferta, mensagem central, público, provas e tom; quando a campanha tiver imagens, a ilustracao da lâmina que usa uma delas começa com "Foto real: <nome da imagem>"):\n${JSON.stringify(resumoDaCampanha(campanha, fotosDaCamp))}\n` : ""}
PEDIDO DA EQUIPE: ${mensagem}
${formatosEscolhidos.length ? `${blocoDaEscolha(formatosEscolhidos)}\n` : ""}${blocoDosArquivos(arquivosDoPedido.lidos)}${escolhaVazia(escolhaDoPedido) ? "" : `\n${blocoDaEscolhaEditorial(escolhaDoPedido)}\n`}${anexos.imagens.length ? `\nA equipe anexou ${anexos.imagens.length} imagem(ns) (prints, fotos ou referências). Use o conteúdo delas com fidelidade: depoimento ou avaliação vira texto transcrito exatamente como está (com o nome ou a inicial do autor quando aparecer), sem inventar nem melhorar a fala; foto do cliente vira indicação de uso da foto real na ilustracao.` : ""}${notaDoSistema(anexos.aviso)}

TAREFA: faça exatamente o que o pedido diz.
- Quantidade: a pedida (se não disser, 1 conteúdo).
- Datas: se o pedido disser uma data ou "hoje", use essa data (hoje é ${inicio}); senão, os próximos dias úteis livres a partir de ${inicio}. Só segunda a sexta.
- resposta: em 1 a 3 frases, o que você preparou e por quê.
${REGRA_DO_APRENDIZADO_NO_PROMPT}
${REGRAS_DOS_ITENS}`;

  const s = await chamarTexto({
    clientId,
    tarefa: "calendario",
    agente: AGENTE,
    modeloId: modelo.id,
    timeoutMs: TIMEOUT_CALENDARIO_MS,
    sistema: sistemaDoCalendario(ctx, "mes"),
    metodo: await metodoDaGeracao(servico),
    mensagens: [...anteriores, { papel: "usuario", conteudo: pedido, imagens: anexos.imagens.length ? anexos.imagens : undefined }],
    raciocinio,
    esquemaJson: ESQUEMA_PEDIDO,
    referencia: { tipo: REF_AGENTE_DO_MES, id: conversaId },
    criadoPor: chamador.userId,
  });
  const r = (s.json ?? {}) as Record<string, unknown>;
  const itens = (Array.isArray(r.itens) ? r.itens : []).slice(0, 12).map((bruto, i) => {
    const item = normalizarItem(bruto, uteis);
    item.tema_id = `p${i + 1}`;
    if (campanha) (item as Item & { campanha_id?: string }).campanha_id = campanha.id;
    return item;
  }).filter((i) => i.tema);
  // 17/10 (dono: "quando adiciona na agenda os gerados pelo hype, ele some dali e marca com o foguinho"): o pedido
  // que veio de um hype grava o gancho exato em cada conteúdo (a tela casa pelo título, não pelo que o modelo escreveu).
  const ganchoDoPedido = ganchoDoHypeDoPedido(corpo.hype);
  if (ganchoDoPedido) for (const item of itens) item.gancho_do_momento = ganchoDoPedido;
  if (!itens.length) {
    const semProposta = await concluirPeriodoSemItens({
      periodo: corpo.data_fim !== undefined ? { inicio, fim } : null,
      itensDoModelo: r.itens, respostaDoModelo: r.resposta, mensagem, conversaId, projectId, uso: s,
      anexosDoUsuario: [
        ...anexos.caminhos.map((c) => ({ caminho: c })),
        ...(arquivosDoPedido.lidos.length || arquivosDoPedido.nao_lidos.length ? [resumoDosArquivos(arquivosDoPedido.lidos, arquivosDoPedido.nao_lidos, null)] : []),
      ],
    }, (mensagens) => registrarMensagens(servico, conversaId, clientId, mensagens, true));
    if (semProposta) return json(semProposta);
    throw new ErroHttp(502, "pedido_sem_itens", "O agente não devolveu nenhum conteúdo. Tente descrever de novo.", { uso_id: s.usoId });
  }
  itens.sort((a, b) => a.data.localeCompare(b.data));
  // 17/10 (dono: "de vez em quando ele posta 50 artes tudo no mesmo dia; o hype pode até ficar no mesmo dia, em
  // horário diferente; nunca jogar para dezembro"): a data que o pedido citou fica; o resto vai para o próximo
  // espaço livre do período, sem passar do limite do cliente; hype nunca passa de 3 semanas a partir de hoje.
  // O lote do "Criar conteúdos" já vem com uma vaga por dia (cadência) e não passa por aqui.
  const avisosDaAgenda: string[] = [];
  if (!lerPecasDoLote(corpo.pecas).length) {
    const citadas = datasCitadas(mensagem, hojeSaoPaulo());
    const encaixe = encaixarNaAgenda(
      itens.map((i) => ({ data: i.data, hype: ehHype(i.gancho_do_momento), fixa: citadas.has(i.data) })),
      ctx.ocupacao,
      { hoje: hojeSaoPaulo(), inicio: uteis[0], fim: uteis[uteis.length - 1], regra: ctx.regraDoDia },
    );
    encaixe.forEach((e, k) => {
      itens[k].data = e.data;
      if (e.aviso) avisosDaAgenda.push(e.aviso);
    });
    itens.sort((a, b) => a.data.localeCompare(b.data));
  }
  // 02/10: lote do "Criar conteúdos" do agente do Mês: data, formato e direção da foto de cada linha valem
  // exatamente (o modelo escreve o conteúdo; a cadência conferida não muda no caminho).
  const pecasDoLote = lerPecasDoLote(corpo.pecas);
  if (pecasDoLote.length) itens.splice(0, itens.length, ...aplicarPecasDoLote(itens, pecasDoLote, uteis));
  // 24/10: com formatos escolhidos, cada item fica num formato escolhido (o código confere a mistura, o nicho dá o
  // peso), cada vídeo nasce com o caminho (gravar ou IA) e os Stories do dia são planejados nos dias dos posts.
  let cadenciaDoPedido: CadenciaDoMes | null = null;
  let storiesPlanejados: StoryPlanejado[] = [];
  let misturaDoPedido: Awaited<ReturnType<typeof misturaDoCliente>> | null = null;
  if (misturaDoPedidoP) {
    misturaDoPedido = await misturaDoPedidoP;
    const semanas = Math.max(1, semanasDoPeriodo(itens[0].data, itens[itens.length - 1].data));
    const porSemana = Math.max(1, Math.min(5, Math.round(itens.length / semanas)));
    cadenciaDoPedido = cadenciaComEscolha({ por_semana: porSemana, mix: null, dias: [], fonte: "preparacao" }, misturaDoPedido.perfil, formatosEscolhidos, misturaDoPedido.formatoDoPerfil);
    const alvo = formatosNaEscolha(itens.map((i) => i.formato), cadenciaDoPedido.mix);
    alvo.forEach((f, k) => {
      if (itens[k].formato !== f) itens[k] = itemNoFormato(itens[k], f);
    });
    const videos = itens.filter((i) => i.formato === "video");
    const caminhos = caminhosDosVideos(videos.length, cadenciaDoPedido.videos, misturaDoPedido.perfil);
    videos.forEach((v, k) => (v.caminho_video = caminhos[k]));
    storiesPlanejados = cadenciaDoPedido.stories ? storiesDoPlano(itens, cadenciaDoPedido.stories) : [];
  }
  // 02/10: título com cara de tutorial volta para o modelo rápido reescrever (uma vez).
  const semTutorial = await corrigirTutoriais(chamador, clientId, itens, { tipo: REF_AGENTE_DO_MES, id: conversaId });
  if (semTutorial.reescritos) itens.splice(0, itens.length, ...semTutorial.itens);
  // Frente AP: cada conteúdo passa pela memória editorial (tema novo, ângulo novo ou repetição), antes de guardar.
  const checagem = await checarEvolucao(itens, ctx.memoriaEditorial, { clientId, referencia: { tipo: REF_AGENTE_DO_MES, id: conversaId }, criadoPor: chamador.userId });
  // 12/10/2026: legendas conferidas pelo Jev antes de gravar (avisos no item, nunca reescrita).
  await conferirLegendasComJev(servico, itens, { clientId, criadoPor: chamador.userId });

  if (corpo.data_fim !== undefined) {
    try { conferirDatasDoPeriodo(itens, inicio, fim); }
    catch (e) {
      if (e instanceof ErroDoPeriodoDoPedido) throw new ErroHttp(502, e.codigo, e.message, { uso_id: s.usoId });
      throw e;
    }
  }

  const { data: proposta, error } = await servico
    .from("calendario_propostas")
    .insert({
      client_id: clientId,
      project_id: projectId,
      periodo_inicio: itens[0].data,
      periodo_fim: itens[itens.length - 1].data,
      parametros: {
        origem: "pedido_livre", mensagem, anexos: anexos.caminhos, campanha_id: campanha?.id ?? null, modelo: modelo.id,
        ...(corpo.data_fim !== undefined ? { periodo_pedido: { inicio, fim } } : {}),
        ...(corpo.criacao_ref ? { criacao_ref: String(corpo.criacao_ref) } : {}),
        // 24/10: a escolha da preparação, a cadência dela e os Stories planejados (entram na agenda ao gravar).
        ...(cadenciaDoPedido && misturaDoPedido ? { escolha: formatosEscolhidos, cadencia: cadenciaDoPedido, mistura: { perfil: misturaDoPedido.perfil.id, fonte: misturaDoPedido.fonte } } : {}),
        ...(storiesPlanejados.length ? { stories_planejados: storiesPlanejados } : {}),
      },
      status: "pronta",
      diagnostico: null,
      temas: [],
      itens,
      task_ids: [],
      conversa_id: conversaId,
      criado_por: chamador.userId,
    })
    .select("*")
    .single();
  if (error || !proposta) throw new ErroHttp(503, "proposta_nao_gravada", "O agente preparou os conteúdos, mas não foi possível guardar. Tente de novo.", { uso_id: s.usoId });

  // Imagem anexada que ficou de fora: a equipe lê o aviso na resposta.
  const resposta = respostaComAvisos(texto(r.resposta, 2000) || `Preparei ${itens.length} conteúdo(s).`, [anexos.aviso, avisoDaChecagem(checagem), ...[...new Set(avisosDaAgenda)].slice(0, 2), fraseDosStories(storiesPlanejados.length) || null]);
  // Frente AG1: só o que a equipe digitou ensina (o refazer e o criar em lotes do próprio painel não).
  const aprendizado = corpo.rotear === true
    ? await aprenderComOPedido(servico, {
      clientId, mensagem, regra: regraDoModelo(r.regra), agente: "do Mês (criar conteúdos)", areas: ["calendario", "campanha", "copy", "geral"], areaPadrao: "calendario",
      marcaId: corpo.marca_id, userId: chamador.userId, fonte: "agente_do_mes", historico: anteriores.slice(-4).map((m) => m.conteudo),
    cobrar: (j) => cobrarJev(j, { clientId, tarefa: "calendario", referencia: { tipo: REF_AGENTE_DO_MES, id: conversaId }, criadoPor: chamador.userId }),
    })
    : { anexo: null };
  const anexoSeguidas = anexoDasRegrasSeguidas(regrasSeguidasDoModelo(r.seguiu, regras));
  const anexosDoAgente: unknown[] = [{ proposta_id: proposta.id }];
  if (aprendizado.anexo) anexosDoAgente.push(aprendizado.anexo);
  if (anexoSeguidas) anexosDoAgente.push(anexoSeguidas);
  await registrarMensagens(servico, conversaId, clientId, [
    {
      papel: "usuario",
      conteudo: mensagem,
      anexos: [
        ...anexos.caminhos.map((c) => ({ caminho: c })),
        ...(arquivosDoPedido.lidos.length || arquivosDoPedido.nao_lidos.length ? [resumoDosArquivos(arquivosDoPedido.lidos, arquivosDoPedido.nao_lidos, null)] : []),
      ],
    },
    { papel: "agente", conteudo: resposta, uso_id: s.usoId, anexos: anexosDoAgente },
  ]);
  return json({ proposta, resposta, aprendizado: aprendizado.anexo, avisos: anexos.aviso ? [anexos.aviso] : [], conversa_id: conversaId, project_id: projectId, custo_usd: Math.round((s.custoUsd + checagem.custo + semTutorial.custo + (misturaDoPedido ? misturaDoPedido.custo : 0)) * 1e6) / 1e6, saldo_usd: s.saldoUsd, reserva_usada: s.reservaUsada ?? null, stories_planejados: storiesPlanejados.length });
}

// ------------------------------------------------ conteúdo rápido (25/09)

const ESQUEMA_RAPIDO = {
  nome: "conteudo_rapido",
  schema: obj({ resposta: S("string"), item: ESQUEMA_ITEM }),
};

/** Próximo dia útil a partir de `desde` (inclusive) sem item na agenda; sem nenhum livre, o próximo útil. */
export function proximoDiaLivre(desde: string, ocupados: Set<string>, fimDeSemana = false): string {
  const uteis = diasUteisDoPeriodo(desde, somarDias(desde, 45), fimDeSemana);
  return uteis.find((d) => !ocupados.has(d)) ?? uteis[0] ?? desde;
}

/** A data do conteúdo rápido: a pedida (nunca no passado), "livre" ou hoje; sempre de segunda a sexta. */
export function dataDoConteudoRapido(pedida: unknown, hoje: string, uteis: string[], ocupados: Set<string>, fimDeSemana = false): string {
  const s = String(pedida ?? "hoje").trim();
  if (DATA.test(s)) return normalizarDataUtil(s < hoje ? hoje : s, uteis);
  if (s === "livre") return proximoDiaLivre(hoje, ocupados, fimDeSemana);
  return normalizarDataUtil(hoje, uteis);
}

/**
 * conteudo_rapido { client_id, pedido, campanha_id?, data? ("hoje" | "livre" |
 * AAAA-MM-DD), formato? (carrossel | estatico), tipo?, framework?, modelo_id? }:
 * a equipe escreve ou dita o pedido ("o cliente pediu uma arte da promoção de
 * sexta") e UMA chamada rápida (modelo rápido, raciocínio baixo, contexto
 * enxuto) escreve o conteúdo com o roteiro das lâminas. Ele já entra no dia
 * do calendário pelo mesmo gravar (direção pronta no Estúdio) e a resposta traz
 * o task_id para "Abrir no Estúdio". Sem projeto de social, volta a proposta
 * pronta e sem_projeto: true (a tela pede o projeto e grava).
 * Resposta: { proposta, item, task_id, data, mes, project_id, sem_projeto,
 * direcoes_prontas, resposta, custo_usd, saldo_usd, reserva_usada, tempos_ms }.
 */
async function conteudoRapido(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const tempo = relogio();
  const clientId = String(corpo.client_id ?? "");
  await exigirAcessoAoCliente(chamador, clientId);
  const pedidoTexto = texto(corpo.pedido ?? corpo.mensagem, 3000);
  if (!pedidoTexto) throw new ErroHttp(400, "pedido_vazio", "Escreva o que o conteúdo precisa dizer.");
  const campanha = corpo.campanha_id ? await carregarCampanha(servico, corpo.campanha_id) : null;
  if (campanha && campanha.client_id !== clientId) throw new ErroHttp(403, "campanha_de_outro_cliente", "A campanha não é deste cliente.");
  const formatoPedido: Formato | null = formatoDoMes(corpo.formato);
  const tipo = normalizarTipo(corpo.tipo);
  const framework = normalizarFramework(corpo.framework);

  const hoje = hojeSaoPaulo();
  const pedida = String(corpo.data ?? "");
  const fimJanela = DATA.test(pedida) && pedida > somarDias(hoje, 45) ? somarDias(pedida, 7) : somarDias(hoje, 45);
  const [ctx, projectId, conversaId, fotosDaCamp, rapido] = await Promise.all([
    montarContexto(servico, clientId, hoje, fimJanela, marcaDaChamada(servico, clientId, corpo)),
    projetoSocialDoCliente(servico, clientId, marcaDaChamada(servico, clientId, corpo)),
    conversaDoAgenteDoMes(servico, clientId, chamador.userId),
    campanha ? fotosDaCampanha(servico, campanha) : Promise.resolve([]),
    resolverModeloRapido(corpo.modelo_id),
  ]);
  tempo.marcar("contexto");
  const uteis = diasUteisDoPeriodo(hoje, fimJanela, ctx.regraDoDia.fimDeSemana);
  if (!uteis.length) throw new ErroHttp(400, "periodo_sem_dia_util", "Não há dia de segunda a sexta na janela.");
  const data = dataDoConteudoRapido(corpo.data, hoje, uteis, ctx.datasOcupadas, ctx.regraDoDia.fimDeSemana);

  const pedido = `${contextoEmTexto(ctx, { inicio: data, fim: data, parametros: {} }, { enxuto: true })}
${campanha ? `\nCAMPANHA DESTE CONTEÚDO (siga o conceito, a identidade e o briefing; lâmina com foto da campanha começa a ilustracao com "Foto real: <nome da imagem>"):\n${JSON.stringify(resumoDaCampanha(campanha, fotosDaCamp))}\n` : ""}
PEDIDO RÁPIDO DA EQUIPE: ${pedidoTexto}

TAREFA: UM conteúdo só, pronto para o Estúdio, para ${data}. Faça exatamente o que o pedido diz, sem enrolar.
${ORIENTACAO_VIDEO_DA_PAUTA}
- formato: ${formatoPedido ?? "escolha: estático para aviso, oferta, novidade ou prova (mensagem única); carrossel para ensinar, contar história ou comparar"}.
- tipo_editorial: ${tipo || "o que mais serve ao pedido"}; framework: ${framework || "o que mais serve ao pedido"}.
- Estrutura: ${estruturaDoConteudo(tipo, framework, formatoPedido ?? "")}.
- data: ${data}.
- resposta: 1 frase com o que você preparou.
${REGRAS_DOS_ITENS}`;

  const s = await chamarTexto({
    clientId,
    tarefa: "calendario",
    agente: AGENTE,
    modeloId: rapido.modelo.id,
    timeoutMs: TIMEOUT_CALENDARIO_MS,
    sistema: sistemaDoCalendario(ctx, "mes"),
    metodo: await metodoDaGeracao(servico),
    mensagens: [{ papel: "usuario", conteudo: pedido }],
    raciocinio: rapido.raciocinio,
    esquemaJson: ESQUEMA_RAPIDO,
    referencia: { tipo: REF_AGENTE_DO_MES, id: conversaId },
    criadoPor: chamador.userId,
  });
  tempo.marcar("ia");
  const r = (s.json ?? {}) as Record<string, unknown>;
  const item = normalizarItem(r.item, uteis, data);
  item.tema_id = "r1";
  if (formatoPedido && item.formato !== formatoPedido) {
    item.formato = formatoPedido;
    if (formatoPedido === "estatico") {
      item.cards = item.cards.slice(0, 1);
      item.carrossel_infinito = false;
    }
  }
  if (!item.tipo_editorial && tipo) item.tipo_editorial = tipo;
  if (!item.framework && framework) item.framework = framework;
  if (campanha) item.campanha_id = campanha.id;
  if (!item.tema) item.tema = pedidoTexto.slice(0, 120);
  if (!item.cards.length) throw new ErroHttp(502, "rapido_sem_roteiro", "O agente não devolveu o roteiro. Tente de novo.", { uso_id: s.usoId });
  // Frente AP: o conteúdo rápido também passa pela memória editorial (selo e aviso; sem laço).
  const checagem = await checarEvolucao([item], ctx.memoriaEditorial, { clientId, referencia: { tipo: REF_AGENTE_DO_MES, id: conversaId }, criadoPor: chamador.userId });
  tempo.marcar("memoria");
  // 12/10/2026: legendas conferidas pelo Jev antes de gravar (avisos no item, nunca reescrita).
  await conferirLegendasComJev(servico, [item], { clientId, criadoPor: chamador.userId });

  const { data: criada, error } = await servico
    .from("calendario_propostas")
    .insert({
      client_id: clientId,
      project_id: projectId,
      periodo_inicio: data,
      periodo_fim: data,
      parametros: { origem: "conteudo_rapido", mensagem: pedidoTexto, campanha_id: campanha?.id ?? null, modelo: rapido.modelo.id, raciocinio: rapido.raciocinio ?? null },
      status: "pronta",
      diagnostico: null,
      temas: [],
      itens: [item],
      task_ids: [],
      conversa_id: conversaId,
      criado_por: chamador.userId,
    })
    .select("*")
    .single();
  if (error || !criada) throw new ErroHttp(503, "proposta_nao_gravada", "O conteúdo foi escrito, mas não foi possível guardar. Tente de novo.", { uso_id: s.usoId });
  const resposta = respostaComAvisos(texto(r.resposta, 1000) || `Conteúdo pronto para ${data}.`, [avisoDaChecagem(checagem)]);
  await registrarMensagens(servico, conversaId, clientId, [
    { papel: "usuario", conteudo: `Conteúdo rápido: ${pedidoTexto}` },
    { papel: "agente", conteudo: resposta, uso_id: s.usoId, anexos: [{ proposta_id: (criada as Proposta).id }] },
  ]);

  const base = {
    item,
    data,
    mes: `${data.slice(0, 7)}-01`,
    project_id: projectId,
    resposta,
    custo_usd: Math.round((s.custoUsd + checagem.custo) * 1e6) / 1e6,
    saldo_usd: s.saldoUsd,
    reserva_usada: s.reservaUsada ?? null,
  };
  if (!projectId) {
    return json({ ...base, proposta: criada, task_id: null, sem_projeto: true, direcoes_prontas: 0, tempos_ms: tempo.tempos() });
  }
  // Entra no dia do calendário pelo mesmo gravar (direção pronta no Estúdio).
  const p = criada as Proposta;
  p.temas = [];
  p.itens = [item];
  p.task_ids = [];
  p.parametros = (p.parametros ?? {}) as Record<string, unknown>;
  const g = await gravarItens(servico, chamador, p, projectId, null);
  const tempos = tempo.tempos();
  console.log("[agente-calendario] conteudo_rapido", { client_id: clientId, raciocinio: rapido.raciocinio, modelo: rapido.modelo.id, tempos_ms: tempos });
  if (g.status !== 200) return json({ ...base, ...g.corpo, sem_projeto: false, tempos_ms: tempos }, g.status);
  const gravado = (Array.isArray(g.corpo.itens) ? g.corpo.itens : []) as Array<{ task_id: string | null }>;
  return json({
    ...base,
    proposta: g.corpo.proposta,
    task_id: gravado[0]?.task_id ?? null,
    sem_projeto: false,
    direcoes_prontas: g.corpo.direcoes_prontas ?? 0,
    tempos_ms: tempos,
  });
}

// ------------------------------------------------ editar um conteúdo à mão

const LIMITES_DO_EDITAR: Record<string, number> = { tema: 200, gancho: 400, copy: 2200, cta: 300, resumo: 1200 };

/** Aplica a edição da equipe no item (sem IA). Datas só de segunda a sexta na janela da proposta. */
export function editarUmItem(antigo: Item, campos: Record<string, unknown>, uteis: string[]): { item: Item; avisos: string[] } {
  const novo: Item = { ...antigo, cards: antigo.cards.map((x) => ({ ...x })) };
  const avisos: string[] = [];
  if (typeof campos.data === "string" && DATA.test(campos.data)) {
    novo.data = normalizarDataUtil(campos.data, uteis);
    if (novo.data !== campos.data) avisos.push(`A data foi para ${novo.data} (só segunda a sexta dentro do período).`);
  }
  if (campos.formato === "carrossel" || campos.formato === "estatico" || campos.formato === "foto" || campos.formato === "video") {
    if (campos.formato === "estatico" && novo.cards.length > 1) avisos.push("No estático fica só a primeira lâmina.");
    // 02/10: trocar o formato pela lista do Mês (foto vai para a Mesa Foto com a direção pronta para ajustar).
    const trocado = itemNoFormato(novo, campos.formato);
    for (const k of Object.keys(novo)) delete (novo as Record<string, unknown>)[k];
    Object.assign(novo, trocado);
    if (campos.formato === "foto" && antigo.formato !== "foto") avisos.push("Virou peça de foto: confira a direção (ângulos, cenário e luz) antes de gravar.");
  }
  // 02/10: a direção da foto editada à mão (contrato da Mesa Foto); vazio fica com o que já tinha.
  if (novo.formato === "foto" && campos.foto && typeof campos.foto === "object") {
    const atual = (novo.foto || {}) as Record<string, unknown>;
    novo.foto = normalizarDirecaoDeFoto({ ...atual, ...(campos.foto as Record<string, unknown>) }, { tema: novo.tema, objetivo: novo.resumo });
  }
  for (const k of ["tema", "gancho", "copy", "cta", "resumo"] as const) {
    if (typeof campos[k] === "string") {
      const v = texto(campos[k], LIMITES_DO_EDITAR[k]);
      if (v) novo[k] = v;
    }
  }
  if (typeof campos.instrucao_arte === "string") {
    const v = texto(campos.instrucao_arte, 600);
    if (v) novo.instrucao_arte = v;
    else delete novo.instrucao_arte;
  }
  // 22/10/2026: a fase da peça (etapa da campanha) também se edita à mão.
  if (typeof campos.etapa === "string" && texto(campos.etapa, 60)) novo.etapa = texto(campos.etapa, 60);
  // 22/10/2026: o roteiro da peça de vídeo editado na campanha; a direção do estúdio de vídeo acompanha.
  if (novo.formato === "video" && campos.roteiro_video && typeof campos.roteiro_video === "object") {
    const r = normalizarRoteiroDeVideo(campos.roteiro_video);
    if (r) {
      // 22/10/2026 (caminho Gerar): a narração e a montagem já feitas não se perdem quando a tela salva sem elas.
      const antes = novo.roteiro_video;
      if (antes && antes.narracao && !r.narracao) r.narracao = antes.narracao;
      if (antes && antes.montagem && !r.montagem) r.montagem = antes.montagem;
      novo.roteiro_video = r;
      novo.video = normalizarVideoDaPauta({ ...(novo.video ?? {}), ...direcaoDoRoteiroDeVideo(r) });
      if (r.gancho) novo.gancho = r.gancho;
    }
  }
  if (campos.tipo_editorial !== undefined) novo.tipo_editorial = normalizarTipo(campos.tipo_editorial);
  if (campos.framework !== undefined) novo.framework = normalizarFramework(campos.framework);
  if (Array.isArray(campos.cards)) {
    for (const x of campos.cards) {
      const o = (x ?? {}) as Record<string, unknown>;
      const card = novo.cards.find((k) => k.ordem === Number(o.ordem));
      if (!card) continue;
      if (typeof o.texto === "string" && o.texto.trim()) card.texto = texto(o.texto, 1200);
      if (typeof o.ilustracao === "string") card.ilustracao = texto(o.ilustracao, 800);
    }
  }
  return { item: novo, avisos };
}

/**
 * editar_item { proposta_id, tema_id, campos: { data?, formato?, tema?, gancho?,
 * copy?, cta?, resumo?, instrucao_arte?, tipo_editorial?, framework?,
 * cards?: [{ ordem, texto?, ilustracao? }] } }: a equipe muda um conteúdo à mão,
 * sem IA e sem custo. O que já está na agenda não muda por aqui (ajuste no
 * Estúdio). Resposta: { proposta, item, avisos }.
 */
async function editarItem(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const p = await carregarProposta(servico, corpo.proposta_id);
  await exigirAcessoAoCliente(chamador, p.client_id);
  if (p.status === "descartada") throw new ErroHttp(409, "proposta_descartada", "Esta proposta foi descartada.");
  const temaId = texto(corpo.tema_id, 40);
  const indice = p.itens.findIndex((i) => i.tema_id === temaId);
  if (!temaId || indice < 0) throw new ErroHttp(404, "item_inexistente", "Este conteúdo não está mais na proposta. Atualize a tela.");
  if (p.itens[indice].task_id) {
    throw new ErroHttp(409, "item_na_agenda", "Este conteúdo já está na agenda: ajuste pelo Estúdio.");
  }
  const campos = (corpo.campos && typeof corpo.campos === "object" ? corpo.campos : {}) as Record<string, unknown>;
  const { item, avisos } = editarUmItem(p.itens[indice], campos, diasUteisDaProposta(p));
  const itens = p.itens.map((i, k) => (k === indice ? item : i)).sort((a, b) => a.data.localeCompare(b.data));
  const mudancas: Record<string, unknown> = { itens };
  const origem = String(p.parametros.origem ?? "");
  if (origem === "pedido_livre" || origem === "conteudo_rapido") {
    mudancas.periodo_inicio = itens[0].data;
    mudancas.periodo_fim = itens[itens.length - 1].data;
  }
  const atualizada = await salvarProposta(servico, p, mudancas);
  return json({ proposta: atualizada, item, avisos, custo_usd: 0 });
}

// ------------------------------------------------ trocar o ângulo de uma pauta (frente AP, 27/09)

/**
 * trocar_angulo { proposta_id, tema_id, modelo_id?, raciocinio? }: refaz SÓ
 * esta pauta, com o mesmo tema, a mesma data e o mesmo formato e um ângulo
 * novo que não repete o post parecido da memória editorial (a sequência de
 * evolução fica marcada). Uma chamada de texto e a checagem do Jev da pauta
 * nova, sem laço: se ainda parecer repetição, volta marcada de novo e a
 * equipe decide. Pauta já na agenda não muda (409).
 */
async function trocarAngulo(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const p = await carregarProposta(servico, corpo.proposta_id);
  await exigirAcessoAoCliente(chamador, p.client_id);
  exigirEditavel(p);
  const temaId = texto(corpo.tema_id, 40);
  const indice = p.itens.findIndex((i) => i.tema_id === temaId);
  if (!temaId || indice < 0) throw new ErroHttp(404, "item_inexistente", "Este conteúdo não está mais na proposta. Atualize a tela.");
  const antigo = p.itens[indice];
  if (antigo.task_id) throw new ErroHttp(409, "item_na_agenda", "Este conteúdo já está na agenda: peça ao agente do mês para refazer com outro ângulo.");
  const uteis = diasUteisDaProposta(p);
  const [ctx, escolhido] = await Promise.all([
    montarContexto(servico, p.client_id, p.periodo_inicio, p.periodo_fim, marcaDaChamada(servico, p.client_id, corpo, p.project_id)),
    resolverModelo(corpo.modelo_id ?? p.parametros.modelo, corpo.raciocinio ?? p.parametros.raciocinio),
  ]);
  const base = antigo.evolucao && antigo.evolucao.de ? antigo.evolucao.de : null;
  const apelido = base && ctx.memoriaEditorial ? (ctx.memoriaEditorial.temas.find((t) => t.chaves.indexOf(base.chave) >= 0) || { apelido: null }).apelido : null;
  const alvo = base
    ? `o post ${apelido ? `${apelido} ` : ""}de ${base.data ?? "data anterior"} ("${base.tema}"${base.angulo ? `, ângulo ${base.angulo}` : ""})`
    : "os posts parecidos da MEMÓRIA EDITORIAL";
  const pedido = `${contextoEmTexto(ctx, { inicio: p.periodo_inicio, fim: p.periodo_fim, parametros: p.parametros }, { enxuto: true })}${blocoDoPlano(ctx, p.periodo_inicio)}

CONTEÚDO ATUAL (troque só o ângulo):
${JSON.stringify({ tema_id: antigo.tema_id, data: antigo.data, formato: antigo.formato, pilar: antigo.pilar, fase: antigo.fase, objetivo: antigo.objetivo, tema: antigo.tema, gancho: antigo.gancho, angulo: antigo.angulo ?? null, resumo: antigo.resumo, tipo_editorial: antigo.tipo_editorial ?? "", framework: antigo.framework ?? "" })}

TAREFA: reescreva ESTE conteúdo com o MESMO tema, a MESMA data (${antigo.data}) e o MESMO formato (${antigo.formato}), mas com um ÂNGULO NOVO que não repita ${alvo}. Continue a sequência de evolução: continua_de ${apelido ? apelido : "com o apelido do post que ele continua"} e angulo com o passo novo (o passo seguinte, o erro comum, o caso real, a objeção, a prova ou o aprofundamento). Gancho, lâminas e legenda novos, coerentes com o ângulo. Devolva 1 item em itens, com tema_id ${antigo.tema_id}.
${REGRAS_DOS_ITENS}`;
  const s = await chamarTexto({
    clientId: p.client_id,
    tarefa: "calendario",
    agente: AGENTE,
    modeloId: escolhido.modelo.id,
    timeoutMs: TIMEOUT_CALENDARIO_MS,
    sistema: sistemaDoCalendario(ctx, "mes"),
    metodo: await metodoDaGeracao(servico),
    mensagens: [{ papel: "usuario", conteudo: pedido }],
    raciocinio: escolhido.raciocinio,
    esquemaJson: ESQUEMA_ITENS,
    referencia: { tipo: REF_TIPO, id: p.id },
    criadoPor: chamador.userId,
  });
  const brutos = Array.isArray((s.json as Record<string, unknown>)?.itens) ? (s.json as { itens: unknown[] }).itens : [];
  const bruto = brutos.find((b) => String((b as Record<string, unknown>)?.tema_id ?? "") === antigo.tema_id) ?? brutos[0];
  if (!bruto) throw new ErroHttp(502, "angulo_sem_item", "O agente não devolveu o conteúdo. Tente de novo.", { uso_id: s.usoId });
  const novo = normalizarItem(bruto, uteis, antigo.data);
  novo.tema_id = antigo.tema_id;
  if (!novo.tema) novo.tema = antigo.tema;
  // 02/10: o formato fica (foto continua peça de foto, com a direção que tinha ou a nova).
  const noFormato = novo.formato !== antigo.formato ? itemNoFormato({ ...novo, foto: novo.foto ?? antigo.foto }, antigo.formato) : novo;
  // O que a equipe pôs no item segue; a checagem antiga (a repetição) não.
  const item = manterDoAnterior([noFormato], [{ ...antigo, evolucao: undefined }])[0];
  delete item.evolucao;
  const checagem = await checarEvolucao([item], ctx.memoriaEditorial, { clientId: p.client_id, propostaId: p.id, referencia: { tipo: REF_TIPO, id: p.id }, criadoPor: chamador.userId });
  const itens = p.itens.map((i, k) => (k === indice ? item : i));
  const atualizada = await salvarProposta(servico, p, { itens });
  const ev = (item as Item).evolucao as EvolucaoDaPauta | undefined;
  const resposta = ev && ev.tipo === "repeticao"
    ? "Troquei o ângulo, mas ainda parece perto do post anterior. Confira o cartão."
    : `Ângulo novo: ${ev ? ev.frase : item.angulo || "pronto"}.`;
  if (p.conversa_id) {
    await registrarMensagens(servico, p.conversa_id, p.client_id, [{ papel: "agente", conteudo: resposta, uso_id: s.usoId }]).catch((e) => (registrarFalha("agente-calendario: registrarMensagens falhou", e), undefined));
  }
  return json({ proposta: atualizada, item, resposta, custo_usd: Math.round((s.custoUsd + checagem.custo) * 1e6) / 1e6, saldo_usd: s.saldoUsd });
}

// ------------------------------------------------ conteúdos da campanha na hora

// Teto por vez (MAX_CONTEUDOS_POR_VEZ = 8) e período em tetos-do-pedido.ts.
const CONTEUDOS_POR_LOTE = 2;

/**
 * campanha_conteudos { campanha_id, quantidade?, tipos?, frameworks?, formato?,
 * modelo_id?, raciocinio? }: gera os conteúdos da campanha na hora, em lotes
 * paralelos de 2, seguindo o arco da campanha (aquecimento, lançamento, prova,
 * objeção, urgência, último chamado) com o briefing, as imagens e a
 * identidade. Datas calculadas aqui (segunda a sexta, de hoje em diante, dias
 * livres primeiro). Os conteúdos entram na proposta da campanha (criada se não
 * houver) e esperam a equipe escolher e mandar para a agenda (gravar com
 * tema_ids). Cada lote grava ao terminar. Resposta: { campanha, proposta,
 * novos, faltam, ignorados, avisos, custo_usd, saldo_usd, tempos_ms }.
 * Anti-bug 26/09 (AB2): campanha curta fica no período real dela (antes era
 * esticada para 14 dias) e o pedido acima de 8 avisa quantos ficaram de fora
 * (`ignorados`, `avisos` e a mensagem da conversa).
 */
async function campanhaConteudos(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const tempo = relogio();
  const c = await carregarCampanha(servico, corpo.campanha_id);
  await exigirAcessoAoCliente(chamador, c.client_id);
  const escolha = lerEscolhaEditorial(corpo);
  const formatoPedido: Formato | null = formatoDoMes(corpo.formato);

  const hoje = hojeSaoPaulo();
  const { inicio, fim } = periodoDosConteudosDaCampanha(c.periodo_inicio, c.periodo_fim, hoje);
  const uteis = diasUteisDoPeriodo(inicio, fim, await fimDeSemanaDoCliente(servico, c.client_id));
  if (!uteis.length) {
    throw new ErroHttp(400, "periodo_sem_dia_util", `A campanha vai de ${dataCurta(inicio)} a ${dataCurta(fim)} e não tem dia de segunda a sexta. Aumente o período da campanha.`);
  }

  const propostaAntiga = c.proposta_id ? await carregarProposta(servico, c.proposta_id).catch((e) => (registrarFalha("agente-calendario: carregarProposta falhou", e), null)) : null;
  const proposta0 = propostaAntiga && propostaAntiga.status !== "descartada" ? propostaAntiga : null;
  const existentes = proposta0?.itens ?? [];
  const pedidoDaQuantidade = quantidadeDaCampanha(corpo.quantidade, existentes.length);
  const quantidade = pedidoDaQuantidade.quantidade;
  const avisos = [pedidoDaQuantidade.aviso, avisoDoPeriodoCurto(uteis.length, quantidade)].filter((a): a is string => !!a);

  const [ctx, fotosDaCamp, projectId] = await Promise.all([
    montarContexto(servico, c.client_id, inicio, fim, marcaDaChamada(servico, c.client_id, corpo)),
    fotosDaCampanha(servico, c),
    projetoSocialDoCliente(servico, c.client_id, marcaDaChamada(servico, c.client_id, corpo)),
  ]);
  // 23/10 (COPY-V): os conteúdos da campanha pelo "Modelo da copy" quando houver.
  const { modelo, raciocinio } = await modeloDaEscrita(servico, c.client_id, corpo, { modelo: corpo.modelo_id, raciocinio: corpo.raciocinio });
  tempo.marcar("contexto");

  // Arco da história; a escolha da equipe troca tipo, framework e formato.
  const arco = arcoDaCampanha(quantidade).map((e, k) => ({
    ...e,
    tipo: escolha.tipos.length ? escolha.tipos[k % escolha.tipos.length] : e.tipo,
    framework: escolha.frameworks.length ? escolha.frameworks[k % escolha.frameworks.length] : e.framework,
    formato: formatoPedido ?? e.formato,
  }));
  const ocupados = new Set<string>([...ctx.datasOcupadas, ...existentes.map((i) => i.data)]);
  // 17/10: a campanha se espalha pela semana em vez de empilhar (os conteúdos já criados dela contam como ocupados).
  const datas = datasPelaAgenda(distribuirDatas(arco.length, uteis, ocupados), uteis, { ...ctx, ocupacao: [...ctx.ocupacao, ...existentes.map((i) => ({ data: i.data, hora: null, hype: false }))] });
  let seq = Math.max(0, ...existentes.map((i) => Number(String(i.tema_id).replace(/\D/g, "")) || 0));
  const vagas = arco.map((e, k) => ({ ...e, tema_id: `c${++seq}`, data: datas[k] }));

  // A proposta da campanha nasce agora quando não existe (a tela acompanha os conteúdos chegando).
  let proposta: Proposta;
  if (proposta0) {
    proposta = proposta0;
  } else {
    const { data: nova, error } = await servico
      .from("calendario_propostas")
      .insert({
        client_id: c.client_id,
        project_id: projectId,
        periodo_inicio: inicio,
        periodo_fim: fim,
        parametros: { origem: "campanha", campanha_id: c.id, modelo: modelo.id },
        status: "detalhando",
        diagnostico: c.conceito ?? null,
        temas: [],
        itens: [],
        task_ids: [],
        criado_por: chamador.userId,
      })
      .select("*")
      .single();
    if (error || !nova) throw new ErroHttp(503, "proposta_nao_gravada", "Não foi possível abrir os conteúdos da campanha. Tente de novo.");
    proposta = { ...(nova as Proposta), temas: [], itens: [], task_ids: [], parametros: (nova as Proposta).parametros ?? {} };
    await servico.from("mesa_campanhas").update({ proposta_id: proposta.id }).eq("id", c.id).eq("client_id", c.client_id);
  }

  const base = `${contextoEmTexto(ctx, { inicio, fim, parametros: {} }, { enxuto: true })}

CAMPANHA (JSON; siga o conceito, a identidade e o briefing: produto em foco, oferta, mensagem central, público, provas, tom e CTA):
${JSON.stringify({ ...resumoDaCampanha(c, fotosDaCamp), pedido_original: c.pedido })}

${blocoComercialDaCampanha(c, ctx)}
(A estrutura editorial de cada conteúdo é só o esqueleto: a voz é de campanha comercial, fechando com oferta e CTA de ação.)
${existentes.length ? `\nCONTEÚDOS QUE A CAMPANHA JÁ TEM (não repita tema, gancho nem estrutura):\n${existentes.map((i) => `- ${i.data}: ${i.tema}${i.etapa ? ` (${i.etapa})` : ""}`).join("\n")}\n` : ""}${fotosDaCamp.length ? '\nQuando uma lâmina usar uma foto da campanha, a ilustracao dela começa com "Foto real: <nome da foto>" e diz o enquadramento.\n' : ""}`;

  const lotes: typeof vagas[] = [];
  for (let i = 0; i < vagas.length; i += CONTEUDOS_POR_LOTE) lotes.push(vagas.slice(i, i + CONTEUDOS_POR_LOTE));
  const usos: string[] = [];
  let custo = 0;
  let saldo: number | null = null;
  const novos = new Map<string, Item>();
  let fila: Promise<unknown> = Promise.resolve();
  const gravarParcial = () => {
    const agora = existentes.concat([...novos.values()]).sort((a, b) => a.data.localeCompare(b.data));
    fila = fila.then(() => servico.from("calendario_propostas").update({ itens: agora }).eq("id", proposta.id).eq("client_id", c.client_id)).catch((e) => (registrarFalha("agente-calendario: then falhou", e), undefined));
    return fila;
  };

  const rodarLote = async (lote: typeof vagas) => {
    const pedido = `${base}
TAREFA: escreva ${lote.length === 1 ? "o conteúdo" : `os ${lote.length} conteúdos`} abaixo desta campanha, completos, cada um mostrando o produto em foco e servindo à mensagem central.
${lote.map((v) => `- tema_id ${v.tema_id} | etapa ${v.etapa}: ${v.objetivo} | data ${v.data} | formato ${v.formato} | tipo_editorial ${v.tipo} | framework ${v.framework}\n  Estrutura: ${estruturaDoConteudo(v.tipo, v.framework, v.formato)}`).join("\n")}
- data: exatamente a indicada. tema: título curto do conteúdo (não o nome da campanha).
${REGRAS_DOS_ITENS}`;
    const s = await chamarTexto({
      clientId: c.client_id,
      tarefa: "calendario",
      agente: AGENTE,
      modeloId: modelo.id,
      timeoutMs: TIMEOUT_CALENDARIO_MS,
      sistema: sistemaDoCalendario(ctx, "campanha"),
      metodo: await metodoDaGeracao(servico),
      mensagens: [{ papel: "usuario", conteudo: pedido }],
      raciocinio,
      esquemaJson: ESQUEMA_ITENS,
      referencia: { tipo: REF_CAMPANHA, id: c.id },
      criadoPor: chamador.userId,
    });
    usos.push(s.usoId);
    custo += s.custoUsd;
    saldo = s.saldoUsd;
    const brutos = Array.isArray((s.json as Record<string, unknown>)?.itens) ? (s.json as { itens: unknown[] }).itens : [];
    lote.forEach((v, k) => {
      const bruto = brutos.find((b) => String((b as Record<string, unknown>)?.tema_id ?? "") === v.tema_id) ?? brutos[k];
      if (!bruto) return;
      const item = normalizarItem(bruto, uteis, v.data);
      item.tema_id = v.tema_id;
      item.campanha_id = c.id;
      item.etapa = v.etapa;
      if (!item.tipo_editorial) item.tipo_editorial = v.tipo;
      if (!item.framework) item.framework = v.framework;
      if (formatoPedido && item.formato !== formatoPedido) {
        item.formato = formatoPedido;
        if (formatoPedido === "estatico") {
          item.cards = item.cards.slice(0, 1);
          item.carrossel_infinito = false;
        }
      }
      if (item.tema && item.cards.length) novos.set(item.tema_id, item);
    });
    await gravarParcial();
  };

  const resultados = await emParalelo(lotes.length, LOTES_EM_PARALELO, (i) => rodarLote(lotes[i]), () => tempo.decorrido() > ORCAMENTO_DA_ACAO_MS);
  await fila;
  tempo.marcar("lotes");
  const falha = resultados.find((r) => r && r.status === "rejected") as PromiseRejectedResult | undefined;

  const itens = existentes.concat([...novos.values()]).sort((a, b) => a.data.localeCompare(b.data));
  // Frente AP: os conteúdos novos da campanha passam pela memória editorial (um pedido ao Jev, sem laço).
  const checagem = await checarEvolucao(itens, ctx.memoriaEditorial, {
    clientId: c.client_id,
    propostaId: proposta.id,
    referencia: { tipo: REF_CAMPANHA, id: c.id },
    criadoPor: chamador.userId,
    alvo: (i) => novos.has(i.tema_id) && !i.evolucao,
  });
  custo += checagem.custo;
  const avisoDaMemoria = avisoDaChecagem(checagem);
  if (avisoDaMemoria) avisos.push(avisoDaMemoria);
  const faltam = vagas.filter((v) => !novos.has(v.tema_id)).map((v) => v.tema_id);
  const atualizada = await salvarProposta(servico, proposta, {
    itens,
    // Conteúdo novo espera a equipe mandar para a agenda.
    status: itens.some((i) => !i.task_id) ? "pronta" : proposta.status === "detalhando" ? "pronta" : proposta.status,
  });
  if (novos.size) await somarCustoDaCampanha(servico, c.id, c.client_id, custo);
  const { data: campanhaFinal } = await servico.from("mesa_campanhas").select("*").eq("id", c.id).eq("client_id", c.client_id).maybeSingle();

  try {
    const conversaId = await conversaDaCampanha(servico, c, chamador.userId);
    await registrarMensagens(servico, conversaId, c.client_id, [
      {
        papel: "agente",
        conteudo: respostaComAvisos(
          novos.size
            ? `Gerei ${novos.size} conteúdo(s): ${[...novos.values()].map((i) => `${i.etapa ? `${i.etapa}: ` : ""}${i.tema} (${i.data})`).join("; ")}. Revise, escolha e mande para a agenda.`
            : "Não consegui gerar os conteúdos agora.",
          avisos,
        ),
        uso_id: usos[0] ?? null,
        anexos: [{ proposta_id: proposta.id }, ...usos.slice(1).map((id) => ({ uso_id: id }))],
      },
    ]);
  } catch (e) {
    console.error("[agente-calendario] conversa da campanha sem registro dos conteudos", { campanha_id: c.id, erro: String(e) });
  }
  const tempos = tempo.tempos();
  console.log("[agente-calendario] campanha_conteudos", { campanha_id: c.id, vagas: vagas.length, novos: novos.size, raciocinio, tempos_ms: tempos });

  if (falha && !novos.size) {
    const resposta = respostaDeErro(falha.reason);
    const corpoErro = await resposta.json();
    return json({ ...corpoErro, campanha: campanhaFinal ?? c, proposta: atualizada, faltam, ignorados: pedidoDaQuantidade.ignorados, avisos, custo_usd: custo, tempos_ms: tempos }, resposta.status);
  }
  return json({ campanha: campanhaFinal ?? c, proposta: atualizada, novos: novos.size, faltam, ignorados: pedidoDaQuantidade.ignorados, avisos, custo_usd: Math.round(custo * 1e6) / 1e6, saldo_usd: saldo, tempos_ms: tempos });
}

// ------------------------------------------------------------------ hypes

/**
 * Evento com data (nas duas listas): a data ISO verdadeira e a página oficial de quem organiza. Tema comum
 * leva tudo null. A vigia só usa evento com este registro conferido (modulos/vigia-do-calendario.ts).
 */
const CAMPOS_DO_EVENTO = {
  eh_evento: S("boolean", { description: "true quando a pauta depende de um evento ou de uma data marcada, mesmo sem data nem fonte confirmadas; false somente em tema atemporal." }),
  evento_inicio: S(["string", "null"], { description: "Primeiro dia do evento ou da data, AAAA-MM-DD; null em tema comum ou sem data confirmada." }),
  evento_fim: S(["string", "null"], { description: "Último dia do evento, AAAA-MM-DD (igual ao início quando é um dia só); null em tema comum." }),
  evento_fonte: S(["string", "null"], { description: "Link https da página oficial do organizador, do local ou do órgão responsável, lida na pesquisa, que mostra a data; null em tema comum ou sem página oficial." }),
  evento_fonte_primaria: S(["boolean", "null"], { description: "true só quando evento_fonte é a página oficial de quem organiza, sedia ou regula; notícia, blog, agregador ou rede social de terceiro: false; null em tema comum." }),
};

const ESQUEMA_HYPES = {
  nome: "hypes_da_semana",
  schema: obj({
    resumo: S("string"),
    hypes: {
      type: "array",
      items: obj({
        titulo: S("string"),
        o_que_e: S("string"),
        por_que_agora: S("string"),
        fonte: S("string"),
        janela: S("string", { enum: ["hoje", "esta_semana", "proximas_semanas"] }),
        como_usar: S("string"),
        formato: S("string", { enum: [...FORMATOS] }),
        cuidado: S("string"),
        // 17/10 (dono: "o hype automático só sugere"): a pauta pronta, sem data; a equipe decide quando entra.
        pauta_pronta: obj({ tema: S("string"), gancho: S("string"), laminas: { type: "array", items: S("string") }, legenda: S("string") }),
        ...CAMPOS_DO_EVENTO,
      }),
    },
    // 17/10: o que está viralizando no nicho agora (temas, formatos e ganchos), além das datas e notícias.
    em_alta_no_nicho: {
      type: "array",
      items: obj({
        titulo: S("string"),
        o_que_e: S("string"),
        sinal: S("string"),
        por_que_agora: S("string"),
        fonte: S("string"),
        como_usar: S("string"),
        formato: S("string", { enum: [...FORMATOS] }),
        cuidado: S("string"),
        // 17/10 (dono: "o hype automático só sugere"): a pauta pronta, sem data; a equipe decide quando entra.
        pauta_pronta: obj({ tema: S("string"), gancho: S("string"), laminas: { type: "array", items: S("string") }, legenda: S("string") }),
        ...CAMPOS_DO_EVENTO,
      }),
    },
  }),
};

/** A pauta pronta do hype, limpa (sem tema: nenhuma). */
function pautaDoHype(bruto: unknown): { tema: string; gancho: string; laminas: string[]; legenda: string } | null {
  const o = (bruto && typeof bruto === "object" ? bruto : {}) as Record<string, unknown>;
  const tema = texto(o.tema, 200);
  if (!tema) return null;
  return {
    tema,
    gancho: texto(o.gancho, 200),
    laminas: (Array.isArray(o.laminas) ? o.laminas : []).map((l) => texto(l, 240)).filter(Boolean).slice(0, 8),
    legenda: texto(o.legenda, 1200),
  };
}

/**
 * Item gravado da busca (as duas listas no mesmo `itens`, separadas por `tipo`). O registro do evento vai
 * dentro de `pauta` (a vigia já recebe o objeto inteiro): null = tema comum; evento só fica conferido com a
 * fonte oficial entre as páginas que a busca de fato leu (`fontesLidas`).
 */
function itemGravadoDoHype(h: Record<string, unknown>, tipo: "hype" | "nicho", fontesLidas: string[]) {
  return {
    tipo,
    titulo: texto(h.titulo, 160),
    o_que_e: texto(h.o_que_e, 600),
    por_que_agora: texto(h.por_que_agora, 600),
    fonte: texto(h.fonte, 500),
    janela: tipo === "nicho" ? "esta_semana" : ["hoje", "esta_semana", "proximas_semanas"].includes(String(h.janela)) ? String(h.janela) : "esta_semana",
    como_usar: texto(h.como_usar, 800),
    formato: String(h.formato) === "estatico" ? "estatico" : "carrossel",
    cuidado: texto(h.cuidado, 400),
    sinal: tipo === "nicho" ? texto(h.sinal, 300) : "",
    pauta: { ...(pautaDoHype(h.pauta_pronta) ?? { tema: "", gancho: "", laminas: [] as string[], legenda: "" }), evento: eventoDoItem(h, fontesLidas) },
    nota: null as number | null,
    forca: null as number | null,
  };
}

/**
 * 17/10 (primeiro teste real): o "em alta no nicho" trouxe discussão com 0 e 8 votos como se fosse viral. A força do
 * sinal é julgada à parte (Score do Jev) e o que fica abaixo de "sinal médio" sai da lista.
 */
const NIVEIS_DO_SINAL = [
  "Sinal fraco: uma discussão isolada, poucos votos, curtidas ou comentários, sem outra fonte que confirme.",
  "Sinal pequeno: um caso ou perfil com bom número, mas sem mostrar que o assunto se espalhou no nicho.",
  "Sinal médio: várias fontes ou perfis do nicho falando do assunto agora, ou um post com número bem acima do normal.",
  "Sinal forte: assunto dominante no nicho agora (muitos perfis, notícia de veículo grande, milhares de views, curtidas ou comentários).",
];
/** Nota mínima (0 a 10) da força do sinal para o item ficar em "em alta no nicho". */
const NOTA_MINIMA_DO_SINAL = 5;

const NIVEIS_HYPE = [
  "Não serve: fora do nicho, do público ou da região, ou arriscado para a marca.",
  "Serve pouco: dá para forçar uma ligação, mas o público do cliente não se importa.",
  "Serve: o público do cliente conhece o assunto e a marca tem algo a dizer.",
  "Serve muito: assunto quente para o público do cliente, com ligação natural com a oferta e seguro para a marca.",
];

/**
 * buscar_hypes { client_id, forcar? }: os assuntos em alta da semana que servem
 * a ESTE cliente (pesquisa na web + contexto do cliente), com a nota do Jev de
 * relevância. Uma busca por semana: repetir o clique devolve a mesma, sem custo.
 */
async function buscarHypes(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const clientId = String(corpo.client_id ?? "");
  await exigirAcessoAoCliente(chamador, clientId);
  const hoje = hojeSaoPaulo();
  const semana = segundaDaSemana(hoje);
  if (corpo.forcar !== true) {
    const { data: ja } = await servico.from("mesa_hypes").select("*").eq("client_id", clientId).eq("semana", semana).maybeSingle();
    if (ja) return json({ hypes: ja, cache: true, custo_usd: 0 });
  }

  const marcaP = marcaDaChamada(servico, clientId, corpo);
  // 17/10: além da web, o Instagram de agora: posts em alta nas hashtags do nicho (Graph, conta conectada),
  // posts fora da curva dos perfis de referência e o que mais funcionou no próprio cliente. Nunca lança.
  const sinaisP: Promise<SinaisDoNicho | null> = marcaP.then(async (m) => {
    const contas = m ? await contasDaMarcaDoCliente(servico, clientId, m) : null;
    return await lerSinaisDoMundo(servico, {
      clientId,
      marca: m ? { id: m.id, principal: m.principal } : null,
      contas,
      mensagem: "",
      hashtags: corpo.hashtags,
      web: { ligada: true, motivo: null },
      segredo: Deno.env.get("META_APP_SECRET")?.trim() || null,
    });
  }).catch((e) => (registrarFalha("agente-calendario: sinais do instagram não lidos", e), null));
  const [ctx, sinais] = await Promise.all([montarContexto(servico, clientId, hoje, somarDias(hoje, 14), marcaP), sinaisP]);
  const { modelo, raciocinio } = await resolverModelo(corpo.modelo_id, corpo.raciocinio, { pesquisaWeb: true });
  const pedido = `${contextoEmTexto(ctx, { inicio: hoje, fim: somarDias(hoje, 14), parametros: {} }, { semHype: true })}

${blocoDoNichoAgora(sinais)}

TAREFA: hoje é ${hoje}. Duas listas, as duas para ESTE cliente usar com naturalidade e segurança.

LISTA 1, hypes: pesquise na web o que está em alta AGORA (esta semana e as próximas duas) no Brasil e na região deste cliente: datas comemorativas (incluindo as do varejo, como Halloween, Black Friday, Natal, Dia das Crianças), notícias, eventos locais, lançamentos, memes e assuntos que o público está comentando. Escolha de 5 a 8.
Para cada um:
- titulo curto; o_que_e em 1 a 2 frases; por_que_agora (o que está acontecendo, com data); fonte: um link real da pesquisa.
- janela: hoje, esta_semana ou proximas_semanas.
- como_usar: a ideia de conteúdo concreta para este cliente (gancho e ângulo), ligada à oferta dele.
${ORIENTACAO_VIDEO_DA_PAUTA}
- formato: carrossel ou estatico.
- cuidado: o que evitar para a marca não parecer oportunista ou errar o tom (vazio se não houver).

LISTA 2, em_alta_no_nicho: o que está viralizando AGORA dentro do nicho deste cliente (não datas): temas que o público do nicho está discutindo, formatos e ganchos que estão bombando, trends de áudio ou de edição, polêmicas leves do setor, novidades de ferramenta, preço ou regra que mudaram, perguntas que todo mundo está fazendo. Use os SINAIS DO INSTAGRAM acima (posts reais em alta nas hashtags e fora da curva nos perfis de referência) e pesquise na web (notícias do setor, TikTok, YouTube, Google Trends, fóruns). De 4 a 8 itens. Para cada um:
- titulo curto; o_que_e em 1 a 2 frases.
- sinal: onde e quanto está viralizando, concreto (ex.: "Reels com a trend X passando de 1 milhão de views", "@perfil com post 4,2x a mediana", "#hashtag com posts recentes de muito comentário", "notícia do setor desta semana em veículo grande"). Só entra o que tem sinal FORTE ou médio (várias fontes ou perfis falando agora, número bem acima do normal); discussão isolada com poucos votos não é viral e fica fora. Melhor entregar 2 itens fortes que 6 fracos.
- por_que_agora; fonte: um link real (da busca ou o permalink do post lido acima).
- como_usar: o conteúdo concreto para este cliente surfar o assunto (gancho, ângulo e o que mostrar), ligado à oferta.
- formato: carrossel ou estatico. cuidado: o que evitar (vazio se não houver).

PAUTA PRONTA (nas duas listas, para cada item): pauta_pronta com o conteúdo já pensado para ESTE cliente, sem data: tema (o título da pauta), gancho (a frase da capa, até 12 palavras), laminas (3 a 6 frases curtas, uma por lâmina, contando a história do começo ao CTA; no estático, 1) e legenda (curta, com o CTA). A equipe decide quando ela entra na agenda.

EVENTO COM DATA (nas duas listas, para cada item): eh_evento true se a pauta depende de um evento ou de uma data marcada, mesmo quando a data e a fonte não foram confirmadas (as duas faltando); false somente para tema atemporal. Se o item depende de um evento ou de uma data marcada (evento local, feira, show, jogo, lançamento, data comemorativa, prazo), preencha evento_inicio e evento_fim com a data verdadeira em AAAA-MM-DD (um dia só: as duas iguais), evento_fonte com o link https da página oficial do organizador, do local ou do órgão responsável que apareceu na pesquisa e mostra essa data, e evento_fonte_primaria true só quando o link é dessa fonte oficial (notícia, blog, agregador ou rede social de terceiro: false). Sem a data confirmada ou sem a página oficial, deixe o campo null e mantenha eh_evento true: nunca chute. Tema atemporal, que não depende de data (assunto, trend, formato, dúvida do público), leva eh_evento false e os outros quatro campos null.

- resumo: 1 frase sobre o clima da semana para este nicho.
Nada de assunto político, tragédia ou polêmica que exponha a marca. Nunca invente evento, data, número de views nem post: o que não veio da busca ou dos sinais acima não entra.`;

  const s = await chamarTexto({
    clientId,
    tarefa: "calendario",
    agente: AGENTE,
    modeloId: modelo.id,
    timeoutMs: TIMEOUT_CALENDARIO_MS,
    sistema: sistemaDoCalendario(ctx, "mes"),
    metodo: await metodoDaGeracao(servico),
    mensagens: [{ papel: "usuario", conteudo: pedido }],
    raciocinio,
    pesquisaWeb: true,
    esquemaJson: ESQUEMA_HYPES,
    referencia: { tipo: "mesa_hypes", id: clientId },
    criadoPor: chamador.userId,
  });
  const r = (s.json ?? {}) as { resumo?: string; hypes?: Record<string, unknown>[]; em_alta_no_nicho?: Record<string, unknown>[] };
  // As páginas que a busca realmente leu: a fonte de um evento só vale se estiver entre elas.
  const fontesLidas = (s.fontes ?? []).map((f) => f.url);
  let hypes = [
    ...(Array.isArray(r.hypes) ? r.hypes : []).slice(0, 10).map((h) => itemGravadoDoHype(h, "hype", fontesLidas)),
    ...(Array.isArray(r.em_alta_no_nicho) ? r.em_alta_no_nicho : []).slice(0, 10).map((h) => itemGravadoDoHype(h, "nicho", fontesLidas)),
  ].filter((h) => h.titulo);
  let custo = s.custoUsd;

  // Relevância para ESTE cliente pelo Jev (centavos); ordena pela nota.
  if (hypes.length) {
    try {
      const questions: Record<string, PerguntaJev> = {};
      hypes.forEach((h, i) => {
        questions[`h${i}`] = {
          type: "score",
          instructions: `Quanto o assunto \`hypes[${i}]\` serve para a marca em \`cliente\` falar com o público dela nesta semana?`,
          criteria: NIVEIS_HYPE,
        };
        if (h.tipo === "nicho") {
          questions[`s${i}`] = {
            type: "score",
            instructions: `Pelo \`hypes[${i}].sinal\` e \`hypes[${i}].por_que_agora\`, quanto este assunto está de fato em alta no nicho agora?`,
            criteria: NIVEIS_DO_SINAL,
          };
        }
      });
      const kit = (ctx.kit_marca ?? {}) as { contexto?: Record<string, unknown> };
      const j = await jevPerguntar({
        state: { cliente: { nome: ctx.cliente.nome, negocio: kit.contexto?.negocio ?? null, publico: kit.contexto?.publico ?? null }, hypes },
        questions,
      });
      const cobrado = await cobrarJev(j, { clientId, tarefa: "calendario", referencia: { tipo: "mesa_hypes", id: clientId }, criadoPor: chamador.userId });
      if (cobrado) custo += cobrado.custoUsd;
      hypes = hypes
        .map((h, i) => ({ ...h, nota: notaDe0a10(notaScore(j.answers[`h${i}`]), NIVEIS_HYPE.length), forca: h.tipo === "nicho" ? notaDe0a10(notaScore(j.answers[`s${i}`]), NIVEIS_DO_SINAL.length) : null }))
        // Nicho com sinal fraco sai (não é viral); a força fica gravada no item para a tela e o pedido.
        .filter((h) => h.tipo !== "nicho" || h.forca == null || h.forca >= NOTA_MINIMA_DO_SINAL)
        // Cada lista na ordem da nota; os hypes antes do nicho (a tela separa pelo tipo).
        .sort((a, b) => (a.tipo === b.tipo ? 0 : a.tipo === "hype" ? -1 : 1) || (b.nota ?? -1) - (a.nota ?? -1));
    } catch (e) {
      // Sem Jev a lista vai na ordem da pesquisa. Frente FS: com log.
      console.error("agente-calendario: jev dos hypes falhou (vai a ordem da pesquisa)", { client_id: clientId, motivo: String((e as Error)?.message ?? e).slice(0, 300) });
    }
  }

  const { data: gravado, error } = await servico
    .from("mesa_hypes")
    .upsert({ client_id: clientId, semana, itens: hypes, resumo: texto(r.resumo, 600) || null, custo_usd: custo, criado_por: chamador.userId, criado_em: new Date().toISOString() }, { onConflict: "client_id,semana" })
    .select("*")
    .single();
  if (error || !gravado) throw new ErroHttp(503, "hypes_nao_gravados", "A pesquisa foi feita, mas não foi guardada. Tente de novo.", { uso_id: s.usoId });
  return json({ hypes: gravado, cache: false, custo_usd: custo, saldo_usd: s.saldoUsd, reserva_usada: s.reservaUsada ?? null, sinais_do_instagram: contarSinais(sinais) });
}

// --------------------------------------------------------------- hype e trending (21/10/2026)

/** Notícias por assunto + recência (públicas): cache curto na memória desta instância. */
const cacheDasNoticias = new CacheCurto<Noticia[]>(CACHE_DAS_NOTICIAS_MS);
/** Notas do Jev das datas do hype por cliente + lista: 6 h na memória (o Jev é cobrado uma vez). */
const cacheDasNotasDoHype = new CacheCurto<Record<string, { nota: number | null; nivel: string | null }>>(6 * 3_600_000, 300);

/** Leve: quem é o cliente para o nicho (cadastro, contexto da marca e o "em alta no nicho" da leitura mais recente). */
/**
 * 23/10: o perfil de mistura de formatos do cliente (mistura-do-nicho.ts). O Jev escolhe pelo negócio, segmento,
 * oferta e público (Choice, cobrado na carteira); sem ele, a regra por palavras. Nunca lança.
 */
async function misturaDoCliente(
  servico: SupabaseClient,
  clientId: string,
  cobranca: { referencia: { tipo: string; id: string }; criadoPor: string },
): Promise<{ perfil: PerfilDeMistura; fonte: "jev" | "regra"; formatoDoPerfil: string; custo: number }> {
  const [n, formatoDoPerfil] = await Promise.all([
    nichoDoCliente(servico, clientId).catch(() => null),
    lerFormatoDoPerfil(servico, clientId),
  ]);
  const textos = [n?.segmento, n?.negocio, n?.produtos, n?.nome];
  if (!n || !textos.some((t) => t && String(t).trim())) return { perfil: perfilPorRegra(...textos), fonte: "regra", formatoDoPerfil, custo: 0 };
  try {
    const r = await jevPerguntar({
      state: { cliente: { nome: n.nome, segmento: n.segmento, negocio: n.negocio, produtos: n.produtos, publico: n.publico } },
      questions: { perfil: perguntaDaMistura() },
    }, { timeoutMs: JEV_DO_PEDIDO_MS });
    const cobrado = await cobrarJev(r, { clientId, tarefa: "calendario", referencia: cobranca.referencia, criadoPor: cobranca.criadoPor }).catch(() => null);
    return { ...perfilDaResposta(r.answers.perfil, ...textos), formatoDoPerfil, custo: cobrado?.custoUsd ?? 0 };
  } catch (e) {
    console.error("[agente-calendario] mistura do nicho sem Jev", { codigo: e instanceof JevErro ? e.codigo : "jev_falhou" });
    return { perfil: perfilPorRegra(...textos), fonte: "regra", formatoDoPerfil, custo: 0 };
  }
}

async function nichoDoCliente(servico: SupabaseClient, clientId: string) {
  const [perfil, kit, org, hypes] = await Promise.all([
    servico.from("profiles").select("full_name, company_name").eq("id", clientId).maybeSingle(),
    servico.from("cliente_kit_marca").select("contexto").eq("client_id", clientId).maybeSingle(),
    servico.from("commercial_organizations").select("segment").eq("client_id", clientId).not("segment", "is", null).limit(1),
    servico.from("mesa_hypes").select("itens").eq("client_id", clientId).order("semana", { ascending: false }).limit(1),
  ]);
  const p = perfil.data as { full_name: string | null; company_name: string | null } | null;
  const contexto = ((kit.data as { contexto?: Record<string, unknown> | null } | null)?.contexto ?? {}) as Record<string, unknown>;
  const segmento = ((org.data ?? []) as Array<{ segment: string | null }>)[0]?.segment ?? null;
  const itens = (((hypes.data ?? []) as Array<{ itens: unknown }>)[0]?.itens ?? []) as Array<{ tipo?: string; titulo?: string }>;
  const titulosDoNicho = Array.isArray(itens) ? itens.filter((h) => h && h.tipo === "nicho").map((h) => h.titulo) : [];
  const curto = (v: unknown) => (typeof v === "string" ? v.slice(0, 1200) : v == null ? null : JSON.stringify(v).slice(0, 1200));
  return {
    nome: p?.company_name?.trim() || p?.full_name?.trim() || "Cliente",
    segmento,
    negocio: curto(contexto.negocio),
    publico: curto(contexto.publico),
    produtos: curto(contexto.produtos),
    sugeridos: assuntosDoNicho({ segmento, contexto, titulosDoNicho }),
  };
}

async function noticiasDoGoogle(assunto: string, recencia: ReturnType<typeof recenciaValida>, agora: number): Promise<{ itens: Noticia[]; cache: boolean }> {
  const chave = `${assunto.toLowerCase()}|${recencia}`;
  const guardado = cacheDasNoticias.ler(chave, agora);
  if (guardado) return { itens: guardado, cache: true };
  let res: Response;
  try {
    res = await fetch(urlDoGoogleNoticias(assunto, recencia), { headers: { "Accept": "application/rss+xml, application/xml" }, signal: AbortSignal.timeout(8000) });
  } catch {
    throw new ErroHttp(502, "noticias_indisponiveis", "O Google Notícias não respondeu. Tente de novo.");
  }
  if (!res.ok) {
    await res.body?.cancel().catch(() => {});
    throw new ErroHttp(502, "noticias_indisponiveis", "O Google Notícias não respondeu. Tente de novo.");
  }
  const xml = (await res.text()).slice(0, 2_000_000);
  const itens = filtrarPorRecencia(lerRssDeNoticias(xml, LIMITE_DE_NOTICIAS * 2), recencia, agora).slice(0, LIMITE_DE_NOTICIAS);
  cacheDasNoticias.guardar(chave, itens, agora);
  return { itens, cache: false };
}

/** Julgamento do Jev por cliente + lote de manchetes (10 min na memória; o Jev é cobrado uma vez). */
const cacheDoCabe = new CacheCurto<Record<string, { choice?: string; noul?: number }>>(CACHE_DAS_NOTICIAS_MS, 300);

/**
 * buscar_trending { client_id, assunto?, recencia? }: manchetes REAIS do Google Notícias (RSS público), com
 * fonte, data real e link. Sem assunto: os 2 primeiros assuntos do NICHO do cliente (segmento, contexto da
 * marca, produtos e o nicho lido), juntos. Cada manchete passa por "cabe no marketing deste cliente?" (Jev,
 * Choice serve/talvez/não serve + Noul de assunto sensível + Choice do ângulo, num pedido só); o sensível
 * também é cortado em código. Nunca inventa manchete nem data.
 */
async function buscarTrending(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const clientId = String(corpo.client_id ?? "");
  await exigirAcessoAoCliente(chamador, clientId);
  const recencia = recenciaValida(corpo.recencia);
  const nicho = await nichoDoCliente(servico, clientId);
  const pedido = assuntoValido(corpo.assunto);
  const assuntos = pedido ? [pedido] : nicho.sugeridos.slice(0, 2);
  const agora = Date.now();
  const base = { recencia, sugeridos: nicho.sugeridos, buscado_em: new Date(agora).toISOString(), fonte: "Google Notícias" };
  if (!assuntos.length) return json({ ...base, assunto: "", itens: [], sem_assunto: true, custo_usd: 0 });
  const lotes = await Promise.all(assuntos.map((a) => noticiasDoGoogle(a, recencia, agora)));
  const vistos: Record<string, true> = {};
  const juntas = lotes.flatMap((l) => l.itens)
    .filter((n) => (vistos[n.titulo.toLowerCase()] ? false : (vistos[n.titulo.toLowerCase()] = true)))
    .sort((a, b) => Date.parse(b.data) - Date.parse(a.data))
    .slice(0, LIMITE_DE_NOTICIAS);

  let respostas: Record<string, { choice?: string; noul?: number }> | null = null;
  let custo = 0;
  let jevErro: string | null = null;
  if (juntas.length) {
    const chaveDoCabe = `${clientId}|${juntas.map((n) => n.link).join("|")}`;
    respostas = cacheDoCabe.ler(chaveDoCabe, agora);
    if (!respostas) {
      try {
        const j = await jevPerguntar({
          state: { cliente: { nome: nicho.nome, segmento: nicho.segmento, negocio: nicho.negocio, publico: nicho.publico, produtos: nicho.produtos }, noticias: juntas.map((n) => ({ titulo: n.titulo, fonte: n.fonte })) },
          questions: perguntasDoCabe(juntas.length) as Record<string, PerguntaJev>,
        });
        const cobrado = await cobrarJev(j, { clientId, tarefa: "calendario", referencia: { tipo: "mesa_hypes", id: clientId }, criadoPor: chamador.userId }).catch(() => null);
        custo = cobrado?.custoUsd ?? 0;
        respostas = j.answers as Record<string, { choice?: string; noul?: number }>;
        cacheDoCabe.guardar(chaveDoCabe, respostas, agora);
      } catch (e) {
        jevErro = e instanceof JevErro ? e.codigo : "jev_falhou";
        console.error("agente-calendario: jev das notícias falhou (fica o corte em código)", { client_id: clientId, codigo: jevErro });
      }
    }
  }
  const itens = ordenarPeloCabe(julgarNoticias(juntas, respostas));
  return json({ ...base, assunto: assuntos.join(" + "), itens, cache: lotes.every((l) => l.cache), custo_usd: Math.round(custo * 1e6) / 1e6, jev_erro: jevErro });
}

/**
 * ordenar_datas_do_hype { client_id, datas: [{ id, titulo, tipo, quando }] }: o Jev (Score) diz quanto cada
 * data do calendário fixo serve a ESTE cliente. Uma pergunta por data, um pedido só. Devolve também o segmento
 * do cadastro: sem Jev, a tela separa as datas pela regra de tipo e segmento.
 */
async function ordenarDatasDoHype(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const clientId = String(corpo.client_id ?? "");
  await exigirAcessoAoCliente(chamador, clientId);
  const datas = datasParaOJev(corpo.datas);
  if (!datas.length) throw new ErroHttp(400, "sem_datas", "Mande ao menos uma data do calendário.");
  const agora = Date.now();
  const nicho = await nichoDoCliente(servico, clientId);
  const chave = `${clientId}|${datas.map((d) => d.id).join(",")}`;
  const guardado = cacheDasNotasDoHype.ler(chave, agora);
  if (guardado) return json({ notas: guardado, segmento: nicho.segmento, cache: true, custo_usd: 0 });
  const cliente = { nome: nicho.nome, segmento: nicho.segmento, negocio: nicho.negocio, publico: nicho.publico, produtos: nicho.produtos };
  const questions: Record<string, PerguntaJev> = {};
  datas.forEach((_, i) => {
    questions[`d${i}`] = { type: "score", instructions: `Quanto a data \`datas[${i}]\` serve para a marca em \`cliente\` falar com o público dela (ou vender) nessa data?`, criteria: NIVEIS_DA_DATA };
  });
  try {
    const j = await jevPerguntar({ state: { cliente, datas }, questions });
    const cobrado = await cobrarJev(j, { clientId, tarefa: "calendario", referencia: { tipo: "mesa_hypes", id: clientId }, criadoPor: chamador.userId }).catch(() => null);
    const notas: Record<string, { nota: number | null; nivel: string | null }> = {};
    datas.forEach((d, i) => {
      const n = notaScore(j.answers[`d${i}`]);
      notas[d.id] = { nota: notaDe0a10(n, NIVEIS_DA_DATA.length), nivel: n == null ? null : ROTULO_DO_NIVEL_DA_DATA[Math.max(0, Math.min(NIVEIS_DA_DATA.length - 1, Math.round(n)))] };
    });
    cacheDasNotasDoHype.guardar(chave, notas, agora);
    return json({ notas, segmento: nicho.segmento, cache: false, custo_usd: cobrado?.custoUsd ?? 0 });
  } catch (e) {
    const codigo = e instanceof JevErro ? e.codigo : "jev_falhou";
    console.error("agente-calendario: jev das datas do hype falhou", { client_id: clientId, codigo });
    return json({ notas: {}, segmento: nicho.segmento, jev_erro: codigo, custo_usd: 0 });
  }
}

// --------------------------------------------------------------- campanhas

const ESQUEMA_CAMPANHA = {
  nome: "campanha",
  schema: obj({
    nome: S("string"),
    objetivo: S("string"),
    conceito: S("string"),
    resposta: S("string"),
    identidade: obj({
      tema_visual: S("string"),
      paleta_apoio: { type: "array", items: obj({ nome: S("string"), hex: S("string") }) },
      tipografia: S("string"),
      elementos: S("string"),
      tom: S("string"),
      selo: obj({ texto: S("string"), descricao: S("string") }),
    }),
    briefing: ESQUEMA_BRIEFING,
    itens: { type: "array", items: ESQUEMA_ITEM },
    plano_imagens: ESQUEMA_PLANO_IMAGENS,
  }),
};

/** 21/10/2026: a criação com stories na mistura pede também a sequência de cada story. */
const ESQUEMA_CAMPANHA_COM_STORIES = {
  nome: "campanha",
  schema: obj({
    ...ESQUEMA_CAMPANHA.schema.properties,
    stories: { type: "array", items: obj({ data: S("string"), etapa: S("string"), tema: S("string"), gancho: S("string"), telas: { type: "array", items: S("string") } }) },
  }),
};

function normalizarIdentidade(bruto: unknown, antes: { tipo?: unknown; marca_id?: unknown } | null = null): Record<string, unknown> {
  const o = (bruto ?? {}) as Record<string, any>;
  const HEX = /^#[0-9a-f]{6}$/i;
  // Frente AE: o tipo e a marca (Acerbi ou CME) moram na identidade; o modelo não os devolve, então os de antes ficam.
  const tipo = tipoValido(o.tipo) ?? tipoValido(antes?.tipo);
  const marcaId = typeof antes?.marca_id === "string" && UUID.test(antes.marca_id) ? antes.marca_id : null;
  return {
    ...(tipo ? { tipo } : {}),
    ...(marcaId ? { marca_id: marcaId } : {}),
    tema_visual: texto(o.tema_visual, 1200),
    paleta_apoio: (Array.isArray(o.paleta_apoio) ? o.paleta_apoio : [])
      .map((p: any) => ({ nome: texto(p?.nome, 40), hex: texto(p?.hex, 7).toUpperCase() }))
      .filter((p: { hex: string }) => HEX.test(p.hex))
      .slice(0, 4),
    tipografia: texto(o.tipografia, 400),
    elementos: texto(o.elementos, 800),
    tom: texto(o.tom, 400),
    selo: { texto: texto(o.selo?.texto, 60), descricao: texto(o.selo?.descricao, 600) },
  };
}

/**
 * Frente AE: o tipo da campanha pelo pedido (Choice do Jev, centavos). Sem o
 * Jev ou com pouca confiança, fica sem tipo e o estrategista segue o pedido.
 */
async function tipoDaCampanhaPeloJev(
  clientId: string,
  pedido: string,
  hype: unknown,
  userId: string,
): Promise<{ tipo: TipoDeCampanha | null; por: "jev" | null }> {
  try {
    const r = await jevPerguntar({ state: { pedido, hype: hype ?? null }, questions: { tipo: perguntaDoTipoDaCampanha() as PerguntaJev } });
    await cobrarJev(r, { clientId, tarefa: "calendario", referencia: { tipo: "mesa_campanha", id: clientId }, criadoPor: userId }).catch(() => null);
    const tipo = tipoPelaResposta(r.answers.tipo);
    return { tipo, por: tipo ? "jev" : null };
  } catch (e) {
    if (!(e instanceof JevErro)) console.error("[agente-calendario] tipo da campanha pelo Jev falhou", { erro: e instanceof Error ? e.name : "desconhecido" });
    return { tipo: null, por: null };
  }
}

/**
 * campanha_criar { client_id, pedido, periodo_inicio?, periodo_fim?, quantidade?,
 * anexos?, referencias_ids?, hype? }: o estrategista cria a campanha inteira
 * (nome, conceito, identidade do tema com selo, e os conteúdos) numa proposta
 * pronta para gravar. Os conteúdos gravados chegam ao Estúdio com a campanha.
 */
async function campanhaCriar(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const clientId = String(corpo.client_id ?? "");
  await exigirAcessoAoCliente(chamador, clientId);
  const pedidoTexto = texto(corpo.pedido, 4000);
  if (!pedidoTexto) throw new ErroHttp(400, "pedido_vazio", "Descreva a campanha (tema, ocasião, oferta).");
  // 22/10/2026: as fases e as datas saem da linha do tempo (código), pelo esquema da ocasião.
  const hypeDaLinha = corpo.hype && typeof corpo.hype === "object" ? String((corpo.hype as Record<string, unknown>).titulo ?? "") : "";
  // 04/12/2026: a ocasião nomeada no título vale sobre a citada no pedido (Natal no título, Black no pedido: Natal).
  // Sem ocasião no título (a rota MCP não manda nome), vale a declarada no começo do pedido ("Campanha de Natal ...").
  const esquemaDaLinha = esquemaDaCampanha(`${texto(corpo.nome, 120)} ${pedidoTexto} ${hypeDaLinha}`, tipoValido(corpo.tipo), texto(corpo.nome, 120), pedidoTexto);
  const linha = linhaDaCriacao(corpo, esquemaDaLinha.id, hojeSaoPaulo());
  const inicio = linha.inicio;
  const fim = linha.fim;
  if (diasEntre(inicio, fim) > 62) throw new ErroHttp(400, "periodo_longo", "Campanha de até 2 meses por vez.");
  const uteis = diasUteisDoPeriodo(inicio, fim, await fimDeSemanaDoCliente(servico, clientId));
  if (!uteis.length) throw new ErroHttp(400, "periodo_sem_dia_util", "O período não tem nenhum dia de segunda a sexta.");
  // 21/10/2026: a mistura de formatos escolhida na tela manda na quantidade e no formato de cada conteúdo.
  const formatos = formatosDaCampanha(corpo.formatos);
  const naSerie = formatos ? formatos.posts + formatos.carrosseis + formatos.videos : 0;
  const quantidade = formatos && naSerie
    ? naSerie
    : Number.isInteger(Number(corpo.quantidade)) && Number(corpo.quantidade) >= 1 && Number(corpo.quantidade) <= 12 ? Number(corpo.quantidade) : null;
  const referencias = (Array.isArray(corpo.referencias_ids) ? corpo.referencias_ids : []).map(String).filter((r) => /^(g:)?[0-9a-f-]{36}$/i.test(r)).slice(0, 8);
  const hype = corpo.hype && typeof corpo.hype === "object" ? corpo.hype : null;
  // Briefing e imagens que a equipe já definiu no formulário (valem sobre o que o estrategista sugerir).
  const briefingDaEquipe = normalizarBriefing(corpo.briefing);
  const imagensPedidas = normalizarImagensDaCampanha(corpo.imagens);

  // Frente AE: o tipo escolhido na tela; sem escolha, o Jev lê o pedido (junto com as outras leituras).
  const tipoPedidoP: Promise<{ tipo: TipoDeCampanha | null; por: "equipe" | "jev" | null }> = tipoValido(corpo.tipo)
    ? Promise.resolve({ tipo: tipoValido(corpo.tipo), por: "equipe" as const })
    : tipoDaCampanhaPeloJev(clientId, pedidoTexto, hype, chamador.userId);
  const [ctx, anexosLidos, projectId, fotosAchadas] = await Promise.all([
    montarContexto(servico, clientId, inicio, fim, marcaDaChamada(servico, clientId, corpo)),
    baixarAnexos(servico, clientId, corpo.anexos),
    projetoSocialDoCliente(servico, clientId, marcaDaChamada(servico, clientId, corpo)),
    fotosDoAcervoPorId(servico, clientId, imagensPedidas.map((i) => i.imagem_id)),
  ]);
  const fotos = imagensPedidas
    .map((imagem) => ({ imagem, foto: fotosAchadas.find((f) => f.id === imagem.imagem_id) }))
    .filter((x): x is { imagem: ImagemDaCampanha; foto: FotoDaCampanha } => !!x.foto);
  const imagensValidas = fotos.map((x) => x.imagem);
  // As fotos da campanha vão à vista do estrategista (reduzidas, poucas ao mesmo tempo), antes dos anexos do pedido.
  const lidas = await lerAosPoucos(fotos, (x, i) => fotoParaLeitura(servico, x.foto, `F${i + 1}`));
  const fotosNoTeto = imagensNoTetoDaChamada(lidas);
  const cabem = new Set(fotosNoTeto.ficam);
  const codigos = new Map<string, string>();
  const fotosVistas: { imagem: ImagemDaCampanha; foto: FotoDaCampanha }[] = [];
  const imagensDaChamada: ImagemEntrada[] = [];
  lidas.forEach((img, i) => {
    if (!img || !cabem.has(i)) return;
    fotosVistas.push(fotos[i]);
    codigos.set(`F${fotosVistas.length}`, fotos[i].foto.id);
    imagensDaChamada.push({ ...img, nome: `F${fotosVistas.length}.${img.mime.split("/")[1]}` });
  });
  // Os anexos vão depois das fotos, no que sobrou do teto de 24 MB da chamada.
  const anexos = anexosDepoisDe(anexosLidos, base64DasImagens(imagensDaChamada));
  anexos.imagens.forEach((img) => imagensDaChamada.push(img));
  const avisosDasImagens = [avisoDasImagensDeFora(fotosNoTeto, "foto"), anexos.aviso].filter((a): a is string => !!a);
  const { modelo, raciocinio } = await resolverModelo(corpo.modelo_id, corpo.raciocinio ?? "medium");

  // O id nasce antes: o uso de IA fica ligado à campanha, não ao cliente.
  const campanhaId = crypto.randomUUID();
  const tipoDaCriacao = await tipoPedidoP;
  const blocoDoTipo = blocoDoTipoParaOEstrategista(tipoDaCriacao.tipo);
  // As vagas das peças pela linha (a primeira é introdução, a última encerramento; posts por dia do cliente).
  const nVagas = quantidade ?? pecasPadraoDaLinha(linha);
  const doCalendario = vagasDasPecas(linha, nVagas, { porDia: ctx.regraDoDia.porDia, ocupacao: ocupacaoComumPorDia(ctx) });
  const vagasDaSerie: VagaDaPeca[] = doCalendario.vagas;
  const avisosDaLinha = linha.avisos.concat(doCalendario.avisos);
  // 22/10/2026: "O que o mercado está fazendo" (opcional, custo antes na tela) e o bloco comercial da campanha.
  // 04/12/2026: o esquema da criação manda também no mercado e no bloco comercial (o que vai gravado em briefing.esquema).
  const esquemaDaCriacao = esquemaDaLinha.id !== "promocional" ? esquemaDaLinha : esquemaDaCampanha(`${texto(corpo.nome, 120)} ${pedidoTexto} ${hypeDaLinha}`, tipoDaCriacao.tipo, texto(corpo.nome, 120), pedidoTexto);
  const mercadoP = corpo.mercado === true
    ? pesquisarMercado(servico, { clientId, campanhaId, nome: texto(corpo.nome, 120), pedido: pedidoTexto, tipo: tipoDaCriacao.tipo, esquema: esquemaDaCriacao.id, ctx, userId: chamador.userId, modeloId: corpo.modelo_id }).catch((e) => (registrarFalha("agente-calendario: pesquisa de mercado falhou", e), { mercado: null, custo: 0 }))
    : Promise.resolve({ mercado: null as MercadoDaCampanha | null, custo: 0 });
  const doMercado = await mercadoP;
  const tomEscolhido = tomDaCampanha((corpo.briefing && typeof corpo.briefing === "object" ? (corpo.briefing as Record<string, unknown>).tom_da_campanha : null) ?? corpo.tom_da_campanha);
  const blocoComercial = blocoComercialDaCampanha({ nome: texto(corpo.nome, 120), pedido: `${pedidoTexto} ${esquemaDaCriacao.palavras[0]}`, briefing: { ...briefingDaEquipe, tom_da_campanha: tomEscolhido, esquema: esquemaDaCriacao.id, ...(doMercado.mercado ? { mercado: doMercado.mercado } : {}) }, identidade: { tipo: tipoDaCriacao.tipo } }, ctx);
  const pedido = `${contextoEmTexto(ctx, { inicio, fim, parametros: {} })}

PEDIDO DE CAMPANHA DA EQUIPE: ${pedidoTexto}

${blocoComercial}

${blocoDaLinhaDoTempo(linha)}
${blocoDoTipo ? `
${blocoDoTipo}
` : ""}${hype ? `\nA campanha nasce deste assunto em alta: ${JSON.stringify(hype)}\n` : ""}${briefingVazio(briefingDaEquipe) ? "" : `\nBRIEFING QUE A EQUIPE JÁ DEFINIU (mantenha exatamente e complete o que faltar):\n${JSON.stringify(briefingDaEquipe)}\n`}${fotosVistas.length ? `\nFOTOS DA CAMPANHA escolhidas pela equipe (vêm nesta ordem, antes de qualquer outra imagem; cite pelo código):\n${JSON.stringify(catalogoDasFotos(fotosVistas))}\n` : ""}${anexos.imagens.length ? `\nDepois ${fotosVistas.length ? "das fotos da campanha" : "do texto"}, a equipe anexou ${anexos.imagens.length} imagem(ns) de referência ou material da campanha; use com fidelidade.\n` : ""}${notaDoSistema(avisosDasImagens.join(" ") || null)}
TAREFA: crie a campanha completa para ${inicio} a ${fim}. Nada genérico: cada parte fala do produto em foco, da oferta e do público deste cliente.
- nome: nome curto e memorável da campanha (é o tema, não o nome da marca).
- objetivo: o resultado de negócio que a campanha busca, em 1 frase.
- conceito: a grande ideia em 2 a 4 frases (o que a campanha diz, por que funciona para este público).
- briefing: produtos (1 a 3 produtos ou serviços em foco, cada um com por_que: por que este produto nesta campanha e neste período), oferta (a oferta concreta; se o pedido e o contexto não disserem, escreva "sem oferta definida" e nunca invente preço, desconto ou prazo), mensagem_central (a frase que o público precisa entender), publico (quem a campanha quer alcançar, concreto: quem é, o que quer, o que trava), provas (1 a 4 provas reais do contexto: depoimentos, números, garantias; nunca invente; sem prova real, lista vazia), tom (como a campanha fala), cta (a ação principal pedida).
- identidade: a identidade visual DO TEMA, que vive dentro da marca: tema_visual (clima, fotografia, composição recorrente em 3 a 5 frases), paleta_apoio (1 a 3 cores de apoio em hex que harmonizam com a paleta da marca, nunca substituindo a principal), tipografia (como o título da campanha aparece), elementos (grafismos, formas, selo, texturas), tom (como a campanha fala), selo (texto curto do selo ou logo do tema, até 4 palavras, e a descricao visual do selo).
- itens: exatamente ${vagasDaSerie.length} conteúdos, um para cada vaga abaixo e NA ORDEM das vagas (a data e a etapa de cada um já estão decididas: copie a data e a etapa da vaga),${formatos && naSerie ? ` nesta mistura de formatos: ${formatos.posts} com formato "estatico" (post de arte única), ${formatos.carrosseis} com formato "carrossel" e ${formatos.videos} com formato "video" (Reels: preencha video com estilo, prompt, narracao e referencias; cards vazio);` : ""} cada um fazendo o papel da sua fase, sem repetir estrutura:
${vagasDaSerie.map((v, k) => `  vaga ${k + 1}: data ${v.data}, etapa ${v.etapa} (${v.nome}): ${v.papel}`).join("\n")}
  Cada conteúdo mostra o produto em foco e serve à mensagem central.${fotosVistas.length ? ' Quando uma lâmina usar uma foto da campanha, a ilustracao dela começa com "Foto real: <nome da foto>" e diz o enquadramento.' : ""}
${formatos && formatos.stories ? `- stories: exatamente ${formatos.stories} sequências de stories espalhadas nas fases (aquecimento, lançamento, urgência, encerramento), cada uma com data (AAAA-MM-DD, de segunda a sexta no período), etapa, tema, gancho e telas (3 a 5 textos curtos, um por tela, o último com a ação).
` : ""}- plano_imagens: ${fotosVistas.length ? "qual foto da campanha vai em qual lâmina e por quê." : "sem fotos da campanha: analise e pecas vazias; nas lacunas, as fotos que a equipe deveria trazer."}
- resposta: 1 a 3 frases com o resumo da campanha para a equipe.
${REGRAS_DOS_ITENS}
${REGRAS_DO_PLANO_DE_IMAGENS}`;

  const s = await chamarTexto({
    clientId,
    tarefa: "calendario",
    agente: AGENTE,
    modeloId: modelo.id,
    timeoutMs: TIMEOUT_CALENDARIO_MS,
    sistema: sistemaDoCalendario(ctx, "campanha"),
    metodo: await metodoDaGeracao(servico),
    mensagens: [{ papel: "usuario", conteudo: pedido, imagens: imagensDaChamada.length ? imagensDaChamada : undefined }],
    raciocinio,
    esquemaJson: formatos && formatos.stories ? ESQUEMA_CAMPANHA_COM_STORIES : ESQUEMA_CAMPANHA,
    referencia: { tipo: "mesa_campanha", id: campanhaId },
    criadoPor: chamador.userId,
  });
  const r = (s.json ?? {}) as Record<string, unknown>;
  // Na ordem do modelo (o plano cita o conteúdo pela posição); a lista gravada sai por data.
  const naOrdem = (Array.isArray(r.itens) ? r.itens : []).slice(0, 12).map((bruto, i) => {
    const item = normalizarItem(bruto, uteis);
    item.tema_id = `c${i + 1}`;
    // A data e a etapa são as da vaga (código), nunca as do modelo.
    const vaga = vagasDaSerie[i];
    if (vaga) {
      item.data = vaga.data;
      item.etapa = vaga.etapa;
    }
    (item as Item & { campanha_id?: string }).campanha_id = campanhaId;
    return item;
  });
  const itens = naOrdem.filter((i) => i.tema).sort((a, b) => a.data.localeCompare(b.data));
  if (!itens.length) throw new ErroHttp(502, "campanha_sem_itens", "O estrategista não devolveu os conteúdos da campanha. Tente de novo.", { uso_id: s.usoId });

  const briefingJunto = juntarBriefing(normalizarBriefing(r.briefing), briefingDaEquipe);
  // A mistura e os stories planejados ficam no briefing (a tela lê a mistura e manda cada story para a aba Stories).
  const vagasDosStories = formatos && formatos.stories ? vagasDasPecas(linha, formatos.stories, { porDia: 3 }).vagas : [];
  const storiesFeitos = formatos && formatos.stories ? storiesDaCampanha(r.stories).slice(0, formatos.stories).map((x, i) => ({ ...x, tema_id: `s${i + 1}`, ...(vagasDosStories[i] ? { data: vagasDosStories[i].data, etapa: vagasDosStories[i].etapa } : { data: x.data && x.data >= inicio && x.data <= fim ? x.data : uteis[0] }) })) : [];
  const briefing: BriefingDaCampanha = {
    ...briefingJunto,
    ...(formatos ? { formatos } : {}),
    ...(storiesFeitos.length ? { stories: storiesFeitos } : {}),
    tom_da_campanha: tomEscolhido,
    esquema: esquemaDaCriacao.id,
    ...(doMercado.mercado ? { mercado: doMercado.mercado } : {}),
    linha_do_tempo: { ...linha, avisos: avisosDaLinha.slice(0, 6) },
  };
  // Plano de imagens: o do estrategista, decidido pelo Jev onde há mais de uma candidata.
  let plano: PlanoDeImagens | null = null;
  let custoJev = 0;
  if (fotosVistas.length) {
    const base = normalizarPlanoDeImagens(
      r.plano_imagens,
      codigos,
      naOrdem.map((i) => (i.tema ? i : { ...i, tema_id: "", cards: [] })),
      { assinatura: assinaturaDoPlano(imagensValidas, itens), fonte: "campanha" },
    );
    base.pecas = base.pecas.filter((p) => p.tema_id);
    const decidido = await decidirFotosComJev(base, {
      campanha: { nome: texto(r.nome, 120), objetivo: texto(r.objetivo, 600), briefing },
      fotos: descricoesDasFotos(base, fotosVistas),
      itens,
    }, { clientId, campanhaId, criadoPor: chamador.userId });
    plano = decidido.plano;
    custoJev = decidido.custo;
  } else {
    const lacunas = (r.plano_imagens as Record<string, unknown> | undefined)?.lacunas;
    const soLacunas = (Array.isArray(lacunas) ? lacunas : []).map((l) => texto(l, 300)).filter(Boolean).slice(0, 8);
    if (soLacunas.length) {
      plano = {
        gerado_em: new Date().toISOString(), assinatura: assinaturaDoPlano([], itens), fonte: "campanha",
        resumo: "", analise: [], pecas: [], lacunas: soLacunas, jev_erro: null,
      };
    }
  }
  const custoTotal = Math.round((s.custoUsd + custoJev + doMercado.custo) * 1e6) / 1e6;
  // 12/10/2026: legendas conferidas pelo Jev antes de gravar (avisos no item, nunca reescrita).
  await conferirLegendasComJev(servico, itens, { clientId, criadoPor: chamador.userId });

  const { data: proposta, error: erroProposta } = await servico
    .from("calendario_propostas")
    .insert({
      client_id: clientId,
      project_id: projectId,
      periodo_inicio: inicio,
      periodo_fim: fim,
      parametros: { origem: "campanha", campanha_id: campanhaId, modelo: modelo.id },
      status: "pronta",
      diagnostico: texto(r.conceito, 4000) || null,
      temas: [],
      itens,
      task_ids: [],
      criado_por: chamador.userId,
    })
    .select("*")
    .single();
  if (erroProposta || !proposta) throw new ErroHttp(503, "proposta_nao_gravada", "A campanha foi escrita, mas os conteúdos não foram guardados.", { uso_id: s.usoId });

  const linhaDaCampanha: Record<string, unknown> = {
    id: campanhaId,
    client_id: clientId,
    // 21/10/2026: o nome escrito na tela (a semente do Mês) vale sobre o sugerido pelo estrategista.
    nome: texto(corpo.nome, 120) || texto(r.nome, 120) || "Campanha",
    pedido: pedidoTexto,
    objetivo: texto(r.objetivo, 600) || null,
    periodo_inicio: inicio,
    periodo_fim: fim,
    conceito: texto(r.conceito, 2000) || null,
    // A campanha nasce na marca aberta (Acerbi ou CME): as mesas só a mostram nela.
    identidade: normalizarIdentidade(r.identidade, { tipo: tipoDaCriacao.tipo, marca_id: (await marcaDaChamada(servico, clientId, corpo).catch((e) => (registrarFalha("agente-calendario: marcaDaChamada falhou", e), null)))?.id ?? null }),
    referencias_ids: referencias,
    proposta_id: proposta.id,
    status: "planejada",
    custo_usd: custoTotal,
    criado_por: chamador.userId,
  };
  let { data: campanha, error } = await servico
    .from("mesa_campanhas")
    .insert({ ...linhaDaCampanha, briefing, imagens: imagensValidas, plano_imagens: plano })
    .select("*")
    .single();
  if (error && faltaColunaNova(error)) {
    // SQL de 25/09 ainda não aplicado: a campanha nasce sem briefing, imagens e plano (a resposta paga não se perde).
    console.error("[agente-calendario] mesa_campanhas sem as colunas de 25/09; gravando sem briefing e imagens", { campanha_id: campanhaId });
    ({ data: campanha, error } = await servico.from("mesa_campanhas").insert(linhaDaCampanha).select("*").single());
  }
  if (error || !campanha) {
    // Sem campanha, a proposta não fica órfã na lista.
    await servico.from("calendario_propostas").update({ status: "descartada" }).eq("id", proposta.id).eq("client_id", clientId);
    throw new ErroHttp(503, "campanha_nao_gravada", "A campanha foi escrita, mas não foi guardada. Tente de novo.", { uso_id: s.usoId });
  }

  // O pedido e o resumo viram a primeira conversa da campanha (a resposta paga não se perde).
  try {
    const conversaId = await conversaDaCampanha(servico, campanha as Campanha, chamador.userId);
    await registrarMensagens(servico, conversaId, clientId, [
      { papel: "usuario", conteudo: pedidoTexto },
      { papel: "agente", conteudo: respostaComAvisos(texto(r.resposta, 2000) || "Campanha criada.", avisosDasImagens), uso_id: s.usoId, anexos: [{ proposta_id: proposta.id }] },
    ]);
  } catch (e) {
    console.error("[agente-calendario] conversa inicial da campanha nao gravada", { campanha_id: campanhaId, erro: String(e) });
  }

  return json({ campanha, proposta, resposta: respostaComAvisos(texto(r.resposta, 2000), avisosDasImagens), avisos: avisosDasImagens.concat(avisosDaLinha), linha_do_tempo: linha, tipo: tipoDaCriacao.tipo, tipo_por: tipoDaCriacao.por, project_id: projectId, custo_usd: custoTotal, saldo_usd: s.saldoUsd, reserva_usada: s.reservaUsada ?? null });
}

const ESQUEMA_AJUSTE_CAMPANHA = {
  nome: "ajuste_da_campanha",
  schema: obj({
    resposta: S("string"),
    nome: S("string"),
    objetivo: S("string"),
    conceito: S("string"),
    identidade: ESQUEMA_CAMPANHA.schema.properties.identidade,
    briefing: ESQUEMA_BRIEFING,
  }),
};

/** campanha_ajustar { campanha_id, mensagem }: muda nome, conceito e identidade pelo pedido (os conteúdos se ajustam em conversar da proposta). */
async function campanhaAjustar(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const c = await carregarCampanha(servico, corpo.campanha_id);
  await exigirAcessoAoCliente(chamador, c.client_id);
  const mensagem = texto(corpo.mensagem, 3000);
  if (!mensagem) throw new ErroHttp(400, "mensagem_vazia", "Escreva o ajuste que você quer na campanha.");
  const { modelo, raciocinio } = await resolverModelo(corpo.modelo_id, corpo.raciocinio ?? "low");
  const s = await chamarTexto({
    clientId: c.client_id,
    tarefa: "conversa",
    agente: AGENTE,
    modeloId: modelo.id,
    timeoutMs: TIMEOUT_CALENDARIO_MS,
    sistema: `Você é o estrategista da agência ajustando uma campanha já criada. Mantenha tudo o que o pedido não manda mudar. Português do Brasil, sem travessões. Responda só com o JSON pedido.`,
    mensagens: [{ papel: "usuario", conteudo: `CAMPANHA ATUAL:\n${JSON.stringify(resumoDaCampanha(c))}\n\n${blocoComercialDaCampanha(c, null)}\n\nPEDIDO: ${mensagem}\n\nDevolva a campanha completa atualizada (nome, objetivo, conceito, identidade, briefing) e em resposta o que mudou.` }],
    raciocinio,
    esquemaJson: ESQUEMA_AJUSTE_CAMPANHA,
    metodo: await metodoDaGeracao(servico, "ajustar"),
    referencia: { tipo: "mesa_campanha", id: c.id },
    criadoPor: chamador.userId,
  });
  const r = (s.json ?? {}) as Record<string, unknown>;
  const { data, error } = await servico
    .from("mesa_campanhas")
    .update({
      nome: texto(r.nome, 120) || c.nome,
      objetivo: texto(r.objetivo, 600) || c.objetivo,
      conceito: texto(r.conceito, 2000) || c.conceito,
      identidade: r.identidade ? normalizarIdentidade(r.identidade, (c.identidade ?? null) as Record<string, unknown> | null) : c.identidade,
      // Só com a coluna no banco (select * da campanha a traz); antes do SQL de 25/09 fica de fora.
      ...(c.briefing !== undefined && r.briefing ? { briefing: { ...extrasDoBriefing(c.briefing), ...normalizarBriefing(r.briefing) } } : {}),
    })
    .eq("id", c.id)
    .eq("client_id", c.client_id)
    .select("*")
    .single();
  if (error || !data) throw new ErroHttp(503, "campanha_nao_salva", "O ajuste foi feito, mas não foi salvo.", { uso_id: s.usoId });
  await somarCustoDaCampanha(servico, c.id, c.client_id, s.custoUsd);
  (data as Campanha).custo_usd = Math.round((Number((data as Campanha).custo_usd) + s.custoUsd) * 1e6) / 1e6;
  return json({ campanha: data, resposta: texto(r.resposta, 2000) || "Campanha ajustada.", custo_usd: s.custoUsd, saldo_usd: s.saldoUsd });
}

/**
 * campanha_selo { campanha_id }: contrato antigo (uma opção gerada e já
 * escolhida). Frente SEL (30/09): o selo mora em selo-da-campanha.ts, com
 * versões, 4 caminhos (gerar, pronto, enviado, logo), Melhorar e referências.
 */

// ------------------------------------------------- conversa da campanha

const REF_CAMPANHA = "mesa_campanha";

const ESQUEMA_CONVERSA_CAMPANHA = {
  nome: "conversa_da_campanha",
  // Frente AG1 (29/09): período, situação e tipo mudam de verdade (antes o agente dizia "registrei o encerramento"
  // e nada mudava), e a regra/seguiu do aprendizado.
  schema: esquemaComAprendizado(obj({
    resposta: S("string"),
    campanha: {
      ...obj({
        nome: S("string"),
        objetivo: S("string"),
        conceito: S("string"),
        identidade: ESQUEMA_CAMPANHA.schema.properties.identidade,
        briefing: ESQUEMA_BRIEFING,
        ...CAMPOS_DA_CAMPANHA_NA_CONVERSA,
      }),
      type: ["object", "null"],
    },
    itens: { type: ["array", "null"], items: ESQUEMA_ITEM },
  })),
};

async function conversaDaCampanha(servico: SupabaseClient, c: Campanha, userId: string): Promise<string> {
  const { data } = await servico
    .from("agente_conversas")
    .select("id")
    .eq("client_id", c.client_id)
    .eq("agente", AGENTE)
    .eq("referencia_tipo", REF_CAMPANHA)
    .eq("referencia_id", c.id)
    .order("criado_em", { ascending: false })
    .limit(1);
  const existente = ((data as { id: string }[] | null) ?? [])[0]?.id;
  if (existente) return existente;
  const { data: nova, error } = await servico
    .from("agente_conversas")
    .insert({ client_id: c.client_id, agente: AGENTE, referencia_tipo: REF_CAMPANHA, referencia_id: c.id, criado_por: userId })
    .select("id")
    .single();
  if (error || !nova) throw new ErroHttp(500, "conversa_nao_criada", "Não foi possível abrir a conversa da campanha.");
  return nova.id;
}

/**
 * campanha_conversar { campanha_id, mensagem, anexos? }: o agente da campanha.
 * Aplica o pedido na campanha (nome, objetivo, conceito, identidade) e nos
 * conteúdos da proposta ligada (muda, acrescenta ou tira). Conteúdo já gravado
 * na agenda não muda por aqui: a resposta diz para ajustar no Estúdio.
 */
const ESQUEMA_CONVERSA_CAMPANHA_COM_METODO = comMetodosUsados(ESQUEMA_CONVERSA_CAMPANHA);

async function campanhaConversar(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const c = await carregarCampanha(servico, corpo.campanha_id);
  await exigirAcessoAoCliente(chamador, c.client_id);
  const mensagem = texto(corpo.mensagem, 4000);
  if (!mensagem) throw new ErroHttp(400, "mensagem_vazia", "Escreva o que você quer na campanha.");
  // Frente SEL (30/09): "melhora o selo", "usa a logo como selo", "esse selo aqui". Filtro barato e, só
  // quando fala de selo ou logo, o Jev (Choice) diz o pedido; roda junto com a leitura do contexto.
  const anexosPedidos = Array.isArray(corpo.anexos) ? corpo.anexos.length : 0;
  const intencaoPedida: Promise<IntencaoDoSelo> = falaDoSelo(mensagem)
    ? selo.intencaoDoSelo(c as unknown as CampanhaDoSelo, mensagem, anexosPedidos, chamador.userId)
    : Promise.resolve("nenhuma" as IntencaoDoSelo);

  const proposta = c.proposta_id ? await carregarProposta(servico, c.proposta_id).catch((e) => (registrarFalha("agente-calendario: carregarProposta falhou", e), null)) : null;
  const inicio = c.periodo_inicio ?? hojeSaoPaulo();
  const fim = c.periodo_fim ?? somarDias(inicio, 21);
  const uteis = diasUteisDoPeriodo(inicio, fim, await fimDeSemanaDoCliente(servico, c.client_id));
  // Com o que já está na agenda protegido item a item, a conversa pode mudar e acrescentar o resto.
  const podeMudarItens = !!proposta && proposta.status !== "descartada";

  // Frente SPP: o método da casa da conversa da campanha, escolhido pelo Jev em paralelo (nunca lança).
  const spCampanhaP = superpoderesPara(servico, { agente: "calendario.conversa", pedido: mensagem });
  const [ctx, anexos, conversaId, fotosDaCamp] = await Promise.all([
    montarContexto(servico, c.client_id, inicio, fim, marcaDaChamada(servico, c.client_id, corpo)),
    baixarAnexos(servico, c.client_id, corpo.anexos),
    conversaDaCampanha(servico, c, chamador.userId),
    fotosDaCampanha(servico, c),
  ]);
  const { modelo, raciocinio } = await resolverModelo(corpo.modelo_id, corpo.raciocinio ?? "medium");

  const [{ data: historico }, regras] = await Promise.all([
    servico
      .from("agente_mensagens")
      .select("papel, conteudo, anexos")
      .eq("conversa_id", conversaId)
      .order("criado_em", { ascending: false })
      .limit(14),
    // Frente AG1: as regras que o dono já ensinou para campanhas (evitar primeiro).
    lerRegrasDoDono(servico, c.client_id, { areas: ["campanha", "copy", "arte"], marcaId: corpo.marca_id ?? (c.identidade as Record<string, unknown> | null)?.marca_id }),
  ]);
  const intencaoDoSelo = await intencaoPedida;
  // Com o estado dos cartões (o que já mudou, o que foi desfeito): "volte o nome de antes" tem a que voltar.
  const anteriores = historicoParaOModelo(((historico ?? []) as Array<{ papel: string; conteudo: string; anexos: unknown }>).slice().reverse(), { max: 12, maxChars: 2000 });

  const pedido = `${contextoEmTexto(ctx, { inicio, fim, parametros: {} })}
${hojeParaOAgente().texto}
${blocoDasRegras(regras)}

CAMPANHA ATUAL (JSON):
${JSON.stringify({ ...resumoDaCampanha(c, fotosDaCamp), status: c.status, periodo_inicio: c.periodo_inicio, periodo_fim: c.periodo_fim })}

CONTEÚDOS DA CAMPANHA (JSON; os com "na_agenda": true já estão na agenda e NÃO MUDAM):
${JSON.stringify((proposta?.itens ?? []).map((i) => ({ ...i, na_agenda: !!i.task_id, task_id: undefined })))}

${blocoComercialDaCampanha(c, ctx)}

${blocoDaLinhaDoTempo(normalizarLinhaDoTempo(((c.briefing ?? {}) as Record<string, unknown>).linha_do_tempo))}

PEDIDO DA EQUIPE: ${mensagem}
${anexos.imagens.length ? `\nA equipe anexou ${anexos.imagens.length} imagem(ns); use o conteúdo com fidelidade.\n` : ""}${notaDoSistema(anexos.aviso)}${blocoDoSeloParaOEstrategista(intencaoDoSelo) ? `\n${blocoDoSeloParaOEstrategista(intencaoDoSelo)}\n` : ""}
${fotosDaCamp.length ? `Os conteúdos seguem o briefing e usam as imagens da campanha: a ilustracao da lâmina que usa uma delas começa com "Foto real: <nome da imagem>".
` : ""}${REGRA_DO_APRENDIZADO_NO_PROMPT}
Aplique o pedido. Devolva:
- resposta: o que você mudou ou respondeu, em até 4 frases. Só diga que mudou o que está nos campos abaixo; o painel mostra o antes e o depois de cada campo, com Desfazer.
- campanha: a campanha COMPLETA atualizada (nome, objetivo, conceito, identidade, briefing) só se algo dela mudou; senão null. periodo_inicio e periodo_fim (AAAA-MM-DD) quando o pedido mudar quando a campanha começa ou termina ("até o dia 29" = periodo_fim), senão null. status (planejada, gravada ou encerrada) quando o pedido mudar a situação, senão null. tipo (${TIPOS_DE_CAMPANHA.join(", ")}) quando o pedido mudar o tipo, senão null. Oferta, produto, preço e público moram no briefing. As imagens da campanha a equipe escolhe na tela (seção Imagens): se o pedido for trocar imagem, diga isso na resposta.
- itens: ${podeMudarItens ? `a lista COMPLETA de conteúdos atualizada só se algum conteúdo mudou, entrou ou saiu (mantenha tema_id dos que ficam; novo recebe tema_id novo; os que estão na agenda voltam iguais); senão null. Datas só de segunda a sexta entre ${inicio} e ${fim}.` : "sempre null (os conteúdos já estão na agenda; se o pedido for sobre eles, diga na resposta para ajustar no Estúdio)."}
${REGRAS_DOS_ITENS}`;

  const s = await chamarTexto({
    clientId: c.client_id,
    tarefa: "conversa",
    agente: AGENTE,
    modeloId: modelo.id,
    timeoutMs: TIMEOUT_CALENDARIO_MS,
    sistema: sistemaDoCalendario(ctx, "campanha", "conversa"),
    mensagens: [...anteriores, { papel: "usuario", conteudo: pedido, imagens: anexos.imagens.length ? anexos.imagens : undefined }],
    raciocinio,
    esquemaJson: ESQUEMA_CONVERSA_CAMPANHA_COM_METODO,
    referencia: { tipo: REF_CAMPANHA, id: c.id },
    criadoPor: chamador.userId,
    metodo: await spCampanhaP,
  });
  const r = (s.json ?? {}) as Record<string, unknown>;

  let campanha: Campanha = c;
  const nova = r.campanha && typeof r.campanha === "object" ? (r.campanha as Record<string, unknown>) : null;
  const campos: Record<string, unknown> = { atualizado_em: new Date().toISOString() };
  if (nova) {
    campos.nome = texto(nova.nome, 120) || c.nome;
    campos.objetivo = texto(nova.objetivo, 600) || c.objetivo;
    campos.conceito = texto(nova.conceito, 2000) || c.conceito;
    if (nova.identidade) campos.identidade = normalizarIdentidade(nova.identidade, (c.identidade ?? null) as Record<string, unknown> | null);
    // Só com a coluna no banco (select * da campanha a traz); antes do SQL de 25/09 fica de fora.
    if (nova.briefing && c.briefing !== undefined) campos.briefing = { ...extrasDoBriefing(c.briefing), ...normalizarBriefing(nova.briefing) };
  }
  // Frente AG1: período, situação e tipo conferidos (data válida, fim depois do começo, vocabulário fechado).
  const conferidos = camposDaCampanhaNaConversa(nova, c as unknown as CampanhaAtual);
  for (const k of ["periodo_inicio", "periodo_fim", "status"]) if (conferidos.campos[k] !== undefined) campos[k] = conferidos.campos[k];
  if (conferidos.campos.tipo !== undefined) {
    const base = { ...(((campos.identidade ?? c.identidade) ?? {}) as Record<string, unknown>) };
    base.tipo = conferidos.campos.tipo;
    campos.identidade = base;
  }
  const { data: gravada, error } = await servico
    .from("mesa_campanhas")
    .update(campos)
    .eq("id", c.id)
    .eq("client_id", c.client_id)
    .select("*")
    .single();
  if (error || !gravada) throw new ErroHttp(503, "campanha_nao_salva", "O agente respondeu, mas a campanha não foi salva.", { uso_id: s.usoId });
  campanha = gravada as Campanha;
  await somarCustoDaCampanha(servico, c.id, c.client_id, s.custoUsd);
  campanha.custo_usd = Math.round((Number(campanha.custo_usd) + s.custoUsd) * 1e6) / 1e6;

  let propostaFinal = proposta;
  if (podeMudarItens && proposta && Array.isArray(r.itens) && uteis.length) {
    const tarefaDoTema = new Map(proposta.itens.filter((i) => i.task_id).map((i) => [i.tema_id, i.task_id]));
    // Próximo id a partir do maior cN que já existiu (tirar um conteúdo não reaproveita id).
    let seq = Math.max(proposta.itens.length, ...proposta.itens.map((i) => Number(String(i.tema_id).replace(/^c/, "")) || 0));
    const usados = new Set<string>();
    const itens = r.itens.slice(0, 12).map((bruto) => {
      const item = normalizarItem(bruto, uteis);
      if (!item.tema_id || usados.has(item.tema_id)) {
        do item.tema_id = `c${++seq}`; while (usados.has(item.tema_id));
      }
      usados.add(item.tema_id);
      item.campanha_id = c.id;
      if (tarefaDoTema.has(item.tema_id)) item.task_id = tarefaDoTema.get(item.tema_id) ?? null;
      return item;
    }).filter((i) => i.tema);
    // O que já foi mandado para a agenda não muda nem sai por aqui (ajuste no Estúdio).
    const naAgenda = proposta.itens.filter((i) => i.task_id);
    const livres = manterDoAnterior(itens.filter((i) => !naAgenda.some((a) => a.tema_id === i.tema_id)), proposta.itens);
    const final = naAgenda.concat(livres).sort((a, b) => a.data.localeCompare(b.data));
    if (livres.length) propostaFinal = await salvarProposta(servico, proposta, { itens: final, status: "pronta" });
  }

  // Frente AG1 (29/09): o que mudou vira o cartão já feito (antes e depois, com Desfazer), nunca mudança calada.
  const mudancas = mudancasDaCampanha(c as unknown as CampanhaAtual, campanha as unknown as CampanhaAtual);
  const conteudosMudaram = !!proposta && !!propostaFinal && propostaFinal !== proposta;
  const feita = acaoDaConversaDaCampanha(c, mudancas, {
    userId: chamador.userId,
    conteudos: conteudosMudaram && proposta && propostaFinal
      ? { proposta_id: propostaFinal.id, itens_antes: proposta.itens as unknown[], quantos: propostaFinal.itens.length, task_ids_antes: proposta.task_ids.length }
      : null,
  });
  const avisoDasRecusas = conferidos.recusas.length ? `Não mudei: ${conferidos.recusas.join("; ")}.` : null;
  // Frente SEL: o selo na conversa. Logo e anexo vão direto (sem custo, com Desfazer); Melhorar pede Confirmar com o custo.
  const doSelo = await seloNaConversa(servico, campanha, intencaoDoSelo, mensagem, anexos.caminhos, corpo, chamador.userId);
  campanha = doSelo.campanha;
  const aprendizado = await aprenderComOPedido(servico, {
    clientId: c.client_id, mensagem, regra: regraDoModelo(r.regra), agente: "da campanha", areas: ["campanha", "copy", "arte", "geral"], areaPadrao: "campanha",
    marcaId: corpo.marca_id ?? (c.identidade as Record<string, unknown> | null)?.marca_id, userId: chamador.userId, fonte: "agente_da_campanha", historico: anteriores.slice(-4).map((m) => m.conteudo),
    cobrar: (j) => cobrarJev(j, { clientId: c.client_id, tarefa: "calendario", referencia: { tipo: REF_CAMPANHA, id: c.id }, criadoPor: chamador.userId }),
  });
  const anexoSeguidas = anexoDasRegrasSeguidas(regrasSeguidasDoModelo(r.seguiu, regras));

  const fechadoDaCampanha = await fecharComMetodo(servico, {
    usoId: s.usoId,
    metodo: await spCampanhaP,
    resposta: respostaComAvisos(texto(r.resposta, 2000) || (feita ? feita.resumo : doSelo.acao ? doSelo.acao.resumo : "Nada mudou na campanha."), [anexos.aviso, avisoDasRecusas, doSelo.aviso]),
    declarados: r.metodos_usados,
    acaoFeita: !!feita || !!(doSelo.acao && (doSelo.acao as { executada_em?: unknown }).executada_em),
    resultados: feita ? feita.resultados : null,
  });
  const resposta = fechadoDaCampanha.resposta;
  const anexosDoAgente: unknown[] = [];
  if (conteudosMudaram && propostaFinal) anexosDoAgente.push({ proposta_id: propostaFinal.id });
  if (feita) anexosDoAgente.push(feita);
  if (doSelo.acao) anexosDoAgente.push(doSelo.acao);
  if (aprendizado.anexo) anexosDoAgente.push(aprendizado.anexo);
  if (anexoSeguidas) anexosDoAgente.push(anexoSeguidas);
  if (fechadoDaCampanha.anexo) anexosDoAgente.push(fechadoDaCampanha.anexo);
  await registrarMensagens(servico, conversaId, c.client_id, [
    { papel: "usuario", conteudo: mensagem, anexos: anexos.caminhos.map((x) => ({ caminho: x })) },
    { papel: "agente", conteudo: resposta, uso_id: s.usoId, anexos: anexosDoAgente },
  ]);
  return json({ campanha, proposta: propostaFinal, resposta, acao: feita, acao_do_selo: doSelo.acao, aprendizado: aprendizado.anexo, avisos: [anexos.aviso, avisoDasRecusas, doSelo.aviso].filter(Boolean), conversa_id: conversaId, custo_usd: s.custoUsd, saldo_usd: s.saldoUsd, reserva_usada: s.reservaUsada ?? null });
}

/**
 * Frente SEL (30/09): o que o agente da campanha faz com o selo, pela intenção
 * que o Jev leu. Usar a logo ou a imagem anexada: faz na hora (sem custo) e o
 * cartão chega feito, com Desfazer. Melhorar: cartão com o custo e Confirmar.
 * Gerar opções novas: aviso para a seção Selo (a equipe escolhe entre várias).
 * Falha vira aviso na resposta e vai para o log; nada some calado.
 */
async function seloNaConversa(
  servico: SupabaseClient,
  campanha: Campanha,
  intencao: IntencaoDoSelo,
  mensagem: string,
  anexos: string[],
  corpo: Record<string, unknown>,
  userId: string,
): Promise<{ campanha: Campanha; acao: ReturnType<typeof acaoDoSeloNaConversa>; aviso: string | null }> {
  const c = campanha as unknown as CampanhaDoSelo;
  const pedido: PedidoDoSeloNaConversa = { intencao, pedido: mensagem, anexos };
  if (intencao === "usar_logo" || intencao === "usar_anexo") {
    if (intencao === "usar_anexo" && !anexos[0]) return { campanha, acao: null, aviso: "Não troquei o selo: a imagem anexada não chegou." };
    try {
      const alvo = intencao === "usar_logo"
        ? { origem: "logo", marca_id: corpo.marca_id }
        : { origem: "enviado", caminho: anexos[0], remover_fundo: true, nome: "anexo da conversa" };
      const r = await selo.usarPronto(servico, c, alvo, userId);
      const acao = acaoDoSeloNaConversa(r.campanha, pedido, {
        userId,
        feito: { versao_id: r.versao.id, rotulo: intencao === "usar_logo" ? "Logo da marca" : "Imagem anexada", selo_id_antes: r.anterior ? r.anterior.selo_id : null, aviso: r.avisos.join(" ") || null },
      });
      return { campanha: r.campanha as unknown as Campanha, acao, aviso: r.avisos.length ? r.avisos.join(" ") : null };
    } catch (e) {
      const motivo = e instanceof ErroHttp ? e.message : registrarFalha("agente-calendario: selo na conversa falhou", e, { campanha_id: c.id });
      return { campanha, acao: null, aviso: `Não troquei o selo: ${motivo}` };
    }
  }
  if (intencao === "melhorar") {
    if (!c.selo_id) return { campanha, acao: null, aviso: "A campanha ainda não tem selo para melhorar: gere as opções na seção Selo e escolha uma." };
    const custo = await selo.estimarDesenho({ modelo_id: corpo.modelo_imagem_id }).catch((e) => (registrarFalha("agente-calendario: custo do selo não estimado", e), null));
    return { campanha, acao: acaoDoSeloNaConversa(c, { ...pedido, custoUsd: custo }, { userId }), aviso: null };
  }
  if (intencao === "gerar") return { campanha, acao: null, aviso: "Para selos novos, use Gerar na seção Selo da campanha: saem 3 ou 4 opções, com o custo antes, e você escolhe." };
  return { campanha, acao: null, aviso: null };
}

/** Confirmar o Melhorar do selo pedido na conversa: desenha a versão nova e ela vira o selo (com Desfazer). */
async function melhorarSeloConfirmado(servico: SupabaseClient, chamador: Chamador, acao: { contexto?: Record<string, unknown> }, item: { alvo_id: string; para: unknown }, clientId: string, corpo: Record<string, unknown>) {
  const c = await carregarCampanha(servico, item.alvo_id);
  if (c.client_id !== clientId) throw new Error("A campanha não é deste cliente.");
  const ctx = acao.contexto || {};
  const cs = c as unknown as CampanhaDoSelo;
  const base = await selo.lerVersao(servico, cs, ctx.selo_id ?? cs.selo_id);
  const pedido = texto(item.para, 600);
  const refs = (Array.isArray(ctx.referencias) ? ctx.referencias : [])
    .map((x) => String(x))
    .filter((x) => x.startsWith(`${clientId}/`) && x.indexOf("..") < 0)
    .slice(0, 3)
    .map((caminho) => ({ caminho, papel: "estilo" as const, nota: pedido.slice(0, 200) }));
  const d = await selo.desenhar(servico, cs, { campanha_id: c.id, marca_id: corpo.marca_id }, chamador.userId, { base, pedidoDeMelhora: pedido, refsExtras: refs });
  const e = await selo.escolherSelo(servico, cs, d.versao, chamador.userId);
  return { desfazer: { selo_id_antes: e.anterior.selo_id }, ...(d.avisos.length ? { aviso: d.avisos.join(" ") } : {}) };
}

/** Desfazer do selo pedido na conversa: o selo de antes volta (o novo fica no histórico). */
async function voltarSeloDaConversa(servico: SupabaseClient, clientId: string, x: ResultadoDoItem) {
  const c = await carregarCampanha(servico, x.alvo_id);
  if (c.client_id !== clientId) throw new Error("A campanha não é deste cliente.");
  const cs = c as unknown as CampanhaDoSelo;
  const antes = (x.desfazer || {}).selo_id_antes;
  const v = typeof antes === "string" && antes ? await selo.lerVersao(servico, cs, antes) : null;
  await selo.escolherSelo(servico, cs, v);
}

// ------------------------------------ imagens, briefing e plano da campanha

/**
 * campanha_salvar { campanha_id, briefing?, imagens?, objetivo? }: grava o que
 * a equipe definiu na tela, sem IA e sem custo. Salva só o que veio (parcial):
 * briefing e imagens podem ser salvos em momentos diferentes sem um apagar o
 * outro. Cada imagem é conferida no acervo do cliente (cliente_imagens ativa,
 * do próprio cliente, e nunca referência da internet); a recusada volta em
 * `recusadas` e não entra. Resposta: { campanha, recusadas, custo_usd: 0 }.
 */
async function campanhaSalvar(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const c = await carregarCampanha(servico, corpo.campanha_id);
  await exigirAcessoAoCliente(chamador, c.client_id);
  const campos: Record<string, unknown> = {};
  let recusadas: string[] = [];
  if (corpo.briefing !== undefined) campos.briefing = normalizarBriefing({ trilha: (c.briefing ?? {}).trilha, ...(corpo.briefing as Record<string, unknown>) });
  if (typeof corpo.objetivo === "string") campos.objetivo = texto(corpo.objetivo, 600) || null;
  // 21/10/2026: nome e período na etapa Briefing da campanha (sem IA).
  if (typeof corpo.nome === "string" && texto(corpo.nome, 120)) campos.nome = texto(corpo.nome, 120);
  if (typeof corpo.conceito === "string") campos.conceito = texto(corpo.conceito, 2000) || null;
  if (corpo.periodo_inicio !== undefined || corpo.periodo_fim !== undefined) {
    const ini = typeof corpo.periodo_inicio === "string" && DATA.test(corpo.periodo_inicio) ? corpo.periodo_inicio : c.periodo_inicio;
    const fim = typeof corpo.periodo_fim === "string" && DATA.test(corpo.periodo_fim) ? corpo.periodo_fim : c.periodo_fim;
    if (!ini || !fim || fim < ini) throw new ErroHttp(400, "periodo_invalido", "O fim da campanha vem antes do início.");
    if (diasEntre(ini, fim) > 62) throw new ErroHttp(400, "periodo_longo", "Campanha de até 2 meses por vez.");
    campos.periodo_inicio = ini;
    campos.periodo_fim = fim;
  }
  // Frente AE: trocar o tipo da campanha na tela (sem IA); "nenhum" tira o tipo.
  if (corpo.tipo !== undefined) {
    const base = { ...((c.identidade ?? {}) as Record<string, unknown>) };
    const tipo = tipoValido(corpo.tipo);
    if (tipo) base.tipo = tipo;
    else delete base.tipo;
    campos.identidade = base;
  }
  if (corpo.imagens !== undefined) {
    const pedidas = normalizarImagensDaCampanha(corpo.imagens);
    const achadas = new Set((await fotosDoAcervoPorId(servico, c.client_id, pedidas.map((i) => i.imagem_id))).map((f) => f.id));
    campos.imagens = pedidas.filter((i) => achadas.has(i.imagem_id));
    recusadas = pedidas.filter((i) => !achadas.has(i.imagem_id)).map((i) => i.imagem_id);
  }
  if (!Object.keys(campos).length) throw new ErroHttp(400, "nada_para_salvar", "Nada para salvar: mande briefing, imagens, objetivo, tipo, nome ou período.");
  const { data, error } = await servico
    .from("mesa_campanhas")
    .update(campos)
    .eq("id", c.id)
    .eq("client_id", c.client_id)
    .select("*")
    .single();
  if (error && faltaColunaNova(error)) {
    throw new ErroHttp(503, "campanha_sem_colunas_novas", "O banco ainda não tem os campos de imagens e briefing da campanha. Falta aplicar o SQL de 25/09 (docs/mesa/migrations).");
  }
  if (error || !data) throw new ErroHttp(503, "campanha_nao_salva", "Não foi possível salvar a campanha. Tente de novo.");
  return json({ campanha: data, recusadas, custo_usd: 0 });
}

/**
 * campanha_arquivar { campanha_id, arquivar: boolean } (16/11/2026, sem IA e sem custo): arquiva ou
 * desarquiva. Grava arquivada_em/arquivada_por e não mexe no status, então desarquivar volta ao que
 * era. Arquivada sai da lista padrão e nunca é a campanha do mês. Repetir não muda a data original.
 * Resposta: { campanha, arquivada, custo_usd: 0 }.
 */
async function campanhaArquivar(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const c = await carregarCampanha(servico, corpo.campanha_id);
  await exigirAcessoAoCliente(chamador, c.client_id);
  if (typeof corpo.arquivar !== "boolean") throw new ErroHttp(400, "arquivar_invalido", "Mande arquivar: true para arquivar ou false para desarquivar.");
  const arquivar = corpo.arquivar;
  if (campanhaArquivada(c as { arquivada_em?: string | null }) === arquivar) return json({ campanha: c, arquivada: arquivar, sem_mudanca: true, custo_usd: 0 });
  const { data, error } = await servico
    .from("mesa_campanhas")
    .update(camposDoArquivo(arquivar, chamador.userId))
    .eq("id", c.id)
    .eq("client_id", c.client_id)
    .select("*")
    .single();
  if (error && faltaColunaDoArquivo(error)) {
    throw new ErroHttp(503, "campanha_sem_arquivo", "O banco ainda não tem o arquivo das campanhas. Falta aplicar a migration 20261116120000_mesa_campanhas_arquivar.");
  }
  if (error || !data) throw new ErroHttp(503, "campanha_nao_salva", arquivar ? "Não foi possível arquivar a campanha. Tente de novo." : "Não foi possível desarquivar a campanha. Tente de novo.");
  return json({ campanha: data, arquivada: arquivar, custo_usd: 0 });
}

/**
 * campanha_periodo { campanha_id, periodo_inicio, periodo_fim } (16/11/2026, sem IA e sem custo): troca
 * o período (AAAA-MM-DD, fim no mesmo dia ou depois, até 62 dias). Se a campanha já tem linha do tempo,
 * as fases NÃO são recalculadas aqui: volta o aviso para usar Reorganizar (campanha_reorganizar).
 * Resposta: { campanha, avisos, linha_do_tempo_desatualizada, custo_usd: 0 }.
 */
async function campanhaPeriodo(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const c = await carregarCampanha(servico, corpo.campanha_id);
  await exigirAcessoAoCliente(chamador, c.client_id);
  const periodo = validarPeriodoDaCampanha(corpo.periodo_inicio, corpo.periodo_fim);
  if (!periodo.ok) throw new ErroHttp(400, periodo.codigo, periodo.mensagem);
  const linhaDoTempo = temLinhaDoTempo(c.briefing);
  const mudou = periodo.inicio !== c.periodo_inicio || periodo.fim !== c.periodo_fim;
  const avisos = linhaDoTempo && mudou ? [AVISO_DA_LINHA_DO_TEMPO] : [];
  if (!mudou) return json({ campanha: c, avisos, linha_do_tempo_desatualizada: false, sem_mudanca: true, custo_usd: 0 });
  const { data, error } = await servico
    .from("mesa_campanhas")
    .update({ periodo_inicio: periodo.inicio, periodo_fim: periodo.fim })
    .eq("id", c.id)
    .eq("client_id", c.client_id)
    .select("*")
    .single();
  if (error || !data) throw new ErroHttp(503, "campanha_nao_salva", "Não foi possível salvar o período. Tente de novo.");
  return json({ campanha: data, avisos, linha_do_tempo_desatualizada: linhaDoTempo, custo_usd: 0 });
}

// ------------------------------------------------ tom comercial, esquema e mercado da campanha (22/10/2026)

/**
 * O bloco comercial que vai em TODO prompt da campanha (criar, conteúdos, conversa, ajuste e mudança): o tom
 * escolhido (Comercial direto por padrão), o esquema da ocasião (Black, Natal, promoção...), o nicho regulado
 * (advocacia, saúde, finanças: comercial dentro da regra) e o que o mercado está fazendo (com fonte).
 */
function blocoComercialDaCampanha(c: { nome?: string | null; pedido?: string | null; briefing?: unknown; identidade?: unknown }, ctx: { kit_marca?: unknown } | null, extra = ""): string {
  const b = (c.briefing && typeof c.briefing === "object" ? c.briefing : {}) as Record<string, unknown>;
  const kit = (ctx && ctx.kit_marca && typeof ctx.kit_marca === "object" ? ctx.kit_marca : {}) as { contexto?: Record<string, unknown> };
  const nicho = nichoRegulado(`${kit.contexto?.negocio ?? ""} ${kit.contexto?.segmento ?? ""}`);
  const tipo = (c.identidade && typeof c.identidade === "object" ? (c.identidade as Record<string, unknown>).tipo : null) as string | null;
  // 04/12/2026: o esquema válido gravado em briefing.esquema vale (campanha reaberta ou reparada); sem ele, a regra de antes.
  const esquema = esquemaPorId(b.esquema) ?? esquemaDaCampanha(`${c.nome ?? ""} ${c.pedido ?? ""} ${extra}`, tipo);
  const mercado = normalizarMercado(b.mercado);
  return [
    blocoDoTomDaCampanha(tomDaCampanha(b.tom_da_campanha), { nicho, temOferta: ofertaInformada(normalizarBriefing(b)) }),
    blocoDoEsquema(esquema),
    blocoDoMercado(mercado),
  ].filter(Boolean).join("\n\n");
}

/**
 * Pesquisa de mercado da campanha ("O que o mercado está fazendo"): campanhas reais atuais do tipo e do nicho,
 * pela pesquisa na web do motor de texto. Só entra padrão com fonte que a busca citou; sem fonte, nada.
 */
async function pesquisarMercado(servico: SupabaseClient, a: { clientId: string; campanhaId: string; nome: string; pedido: string; tipo: string | null; esquema?: unknown; ctx: Awaited<ReturnType<typeof montarContexto>>; userId: string; modeloId?: unknown }): Promise<{ mercado: MercadoDaCampanha | null; custo: number }> {
  // 04/12/2026: o esquema da criação ou o gravado em briefing.esquema vale; sem esquema válido, a regra de antes.
  const esquema = esquemaPorId(a.esquema) ?? esquemaDaCampanha(`${a.nome} ${a.pedido}`, a.tipo);
  const { modelo, raciocinio } = await resolverModelo(a.modeloId, "low", { pesquisaWeb: true });
  const kit = (a.ctx.kit_marca ?? {}) as { contexto?: Record<string, unknown> };
  const s = await chamarTexto({
    clientId: a.clientId,
    tarefa: "calendario",
    agente: AGENTE,
    modeloId: modelo.id,
    timeoutMs: TIMEOUT_CALENDARIO_MS,
    sistema: "Você pesquisa campanhas reais que marcas brasileiras estão rodando agora, para um estrategista de campanha. Só fato com link real da busca. Português do Brasil, sem travessão.",
    metodo: await metodoDaGeracao(servico),
    mensagens: [{
      papel: "usuario",
      conteudo: `Hoje é ${hojeSaoPaulo()}. Campanha: ${a.nome || a.pedido} (ocasião: ${esquema.rotulo}). Cliente: ${a.ctx.cliente.nome}; negócio: ${String(kit.contexto?.negocio ?? "")}; público: ${String(kit.contexto?.publico ?? "")}.
Pesquise na web campanhas REAIS e atuais desta ocasião neste nicho (concorrentes, marcas grandes do setor, varejo da região). Devolva:
- padroes: 3 a 5 padrões que o mercado está usando agora (o que fazem, em 1 frase), cada um com fonte (nome do site ou da marca) e link (https) de uma página real da busca.
- diferenciacao: o ângulo para ESTE cliente se diferenciar desses padrões (1 a 2 frases, ligado à oferta e ao público dele).
- evitar: 2 a 4 coisas que todo mundo está fazendo e que este cliente deve evitar.
Nada inventado: padrão sem link real da busca não entra.`,
    }],
    raciocinio,
    pesquisaWeb: true,
    esquemaJson: ESQUEMA_DO_MERCADO,
    referencia: { tipo: REF_CAMPANHA, id: a.campanhaId },
    criadoPor: a.userId,
  });
  const fontes = ((s as unknown as { fontes?: Array<{ url?: string }> }).fontes ?? []).map((f) => String(f.url || "")).filter(Boolean);
  return { mercado: mercadoComFonte(s.json, fontes, hojeSaoPaulo()), custo: s.custoUsd };
}

/** campanha_mercado { campanha_id }: pesquisa o mercado de uma campanha que já existe e grava em briefing.mercado. */
async function campanhaMercado(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const c = await carregarCampanha(servico, corpo.campanha_id);
  await exigirAcessoAoCliente(chamador, c.client_id);
  const inicio = c.periodo_inicio ?? hojeSaoPaulo();
  const ctx = await montarContexto(servico, c.client_id, inicio, c.periodo_fim ?? somarDias(inicio, 21), marcaDaChamada(servico, c.client_id, corpo));
  const tipo = ((c.identidade ?? {}) as Record<string, unknown>).tipo as string | null;
  const r = await pesquisarMercado(servico, { clientId: c.client_id, campanhaId: c.id, nome: c.nome, pedido: c.pedido ?? "", tipo, esquema: ((c.briefing ?? {}) as Record<string, unknown>).esquema, ctx, userId: chamador.userId, modeloId: corpo.modelo_id });
  await somarCustoDaCampanha(servico, c.id, c.client_id, r.custo);
  if (!r.mercado) return json({ campanha: c, mercado: null, aviso_da_acao: "A pesquisa não trouxe campanha com fonte real: nada entrou no briefing.", custo_usd: r.custo });
  const briefing = { ...((c.briefing ?? {}) as Record<string, unknown>), mercado: r.mercado };
  const { data, error } = await servico.from("mesa_campanhas").update({ briefing }).eq("id", c.id).eq("client_id", c.client_id).select("*").single();
  if (error || !data) throw new ErroHttp(503, "campanha_nao_salva", "A pesquisa foi feita, mas não foi guardada.");
  return json({ campanha: data, mercado: r.mercado, custo_usd: r.custo });
}

/** O pedido da reescrita no tom comercial (a mesma mudança planejada do agente editor). */
const PEDIDO_DA_REESCRITA_COMERCIAL = "Reescreva a campanha no tom de campanha comercial (TOM DA CAMPANHA e ESQUEMA DA CAMPANHA acima): nome com conceito puxando o tema; briefing (oferta, mensagem central, tom e CTA); e, em TODAS as peças não protegidas, tema, gancho, texto das lâminas, CTA e legenda, com problema, solução, oferta e CTA de ação direta com a urgência da fase. Nada de tom de aula. Sem inventar preço, desconto ou prazo: onde faltar a oferta, use [OFERTA A DEFINIR]. Não mexa nas peças protegidas.";

/**
 * campanha_reescrever_comercial { campanha_id, aplicar? }: planeja a reescrita no tom comercial (diff com
 * Confirmar na conversa). Com aplicar: true, aplica na hora tudo menos o protegido (peças na agenda, aprovadas
 * ou publicadas não mudam). Nunca aprova, agenda nem publica nada; as artes já geradas ficam "a refazer".
 */
async function campanhaReescreverComercial(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const planejado = await campanhaMudancaPlanejar(servico, chamador, { ...corpo, mensagem: PEDIDO_DA_REESCRITA_COMERCIAL });
  if (corpo.aplicar !== true) return planejado;
  const r = (await planejado.clone().json()) as { acao?: { id?: string } | null };
  if (!r.acao || !r.acao.id) return planejado;
  const c = await carregarCampanha(servico, corpo.campanha_id);
  const conversaId = await conversaDaCampanha(servico, c, chamador.userId);
  const { data } = await servico.from("agente_mensagens").select("id, anexos").eq("conversa_id", conversaId).eq("papel", "agente").order("criado_em", { ascending: false }).limit(5);
  const linha = ((data ?? []) as Array<{ id: string; anexos: unknown }>).filter((m) => Array.isArray(m.anexos) && (m.anexos as Array<Record<string, unknown>>).some((a) => a && a.id === r.acao!.id))[0];
  if (!linha) throw new ErroHttp(503, "mudanca_nao_achada", "A reescrita foi planejada, mas não foi achada para aplicar.");
  return await campanhaMudancaConfirmar(servico, chamador, { mensagem_id: linha.id, acao_id: r.acao.id });
}

/**
 * campanha_reescrever_comercial_interno { campanha_id, autor_id, aplicar? } (chave de serviço + x-cron-secret):
 * a mesma reescrita assinada por um usuário da equipe com acesso ao cliente (conferido como no refazer interno).
 */
async function campanhaReescreverComercialInterno(servico: SupabaseClient, corpo: Record<string, unknown>) {
  const c = await carregarCampanha(servico, corpo.campanha_id);
  const chamador = await chamadorDoAutor(servico, typeof corpo.autor_id === "string" ? corpo.autor_id : null, c.client_id);
  return await campanhaReescreverComercial(servico, chamador, { campanha_id: c.id, aplicar: corpo.aplicar === true });
}

// ------------------------------------------------ campanha em andamento: mudança planejada e versões (22/10/2026)

const AGENTE_DA_MUDANCA = "campanha.mudanca";

/** As artes da campanha no Estúdio (não arquivadas), com o tema da série e se já estão protegidas. */
async function artesDaCampanha(servico: SupabaseClient, c: Campanha): Promise<Array<{ id: string; tema_id: string; protegida: boolean; direcao: Record<string, unknown> }>> {
  const { data } = await servico
    .from("estudio_trabalhos")
    .select("id, status, direcao, aprovado_em, task_id")
    .eq("client_id", c.client_id)
    .eq("direcao->arte_rapida->>campanha_id", c.id)
    .limit(200);
  const saida: Array<{ id: string; tema_id: string; protegida: boolean; direcao: Record<string, unknown> }> = [];
  for (const t of (data ?? []) as Array<{ id: string; status: string | null; direcao: Record<string, unknown> | null; aprovado_em: string | null; task_id: string | null }>) {
    const a = (t.direcao && typeof t.direcao.arte_rapida === "object" ? t.direcao.arte_rapida : null) as Record<string, unknown> | null;
    if (!a || a.arquivada_em) continue;
    const peca = (a.peca_da_campanha && typeof a.peca_da_campanha === "object" ? a.peca_da_campanha : null) as Record<string, unknown> | null;
    const tema = peca && typeof peca.tema_id === "string" ? peca.tema_id : "";
    if (!tema) continue;
    saida.push({ id: t.id, tema_id: tema, protegida: !!(a.task_id || t.task_id || t.aprovado_em || t.status === "entregue"), direcao: t.direcao ?? {} });
  }
  return saida;
}

/** Arquiva (ou desarquiva) as artes da arte rápida: nada é apagado; a peça volta a "a refazer". */
async function marcarArtesArquivadas(servico: SupabaseClient, clientId: string, artes: Array<{ id: string; direcao: Record<string, unknown> }>, arquivar: boolean): Promise<string[]> {
  const feitos: string[] = [];
  for (const t of artes) {
    const a = { ...((t.direcao.arte_rapida ?? {}) as Record<string, unknown>), arquivada_em: arquivar ? new Date().toISOString() : null };
    const { error } = await servico.from("estudio_trabalhos").update({ direcao: { ...t.direcao, arte_rapida: a } }).eq("id", t.id).eq("client_id", clientId);
    if (!error) feitos.push(t.id);
  }
  return feitos;
}

/** Guarda a campanha de agora (campos, briefing sem o índice e a série) num arquivo e devolve o índice novo. */
async function guardarVersaoDaCampanha(servico: SupabaseClient, c: Campanha, itens: unknown[], motivo: string, userId: string): Promise<VersaoDaCampanha> {
  const id = crypto.randomUUID();
  const briefing = { ...((c.briefing ?? {}) as Record<string, unknown>) };
  delete briefing.versoes;
  const foto = { nome: c.nome, objetivo: c.objetivo, conceito: c.conceito, periodo_inicio: c.periodo_inicio, periodo_fim: c.periodo_fim, identidade: c.identidade, briefing, referencias_ids: c.referencias_ids, itens };
  const caminho = `${c.client_id}/campanhas/${c.id}/versoes/${Date.now()}-${id.slice(0, 8)}.json`;
  const { error } = await servico.storage.from("mesa").upload(caminho, new Blob([JSON.stringify(foto)], { type: "application/json" }), { contentType: "application/json", upsert: false });
  if (error) throw new ErroHttp(503, "versao_nao_guardada", "Não foi possível guardar a versão de antes. Nada mudou.");
  return { id, criada_em: new Date().toISOString(), motivo: texto(motivo, 300), por: userId, caminho, arquivados: [] };
}

/**
 * campanha_mudanca_planejar { campanha_id, mensagem, anexos? } -> { mensagem_id, acao, resposta, custo_usd }
 * O agente da campanha planeja a mudança (não aplica): briefing, condução, peças que mudam, entram e saem,
 * cada uma com apelido. Pedido sobre o selo segue pela conversa de sempre (campanha_conversar).
 */
async function campanhaMudancaPlanejar(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const mensagem = texto(corpo.mensagem, 4000);
  if (!mensagem) throw new ErroHttp(400, "mensagem_vazia", "Escreva o que você quer mudar na campanha.");
  if (falaDoSelo(mensagem)) return await campanhaConversar(servico, chamador, corpo);
  const c = await carregarCampanha(servico, corpo.campanha_id);
  await exigirAcessoAoCliente(chamador, c.client_id);
  const proposta = c.proposta_id ? await carregarProposta(servico, c.proposta_id).catch(() => null) : null;
  const inicio = c.periodo_inicio ?? hojeSaoPaulo();
  const fim = c.periodo_fim ?? somarDias(inicio, 21);
  const artes = await artesDaCampanha(servico, c);
  const pecas = pecasDaCampanhaComApelido((proposta?.itens ?? []) as unknown as ItemDaSerie[], new Set(artes.filter((a) => a.protegida).map((a) => a.tema_id)), new Set(artes.map((a) => a.tema_id)));
  const briefingAtual = normalizarBriefing(c.briefing);
  const conducao = texto(((c.briefing ?? {}) as Record<string, unknown>).conducao, 600);
  const spP = superpoderesPara(servico, { agente: "calendario.conversa", pedido: mensagem });
  const [ctx, anexos, conversaId] = await Promise.all([
    montarContexto(servico, c.client_id, inicio, fim, marcaDaChamada(servico, c.client_id, corpo)),
    baixarAnexos(servico, c.client_id, corpo.anexos),
    conversaDaCampanha(servico, c, chamador.userId),
  ]);
  const { modelo, raciocinio } = await resolverModelo(corpo.modelo_id, corpo.raciocinio ?? "medium");
  const pedido = `${contextoEmTexto(ctx, { inicio, fim, parametros: {} })}
${hojeParaOAgente().texto}

CAMPANHA EM ANDAMENTO (JSON):
${JSON.stringify({ nome: c.nome, objetivo: c.objetivo, conceito: c.conceito, periodo_inicio: inicio, periodo_fim: fim, briefing: briefingAtual, conducao })}

${await situacaoDaCampanhaParaOAgente(servico, c, pecas)}

PEÇAS DA SÉRIE (JSON, pelo apelido; "protegida": true = na agenda, aprovada ou publicada):
${JSON.stringify(pecas.map((p) => ({ peca: p.apelido, data: p.data, formato: p.formato, etapa: p.etapa, tema: p.tema, gancho: p.gancho, cta: p.cta, laminas: p.laminas, protegida: p.protegida, com_arte: p.com_arte })))}

${blocoComercialDaCampanha(c, ctx)}

${blocoDaLinhaDoTempo(normalizarLinhaDoTempo(((c.briefing ?? {}) as Record<string, unknown>).linha_do_tempo))}

PEDIDO DA EQUIPE: ${mensagem}
${anexos.imagens.length ? `A equipe anexou ${anexos.imagens.length} imagem(ns); use com fidelidade.\n` : ""}
${REGRAS_DA_MUDANCA}`;
  const s = await chamarTexto({
    clientId: c.client_id,
    tarefa: "conversa",
    agente: AGENTE,
    modeloId: modelo.id,
    timeoutMs: TIMEOUT_CALENDARIO_MS,
    sistema: sistemaDoCalendario(ctx, "campanha", "conversa"),
    mensagens: [{ papel: "usuario", conteudo: pedido, imagens: anexos.imagens.length ? anexos.imagens : undefined }],
    raciocinio,
    esquemaJson: ESQUEMA_DA_MUDANCA,
    referencia: { tipo: REF_CAMPANHA, id: c.id },
    criadoPor: chamador.userId,
    metodo: await spP,
  });
  const r = (s.json ?? {}) as Record<string, unknown>;
  const { itens, ignorados } = itensDaMudanca(r, pecas, { briefing: { ...(briefingAtual as unknown as Record<string, unknown>), __nome: c.nome }, conducao, periodo: { inicio, fim } });
  const resposta = texto(r.resposta, 1200) || (itens.length ? "Planejei a mudança: confira e confirme." : "Nada para mudar com este pedido.");
  const acao = itens.length
    ? { tipo: "acao_agente", agente: AGENTE_DA_MUDANCA, id: crypto.randomUUID(), resumo: resposta, itens, ignorados, recusados: [], contexto: { campanha_id: c.id } }
    : null;
  await somarCustoDaCampanha(servico, c.id, c.client_id, s.custoUsd);
  await registrarMensagens(servico, conversaId, c.client_id, [
    { papel: "usuario", conteudo: mensagem },
    { papel: "agente", conteudo: resposta, uso_id: s.usoId, anexos: acao ? [acao] : [] },
  ]);
  return json({ acao, resposta, ignorados, custo_usd: s.custoUsd, saldo_usd: s.saldoUsd });
}

/**
 * campanha_roteiro_video { campanha_id, tema_id } -> { proposta, item, custo_usd }
 * O roteiro da peça de vídeo (gancho, cenas com fala e texto na tela, duração, trilha e CTA), pela fase da
 * linha do tempo, o tom comercial e a trilha da campanha. Grava no item (roteiro_video) e a direção do vídeo.
 */
async function campanhaRoteiroVideo(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const c = await carregarCampanha(servico, corpo.campanha_id);
  await exigirAcessoAoCliente(chamador, c.client_id);
  if (!c.proposta_id) throw new ErroHttp(400, "campanha_sem_serie", "A campanha ainda não tem a série de conteúdos.");
  const proposta = await carregarProposta(servico, c.proposta_id);
  const temaId = texto(corpo.tema_id, 40);
  const item = proposta.itens.filter((i) => i.tema_id === temaId)[0];
  if (!item) throw new ErroHttp(404, "peca_inexistente", "Esta peça não está mais na série.");
  if (item.formato !== "video") throw new ErroHttp(400, "peca_nao_e_video", "Só as peças de vídeo têm roteiro de vídeo.");
  const b = (c.briefing ?? {}) as Record<string, unknown>;
  const trilha = trilhaDoBriefing(b.trilha);
  const linha = normalizarLinhaDoTempo(b.linha_do_tempo);
  const ctx = await montarContexto(servico, c.client_id, c.periodo_inicio ?? hojeSaoPaulo(), c.periodo_fim ?? hojeSaoPaulo(), marcaDaChamada(servico, c.client_id, corpo));
  const { modelo, raciocinio } = await resolverModelo(corpo.modelo_id, "low");
  const s = await chamarTexto({
    clientId: c.client_id,
    tarefa: "calendario",
    agente: AGENTE,
    modeloId: modelo.id,
    timeoutMs: TIMEOUT_CALENDARIO_MS,
    sistema: sistemaDoCalendario(ctx, "campanha"),
    metodo: await metodoDaGeracao(servico),
    mensagens: [{
      papel: "usuario",
      conteudo: `CAMPANHA (JSON): ${JSON.stringify({ nome: c.nome, objetivo: c.objetivo, conceito: c.conceito, briefing: normalizarBriefing(c.briefing) })}

${blocoComercialDaCampanha(c, ctx)}

${blocoDaLinhaDoTempo(linha)}

PEÇA DE VÍDEO (Reels 9:16): ${JSON.stringify({ data: item.data, etapa: item.etapa, tema: item.tema, gancho: item.gancho, cta: item.cta, direcao: item.video })}
${trilha ? `TRILHA DA CAMPANHA (já escolhida): ${trilha.titulo} (${trilha.duracao}s). Use-a como trilha.` : "Sem trilha escolhida: sugira o clima da trilha em poucas palavras."}

TAREFA: o roteiro do Reels desta peça, no papel da fase dela. titulo (até 6 palavras), conceito (a ideia criativa em uma frase), gancho (o que prende nos 2 primeiros segundos), cenas (3 a 6, cada uma com descricao do que aparece, plano com enquadramento e movimento de câmera, fala exata ou vazia, texto_na_tela curto ou vazio, som da cena e segundos), trilha, cta (ação direta) e sugestoes (3 ideias curtas para deixar o roteiro mais forte). Total de 15 a 30 segundos. Só o que dá para gravar ou gerar com as fotos reais do cliente; nada de promessa que o briefing não sustenta. Sem travessão.`,
    }],
    raciocinio,
    esquemaJson: ESQUEMA_DO_ROTEIRO_DE_VIDEO,
    referencia: { tipo: REF_CAMPANHA, id: c.id },
    criadoPor: chamador.userId,
  });
  const roteiro = normalizarRoteiroDeVideo({ ...((s.json ?? {}) as Record<string, unknown>), ...(trilha ? { trilha: trilha.titulo } : {}), gerado_em: new Date().toISOString() });
  if (!roteiro) throw new ErroHttp(502, "roteiro_vazio", "O roteiro não voltou. Tente de novo.", { uso_id: s.usoId });
  const { item: novo } = editarUmItem(item, { roteiro_video: roteiro, ...(roteiro.cta ? { cta: roteiro.cta } : {}) }, diasUteisDaProposta(proposta));
  const itens = proposta.itens.map((i) => (i.tema_id === temaId ? novo : i));
  const salva = await salvarProposta(servico, proposta, { itens });
  await somarCustoDaCampanha(servico, c.id, c.client_id, s.custoUsd);
  return json({ proposta: salva, item: novo, custo_usd: s.custoUsd, saldo_usd: s.saldoUsd });
}

/**
 * campanha_roteiro_agente (23/10/2026, dono: "o agente onde eu dou a ideia do roteiro e ele já faz, quantos
 * minutos e tudo, ele fica para selecionar ali dentro mesmo ... completo com cenas ... até dar sugestão,
 * participar junto com ultra criatividade"). Regras e textos em modulos/agente-de-roteiro.ts.
 *
 * { operacao: "criar", campanha_id, tema_id, ideia, duracao_s, estilo, criatividade }
 *   -> { opcoes, proposta, custo_usd }: duas versões completas pelo modelo da copy, o Jev recomenda uma (Choice,
 *   cobrado) e as versões ficam na peça (roteiro_opcoes) até a pessoa escolher; nada vira o roteiro sozinho.
 * { operacao: "ajustar", campanha_id, tema_id, roteiro, pedido, duracao_s?, criatividade? }
 *   -> { roteiro, resposta, custo_usd }: o roteiro aberto (com o que a pessoa editou) ajustado pelo pedido;
 *   não grava: a tela mostra como edição e a pessoa salva (sem custo) ou desfaz.
 */
async function campanhaRoteiroAgente(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const c = await carregarCampanha(servico, corpo.campanha_id);
  await exigirAcessoAoCliente(chamador, c.client_id);
  if (!c.proposta_id) throw new ErroHttp(400, "campanha_sem_serie", "A campanha ainda não tem a série de conteúdos.");
  const proposta = await carregarProposta(servico, c.proposta_id);
  const operacao = corpo.operacao === "ajustar" ? "ajustar" : "criar";
  const b = (c.briefing ?? {}) as Record<string, unknown>;
  const linha = normalizarLinhaDoTempo(b.linha_do_tempo);
  // 23/10/2026 (dono: "tem que aparecer já ali no Vídeos e Reels"): campanha sem peça de vídeo ganha uma
  // aqui, no criar (tema_id "novo"): no dia de hoje se cai na campanha (senão o primeiro dia), na fase da data.
  const pecaNova = operacao === "criar" && (!corpo.tema_id || corpo.tema_id === "novo");
  let item: Item | undefined;
  if (pecaNova) {
    const seq = Math.max(proposta.itens.length, ...proposta.itens.map((i) => Number(String(i.tema_id).replace(/^c/, "")) || 0));
    const hoje = hojeSaoPaulo();
    const ini = c.periodo_inicio ?? hoje;
    const fim = c.periodo_fim ?? ini;
    const pedida = texto(corpo.data, 10);
    const data = /^\d{4}-\d{2}-\d{2}$/.test(pedida) && pedida >= ini && pedida <= fim ? pedida : hoje >= ini && hoje <= fim ? hoje : ini;
    const fase = linha ? faseNaData(linha, data) : null;
    item = normalizarItem({ tema_id: `c${seq + 1}`, data, formato: "video", ...(fase ? { etapa: fase.etapa } : {}), tema: texto(corpo.ideia, 120) || "Reels da campanha", gancho: "", cta: "", cards: [] }, diasUteisDaProposta(proposta), data);
  } else {
    item = proposta.itens.filter((i) => i.tema_id === texto(corpo.tema_id, 40))[0];
  }
  if (!item) throw new ErroHttp(404, "peca_inexistente", "Esta peça não está mais na série.");
  if (item.formato !== "video") throw new ErroHttp(400, "peca_nao_e_video", "Só as peças de vídeo têm roteiro de vídeo.");
  const temaId = item.tema_id;
  const duracao = normalizarDuracaoPedida(corpo.duracao_s);
  const criatividade = normalizarCriatividade(corpo.criatividade);
  const estilo = normalizarEstilo(corpo.estilo);
  const ideia = texto(corpo.ideia, 1200);
  let antes: RoteiroDeVideo | null = null;
  let pedido = "";
  if (operacao === "ajustar") {
    antes = normalizarRoteiroDeVideo(corpo.roteiro) ?? item.roteiro_video ?? null;
    pedido = texto(corpo.pedido, 600);
    if (!antes) throw new ErroHttp(409, "sem_roteiro", "Ainda não há roteiro para ajustar. Peça ao agente para criar um.");
    if (!pedido) throw new ErroHttp(400, "sem_pedido", "Diga ao agente o que mudar.");
  }
  const trilha = trilhaDoBriefing(b.trilha);
  const [ctx, ganchos] = await Promise.all([
    montarContexto(servico, c.client_id, c.periodo_inicio ?? hojeSaoPaulo(), c.periodo_fim ?? hojeSaoPaulo(), marcaDaChamada(servico, c.client_id, corpo)),
    // Os ganchos vencedores do nicho para abertura de Reels (nunca lança).
    prepararCopyViral(servico, { clientId: c.client_id, formato: "reels_abertura", n: 10, semente: `${c.id}:${temaId}:${ideia || pedido}` })
      .then((x) => x.bloco || "", (e) => (registrarFalha("agente-calendario: ganchos do roteiro não lidos", e), "")),
  ]);
  const { modelo, raciocinio } = await modeloDaEscrita(servico, c.client_id, corpo, { modelo: corpo.modelo_id, raciocinio: "low" });
  const contexto = [
    `CAMPANHA (JSON): ${JSON.stringify({ nome: c.nome, objetivo: c.objetivo, conceito: c.conceito, briefing: normalizarBriefing(c.briefing) })}`,
    blocoComercialDaCampanha(c, ctx),
    blocoDaLinhaDoTempo(linha),
    `PEÇA DE VÍDEO (Reels 9:16): ${JSON.stringify({ data: item.data, etapa: item.etapa, tema: item.tema, gancho: item.gancho, cta: item.cta, direcao: item.video })}`,
    ganchos,
  ].filter(Boolean).join("\n\n");
  const tarefa = operacao === "criar"
    ? tarefaDoAgenteDeRoteiro({ ideia, duracao, estilo, criatividade, trilha: trilha ? trilha.titulo : undefined })
    : tarefaDoAjusteDoRoteiro({ roteiro: antes as RoteiroDeVideo, pedido, duracao, criatividade });
  const s = await chamarTexto({
    clientId: c.client_id,
    tarefa: "calendario",
    agente: AGENTE,
    modeloId: modelo.id,
    timeoutMs: TIMEOUT_CALENDARIO_MS,
    sistema: sistemaDoCalendario(ctx, "campanha"),
    metodo: await metodoDaGeracao(servico),
    mensagens: [{ papel: "usuario", conteudo: `${contexto}\n\n${tarefa}` }],
    raciocinio,
    maxTokensSaida: operacao === "criar" ? 14_000 : 8_000,
    esquemaJson: operacao === "criar" ? ESQUEMA_DAS_VERSOES_DO_ROTEIRO : ESQUEMA_DO_AJUSTE_DO_ROTEIRO,
    referencia: { tipo: REF_CAMPANHA, id: c.id },
    criadoPor: chamador.userId,
  });
  let custo = s.custoUsd;
  if (operacao === "ajustar") {
    const a = ajusteDaResposta(s.json, { duracao, antes: antes as RoteiroDeVideo });
    if (!a) throw new ErroHttp(502, "roteiro_vazio", "O roteiro ajustado não voltou. Tente de novo.", { uso_id: s.usoId });
    if (trilha) a.roteiro.trilha = trilha.titulo;
    await somarCustoDaCampanha(servico, c.id, c.client_id, custo);
    return json({ roteiro: a.roteiro, resposta: a.resposta, custo_usd: custo, saldo_usd: s.saldoUsd });
  }
  const versoes = versoesDaResposta(s.json, { duracao, ideia, trilha: trilha ? trilha.titulo : undefined });
  if (!versoes.length) throw new ErroHttp(502, "roteiro_vazio", "O roteiro não voltou. Tente de novo.", { uso_id: s.usoId });
  // O Jev recomenda uma versão (Choice, cobrado). Falha do Jev não derruba: a primeira fica recomendada.
  let recomendada = 0;
  let porque = "";
  if (versoes.length > 1) {
    try {
      const r = await jevPerguntar({
        state: estadoDaEscolhaDoRoteiro({ campanha: { nome: c.nome, objetivo: c.objetivo, conceito: c.conceito, fase: item.etapa ?? null, tema_da_peca: item.tema }, ideia, versoes }),
        questions: perguntaDaEscolhaDoRoteiro(versoes.length) as unknown as Record<string, PerguntaJev>,
      });
      const cobrado = await cobrarJev(r, { clientId: c.client_id, tarefa: "calendario", referencia: { tipo: REF_CAMPANHA, id: c.id }, criadoPor: chamador.userId }).catch(() => null);
      custo += cobrado?.custoUsd ?? 0;
      const e = lerEscolhaDoRoteiro(r.answers.melhor, versoes.length);
      recomendada = e.indice;
      porque = e.confianca != null ? `O Jev recomenda (${Math.round(e.confianca * 100)}% de confiança).` : "O Jev recomenda.";
    } catch (err) {
      console.error("[agente-calendario] jev do roteiro falhou", { codigo: err instanceof JevErro ? err.codigo : "jev_falhou" });
    }
  }
  const opcoes: OpcoesDoRoteiro = { versoes, recomendada, porque, ideia, duracao, estilo, criatividade, em: new Date().toISOString() };
  let itens: Item[];
  if (pecaNova) {
    // A peça nova leva o nome e o gancho da versão recomendada (a pessoa ainda escolhe a versão).
    const v = versoes[recomendada];
    const nova: Item = { ...(item as Item), tema: v.titulo || item.tema, gancho: v.gancho || item.gancho, cta: v.cta || item.cta, roteiro_opcoes: opcoes };
    itens = proposta.itens.concat([nova]).sort((x, y) => String(x.data).localeCompare(String(y.data)));
  } else {
    itens = proposta.itens.map((i) => (i.tema_id === temaId ? { ...i, roteiro_opcoes: opcoes } : i));
  }
  const salva = await salvarProposta(servico, proposta, { itens });
  await somarCustoDaCampanha(servico, c.id, c.client_id, custo);
  return json({ opcoes, tema_id: temaId, proposta: salva, custo_usd: custo, saldo_usd: s.saldoUsd });
}

/**
 * campanha_peca_de_video (23/10/2026, dono: "não precisa ter vídeo, eu consigo adicionar vídeo por ali mesmo e
 * ele já entra automático na campanha e vice-versa, e posso apagar também e editar"). Sem IA e sem custo.
 * { operacao: "criar", campanha_id, tema, data?, video? } -> a peça de vídeo nova na série (com o vídeo, se veio).
 * { operacao: "anexar", campanha_id, tema_id, video | null } -> põe, troca ou tira o vídeo pronto da peça.
 * { operacao: "tirar", campanha_id, tema_id } -> a peça sai da série (na agenda, só pela Agenda).
 * Editar tema, gancho, CTA e data segue no editar_item.
 */
async function campanhaPecaDeVideo(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const c = await carregarCampanha(servico, corpo.campanha_id);
  await exigirAcessoAoCliente(chamador, c.client_id);
  if (!c.proposta_id) throw new ErroHttp(400, "campanha_sem_serie", "A campanha ainda não tem a série de conteúdos.");
  const proposta = await carregarProposta(servico, c.proposta_id);
  const operacao = corpo.operacao === "anexar" || corpo.operacao === "tirar" ? corpo.operacao : "criar";
  const video = corpo.video == null ? null : normalizarVideoPronto({ ...(corpo.video as Record<string, unknown>), em: new Date().toISOString() }, c.client_id);
  if (corpo.video != null && !video) throw new ErroHttp(400, "video_invalido", "Use um vídeo MP4, MOV ou WebM do cliente.");
  let itens: Item[];
  let temaId = texto(corpo.tema_id, 40);
  if (operacao === "criar") {
    const b = (c.briefing ?? {}) as Record<string, unknown>;
    const linha = normalizarLinhaDoTempo(b.linha_do_tempo);
    const seq = Math.max(proposta.itens.length, ...proposta.itens.map((i) => Number(String(i.tema_id).replace(/^c/, "")) || 0));
    const hoje = hojeSaoPaulo();
    const ini = c.periodo_inicio ?? hoje;
    const fim = c.periodo_fim ?? ini;
    const pedida = texto(corpo.data, 10);
    const data = /^\d{4}-\d{2}-\d{2}$/.test(pedida) && pedida >= ini && pedida <= fim ? pedida : hoje >= ini && hoje <= fim ? hoje : ini;
    const fase = linha ? faseNaData(linha, data) : null;
    const tema = texto(corpo.tema, 120) || (video ? video.nome.replace(/\.[a-z0-9]+$/i, "") : "") || "Vídeo da campanha";
    const nova = normalizarItem({ tema_id: `c${seq + 1}`, data, formato: "video", ...(fase ? { etapa: fase.etapa } : {}), tema, gancho: "", cta: "", cards: [], ...(video ? { video_pronto: video } : {}) }, diasUteisDaProposta(proposta), data);
    temaId = nova.tema_id;
    itens = proposta.itens.concat([nova]).sort((x, y) => String(x.data).localeCompare(String(y.data)));
  } else {
    const item = proposta.itens.filter((i) => i.tema_id === temaId)[0];
    if (!item) throw new ErroHttp(404, "peca_inexistente", "Esta peça não está mais na série.");
    if (item.formato !== "video") throw new ErroHttp(400, "peca_nao_e_video", "Esta peça não é de vídeo.");
    if (operacao === "tirar") {
      if (item.task_id) throw new ErroHttp(409, "item_na_agenda", "Esta peça já está na Agenda: apague pela Agenda do mês.");
      itens = proposta.itens.filter((i) => i.tema_id !== temaId);
    } else {
      itens = proposta.itens.map((i) => {
        if (i.tema_id !== temaId) return i;
        const novo: Item = { ...i };
        if (video) novo.video_pronto = video;
        else delete novo.video_pronto;
        return novo;
      });
    }
  }
  const salva = await salvarProposta(servico, proposta, { itens });
  return json({ proposta: salva, tema_id: temaId, custo_usd: 0 });
}

/**
 * pauta_video_pronto { client_id, task_id, video | null } (24/10/2026, dono: "quando está com vídeo, ele pode ter
 * Por fazer e Pronto ... depois que o vídeo estiver pronto, já aparece ali para eu ver todo o vídeo"). Sem IA e
 * sem custo. O vídeo pronto da peça de vídeo do Mês fica no item do plano (o mesmo campo video_pronto da peça
 * da campanha): põe, troca ou tira. Pauta sem plano gravado (criada à mão na Agenda) responde 404 sem_plano:
 * a tela guarda a escolha e a Agenda passa a valer quando o post é criado.
 */
async function pautaVideoPronto(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const clientId = String(corpo.client_id ?? "");
  await exigirAcessoAoCliente(chamador, clientId);
  const t = await tarefaDoCliente(servico, corpo.task_id, clientId);
  if (t.deleted_at) throw new ErroHttp(409, "peca_fora_da_agenda", "Esta peça não está mais na agenda.");
  const video = corpo.video == null ? null : normalizarVideoPronto({ ...(corpo.video as Record<string, unknown>), em: new Date().toISOString() }, clientId);
  if (corpo.video != null && !video) throw new ErroHttp(400, "video_invalido", "Use um vídeo MP4, MOV ou WebM do cliente.");
  if (video && video.bucket === "workspace") {
    // O vídeo do Workspace precisa ser deste cliente (o caminho vem da tela).
    const { data: no } = await servico.from("workspace_nodes").select("id").eq("client_id", clientId).eq("storage_path", video.caminho).limit(1);
    if (!no || !(no as unknown[]).length) throw new ErroHttp(403, "video_de_outro_cliente", "Este vídeo não está no Workspace do cliente.");
  }
  const { data: props, error } = await servico
    .from("calendario_propostas")
    .select("id")
    .eq("client_id", clientId)
    .contains("task_ids", [t.id])
    .in("status", ["pronta", "gravada"])
    .order("criado_em", { ascending: false })
    .limit(1);
  if (error) throw new ErroHttp(500, "proposta_indisponivel", "Não foi possível ler o plano desta peça.");
  const id = ((props ?? []) as Array<{ id: string }>)[0]?.id;
  if (!id) throw new ErroHttp(404, "sem_plano", "Esta peça não nasceu de um plano do Mês: o vídeo fica ligado pela Agenda.");
  const proposta = await carregarProposta(servico, id);
  let achou = false;
  const itens = proposta.itens.map((i) => {
    if (!i || i.task_id !== t.id) return i;
    achou = true;
    const novo: Item = { ...i };
    if (video) novo.video_pronto = video;
    else delete novo.video_pronto;
    return novo;
  });
  if (!achou) throw new ErroHttp(404, "sem_plano", "Esta peça não está no plano do Mês: o vídeo fica ligado pela Agenda.");
  await salvarProposta(servico, proposta, { itens });
  return json({ task_id: t.id, video_pronto: video, custo_usd: 0 });
}

/**
 * 22/10/2026: a situação da campanha para o agente responder e agir (peças por estado, stories, trilha e o
 * anúncio vinculado nos últimos 7 dias). Só leitura; o que falhar fica de fora.
 */
async function situacaoDaCampanhaParaOAgente(servico: SupabaseClient, c: Campanha, pecas: Array<{ protegida: boolean; com_arte: boolean; formato: string }>): Promise<string> {
  const b = (c.briefing ?? {}) as Record<string, unknown>;
  const linhas: string[] = [];
  const total = pecas.length;
  const protegidas = pecas.filter((p) => p.protegida).length;
  const comArte = pecas.filter((p) => p.com_arte).length;
  const videos = pecas.filter((p) => p.formato === "video").length;
  linhas.push(`- Peças: ${total} na série; ${comArte} com arte; ${protegidas} aprovadas ou na agenda; ${total - comArte - videos} posts sem arte; ${videos} vídeo(s).`);
  const refazer = Array.isArray(b.refazer) ? (b.refazer as unknown[]).length : 0;
  if (refazer) linhas.push(`- ${refazer} peça(s) a refazer (o texto mudou depois da arte).`);
  const stories = Array.isArray(b.stories) ? (b.stories as Array<Record<string, unknown>>) : [];
  if (stories.length) linhas.push(`- Stories planejados: ${stories.length} (${stories.filter((x) => x && x.sequencia_id).length} com sequência criada).`);
  const trilha = trilhaDoBriefing(b.trilha);
  linhas.push(trilha ? `- Trilha escolhida: ${trilha.titulo}.` : "- Sem trilha escolhida.");
  const ads = (b.ads && typeof b.ads === "object" ? b.ads : null) as Record<string, unknown> | null;
  if (ads && ads.campaign_id) {
    try {
      const desde = somarDias(hojeSaoPaulo(), -7);
      const { data } = await servico.from("ads_campaign_daily").select("day, spend, actions").eq("client_id", c.client_id).eq("campaign_id", String(ads.campaign_id)).gte("day", desde).limit(50);
      const dias = (data ?? []) as Array<{ day: string; spend: number | string | null; actions: unknown }>;
      const gasto = dias.reduce((t, d) => t + (Number(d.spend) || 0), 0);
      const leads = dias.reduce((t, d) => {
        const lista = (Array.isArray(d.actions) ? d.actions : []) as Array<{ action_type?: string; value?: unknown }>;
        const lead = lista.filter((a) => a && (a.action_type === "lead" || a.action_type === "onsite_conversion.lead_grouped" || a.action_type === "offsite_conversion.fb_pixel_lead"))[0];
        return t + (lead ? Number(lead.value) || 0 : 0);
      }, 0);
      linhas.push(`- Anúncio vinculado (${texto(ads.nome, 120) || String(ads.campaign_id)}): últimos 7 dias, ${dias.length} dia(s) com dado, gasto R$ ${gasto.toFixed(2)}, ${leads} lead(s)${leads ? `, custo por lead R$ ${(gasto / leads).toFixed(2)}` : ""}.`);
    } catch (e) {
      registrarFalha("agente-calendario: números do anúncio não lidos", e);
    }
  } else linhas.push("- Sem anúncio vinculado.");
  return [`SITUAÇÃO DA CAMPANHA AGORA (${hojeSaoPaulo()}):`].concat(linhas).join("\n");
}

/** Acha a mensagem da ação planejada (a mais nova da conversa) e confirma todos os itens não protegidos. */
async function aplicarAcaoPlanejada(servico: SupabaseClient, chamador: Chamador, c: Campanha, acaoId: string) {
  const conversaId = await conversaDaCampanha(servico, c, chamador.userId);
  const { data } = await servico.from("agente_mensagens").select("id, anexos").eq("conversa_id", conversaId).eq("papel", "agente").order("criado_em", { ascending: false }).limit(5);
  const linha = ((data ?? []) as Array<{ id: string; anexos: unknown }>).filter((m) => Array.isArray(m.anexos) && (m.anexos as Array<Record<string, unknown>>).some((a) => a && a.id === acaoId))[0];
  if (!linha) throw new ErroHttp(503, "mudanca_nao_achada", "A mudança foi planejada, mas não foi achada para aplicar.");
  return await campanhaMudancaConfirmar(servico, chamador, { mensagem_id: linha.id, acao_id: acaoId });
}

/**
 * campanha_reorganizar { campanha_id, data_evento?, dias_antes?, fim?, aplicar? } -> { acao, resposta, linha_do_tempo }
 * Recalcula a linha do tempo (evento e início; o que já passou começa hoje, com a introdução comprimida),
 * redistribui as peças não aprovadas e não publicadas e cria as que faltam na introdução e no encerramento.
 * Sai como mudança planejada (diff e Confirmar); com aplicar, confirma tudo o que não é protegido. Nunca aprova,
 * publica nem gera arte: mudar de dia não refaz a arte; as peças novas entram sem arte.
 */
async function campanhaReorganizar(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const c = await carregarCampanha(servico, corpo.campanha_id);
  await exigirAcessoAoCliente(chamador, c.client_id);
  const hoje = hojeSaoPaulo();
  const b = (c.briefing ?? {}) as Record<string, unknown>;
  const antes = normalizarLinhaDoTempo(b.linha_do_tempo);
  const esquema = texto(b.esquema, 40) || esquemaDaCampanha(`${c.nome} ${c.pedido ?? ""}`, (c.identidade as Record<string, unknown> | null)?.tipo as string | null).id;
  const eventoPedido = typeof corpo.data_evento === "string" && DATA.test(corpo.data_evento) ? corpo.data_evento : null;
  const evento = eventoPedido ?? antes?.evento ?? c.periodo_fim ?? hoje;
  const diasAntes = corpo.dias_antes !== undefined && corpo.dias_antes !== null && Number.isFinite(Number(corpo.dias_antes))
    ? Number(corpo.dias_antes)
    : !eventoPedido && antes ? antes.dias_antes : null;
  const fimPedido = typeof corpo.fim === "string" && DATA.test(corpo.fim) ? corpo.fim : null;
  const fim = fimPedido ?? (antes && antes.evento === evento ? antes.fim : !antes && !eventoPedido && c.periodo_fim ? c.periodo_fim : null);
  const linha = calcularLinhaDoTempo({ esquema, evento, diasAntes, fim, hoje });
  if (diasEntre(linha.inicio, linha.fim) > 62) throw new ErroHttp(400, "periodo_longo", "Campanha de até 2 meses por vez.");

  const proposta = c.proposta_id ? await carregarProposta(servico, c.proposta_id).catch(() => null) : null;
  const itensDaSerie = (proposta?.itens ?? []) as unknown as ItemDaSerie[];
  const artes = await artesDaCampanha(servico, c);
  const protegidas = new Set(artes.filter((a) => a.protegida).map((a) => a.tema_id));
  const pecas = pecasDaCampanhaComApelido(itensDaSerie, protegidas, new Set(artes.map((a) => a.tema_id)));
  const [ctx, conversaId] = await Promise.all([
    montarContexto(servico, c.client_id, linha.inicio, linha.fim, marcaDaChamada(servico, c.client_id, corpo)),
    conversaDaCampanha(servico, c, chamador.userId),
  ]);
  // O calendário de fora conta (posts por dia); as protegidas desta campanha que não estão na agenda também.
  const protegidasForaDaAgenda = itensDaSerie.filter((i) => protegidas.has(i.tema_id) && !i.task_id).map((i) => i.data);
  // 23/10/2026: introdução de verdade (o Jev julga as peças escritas como aquecimento: preparam o público ou
  // já são oferta?); sem o Jev, a etapa sem cara de oferta (reorganizar-campanha.ts).
  const introducoes = await introducoesPeloJev(c, pecas, chamador.userId);
  const reorganizada = reorganizarPecas({ linha, pecas, porDia: ctx.regraDoDia.porDia, ocupacao: ocupacaoComumPorDia(ctx, protegidasForaDaAgenda), introducoes: introducoes.lista });

  // O conteúdo das peças novas (introdução e encerramento): o modelo escreve, as datas já estão decididas.
  let custo = introducoes.custo;
  let usoId: string | null = null;
  const padrao = (v: VagaDaPeca): ConteudoDaPonta => {
    const intro = v.fase === "aquecimento";
    const bri = normalizarBriefing(c.briefing);
    return {
      tema: `${v.nome}: ${c.nome}`.slice(0, 200),
      gancho: intro ? `Vem aí: ${c.nome}` : `Última chamada: ${c.nome}`,
      laminas: [intro ? `Vem aí: ${c.nome}. Fique de olho.` : `Última chamada: ${bri.oferta || c.nome}`],
      cta: intro ? "Ative o lembrete e fale com a gente" : bri.cta || "Garanta agora",
      legenda: "",
    };
  };
  let conteudos: ConteudoDaPonta[] = reorganizada.novas.map(padrao);
  if (reorganizada.novas.length) {
    try {
      const { modelo, raciocinio } = await resolverModelo(corpo.modelo_id, "low");
      const s = await chamarTexto({
        clientId: c.client_id,
        tarefa: "calendario",
        agente: AGENTE,
        modeloId: modelo.id,
        timeoutMs: TIMEOUT_CALENDARIO_MS,
        sistema: sistemaDoCalendario(ctx, "campanha"),
        metodo: await metodoDaGeracao(servico),
        mensagens: [{
          papel: "usuario",
          conteudo: `CAMPANHA (JSON): ${JSON.stringify({ nome: c.nome, objetivo: c.objetivo, conceito: c.conceito, briefing: normalizarBriefing(c.briefing) })}

${blocoComercialDaCampanha(c, ctx)}

${blocoDaLinhaDoTempo(linha)}

TAREFA: escreva o conteúdo das peças novas abaixo (post de arte única), uma por vaga, na ordem. A data e a fase já estão decididas.
${reorganizada.novas.map((v, k) => `- vaga ${k + 1}: ${v.data}, ${v.etapa} (${v.nome}): ${v.papel}`).join("\n")}
Para cada uma: tema (título curto), gancho, laminas (1 texto curto da arte), cta (ação direta) e legenda (a legenda do post, curta, com o CTA). A introdução prepara o público e nunca abre com a oferta; o encerramento é a última chamada com o prazo real. Sem travessão.`,
        }],
        raciocinio,
        esquemaJson: ESQUEMA_DAS_PONTAS,
        referencia: { tipo: REF_CAMPANHA, id: c.id },
        criadoPor: chamador.userId,
      });
      custo = s.custoUsd;
      usoId = s.usoId ?? null;
      conteudos = conteudoDasPontas(s.json, reorganizada.novas, padrao);
    } catch (e) {
      // Sem o modelo, as peças novas entram com o texto da fase (a equipe ajusta pelo agente).
      registrarFalha("agente-calendario: conteúdo das pontas não escrito", e);
    }
  }
  const itens = itensDaReorganizacao(antes, linha, reorganizada, conteudos);
  const avisos = linha.avisos.concat(reorganizada.avisos);
  const resposta = `Reorganizei as datas e as fases: ${linha.fases.map((f) => `${f.nome.toLowerCase()} de ${dataCurta(f.inicio)}${f.fim !== f.inicio ? ` a ${dataCurta(f.fim)}` : ""}`).join(", ")}.${reorganizada.novas.length ? ` Entram ${reorganizada.novas.length} peça(s) novas nas pontas (introdução e encerramento).` : ""}${avisos.length ? ` ${avisos.join(" ")}` : ""} Confira e confirme.`;
  const acao = { tipo: "acao_agente", agente: AGENTE_DA_MUDANCA, id: crypto.randomUUID(), resumo: "Reorganizar datas e fases", itens, ignorados: [], recusados: [], contexto: { campanha_id: c.id, reorganizar: true } };
  if (custo) await somarCustoDaCampanha(servico, c.id, c.client_id, custo);
  await registrarMensagens(servico, conversaId, c.client_id, [
    { papel: "usuario", conteudo: `Reorganizar datas e fases (evento em ${dataCurta(linha.evento)})` },
    { papel: "agente", conteudo: resposta, ...(usoId ? { uso_id: usoId } : {}), anexos: [acao] },
  ]);
  if (corpo.aplicar !== true) return json({ acao, resposta, linha_do_tempo: { ...linha, avisos }, custo_usd: custo });
  return await aplicarAcaoPlanejada(servico, chamador, c, acao.id);
}

/** As peças escritas como aquecimento que são introdução de verdade (Jev Choice); null = sem o Jev. */
async function introducoesPeloJev(c: Campanha, pecas: Array<{ tema_id: string; apelido: string; etapa: string; tema: string; gancho: string; cta: string; laminas: string[] }>, userId: string): Promise<{ lista: Set<string> | null; custo: number }> {
  const candidatas = pecas.filter((p) => faseDaEtapa(p.etapa) === "aquecimento").slice(0, 12);
  if (!candidatas.length) return { lista: new Set(), custo: 0 };
  const questions: Record<string, PerguntaJev> = {};
  candidatas.forEach((p, i) => {
    questions[`p${i}`] = {
      type: "choice",
      instructions: `A peça \`pecas[${i}]\` da campanha é de introdução (prepara o público: o tema, a curiosidade, a lista de espera, o "vem aí", sem oferta) ou já é oferta (preço, desconto, condição, chamada de compra)? Julgue pelo tema, pelo gancho, pelas lâminas e pelo CTA.`,
      criteria: { introducao: "Introdução: prepara o público, sem oferta nem preço.", oferta: "Já é oferta: preço, desconto, condição ou chamada de compra." },
    };
  });
  try {
    const r = await jevPerguntar({ state: { campanha: { nome: c.nome, oferta: normalizarBriefing(c.briefing).oferta }, pecas: candidatas.map((p) => ({ tema: p.tema, gancho: p.gancho, laminas: p.laminas.slice(0, 6), cta: p.cta })) }, questions });
    const cobrado = await cobrarJev(r, { clientId: c.client_id, tarefa: "calendario", referencia: { tipo: REF_CAMPANHA, id: c.id }, criadoPor: userId }).catch(() => null);
    const lista = new Set<string>();
    candidatas.forEach((p, i) => {
      const a = r.answers[`p${i}`] as { choice?: string } | undefined;
      if (a && a.choice === "introducao") lista.add(p.tema_id);
    });
    return { lista, custo: cobrado?.custoUsd ?? 0 };
  } catch (e) {
    if (!(e instanceof JevErro)) registrarFalha("agente-calendario: Jev das introduções falhou", e);
    return { lista: null, custo: 0 };
  }
}

/**
 * campanha_reorganizar_interno { campanha_id, autor_id, data_evento?, dias_antes?, fim?, aplicar? } (chave de
 * serviço + x-cron-secret): a mesma reorganização assinada por um usuário da equipe com acesso ao cliente.
 */
async function campanhaReorganizarInterno(servico: SupabaseClient, corpo: Record<string, unknown>) {
  const c = await carregarCampanha(servico, corpo.campanha_id);
  const chamador = await chamadorDoAutor(servico, typeof corpo.autor_id === "string" ? corpo.autor_id : null, c.client_id);
  return await campanhaReorganizar(servico, chamador, { campanha_id: c.id, data_evento: corpo.data_evento, dias_antes: corpo.dias_antes, fim: corpo.fim, aplicar: corpo.aplicar === true });
}

/** A mudança guardada na mensagem do agente da campanha (o acesso é conferido aqui). */
async function mudancaGuardada(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  try {
    return await acaoGuardadaNaMensagem(servico, corpo.mensagem_id, async (cid) => { await exigirAcessoAoCliente(chamador, cid); }, { acaoId: corpo.acao_id, agente: AGENTE_DA_MUDANCA });
  } catch (e) {
    if (e instanceof ErroDaAcao) throw new ErroHttp(e.status, e.codigo, e.message);
    throw e;
  }
}

/**
 * campanha_mudanca_confirmar { mensagem_id, acao_id?, refs?, descartar? } -> { anexo, campanha, proposta, versao }
 * Aplica só os itens escolhidos (sem refs: todos menos os protegidos). Antes, guarda a versão (voltar depois).
 * As artes das peças que mudaram ou saíram (não protegidas) são arquivadas: a peça fica "a refazer".
 */
async function campanhaMudancaConfirmar(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const guardada = await mudancaGuardada(servico, chamador, corpo);
  if (corpo.descartar === true) {
    const r = await confirmarAcaoGuardada(guardada, async () => {}, { descartar: true, userId: chamador.userId });
    return json({ anexo: r.anexo });
  }
  const contexto = (guardada.acao.contexto ?? {}) as Record<string, unknown>;
  const c = await carregarCampanha(servico, contexto.campanha_id);
  await exigirAcessoAoCliente(chamador, c.client_id);
  const escolhidos = itensEscolhidos(guardada.acao.itens as ItemDaMudanca[], corpo.refs);
  if (!escolhidos.length) throw new ErroHttp(400, "nada_escolhido", "Marque ao menos um item da mudança.");
  const proposta = c.proposta_id ? await carregarProposta(servico, c.proposta_id) : null;
  const itensAntes = (proposta?.itens ?? []) as unknown as ItemDaSerie[];
  const versao = await guardarVersaoDaCampanha(servico, c, itensAntes, guardada.acao.resumo || "Mudança pelo agente", chamador.userId);
  const aplicado = aplicarMudancaDaCampanha({ briefing: (c.briefing ?? {}) as Record<string, unknown>, itens: itensAntes }, escolhidos);
  // 22/10/2026: a linha do tempo nova (reorganizar) muda o período da campanha; as peças novas ficam na janela nova.
  const linhaNova = normalizarLinhaDoTempo(aplicado.briefing.linha_do_tempo);
  const mudouALinha = !!linhaNova && JSON.stringify(linhaNova) !== JSON.stringify(normalizarLinhaDoTempo(((c.briefing ?? {}) as Record<string, unknown>).linha_do_tempo));
  const iniDaJanela = mudouALinha && linhaNova ? linhaNova.inicio : c.periodo_inicio ?? hojeSaoPaulo();
  const fimDaJanela = mudouALinha && linhaNova ? linhaNova.fim : c.periodo_fim ?? somarDias(iniDaJanela, 21);
  const uteis = diasUteisDoPeriodo(iniDaJanela, fimDaJanela, await fimDeSemanaDoCliente(servico, c.client_id));
  const novasIds = new Set(aplicado.novas.map((n) => n.tema_id));
  const itensFinais = aplicado.itens.map((i) => {
    if (!novasIds.has(i.tema_id)) return i;
    const item = normalizarItem({ ...i }, uteis) as Item & { produto?: string };
    item.tema_id = i.tema_id;
    item.campanha_id = c.id;
    if (i.etapa) item.etapa = String(i.etapa);
    if (i.produto) item.produto = String(i.produto);
    return item;
  });
  // A arte das peças que mudaram ou saíram (e não estão protegidas) é arquivada: volta a "a refazer".
  const artes = await artesDaCampanha(servico, c);
  // Mudar de dia ou de fase não refaz a arte: só o texto que mudou (ou a peça que saiu).
  const tocadas = new Set(aplicado.mudouConteudo.concat(aplicado.sairam));
  const arquivados = await marcarArtesArquivadas(servico, c.client_id, artes.filter((a) => tocadas.has(a.tema_id) && !a.protegida), true);
  const refazerAntes = Array.isArray(((c.briefing ?? {}) as Record<string, unknown>).refazer) ? (((c.briefing ?? {}) as Record<string, unknown>).refazer as string[]) : [];
  const refazer = refazerAntes.concat(artes.filter((a) => aplicado.mudouConteudo.indexOf(a.tema_id) >= 0 && !a.protegida).map((a) => a.tema_id))
    .filter((t, i, l) => l.indexOf(t) === i && aplicado.sairam.indexOf(t) < 0);
  const indice = [{ ...versao, arquivados }].concat(versoesDaCampanha(((c.briefing ?? {}) as Record<string, unknown>).versoes)).slice(0, 20);
  const novoNome = typeof aplicado.briefing.__nome === "string" ? texto(aplicado.briefing.__nome, 120) : "";
  const briefing: Record<string, unknown> = { ...aplicado.briefing, refazer, versoes: indice };
  delete briefing.__nome;
  const { data: gravada, error } = await servico.from("mesa_campanhas").update({ briefing, ...(novoNome ? { nome: novoNome } : {}), ...(mudouALinha && linhaNova ? { periodo_inicio: linhaNova.inicio, periodo_fim: linhaNova.fim } : {}), atualizado_em: new Date().toISOString() }).eq("id", c.id).eq("client_id", c.client_id).select("*").single();
  if (error || !gravada) throw new ErroHttp(503, "campanha_nao_salva", "A mudança não foi salva. Tente de novo.");
  const propostaFinal = proposta ? await salvarProposta(servico, proposta, { itens: itensFinais, status: "pronta", ...(mudouALinha && linhaNova ? { periodo_inicio: linhaNova.inicio, periodo_fim: linhaNova.fim } : {}) }) : null;
  // Só os escolhidos ficam na proposta da mudança; o executor só registra (a mudança já foi aplicada acima).
  const comVersao = { ...guardada.acao, itens: escolhidos, contexto: { ...contexto, versao_id: versao.id } };
  await guardada.gravar(comVersao);
  const r = await confirmarAcaoGuardada({ ...guardada, acao: comVersao }, async () => ({ desfazer: { versao_id: versao.id } }), { userId: chamador.userId });
  if (guardada.mensagem.conversa_id) {
    await registrarMensagens(servico, guardada.mensagem.conversa_id, c.client_id, [{ papel: "sistema", conteudo: `Mudança aplicada: ${escolhidos.length} item(ns). A versão de antes ficou guardada.` }]);
  }
  return json({ anexo: r.anexo, campanha: gravada, proposta: propostaFinal, versao: { ...versao, arquivados }, custo_usd: 0 });
}

/** Volta a campanha (campos, briefing e série) a uma versão guardada; a de agora vira versão antes. */
async function voltarAVersao(servico: SupabaseClient, chamador: Chamador, c: Campanha, versaoId: string) {
  const indice = versoesDaCampanha(((c.briefing ?? {}) as Record<string, unknown>).versoes);
  const alvo = indice.filter((v) => v.id === versaoId)[0];
  if (!alvo) throw new ErroHttp(404, "versao_inexistente", "Esta versão não está mais no histórico.");
  const { data: arquivo, error: erroDoArquivo } = await servico.storage.from("mesa").download(alvo.caminho);
  if (erroDoArquivo || !arquivo) throw new ErroHttp(503, "versao_indisponivel", "O arquivo desta versão não abriu.");
  const foto = JSON.parse(await arquivo.text()) as Record<string, unknown>;
  const proposta = c.proposta_id ? await carregarProposta(servico, c.proposta_id).catch(() => null) : null;
  const agora = await guardarVersaoDaCampanha(servico, c, (proposta?.itens ?? []) as unknown[], `Antes de voltar à versão de ${alvo.criada_em.slice(0, 16).replace("T", " ")}`, chamador.userId);
  // As artes arquivadas por aquela mudança voltam (a peça volta com a arte de antes).
  const { data: artes } = await servico.from("estudio_trabalhos").select("id, direcao").eq("client_id", c.client_id).in("id", alvo.arquivados.length ? alvo.arquivados : ["00000000-0000-0000-0000-000000000000"]);
  await marcarArtesArquivadas(servico, c.client_id, ((artes ?? []) as Array<{ id: string; direcao: Record<string, unknown> }>), false);
  const briefingDaFoto = { ...((foto.briefing ?? {}) as Record<string, unknown>), versoes: [agora].concat(indice).slice(0, 20) };
  const campos: Record<string, unknown> = {
    nome: texto(foto.nome, 120) || c.nome,
    objetivo: foto.objetivo ?? null,
    conceito: foto.conceito ?? null,
    periodo_inicio: foto.periodo_inicio ?? c.periodo_inicio,
    periodo_fim: foto.periodo_fim ?? c.periodo_fim,
    identidade: foto.identidade ?? c.identidade,
    briefing: briefingDaFoto,
    atualizado_em: new Date().toISOString(),
  };
  const { data: gravada, error } = await servico.from("mesa_campanhas").update(campos).eq("id", c.id).eq("client_id", c.client_id).select("*").single();
  if (error || !gravada) throw new ErroHttp(503, "campanha_nao_salva", "Não foi possível voltar a versão. Tente de novo.");
  // A série volta, mas o que já está na agenda fica como está (task_id de agora vale).
  let propostaFinal = proposta;
  if (proposta && Array.isArray(foto.itens)) {
    const naAgenda = new Map(proposta.itens.filter((i) => i.task_id).map((i) => [i.tema_id, i]));
    const itens = (foto.itens as Item[]).map((i) => naAgenda.get(i.tema_id) ?? i);
    naAgenda.forEach((i, tema) => { if (!itens.some((x) => x.tema_id === tema)) itens.push(i); });
    propostaFinal = await salvarProposta(servico, proposta, { itens: itens.sort((a, b) => a.data.localeCompare(b.data)) });
  }
  return { campanha: gravada, proposta: propostaFinal, versao: agora };
}

/** campanha_mudanca_desfazer { mensagem_id, acao_id? }: volta à versão de antes da mudança. */
async function campanhaMudancaDesfazer(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const guardada = await mudancaGuardada(servico, chamador, corpo);
  const contexto = (guardada.acao.contexto ?? {}) as Record<string, unknown>;
  const c = await carregarCampanha(servico, contexto.campanha_id);
  await exigirAcessoAoCliente(chamador, c.client_id);
  const versaoId = texto(contexto.versao_id, 64);
  if (!versaoId) throw new ErroHttp(409, "acao_nao_feita", "Esta mudança ainda não foi aplicada.");
  const feito = await voltarAVersao(servico, chamador, c, versaoId);
  const r = await desfazerAcaoGuardada(guardada, async () => {}, { userId: chamador.userId });
  return json({ anexo: r.anexo, ...feito, custo_usd: 0 });
}

/** campanha_versao_voltar { campanha_id, versao_id }: o histórico de versões, voltar a uma delas (sem IA). */
async function campanhaVersaoVoltar(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const c = await carregarCampanha(servico, corpo.campanha_id);
  await exigirAcessoAoCliente(chamador, c.client_id);
  const feito = await voltarAVersao(servico, chamador, c, texto(corpo.versao_id, 64));
  return json({ ...feito, custo_usd: 0 });
}

/**
 * campanha_sugestoes_ordenar { campanha_id, sugestoes: [{ id, texto, fonte }] } -> { ordem: [{ id, nota }] }
 * O Jev (Score) julga o quanto cada sugestão importa agora para o resultado da campanha; a tela ordena.
 */
async function campanhaSugestoesOrdenar(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const c = await carregarCampanha(servico, corpo.campanha_id);
  await exigirAcessoAoCliente(chamador, c.client_id);
  const sugestoes = (Array.isArray(corpo.sugestoes) ? corpo.sugestoes : []).slice(0, 8).map((x) => {
    const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
    return { id: texto(o.id, 40), texto: texto(o.texto, 300), fonte: texto(o.fonte, 20) };
  }).filter((s) => s.id && s.texto);
  if (!sugestoes.length) return json({ ordem: [], custo_usd: 0 });
  const questions: Record<string, PerguntaJev> = {};
  sugestoes.forEach((s, i) => {
    questions[`s${i}`] = {
      type: "score",
      instructions: `Para a campanha em \`campanha\` (período, objetivo e oferta), o quanto agir AGORA na sugestão \`sugestoes[${i}]\` muda o resultado da campanha?`,
      criteria: [
        "Não muda nada agora: é detalhe ou já está resolvido.",
        "Ajuda um pouco, mas pode esperar alguns dias sem perder venda.",
        "Ajuda a campanha nesta semana: vale fazer logo.",
        "Urgente: sem isso a campanha perde venda ou dinheiro já agora.",
      ],
    };
  });
  try {
    const r = await jevPerguntar({ state: { campanha: { nome: c.nome, objetivo: c.objetivo, periodo_inicio: c.periodo_inicio, periodo_fim: c.periodo_fim, oferta: normalizarBriefing(c.briefing).oferta }, sugestoes }, questions });
    const cobrado = await cobrarJev(r, { clientId: c.client_id, tarefa: "calendario", referencia: { tipo: REF_CAMPANHA, id: c.id }, criadoPor: chamador.userId }).catch(() => null);
    const ordem = sugestoes.map((s, i) => ({ id: s.id, nota: notaScore(r.answers[`s${i}`]) })).sort((a, b) => (b.nota ?? -1) - (a.nota ?? -1));
    return json({ ordem, custo_usd: cobrado?.custoUsd ?? 0 });
  } catch (e) {
    if (!(e instanceof JevErro)) throw e;
    return json({ ordem: sugestoes.map((s) => ({ id: s.id, nota: null })), jev_erro: e.codigo, custo_usd: 0 });
  }
}

/**
 * campanha_conferir { campanha_id } -> { pecas: [{ tema_id, nota, nivel, confianca }], melhor_gancho, confianca_do_gancho, jev_erro, custo_usd }
 * 21/10/2026: o Jev confere cada peça da série contra o briefing (Score) e escolhe o gancho que abre melhor a
 * campanha (Choice), numa chamada só. Só leitura: nada é reescrito nem gravado (a tela mostra o aviso).
 */
async function campanhaConferir(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const c = await carregarCampanha(servico, corpo.campanha_id);
  await exigirAcessoAoCliente(chamador, c.client_id);
  if (!c.proposta_id) throw new ErroHttp(409, "campanha_sem_conteudos", "A campanha ainda não tem conteúdos para conferir.");
  const { data: proposta } = await servico.from("calendario_propostas").select("itens").eq("id", c.proposta_id).eq("client_id", c.client_id).maybeSingle();
  const itens = (Array.isArray(proposta?.itens) ? proposta.itens : []) as Record<string, unknown>[];
  const pecas: PecaParaConferir[] = itens
    .filter((i) => i && typeof i.tema_id === "string" && i.formato !== "foto" && i.formato !== "video")
    .map((i) => ({
      tema_id: String(i.tema_id),
      data: texto(i.data, 10),
      etapa: texto(i.etapa, 60),
      formato: texto(i.formato, 20),
      tema: texto(i.tema, 200),
      gancho: texto(i.gancho, 300),
      laminas: (Array.isArray(i.cards) ? i.cards : []).map((x) => texto((x as Record<string, unknown>)?.texto, 300)).filter(Boolean),
      cta: texto(i.cta, 200),
    }));
  if (!pecas.length) throw new ErroHttp(409, "campanha_sem_conteudos", "A campanha ainda não tem conteúdos para conferir.");
  const p = perguntasDaConferencia({ nome: c.nome, objetivo: c.objetivo, conceito: c.conceito, briefing: normalizarBriefing(c.briefing) as unknown as Record<string, unknown> }, pecas);
  try {
    const r = await jevPerguntar({ state: p.state, questions: p.questions as Record<string, PerguntaJev> });
    const cobrado = await cobrarJev(r, { clientId: c.client_id, tarefa: "calendario", referencia: { tipo: "mesa_campanha", id: c.id }, criadoPor: chamador.userId }).catch(() => null);
    const lida = lerConferencia(r.answers as Record<string, { score?: number; confidence?: number; choice?: string }>, p.pecas);
    return json({ ...lida, jev_erro: null, custo_usd: cobrado?.custoUsd ?? 0 });
  } catch (e) {
    if (!(e instanceof JevErro)) throw e;
    return json({ pecas: p.pecas.map((x) => ({ tema_id: x.tema_id, nota: null, nivel: null, confianca: null, comercial: null, aviso_comercial: null })), melhor_gancho: null, confianca_do_gancho: null, jev_erro: e.codigo, custo_usd: 0 });
  }
}

/**
 * campanha_plano_imagens { campanha_id, modelo_id?, raciocinio? }: o
 * estrategista olha as imagens da campanha (ou, sem nenhuma escolhida, até 10
 * fotos reais recentes do acervo) junto com o briefing e os conteúdos, e diz
 * qual imagem vai em qual lâmina e por quê; onde há mais de uma candidata, o
 * Jev escolhe. Grava em mesa_campanhas.plano_imagens. O gravar leva a foto
 * escolhida de cada lâmina ao Estúdio. Resposta: { campanha, plano_imagens,
 * custo_usd, saldo_usd, reserva_usada }.
 */
async function campanhaPlanoImagens(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const c = await carregarCampanha(servico, corpo.campanha_id);
  await exigirAcessoAoCliente(chamador, c.client_id);
  if (c.plano_imagens === undefined) {
    throw new ErroHttp(503, "campanha_sem_colunas_novas", "O banco ainda não tem os campos de imagens e briefing da campanha. Falta aplicar o SQL de 25/09 (docs/mesa/migrations).");
  }
  const proposta = c.proposta_id ? await carregarProposta(servico, c.proposta_id).catch((e) => (registrarFalha("agente-calendario: carregarProposta falhou", e), null)) : null;
  const itens = proposta?.itens ?? [];
  if (!itens.length) throw new ErroHttp(409, "campanha_sem_conteudos", "A campanha ainda não tem conteúdos. Peça os conteúdos ao agente antes do plano de imagens.");

  const escolhidas = await fotosDaCampanha(servico, c);
  const fonte: "campanha" | "acervo" = escolhidas.length ? "campanha" : "acervo";
  const candidatas: { foto: FotoDaCampanha; imagem: ImagemDaCampanha | null }[] = escolhidas.length
    ? escolhidas
    : (await fotosDoAcervoParaOPlano(servico, c.client_id, 10, await marcaDaChamada(servico, c.client_id, { marca_id: ((c.identidade ?? {}) as Record<string, unknown>).marca_id ?? corpo.marca_id }))).map((foto) => ({ foto, imagem: null }));
  if (!candidatas.length) {
    throw new ErroHttp(409, "campanha_sem_imagens", "Nenhuma imagem para analisar. Escolha imagens para a campanha ou sincronize o acervo do cliente na aba Contexto.");
  }
  // Poucas ao mesmo tempo, sem abrir original grande aqui e dentro do teto de 24 MB da chamada (anti-bug 26/09, AB2).
  const lidas = await lerAosPoucos(candidatas, (x, i) => fotoParaLeitura(servico, x.foto, `F${i + 1}`));
  const fotosNoTeto = imagensNoTetoDaChamada(lidas);
  const cabem = new Set(fotosNoTeto.ficam);
  const avisoDasFotos = avisoDasImagensDeFora(fotosNoTeto, "foto");
  const vistas: { foto: FotoDaCampanha; imagem: ImagemDaCampanha | null }[] = [];
  const imagens: ImagemEntrada[] = [];
  const codigos = new Map<string, string>();
  lidas.forEach((img, i) => {
    if (!img || !cabem.has(i)) return;
    vistas.push(candidatas[i]);
    codigos.set(`F${vistas.length}`, candidatas[i].foto.id);
    imagens.push({ ...img, nome: `F${vistas.length}.${img.mime.split("/")[1]}` });
  });
  if (!imagens.length) throw new ErroHttp(409, "imagens_ilegiveis", "Não foi possível abrir as imagens da campanha. Confira se elas ainda existem no acervo.");

  const { modelo, raciocinio } = await resolverModelo(corpo.modelo_id, corpo.raciocinio ?? "medium");
  const briefing = normalizarBriefing(c.briefing);
  const conteudos = itens.map((it, i) => ({
    item: i + 1,
    tema: it.tema,
    data: it.data,
    formato: it.formato,
    carrossel_infinito: it.carrossel_infinito,
    gancho: it.gancho,
    objetivo: ROTULO_OBJETIVO[it.objetivo] ?? it.objetivo,
    cards: it.cards.map((card) => ({ ordem: card.ordem, funcao: card.funcao, texto: card.texto, ilustracao: card.ilustracao })),
  }));
  const pedido = `CAMPANHA (JSON):
${JSON.stringify({ nome: c.nome, objetivo: c.objetivo, conceito: c.conceito, periodo: { inicio: c.periodo_inicio, fim: c.periodo_fim }, briefing, identidade: c.identidade })}

FOTOS (vêm anexadas nesta ordem; cite pelo código):
${JSON.stringify(catalogoDasFotos(vistas))}${notaDoSistema(avisoDasFotos)}
${fonte === "acervo" ? "\nA equipe ainda não escolheu imagens para esta campanha: estas são fotos reais recentes do acervo do cliente. Use só as que servem de verdade e diga nas lacunas o que falta.\n" : ""}
CONTEÚDOS DA CAMPANHA (JSON; item é a posição):
${JSON.stringify(conteudos)}

TAREFA: monte o plano de imagens da campanha. Olhe cada foto de verdade (o que aparece, a luz, onde há área calma para texto, se o produto aparece inteiro e nítido) e decida qual foto vai em qual lâmina e por quê, sempre ligado ao produto em foco, à oferta e à mensagem central. resumo: em 2 a 4 frases, a lógica do plano (qual foto carrega a campanha e por quê).
${REGRAS_DO_PLANO_DE_IMAGENS}`;

  const s = await chamarTexto({
    clientId: c.client_id,
    tarefa: "calendario",
    agente: AGENTE,
    modeloId: modelo.id,
    timeoutMs: TIMEOUT_CALENDARIO_MS,
    sistema: `Você é o estrategista da agência e diretor de fotografia da campanha. Escolhe fotos reais do cliente para cada peça com critério de venda, sem inventar o que a foto não mostra. Português do Brasil, sem travessões. Responda só com o JSON pedido.`,
    mensagens: [{ papel: "usuario", conteudo: pedido, imagens }],
    raciocinio,
    esquemaJson: { nome: "plano_de_imagens", schema: ESQUEMA_PLANO_IMAGENS },
    metodo: await metodoDaGeracao(servico),
    referencia: { tipo: REF_CAMPANHA, id: c.id },
    criadoPor: chamador.userId,
  });
  const base = normalizarPlanoDeImagens(s.json, codigos, itens, {
    assinatura: assinaturaDoPlano(normalizarImagensDaCampanha(c.imagens), itens),
    fonte,
  });
  const decidido = await decidirFotosComJev(base, {
    campanha: { nome: c.nome, objetivo: c.objetivo, briefing },
    fotos: descricoesDasFotos(base, vistas),
    itens,
  }, { clientId: c.client_id, campanhaId: c.id, criadoPor: chamador.userId });

  const { data, error } = await servico
    .from("mesa_campanhas")
    .update({ plano_imagens: decidido.plano })
    .eq("id", c.id)
    .eq("client_id", c.client_id)
    .select("*")
    .single();
  if (error || !data) throw new ErroHttp(503, "plano_nao_salvo", "O plano de imagens foi feito, mas não foi salvo. Tente de novo.", { uso_id: s.usoId });
  const custo = Math.round((s.custoUsd + decidido.custo) * 1e6) / 1e6;
  await somarCustoDaCampanha(servico, c.id, c.client_id, custo);
  (data as Campanha).custo_usd = Math.round((Number((data as Campanha).custo_usd) + custo) * 1e6) / 1e6;
  return json({ campanha: data, plano_imagens: decidido.plano, avisos: avisoDasFotos ? [avisoDasFotos] : [], custo_usd: custo, saldo_usd: s.saldoUsd, reserva_usada: s.reservaUsada ?? null });
}

// ------------------------------------------ planejar o mês conversando

const ESQUEMA_PLANO_DO_MES = obj({
  resumo: S("string"),
  frequencia_semanal: S(["integer", "null"]),
  // 02/10: a mistura pedida por semana (ex.: 2 fotos e 1 carrossel); null quando não foi combinada.
  mistura_semanal: { ...obj({ fotos: S("integer"), carrosseis: S("integer"), estaticos: S("integer"), videos: S("integer") }), type: ["object", "null"] },
  pilares: { type: "array", items: S("string") },
  formatos: S("string"),
  datas: { type: "array", items: S("string") },
  campanhas: { type: "array", items: S("string") },
});

export const ESQUEMA_PLANEJAMENTO = {
  nome: "planejamento_do_mes",
  // Frente AG1 (29/09): regra e seguiu (o que o pedido ensina e as regras do dono usadas).
  schema: esquemaComAprendizado(obj({
    resposta: S("string"),
    plano_do_mes: { ...ESQUEMA_PLANO_DO_MES, type: ["object", "null"] },
    proximos_meses: { type: ["array", "null"], items: obj({ mes: S("string"), plano: ESQUEMA_PLANO_DO_MES }) },
    mudancas: {
      ...obj({
        resumo: S("string"),
        temas: { type: "array", items: ESQUEMA_TEMA },
        temas_removidos: { type: "array", items: S("string") },
        itens: { type: "array", items: ESQUEMA_ITEM },
        itens_removidos: { type: "array", items: S("string") },
      }),
      type: ["object", "null"],
    },
    acoes_na_agenda: {
      ...obj({
        resumo: S("string"),
        apagar: { type: "array", items: S("string") },
        refazer: { type: "array", items: S("string") },
        mudar_data: { type: "array", items: obj({ ref: S("string"), data: S("string") }) },
        mudar_formato: { type: "array", items: obj({ ref: S("string"), formato: S("string"), video: ESQUEMA_VIDEO_DA_PAUTA, foto: { ...ESQUEMA_DA_DIRECAO_DE_FOTO, type: ["object", "null"] } }) },
        editar_campanhas: {
          type: "array",
          items: obj({ ref: S("string"), nome: S("string"), status: S("string"), periodo_inicio: S("string"), periodo_fim: S("string") }),
        },
        editar_textos: {
          type: "array",
          items: obj({
            ref: S("string"),
            titulo: S("string"),
            tema: S("string"),
            gancho: S("string"),
            copy: S("string"),
            cta: S("string"),
            publico: S("string"),
            cards: { type: "array", items: obj({ ordem: S("integer"), texto: S("string", { description: DESCRICAO_DO_TEXTO_DA_LAMINA }) }) },
          }),
        },
        // 23/10: a mídia da peça pensada pelo nicho (fotos do Workspace, referência livre, roteiro do vídeo).
        midia: { type: "array", items: obj({ ref: S("string"), tipo: S("string"), pedido: S("string") }) },
        // 24/10: trocar a peça por outra do mesmo dia (o painel gera 3 opções, o Jev recomenda, a equipe escolhe).
        trocar: { type: "array", items: obj({ ref: S("string"), formato: S("string"), pedido: S("string") }) },
      }),
      type: ["object", "null"],
    },
    gerar_conteudos: {
      ...obj({ resumo: S("string"), meses: { type: "array", items: S("string") }, frequencia_semanal: S(["integer", "null"]) }),
      type: ["object", "null"],
    },
    criar_conteudos: {
      ...obj({
        resumo: S("string"),
        orientacao: S("string"),
        itens: {
          type: "array",
          items: obj({
            data: S("string"),
            formato: S("string"),
            tema: S("string"),
            referencia: S("string"),
            // 02/10: peça de foto (formato foto): a direção para a Mesa Foto; null nos outros formatos.
            video: ESQUEMA_VIDEO_DA_PAUTA,
            foto: { ...ESQUEMA_DA_DIRECAO_DE_FOTO, type: ["object", "null"] },
          }),
        },
      }),
      type: ["object", "null"],
    },
    atualizar_publico: {
      ...obj({ publico: S("string"), motivo: S("string") }),
      type: ["object", "null"],
    },
  })),
};

/** Mudança que o agente sugere na proposta: só o que entra, muda ou sai. */
type PatchDaProposta = { temas: Tema[]; temas_removidos: string[]; itens: Item[]; itens_removidos: string[] };

/** "AAAA-MM" a partir de "AAAA-MM" ou "AAAA-MM-DD"; null quando não é um mês. */
export function mesDoPedido(v: unknown): string | null {
  const s = String(v ?? "").trim();
  if (!/^\d{4}-\d{2}(-\d{2})?$/.test(s)) return null;
  const n = Number(s.slice(5, 7));
  return n >= 1 && n <= 12 ? s.slice(0, 7) : null;
}

/** Último dia do mês "AAAA-MM", em AAAA-MM-DD. */
export function fimDoMes(mes: string): string {
  const [a, m] = mes.split("-").map(Number);
  return new Date(Date.UTC(a, m, 0, 12)).toISOString().slice(0, 10);
}

/** Mês "AAAA-MM" mais n meses. */
export function somarMesesAoMes(mes: string, n: number): string {
  const [a, m] = mes.split("-").map(Number);
  return new Date(Date.UTC(a, m - 1 + n, 1, 12)).toISOString().slice(0, 7);
}

const listaDeTextos = (v: unknown, max: number, tam = 200) =>
  (Array.isArray(v) ? v : []).map((x) => texto(x, tam)).filter(Boolean).slice(0, max);

/** Texto do plano combinado de um mês, como vai para a memória do estrategista. */
export function textoDoPlano(mes: string, bruto: unknown): string | null {
  const o = (bruto ?? {}) as Record<string, unknown>;
  const resumo = texto(o.resumo, 1500);
  if (!resumo) return null;
  const linhas = [`${PREFIXO_PLANO}${mes}: ${resumo}`];
  const freq = Number(o.frequencia_semanal);
  if (Number.isFinite(freq) && freq > 0) linhas.push(`Frequência: ${Math.min(14, Math.round(freq))} publicações por semana.`);
  // 02/10: a mistura por semana vira texto que lerCadencia lê de volta ("2 fotos e 1 carrossel").
  const mistura = textoDaMistura(o.mistura_semanal);
  if (mistura) linhas.push(`Mistura por semana: ${mistura}.`);
  const pilares = listaDeTextos(o.pilares, 8);
  if (pilares.length) linhas.push(`Pilares: ${pilares.join("; ")}.`);
  const formatos = texto(o.formatos, 400);
  if (formatos) linhas.push(`Formatos: ${formatos}`);
  const datas = listaDeTextos(o.datas, 12);
  if (datas.length) linhas.push(`Datas: ${datas.join("; ")}.`);
  const campanhas = listaDeTextos(o.campanhas, 8);
  if (campanhas.length) linhas.push(`Campanhas: ${campanhas.join("; ")}.`);
  return linhas.join("\n").slice(0, 3500);
}

/** "2 fotos e 1 carrossel" a partir de { fotos, carrosseis, estaticos }; vazio quando não há. */
export function textoDaMistura(bruto: unknown): string {
  const o = (bruto && typeof bruto === "object" ? bruto : {}) as Record<string, unknown>;
  const c = cadenciaDosNumeros({ fotos: o.fotos, carrosseis: o.carrosseis, estaticos: o.estaticos, videos: o.videos });
  return c && c.mix ? fraseDaCadencia({ ...c, mix: { ...c.mix, arte: 0 } }).replace(/^\d+ por semana: /, "") : "";
}

/** Troca o plano ativo do mês pelo novo (o anterior fica inativo, como histórico). */
async function salvarPlano(servico: SupabaseClient, clientId: string, mes: string, textoPlano: string, conversaId: string): Promise<string | null> {
  await servico
    .from("agente_memoria")
    .update({ ativa: false })
    .eq("client_id", clientId)
    .eq("agente", AGENTE)
    .eq("ativa", true)
    .like("texto", `${PREFIXO_PLANO}${mes}:%`);
  const { data, error } = await servico
    .from("agente_memoria")
    .insert({ client_id: clientId, agente: AGENTE, tipo: "preferencia", origem: "ajuste", referencia_id: conversaId, texto: textoPlano })
    .select("id")
    .single();
  if (error || !data) {
    console.error("[agente-calendario] plano nao gravado", { client_id: clientId, mes, code: error?.code });
    return null;
  }
  return (data as { id: string }).id;
}

/**
 * Contexto extra do planejamento, só com dado real: o que saiu publicado e o
 * que foi aprovado nos últimos 90 dias, campanhas ativas e a agenda do mês e
 * dos 3 seguintes (quantos, formatos e títulos). O hype vem do montarContexto
 * (17/10: só o que ainda vale, com o modo de usar; antes ia a última busca, mesmo vencida).
 */
async function contextoDoPlanejamento(servico: SupabaseClient, clientId: string, mes: string, marca: MarcaDoCliente | null = null) {
  const inicio = `${mes}-01`;
  const ate = fimDoMes(somarMesesAoMes(mes, 3));
  const ha90 = new Date(Date.now() - 90 * 86_400_000).toISOString();
  const { data: projetos } = await servico.from("projects").select("id").eq("client_id", clientId).is("deleted_at", null).limit(200);
  // Frente MC: a agenda longa do agente do Mês é só dos projetos da marca aberta.
  const projectIds = await projetosDoClienteNaMarca(servico, clientId, marca, ((projetos ?? []) as Array<{ id: string }>).map((p) => p.id));
  const vazio = Promise.resolve({ data: [] as unknown[] });
  const [publicados, aprovados, campanhas, agenda] = await Promise.all([
    servico.from("editorial_publications").select("scheduled_at, editorial_posts(title, content_type)")
      .eq("client_id", clientId).eq("status", "published").gte("scheduled_at", ha90)
      .order("scheduled_at", { ascending: false }).limit(40),
    servico.from("estudio_trabalhos").select("task_id, entrega_status, atualizado_em")
      .eq("client_id", clientId).in("entrega_status", ["aprovado", "agendado"]).gte("atualizado_em", ha90)
      .order("atualizado_em", { ascending: false }).limit(40),
    servico.from("mesa_campanhas").select("nome, objetivo, conceito, periodo_inicio, periodo_fim, status, identidade")
      .eq("client_id", clientId).neq("status", "encerrada").order("criado_em", { ascending: false }).limit(24),
    projectIds.length
      ? servico.from("tasks").select("title, due_date, delivery_type")
        .in("project_id", projectIds).is("deleted_at", null).gte("due_date", inicio).lte("due_date", ate).order("due_date").limit(400)
      : vazio,
  ]);

  const idsAprovados = ((aprovados.data ?? []) as Array<{ task_id: string | null }>).map((a) => a.task_id).filter((x): x is string => !!x && UUID.test(x));
  const { data: tarefasAprovadas } = idsAprovados.length
    ? await servico.from("tasks").select("id, title, due_date").in("id", idsAprovados)
    : { data: [] as unknown[] };
  const tituloDaTarefa = new Map(((tarefasAprovadas ?? []) as Array<{ id: string; title: string; due_date: string | null }>).map((t) => [t.id, t]));

  const porMes: Record<string, { total: number; formatos: Record<string, number>; titulos: string[] }> = {};
  for (const t of (agenda.data ?? []) as Array<{ title: string; due_date: string | null; delivery_type: string | null }>) {
    const m = String(t.due_date ?? "").slice(0, 7);
    if (!m) continue;
    const linha = porMes[m] ?? (porMes[m] = { total: 0, formatos: {}, titulos: [] });
    linha.total++;
    const f = t.delivery_type || "sem formato";
    linha.formatos[f] = (linha.formatos[f] ?? 0) + 1;
    if (linha.titulos.length < 20) linha.titulos.push(`${t.due_date}: ${String(t.title ?? "").slice(0, 120)}`);
  }

  return {
    publicados_nos_ultimos_90_dias: ((publicados.data ?? []) as Array<{ scheduled_at: string; editorial_posts: { title?: string; content_type?: string } | null }>)
      .map((p) => ({ data: String(p.scheduled_at ?? "").slice(0, 10), titulo: corta(p.editorial_posts?.title ?? "", 160), formato: p.editorial_posts?.content_type ?? null })),
    aprovados_pelo_cliente_nos_ultimos_90_dias: ((aprovados.data ?? []) as Array<{ task_id: string; entrega_status: string }>)
      .map((a) => {
        const t = tituloDaTarefa.get(a.task_id);
        return { titulo: corta(t?.title ?? "", 160), data: t?.due_date ?? null, situacao: a.entrega_status };
      })
      .filter((a) => a.titulo),
    // Frente MC: só as campanhas da marca aberta (sem marca gravada: da principal).
    campanhas_ativas: ((campanhas.data ?? []) as Array<Record<string, unknown>>).filter((c) => campanhaDaMarca(c.identidade, marca)).slice(0, 12).map((c) => ({
      nome: c.nome, objetivo: corta(c.objetivo, 300), conceito: corta(c.conceito, 400), periodo: { inicio: c.periodo_inicio, fim: c.periodo_fim }, status: c.status,
    })),
    agenda_do_mes_e_dos_3_seguintes: Object.keys(porMes).sort().map((m) => ({ mes: m, ...porMes[m] })),
  };
}

type ContextoDasAcoes = { pecas: PecaComApelido[]; campanhas: CampanhaComApelido[]; projeto: { id: string; nome: string } | null; frequencia: number | null };

const linhaCurta = (v: unknown, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

/** Público, gancho, lâminas e legenda do item gravado, numa linha (o agente acha o que casa com o pedido). */
export function detalheDaPeca(item: Record<string, unknown> | null | undefined): string {
  if (!item) return "";
  const partes: string[] = [];
  if (item.publico) partes.push(`público: ${linhaCurta(item.publico, 220)}`);
  if (item.gancho) partes.push(`gancho: ${linhaCurta(item.gancho, 200)}`);
  const cards = Array.isArray(item.cards) ? (item.cards as Array<Record<string, unknown>>) : [];
  if (cards.length) partes.push(`lâminas: ${cards.slice(0, 10).map((c, i) => `${Number(c.ordem) || i + 1}) ${linhaCurta(c.texto, 160)}`).join(" ")}`);
  if (item.cta) partes.push(`cta: ${linhaCurta(item.cta, 120)}`);
  if (item.copy) partes.push(`legenda: ${linhaCurta(item.copy, 320)}`);
  return partes.join("; ");
}

/** Item gravado de cada tarefa (propostas gravadas que citam a tarefa), em lotes de 80 ids. */
async function itensGravadosDasTarefas(servico: SupabaseClient, clientId: string, taskIds: string[]): Promise<Map<string, Record<string, unknown>>> {
  const porTarefa = new Map<string, Record<string, unknown>>();
  const ids = taskIds.filter((x) => UUID.test(x));
  for (let k = 0; k < ids.length; k += 80) {
    const lote = ids.slice(k, k + 80);
    const { data } = await servico.from("calendario_propostas").select("itens, criado_em").eq("client_id", clientId).eq("status", "gravada")
      .overlaps("task_ids", lote).order("criado_em", { ascending: false }).limit(60);
    for (const p of (data ?? []) as Array<{ itens: unknown }>) {
      for (const i of Array.isArray(p.itens) ? (p.itens as Array<Record<string, unknown>>) : []) {
        const t = typeof i?.task_id === "string" ? i.task_id : "";
        if (t && lote.indexOf(t) >= 0 && !porTarefa.has(t)) porTarefa.set(t, i);
      }
    }
  }
  return porTarefa;
}

/**
 * Peças da agenda (arte e vídeo) da marca aberta, do começo do mês até o fim
 * do 3º mês seguinte, com apelido para o agente (acoes-agenda.ts), mais as
 * campanhas do cliente (c1, c2...), a campanha de cada peça (pela proposta que
 * a gravou) e o projeto de social da marca (para gerar meses inteiros).
 * Agente do Mês v2: `desde` e `meses` alargam a janela (12 meses), `max` sobe o
 * teto de peças e `detalhe` junta público, gancho, lâminas e legenda de cada uma.
 */
async function pecasDaAgendaParaAcoes(
  servico: SupabaseClient,
  clientId: string,
  marca: MarcaDoCliente | null,
  mes: string,
  opcoes: { desde?: string; meses?: number; max?: number; detalhe?: boolean } = {},
): Promise<ContextoDasAcoes> {
  const desde = opcoes.desde && /^\d{4}-\d{2}$/.test(opcoes.desde) ? opcoes.desde : mes;
  const inicio = `${desde}-01`;
  const ate = fimDoMes(somarMesesAoMes(desde, opcoes.meses ?? 3));
  const limite = Math.min(1000, Math.max(400, (opcoes.max ?? 0) + 50));
  const { data: projetos, error: erroProjetos } = await servico.from("projects").select("id, name, project_type").eq("client_id", clientId).is("deleted_at", null).order("created_at", { ascending: false }).limit(200);
  if (erroProjetos) throw new ErroHttp(503, "agenda_indisponivel", "Não consegui ler os projetos da agenda. Nenhum conteúdo foi alterado.");
  const listaDeProjetos = (projetos ?? []) as Array<{ id: string; name: string | null; project_type: string | null }>;
  const ids = await projetosDoClienteNaMarca(servico, clientId, marca, listaDeProjetos.map((p) => p.id));
  const naMarca = listaDeProjetos.filter((p) => ids.indexOf(p.id) >= 0);
  const social = naMarca.filter((p) => p.project_type === "social_media");
  const escolhido = (social.length ? social : naMarca)[0] ?? null;
  const projeto = escolhido ? { id: escolhido.id, nome: String(escolhido.name || "projeto de social") } : null;
  const [tarefas, campanhas, propostas] = await Promise.all([
    ids.length
      ? servico.from("tasks").select("id, title, due_date, delivery_type, status").in("project_id", ids).is("deleted_at", null)
        .gte("due_date", inicio).lte("due_date", ate).order("due_date").limit(limite)
      : Promise.resolve({ data: [] as unknown[], error: null }),
    servico.from("mesa_campanhas").select("id, nome, status, periodo_inicio, periodo_fim, identidade").eq("client_id", clientId).order("criado_em", { ascending: false }).limit(60),
    servico.from("calendario_propostas").select("parametros, itens, task_ids").eq("client_id", clientId).not("parametros->>campanha_id", "is", null)
      .order("criado_em", { ascending: false }).limit(100),
  ]);
  if (tarefas.error || campanhas.error || propostas.error) throw new ErroHttp(503, "agenda_indisponivel", "Não consegui ler a agenda completa. Nenhum conteúdo foi alterado; tente novamente quando a leitura estiver disponível.");
  const listaDeCampanhas = ((campanhas.data ?? []) as (CampanhaDaAgenda & { identidade?: unknown })[])
    .filter((c) => c && UUID.test(String(c.id)) && campanhaDaMarca(c.identidade, marca))
    .slice(0, 30);
  const nomeDaCampanha = new Map(listaDeCampanhas.map((c) => [c.id, c.nome]));
  // Tarefa → campanha: o item gravado leva campanha_id; sem ele, vale a campanha da proposta.
  const campanhaDaTarefa = new Map<string, string>();
  for (const p of (propostas.data ?? []) as Array<{ parametros: Record<string, unknown> | null; itens: unknown; task_ids: string[] | null }>) {
    const daProposta = typeof p.parametros?.campanha_id === "string" ? p.parametros.campanha_id : null;
    for (const i of Array.isArray(p.itens) ? (p.itens as Array<{ task_id?: string | null; campanha_id?: string | null }>) : []) {
      const c = i.campanha_id || daProposta;
      if (i.task_id && c && !campanhaDaTarefa.has(i.task_id)) campanhaDaTarefa.set(i.task_id, c);
    }
    for (const t of Array.isArray(p.task_ids) ? p.task_ids : []) if (daProposta && !campanhaDaTarefa.has(t)) campanhaDaTarefa.set(t, daProposta);
  }
  let pecas = ((tarefas.data ?? []) as PecaDaAgenda[]).map((t) => {
    const c = campanhaDaTarefa.get(t.id);
    return c && nomeDaCampanha.has(c) ? { ...t, campanha: nomeDaCampanha.get(c) ?? null } : t;
  });
  if (opcoes.detalhe && pecas.length) {
    const itens = await itensGravadosDasTarefas(servico, clientId, pecas.map((p) => p.id)).catch((e) => (registrarFalha("agente-calendario: itensGravadosDasTarefas falhou", e), new Map<string, Record<string, unknown>>()));
    pecas = pecas.map((p) => {
      const d = detalheDaPeca(itens.get(p.id));
      return d ? { ...p, detalhe: d } : p;
    });
  }
  const { data: plano } = await servico.from("agente_memoria").select("texto").eq("client_id", clientId).eq("agente", AGENTE).eq("ativa", true)
    .like("texto", `${PREFIXO_PLANO}${mes}:%`).order("criado_em", { ascending: false }).limit(1);
  const textoDoPlanoDoMes = String(((plano ?? []) as Array<{ texto: string }>)[0]?.texto ?? "");
  const f = /frequ[êe]ncia[^0-9]{0,30}(\d{1,2})/i.exec(textoDoPlanoDoMes);
  return { pecas: pecasComApelido(pecas, opcoes.max), campanhas: campanhasComApelido(listaDeCampanhas), projeto, frequencia: f ? Number(f[1]) : null };
}

/** A proposta pedida ou a aberta mais recente do estrategista que começa neste mês. */
async function propostaDoPlanejamento(servico: SupabaseClient, clientId: string, pedida: unknown, inicio: string, fim: string, marca: MarcaDoCliente | null = null): Promise<Proposta | null> {
  if (pedida != null && pedida !== "") {
    const p = await carregarProposta(servico, pedida);
    if (p.client_id !== clientId) throw new ErroHttp(403, "proposta_de_outro_cliente", "A proposta não é deste cliente.");
    return p;
  }
  const { data } = await servico
    .from("calendario_propostas")
    .select("id, project_id")
    .eq("client_id", clientId)
    .is("parametros->>origem", null)
    .in("status", ["temas", "detalhando", "pronta"])
    .gte("periodo_inicio", inicio)
    .lte("periodo_inicio", fim)
    .order("criado_em", { ascending: false })
    .limit(10);
  // Frente MC: a proposta em aberto da marca aberta (a da Acerbi não vira a da CME).
  const marcasDoPlano = marca ? await marcasDoCliente(servico, clientId) : [];
  const id = ((data as Array<{ id: string; project_id: string | null }> | null) ?? []).find((p) => projetoDaMarcaAberta(p.project_id, marca, marcasDoPlano))?.id;
  return id ? await carregarProposta(servico, id) : null;
}

/** Item alterado: o que veio vazio fica como estava (datas, cards e textos não se perdem). */
export function mesclarItem(antigo: Item, novo: Item): Item {
  const out: Item = { ...antigo };
  for (const k of Object.keys(novo) as Array<keyof Item>) {
    const v = novo[k];
    if (v === "" || v === null || v === undefined) continue;
    if (Array.isArray(v) && v.length === 0) continue;
    (out as Record<string, unknown>)[k] = v;
  }
  if (out.formato === "estatico") {
    out.cards = out.cards.slice(0, 1);
    out.carrossel_infinito = false;
  }
  out.task_id = antigo.task_id ?? null;
  if (antigo.campanha_id) out.campanha_id = antigo.campanha_id;
  return out;
}

/** Status da proposta depois de uma mudança nos temas ou nos itens. */
export function statusDaProposta(p: Pick<Proposta, "status">, temas: Tema[], itens: Item[]): string {
  // Pedido livre, campanha e completar não têm temas: com itens, pronta.
  if (temas.length === 0) return itens.length ? "pronta" : p.status;
  if (itens.length === 0) return "temas";
  const faltam = temas.filter((t) => t.escolhido && !itens.some((i) => i.tema_id === t.id));
  return faltam.length ? "detalhando" : "pronta";
}

/** Normaliza a mudança sugerida pelo modelo sobre a proposta atual; null quando não muda nada. */
function normalizarPatch(p: Proposta, bruto: unknown): { patch: PatchDaProposta; ajustes: string[] } | null {
  if (!bruto || typeof bruto !== "object") return null;
  const o = bruto as Record<string, unknown>;
  const uteis = diasUteisDaProposta(p);
  const ajustes: string[] = [];

  const porTema = new Map(p.temas.map((t) => [t.id, t]));
  const numero = (id: string) => Number(String(id).replace(/\D/g, "")) || 0;
  let seqTema = Math.max(p.temas.length, ...p.temas.map((t) => numero(t.id)));
  const usadosT = new Set<string>();
  const temas: Tema[] = [];
  for (const b of (Array.isArray(o.temas) ? o.temas : []).slice(0, 30)) {
    let id = texto((b as Record<string, unknown>)?.id, 40);
    if (!id || usadosT.has(id)) {
      do id = `t${++seqTema}`; while (porTema.has(id) || usadosT.has(id));
    }
    usadosT.add(id);
    const t = normalizarTema(b, id, porTema.get(id));
    if (!t.tema) continue;
    temas.push(porTema.has(id) ? t : { ...t, escolhido: true });
  }

  const porItem = new Map(p.itens.map((i) => [i.tema_id, i]));
  let seqItem = p.itens.length;
  const usadosI = new Set<string>();
  const itens: Item[] = [];
  for (const b of (Array.isArray(o.itens) ? o.itens : []).slice(0, 60)) {
    const dataCrua = String((b as Record<string, unknown>)?.data ?? "");
    const novo = normalizarItem(b, uteis);
    if (!novo.tema_id || usadosI.has(novo.tema_id)) {
      do novo.tema_id = `n${++seqItem}`; while (porItem.has(novo.tema_id) || usadosI.has(novo.tema_id));
    }
    usadosI.add(novo.tema_id);
    const antigo = porItem.get(novo.tema_id);
    if (antigo && antigo.task_id) {
      ajustes.push(`"${antigo.tema}" já está na agenda e não muda por aqui.`);
      continue;
    }
    // Sem data válida no alterado, a data fica a de antes.
    if (antigo && !DATA.test(dataCrua)) novo.data = antigo.data;
    const item = antigo ? mesclarItem(antigo, novo) : novo;
    if (typeof p.parametros.campanha_id === "string") item.campanha_id = p.parametros.campanha_id;
    if (DATA.test(dataCrua) && dataCrua !== item.data) ajustes.push(`"${item.tema}" foi de ${dataCrua} para ${item.data} (só segunda a sexta dentro do período).`);
    if (item.tema) itens.push(item);
  }

  const temasRemovidos = listaDeTextos(o.temas_removidos, 30, 40).filter((id) => porTema.has(id));
  const itensRemovidos = listaDeTextos(o.itens_removidos, 60, 40).filter((id) => {
    const i = porItem.get(id);
    if (i && i.task_id) ajustes.push(`"${i.tema}" já está na agenda e não sai por aqui: apague pela Agenda do mês.`);
    return !!i && !i.task_id;
  });
  if (!temas.length && !itens.length && !temasRemovidos.length && !itensRemovidos.length) return null;
  return { patch: { temas, temas_removidos: temasRemovidos, itens, itens_removidos: itensRemovidos }, ajustes };
}

/** A proposta com a mudança aplicada (temas, itens e status), sem gravar. */
export function aplicarPatch(p: Pick<Proposta, "temas" | "itens" | "status">, patch: PatchDaProposta): { temas: Tema[]; itens: Item[]; status: string } {
  const foraT = new Set(patch.temas_removidos);
  const novosT = new Map(patch.temas.map((t) => [t.id, t]));
  let temas = p.temas.filter((t) => !foraT.has(t.id)).map((t) => novosT.get(t.id) ?? t);
  for (const t of patch.temas) if (!p.temas.some((x) => x.id === t.id)) temas.push(t);

  const foraI = new Set(patch.itens_removidos);
  const novosI = new Map(patch.itens.map((i) => [i.tema_id, i]));
  // Conteúdo de tema que saiu também sai (o que já está na agenda fica).
  const itens = p.itens
    .filter((i) => i.task_id || (!foraI.has(i.tema_id) && !foraT.has(i.tema_id)))
    .map((i) => (i.task_id ? i : novosI.get(i.tema_id) ?? i));
  for (const i of patch.itens) if (!p.itens.some((x) => x.tema_id === i.tema_id)) itens.push(i);
  itens.sort((a, b) => a.data.localeCompare(b.data));

  // Tema com conteúdo fica escolhido; tema que perdeu o conteúdo deixa de ser escolhido.
  const comItem = new Set(itens.map((i) => i.tema_id));
  temas = temas.map((t) => {
    if (comItem.has(t.id)) return t.escolhido ? t : { ...t, escolhido: true };
    if (foraI.has(t.id) && t.escolhido) return { ...t, escolhido: false };
    return t;
  });
  return { temas, itens, status: statusDaProposta(p, temas, itens) };
}

const CAMPOS_DA_DIFERENCA: Array<[keyof Item, string]> = [
  ["data", "data"], ["formato", "formato"], ["tema", "tema"], ["gancho", "gancho"], ["copy", "legenda"],
  ["cta", "CTA"], ["cards", "roteiro dos cards"], ["pilar", "pilar"], ["fase", "fase"], ["objetivo", "objetivo"],
];

/** O que muda na proposta, para a equipe ver antes de aplicar. */
export function diferencaDaProposta(antes: { temas: Tema[]; itens: Item[] }, depois: { temas: Tema[]; itens: Item[] }) {
  const resumo = (i: Item) => ({ tema_id: i.tema_id, tema: i.tema, data: i.data, formato: i.formato });
  const porId = new Map(antes.itens.map((i) => [i.tema_id, i]));
  const idsDepois = new Set(depois.itens.map((i) => i.tema_id));
  const mudam: Array<ReturnType<typeof resumo> & { data_antes: string | null; campos: string[] }> = [];
  for (const d of depois.itens) {
    const a = porId.get(d.tema_id);
    if (!a) continue;
    const campos = CAMPOS_DA_DIFERENCA.filter(([k]) => JSON.stringify(a[k] ?? null) !== JSON.stringify(d[k] ?? null)).map(([, r]) => r);
    if (campos.length) mudam.push({ ...resumo(d), data_antes: a.data !== d.data ? a.data : null, campos });
  }
  return {
    entram: depois.itens.filter((i) => !porId.has(i.tema_id)).map(resumo),
    saem: antes.itens.filter((i) => !idsDepois.has(i.tema_id)).map(resumo),
    mudam,
    temas_entram: depois.temas.filter((t) => !antes.temas.some((a) => a.id === t.id)).map((t) => t.tema),
    temas_saem: antes.temas.filter((t) => !depois.temas.some((d) => d.id === t.id)).map((t) => t.tema),
    temas_mudam: depois.temas.filter((t) => {
      const a = antes.temas.find((x) => x.id === t.id);
      return !!a && a.tema !== t.tema;
    }).map((t) => t.tema),
  };
}

/** Arquivos lidos de um pedido, guardados no bucket mesa para os pedidos seguintes. */
const PREFIXO_DA_LEITURA = "pedidos/leitura-";

async function guardarLeitura(servico: SupabaseClient, clientId: string, lidos: ArquivoLido[]): Promise<string | null> {
  if (!lidos.length) return null;
  const caminho = `${clientId}/${PREFIXO_DA_LEITURA}${crypto.randomUUID()}.json`;
  const corpo = JSON.stringify({ lidos: lidos.map((a) => ({ nome: a.nome, tipo: a.tipo, origem: a.origem, texto: a.texto })) });
  const { error } = await servico.storage.from("mesa").upload(caminho, new Blob([corpo], { type: "application/json" }), { contentType: "application/json", upsert: false });
  if (error) {
    console.error("[agente-calendario] leitura dos arquivos nao guardada", { client_id: clientId, erro: error.message });
    return null;
  }
  return caminho;
}

/** Texto dos arquivos dos últimos pedidos desta conversa (os que foram guardados). */
async function leiturasAnteriores(servico: SupabaseClient, clientId: string, caminhos: string[]): Promise<ArquivoLido[]> {
  const saida: ArquivoLido[] = [];
  for (const c of caminhos) {
    if (!c.startsWith(`${clientId}/${PREFIXO_DA_LEITURA}`) || c.indexOf("..") >= 0) continue;
    try {
      const { data } = await servico.storage.from("mesa").download(c);
      if (!data) continue;
      const j = JSON.parse(await data.text()) as { lidos?: unknown[] };
      const n = normalizarArquivos({ lidos: j.lidos });
      saida.push(...n.lidos);
    } catch {
      // leitura antiga que não abre: segue sem ela
    }
  }
  return saida;
}

/**
 * Público do pedido (dono, 26/09): o Jev julga se o público que o pedido traz é
 * real para este cliente, com o estado nomeado (negócio, oferta, público
 * registrado, o pedido e evidências). Sem Jev (sem chave, fora do ar), o
 * agente segue o público registrado. Cobrança na carteira do cliente.
 */
async function julgarPublico(
  clientId: string,
  entrada: { negocio: unknown; oferta: unknown; publico: unknown; prompt: string; evidencias: unknown[] },
  referenciaId: string,
  userId: string,
): Promise<DecisaoDoPublico> {
  if (String(entrada.prompt || "").trim().length < 25) return { decisao: "sem_publico_novo", traz: null, coerente: null, frase: "" };
  try {
    const r = await jevPerguntar({ state: estadoDoPublico(entrada), questions: PERGUNTAS_DO_PUBLICO });
    await cobrarJev(r, { clientId, tarefa: "conversa", referencia: { tipo: REF_AGENTE_DO_MES, id: referenciaId }, criadoPor: userId });
    return decidirPublico(r.answers);
  } catch (e) {
    console.warn("[agente-calendario] jev do publico indisponivel", { codigo: e instanceof JevErro ? e.codigo : "erro" });
    return decidirPublico(null);
  }
}

const textoDoCampo = (v: unknown): string => (typeof v === "string" ? v : v == null ? "" : JSON.stringify(v));

/** Teto de espera pelo Jev nos julgamentos do pedido (responde em menos de 1 s; sem resposta, vale a reserva em código). */
const JEV_DO_PEDIDO_MS = 8_000;

/**
 * Frente AM: o pedido digitado no modo Criar muda o que já está na agenda?
 * Uma pergunta ao Jev (Choice); sem Jev, a reserva em código (verbo de troca
 * e menção a conteúdo que existe). Custo na carteira do cliente.
 */
async function rotaDoPedidoLivre(servico: SupabaseClient, chamador: Chamador, clientId: string, mensagem: string): Promise<DecisaoDoRoteamento> {
  try {
    const r = await jevPerguntar({ state: { mensagem: mensagem.slice(0, 4000) }, questions: { intencao: perguntaDaIntencao() } }, { timeoutMs: JEV_DO_PEDIDO_MS });
    const conversaId = await conversaDoAgenteDoMes(servico, clientId, chamador.userId).catch((e) => (registrarFalha("agente-calendario: conversaDoAgenteDoMes falhou", e), clientId));
    await cobrarJev(r, { clientId, tarefa: "calendario", referencia: { tipo: REF_AGENTE_DO_MES, id: conversaId }, criadoPor: chamador.userId }).catch(() => null);
    return decidirRoteamento(r.answers.intencao, mensagem);
  } catch (e) {
    console.error("[agente-calendario] rota do pedido sem Jev", { codigo: e instanceof JevErro ? e.codigo : "jev_indisponivel" });
    return decidirRoteamento(null, mensagem);
  }
}

/**
 * Frente AM: no agente do mês, o Jev diz se a mensagem muda peças gravadas e
 * QUAL peça ela cita (candidatas pré-selecionadas em código, iguais juntas).
 * Falha do Jev não derruba o pedido: segue sem peça citada.
 */
async function julgarPedidoNaAgenda(
  mensagem: string,
  pecas: PecaComApelido[],
  c: { clientId: string; conversaId: string; criadoPor: string; mes?: string; recentes?: Array<{ papel: string; conteudo: string }> },
): Promise<{ rota: DecisaoDoRoteamento; alvo: AlvoDoPedido; erro: string | null; contrato: ReturnType<typeof contratoDoPedido> }> {
  const candidatas = candidatasDoPedido(mensagem, pecas);
  const { state, questions } = perguntasDoPedido(mensagem, candidatas);
  Object.assign(questions, PERGUNTAS_DO_MES);
  try {
    const r = await jevPerguntar({ state: { ...(state as Record<string, unknown>), mes_aberto: c.mes, conversa_recente: c.recentes || [] }, questions }, { timeoutMs: JEV_DO_PEDIDO_MS });
    await cobrarJev(r, { clientId: c.clientId, tarefa: "calendario", referencia: { tipo: REF_AGENTE_DO_MES, id: c.conversaId }, criadoPor: c.criadoPor }).catch(() => null);
    return {
      contrato: contratoDoPedido(r.answers),
      rota: decidirRoteamento(r.answers.intencao, mensagem),
      alvo: resolverAlvo(r.answers.alvo, candidatas, pecas, r.answers.alvo_claro, r.answers.uma_so),
      erro: null,
    };
  } catch (e) {
    const codigo = e instanceof JevErro ? e.codigo : "jev_indisponivel";
    console.error("[agente-calendario] peca citada sem Jev", { codigo });
    return { rota: decidirRoteamento(null, mensagem), alvo: { tipo: "nenhum" }, erro: codigo, contrato: contratoDoPedido() };
  }
}

/** Frase do agente quando o painel preparou a troca pela peça citada (o texto do modelo pode não saber). */
export function fraseDaTroca(acao: AcaoComAlvo | null): string {
  if (!acao) return "";
  if (acao.escolher_um && acao.escolher_um.opcoes.length > 1) {
    const n = acao.escolher_um.opcoes.length;
    return `Achei ${n} peças ${acao.escolher_um.motivo === "iguais" ? "iguais" : "parecidas"} com o que você citou. Qual delas? Escolha no cartão: só a escolhida muda, e dá para desfazer.`;
  }
  if (acao.alvo_por === "jev") return "A troca está pronta no cartão: confirme e eu faço na agenda, com Desfazer.";
  return "";
}

/**
 * planejar_mes { client_id, mensagem, mes (AAAA-MM ou AAAA-MM-01), proposta_id?,
 * anexos?, arquivos?, modelo_id?, raciocinio? }: o agente do mês conversando e
 * fazendo. v2 (26/09): GPT-6 Sol com raciocínio alto (resolverModeloDoMes),
 * contexto grande (agenda dos próximos 12 meses com o detalhe de cada peça,
 * contexto completo do cliente, itens do MCP ativos, conversa recente,
 * arquivos lidos no navegador e os dos pedidos anteriores), num orçamento de
 * tokens que nunca corta a mensagem do dono. O que a conversa decide vira o
 * plano combinado do mês. Mudança na proposta aberta, ações na agenda
 * gravada (inclusive reescrever textos), conteúdos novos de material colado
 * (criar_conteudos) e a troca do público do contexto chegam como cartões:
 * nada muda sem a equipe confirmar.
 */
const ESQUEMA_PLANEJAMENTO_COM_METODO = comMetodosUsados(ESQUEMA_PLANEJAMENTO);

// ------------------------------------------ cadência pedida: conferir e completar (02/10)

const ESQUEMA_DO_AJUSTE = {
  nome: "ajuste_do_plano",
  schema: obj({
    novos: {
      type: "array",
      items: obj({ vaga: S("integer"), tema: S("string"), referencia: S("string"), video: ESQUEMA_VIDEO_DA_PAUTA, foto: { ...ESQUEMA_DA_DIRECAO_DE_FOTO, type: ["object", "null"] } }),
    },
    ajustes: {
      type: "array",
      items: obj({ item: S("integer"), tema: S("string"), referencia: S("string"), video: ESQUEMA_VIDEO_DA_PAUTA, foto: { ...ESQUEMA_DA_DIRECAO_DE_FOTO, type: ["object", "null"] } }),
    },
  }),
};

/**
 * Confere a criação do agente do Mês contra a cadência pedida e completa:
 * encaixa os itens nas vagas (semana ISO e formato), tira o que passa da
 * cadência, pede ao modelo rápido UMA vez para preencher as vagas e refazer o
 * que é tutorial, repetido ou peça de foto sem direção concreta; o que ainda
 * faltar fecha em código (direção de partida) e fica escrito na conferência.
 * Nunca lança: sem o modelo, devolve o encaixe com a conferência honesta.
 */
async function ajustarCriacao(
  chamador: Chamador,
  a: { clientId: string; criacao: CriacaoDeConteudos; cadencia: CadenciaDoMes | null; inicio: string; fim: string; hoje: string; contexto: string; conversaId: string },
): Promise<{ criacao: CriacaoDeConteudos; conferencia: ConferenciaDoMes; custo: number; avisos: string[] }> {
  const avisos: string[] = [];
  const noMes = (d: string) => d >= a.inicio && d <= a.fim;
  const fora = a.criacao.itens.filter((i) => !noMes(i.data));
  let itens: ItemDoAjuste[] = a.criacao.itens.filter((i) => noMes(i.data)).map((i) => ({ ...i }));
  const grade = a.cadencia ? gradeDoMes(a.cadencia, a.inicio, a.fim, a.hoje) : [];
  let vagas: VagaDoMes[] = [];
  if (a.cadencia && grade.length) {
    const e = encaixarNaGrade(itens, grade);
    itens = e.itens.map((x) => {
      const item: ItemDoAjuste = { ...x.item, data: x.vaga.data, formato: x.formato, trocou_formato: x.trocou_formato };
      if (x.formato === "foto" && !item.foto) item.foto = normalizarDirecaoDeFoto(null, { tema: item.tema });
      if (x.formato !== "foto") delete item.foto;
      return item;
    });
    vagas = e.vagas_livres;
    if (e.sobras.length) avisos.push(`Tirei ${e.sobras.length} ${e.sobras.length === 1 ? "conteúdo que passava" : "conteúdos que passavam"} da cadência pedida.`);
  }
  const pendencias = pendenciasDosItens(itens);
  let custo = 0;
  if (vagas.length || pendencias.length) {
    try {
      const { modelo, raciocinio } = await resolverModeloRapido(undefined);
      const pedido = `${a.contexto}

${REGRAS_DE_CONTEUDO_DO_MES}
${ORIENTACAO_VIDEO_DA_PAUTA}
${a.cadencia ? `\nCADÊNCIA PEDIDA PELO DONO: ${fraseDaCadencia(a.cadencia)} (o painel já pôs datas e formatos nas vagas).\n` : ""}${a.criacao.orientacao ? `ORIENTAÇÃO DA EQUIPE: ${a.criacao.orientacao}\n` : ""}
${textoDoAjuste(vagas.map((v) => ({ data: v.data, formato: formatoDaVaga(v) })), itens, pendencias)}

TAREFA: preencha cada vaga com um conteúdo novo (novos: vaga, tema, referencia com a ideia em até 400 caracteres e, no formato foto, foto com a direção concreta; nos outros, foto null) e refaça cada item listado (ajustes: item, tema, referencia, foto). Temas no que o cliente deste nicho procura (desejo, decisão, objeção, ocasião), sem tutorial e sem repetir os temas do plano.`;
      const s = await chamarTexto({
        clientId: a.clientId,
        tarefa: "calendario",
        agente: AGENTE,
        modeloId: modelo.id,
        timeoutMs: TIMEOUT_CALENDARIO_MS,
        sistema: "Você é o estrategista de conteúdo do Instagram deste cliente. Responda só o JSON pedido, em português do Brasil, sem travessão.",
        mensagens: [{ papel: "usuario", conteudo: pedido }],
        raciocinio,
        esquemaJson: ESQUEMA_DO_AJUSTE,
        referencia: { tipo: REF_AGENTE_DO_MES, id: a.conversaId },
        criadoPor: chamador.userId,
      });
      custo = s.custoUsd;
      itens = aplicarAjusteDoPlano(itens, vagas, s.json).itens;
    } catch (e) {
      registrarFalha("agente-calendario: ajuste da cadência falhou (segue o encaixe)", e, { client_id: a.clientId });
      avisos.push("Não consegui completar o plano agora: confira as vagas na conferência.");
    }
  }
  // Peça de foto sai sempre com direção concreta (o que o modelo não fechou ganha um ponto de partida).
  let completadas = 0;
  itens = itens.map((i) => {
    if (i.formato !== "foto") return i;
    const d = i.foto ?? normalizarDirecaoDeFoto(null, { tema: i.tema });
    if (!faltasDaDirecao(d).length) return { ...i, foto: d };
    completadas++;
    return { ...i, foto: direcaoDeFotoCompleta(d, i.tema) };
  });
  if (completadas) avisos.push(`${completadas} ${completadas === 1 ? "peça de foto ganhou" : "peças de foto ganharam"} direção de partida: confira ângulos, cenário e luz.`);
  const tutoriais = itens.filter((i) => pareceTutorial(i.tema)).length;
  if (tutoriais) avisos.push(`${tutoriais} ${tutoriais === 1 ? "tema ainda parece" : "temas ainda parecem"} tutorial: reescreva antes de criar.`);
  const conferencia = conferirPlano(itens, a.cadencia, a.cadencia && grade.length ? grade : null);
  const finais: ItemParaCriar[] = itens
    .map((i) => {
      const { trocou_formato: _trocou, ...resto } = i;
      return resto as ItemParaCriar;
    })
    .concat(fora)
    .sort((x, y) => x.data.localeCompare(y.data));
  return {
    criacao: { ...a.criacao, itens: finais, conferencia: { ...conferencia, cadencia: a.cadencia, avisos } },
    conferencia,
    custo,
    avisos,
  };
}

/** A cadência que vale para o mês: a mensagem, os pedidos anteriores, o plano combinado e, por último, os números do modelo. */
export function cadenciaDoPlanejamento(
  mensagem: string,
  anteriores: Array<{ papel: string; conteudo: string }>,
  planos: Array<string | null>,
  doModelo: Record<string, unknown> | null,
): CadenciaDoMes | null {
  const pedidos = anteriores.filter((m) => m.papel === "usuario").slice(-3).reverse().map((m) => ({ texto: m.conteudo, fonte: "conversa" }));
  const lida = cadenciaDasFontes([{ texto: mensagem, fonte: "pedido" }, ...pedidos, ...planos.map((t) => (t ? { texto: t, fonte: "plano" } : null))]);
  if (lida) return lida;
  if (!doModelo) return null;
  const mistura = (doModelo.mistura_semanal && typeof doModelo.mistura_semanal === "object" ? doModelo.mistura_semanal : {}) as Record<string, unknown>;
  return cadenciaDosNumeros({ por_semana: doModelo.frequencia_semanal, fotos: mistura.fotos, carrosseis: mistura.carrosseis, estaticos: mistura.estaticos, videos: mistura.videos }, "modelo");
}

async function planejarMes(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const clientId = String(corpo.client_id ?? "");
  await exigirAcessoAoCliente(chamador, clientId);
  const mensagem = texto(corpo.mensagem, MAX_CHARS_MENSAGEM_DO_MES);
  if (!mensagem) throw new ErroHttp(400, "mensagem_vazia", "Escreva o que você quer conversar sobre o mês.");
  const mes = mesDoPedido(corpo.mes);
  if (!mes) throw new ErroHttp(400, "mes_invalido", "Informe o mês do planejamento (AAAA-MM).");
  const inicio = `${mes}-01`;
  const fim = fimDoMes(mes);
  const hoje = hojeSaoPaulo();
  // Frente SPP: o Jev escolhe o método da casa do Agente do Mês em paralelo com as leituras (nunca lança).
  const spMesP = superpoderesPara(servico, { agente: "calendario.conversa", pedido: mensagem });
  // Núcleo comum (lote B): consultar antes de responder; a agenda o Mês já lê inteira.
  const cobrarDoMes = (j: Parameters<typeof cobrarJev>[0]) => cobrarJev(j, { clientId, tarefa: "calendario", referencia: { tipo: REF_AGENTE_DO_MES, id: clientId }, criadoPor: chamador.userId });
  const previasP = prepararNucleo(servico, { clientId, pedido: mensagem.slice(0, 4000), agente: "mês", ignorar: ["ler_agenda"], cobrar: cobrarDoMes });
  const mesDeHoje = hoje.slice(0, 7);
  const arquivos = normalizarArquivos(corpo.arquivos);

  const marcaP = marcaDaChamada(servico, clientId, corpo);
  // 23/10: o perfil de mistura do nicho (Jev) corre junto com as leituras.
  const misturaP = misturaDoCliente(servico, clientId, { referencia: { tipo: REF_AGENTE_DO_MES, id: clientId }, criadoPor: chamador.userId });
  const proposta = await propostaDoPlanejamento(servico, clientId, corpo.proposta_id, inicio, fim, await marcaP);
  const editavel = !!proposta && proposta.status !== "gravada" && proposta.status !== "descartada";

  // Frente AG1 (29/09): as regras que o dono já ensinou (evitar primeiro), da marca aberta.
  const regrasP = lerRegrasDoDono(servico, clientId, { areas: ["calendario", "campanha", "copy"], marcaId: corpo.marca_id });
  const [ctx, extra, imagens, conversaId, acoesCtx, mcp, kit] = await Promise.all([
    // O MCP entra à parte, com teto maior e dentro do orçamento.
    montarContexto(servico, clientId, inicio, fim, marcaP, { limiteMcp: 0, pedido: mensagem }),
    marcaP.then((m) => contextoDoPlanejamento(servico, clientId, mes, m)),
    baixarAnexos(servico, clientId, corpo.anexos),
    conversaDoAgenteDoMes(servico, clientId, chamador.userId),
    marcaP.then((m) => pecasDaAgendaParaAcoes(servico, clientId, m, mes, {
      desde: mes < mesDeHoje ? mes : mesDeHoje,
      meses: MESES_DA_AGENDA_LONGA - 1,
      max: MAX_PECAS_NA_AGENDA_LONGA,
      detalhe: true,
    })),
    contextoMcpAtivo(servico, clientId, MAX_CHARS_DO_MCP_NO_MES),
    servico.from("cliente_kit_marca").select("contexto").eq("client_id", clientId).maybeSingle(),
  ]);
  let pecasDaAgenda = acoesCtx.pecas;
  // Frente MC: o público atual é o do contexto da marca aberta (a CME não parte do público da Acerbi).
  const contextoDoKit = ((kitComMarca({ contexto: (kit.data as { contexto?: Record<string, unknown> | null } | null)?.contexto ?? {} }, await marcaP) as { contexto?: Record<string, unknown> }).contexto ?? {}) as Record<string, unknown>;
  const publicoAtual = textoDoCampo(contextoDoKit.publico).trim();

  // Conversa recente (até 24 mensagens, 40 mil caracteres cada, 240 mil no total, as mais novas primeiro).
  const { data: historico } = await servico
    .from("agente_mensagens")
    .select("papel, conteudo, anexos")
    .eq("conversa_id", conversaId)
    .eq("client_id", clientId)
    .order("criado_em", { ascending: false })
    .limit(MAX_MENSAGENS_DO_HISTORICO);
  const linhasDoHistorico = (historico ?? []) as Array<{ papel: string; conteudo: string; anexos: unknown }>;
  // 29/09: cada resposta leva o estado dos cartões (feito, desfeito, esperando) e os registros do painel
  // ("18 peças saíram para ser refeitas"). Antes o agente não sabia o que já tinha acontecido e dizia
  // "não encontrei peças desses meses" logo depois de ele mesmo tirá-las para refazer.
  const cronologico = historicoParaOModelo(linhasDoHistorico.slice().reverse(), { max: MAX_MENSAGENS_DO_HISTORICO, maxChars: MAX_CHARS_POR_MENSAGEM_DO_HISTORICO });
  const anteriores: Array<{ papel: "usuario" | "agente"; conteudo: string }> = [];
  let usadoNoHistorico = 0;
  for (let i = cronologico.length - 1; i >= 0; i--) {
    const c = cronologico[i].conteudo;
    if (usadoNoHistorico + c.length > 240_000) break;
    usadoNoHistorico += c.length;
    anteriores.unshift(cronologico[i]);
  }
  const regras = await regrasP;
  const caminhosDeLeitura: string[] = [];
  for (const m of linhasDoHistorico) {
    if (m.papel !== "usuario" || caminhosDeLeitura.length >= TURNOS_COM_ARQUIVOS) continue;
    for (const a of Array.isArray(m.anexos) ? (m.anexos as Array<Record<string, unknown>>) : []) {
      if (a && a.tipo === "arquivos_lidos" && typeof a.caminho_texto === "string" && a.caminho_texto) caminhosDeLeitura.push(a.caminho_texto);
    }
  }

  const promptDoPedido = [mensagem, arquivos.lidos.map((a) => a.texto).join("\n").slice(0, 6000), mcp.texto.slice(0, 3000)].filter(Boolean).join("\n\n");
  const [modeloDoMes, lidosAntes, decisaoDoPublico, julgamento] = await Promise.all([
    resolverModeloDoMes(corpo.modelo_id, corpo.raciocinio),
    leiturasAnteriores(servico, clientId, caminhosDeLeitura),
    julgarPublico(clientId, {
      negocio: contextoDoKit.negocio,
      oferta: contextoDoKit.oferta,
      publico: contextoDoKit.publico,
      prompt: promptDoPedido,
      evidencias: [
        ctx.dossie ? recortarDossie(ctx.dossie, 1500) : "",
        textoDoCampo(contextoDoKit.diferenciais).slice(0, 800),
        extra.aprovados_pelo_cliente_nos_ultimos_90_dias.slice(0, 12).map((a) => a.titulo).join("; "),
        extra.publicados_nos_ultimos_90_dias.slice(0, 12).map((a) => a.titulo).join("; "),
      ],
    }, conversaId, chamador.userId),
    // Frente AM: o pedido muda peças gravadas? E qual peça ele cita? (Jev, em paralelo; menos de 1 s)
    julgarPedidoNaAgenda(mensagem, pecasDaAgenda, { clientId, conversaId, criadoPor: chamador.userId, mes, recentes: anteriores.slice(-4) }),
  ]);
  pecasDaAgenda = pecasNoEscopo(pecasDaAgenda, mes, julgamento.contrato.outrosMeses);
  const { modelo, raciocinio } = modeloDoMes;
  // Pedido que veio do modo Criar já passou pelo roteamento: é de mudar o que existe.
  const pedeMudanca = corpo.roteado === true || julgamento.rota.mudar;
  let alvoDoPedido: AlvoDoPedido = pedeMudanca ? julgamento.alvo : { tipo: "nenhum" };
  if (!julgamento.contrato.outrosMeses) {
    if (alvoDoPedido.tipo === "um" && alvoDoPedido.peca.due_date?.slice(0, 7) !== mes) alvoDoPedido = { tipo: "nenhum" };
    if (alvoDoPedido.tipo === "qual") {
      const opcoes = pecasNoEscopo(alvoDoPedido.opcoes, mes, false);
      alvoDoPedido = opcoes.length > 1 ? { ...alvoDoPedido, opcoes } : opcoes.length === 1 ? { tipo: "um", peca: opcoes[0], prob: 1 } : { tipo: "nenhum" };
    }
  }

  const blocoDaProposta = proposta
    ? `\nPROPOSTA DO ESTRATEGISTA PARA ESTE MÊS (JSON; ${editavel ? "pode sugerir mudanças" : "já gravada na agenda: não muda por aqui"}):\n${JSON.stringify({
      periodo: { inicio: proposta.periodo_inicio, fim: proposta.periodo_fim },
      status: proposta.status,
      diagnostico: corta(proposta.diagnostico, 3000),
      temas: proposta.temas.map((t) => ({ id: t.id, tema: t.tema, pilar: t.pilar, fase: t.fase, objetivo: t.objetivo, escolhido: t.escolhido, formato_sugerido: t.formato_sugerido, data_sazonal: t.data_sazonal })),
      itens: proposta.itens.map((i) => ({ ...i, gravado: !!i.task_id, task_id: undefined })),
    })}\n`
    : "\nAinda não existe proposta aberta do estrategista para este mês.\n";

  const previas = await previasP;
  const mistura = await misturaP;
  const leituraDaMistura = misturaDoMes(pecasDaAgenda.filter((p) => String(p.due_date || "").slice(0, 7) === mes));
  const tarefa = `${previas.bloco ? `
${previas.bloco}
` : ""}
MÊS EM CONVERSA: ${mes} (de ${inicio} a ${fim}). Hoje é ${hoje}.
${PRIORIDADE_DO_PEDIDO}
Escopo autorizado: ${julgamento.contrato.outrosMeses ? "os meses explicitamente pedidos pela equipe" : `SOMENTE ${mes}; todos os conteúdos significa todos deste mês`}.
Formatos pedidos que precisam de ações executáveis: ${julgamento.contrato.formatos.join(", ") || "seguir a mensagem"}.
${hojeParaOAgente().texto}
${blocoDasRegras(regras)}
${blocoDaDecisaoDoPublico(decisaoDoPublico)}MENSAGEM DA EQUIPE (inteira, sem corte):
${mensagem}
${pedeMudanca ? `
A MENSAGEM PEDE PARA MUDAR CONTEÚDOS QUE JÁ ESTÃO NA AGENDA: responda com acoes_na_agenda (editar_textos, refazer, datas, formatos ou midia) nas peças que casam; não crie conteúdo novo no lugar e não diga que não consegue mudar o painel (a lista com Confirmar é a mudança). Peça repetida ou parecida é aviso, nunca motivo para não fazer.
` : ""}${blocoDoAlvo(alvoDoPedido)}${imagens.imagens.length ? `\nA equipe anexou ${imagens.imagens.length} imagem(ns) (prints de métricas, referências, fotos ou páginas de material). Use o conteúdo delas com fidelidade.\n` : ""}${notaDoSistema(imagens.aviso)}
${REGRAS_DO_AGENTE_DO_MES}
${ORIENTACAO_DA_REVISAO}
${blocoDaMistura(mistura.perfil, null)}${leituraDaMistura.repetitivo ? `
A AGENDA DE ${mes} ESTÁ REPETITIVA: ${leituraDaMistura.frase}. Quando a equipe pedir conteúdos, revisão ou o mês, proponha na resposta trocar algumas peças por vídeo ou foto (mudar_formato e midia), sem esperar ela pedir o formato.` : ""}

TAREFA: você é o estrategista planejando e executando o mês junto com a equipe. Siga o prompt geral do cliente e use os dados reais acima: o que já foi publicado e aprovado, as métricas do Instagram, as campanhas, os hypes, a agenda, o plano combinado, o MCP e os arquivos.
- Nunca invente dado, resultado, data ou evento. Traga números reais quando existirem e diga quando um dado não existe.
Devolva:
- resposta: sua fala, curta e direta (1 a 4 frases; lista curta só quando ajudar), dizendo o que vai acontecer.
- plano_do_mes: o plano COMPLETO combinado para ${mes} (resumo de 2 a 6 frases com o que foi decidido, frequencia_semanal, pilares, formatos, datas e campanhas), só quando esta conversa decidiu ou mudou algo do mês; senão null. Mantenha o que já estava combinado e continua valendo.
- proximos_meses: para cada mês seguinte sobre o qual a conversa decidiu algo, { mes: "AAAA-MM", plano } com o plano completo daquele mês; senão null.
- mudancas: ${editavel
    ? `só quando a equipe pedir para mudar a proposta do mês (trocar, tirar ou acrescentar temas ou conteúdos, mudar datas). resumo: o que muda, em 1 a 3 frases. temas: só os temas novos ou alterados (mantenha o id do alterado; tema novo recebe id novo). temas_removidos: ids dos temas que saem. itens: só os conteúdos novos ou alterados, completos (mantenha o tema_id do alterado). itens_removidos: tema_id dos conteúdos que saem. Conteúdo com "gravado": true já está na agenda e não muda aqui. A equipe vê a mudança antes de aplicar. Sem pedido de mudança, null.`
    : "sempre null (não há proposta aberta para este mês; para gerar o mês, a equipe usa o gerador de meses, que segue o plano combinado)."}
${REGRA_DAS_ACOES_NA_AGENDA}
${ORIENTACAO_VIDEO_DA_PAUTA}
- criar_conteudos: quando a equipe colar ou anexar material com vários conteúdos (pautas, calendário, legendas, planilha) ou pedir conteúdos novos em datas certas. itens: um por conteúdo, na ordem do material: data AAAA-MM-DD (a do material; sem data, os dias úteis do mês em conversa, na ordem), formato (carrossel, estatico, foto ou video; foto é post de foto real feito na Mesa Foto, com foto preenchida: assunto, objetivo, angulos, cenario, luz, pessoa, quantidade, texto_na_foto e referencias; nos outros formatos foto é null; reels e vídeo permanecem video e levam a direção estruturada em video), tema e referencia (o que o material diz daquele conteúdo: ideia, copy, roteiro, fiel e resumido em até 600 caracteres). Pedido de cadência ("3 por semana", "2 fotos e 1 carrossel") sem material: um item por post do mês em conversa, exatamente na cadência e na mistura pedidas, espalhados (3 por semana: segunda, quarta e sexta). orientacao: o porquê que vale para todos (ex.: falar com o cliente final). resumo: 1 frase. Todos os conteúdos do material entram (o painel cria em lotes). Sem pedido desse tipo, null.
- atualizar_publico: só quando a DECISÃO SOBRE O PÚBLICO mandar adaptar: { publico (o público novo, completo, como deve ficar no contexto), motivo (1 frase) }. Senão null.
${REGRA_DO_APRENDIZADO_NO_PROMPT}
Datas de conteúdos novos: as do material, como estão; sem data no material, só de segunda a sexta. Formato carrossel, estatico, foto ou video.
${editavel ? REGRAS_DOS_ITENS : ""}`;

  const tokensDoHistorico = anteriores.reduce((n, m) => n + estimarTokens(m.conteudo), 0);
  const orcamento = caberNoOrcamento([
    { chave: "arquivos", texto: blocoDosArquivos(arquivos.lidos), prioridade: 95, minimo: 60_000 },
    { chave: "contexto", texto: `${contextoEmTexto(ctx, { inicio, fim, parametros: proposta?.parametros ?? {} })}${blocoDoPlano(ctx, inicio)}`, prioridade: 90, minimo: 24_000 },
    { chave: "agenda", texto: blocoDaAgendaParaAcoes(pecasDaAgenda, acoesCtx.campanhas, julgamento.contrato.outrosMeses ? "dos meses pedidos" : `de ${mes}`), prioridade: 85, minimo: 40_000 },
    { chave: "proposta", texto: blocoDaProposta, prioridade: 80, minimo: 8_000 },
    { chave: "mcp", texto: mcp.texto, prioridade: 70, minimo: 8_000 },
    { chave: "planejamento", texto: `\nCONTEXTO DO PLANEJAMENTO (JSON, lido do painel agora; vazio significa que o dado não existe):\n${JSON.stringify(extra)}`, prioridade: 50, minimo: 4_000 },
    { chave: "arquivos_anteriores", texto: blocoDosArquivos(lidosAntes, "ARQUIVOS DE PEDIDOS ANTERIORES DESTA CONVERSA"), prioridade: 40 },
  ], TETO_TOKENS_DO_PEDIDO, estimarTokens(sistemaDoCalendario(ctx, "mes", "conversa")) + estimarTokens(tarefa) + tokensDoHistorico + imagens.imagens.length * 1_600);
  const pedido = `${orcamento.partes.map((x) => x.texto).filter(Boolean).join("\n")}\n${tarefa}`;

  const s = await chamarTexto({
    clientId,
    tarefa: "conversa",
    agente: AGENTE,
    modeloId: modelo.id,
    timeoutMs: TIMEOUT_CALENDARIO_MS,
    sistema: `${sistemaDoCalendario(ctx, "mes", "conversa")}\n${PRIORIDADE_DO_PEDIDO}\n${INSTRUCAO_DO_NUCLEO_DAS_MESAS}`,
    mensagens: [...anteriores, { papel: "usuario", conteudo: pedido, imagens: imagens.imagens.length ? imagens.imagens : undefined }],
    raciocinio,
    // Lista longa de conteúdos (criar_conteudos, editar_textos) cabe inteira na resposta.
    maxTokensSaida: 48_000,
    esquemaJson: ESQUEMA_PLANEJAMENTO_COM_METODO,
    referencia: { tipo: REF_AGENTE_DO_MES, id: conversaId },
    criadoPor: chamador.userId,
    metodo: await spMesP,
  });
  let r = (s.json ?? {}) as Record<string, unknown>;
  let custoDoReparo = 0;
  const faltantes = (saida: Record<string, unknown>) => formatosAusentes(julgamento.contrato.formatos,
    normalizarAcoesNaAgenda(saida.acoes_na_agenda, pecasDaAgenda, acoesCtx.campanhas),
    normalizarCriacao(saida.criar_conteudos, hoje));
  if (faltantes(r).length) {
    // Uma única correção curta, sem reenviar 12 meses, arquivos ou histórico obsoleto.
    const reparo = await chamarTexto({
      clientId, tarefa: "conversa", agente: AGENTE, modeloId: modelo.id,
      timeoutMs: TIMEOUT_CALENDARIO_MS, raciocinio, maxTokensSaida: 24_000,
      sistema: `${PRIORIDADE_DO_PEDIDO}\n${REGRA_DAS_ACOES_NA_AGENDA}\n${ORIENTACAO_VIDEO_DA_PAUTA}`,
      mensagens: [{ papel: "usuario", conteudo: JSON.stringify({
        instrucao: "Corrija a resposta abaixo: faltam ações executáveis para os formatos pedidos. Devolva a resposta completa corrigida. Não preserve proibições antigas de foto/vídeo. Alterne formatos nas semanas pedidas mantendo as datas; use mudar_formato para itens existentes e criar_conteudos apenas para inclusões. Não diga que salvou, a execução vem depois. Preserve títulos e legendas já preparados quando adequados. Não amplie o período.",
        mes, pedido: mensagem, formatos_obrigatorios: julgamento.contrato.formatos,
        agenda: pecasDaAgenda, resposta_anterior: r,
      }) }],
      esquemaJson: ESQUEMA_PLANEJAMENTO_COM_METODO,
      referencia: { tipo: REF_AGENTE_DO_MES, id: conversaId }, criadoPor: chamador.userId,
    });
    custoDoReparo = reparo.custoUsd;
    r = (reparo.json ?? {}) as Record<string, unknown>;
  }
  if (r.acoes_na_agenda && typeof r.acoes_na_agenda === "object") {
    const a = r.acoes_na_agenda as Record<string, unknown>;
    if (julgamento.contrato.mudarDatas === false) a.mudar_data = [];
    if (julgamento.contrato.mudarFormatos === false && !julgamento.contrato.formatos.length) a.mudar_formato = [];
  }
  if (!julgamento.contrato.outrosMeses && r.criar_conteudos) {
    const c = r.criar_conteudos as Record<string, any>;
    c.itens = (Array.isArray(c.itens) ? c.itens : []).filter((i: any) => String(i.data).slice(0, 7) === mes);
  }
  const falhaDosFormatos = faltantes(r);
  const rascunhoNaoAplicado = falhaDosFormatos.length ? r : null;
  if (falhaDosFormatos.length) {
    // O pedido pago continua registrado mesmo se a conferência impedir sua execução.
    r = { ...r, plano_do_mes: null, proximos_meses: null, acoes_na_agenda: null, criar_conteudos: null, gerar_conteudos: null, mudancas: null,
      resposta: `Não concluí a inclusão de ${falhaDosFormatos.join(" e ")}. Nenhuma peça foi alterada. O rascunho foi guardado para revisão; não considere o plano executado.` };
    alvoDoPedido = { tipo: "nenhum" };
  }

  // Plano combinado do mês e dos próximos meses: vai para a memória do estrategista.
  const planos: Array<{ mes: string; texto: string; id: string | null }> = [];
  const doMes = r.plano_do_mes ? textoDoPlano(mes, r.plano_do_mes) : null;
  if (doMes) planos.push({ mes, texto: doMes, id: await salvarPlano(servico, clientId, mes, doMes, conversaId) });
  for (const x of (Array.isArray(r.proximos_meses) ? r.proximos_meses : []).slice(0, 12)) {
    const o = (x ?? {}) as Record<string, unknown>;
    const m = mesDoPedido(o.mes);
    if (!julgamento.contrato.outrosMeses || !m || m <= mes || planos.some((p) => p.mes === m)) continue;
    const t = textoDoPlano(m, o.plano);
    if (t) planos.push({ mes: m, texto: t, id: await salvarPlano(servico, clientId, m, t, conversaId) });
  }

  // Mudança na proposta: só sugestão, com a diferença calculada aqui.
  let mudanca: Record<string, unknown> | null = null;
  if (editavel && proposta) {
    const n = normalizarPatch(proposta, r.mudancas);
    if (n) {
      const depois = aplicarPatch(proposta, n.patch);
      mudanca = {
        tipo: "mudanca",
        alvo_proposta_id: proposta.id,
        base: proposta.atualizado_em ?? null,
        periodo: { inicio: proposta.periodo_inicio, fim: proposta.periodo_fim },
        resumo: texto((r.mudancas as Record<string, unknown>)?.resumo, 1000),
        patch: n.patch,
        diferenca: diferencaDaProposta(proposta, depois),
        ajustes: n.ajustes,
      };
    }
  }

  // Peças já gravadas (apagar, refazer, datas, formatos, textos, campanhas): só a lista; a equipe confirma.
  // Frente AM: a peça citada entra na ação ("Qual delas?" quando há iguais ou parecidas; refazer quando o
  // agente não mexeu nela) e peça repetida vira aviso no cartão, nunca motivo para não fazer.
  const acaoNaAgenda = juntarAlvoNaAcao(normalizarAcoesNaAgenda(r.acoes_na_agenda, pecasDaAgenda, acoesCtx.campanhas), alvoDoPedido, pecasDaAgenda, mensagem);
  if (acaoNaAgenda && !julgamento.contrato.outrosMeses) {
    for (const k of ["apagar", "refazer", "mudar_data", "mudar_formato", "editar_textos", "midia", "trocar"] as const) {
      (acaoNaAgenda as any)[k] = (acaoNaAgenda[k] || []).filter(i => i.data?.slice(0, 7) === mes);
    }
  }
  // 24/10 (dono: "não gostei dessa semana, refaz"): o refazer do agente segue a proteção estrita; peças com arte
  // pronta, post vinculado, publicação, aprovação ou pedido do cliente ficam, e o cartão mostra quais e por quê.
  if (acaoNaAgenda && acaoNaAgenda.refazer.length) {
    const sep = await separarProtegidasDoRefazer(servico, clientId, acaoNaAgenda.refazer).catch((e) => (registrarFalha("agente-calendario: proteção do refazer não conferida", e), null));
    if (sep) {
      acaoNaAgenda.refazer = sep.livres as typeof acaoNaAgenda.refazer;
      Object.assign(acaoNaAgenda, { protegidas: sep.protegidas, protecao_estrita: true });
    }
  }
  // Gerar meses inteiros: só a proposta com o projeto; a tela mostra o custo e roda o gerador de meses.
  const pedidoDeGeracao = r.gerar_conteudos as Record<string, any> | null;
  if (pedidoDeGeracao && !julgamento.contrato.outrosMeses) pedidoDeGeracao.meses = (pedidoDeGeracao.meses || []).filter((m: string) => m.slice(0, 7) === mes);
  const geracao = normalizarGeracao(pedidoDeGeracao, mes, acoesCtx.projeto, acoesCtx.frequencia ?? 3);
  // Material colado ou anexado: conteúdos novos nas datas e formatos dele (a tela cria em lotes, com custo antes).
  let criacao = normalizarCriacao(r.criar_conteudos, hoje);
  // 02/10: a cadência e a mistura pedidas ("3 por semana, 2 fotos e 1 carrossel") são conferidas semana a
  // semana; o que falta o modelo rápido completa e a resposta diz a conta ("12 posts: 8 fotos e 4 carrosséis").
  const cadenciaLida = cadenciaDoPlanejamento(mensagem, anteriores, [doMes, blocoDoPlano(ctx, inicio)], (r.plano_do_mes ?? null) as Record<string, unknown> | null);
  // Pedido pontual ("1 post no dia 30, só esse"): nenhuma cadência completa o mês (nem a lida do próprio pedido,
  // que entendia "1 post" como "1 por semana"). Frequência dita ("3 por semana", "o mês todo") não é pontual.
  const cadenciaSemNicho = cadenciaLida && pedidoPontual(mensagem) ? null : cadenciaLida;
  // 23/10: cadência sem formatos ditos ("3 por semana") ganha a mistura do nicho; a mistura pedida sempre vale.
  const cadencia = cadenciaSemNicho && !julgamento.contrato.formatos.length ? comMisturaDoNicho(cadenciaSemNicho, mistura.perfil, mistura.formatoDoPerfil) : cadenciaSemNicho;
  let conferencia: ConferenciaDoMes | null = null;
  let custoDoAjuste = 0;
  const avisosDoAjuste: string[] = [];
  if (criacao) {
    const ajuste = await ajustarCriacao(chamador, {
      clientId,
      criacao,
      cadencia,
      inicio,
      fim,
      hoje,
      conversaId,
      contexto: contextoEmTexto(ctx, { inicio, fim, parametros: proposta?.parametros ?? {} }, { enxuto: true }),
    });
    criacao = ajuste.criacao;
    conferencia = ajuste.conferencia;
    custoDoAjuste = ajuste.custo;
    avisosDoAjuste.push(...ajuste.avisos);
  }
  // O gerador de meses recebe a cadência (propor_temas e detalhar seguem a grade de datas e formatos).
  if (geracao && cadencia) (geracao as unknown as Record<string, unknown>).cadencia = cadencia;
  // Público novo e real: proposta de atualizar o contexto (Confirmar e Desfazer).
  const acaoDoPublico = acaoDeAtualizarPublico(r.atualizar_publico, publicoAtual, decisaoDoPublico, clientId);

  // Imagem anexada que ficou de fora (anti-bug 26/09, AB2): a equipe lê o aviso na resposta.
  // Frente AM: com "Qual delas?" ou a troca preparada pelo painel, a fala diz o que fazer no cartão.
  // Frente SPP: tudo aqui é proposta com Confirmar; "pronto" sem ação ganha o aviso e o método vira a linha "Método:".
  // Quadros do texto conferidos contra as leituras (o que não bate sai).
  const apresentada = await fecharNucleo(servico, texto(r.resposta, 9000), previas, { clientId, agente: "mês", pedido: mensagem, userId: chamador.userId, cobrar: cobrarDoMes });
  const fechadoDoMes = await fecharComMetodo(servico, {
    usoId: s.usoId,
    metodo: await spMesP,
    // 02/10: a conferência da cadência entra na fala ("Conferido: 12 posts: 8 fotos e 4 carrosséis, 3 por semana.").
    resposta: respostaComAvisos(respostaComAvisos(apresentada.texto || "Anotado.", [imagens.aviso]), [fraseDaTroca(acaoNaAgenda), conferencia ? `Conferido: ${conferencia.frase}` : null, ...avisosDoAjuste]),
    declarados: r.metodos_usados,
    acaoFeita: false,
  });
  let resposta = fechadoDoMes.resposta;
  const anexosDaResposta: Record<string, unknown>[] = planos.map((p) => ({ tipo: "plano", mes: p.mes }));
  if (rascunhoNaoAplicado) anexosDaResposta.push({ tipo: "rascunho_nao_aplicado", formatos_faltantes: falhaDosFormatos, rascunho: rascunhoNaoAplicado });
  if (mudanca) anexosDaResposta.push(mudanca);
  // 29/09: o pedido do dono vai junto: o refazer em lotes usa as palavras dele como orientação
  // (antes usava o resumo do agente e a direção pedida, "menos texto, jardinagem, poda", se perdia).
  if (acaoNaAgenda) anexosDaResposta.push({ ...acaoNaAgenda, mes, outros_meses: julgamento.contrato.outrosMeses, pedido: mensagem.slice(0, 1500) });
  if (geracao) anexosDaResposta.push(geracao);
  if (criacao) anexosDaResposta.push(criacao);
  if (acaoDoPublico) anexosDaResposta.push(acaoDoPublico as unknown as Record<string, unknown>);
  if (decisaoDoPublico.decisao === "adaptar" || decisaoDoPublico.decisao === "manter" || decisaoDoPublico.decisao === "perguntar") {
    anexosDaResposta.push({ tipo: "decisao_publico", ...decisaoDoPublico });
  }
  const contextoUsado = {
    tipo: "contexto_usado",
    modelo: modelo.id,
    raciocinio: raciocinio ?? null,
    tokens: orcamento.tokens,
    pecas: pecasDaAgenda.length,
    mcp: mcp.ativos,
    arquivos: arquivos.lidos.length + lidosAntes.length,
    cortes: orcamento.cortes.map((c) => c.chave),
    pedido_de_mudanca: pedeMudanca,
    peca_citada: alvoDoPedido.tipo,
    jev_erro: julgamento.erro,
  };
  anexosDaResposta.push(contextoUsado);
  // Frente AG1: o que o pedido ensina para as próximas vezes (Jev decide) e as regras do dono que o agente seguiu.
  const aprendizado = await aprenderComOPedido(servico, {
    clientId, mensagem, regra: regraDoModelo(r.regra), agente: "do Mês", areas: ["calendario", "campanha", "copy", "geral"], areaPadrao: "calendario",
    marcaId: corpo.marca_id, userId: chamador.userId, fonte: "agente_do_mes", historico: anteriores.slice(-4).map((m) => m.conteudo),
    cobrar: (j) => cobrarJev(j, { clientId, tarefa: "calendario", referencia: { tipo: REF_AGENTE_DO_MES, id: conversaId }, criadoPor: chamador.userId }),
  });
  if (aprendizado.anexo) anexosDaResposta.push(aprendizado.anexo as unknown as Record<string, unknown>);
  const anexoSeguidas = anexoDasRegrasSeguidas(regrasSeguidasDoModelo(r.seguiu, regras));
  if (anexoSeguidas) anexosDaResposta.push(anexoSeguidas as unknown as Record<string, unknown>);
  if (fechadoDoMes.anexo) anexosDaResposta.push(fechadoDoMes.anexo as unknown as Record<string, unknown>);

  const caminhoDaLeitura = await guardarLeitura(servico, clientId, arquivos.lidos);
  await registrarMensagens(servico, conversaId, clientId, [
    {
      papel: "usuario",
      conteudo: mensagem,
      anexos: [
        ...imagens.caminhos.map((c) => ({ caminho: c })),
        ...(arquivos.lidos.length || arquivos.nao_lidos.length ? [resumoDosArquivos(arquivos.lidos, arquivos.nao_lidos, caminhoDaLeitura)] : []),
      ],
    },
  ]);
  const { data: msgAgente, error: erroMsg } = await servico
    .from("agente_mensagens")
    .insert({
      conversa_id: conversaId,
      client_id: clientId,
      criado_em: new Date(Date.now() + 5).toISOString(),
      papel: "agente",
      conteudo: resposta,
      anexos: anexosDaResposta,
      uso_id: s.usoId,
    })
    .select("id")
    .single();
  if (erroMsg || !msgAgente) {
    throw new ErroHttp(503, "resposta_nao_guardada", "O agente respondeu, mas a resposta não foi guardada. Tente de novo.", { uso_id: s.usoId, custo_usd: s.custoUsd });
  }
  let execucao: Record<string, unknown> | null = null;
  if (corpo.aplicar_direto === true && podeAplicarDireto(acaoNaAgenda)) {
    try {
      const feita = await executarAcaoNaAgenda(servico, chamador, { mensagem_id: msgAgente.id });
      execucao = await feita.json();
      const resumo = resumoDoRecibo(execucao?.anexo as Parameters<typeof resumoDoRecibo>[0]);
      if (resumo) {
        resposta = resumo;
        const { error } = await servico.from("agente_mensagens").update({ conteudo: resposta }).eq("id", msgAgente.id).eq("client_id", clientId);
        if (error) registrarFalha("agente-calendario: resumo final não salvo; recibo preservado", error);
      }
    } catch (e) {
      execucao = { falhas: 1, erro: e instanceof Error ? e.message : "A alteração não foi aplicada." };
      await registrarMensagens(servico, conversaId, clientId, [{ papel: "sistema", conteudo: `Não concluído: ${String(execucao!.erro)} A proposta de alteração está no cartão; não envie o pedido novamente para gerar outra cobrança.` }]);
    }
  }
  if (!acaoNaAgenda && !criacao && !geracao && !mudanca) {
    await registrarMensagens(servico, conversaId, clientId, [{ papel: "sistema", conteudo: "Nenhum conteúdo foi criado ou alterado na agenda nesta resposta. O plano/conversa não é uma execução." }]);
  }
  console.log("[agente-calendario] planejar_mes v2", { client_id: clientId, modelo: modelo.id, raciocinio, tokens: orcamento.tokens, cortes: orcamento.cortes, pecas: pecasDaAgenda.length, mcp: mcp.ativos, arquivos: arquivos.lidos.length, publico: decisaoDoPublico.decisao });

  return json({
    resposta,
    planos,
    mudanca,
    acao_agenda: execucao?.anexo || (acaoNaAgenda ? { ...acaoNaAgenda, mes, pedido: mensagem.slice(0, 1500) } : null),
    execucao,
    ...(Number(execucao?.falhas) > 0 ? { parcial: true, motivo: "Nem todas as alterações foram confirmadas. Confira o resultado no cartão da agenda antes de continuar." } : {}),
    ...(falhaDosFormatos.length || (!acaoNaAgenda && !criacao && !geracao && !mudanca && pedeMudanca) ? { falhou: true, motivo: "Esta resposta não trouxe uma alteração executável. Nenhum conteúdo foi criado ou alterado na agenda." } : {}),
    aprendizado: aprendizado.anexo,
    gerar_conteudos: geracao,
    criar_conteudos: criacao,
    conferencia,
    cadencia,
    acao_publico: acaoDoPublico,
    decisao_publico: decisaoDoPublico,
    contexto_usado: contextoUsado,
    arquivos: { lidos: arquivos.lidos.length, nao_lidos: arquivos.nao_lidos.length, cortados: arquivos.cortados },
    avisos: imagens.aviso ? [imagens.aviso] : [],
    mensagem_id: (msgAgente as { id: string }).id,
    conversa_id: conversaId,
    proposta_id: proposta?.id ?? null,
    custo_usd: Math.round((s.custoUsd + custoDoAjuste + custoDoReparo) * 1e6) / 1e6,
    saldo_usd: s.saldoUsd,
    reserva_usada: s.reservaUsada ?? null,
  });
}

/**
 * aplicar_mudanca { mensagem_id, descartar? }: aplica na proposta a mudança
 * que o agente sugeriu naquela mensagem (ou descarta). Só vale sobre a versão
 * da proposta que o agente leu; se ela mudou depois, pede para conversar de novo.
 */
async function aplicarMudanca(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const id = String(corpo.mensagem_id ?? "");
  if (!UUID.test(id)) throw new ErroHttp(400, "mensagem_invalida", "mensagem_id precisa ser um UUID.");
  const { data: msg, error } = await servico.from("agente_mensagens").select("id, client_id, conversa_id, anexos").eq("id", id).maybeSingle();
  if (error) throw new ErroHttp(500, "mensagem_indisponivel", "Não foi possível ler a mensagem do agente.");
  if (!msg) throw new ErroHttp(404, "mensagem_inexistente", "Mensagem não encontrada.");
  const m = msg as { id: string; client_id: string; conversa_id: string; anexos: unknown };
  await exigirAcessoAoCliente(chamador, m.client_id);
  const anexos = Array.isArray(m.anexos) ? (m.anexos as Record<string, unknown>[]) : [];
  const i = anexos.findIndex((a) => a && a.tipo === "mudanca");
  if (i < 0) throw new ErroHttp(404, "mudanca_inexistente", "Esta mensagem não tem mudança sugerida.");
  const sugestao = anexos[i];
  if (sugestao.aplicada_em) throw new ErroHttp(409, "mudanca_ja_aplicada", "Esta mudança já foi aplicada.");
  if (sugestao.descartada_em) throw new ErroHttp(409, "mudanca_descartada", "Esta mudança foi descartada. Peça de novo ao agente.");

  const marcar = async (campo: "aplicada_em" | "descartada_em") => {
    const novos = anexos.slice();
    novos[i] = { ...sugestao, [campo]: new Date().toISOString() };
    await servico.from("agente_mensagens").update({ anexos: novos }).eq("id", m.id).eq("client_id", m.client_id);
    return novos[i];
  };

  if (corpo.descartar === true) return json({ anexo: await marcar("descartada_em") });

  const p = await carregarProposta(servico, sugestao.alvo_proposta_id);
  if (p.client_id !== m.client_id) throw new ErroHttp(403, "proposta_de_outro_cliente", "A proposta não é deste cliente.");
  exigirEditavel(p);
  if (p.task_ids.length > 0) {
    throw new ErroHttp(409, "proposta_ja_na_agenda", "Parte desta proposta já entrou na agenda. Grave o resto primeiro e ajuste pela Agenda do mês.");
  }
  if (sugestao.base && p.atualizado_em && String(sugestao.base) !== String(p.atualizado_em)) {
    throw new ErroHttp(409, "proposta_mudou", "A proposta mudou depois desta sugestão. Peça de novo ao agente para ele ler a versão atual.");
  }
  const patch = (sugestao.patch ?? {}) as Partial<PatchDaProposta>;
  const depois = aplicarPatch(p, {
    temas: Array.isArray(patch.temas) ? patch.temas : [],
    temas_removidos: Array.isArray(patch.temas_removidos) ? patch.temas_removidos.map(String) : [],
    itens: Array.isArray(patch.itens) ? patch.itens : [],
    itens_removidos: Array.isArray(patch.itens_removidos) ? patch.itens_removidos.map(String) : [],
  });
  const atualizada = await salvarProposta(servico, p, depois);
  const anexo = await marcar("aplicada_em");
  await registrarMensagens(servico, m.conversa_id, m.client_id, [
    { papel: "sistema", conteudo: `Mudanças aplicadas na proposta de ${p.periodo_inicio} a ${p.periodo_fim}.` },
  ]);
  return json({ proposta: atualizada, anexo });
}

// ------------------------------------------- apagar conteúdo que não serviu

/** Memória do estrategista: o que a equipe apagou, para não voltar a propor. */
async function lembrarDoApagado(servico: SupabaseClient, clientId: string, referenciaId: string, textoMemoria: string): Promise<string | null> {
  const { data, error } = await servico
    .from("agente_memoria")
    .insert({ client_id: clientId, agente: AGENTE, tipo: "evitar", origem: "ajuste", referencia_id: referenciaId, texto: textoMemoria.slice(0, 4000) })
    .select("id")
    .single();
  if (error || !data) return null;
  return (data as { id: string }).id;
}

/** Desfazer: a memória do apagado deixa de valer. */
async function esquecerMemoria(servico: SupabaseClient, clientId: string, id: unknown) {
  const mid = String(id ?? "");
  if (!UUID.test(mid)) return;
  await servico.from("agente_memoria").update({ ativa: false }).eq("id", mid).eq("client_id", clientId).eq("agente", AGENTE);
}

/**
 * tirar_item { proposta_id, tema_id, indice? }: apaga um conteúdo da proposta
 * antes de gravar. O tema dele deixa de ser escolhido (detalhar não recria) e
 * a memória do estrategista guarda o que não serviu. Conteúdo que já entrou na
 * agenda sai pela Agenda do mês (arquivar_item_agenda).
 */
async function tirarItem(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const p = await carregarProposta(servico, corpo.proposta_id);
  await exigirAcessoAoCliente(chamador, p.client_id);
  exigirEditavel(p);
  const temaId = texto(corpo.tema_id, 40);
  if (!temaId) throw new ErroHttp(400, "tema_id_ausente", "Informe o conteúdo (tema_id) que sai da proposta.");
  const pedido = Number(corpo.indice);
  let indice = Number.isInteger(pedido) && p.itens[pedido] && p.itens[pedido].tema_id === temaId ? pedido : -1;
  if (indice < 0) indice = p.itens.findIndex((i) => i.tema_id === temaId);
  if (indice < 0) throw new ErroHttp(404, "item_inexistente", "Este conteúdo não está mais na proposta. Atualize a tela.");
  const item = p.itens[indice];
  if (item.task_id || p.task_ids.length > 0) {
    throw new ErroHttp(409, "item_na_agenda", "Esta proposta já começou a entrar na agenda. Apague o conteúdo pela Agenda do mês.");
  }
  const itens = p.itens.filter((_, k) => k !== indice);
  const tema = p.temas.find((t) => t.id === item.tema_id);
  const temas = itens.some((i) => i.tema_id === item.tema_id) ? p.temas : p.temas.map((t) => (t.id === item.tema_id ? { ...t, escolhido: false } : t));
  const atualizada = await salvarProposta(servico, p, { itens, temas, status: statusDaProposta(p, temas, itens) });
  const memoriaId = await lembrarDoApagado(
    servico,
    p.client_id,
    p.id,
    `A equipe apagou o conteúdo proposto "${item.tema}"${item.gancho ? ` (gancho: ${item.gancho})` : ""}. Não proponha de novo o mesmo tema e gancho sem pedido.`,
  );
  return json({ proposta: atualizada, removido: { item, indice, tema_escolhido: tema ? tema.escolhido : null }, memoria_id: memoriaId });
}

/** repor_item { proposta_id, item, indice?, tema_escolhido?, memoria_id? }: desfaz o tirar_item. */
async function reporItem(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const p = await carregarProposta(servico, corpo.proposta_id);
  await exigirAcessoAoCliente(chamador, p.client_id);
  exigirEditavel(p);
  if (p.task_ids.length > 0) throw new ErroHttp(409, "item_na_agenda", "Esta proposta já começou a entrar na agenda.");
  const bruto = corpo.item;
  if (!bruto || typeof bruto !== "object") throw new ErroHttp(400, "item_ausente", "Informe o conteúdo que volta para a proposta.");
  const temaId = texto((bruto as Record<string, unknown>).tema_id, 40);
  if (!temaId) throw new ErroHttp(400, "tema_id_ausente", "O conteúdo precisa do tema_id.");
  await esquecerMemoria(servico, p.client_id, corpo.memoria_id);
  if (p.itens.some((i) => i.tema_id === temaId)) return json({ proposta: p, ja_estava: true });

  const item = normalizarItem(bruto, diasUteisDaProposta(p));
  item.tema_id = temaId;
  if (typeof p.parametros.campanha_id === "string") item.campanha_id = p.parametros.campanha_id;
  const itens = p.itens.slice();
  const indice = Number(corpo.indice);
  if (Number.isInteger(indice) && indice >= 0 && indice <= itens.length) itens.splice(indice, 0, item);
  else itens.push(item);
  const temas = corpo.tema_escolhido === false ? p.temas : p.temas.map((t) => (t.id === temaId ? { ...t, escolhido: true } : t));
  const atualizada = await salvarProposta(servico, p, { itens, temas, status: statusDaProposta(p, temas, itens) });
  return json({ proposta: atualizada });
}

type TarefaDaAgenda = { id: string; title: string; due_date: string | null; source: string | null; deleted_at: string | null; project_id: string };

async function tarefaDoCliente(servico: SupabaseClient, taskId: unknown, clientId: string): Promise<TarefaDaAgenda> {
  const id = String(taskId ?? "");
  if (!UUID.test(id)) throw new ErroHttp(400, "task_id_invalido", "task_id precisa ser um UUID.");
  const { data, error } = await servico.from("tasks").select("id, title, due_date, source, deleted_at, project_id").eq("id", id).maybeSingle();
  if (error) throw new ErroHttp(500, "item_indisponivel", "Não foi possível ler o item da agenda.");
  if (!data) throw new ErroHttp(404, "item_inexistente", "Este item não está mais na agenda.");
  const t = data as TarefaDaAgenda;
  const { data: projeto } = await servico.from("projects").select("client_id").eq("id", t.project_id).maybeSingle();
  if (!projeto || (projeto as { client_id: string }).client_id !== clientId) {
    throw new ErroHttp(403, "item_de_outro_cliente", "Este item não é deste cliente.");
  }
  return t;
}

/** Entrega que trava o apagar: a aprovação do cliente não pode sumir. */
const ENTREGAS_QUE_TRAVAM = ["aprovado", "agendado"];

/**
 * arquivar_item_agenda { client_id, task_id, confirmar_arte? }: tira da agenda
 * um conteúdo que não serviu, arquivando a tarefa (deleted_at, dá para
 * desfazer com restaurar_item_agenda). Não sai: tarefa de pedido do cliente,
 * pauta com publicação agendada ou no ar, arte aprovada ou agendada. Com arte
 * já feita no Estúdio pede confirmar_arte; nenhum arquivo é apagado.
 */
async function arquivarItemDaAgenda(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const clientId = String(corpo.client_id ?? "");
  await exigirAcessoAoCliente(chamador, clientId);
  const t = await tarefaDoCliente(servico, corpo.task_id, clientId);
  const titulo = String(t.title || "").trim() || "conteúdo sem título";
  if (t.deleted_at) return json({ task_id: t.id, titulo, ja_estava_apagado: true, arte: false, memoria_id: null });
  if (requestIdFromTaskSource(t.source)) {
    throw new ErroHttp(409, "item_de_pedido", "Este item veio de um pedido do cliente. Desvincule e reabra o pedido em vez de apagar.");
  }
  const { data: vinculo } = await servico.from("editorial_post_internal").select("post_id").eq("task_id", t.id).maybeSingle();
  const postId = (vinculo as { post_id?: string } | null)?.post_id ?? null;
  if (postId) {
    const { data: pubs } = await servico.from("editorial_publications").select("status").eq("post_id", postId).in("status", ["scheduled", "published"]).limit(1);
    const pub = ((pubs ?? []) as Array<{ status: string }>)[0];
    if (pub) {
      throw new ErroHttp(
        409,
        pub.status === "published" ? "item_publicado" : "item_agendado",
        pub.status === "published"
          ? "Este conteúdo já foi publicado. Ele fica na agenda como histórico."
          : "A publicação deste conteúdo está agendada. Cancele o agendamento na Agenda antes de apagar.",
      );
    }
  }
  const { data: trabalhos } = await servico
    .from("estudio_trabalhos")
    .select("status, entrega_status, cards")
    .eq("client_id", clientId)
    .eq("task_id", t.id)
    .order("atualizado_em", { ascending: false })
    .limit(5);
  const lista = (trabalhos ?? []) as Array<{ status: string; entrega_status: string | null; cards: unknown }>;
  if (lista.some((w) => w.entrega_status && ENTREGAS_QUE_TRAVAM.includes(w.entrega_status))) {
    throw new ErroHttp(409, "arte_aprovada", "A arte deste conteúdo já foi aprovada ou agendada. Ele não sai por aqui para a aprovação não se perder.");
  }
  const temArte = lista.some((w) => ["gerando", "pronto", "entregue"].includes(w.status) || !!w.entrega_status || (Array.isArray(w.cards) && w.cards.length > 0));
  if (temArte && corpo.confirmar_arte !== true) {
    throw new ErroHttp(409, "item_com_arte", "Este conteúdo já tem arte no Estúdio. Confirme para apagar: a arte fica guardada no Estúdio e nenhum arquivo é apagado.", { arte: true });
  }

  // Frente AE (28/09, dono: "apagar os conteúdos que não quero mais pela faixa do Estúdio"): com
  // arquivar_post, o post da Agenda só planejado sai junto (archive_editorial_post, com o JWT de quem
  // pediu, antes da tarefa: se o banco recusar, nada muda). Agendado ou no ar já parou acima.
  let postArquivado: string | null = null;
  if (corpo.arquivar_post === true && postId) {
    const { data: post } = await servico.from("editorial_posts").select("id, version, archived_at").eq("id", postId).eq("client_id", clientId).maybeSingle();
    const p = post as { id: string; version: number; archived_at: string | null } | null;
    if (p && !p.archived_at) {
      const { error: erroDoPost } = await clienteDoChamador(chamador.token).rpc("archive_editorial_post", { p_post_id: p.id, p_expected_version: p.version });
      if (erroDoPost) {
        throw new ErroHttp(409, "post_nao_arquivado", "O post deste conteúdo na Agenda não pôde ser arquivado agora. Nada foi mudado; tente de novo ou arquive pela Agenda.");
      }
      postArquivado = p.id;
    }
  }

  const inicio = Date.now();
  const { error } = await servico.from("tasks").update({ deleted_at: new Date().toISOString() }).eq("id", t.id).is("deleted_at", null);
  if (error) throw new ErroHttp(500, "item_nao_apagado", "Não foi possível apagar o item da agenda. Tente de novo.");
  const memoriaId = await lembrarDoApagado(
    servico,
    clientId,
    t.id,
    `A equipe apagou da agenda o conteúdo "${titulo}"${t.due_date ? ` de ${t.due_date}` : ""}. Não proponha de novo o mesmo tema sem pedido.`,
  );
  await auditLog({
    correlationId: crypto.randomUUID(), toolName: "mesa_apagar_item_da_agenda", origin: "mesa:agente-calendario",
    keyId: `${PRINCIPAL_MESA}:${chamador.userId}`, scopes: ["editorial:write"],
    input: { client_id: clientId, task_id: t.id, confirmar_arte: corpo.confirmar_arte === true, post_arquivado: postArquivado },
    success: true, statusCode: 200, durationMs: Date.now() - inicio, resultRef: t.id,
  });
  return json({ task_id: t.id, titulo, arte: temArte, memoria_id: memoriaId, post_arquivado: postArquivado });
}

/**
 * Frente AE: desfaz o arquivamento do post planejado que saiu junto com o
 * item (o inverso exato do archive_editorial_post: volta o estado de
 * produção que o evento post_archived guardou). As publicações planejadas
 * que o arquivamento cancelou não voltam sozinhas: a data é confirmada de
 * novo na Entrega. Só o post ligado a este item; falha vira aviso.
 */
async function desarquivarPostDoItem(servico: SupabaseClient, clientId: string, taskId: string, postId: unknown): Promise<string | null> {
  const id = String(postId ?? "");
  if (!UUID.test(id)) return null;
  const { data: vinculo } = await servico.from("editorial_post_internal").select("post_id").eq("task_id", taskId).eq("post_id", id).maybeSingle();
  if (!vinculo) return "O post da Agenda não é deste item: ficou como estava.";
  const { data: post } = await servico.from("editorial_posts").select("id, archived_at").eq("id", id).eq("client_id", clientId).maybeSingle();
  if (!post || !(post as { archived_at: string | null }).archived_at) return null;
  const { data: eventos } = await servico
    .from("editorial_events")
    .select("from_status")
    .eq("post_id", id)
    .eq("event_type", "post_archived")
    .order("created_at", { ascending: false })
    .limit(1);
  const antes = String(((eventos ?? []) as { from_status: string | null }[])[0]?.from_status || "draft");
  const volta = ["draft", "production", "ready"].includes(antes) ? antes : "draft";
  const { error } = await servico.from("editorial_posts").update({ production_status: volta, archived_at: null }).eq("id", id).eq("client_id", clientId);
  return error ? "O item voltou, mas o post da Agenda continua arquivado. Entregue a arte de novo para ele voltar." : null;
}

/** restaurar_item_agenda { client_id, task_id, memoria_id? }: desfaz o arquivar_item_agenda. */
async function restaurarItemDaAgenda(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const clientId = String(corpo.client_id ?? "");
  await exigirAcessoAoCliente(chamador, clientId);
  const t = await tarefaDoCliente(servico, corpo.task_id, clientId);
  await esquecerMemoria(servico, clientId, corpo.memoria_id);
  if (!t.deleted_at) return json({ task_id: t.id, ja_estava_na_agenda: true });
  const inicio = Date.now();
  const { error } = await servico.from("tasks").update({ deleted_at: null }).eq("id", t.id);
  if (error) throw new ErroHttp(500, "item_nao_restaurado", "Não foi possível devolver o item para a agenda. Tente de novo.");
  // Frente AE: o post planejado que saiu junto volta também.
  const avisoDoPost = corpo.post_id ? await desarquivarPostDoItem(servico, clientId, t.id, corpo.post_id).catch((e) => (registrarFalha("agente-calendario: desarquivarPostDoItem falhou", e), "O post da Agenda continua arquivado.")) : null;
  await auditLog({
    correlationId: crypto.randomUUID(), toolName: "mesa_restaurar_item_da_agenda", origin: "mesa:agente-calendario",
    keyId: `${PRINCIPAL_MESA}:${chamador.userId}`, scopes: ["editorial:write"],
    input: { client_id: clientId, task_id: t.id },
    success: true, statusCode: 200, durationMs: Date.now() - inicio, resultRef: t.id,
  });
  return json({ task_id: t.id, titulo: t.title, aviso: avisoDoPost });
}

/** Anexo acao_agenda de uma mensagem do agente do mês, com o acesso conferido. */
async function acaoDaMensagem(servico: SupabaseClient, chamador: Chamador, mensagemId: unknown) {
  const id = String(mensagemId ?? "");
  if (!UUID.test(id)) throw new ErroHttp(400, "mensagem_invalida", "mensagem_id precisa ser um UUID.");
  const { data: msg, error } = await servico.from("agente_mensagens").select("id, client_id, conversa_id, anexos").eq("id", id).maybeSingle();
  if (error) throw new ErroHttp(500, "mensagem_indisponivel", "Não foi possível ler a mensagem do agente.");
  if (!msg) throw new ErroHttp(404, "mensagem_inexistente", "Mensagem não encontrada.");
  const m = msg as { id: string; client_id: string; conversa_id: string; anexos: unknown };
  await exigirAcessoAoCliente(chamador, m.client_id);
  let anexos = Array.isArray(m.anexos) ? (m.anexos as Record<string, unknown>[]) : [];
  const i = anexos.findIndex((a) => a && a.tipo === "acao_agenda");
  if (i < 0) throw new ErroHttp(404, "acao_inexistente", "Esta mensagem não tem ação na agenda.");
  const acao = anexos[i] as AcaoNaAgenda & Record<string, unknown>;
  const gravar = async (novo: Record<string, unknown>) => {
    const lista = anexos.slice();
    lista[i] = novo;
    anexos = await gravarAnexosConfirmados(servico, m, anexos, lista);
    return anexos[i];
  };
  return { m, acao, gravar };
}

type ResultadoDaAcao = { task_id: string; titulo: string; ok: boolean; motivo?: string; memoria_id?: string | null; de?: string | null; para?: string; passos?: PassoDoFormato[] };
type ResultadoDaCampanha = { campanha_id: string; titulo: string; ok: boolean; motivo?: string; antes?: Record<string, unknown>; depois?: Record<string, unknown> };

/** Motivo que impede mexer numa peça gravada (publicação agendada ou no ar, arte aprovada ou agendada). Null quando pode. */
async function travaDaPeca(servico: SupabaseClient, clientId: string, taskId: string): Promise<string | null> {
  const { data: vinculo } = await servico.from("editorial_post_internal").select("post_id").eq("task_id", taskId).maybeSingle();
  const postId = (vinculo as { post_id?: string } | null)?.post_id ?? null;
  if (postId) {
    const { data: pubs } = await servico.from("editorial_publications").select("status").eq("post_id", postId).in("status", ["scheduled", "published"]).limit(1);
    if ((pubs ?? []).length) return "A publicação desta peça já está agendada ou no ar. Mude pela Agenda.";
  }
  const { data: trabalhos } = await servico.from("estudio_trabalhos").select("entrega_status").eq("client_id", clientId).eq("task_id", taskId).limit(5);
  if (((trabalhos ?? []) as Array<{ entrega_status: string | null }>).some((w) => w.entrega_status && ENTREGAS_QUE_TRAVAM.includes(w.entrega_status))) {
    return "A arte desta peça já foi aprovada ou agendada. Ela não muda por aqui para a aprovação não se perder.";
  }
  return null;
}

/** Apaga (arquiva) uma lista de peças em lotes de 5, com as travas do arquivar_item_agenda. */
async function arquivarPecas(servico: SupabaseClient, chamador: Chamador, clientId: string, itens: Array<{ task_id: string; titulo: string }>): Promise<ResultadoDaAcao[]> {
  const saida: ResultadoDaAcao[] = [];
  for (let k = 0; k < itens.length; k += 5) {
    const lote = itens.slice(k, k + 5);
    const feitos = await Promise.all(lote.map(async (it): Promise<ResultadoDaAcao> => {
      try {
        const r = await arquivarItemDaAgenda(servico, chamador, { client_id: clientId, task_id: it.task_id, confirmar_arte: true });
        const j = (await r.json()) as { memoria_id?: string | null; ja_estava_apagado?: boolean };
        return { task_id: it.task_id, titulo: it.titulo, ok: true, memoria_id: j.memoria_id ?? null, motivo: j.ja_estava_apagado ? "já estava fora da agenda" : undefined };
      } catch (e) {
        return { task_id: it.task_id, titulo: it.titulo, ok: false, motivo: e instanceof Error ? e.message : "Não foi possível apagar." };
      }
    }));
    saida.push(...feitos);
  }
  return saida;
}

type AntesDoTexto = {
  title: string;
  description: string | null;
  proposta_id: string | null;
  indice: number | null;
  item: Record<string, unknown> | null;
  post_id: string | null;
  post: { title: string | null; default_caption: string | null } | null;
};
/** Prova do que mudou: a peça relida do banco depois de gravar (frente AM). */
type DepoisDoTexto = { title: string | null; description: string | null };
type ResultadoDoTexto = { task_id: string; titulo: string; ok: boolean; motivo?: string; antes?: AntesDoTexto; depois?: DepoisDoTexto; campos?: string[]; passos_estudio?: PassoDoFormato[]; aviso?: string };

/** Item de proposta com os textos novos (lâminas conferidas pela regra de menos texto). */
export function itemComTextosNovos(item: Record<string, unknown>, campos: CamposDeTexto): Record<string, unknown> {
  const novo: Record<string, unknown> = { ...item };
  for (const k of ["tema", "gancho", "copy", "cta", "publico"] as const) if (campos[k]) novo[k] = campos[k];
  // Frente CPY: a legenda revisada passa pelo motor de copy; os avisos dela trocam os da legenda antiga e ficam junto dos das lâminas.
  if (campos.copy) {
    const legenda = copyDoItem(campos.copy, novo.cta);
    if (legenda.texto) novo.copy = legenda.texto;
    const antes = Array.isArray(item.avisos_de_texto) ? (item.avisos_de_texto as unknown[]).map(String) : [];
    const todos = antes.filter((a) => a.indexOf("Legenda: ") !== 0).concat(legenda.avisos);
    if (todos.length) novo.avisos_de_texto = todos;
    else delete novo.avisos_de_texto;
  }
  if (campos.cards && campos.cards.length && Array.isArray(item.cards)) {
    const porOrdem = new Map(campos.cards.map((c) => [c.ordem, c.texto]));
    const cards = (item.cards as Array<Record<string, unknown>>).map((c, i) => {
      const ordem = Number(c.ordem) || i + 1;
      return porOrdem.has(ordem) ? { ...c, texto: porOrdem.get(ordem) } : c;
    }) as Array<{ ordem: number; funcao?: string; texto: string }>;
    const conferido = conferirLaminas(cards);
    novo.cards = conferido.cards;
    if (conferido.avisos.length) {
      const daLegenda = Array.isArray(novo.avisos_de_texto) ? (novo.avisos_de_texto as unknown[]).map(String).filter((a) => a.indexOf("Legenda: ") === 0) : [];
      novo.avisos_de_texto = conferido.avisos.map(textoDoAviso).concat(daLegenda);
    }
  }
  return novo;
}

/** Descrição da tarefa sem roteiro gravado: os textos novos por cima do que já estava. */
export function descricaoComTextosNovos(antes: string | null, campos: CamposDeTexto): string {
  const linhas: string[] = ["Texto revisado pelo agente do mês:"];
  if (campos.tema) linhas.push(`Tema: ${campos.tema}`);
  if (campos.publico) linhas.push(`Público: ${campos.publico}`);
  if (campos.gancho) linhas.push(`Gancho: ${campos.gancho}`);
  for (const c of campos.cards || []) linhas.push(`Card ${c.ordem}: ${c.texto}`);
  if (campos.cta) linhas.push(`CTA: ${campos.cta}`);
  if (campos.copy) linhas.push("", `Legenda (copy):\n${campos.copy}`);
  const topo = linhas.join("\n");
  const resto = String(antes || "").trim();
  return (resto ? `${topo}\n\nTexto anterior:\n${resto}` : topo).slice(0, LIMITE_DESCRICAO);
}

/**
 * editar_textos na execução: lê cada peça (travas iguais às do mudar formato),
 * troca título, descrição, o item da proposta gravada (o Estúdio lê o roteiro
 * dali) e o post editorial ligado; guarda o antes para o Desfazer. Propostas
 * são regravadas uma vez cada (várias peças da mesma proposta não se atropelam).
 */
async function reescreverTextos(servico: SupabaseClient, clientId: string, edicoes: EdicaoDeTexto[]): Promise<ResultadoDoTexto[]> {
  type Preparado = { ed: EdicaoDeTexto; tarefa: { id: string; title: string; description: string | null }; postId: string | null };
  const resultados: ResultadoDoTexto[] = [];
  const prontos: Preparado[] = [];
  for (let k = 0; k < edicoes.length; k += 8) {
    await Promise.all(edicoes.slice(k, k + 8).map(async (ed) => {
      try {
        const t = await tarefaDoCliente(servico, ed.task_id, clientId);
        if (t.deleted_at) throw new Error("Esta peça não está mais na agenda.");
        const trava = await travaDaPeca(servico, clientId, t.id);
        if (trava) throw new Error(trava);
        const [{ data: tarefa }, { data: vinculo }] = await Promise.all([
          servico.from("tasks").select("id, title, description").eq("id", t.id).maybeSingle(),
          servico.from("editorial_post_internal").select("post_id").eq("task_id", t.id).maybeSingle(),
        ]);
        if (!tarefa) throw new Error("Esta peça não está mais na agenda.");
        prontos.push({ ed, tarefa: tarefa as Preparado["tarefa"], postId: (vinculo as { post_id?: string } | null)?.post_id ?? null });
      } catch (e) {
        resultados.push({ task_id: ed.task_id, titulo: ed.titulo, ok: false, motivo: e instanceof Error ? e.message : "Não foi possível reescrever." });
      }
    }));
  }
  if (!prontos.length) return resultados;

  // Proposta gravada de cada peça (o roteiro que o Estúdio lê).
  const porTarefa = new Map<string, { propostaId: string; indice: number }>();
  const propostas = new Map<string, { id: string; itens: Array<Record<string, unknown>>; campanhaId: string | null }>();
  const ids = prontos.map((x) => x.tarefa.id);
  for (let k = 0; k < ids.length; k += 80) {
    const lote = ids.slice(k, k + 80);
    const { data } = await servico.from("calendario_propostas").select("id, itens, parametros, criado_em").eq("client_id", clientId).eq("status", "gravada")
      .overlaps("task_ids", lote).order("criado_em", { ascending: false }).limit(80);
    for (const p of (data ?? []) as Array<{ id: string; itens: unknown; parametros: Record<string, unknown> | null }>) {
      const itens = Array.isArray(p.itens) ? (p.itens as Array<Record<string, unknown>>) : [];
      itens.forEach((i, indice) => {
        const t = typeof i?.task_id === "string" ? i.task_id : "";
        if (t && lote.indexOf(t) >= 0 && !porTarefa.has(t)) {
          porTarefa.set(t, { propostaId: p.id, indice });
          if (!propostas.has(p.id)) propostas.set(p.id, { id: p.id, itens: itens.slice(), campanhaId: typeof p.parametros?.campanha_id === "string" ? p.parametros.campanha_id : null });
        }
      });
    }
  }
  const campanhas = new Map<string, CampanhaNoItem | null>();
  const campanhaDoItem = async (id: string | null): Promise<CampanhaNoItem | null> => {
    if (!id || !UUID.test(id)) return null;
    if (!campanhas.has(id)) {
      const c = await carregarCampanha(servico, id).catch((e) => (registrarFalha("agente-calendario: carregarCampanha falhou", e), null));
      campanhas.set(id, c && c.client_id === clientId ? await campanhaNaAgenda(servico, c).catch((e) => (registrarFalha("agente-calendario: campanhaNaAgenda falhou", e), null)) : null);
    }
    return campanhas.get(id) ?? null;
  };

  const tocadas = new Set<string>();
  for (const x of prontos) {
    const { ed, tarefa } = x;
    try {
      const onde = porTarefa.get(tarefa.id) || null;
      const prop = onde ? propostas.get(onde.propostaId) || null : null;
      const itemAntes = prop && onde ? prop.itens[onde.indice] : null;
      let titulo = ed.campos.titulo || "";
      let descricao: string;
      if (prop && onde && itemAntes) {
        const novo = itemComTextosNovos(itemAntes, ed.campos);
        prop.itens[onde.indice] = novo;
        tocadas.add(prop.id);
        if (!titulo && ed.campos.tema && tituloNormal(String(tarefa.title || "")) === tituloNormal(String(itemAntes.tema || ""))) titulo = ed.campos.tema;
        const campanha = await campanhaDoItem((typeof novo.campanha_id === "string" ? novo.campanha_id : null) || prop.campanhaId);
        descricao = descricaoDoItem(novo as unknown as Item, prop.id, onde.indice, campanha);
      } else {
        if (!titulo && ed.campos.tema) titulo = ed.campos.tema;
        descricao = descricaoComTextosNovos(tarefa.description, ed.campos);
      }
      titulo = tituloDaReescrita(titulo, itemAntes, tarefa);
      let post: AntesDoTexto["post"] = null;
      if (x.postId && (titulo || ed.campos.copy)) {
        const { data: p } = await servico.from("editorial_posts").select("title, default_caption").eq("id", x.postId).maybeSingle();
        post = (p as AntesDoTexto["post"]) ?? null;
        const mudar: Record<string, unknown> = {};
        if (titulo) mudar.title = titulo.slice(0, 200);
        if (ed.campos.copy) mudar.default_caption = ed.campos.copy;
        if (post && Object.keys(mudar).length) await atualizarConfirmado(servico.from("editorial_posts").update(mudar).eq("id", x.postId).eq("client_id", clientId));
      }
      const mudarTarefa: Record<string, unknown> = { description: descricao };
      if (titulo) mudarTarefa.title = titulo.slice(0, 200);
      await atualizarConfirmado(servico.from("tasks").update(mudarTarefa).eq("id", tarefa.id).is("deleted_at", null));
      // Prova: relê a peça gravada (o cartão mostra o antes e o depois). O antes fica guardado para o Desfazer.
      const { data: relida } = await servico.from("tasks").select("title, description").eq("id", tarefa.id).maybeSingle();
      const depois = (relida as DepoisDoTexto | null) ?? null;
      if (!depois || depois.description !== descricao || (titulo && depois.title !== titulo.slice(0, 200))) throw new Error("A reescrita não foi confirmada no banco. Confira a peça antes de repetir.");
      resultados.push({
        task_id: tarefa.id,
        titulo: ed.titulo,
        ok: true,
        depois: depois ? { title: depois.title, description: String(depois.description || "").slice(0, 600) } : undefined,
        campos: Object.keys(ed.campos),
        antes: {
          title: tarefa.title,
          description: tarefa.description,
          proposta_id: prop ? prop.id : null,
          indice: onde ? onde.indice : null,
          item: itemAntes,
          post_id: post ? x.postId : null,
          post,
        },
      });
    } catch (e) {
      resultados.push({ task_id: ed.task_id, titulo: ed.titulo, ok: false, motivo: e instanceof Error ? e.message : "Não foi possível reescrever." });
    }
  }
  for (const id of tocadas) {
    const prop = propostas.get(id);
    if (!prop) continue;
    try {
      await atualizarConfirmado(servico.from("calendario_propostas").update({ itens: prop.itens }).eq("id", id).eq("client_id", clientId));
    } catch {
      for (const r of resultados.filter((r) => r.antes?.proposta_id === id)) { r.ok = false; r.motivo = "Alteração parcial: o texto da tarefa mudou, mas o roteiro não foi salvo. Confira a proposta antes de continuar."; }
    }
  }
  // Roteiro salvo também atualiza a direção ainda sem mídia; antes o Estúdio ficava na copy antiga.
  for (const r of resultados.filter(r => r.ok && r.antes?.proposta_id)) {
    const prop = propostas.get(r.antes!.proposta_id!);
    const item = prop?.itens.find(i => i.task_id === r.task_id);
    if (!item || !Array.isArray(item.cards) || !item.cards.length || !r.campos?.includes("cards")) continue;
    try {
      const { data: trabalhos, error } = await servico.from("estudio_trabalhos").select("id, direcao, status, cards, entrega_status").eq("client_id", clientId).eq("task_id", r.task_id);
      if (error) throw new Error("Não foi possível atualizar a direção do Estúdio.");
      const livres = (trabalhos || []).filter(w => !w.entrega_status && !["gerando", "pronto", "entregue"].includes(w.status) && !w.cards?.length);
      if (livres.length !== (trabalhos || []).length) r.aviso = "O texto da pauta foi salvo. A mídia existente foi preservada e precisa ser revisada no Estúdio.";
      if (!livres.length) continue;
      const marca = await resolverMarca(servico, clientId, { task_id: r.task_id }).then(m => lerMarcaParaDirecaoDaMarca(servico, clientId, m));
      const passos = livres.map(w => ({ tabela: "estudio_trabalhos", id: w.id,
        antes: { direcao: w.direcao, status: w.status },
        depois: { direcao: direcaoComRoteiro(w.direcao || {}, item, marca), status: "dirigido" } }));
      r.passos_estudio = await gravarPassosDoFormato(servico, passos, clientId);
    } catch (e) {
      r.aviso = `Texto salvo na agenda; sincronização do Estúdio pendente: ${e instanceof Error ? e.message : "falha de leitura"}`;
    }
  }
  return resultados;
}

/** Desfaz o editar_textos: volta título, descrição, post e o item da proposta (quando ele ainda é o da peça). */
async function desfazerTextos(servico: SupabaseClient, clientId: string, lista: ResultadoDoTexto[]): Promise<number> {
  let voltaram = 0;
  const porProposta = new Map<string, Array<{ indice: number; task_id: string; item: Record<string, unknown> }>>();
  for (const r of lista.filter((x) => x.ok && x.antes)) {
    if (r.passos_estudio?.length) await desfazerPassosDoFormato(servico, r.passos_estudio, clientId);
    const a = r.antes as AntesDoTexto;
    const { error } = await servico.from("tasks").update({ title: a.title, description: a.description }).eq("id", r.task_id);
    if (!error) voltaram++;
    if (a.post_id && a.post) await servico.from("editorial_posts").update({ title: a.post.title, default_caption: a.post.default_caption }).eq("id", a.post_id);
    if (a.proposta_id && a.item && a.indice !== null) {
      const l = porProposta.get(a.proposta_id) || [];
      l.push({ indice: a.indice, task_id: r.task_id, item: a.item });
      porProposta.set(a.proposta_id, l);
    }
  }
  for (const [id, trocas] of porProposta) {
    const { data } = await servico.from("calendario_propostas").select("itens").eq("id", id).eq("client_id", clientId).maybeSingle();
    const itens = Array.isArray((data as { itens?: unknown } | null)?.itens) ? ((data as { itens: Array<Record<string, unknown>> }).itens).slice() : null;
    if (!itens) continue;
    for (const t of trocas) if (itens[t.indice] && itens[t.indice].task_id === t.task_id) itens[t.indice] = t.item;
    await servico.from("calendario_propostas").update({ itens }).eq("id", id).eq("client_id", clientId);
  }
  return voltaram;
}

/**
 * executar_acao_agenda { mensagem_id, descartar? }: o botão de confirmar da
 * equipe. Apaga (arquivar_item_agenda, com as mesmas travas: pedido do
 * cliente, publicação agendada ou no ar, arte aprovada), refaz (apaga igual;
 * a tela gera de novo pelo pedido livre, com o custo mostrado antes), muda
 * datas e formatos, e edita campanhas. Arte já feita no Estúdio não trava o
 * apagar: a lista que a equipe confirmou já mostrava a peça, e a arte fica
 * guardada no Estúdio. Cada item responde por si; o que não pôde volta com o
 * motivo. Dá para desfazer (desfazer_acao_agenda).
 */
async function criarLoteConfirmado(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const id = String(corpo.mensagem_id || "");
  if (!UUID.test(id)) throw new ErroHttp(400, "mensagem_invalida", "Informe a mensagem da criação.");
  const { data: mensagem, error } = await servico.from("agente_mensagens").select("id, client_id, anexos").eq("id", id).single();
  if (error || !mensagem) throw new ErroHttp(404, "mensagem_inexistente", "A proposta de criação não foi encontrada.");
  await exigirAcessoAoCliente(chamador, mensagem.client_id);
  let r;
  try { r = await criarLoteNaAgenda(servico, mensagem, Number(corpo.lote), {
    criar: async (pedido) => {
      const resposta = await pedidoLivre(servico, chamador, { ...pedido, marca_id: corpo.marca_id });
      if (!resposta.ok) throw new Error("Não foi possível preparar o lote.");
      return resposta.json();
    },
    gravar: async (p) => {
      const resposta = await gravar(servico, chamador, { proposta_id: p.id, project_id: p.project_id });
      const dados = await resposta.json();
      if (!resposta.ok) throw new Error(dados.message || "Não foi possível gravar o lote.");
      return dados;
    },
  }); } catch (e) {
    if (e instanceof ErroHttp) throw e;
    throw new ErroHttp(409, "lote_nao_concluido", e instanceof Error ? e.message : "O lote não foi concluído. Confira o cartão.");
  }
  return json(r);
}

async function executarAcaoNaAgenda(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const lida = await acaoDaMensagem(servico, chamador, corpo.mensagem_id);
  const { m, gravar } = lida;
  if (lida.acao.executada_em) throw new ErroHttp(409, "acao_ja_feita", "Esta ação já foi feita.");
  if (lida.acao.descartada_em) throw new ErroHttp(409, "acao_descartada", "Esta ação foi descartada. Peça de novo ao agente.");
  if (corpo.descartar === true) return json({ anexo: await gravar({ ...lida.acao, descartada_em: new Date().toISOString() }) });
  // Frente AM: com "Qual delas?", só a peça escolhida no cartão muda (as iguais saem da lista).
  const escolhida = acaoComEscolha(lida.acao as AcaoComAlvo & Record<string, unknown>, corpo.escolha);
  if (!escolhida.ok) throw new ErroHttp(400, "escolha_invalida", escolhida.motivo);
  const acao = escolhida.acao;
  if (typeof acao.mes === "string" && acao.outros_meses === false) {
    for (const k of ["apagar", "refazer", "mudar_data", "mudar_formato", "editar_textos", "midia"] as const) {
      (acao as any)[k] = (acao[k] || []).filter(i => i.data?.slice(0, 7) === acao.mes);
    }
  }
  if (lida.acao.executando_em) throw new ErroHttp(409, "acao_em_andamento", "Esta alteração já está em andamento. Confira o resultado no cartão antes de repetir.");
  await gravar({ ...lida.acao, executando_em: new Date().toISOString() });


  const apagar = Array.isArray(acao.apagar) ? acao.apagar : [];
  const refazerPedido = Array.isArray(acao.refazer) ? acao.refazer : [];
  // 24/10: com proteção estrita (Trocar várias e o refazer do agente), a peça que ganhou arte, post ou publicação
  // depois da lista não sai: volta com o motivo e o resto segue.
  const separadas = (acao as { protecao_estrita?: boolean }).protecao_estrita
    ? await separarProtegidasDoRefazer(servico, m.client_id, refazerPedido)
    : { livres: refazerPedido, protegidas: [] as Array<{ task_id: string; titulo: string; motivo: string }> };
  const refazer = separadas.livres as typeof refazerPedido;
  const resultados = await arquivarPecas(servico, chamador, m.client_id, apagar);
  const refeitos = (await arquivarPecas(servico, chamador, m.client_id, refazer))
    .concat(separadas.protegidas.map((x) => ({ task_id: x.task_id, titulo: x.titulo, ok: false, motivo: `Ficou protegida: ${x.motivo}` })));

  const mudancas: ResultadoDaAcao[] = [];
  for (const it of Array.isArray(acao.mudar_data) ? acao.mudar_data : []) {
    try {
      const t = await tarefaDoCliente(servico, it.task_id, m.client_id);
      if (t.deleted_at) throw new Error("Esta peça não está mais na agenda.");
      const { data: vinculo } = await servico.from("editorial_post_internal").select("post_id").eq("task_id", t.id).maybeSingle();
      const postId = (vinculo as { post_id?: string } | null)?.post_id ?? null;
      if (postId) {
        const { data: pubs } = await servico.from("editorial_publications").select("status").eq("post_id", postId).in("status", ["scheduled", "published"]).limit(1);
        if ((pubs ?? []).length) throw new Error("A publicação desta peça já está agendada ou no ar. Mude pela Agenda.");
      }
      const { data: props, error: erroProps } = await servico.from("calendario_propostas").select("id, itens").eq("client_id", m.client_id).contains("task_ids", [t.id]).order("criado_em", { ascending: false }).limit(1);
      if (erroProps) throw new Error("Não foi possível conferir o roteiro da peça.");
      const p = (props as any[])?.[0];
      const passos: PassoDoFormato[] = [];
      if (p) passos.push({ tabela: "calendario_propostas", id: p.id, antes: { itens: p.itens }, depois: { itens: p.itens.map((i: any) => i.task_id === t.id ? { ...i, data: it.para } : i) } });
      passos.push({ tabela: "tasks", id: t.id, antes: { due_date: t.due_date }, depois: { due_date: it.para } });
      await gravarPassosDoFormato(servico, passos, m.client_id);
      mudancas.push({ task_id: t.id, titulo: it.titulo, ok: true, de: t.due_date, para: it.para, passos });
    } catch (e) {
      mudancas.push({ task_id: it.task_id, titulo: it.titulo, ok: false, motivo: e instanceof Error ? e.message : "Não foi possível mudar a data.", para: it.para });
    }
  }

  const formatos: ResultadoDaAcao[] = [];
  for (const it of Array.isArray(acao.mudar_formato) ? acao.mudar_formato : []) {
    try {
      const t = await tarefaDoCliente(servico, it.task_id, m.client_id);
      if (t.deleted_at) throw new Error("Esta peça não está mais na agenda.");
      const trava = await travaDaPeca(servico, m.client_id, t.id);
      if (trava) throw new Error(trava);
      const leituras = await Promise.all([
        servico.from("tasks").select("delivery_type, title, description").eq("id", t.id).single(),
        servico.from("calendario_propostas").select("id, itens").eq("client_id", m.client_id).contains("task_ids", [t.id]).order("criado_em", { ascending: false }).limit(1),
        servico.from("estudio_trabalhos").select("id, direcao, status, cards, entrega_status").eq("client_id", m.client_id).eq("task_id", t.id),
        servico.from("editorial_post_internal").select("post_id").eq("task_id", t.id),
      ]);
      if (leituras.some((r) => r.error)) throw new Error("Não foi possível conferir todo o conteúdo. Nada foi convertido.");
      const antes = leituras[0].data as any;
      const p = (leituras[1].data as any[])?.[0];
      const trabalhos = (leituras[2].data || []) as any[];
      if ((leituras[3].data as any[])?.length || trabalhos.some((w) => w.entrega_status || ["gerando", "pronto", "entregue"].includes(w.status) || w.cards?.length)) throw new Error("Este conteúdo já tem mídia ou entrega. Crie uma variação para preservar a produção existente.");
      const indice = p?.itens?.findIndex((i: any) => i.task_id === t.id) ?? -1;
      const item = indice >= 0 ? p.itens[indice] : null;
      const campos = camposDoFormato(antes, it, item);
      if (["estatico", "carrossel"].includes(campos.novo.formato) && trabalhos.length) {
        const marca = await resolverMarca(servico, m.client_id, { task_id: t.id }).then(r => lerMarcaParaDirecaoDaMarca(servico, m.client_id, r));
        campos.direcao = direcaoDoRoteiro(campos.novo.cards || [], marca, {
          postUnico: campos.novo.formato === "estatico", carrosselInfinito: false,
          conceito: String(campos.novo.tema || antes.title), levaLogo: (ordem, total) => ordem === 1 || ordem === total,
        });
      }
      const passos: PassoDoFormato[] = [];
      if (item) {
        const itens = p.itens.map((i: any, k: number) => k === indice ? campos.novo : i);
        passos.push({ tabela: "calendario_propostas", id: p.id, antes: { itens: p.itens }, depois: { itens } });
      }
      for (const w of trabalhos) passos.push({ tabela: "estudio_trabalhos", id: w.id, antes: { direcao: w.direcao, status: w.status }, depois: { direcao: campos.direcao, status: "rascunho" } });
      const description = item ? descricaoDoItem(campos.novo as Item, p.id, indice) : `${antes.description || ""}\nFormato atualizado: ${it.formato_para_nome}.`;
      passos.push({ tabela: "tasks", id: t.id, antes: { delivery_type: antes.delivery_type, title: antes.title, description: antes.description }, depois: { ...campos.tarefa, description } });
      await gravarPassosDoFormato(servico, passos, m.client_id);
      formatos.push({ task_id: t.id, titulo: it.titulo, ok: true, de: antes.delivery_type, para: campos.tarefa.delivery_type, passos });
    } catch (e) {
      formatos.push({ task_id: it.task_id, titulo: it.titulo, ok: false, motivo: e instanceof Error ? e.message : "Não foi possível mudar o formato.", para: it.formato_para });
    }
  }

  // Reescrever textos (sem gerar do zero): título, tema, gancho, lâminas, copy, CTA e público.
  const formatosFalhos = new Set(formatos.filter((r) => !r.ok).map((r) => r.task_id));
  // 23/10: a mídia de cada peça pensada pelo nicho, depois do formato (a peça que não mudou de formato fica de fora).
  const midias: Array<ResultadoDaAcao & { resumo?: string; custo_usd?: number }> = [];
  let custoDaMidia = 0;
  for (const it of (Array.isArray((acao as { midia?: unknown }).midia) ? (acao as { midia: Array<{ task_id: string; titulo: string; tipo: string; pedido?: string }> }).midia : [])) {
    if (formatosFalhos.has(it.task_id)) {
      midias.push({ task_id: it.task_id, titulo: it.titulo, ok: false, motivo: "O formato desta peça não mudou, então a mídia não foi pensada." });
      continue;
    }
    try {
      await tarefaDoCliente(servico, it.task_id, m.client_id);
      const r = await pensarEGravarMidia(servico, chamador, m.client_id, it.task_id, it.tipo, it.pedido || (acao as { pedido?: string }).pedido || null);
      custoDaMidia += r.custo;
      midias.push({ task_id: it.task_id, titulo: it.titulo, ok: true, passos: r.passos, resumo: r.plano.midia.resumo, custo_usd: r.custo });
    } catch (e) {
      midias.push({ task_id: it.task_id, titulo: it.titulo, ok: false, motivo: e instanceof Error ? e.message : "Não foi possível pensar a mídia." });
    }
  }
  const textos = await reescreverTextos(servico, m.client_id, (Array.isArray(acao.editar_textos) ? acao.editar_textos : []).filter((e) => !formatosFalhos.has(e.task_id)));

  const campanhas: ResultadoDaCampanha[] = [];
  for (const ed of Array.isArray(acao.editar_campanhas) ? acao.editar_campanhas : []) {
    try {
      const c = await carregarCampanha(servico, ed.campanha_id);
      if (c.client_id !== m.client_id) throw new Error("Esta campanha não é deste cliente.");
      const campos = (ed.campos ?? {}) as Record<string, unknown>;
      const depois: Record<string, unknown> = {};
      const antes: Record<string, unknown> = {};
      for (const k of ["nome", "status", "periodo_inicio", "periodo_fim"]) {
        if (campos[k] === undefined || campos[k] === null || campos[k] === "") continue;
        depois[k] = campos[k];
        antes[k] = (c as unknown as Record<string, unknown>)[k] ?? null;
      }
      if (!Object.keys(depois).length) throw new Error("Nada para mudar nesta campanha.");
      const { error } = await servico.from("mesa_campanhas").update(depois).eq("id", c.id).eq("client_id", m.client_id);
      if (error) throw new Error("Não foi possível editar a campanha. Confira o período e tente de novo.");
      campanhas.push({ campanha_id: c.id, titulo: c.nome, ok: true, antes, depois });
    } catch (e) {
      campanhas.push({ campanha_id: ed.campanha_id, titulo: ed.nome_atual, ok: false, motivo: e instanceof Error ? e.message : "Não foi possível editar a campanha." });
    }
  }

  const apagados = resultados.filter((r) => r.ok).length;
  const refeitosOk = refeitos.filter((r) => r.ok).length;
  const movidos = mudancas.filter((r) => r.ok).length;
  const trocados = formatos.filter((r) => r.ok).length;
  const editadas = campanhas.filter((r) => r.ok).length;
  const reescritos = textos.filter((r) => r.ok).length;
  const pensadas = midias.filter((r) => r.ok).length;
  const total = resultados.length + refeitos.length + mudancas.length + formatos.length + campanhas.length + textos.length + midias.length;
  const falhas = total - apagados - refeitosOk - movidos - trocados - editadas - reescritos - pensadas;
  const anexo = await gravar({
    ...acao,
    executada_em: new Date().toISOString(),
    executada_por: chamador.userId,
    resultados,
    refeitos,
    mudancas,
    formatos,
    campanhas_editadas: campanhas,
    textos,
    midias,
  });
  const partes: string[] = [];
  if (apagados) partes.push(`${apagados} ${apagados === 1 ? "peça apagada" : "peças apagadas"}`);
  if (refeitosOk) partes.push(`${refeitosOk} ${refeitosOk === 1 ? "peça saiu para ser refeita" : "peças saíram para ser refeitas"}`);
  if (movidos) partes.push(`${movidos} ${movidos === 1 ? "data mudada" : "datas mudadas"}`);
  if (trocados) partes.push(`${trocados} ${trocados === 1 ? "formato mudado" : "formatos mudados"}`);
  if (editadas) partes.push(`${editadas} ${editadas === 1 ? "campanha editada" : "campanhas editadas"}`);
  if (reescritos) partes.push(`${reescritos} ${reescritos === 1 ? "peça reescrita" : "peças reescritas"}`);
  if (pensadas) partes.push(`mídia pensada em ${pensadas} ${pensadas === 1 ? "peça" : "peças"}`);
  if (falhas) partes.push(`${falhas} não ${falhas === 1 ? "pôde ser feita" : "puderam ser feitas"} (motivo na lista)`);
  // Prova do que mudou (relido do banco): até 3 títulos, antes e depois.
  const provas = textos
    .filter((r) => r.ok && r.antes && r.depois && r.depois.title && r.depois.title !== r.antes.title)
    .slice(0, 3)
    .map((r) => `"${String(r.antes?.title || "").slice(0, 80)}" agora é "${String(r.depois?.title || "").slice(0, 80)}"`);
  await registrarMensagens(servico, m.conversa_id, m.client_id, [
    { papel: "sistema", conteudo: `Agenda: ${partes.join(", ") || "nada mudou"}.${provas.length ? ` ${provas.join("; ")}.` : ""} Dá para desfazer.` },
  ]);
  await auditLog({
    correlationId: crypto.randomUUID(), toolName: "mesa_acao_na_agenda", origin: "mesa:agente-calendario",
    keyId: `${PRINCIPAL_MESA}:${chamador.userId}`, scopes: ["editorial:write"],
    input: { client_id: m.client_id, mensagem_id: m.id, apagar: apagar.length, refazer: refazer.length, mudar_data: mudancas.length, mudar_formato: formatos.length, editar_campanhas: campanhas.length, editar_textos: textos.length },
    success: falhas === 0, statusCode: 200, durationMs: 0, resultRef: m.id,
  });
  return json({ anexo, apagados, refeitos: refeitosOk, movidos, formatos: trocados, campanhas: editadas, textos: reescritos, midias: pensadas, falhas, custo_usd: Math.round(custoDaMidia * 1e6) / 1e6 });
}

/** desfazer_acao_agenda { mensagem_id }: devolve o que foi apagado ou refeito, as datas, os formatos e as campanhas de antes. */
async function desfazerAcaoNaAgenda(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const { m, acao, gravar } = await acaoDaMensagem(servico, chamador, corpo.mensagem_id);
  if (!acao.executada_em) throw new ErroHttp(409, "acao_nao_feita", "Esta ação ainda não foi feita.");
  if (acao.desfeita_em) throw new ErroHttp(409, "acao_ja_desfeita", "Esta ação já foi desfeita.");
  const lista = (v: unknown) => (Array.isArray(v) ? v : []) as ResultadoDaAcao[];
  let voltaram = 0;
  for (const r of lista(acao.resultados).concat(lista(acao.refeitos)).filter((x) => x.ok && !x.motivo)) {
    try {
      await restaurarItemDaAgenda(servico, chamador, { client_id: m.client_id, task_id: r.task_id, memoria_id: r.memoria_id });
      voltaram++;
    } catch {
      // segue com as outras
    }
  }
  voltaram += await desfazerTextos(servico, m.client_id, (Array.isArray(acao.textos) ? acao.textos : []) as ResultadoDoTexto[]);
  // 23/10: a mídia pensada sai antes do formato voltar (os recibos ficam na ordem inversa da execução).
  for (const r of lista((acao as { midias?: unknown }).midias).filter((x) => x.ok && x.passos?.length).reverse()) {
    try {
      await desfazerPassosDoFormato(servico, r.passos!, m.client_id);
      voltaram++;
    } catch {
      // segue com as outras
    }
  }
  for (const r of lista(acao.formatos).filter((x) => x.ok && x.de).reverse()) {
    if (r.passos?.length) {
      await tarefaDoCliente(servico, r.task_id, m.client_id);
      await desfazerPassosDoFormato(servico, r.passos, m.client_id);
      voltaram++;
      continue;
    }
    const { error } = await servico.from("tasks").update({ delivery_type: r.de }).eq("id", r.task_id).eq("delivery_type", r.para as string);
    if (!error) voltaram++;
  }

  for (const r of lista(acao.mudancas).filter((x) => x.ok && x.de).reverse()) {
    if (r.passos?.length) { await tarefaDoCliente(servico, r.task_id, m.client_id); await desfazerPassosDoFormato(servico, r.passos, m.client_id); voltaram++; }
    else { const { error } = await servico.from("tasks").update({ due_date: r.de }).eq("id", r.task_id).eq("due_date", r.para as string); if (!error) voltaram++; }
  }
  for (const r of ((Array.isArray(acao.campanhas_editadas) ? acao.campanhas_editadas : []) as ResultadoDaCampanha[]).filter((x) => x.ok && x.antes)) {
    const { error } = await servico.from("mesa_campanhas").update(r.antes as Record<string, unknown>).eq("id", r.campanha_id).eq("client_id", m.client_id);
    if (!error) voltaram++;
  }
  const anexo = await gravar({ ...acao, desfeita_em: new Date().toISOString(), desfeita_por: chamador.userId });
  await registrarMensagens(servico, m.conversa_id, m.client_id, [
    { papel: "sistema", conteudo: `Agenda: ação desfeita (${voltaram} ${voltaram === 1 ? "item voltou" : "itens voltaram"} como estava).` },
  ]);
  await auditLog({
    correlationId: crypto.randomUUID(), toolName: "mesa_desfazer_acao_na_agenda", origin: "mesa:agente-calendario",
    keyId: `${PRINCIPAL_MESA}:${chamador.userId}`, scopes: ["editorial:write"],
    input: { client_id: m.client_id, mensagem_id: m.id }, success: true, statusCode: 200, durationMs: 0, resultRef: m.id,
  });
  return json({ anexo, voltaram });
}

/**
 * registrar_geracao { mensagem_id, descartar? }: a tela começou (ou cancelou)
 * a geração de meses inteiros que o agente propôs (anexo gerar_conteudos). Só
 * marca na conversa, para o cartão não oferecer de novo; quem gera é o
 * gerador de meses, com o custo mostrado antes.
 */
async function registrarGeracao(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const id = String(corpo.mensagem_id ?? "");
  if (!UUID.test(id)) throw new ErroHttp(400, "mensagem_invalida", "mensagem_id precisa ser um UUID.");
  const { data: msg, error } = await servico.from("agente_mensagens").select("id, client_id, conversa_id, anexos").eq("id", id).maybeSingle();
  if (error) throw new ErroHttp(500, "mensagem_indisponivel", "Não foi possível ler a mensagem do agente.");
  if (!msg) throw new ErroHttp(404, "mensagem_inexistente", "Mensagem não encontrada.");
  const mm = msg as { id: string; client_id: string; conversa_id: string; anexos: unknown };
  await exigirAcessoAoCliente(chamador, mm.client_id);
  const anexos = Array.isArray(mm.anexos) ? (mm.anexos as Record<string, unknown>[]).slice() : [];
  const i = anexos.findIndex((a) => a && a.tipo === "gerar_conteudos");
  if (i < 0) throw new ErroHttp(404, "geracao_inexistente", "Esta mensagem não tem geração de meses.");
  const g = anexos[i];
  if (g.executada_em || g.descartada_em) throw new ErroHttp(409, "geracao_ja_decidida", "Esta geração já foi começada ou cancelada.");
  const agora = new Date().toISOString();
  anexos[i] = corpo.descartar === true ? { ...g, descartada_em: agora } : { ...g, executada_em: agora, executada_por: chamador.userId };
  await servico.from("agente_mensagens").update({ anexos }).eq("id", mm.id).eq("client_id", mm.client_id);
  if (corpo.descartar !== true) {
    await auditLog({
      correlationId: crypto.randomUUID(), toolName: "mesa_gerar_meses_pelo_agente", origin: "mesa:agente-calendario",
      keyId: `${PRINCIPAL_MESA}:${chamador.userId}`, scopes: ["editorial:write"],
      input: { client_id: mm.client_id, mensagem_id: mm.id, meses: g.meses, frequencia_semanal: g.frequencia_semanal },
      success: true, statusCode: 200, durationMs: 0, resultRef: mm.id,
    });
  }
  return json({ anexo: anexos[i] });
}

// ------------------------------------------------------------ MCP do cliente (26/09)

/** itens_mcp { client_id }: o que chegou pelo MCP para o cliente e o que vale para o planejamento. */
async function itensMcp(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const clientId = String(corpo.client_id ?? "");
  await exigirAcessoAoCliente(chamador, clientId);
  const { itens, tabela } = await itensMcpDoCliente(servico, clientId);
  return json({ itens: paraATela(itens), tabela });
}

/** ativar_item_mcp { client_id, fonte, item_id, ativo }: liga ou desliga um item como contexto do planejamento. */
async function ativarItemMcp(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const clientId = String(corpo.client_id ?? "");
  await exigirAcessoAoCliente(chamador, clientId);
  const fonte = String(corpo.fonte ?? "") as FonteMcp;
  const itemId = String(corpo.item_id ?? "");
  if (FONTES_MCP.indexOf(fonte) < 0 || !UUID.test(itemId)) throw new ErroHttp(400, "item_mcp_invalido", "Item do MCP inválido.");
  if (typeof corpo.ativo !== "boolean") throw new ErroHttp(400, "ativo_invalido", "Diga se o item vale (ativo true ou false).");
  const { itens } = await itensMcpDoCliente(servico, clientId);
  const item = itens.find((i) => i.fonte === fonte && i.id === itemId);
  if (!item) throw new ErroHttp(404, "item_mcp_inexistente", "Este item do MCP não é deste cliente ou não existe mais.");
  const { error } = await servico.from(TABELA_DOS_ITENS_MCP).upsert(
    { client_id: clientId, fonte, item_id: itemId, ativo: corpo.ativo, atualizado_por: chamador.userId, atualizado_em: new Date().toISOString() },
    { onConflict: "client_id,fonte,item_id" },
  );
  if (error) {
    const falta = error.code === "42P01" || error.code === "PGRST205" || /does not exist|schema cache/i.test(error.message || "");
    throw new ErroHttp(falta ? 409 : 503, falta ? "falta_sql_mcp" : "item_mcp_nao_gravado", falta ? "A escolha ainda não pode ser guardada: falta aplicar o SQL M-01 no banco." : "Não foi possível guardar a escolha. Tente de novo.");
  }
  await auditLog({
    correlationId: crypto.randomUUID(), toolName: "mesa_item_mcp", origin: "mesa:agente-calendario",
    keyId: `${PRINCIPAL_MESA}:${chamador.userId}`, scopes: ["clients:write"],
    input: { client_id: clientId, fonte, item_id: itemId, ativo: corpo.ativo }, success: true, statusCode: 200, durationMs: 0, resultRef: itemId,
  });
  return json({ item: { ...paraATela([item])[0], ativo: corpo.ativo, padrao: false } });
}

/** Proposta acao_agente do agente do Mês (hoje: atualizar o público do contexto), com o acesso conferido. */
async function propostaDoMes(chamador: Chamador, corpo: Record<string, unknown>) {
  try {
    return await acaoGuardadaNaMensagem(clienteServico(), corpo.mensagem_id, (clientId) => exigirAcessoAoCliente(chamador, clientId), { acaoId: corpo.acao_id, agente: "mes" });
  } catch (e) {
    if (e instanceof ErroDaAcao) throw new ErroHttp(e.status, e.codigo, e.message);
    throw e;
  }
}

async function lerContextoDoKit(servico: SupabaseClient, clientId: string): Promise<{ existe: boolean; contexto: Record<string, unknown> }> {
  const { data, error } = await servico.from("cliente_kit_marca").select("contexto").eq("client_id", clientId).maybeSingle();
  if (error) throw new Error("Não foi possível ler o contexto do cliente.");
  const c = (data as { contexto?: unknown } | null)?.contexto;
  return { existe: !!data, contexto: c && typeof c === "object" && !Array.isArray(c) ? { ...(c as Record<string, unknown>) } : {} };
}

async function gravarPublicoNoKit(servico: SupabaseClient, clientId: string, publico: unknown, existe: boolean, contexto: Record<string, unknown>, userId: string) {
  const novo = { ...contexto };
  if (publico === null || publico === undefined || publico === "") delete novo.publico;
  else novo.publico = publico;
  const agora = new Date().toISOString();
  const { error } = existe
    ? await servico.from("cliente_kit_marca").update({ contexto: novo, contexto_atualizado_em: agora, atualizado_por: userId }).eq("client_id", clientId)
    : await servico.from("cliente_kit_marca").insert({ client_id: clientId, contexto: novo, contexto_atualizado_em: agora, atualizado_por: userId });
  if (error) throw new Error("Não foi possível gravar o público no contexto. Tente de novo.");
}

/** executar_acao_agente { mensagem_id, acao_id?, descartar? }: a equipe confirmou (ou cancelou) a troca do público do contexto. */
async function executarAcaoDoMes(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const guardada = await propostaDoMes(chamador, corpo);
  const clientId = guardada.mensagem.client_id;
  let r;
  try {
    r = await confirmarAcaoGuardada(guardada, async (item, acao) => {
      // Frente SEL: Melhorar o selo pedido na conversa da campanha (custa uma imagem; o custo foi mostrado antes).
      if (item.operacao === "selo_melhorar") return await melhorarSeloConfirmado(servico, chamador, acao, item, clientId, corpo);
      if (item.operacao !== "atualizar_publico" || item.alvo_id !== clientId) throw new Error("Operação desconhecida.");
      const atual = await lerContextoDoKit(servico, clientId);
      const antes = atual.contexto.publico ?? null;
      await gravarPublicoNoKit(servico, clientId, String(item.para ?? ""), atual.existe, atual.contexto, chamador.userId);
      return { desfazer: { publico_antes: antes } };
    }, { descartar: corpo.descartar === true, userId: chamador.userId, lote: 1 });
  } catch (e) {
    if (e instanceof ErroDaAcao) throw new ErroHttp(e.status, e.codigo, e.message);
    throw e;
  }
  if (corpo.descartar === true) return json({ anexo: r.anexo });
  const feitos = r.resultados.filter((x) => x.ok).length;
  const doSelo = guardada.acao.itens.some((i) => i.operacao === "selo_melhorar");
  if (guardada.mensagem.conversa_id) {
    await registrarMensagens(servico, guardada.mensagem.conversa_id, clientId, [{ papel: "sistema", conteudo: `${doSelo ? "Selo da campanha" : "Público do contexto"}: ${textoDoResultado(r.resultados)}.` }]);
  }
  await auditLog({
    correlationId: crypto.randomUUID(), toolName: doSelo ? "mesa_selo_da_campanha" : "mesa_publico_do_contexto", origin: "mesa:agente-calendario",
    keyId: `${PRINCIPAL_MESA}:${chamador.userId}`, scopes: ["clients:write"],
    input: { client_id: clientId, mensagem_id: guardada.mensagem.id }, success: feitos === r.resultados.length, statusCode: 200, durationMs: 0, resultRef: guardada.mensagem.id,
  });
  return json({ anexo: r.anexo, feitos, falhas: r.resultados.length - feitos });
}

/** desfazer_acao_agente { mensagem_id, acao_id? }: o público do contexto volta ao de antes. */
async function desfazerAcaoDoMes(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const guardada = await propostaDoMes(chamador, corpo);
  const clientId = guardada.mensagem.client_id;
  let r;
  try {
    r = await desfazerAcaoGuardada(guardada, async (x) => {
      // Frente AG1: a conversa da campanha (campo a campo e os conteúdos da proposta).
      if (x.operacao === "campanha_campo" || x.operacao === "campanha_conteudos") {
        await desfazerNaCampanha(servico, clientId, x);
        return;
      }
      // Frente SEL: o selo trocado ou melhorado na conversa volta ao de antes.
      if (x.operacao === "selo_trocar" || x.operacao === "selo_melhorar") {
        await voltarSeloDaConversa(servico, clientId, x);
        return;
      }
      const atual = await lerContextoDoKit(servico, clientId);
      await gravarPublicoNoKit(servico, clientId, (x.desfazer || {}).publico_antes ?? null, atual.existe, atual.contexto, chamador.userId);
    }, { userId: chamador.userId });
  } catch (e) {
    if (e instanceof ErroDaAcao) throw new ErroHttp(e.status, e.codigo, e.message);
    throw e;
  }
  if (guardada.mensagem.conversa_id) {
    const doSelo = guardada.acao.itens.some((i) => i.operacao === "selo_trocar" || i.operacao === "selo_melhorar");
    const daCampanha = guardada.acao.itens.some((i) => i.operacao === "campanha_campo" || i.operacao === "campanha_conteudos");
    await registrarMensagens(servico, guardada.mensagem.conversa_id, clientId, [{
      papel: "sistema",
      conteudo: doSelo
        ? `Selo da campanha: ${r.voltaram ? "voltou ao de antes" : "não voltou"}${r.falharam.length ? ` (${r.falharam[0].motivo})` : ""}.`
        : daCampanha
        ? `Campanha: ${r.voltaram} ${r.voltaram === 1 ? "mudança voltou" : "mudanças voltaram"} ao que era${r.falharam.length ? `; ${r.falharam.length} não ${r.falharam.length === 1 ? "pôde" : "puderam"} voltar` : ""}.`
        : "Público do contexto: voltou ao de antes.",
    }]);
  }
  return json({ anexo: r.anexo, voltaram: r.voltaram, falharam: r.falharam });
}

/** Volta um campo da campanha, ou os conteúdos da proposta, ao que era antes da conversa. */
async function desfazerNaCampanha(servico: SupabaseClient, clientId: string, x: ResultadoDoItem) {
  const d = (x.desfazer || {}) as Record<string, unknown>;
  if (x.operacao === "campanha_campo") {
    const c = await carregarCampanha(servico, x.alvo_id);
    if (c.client_id !== clientId) throw new Error("A campanha não é deste cliente.");
    const patch = patchParaVoltar(String(d.campo || ""), d.antes, (c.identidade ?? null) as Record<string, unknown> | null);
    const { error } = await servico.from("mesa_campanhas").update({ ...patch, atualizado_em: new Date().toISOString() }).eq("id", c.id).eq("client_id", clientId);
    if (error) throw new Error("Não foi possível voltar a campanha.");
    return;
  }
  const p = await carregarProposta(servico, x.alvo_id);
  if (p.client_id !== clientId) throw new Error("Os conteúdos não são deste cliente.");
  // O que foi para a agenda depois da conversa não sai por aqui (mexa pela Agenda).
  if (p.task_ids.length > Number(d.task_ids_antes || 0)) throw new Error("Parte destes conteúdos já foi para a agenda depois; ajuste pela Agenda.");
  const itensAntes = Array.isArray(d.itens_antes) ? (d.itens_antes as Item[]) : null;
  if (!itensAntes) throw new Error("A lista de antes não ficou guardada.");
  await salvarProposta(servico, p, { itens: itensAntes });
}

/** Frente SEL (30/09): o selo da campanha (versões, 4 caminhos, Melhorar, referências). */
const trilhaDaCampanha = acoesDaTrilha({ erro: (status, codigo, mensagem, extra) => new ErroHttp(status, codigo, mensagem, extra ?? {}), json, carregarCampanha: (s, id) => carregarCampanha(s, id) as unknown as Promise<CampanhaDaTrilha>, exigirAcesso: exigirAcessoAoCliente, somarCusto: somarCustoDaCampanha, garantirSaldo: (id, v) => import("../_shared/ia-motor.ts").then((m) => m.garantirSaldo(id, v)), lerChave: () => chave("ELEVENLABS_API_KEY"), clienteDoChamador });
/** 22/10/2026 (caminho Gerar do vídeo da campanha): a narração da peça pela ElevenLabs. */
const narracaoDaCampanha = acoesDaNarracao({
  erro: (status, codigo, mensagem, extra) => new ErroHttp(status, codigo, mensagem, extra ?? {}),
  json,
  carregarCampanha: (s, id) => carregarCampanha(s, id) as unknown as Promise<CampanhaDaNarracao>,
  exigirAcesso: exigirAcessoAoCliente,
  carregarProposta: (s, id) => carregarProposta(s, id) as unknown as Promise<PropostaDaNarracao>,
  salvarItens: (s, p, itens) => salvarProposta(s, p as unknown as Proposta, { itens }) as unknown as Promise<PropostaDaNarracao>,
  somarCusto: somarCustoDaCampanha,
  garantirSaldo: (id, v) => import("../_shared/ia-motor.ts").then((m) => m.garantirSaldo(id, v)),
  lerChave: () => chave("ELEVENLABS_API_KEY"),
});
const selo = acoesDoSelo({
  erro: (status, codigo, mensagem, extra) => new ErroHttp(status, codigo, mensagem, extra ?? {}),
  json,
  carregarCampanha: (s, id) => carregarCampanha(s, id) as unknown as Promise<CampanhaDoSelo>,
  exigirAcesso: exigirAcessoAoCliente,
  somarCusto: somarCustoDaCampanha,
});


// ------------------------------------------------------------------ mídia da peça e mistura do mês (23/10)

/** O modelo rápido escreve o roteiro do vídeo (2 versões) e os termos da busca livre. Sem método: tarefa curta e fechada. */
async function escreverMidiaDaPeca(chamador: Chamador, clientId: string, taskId: string, pedido: string): Promise<{ json: unknown; custoUsd: number }> {
  const { modelo, raciocinio } = await resolverModeloRapido(undefined);
  const s = await chamarTexto({
    clientId,
    tarefa: "calendario",
    agente: AGENTE,
    modeloId: modelo.id,
    timeoutMs: TIMEOUT_CALENDARIO_MS,
    sistema: "Você é o roteirista de vídeos curtos e o diretor de mídia do Instagram deste cliente. Responda só o JSON pedido, em português do Brasil (busca_en em inglês), sem travessão.",
    mensagens: [{ papel: "usuario", conteudo: pedido }],
    raciocinio,
    esquemaJson: ESQUEMA_DA_MIDIA_DA_PECA,
    referencia: { tipo: "tarefa", id: taskId },
    criadoPor: chamador.userId,
  });
  return { json: s.json, custoUsd: s.custoUsd };
}

/** Openverse (o mesmo da Mesa Foto): só licença comercial e de modificação, fotografia. Nunca lança. */
async function referenciasLivres(termos: string) {
  if (termos.length < 3) return [];
  try {
    const r = await fetch(urlDoOpenverse(termos, "modificacao", 1, { categoria: "photograph", porPagina: 10 }), {
      headers: { "User-Agent": "AceleriqPainel/1.0 (mesa)", Accept: "application/json" },
      signal: AbortSignal.timeout(8_000),
    });
    if (!r.ok) {
      await r.body?.cancel().catch(() => {});
      return [];
    }
    return itensDoOpenverse(await r.json().catch(() => null)).map((i) => ({
      titulo: i.titulo,
      imagem_url: i.imagem_url,
      miniatura_url: i.miniatura_url,
      fonte_url: i.fonte_url,
      licenca: i.licenca_rotulo || i.licenca,
      autor: i.autor,
    }));
  } catch {
    return [];
  }
}

function depsDaMidia(servico: SupabaseClient, chamador: Chamador, clientId: string, taskId: string, custo: { usd: number }): DepsDaMidia {
  const referencia = { tipo: "tarefa", id: taskId };
  return {
    db: servico,
    julgar: async (state, questions) => {
      const r = await jevPerguntar({ state, questions: questions as Record<string, PerguntaJev> });
      const c = await cobrarJev(r, { clientId, tarefa: "calendario", referencia, criadoPor: chamador.userId }).catch(() => null);
      custo.usd += c?.custoUsd ?? 0;
      return r.answers;
    },
    escrever: (pedido) => escreverMidiaDaPeca(chamador, clientId, taskId, pedido),
    prepararViral: async () => {
      const v = await prepararCopyViral(servico, { clientId, formato: "reels_abertura", versoes: 2, n: 10, semente: taskId });
      return { bloco: v.bloco, nicho: [nichosEmTexto(v.nichos), v.contexto.nicho].filter(Boolean).join(" | ").slice(0, 900), publico: v.contexto.publico ?? null };
    },
    escolherViral: async (textos, nicho, publico) => {
      const conf = await escolherComViralidade({
        textos, canal: "roteiro", objetivo: "descoberta", nicho, publico, fontes: textos, cortar: false, semHashtags: true,
        cobranca: { clientId, tarefa: "calendario", referencia, criadoPor: chamador.userId },
      });
      custo.usd += Number((conf as { custo_usd?: number }).custo_usd) || 0;
      return conf.ordem;
    },
    buscarWeb: referenciasLivres,
  };
}

/** Pensa e grava a mídia de uma peça (travas da agenda antes). Devolve o plano, o recibo e o custo. */
async function pensarEGravarMidia(servico: SupabaseClient, chamador: Chamador, clientId: string, taskId: string, tipo: unknown, pedido: unknown, maxFotos?: unknown): Promise<{ plano: PlanoDaMidia; passos: PassoDoFormato[]; custo: number }> {
  const trava = await travaDaPeca(servico, clientId, taskId);
  if (trava) throw new Error(trava);
  const custo = { usd: 0 };
  const plano = await planejarMidia(depsDaMidia(servico, chamador, clientId, taskId, custo), { clientId, taskId, tipo: tipoDeMidia(tipo), pedido: typeof pedido === "string" ? pedido : null, maxFotos: typeof maxFotos === "number" ? maxFotos : null });
  const passos = await gravarMidia(servico, clientId, taskId, plano);
  return { plano, passos, custo: Math.round((custo.usd + plano.custo) * 1e6) / 1e6 };
}

/**
 * midia_da_peca { client_id, task_id, tipo?, pedido?, max_fotos? }: o "Pensar a mídia" da pauta (clique da equipe, custo
 * mostrado antes na tela). Fotos do Workspace pelo Jev, referência livre quando falta, roteiro do vídeo com gancho.
 */
async function midiaDaPeca(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const clientId = String(corpo.client_id ?? "");
  await exigirAcessoAoCliente(chamador, clientId);
  const taskId = String(corpo.task_id ?? "");
  if (!UUID.test(taskId)) throw new ErroHttp(400, "task_invalida", "task_id precisa ser um UUID.");
  await tarefaDoCliente(servico, taskId, clientId);
  try {
    const r = await pensarEGravarMidia(servico, chamador, clientId, taskId, corpo.tipo, corpo.pedido, corpo.max_fotos);
    return json({ midia: r.plano.midia, avisos: r.plano.avisos, custo_usd: r.custo });
  } catch (e) {
    if (e instanceof ErroHttp || e instanceof IaMotorErro) throw e;
    throw new ErroHttp(409, "midia_nao_pensada", e instanceof Error ? e.message : "Não foi possível pensar a mídia desta peça.");
  }
}

/**
 * foto_real_da_peca { client_id, task_id, uso: "arte" | "video" } (26/10, dono: "achar interessante colocar de
 * forma inteligente imagens reais quando tem"): o Estúdio abre a peça e pergunta se há foto REAL do acervo que
 * combina (só o Jev, centavos; nada é gravado). Com nota acima do corte, a tela pré-seleciona a foto (dá para
 * trocar); sem nenhuma, segue a geração por IA e a tela diz isso numa linha. Peça sem proposta também vale.
 */
async function fotoRealDaPecaAcao(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const clientId = String(corpo.client_id ?? "");
  await exigirAcessoAoCliente(chamador, clientId);
  const taskId = String(corpo.task_id ?? "");
  if (!UUID.test(taskId)) throw new ErroHttp(400, "task_invalida", "task_id precisa ser um UUID.");
  await tarefaDoCliente(servico, taskId, clientId);
  const custo = { usd: 0 };
  const uso = corpo.uso === "video" ? "video" : "arte";
  try {
    const r = await fotoRealDaPeca(depsDaMidia(servico, chamador, clientId, taskId, custo), { clientId, taskId, uso, max: 1 });
    return json({ modo: r.modo, fotos: r.fotos, linha: r.linha, custo_usd: Math.round(custo.usd * 1e6) / 1e6 });
  } catch (e) {
    if (e instanceof ErroHttp) throw e;
    // Jev fora ou peça ilegível: a geração por IA segue como hoje, com o motivo.
    registrarFalha("agente-calendario: foto real da peça não escolhida", e, { client_id: clientId, task_id: taskId });
    return json({ modo: "ia", fotos: [], linha: LINHA_SEM_FOTO_REAL, aviso: "O Jev não respondeu: escolha a foto à mão se quiser.", custo_usd: Math.round(custo.usd * 1e6) / 1e6 });
  }
}

/**
 * video_referencias_virais { client_id, task_id, foco?: "ambos" | "ia" | "satisfatorio" } (27/10, dono: "buscar
 * referências virais de vídeos gerados com IA com base no nicho e vídeos satisfatórios, para replicar"). A pesquisa
 * na web do motor de texto com o nicho (motor de copy viral), os assuntos em alta (mesa_hypes) e os ganchos que
 * vencem; só entram os vídeos cujo link a busca citou. Cada cartão traz a estrutura pela forma, que a tela usa
 * com as fotos do próprio cliente. Nada é gravado nem gerado; o custo aparece antes do clique na tela.
 */
async function videoReferenciasVirais(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const clientId = String(corpo.client_id ?? "");
  await exigirAcessoAoCliente(chamador, clientId);
  const tarefa = await tarefaDoCliente(servico, corpo.task_id, clientId);
  const foco = focoDaBusca(corpo.foco);
  const hoje = hojeSaoPaulo();
  const [viral, hype] = await Promise.all([
    prepararCopyViral(servico, { clientId, formato: "reels_abertura", versoes: 2, n: 8, semente: tarefa.id }).catch((e) => (registrarFalha("agente-calendario: ganchos da busca viral não lidos", e), null)),
    Promise.resolve(servico.from("mesa_hypes").select("semana, resumo, itens").eq("client_id", clientId).order("semana", { ascending: false }).limit(1).maybeSingle())
      .then(({ data }) => hypesQueValem(data as { semana: string; resumo: string | null; itens: unknown } | null, { inicio: hoje, fim: somarDias(hoje, 21) }), () => null),
  ]);
  let nicho = viral ? [nichosEmTexto(viral.nichos), viral.contexto.nicho].filter(Boolean).join(" | ") : "";
  if (!nicho) {
    const n = await nichoDoCliente(servico, clientId).catch(() => null);
    nicho = n ? [n.nome, n.segmento, n.negocio].filter(Boolean).join(" | ") : "negócio local";
  }
  const r = await buscarReferenciasVirais(chamador, clientId, tarefa.id, corpo.modelo_id, pedidoDaBuscaViral({
    hoje,
    foco,
    nicho,
    publico: viral ? viral.contexto.publico ?? null : null,
    tema: String(tarefa.title || "").replace(/^Peça de foto: /, ""),
    hype: blocoDoHype(hype) || null,
    ganchos: viral ? viral.bloco : null,
  }));
  const referencias = referenciasComFonte(r.json, r.fontes, foco);
  return json({
    referencias,
    foco,
    custo_usd: Math.round(r.custoUsd * 1e6) / 1e6,
    ...(referencias.length ? {} : { aviso: r.fontes.length ? "A busca não trouxe vídeo com link conferido. Tente o outro foco." : "A busca não citou nenhuma página agora. Tente de novo em instantes." }),
  });
}

/** A pesquisa na web das referências virais (só o motor de texto com a busca ligada; o esquema fecha a saída). */
async function buscarReferenciasVirais(chamador: Chamador, clientId: string, taskId: string, modeloId: unknown, pedido: string): Promise<{ json: unknown; fontes: string[]; custoUsd: number }> {
  const { modelo, raciocinio } = await resolverModelo(modeloId, "low", { pesquisaWeb: true });
  const s = await chamarTexto({
    clientId,
    tarefa: "calendario",
    agente: AGENTE,
    modeloId: modelo.id,
    timeoutMs: TIMEOUT_CALENDARIO_MS,
    sistema: "Você pesquisa vídeos curtos virais reais (Reels, TikTok, Shorts) para um diretor de vídeo de IA. Só vídeo com link real da busca. Descreve a estrutura pela forma, para replicar com o produto de outro negócio, nunca o conteúdo. Português do Brasil, sem travessão.",
    mensagens: [{ papel: "usuario", conteudo: pedido }],
    raciocinio,
    pesquisaWeb: true,
    esquemaJson: ESQUEMA_DAS_REFERENCIAS_VIRAIS,
    referencia: { tipo: "tarefa", id: taskId },
    criadoPor: chamador.userId,
  });
  const fontes = ((s as unknown as { fontes?: Array<{ url?: string }> }).fontes ?? []).map((f) => String(f.url || "")).filter(Boolean);
  return { json: s.json, fontes, custoUsd: s.custoUsd };
}

/**
 * sugerir_mistura { client_id, mes }: proativo (dono: "ele já dá a sugestão para eu aprovar"). Lê a agenda do
 * mês; repetitiva num formato só, o Jev diz o perfil do nicho e quanto cada tema rende como vídeo e como foto,
 * o código escolhe as trocas e a sugestão entra na conversa do agente como cartão com Confirmar e Desfazer
 * (mudar o formato e pensar a mídia). Nada muda sem o Confirmar.
 */
async function sugerirMistura(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const clientId = String(corpo.client_id ?? "");
  await exigirAcessoAoCliente(chamador, clientId);
  const mes = mesDoPedido(corpo.mes);
  if (!mes) throw new ErroHttp(400, "mes_invalido", "Informe o mês (AAAA-MM).");
  const hoje = hojeSaoPaulo();
  const marca = await marcaDaChamada(servico, clientId, corpo);
  const [acoesCtx, conversaId] = await Promise.all([
    pecasDaAgendaParaAcoes(servico, clientId, marca, mes, { desde: mes, meses: 0, max: 120, detalhe: true }),
    conversaDoAgenteDoMes(servico, clientId, chamador.userId),
  ]);
  const doMes = acoesCtx.pecas.filter((p) => String(p.due_date || "").slice(0, 7) === mes);
  const leitura = misturaDoMes(doMes);
  if (!leitura.repetitivo) return json({ sugestao: null, leitura });
  // Só peças sem arte feita nem post: a troca de formato não perde produção.
  const ids = doMes.map((p) => p.id);
  const [trabalhos, posts] = await Promise.all([
    servico.from("estudio_trabalhos").select("task_id, status, cards, entrega_status").eq("client_id", clientId).in("task_id", ids),
    servico.from("editorial_post_internal").select("task_id").in("task_id", ids),
  ]);
  const comProducao = new Set<string>([
    ...((trabalhos.data || []) as Array<{ task_id: string; status: string; cards: unknown[] | null; entrega_status: string | null }>)
      .filter((w) => w.entrega_status || ["gerando", "pronto", "entregue"].includes(w.status) || (Array.isArray(w.cards) && w.cards.length)).map((w) => w.task_id),
    ...((posts.data || []) as Array<{ task_id: string }>).map((x) => x.task_id),
  ]);
  const livres = doMes.filter((p) => !comProducao.has(p.id));
  const mistura = await misturaDoCliente(servico, clientId, { referencia: { tipo: REF_AGENTE_DO_MES, id: conversaId }, criadoPor: chamador.userId });
  // A leitura repetitiva vale para o mês inteiro; as trocas saem só das peças livres (sem produção).
  const candidatas = livres.slice(0, 16);
  let notas: Record<string, { score?: number }> | null = null;
  if (candidatas.length) {
    try {
      const n = await nichoDoCliente(servico, clientId);
      const r = await jevPerguntar({
        state: { cliente: { nome: n.nome, segmento: n.segmento, negocio: n.negocio }, pecas: candidatas.map((p) => `${p.title}${p.detalhe ? `. ${String(p.detalhe).slice(0, 300)}` : ""}`) },
        questions: perguntasDasTrocas(candidatas.length, mistura.perfil),
      });
      await cobrarJev(r, { clientId, tarefa: "calendario", referencia: { tipo: REF_AGENTE_DO_MES, id: conversaId }, criadoPor: chamador.userId }).catch(() => null);
      notas = r.answers as Record<string, { score?: number }>;
    } catch {
      notas = null;
    }
  }
  const trocas = trocasParaMisturar(candidatas, mistura.perfil, hoje, notas, 4, leitura);
  if (!trocas.length) return json({ sugestao: null, leitura, motivo: "As peças do formato repetido já têm arte feita ou já passaram." });
  const refDe = new Map(acoesCtx.pecas.map((p) => [p.id, p.ref]));
  const fala = falaDaSugestao(leitura, trocas, mistura.perfil);
  const acao = normalizarAcoesNaAgenda({
    resumo: fala,
    midia: trocas.map((t) => ({ ref: refDe.get(t.id), tipo: t.para, pedido: t.para === "video" ? `Vídeo curto do nicho: ${mistura.perfil.video}.` : `Foto real: ${mistura.perfil.foto}.` })),
  }, acoesCtx.pecas, acoesCtx.campanhas);
  if (!acao) return json({ sugestao: null, leitura });
  const anexo = { ...acao, mes, outros_meses: false, pedido: fala, origem: "mistura_do_nicho" };
  const { data: msg, error } = await servico.from("agente_mensagens").insert({ conversa_id: conversaId, client_id: clientId, papel: "agente", conteudo: fala, anexos: [anexo] }).select("id").single();
  if (error || !msg) throw new ErroHttp(503, "sugestao_nao_guardada", "Não foi possível guardar a sugestão. Tente de novo.");
  return json({ sugestao: { mensagem_id: (msg as { id: string }).id, fala, trocas: trocas.length }, leitura, perfil: mistura.perfil.id, fonte: mistura.fonte });
}

// ------------------------------------------------------------ trocar peças (24/10)

/** As substitutas: o item do Mês com a opção (formato e caminho do vídeo, ou Stories) e o porquê. */
export const ESQUEMA_DA_TROCA = {
  nome: "troca_da_peca",
  schema: obj({
    resposta: S("string"),
    opcoes: { type: "array", items: obj({ ...ESQUEMA_ITEM.properties, opcao: S("string", { enum: [...IDS_DAS_OPCOES] }), por_que: S("string") }) },
  }),
};

type SituacaoComTarefa = SituacaoDaPeca & { id: string };

/**
 * A situação de cada peça para trocar ou refazer: pedido do cliente, post da Agenda e publicação, entrega e arte
 * no Estúdio e o estado da tarefa. Falha de leitura para tudo (nada muda sem conferir).
 */
async function situacaoDasPecas(servico: SupabaseClient, clientId: string, ids: string[]): Promise<Map<string, SituacaoComTarefa>> {
  const mapa = new Map<string, SituacaoComTarefa>();
  for (let k = 0; k < ids.length; k += 80) {
    const lote = ids.slice(k, k + 80);
    const [tarefas, vinculos, trabalhos] = await Promise.all([
      servico.from("tasks").select("id, status, source").in("id", lote),
      servico.from("editorial_post_internal").select("task_id, post_id").in("task_id", lote),
      servico.from("estudio_trabalhos").select("task_id, status, cards, entrega_status").eq("client_id", clientId).in("task_id", lote),
    ]);
    if (tarefas.error || vinculos.error || trabalhos.error) throw new ErroHttp(503, "situacao_indisponivel", "Não foi possível conferir as peças agora. Nada mudou.");
    const postPorTarefa = new Map(((vinculos.data ?? []) as Array<{ task_id: string; post_id: string }>).map((v) => [v.task_id, v.post_id]));
    const postIds = [...new Set(postPorTarefa.values())];
    const publicacoes = new Map<string, string>();
    if (postIds.length) {
      const { data, error } = await servico.from("editorial_publications").select("post_id, status").in("post_id", postIds).in("status", ["scheduled", "published"]);
      if (error) throw new ErroHttp(503, "situacao_indisponivel", "Não foi possível conferir as publicações agora. Nada mudou.");
      for (const x of (data ?? []) as Array<{ post_id: string; status: string }>) if (publicacoes.get(x.post_id) !== "published") publicacoes.set(x.post_id, x.status);
    }
    const porTarefa = new Map<string, Array<{ status: string; cards: unknown; entrega_status: string | null }>>();
    for (const w of (trabalhos.data ?? []) as Array<{ task_id: string; status: string; cards: unknown; entrega_status: string | null }>) {
      porTarefa.set(w.task_id, (porTarefa.get(w.task_id) || []).concat([w]));
    }
    for (const t of (tarefas.data ?? []) as Array<{ id: string; status: string | null; source: string | null }>) {
      const ws = porTarefa.get(t.id) || [];
      const post = postPorTarefa.get(t.id) || null;
      const entrega = ws.map((w) => w.entrega_status).filter((e): e is string => !!e);
      mapa.set(t.id, {
        id: t.id,
        dePedido: !!requestIdFromTaskSource(t.source),
        publicacao: post ? publicacoes.get(post) || null : null,
        temPost: !!post,
        entrega: entrega.indexOf("aprovado") >= 0 ? "aprovado" : entrega.indexOf("agendado") >= 0 ? "agendado" : entrega[0] || null,
        artePronta: ws.some((w) => ["gerando", "pronto", "entregue"].includes(w.status) || !!w.entrega_status || (Array.isArray(w.cards) && w.cards.length > 0)),
        emProducao: ["doing", "review", "in_progress", "in_review"].includes(String(t.status || "")),
        status: t.status,
      });
    }
  }
  return mapa;
}

/** Anexo troca_peca de uma mensagem do agente do Mês, com o acesso conferido. */
async function trocaDaMensagem(servico: SupabaseClient, chamador: Chamador, mensagemId: unknown) {
  const id = String(mensagemId ?? "");
  if (!UUID.test(id)) throw new ErroHttp(400, "mensagem_invalida", "mensagem_id precisa ser um UUID.");
  const { data: msg, error } = await servico.from("agente_mensagens").select("id, client_id, conversa_id, anexos").eq("id", id).maybeSingle();
  if (error) throw new ErroHttp(500, "mensagem_indisponivel", "Não foi possível ler a troca.");
  if (!msg) throw new ErroHttp(404, "mensagem_inexistente", "Troca não encontrada.");
  const m = msg as { id: string; client_id: string; conversa_id: string; anexos: unknown };
  await exigirAcessoAoCliente(chamador, m.client_id);
  let anexos = Array.isArray(m.anexos) ? (m.anexos as Record<string, unknown>[]) : [];
  const i = anexos.findIndex((a) => a && a.tipo === "troca_peca");
  if (i < 0) throw new ErroHttp(404, "troca_inexistente", "Esta mensagem não tem troca.");
  const troca = anexos[i] as Record<string, any>;
  const gravar = async (novo: Record<string, unknown>) => {
    const lista = anexos.slice();
    lista[i] = novo;
    anexos = await gravarAnexosConfirmados(servico, m, anexos, lista);
    return anexos[i];
  };
  return { m, troca, gravar };
}

/** O resumo de uma opção para a tela e para o Jev. */
function resumoDaOpcao(o: { opcao: OpcaoDoMes; item: Item; por_que: string }) {
  return {
    opcao: o.opcao,
    rotulo: ROTULO_DA_OPCAO[o.opcao],
    tema: o.item.tema,
    gancho: o.item.gancho,
    resumo: o.item.resumo,
    cta: o.item.cta,
    laminas: o.item.cards.length,
    por_que: o.por_que,
  };
}

/**
 * trocar_peca_opcoes { client_id, task_id, opcao?, pedido?, marca_id? }: o "Trocar" da peça. 3 substitutas do mesmo
 * dia numa chamada só (outro tema e/ou formato; com opcao, todas nela), o Jev dá a nota de cada uma e recomenda a
 * melhor. Nada muda aqui: a escolha fica guardada numa mensagem do agente do Mês e só trocar_peca_aplicar troca.
 * Peça protegida (arte pronta, post vinculado, publicação, aprovação, pedido do cliente) não troca.
 */
async function trocarPecaOpcoes(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const clientId = String(corpo.client_id ?? "");
  await exigirAcessoAoCliente(chamador, clientId);
  const t = await tarefaDoCliente(servico, corpo.task_id, clientId);
  if (t.deleted_at) throw new ErroHttp(409, "peca_fora_da_agenda", "Esta peça não está mais na agenda.");
  const situacao = (await situacaoDasPecas(servico, clientId, [t.id])).get(t.id);
  const motivo = situacao ? protecaoDaPeca(situacao) : null;
  if (motivo) throw new ErroHttp(409, "peca_protegida", `Esta peça fica como está: ${motivo}`, { motivo });
  const pedidoDaEquipe = texto(corpo.pedido, 600);
  const opcaoPedida = corpo.opcao ? opcaoDoTexto(corpo.opcao) : null;
  const data = t.due_date ? t.due_date.slice(0, 10) : hojeSaoPaulo();
  const mes = data.slice(0, 7);
  const marca = marcaDaChamada(servico, clientId, corpo);
  const [{ data: props }, conversaId, ctx, acoesCtx, mistura] = await Promise.all([
    servico.from("calendario_propostas").select("id, itens, parametros").eq("client_id", clientId).contains("task_ids", [t.id]).order("criado_em", { ascending: false }).limit(1),
    conversaDoAgenteDoMes(servico, clientId, chamador.userId),
    montarContexto(servico, clientId, data, data, marca, { pedido: pedidoDaEquipe || t.title }),
    marca.then((mc) => pecasDaAgendaParaAcoes(servico, clientId, mc, mes, { desde: mes, meses: 0, max: 120 })).catch(() => null),
    misturaDoCliente(servico, clientId, { referencia: { tipo: REF_AGENTE_DO_MES, id: clientId }, criadoPor: chamador.userId }),
  ]);
  const proposta = ((props ?? []) as Array<{ id: string; itens: Item[] }>)[0] || null;
  const itemAtual = proposta && Array.isArray(proposta.itens) ? proposta.itens.find((i) => i && i.task_id === t.id) || null : null;
  const atual = itemAtual ? opcaoDoItem(itemAtual, mistura.perfil) : String(t.title || "").indexOf("Stories: ") === 0 ? "stories" : "carrossel";
  const formatos = formatosDasOpcoes(atual, opcaoPedida, [caminhoDoNicho(mistura.perfil) === "gravar" ? "video_gravar" : "video_ia", "foto"]);
  const doMes = (acoesCtx ? acoesCtx.pecas : []).filter((x) => x.id !== t.id && String(x.due_date || "").slice(0, 7) === mes).map((x) => x.title);
  const { modelo, raciocinio } = await modeloDaEscrita(servico, clientId, corpo, { modelo: corpo.modelo_id, raciocinio: corpo.raciocinio ?? "low" });
  const tarefa = pedidoDaTroca({
    atual: { titulo: String(t.title || "").replace(/^Peça de foto: /, ""), data, opcao: atual, gancho: itemAtual ? itemAtual.gancho : null, resumo: itemAtual ? itemAtual.resumo : null },
    formatos,
    pedido: pedidoDaEquipe,
    doMes,
  });
  const s = await chamarTexto({
    clientId,
    tarefa: "calendario",
    agente: AGENTE,
    modeloId: modelo.id,
    timeoutMs: TIMEOUT_CALENDARIO_MS,
    sistema: sistemaDoCalendario(ctx, "mes"),
    metodo: await metodoDaGeracao(servico),
    mensagens: [{ papel: "usuario", conteudo: `${contextoEmTexto(ctx, { inicio: data, fim: data, parametros: {} }, { enxuto: true })}\n\nTAREFA: ${tarefa}\n${REGRAS_DOS_ITENS}\n${ORIENTACAO_VIDEO_DA_PAUTA}` }],
    raciocinio,
    esquemaJson: ESQUEMA_DA_TROCA,
    referencia: { tipo: REF_AGENTE_DO_MES, id: conversaId },
    criadoPor: chamador.userId,
  });
  const brutos = Array.isArray((s.json as Record<string, unknown>)?.opcoes) ? ((s.json as { opcoes: unknown[] }).opcoes) : [];
  // A opção de cada vaga é a pedida (código); o conteúdo é o do modelo. Stories ficam sem lâminas.
  const opcoes = brutos.slice(0, OPCOES_POR_TROCA).map((bruto, k) => {
    const o = (bruto ?? {}) as Record<string, unknown>;
    const opcao = formatos[k] || opcaoDoTexto(o.opcao) || atual;
    const destino = formatoDaOpcao(opcao);
    const lido = normalizarItem(o, [data], data);
    let item: Item = destino.formato === "stories" ? { ...lido, formato: "estatico", cards: [], carrossel_infinito: false, stories: true } : lido.formato === destino.formato ? lido : itemNoFormato(lido, destino.formato);
    if (destino.caminho) item = { ...item, caminho_video: destino.caminho };
    item.tema_id = itemAtual ? itemAtual.tema_id : `t${k + 1}`;
    item.data = data;
    return { opcao, item, por_que: texto(o.por_que, 300) };
  }).filter((o) => o.item.tema);
  if (!opcoes.length) throw new ErroHttp(502, "troca_sem_opcoes", "O agente não devolveu substitutas. Tente de novo.", { uso_id: s.usoId });

  // O Jev dá a nota de cada opção numa pergunta só; a recomendada é a de maior nota (sem laço).
  let notas: Record<string, { score?: number }> | null = null;
  let custoJev = 0;
  try {
    const n = await nichoDoCliente(servico, clientId);
    const r = await jevPerguntar({
      state: {
        cliente: { nome: n.nome, segmento: n.segmento, negocio: n.negocio, publico: n.publico },
        atual: `${t.title} (${ROTULO_DA_OPCAO[atual]}, ${data})`,
        opcoes: opcoes.map((o) => `${ROTULO_DA_OPCAO[o.opcao]}: ${o.item.tema}. Gancho: ${o.item.gancho}. ${o.item.resumo}`.slice(0, 700)),
      },
      questions: perguntasDaTroca(opcoes.length),
    }, { timeoutMs: JEV_DO_PEDIDO_MS });
    const cobrado = await cobrarJev(r, { clientId, tarefa: "calendario", referencia: { tipo: REF_AGENTE_DO_MES, id: conversaId }, criadoPor: chamador.userId }).catch(() => null);
    custoJev = cobrado?.custoUsd ?? 0;
    notas = r.answers as Record<string, { score?: number }>;
  } catch (e) {
    console.error("[agente-calendario] troca sem o Jev", { codigo: e instanceof JevErro ? e.codigo : "jev_falhou" });
  }
  const recomendada = recomendadaDaTroca(notas, opcoes.length);
  const anexo = {
    tipo: "troca_peca",
    task_id: t.id,
    titulo: t.title,
    data,
    atual,
    pedido: pedidoDaEquipe || null,
    opcoes,
    recomendada: recomendada.indice,
    notas: recomendada.notas,
    fonte_da_recomendacao: recomendada.fonte,
  };
  const fala = `Trocar "${String(t.title).slice(0, 90)}": ${opcoes.length} opções para ${data.slice(8, 10)}/${data.slice(5, 7)}. ${recomendada.fonte === "jev" ? `O Jev recomenda a ${recomendada.indice + 1}` : "Escolha uma"}; nada muda antes de confirmar.`;
  const { data: msg, error } = await servico.from("agente_mensagens").insert({ conversa_id: conversaId, client_id: clientId, papel: "agente", conteudo: fala, anexos: [anexo], uso_id: s.usoId }).select("id").single();
  if (error || !msg) throw new ErroHttp(503, "troca_nao_guardada", "As opções saíram, mas não foi possível guardar. Tente de novo.", { uso_id: s.usoId });
  return json({
    mensagem_id: (msg as { id: string }).id,
    opcoes: opcoes.map(resumoDaOpcao),
    recomendada: recomendada.indice,
    notas: recomendada.notas,
    fonte_da_recomendacao: recomendada.fonte,
    custo_usd: Math.round((s.custoUsd + custoJev + mistura.custo) * 1e6) / 1e6,
    saldo_usd: s.saldoUsd,
  });
}

/**
 * trocar_peca_aplicar { mensagem_id, opcao, descartar? }: a equipe escolheu. Relê a peça (a proteção vale de novo),
 * troca o item do roteiro, a direção ainda sem arte no Estúdio e a tarefa (título, descrição e entrega), tudo com
 * recibo para o Desfazer. Peça sem roteiro gravado ganha um roteiro espelho (o Estúdio lê dali).
 */
async function trocarPecaAplicar(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const { m, troca, gravar } = await trocaDaMensagem(servico, chamador, corpo.mensagem_id);
  if (troca.executada_em) throw new ErroHttp(409, "troca_ja_feita", "Esta troca já foi feita.");
  if (troca.descartada_em) throw new ErroHttp(409, "troca_descartada", "Esta troca foi descartada. Peça novas opções.");
  if (corpo.descartar === true) return json({ anexo: await gravar({ ...troca, descartada_em: new Date().toISOString() }) });
  const opcoes = Array.isArray(troca.opcoes) ? (troca.opcoes as Array<{ opcao: OpcaoDoMes; item: Item; por_que: string }>) : [];
  const k = Math.round(Number(corpo.opcao));
  if (!Number.isFinite(k) || k < 0 || k >= opcoes.length) throw new ErroHttp(400, "opcao_invalida", "Escolha uma das opções.");
  const escolhida = opcoes[k];
  const t = await tarefaDoCliente(servico, troca.task_id, m.client_id);
  if (t.deleted_at) throw new ErroHttp(409, "peca_fora_da_agenda", "Esta peça não está mais na agenda.");
  const situacao = (await situacaoDasPecas(servico, m.client_id, [t.id])).get(t.id);
  const motivo = situacao ? protecaoDaPeca(situacao) : null;
  if (motivo) throw new ErroHttp(409, "peca_protegida", `Esta peça fica como está: ${motivo}`, { motivo });
  const leituras = await Promise.all([
    servico.from("tasks").select("delivery_type, title, description").eq("id", t.id).single(),
    servico.from("calendario_propostas").select("id, itens").eq("client_id", m.client_id).contains("task_ids", [t.id]).order("criado_em", { ascending: false }).limit(1),
    servico.from("estudio_trabalhos").select("id, direcao, status, cards, entrega_status").eq("client_id", m.client_id).eq("task_id", t.id),
  ]);
  if (leituras.some((r) => r.error)) throw new ErroHttp(503, "troca_nao_conferida", "Não foi possível conferir a peça. Nada mudou.");
  const antes = leituras[0].data as { delivery_type: string; title: string; description: string | null };
  const p = ((leituras[1].data ?? []) as Array<{ id: string; itens: Item[] }>)[0] || null;
  const trabalhos = (leituras[2].data || []) as Array<{ id: string; direcao: Record<string, unknown> | null; status: string; cards: unknown[] | null; entrega_status: string | null }>;
  const indice = p ? p.itens.findIndex((i) => i && i.task_id === t.id) : -1;
  const itemAntes = p && indice >= 0 ? p.itens[indice] : null;
  const destino = formatoDaOpcao(escolhida.opcao);
  const data = t.due_date ? t.due_date.slice(0, 10) : escolhida.item.data;
  const novo: Item = {
    ...escolhida.item,
    tema_id: itemAntes ? itemAntes.tema_id : escolhida.item.tema_id,
    data,
    task_id: t.id,
    ...(itemAntes && itemAntes.campanha_id ? { campanha_id: itemAntes.campanha_id } : {}),
  };
  const ehStories = destino.formato === "stories";
  const tema = String(novo.tema || "").replace(/^Peça de foto: /, "");
  const title = ehStories ? tituloDosStories(tema) : novo.formato === "foto" ? tituloDaPecaDeFoto(tema) : tema.slice(0, 200);
  const deliveryType = ehStories ? "story" : novo.formato === "foto" ? entregaDaPecaDeFoto(novo.foto) : entregaDaOpcao(escolhida.opcao);

  let espelhoId: string | null = null;
  if (!p || indice < 0) {
    // Peça sem roteiro gravado: um roteiro espelho para o Estúdio achar o conteúdo novo.
    const { data: espelho, error } = await servico.from("calendario_propostas").insert({
      client_id: m.client_id, project_id: t.project_id, periodo_inicio: data, periodo_fim: data,
      parametros: { origem: "troca_gravada", mensagem_id: m.id }, status: "gravada", diagnostico: null, temas: [], itens: [novo], task_ids: [t.id],
      criado_por: chamador.userId, gravada_em: new Date().toISOString(),
    }).select("id").single();
    if (error || !espelho) throw new ErroHttp(503, "troca_nao_gravada", "Não foi possível guardar o roteiro novo. Nada mudou.");
    espelhoId = (espelho as { id: string }).id;
  }
  // A direção ainda sem arte volta a rascunho com o conteúdo novo (a arte feita protege a peça antes daqui).
  let direcao: Record<string, unknown> | null = null;
  if (trabalhos.some(trabalhoLivre)) {
    const campos = camposDoFormato(antes, { formato_para: ehStories ? "static" : novo.formato === "video" ? "reel" : novo.formato === "foto" ? "foto" : novo.formato === "estatico" ? "static" : "carousel", foto: novo.foto, video: novo.video }, novo as unknown as Record<string, unknown>);
    direcao = campos.direcao;
    if (!ehStories && (novo.formato === "carrossel" || novo.formato === "estatico") && novo.cards.length) {
      const marca = await resolverMarca(servico, m.client_id, { task_id: t.id }).then((r) => lerMarcaParaDirecaoDaMarca(servico, m.client_id, r));
      direcao = direcaoDoRoteiro(novo.cards, marca, { postUnico: novo.formato === "estatico", carrosselInfinito: false, conceito: tema, levaLogo: (ordem, total) => ordem === 1 || ordem === total }) as unknown as Record<string, unknown>;
    }
  }
  const description = ehStories
    ? `${descricaoDosStories({ tema, data }, p ? p.id : espelhoId || "troca")}\n\nResumo: ${novo.resumo}`.slice(0, LIMITE_DESCRICAO)
    : descricaoDoItem(novo, p ? p.id : espelhoId || "troca", p && indice >= 0 ? indice : 0);
  const passos = passosDaTroca({
    taskId: t.id,
    tarefa: antes,
    depois: { delivery_type: deliveryType, title, description },
    proposta: p && indice >= 0 ? { id: p.id, itens: p.itens as unknown as Array<Record<string, unknown>> } : null,
    novoItem: novo as unknown as Record<string, unknown>,
    trabalhos,
    direcao,
  }) as PassoDoFormato[];
  let feitos: PassoDoFormato[];
  try {
    feitos = await gravarPassosDoFormato(servico, passos, m.client_id);
  } catch (e) {
    if (espelhoId) await servico.from("calendario_propostas").delete().eq("id", espelhoId).eq("client_id", m.client_id);
    throw new ErroHttp(409, "troca_nao_aplicada", e instanceof Error ? e.message : "Não foi possível trocar a peça.");
  }
  const anexo = await gravar({ ...troca, executada_em: new Date().toISOString(), executada_por: chamador.userId, escolhida: k, passos: feitos, espelho_id: espelhoId, titulo_novo: title });
  await registrarMensagens(servico, m.conversa_id, m.client_id, [{ papel: "sistema", conteudo: fraseDaTrocaFeita(String(antes.title || ""), title, escolhida.opcao) }]);
  await auditLog({
    correlationId: crypto.randomUUID(), toolName: "mesa_trocar_peca", origin: "mesa:agente-calendario",
    keyId: `${PRINCIPAL_MESA}:${chamador.userId}`, scopes: ["editorial:write"],
    input: { client_id: m.client_id, mensagem_id: m.id, task_id: t.id, opcao: escolhida.opcao }, success: true, statusCode: 200, durationMs: 0, resultRef: t.id,
  });
  return json({ anexo, task_id: t.id, titulo: title, opcao: escolhida.opcao });
}

/** trocar_peca_desfazer { mensagem_id }: volta a peça de antes (tarefa, roteiro e direção) pelo recibo. */
async function trocarPecaDesfazer(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const { m, troca, gravar } = await trocaDaMensagem(servico, chamador, corpo.mensagem_id);
  if (!troca.executada_em) throw new ErroHttp(409, "troca_nao_feita", "Esta troca ainda não foi feita.");
  if (troca.desfeita_em) throw new ErroHttp(409, "troca_ja_desfeita", "Esta troca já foi desfeita.");
  const passos = Array.isArray(troca.passos) ? (troca.passos as PassoDoFormato[]) : [];
  try {
    await desfazerPassosDoFormato(servico, passos, m.client_id);
  } catch (e) {
    throw new ErroHttp(409, "troca_nao_desfeita", e instanceof Error ? e.message : "Não foi possível desfazer a troca.");
  }
  if (typeof troca.espelho_id === "string" && UUID.test(troca.espelho_id)) await servico.from("calendario_propostas").delete().eq("id", troca.espelho_id).eq("client_id", m.client_id);
  const anexo = await gravar({ ...troca, desfeita_em: new Date().toISOString(), desfeita_por: chamador.userId });
  await registrarMensagens(servico, m.conversa_id, m.client_id, [{ papel: "sistema", conteudo: `Troca desfeita: "${String(troca.titulo || "").slice(0, 80)}" voltou como estava.` }]);
  return json({ anexo, task_id: troca.task_id });
}

/**
 * propor_refazer_esteira { client_id, mes, semana?, so_nao_feitas?, orientacao? }: o "Trocar várias". Monta pelo
 * código (sem IA) a lista do refazer da semana ou do mês, de hoje em diante; as protegidas (arte pronta, post
 * vinculado, publicação, aprovação, pedido do cliente e, com "só as não feitas", as em produção) ficam de fora com
 * o motivo. Vira o cartão do agente do Mês: Confirmar e refazer (custo antes) e Desfazer.
 */
async function proporRefazerEsteira(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const clientId = String(corpo.client_id ?? "");
  await exigirAcessoAoCliente(chamador, clientId);
  const mes = mesDoPedido(corpo.mes);
  if (!mes) throw new ErroHttp(400, "mes_invalido", "Informe o mês (AAAA-MM).");
  const semana = typeof corpo.semana === "string" && DATA.test(corpo.semana) ? corpo.semana : null;
  const soNaoFeitas = corpo.so_nao_feitas === true;
  const marca = await marcaDaChamada(servico, clientId, corpo);
  const [acoesCtx, conversaId] = await Promise.all([
    pecasDaAgendaParaAcoes(servico, clientId, marca, mes, { desde: mes, meses: 0, max: 150 }),
    conversaDoAgenteDoMes(servico, clientId, chamador.userId),
  ]);
  const doMes = acoesCtx.pecas.filter((x) => String(x.due_date || "").slice(0, 7) === mes);
  const situacoes = await situacaoDasPecas(servico, clientId, doMes.map((x) => x.id));
  const pecas: PecaDaEsteira[] = doMes.map((x) => ({ ...(situacoes.get(x.id) || {}), id: x.id, title: x.title, due_date: x.due_date, delivery_type: x.delivery_type }));
  const escopo = escopoDaEsteira(pecas, { mes, semana, soNaoFeitas, hoje: hojeSaoPaulo() });
  const orientacao = texto(corpo.orientacao, 1200);
  const onde = semana ? `da semana de ${semana.slice(8, 10)}/${semana.slice(5, 7)}` : `de ${mes.slice(5, 7)}/${mes.slice(0, 4)}`;
  const resumo = escopo.refazer.length
    ? `Refazer ${escopo.refazer.length} ${escopo.refazer.length === 1 ? "peça" : "peças"} ${onde}${soNaoFeitas ? " (só as não feitas)" : ""}, nas mesmas datas e formatos, com temas novos.${escopo.protegidas.length ? ` ${escopo.protegidas.length} ${escopo.protegidas.length === 1 ? "fica protegida" : "ficam protegidas"}.` : ""}`
    : `Nenhuma peça ${onde} pode ser refeita agora${escopo.protegidas.length ? `: ${escopo.protegidas.length} ${escopo.protegidas.length === 1 ? "está protegida" : "estão protegidas"}` : ""}.`;
  const refDe = new Map(acoesCtx.pecas.map((x) => [x.id, x.ref]));
  const acao = normalizarAcoesNaAgenda({ resumo, refazer: escopo.refazer.map((x) => refDe.get(x.id)).filter(Boolean) }, acoesCtx.pecas, acoesCtx.campanhas);
  const anexo = {
    ...(acao || { tipo: "acao_agenda", resumo, apagar: [], mudar_data: [], mudar_formato: [], refazer: [], editar_campanhas: [], editar_textos: [], midia: [], ignorados: [] }),
    mes, outros_meses: false, pedido: orientacao || resumo, origem: "trocar_varias", protecao_estrita: true, protegidas: escopo.protegidas,
  };
  const { data: msg, error } = await servico.from("agente_mensagens").insert({ conversa_id: conversaId, client_id: clientId, papel: "agente", conteudo: resumo, anexos: [anexo] }).select("id").single();
  if (error || !msg) throw new ErroHttp(503, "lista_nao_guardada", "Não foi possível guardar a lista. Tente de novo.");
  return json({ mensagem_id: (msg as { id: string }).id, acao: anexo, refazer: escopo.refazer.length, protegidas: escopo.protegidas });
}

/** 24/10: refazer com proteção estrita: a peça que ganhou arte ou post depois da lista sai do refazer, com o motivo. */
async function separarProtegidasDoRefazer(servico: SupabaseClient, clientId: string, itens: Array<{ task_id: string; titulo: string; data: string | null }>) {
  if (!itens.length) return { livres: itens, protegidas: [] as Array<{ task_id: string; titulo: string; data: string | null; motivo: string }> };
  const situacoes = await situacaoDasPecas(servico, clientId, itens.map((i) => i.task_id));
  const livres: typeof itens = [];
  const protegidas: Array<{ task_id: string; titulo: string; data: string | null; motivo: string }> = [];
  for (const i of itens) {
    const s = situacoes.get(i.task_id);
    const motivo = s ? protecaoDaPeca(s) : null;
    if (motivo) protegidas.push({ task_id: i.task_id, titulo: i.titulo, data: i.data, motivo });
    else livres.push(i);
  }
  return { livres, protegidas };
}

// ------------------------------------------ aprovou, agenda sozinho (27/10, chamada interna do agendador)

/**
 * agenda_sozinha_interno (agendador, a cada 15 min das 08h às 20h BRT). Peça aprovada sem data entra no
 * próximo espaço do calendário (meta da semana, um post por dia, 9h às 20h; modulos/agenda-sozinha.ts) e o
 * banco agenda pela transição oficial (public.agenda_sozinha_aplicar, que confere tudo de novo).
 * { simular: true } devolve a lista sem gravar; { incluir_antigas: true } aceita peça aprovada há mais de 30 dias.
 */
async function agendaSozinhaInterno(servico: SupabaseClient, corpo: Record<string, unknown>): Promise<Response> {
  const simular = corpo.simular === true;
  const agora = new Date();
  const { data, error } = await servico.rpc("agenda_sozinha_fatos");
  if (error) throw new ErroHttp(503, "banco_indisponivel", `Não li as peças aprovadas sem data: ${error.message}`);
  const pecas = (Array.isArray(data) ? data : []) as PecaSemData[];
  const decisoes = escolherEspacos(pecas, agora, { incluirAntigas: corpo.incluir_antigas === true });
  const resultados: Array<Record<string, unknown>> = [];
  for (const d of decisoes) {
    if (d.acao !== "agendar" || simular) { resultados.push({ ...d }); continue; }
    const { data: r, error: erro } = await servico.rpc("agenda_sozinha_aplicar", { _trabalho_id: d.trabalho_id, _quando: d.quando });
    const res = (r ?? {}) as Record<string, unknown>;
    if (erro || res.ok !== true) {
      registrarFalha("agente-calendario: agenda sozinha não agendou", erro ?? res, { trabalho_id: d.trabalho_id });
      resultados.push({ ...d, acao: "pular", motivo: `o banco recusou: ${String(res.motivo ?? erro?.message ?? "sem resposta").slice(0, 160)}` });
    } else {
      resultados.push({ ...d, agendado: true });
    }
  }
  return json({
    simulacao: simular,
    em: agora.toISOString(),
    total: resultados.length,
    agendados: resultados.filter((r) => r.agendado === true).length,
    decisoes: resultados,
  });
}

// ------------------------------------------ vigia do calendário (26/10, chamada interna do agendador)

/**
 * vigia_do_calendario_interno (agendador, 06h07 a 18h37 BRT a cada 30 min). Dono: "não pode o cliente ficar
 * sem postar mais de 3 dias; já tem que preparar algo e me avisar; enxuto".
 * 1) Mede TODOS os clientes ativos com social (public.vigia_calendario_fatos, sem IA) e grava um estado por
 *    cliente (vigia_calendario_estado).
 * 2) Agendado aprovado que passou da hora e não saiu: uma tentativa de pôr no ar pelo caminho oficial
 *    (vigia_publicar_atrasado; o editorial-autopublish publica). Sem aprovação, só aviso.
 * 1 e 2 são a ronda e valem para todos. 3 e 4 (pauta e tarefa) são à parte e nascem DESLIGADOS: só para o
 * cliente listado em VIGIA_PAUTAS_CLIENTES (ids separados por vírgula; vazia ou ausente = ninguém) e com o
 * projeto da tarefa "active" ou "planning", não excluído. Desligado, a vigia não monta pauta, não chama IA
 * nem vigia_dono, não cria, atualiza nem fecha tarefa e não regrava as colunas pautas e preparo do estado.
 * 3) Uma tarefa por cliente em risco ("Cliente · Conteúdo · preparar N posts até dd/mm"), atualizada; quando o
 *    calendário volta ao normal, a tarefa fecha com a prova. Tarefa concluída, cancelada ou arquivada fica
 *    como está (a vigia não reabre) e o cliente não entra na fila do preparo.
 * 4) Prepara no máximo UM cliente por chamada (o mais urgente): a busca do que está em alta só roda se o
 *    cliente ainda não tem a desta semana e tem saldo; a pauta sai do que a busca trouxe (tema, gancho,
 *    legenda) nos formatos da mistura do nicho. Nada de arte ou vídeo: o dono gera nas Mesas.
 */
async function vigiaDoCalendarioInterno(servico: SupabaseClient, corpo: Record<string, unknown>): Promise<Response> {
  const inicio = Date.now();
  const agora = new Date();
  const hoje = hojeSaoPaulo();
  const lerFatos = async (): Promise<FatosDoCliente[]> => {
    const { data, error } = await servico.rpc("vigia_calendario_fatos");
    if (error) throw new ErroHttp(503, "banco_indisponivel", `A vigia não leu os fatos: ${error.message}`);
    return (Array.isArray(data) ? data : []) as FatosDoCliente[];
  };
  const fatos = await lerFatos();
  const somenteMedir = corpo.somente_medir === true;

  // Geração de pautas: desligada por padrão. Só o cliente da lista do servidor, com o projeto alvo (o da
  // tarefa que já existe ou o candidato da nova) em andamento; os projetos saem de uma leitura só, apenas
  // dos clientes da lista. Sem lista, sem projeto ou com a leitura falhando, a chamada é só a ronda.
  // A simulação (somente_medir) vale como lista vazia: nenhuma leitura de projeto, tarefa ou dono.
  const optIn = somenteMedir ? new Set<string>() : clientesComPautas(Deno.env.get(CONFIG_DAS_PAUTAS));
  let projetos: ProjetoLido[] | null = [];
  const projetosDaLista = projetosParaConferir(fatos, optIn);
  if (projetosDaLista.length) {
    try {
      const { data, error } = await servico.from("projects").select("id, client_id, status, deleted_at").in("id", projetosDaLista);
      if (error) throw error;
      projetos = (data ?? []) as ProjetoLido[];
    } catch (e) {
      projetos = null;
      registrarFalha("agente-calendario: vigia não leu os projetos da geração de pautas (só a ronda)", e);
    }
  }
  // Candidatos: tarefa que os fatos já mostram concluída, cancelada ou arquivada fica fora aqui (só a ronda).
  const candidatos = fatos.filter((f) => geraPautas(f, optIn, projetos));
  // Os fatos não trazem a coluna do Kanban: a tarefa que já existe é lida agora, em lote, só dos candidatos.
  // Só a tarefa da vigia, aberta e não excluída habilita; se a leitura falhar, quem tem tarefa fica na ronda.
  let tarefas: TarefaConferida[] | null = [];
  const tarefasDosCandidatos = tarefasParaConferir(candidatos);
  if (tarefasDosCandidatos.length) {
    try {
      const { data, error } = await servico.from("tasks").select("id, source, origem_externa, status, kanban_status, deleted_at").in("id", tarefasDosCandidatos);
      if (error) throw error;
      tarefas = (data ?? []) as TarefaConferida[];
    } catch (e) {
      tarefas = null;
      registrarFalha("agente-calendario: vigia não leu as tarefas da geração de pautas (só a ronda para quem tem tarefa)", e);
    }
  }
  const geram = clientesQueGeram(candidatos, tarefas);
  // O dono só é lido quando há tarefa ou pauta para escrever.
  let dono: string | null = null;
  if (geram.size && !somenteMedir) {
    const { data: donoLido } = await servico.rpc("vigia_dono");
    dono = typeof donoLido === "string" ? donoLido : null;
  }

  type Lido = {
    f: FatosDoCliente;
    m: ReturnType<typeof medir>;
    c: ReturnType<typeof classificar>;
    decisoes: ReturnType<typeof decidirAtrasados>;
    pautas: Pauta[];
    /** Geração de pautas ligada para este cliente (lista do servidor + projeto em andamento). */
    gera: boolean;
  };
  const lidos: Lido[] = [];
  const publicados: Array<{ client_id: string; publication_id: string; ok: boolean; motivo?: string }> = [];
  for (const f of fatos) {
    const m = medir(f, hoje);
    const c = classificar(m, f, hoje);
    const decisoes = decidirAtrasados(f.atrasados, agora);
    if (!somenteMedir) {
      for (const d of decisoes) {
        if (d.acao !== "publicar") continue;
        const { data, error } = await servico.rpc("vigia_publicar_atrasado", { _publication_id: d.id, _motivo: d.motivo });
        const r = (data ?? {}) as { ok?: boolean; motivo?: string; erro?: string };
        publicados.push({ client_id: f.client_id, publication_id: d.id, ok: r.ok === true, motivo: r.erro ?? r.motivo ?? error?.message });
        if (r.ok !== true) {
          d.acao = "avisar";
          d.motivo = `a vigia tentou pôr no ar e não conseguiu (${String(r.erro ?? r.motivo ?? error?.message ?? "sem resposta").slice(0, 120)}): publique pelo painel`;
        }
      }
    }
    // A pauta preparada antes continua valendo até o próximo preparo (sem custo novo), menos o evento que
    // já passou, é hoje ou não tem o registro conferido. Com a geração desligada, nenhuma pauta entra.
    const gera = geram.has(f.client_id);
    const pautas = gera && c.faltam > 0 ? pautasQueValem(f.estado_anterior?.pautas, hoje) : [];
    lidos.push({ f, m, c, decisoes, pautas, gera });
  }

  const atrasadosDoEstado = (l: Lido) => l.decisoes.map((d) => {
    const a = (l.f.atrasados ?? []).find((x) => x.id === d.id);
    return { id: d.id, titulo: a?.titulo ?? "Post", quando: a?.quando ?? hoje, acao: d.acao, motivo: d.motivo };
  });

  const linhaDoEstado = (l: Lido, extra: Record<string, unknown> = {}) => {
    const anterior = l.f.estado_anterior;
    const emRisco = l.c.estado !== "em_dia";
    return {
      client_id: l.f.client_id,
      estado: l.c.estado,
      situacao: l.c.situacao,
      motivos: l.c.motivos,
      meta_semana: l.m.meta_semana,
      meta_fonte: l.m.meta_fonte,
      prox7: l.m.prox7,
      prox14: l.m.prox14,
      dias_sem_post: l.m.dias_sem_post,
      ultimo_post_em: l.f.ultimo_post ?? null,
      buraco_em: l.m.buraco_em,
      atrasados: atrasadosDoEstado(l),
      pct_mes: l.m.pct_mes,
      faltam: l.c.faltam,
      preparar_ate: l.c.preparar_ate,
      sugestao: emRisco ? sugestaoDoResumo(l.pautas, l.decisoes) : null,
      // Geração desligada: as colunas pautas e preparo nem vão na gravação (o que estava guardado fica).
      ...(l.gera ? {
        pautas: l.pautas,
        preparo: l.c.faltam > 0 ? (anterior?.preparo && anterior.preparo !== "nao_precisa" ? anterior.preparo : "pendente") : "nao_precisa",
      } : {}),
      em_risco_desde: emRisco ? (anterior?.em_risco_desde ?? agora.toISOString()) : null,
      medido_em: agora.toISOString(),
      ...(anterior?.estado !== l.c.estado ? { mudou_em: agora.toISOString() } : {}),
      ...extra,
    };
  };

  // A tarefa do cliente (uma só, origem vigia:calendario): cria, atualiza ou fecha com a prova.
  // A tarefa é da equipe também: texto, status, coluna do Kanban, origem e projeto são lidos na hora, e toda
  // escrita (texto ou só os outros campos) só entra se ninguém mexeu nela entre a leitura e a escrita
  // (updated_at igual ao lido), na tarefa da vigia (fonte e origem) e não excluída. Não existe escrita sem comparar.
  const tarefaNoBanco = (id: string, clientId: string) => ({
    ler: async () => {
      const { data } = await servico.from("tasks").select("description, updated_at, status, kanban_status, source, origem_externa, deleted_at, project_id").eq("id", id).maybeSingle();
      return (data ?? null) as TarefaLida | null;
    },
    gravar: async (campos: Record<string, unknown>, versao: string) => {
      const { data, error } = await servico.from("tasks").update(campos).eq("id", id).eq("updated_at", versao).eq("source", FONTE_DA_TAREFA).eq("origem_externa", ORIGEM_DA_TAREFA).is("deleted_at", null).select("id");
      if (error) registrarFalha("agente-calendario: vigia não atualizou a tarefa", error, { client_id: clientId });
      return !error && (data ?? []).length > 0;
    },
  });

  const sincronizarTarefa = async (l: Lido, preparo: string | null): Promise<string | null> => {
    const t = l.f.tarefa ?? null;
    // Geração desligada: nenhuma tarefa é criada, atualizada nem fechada. Tarefa concluída, cancelada ou
    // arquivada: fica como está (sem reabrir); a gravação confere de novo na leitura feita na hora.
    if (!l.gera) return null;
    if (t && tarefaTerminal(t)) return t.id;
    if (l.c.estado === "em_dia") {
      if (t) {
        const prova = `\n\nFechada pelo painel em ${hoje.slice(8, 10)}/${hoje.slice(5, 7)}: calendário em dia (${l.m.prox14} posts nos próximos 14 dias).`;
        await gravarTarefaSemPisar(tarefaNoBanco(t.id, l.f.client_id), { status: "done" }, (atual) => textoComProva(atual, prova), t.project_id);
      }
      return t?.id ?? null;
    }
    const titulo = tituloDaTarefa(l.f.nome, l.c, l.decisoes.length);
    const descricao = descricaoDaTarefa({
      clientId: l.f.client_id,
      classificacao: l.c,
      medida: l.m,
      ultimoPost: l.f.ultimo_post,
      pautas: l.pautas,
      ruins: l.f.ruins ?? [],
      atrasados: atrasadosDoEstado(l),
      preparo,
    });
    const prazo = l.c.preparar_ate ?? somarDiasDaVigia(hoje, 1);
    const prioridade = l.c.estado === "sem_post_agendado" || l.c.estado === "vai_ficar_sem_post" ? "high" : "medium";
    if (t) {
      // Do texto de uma tarefa que já existe a vigia só troca o trecho da pauta que ela mesma escreveu: o
      // que foi gerado da última vez sai das pautas e do estado ANTERIORES, como estavam (antes de filtrar).
      const anterior = l.f.estado_anterior;
      const antigo = blocoDasPautas((anterior?.pautas ?? []) as Pauta[], Number(anterior?.faltam ?? 0), anterior?.preparo);
      const novo = blocoDasPautas(l.pautas, l.c.faltam, preparo);
      const texto = (atual: string) => textoComPautasTrocadas(atual, antigo, novo);
      // A tarefa só é reescrita quando algo mudou (sem barulho a cada meia hora).
      if (t.titulo === titulo && texto(t.descricao ?? "") === null && t.due_date === prazo) return t.id;
      await gravarTarefaSemPisar(tarefaNoBanco(t.id, l.f.client_id), {
        title: titulo,
        due_date: prazo,
        priority: prioridade,
        ...(dono ? { assigned_to: dono } : {}),
      }, texto, t.project_id);
      return t.id;
    }
    if (!l.f.projeto_id) return null;
    const { data, error } = await servico.from("tasks").insert({
      project_id: l.f.projeto_id,
      title: titulo,
      description: descricao,
      status: "todo",
      priority: prioridade,
      delivery_type: "planning",
      workstream: "content",
      assigned_to: dono,
      due_date: prazo,
      source: FONTE_DA_TAREFA,
      origem_externa: ORIGEM_DA_TAREFA,
    }).select("id").single();
    if (error) {
      // Corrida com outra chamada: o índice único (projeto + origem) segura a segunda; vale a que já existe.
      if (!/duplicate|23505/i.test(String(error.message ?? ""))) registrarFalha("agente-calendario: vigia não criou a tarefa", error, { client_id: l.f.client_id });
      return null;
    }
    return (data as { id: string } | null)?.id ?? null;
  };

  // Quem prepara agora: o mais urgente que precisa (um por chamada; o resto, nas próximas meias horas).
  // Só quem está com a geração ligada e sem tarefa concluída, cancelada ou arquivada.
  const fila = somenteMedir ? [] : lidos.filter((l) => l.gera && !tarefaTerminal(l.f.tarefa) && precisaPreparar(l.c, l.f.estado_anterior, agora)).sort((a, b) => urgencia(a.c, a.m) - urgencia(b.c, b.m));
  const alvo = fila[0] ?? null;
  const estados: Record<string, unknown>[] = [];
  for (const l of lidos) {
    const taskId = somenteMedir || l === alvo ? null : await sincronizarTarefa(l, l.f.estado_anterior?.preparo ?? null);
    estados.push(linhaDoEstado(l, taskId ? { task_id: taskId } : {}));
  }
  if (estados.length) {
    // Um lote por conjunto de colunas e sem preencher com null o que não veio: a coluna omitida (pautas e
    // preparo de quem está com a geração desligada, task_id, mudou_em) fica com o valor que já tinha.
    for (const lote of lotesPorColunas(estados)) {
      const { error: erroEstados } = await servico.from("vigia_calendario_estado").upsert(lote, { onConflict: "client_id", defaultToNull: false });
      if (erroEstados) throw new ErroHttp(503, "estado_nao_gravado", `A vigia não gravou o estado: ${erroEstados.message}`);
    }
    // Cliente que saiu da carteira ativa (ou do social) não é apagado: a última medição dele (com pautas e
    // sugestão) fica como estava. Ele some do resumo sozinho, porque o resumo só lê a janela recente (36h)
    // e a ronda deixa de atualizar a linha dele.
  }

  let preparo: Record<string, unknown> | null = null;
  if (alvo) {
    const clientId = alvo.f.client_id;
    let custo = 0;
    let situacaoDoPreparo = "feito";
    let f = alvo.f;
    try {
      let autorValido: string | null = null;
      for (const autor of [alvo.f.autor, dono]) {
        if (!autor || autorValido) continue;
        try { autorValido = (await chamadorDoAutor(servico, autor, clientId)).userId; } catch { /* tenta o próximo */ }
      }
      const temSaldo = Number(alvo.f.saldo_usd ?? 0) >= SALDO_MINIMO_DA_SEMANAL;
      // A busca do que está em alta (com pauta pronta) só se o cliente não tem a desta semana: o resto é de graça.
      if (autorValido && !alvo.f.hype_desta_semana && temSaldo) {
        const r = await buscarHypes(servico, { userId: autorValido, token: "", interno: { clientId } }, { client_id: clientId });
        const corpoDaBusca = await r.json().catch(() => ({})) as { custo_usd?: number };
        custo += Number(corpoDaBusca.custo_usd ?? 0) || 0;
        f = (await lerFatos()).find((x) => x.client_id === clientId) ?? f;
      }
      let formatos = sequenciaDeFormatos({ carrossel: 1 }, alvo.c.faltam);
      if (autorValido) {
        const mistura = await misturaDoCliente(servico, clientId, { referencia: { tipo: "vigia_calendario", id: clientId }, criadoPor: autorValido });
        custo += mistura.custo;
        formatos = sequenciaDeFormatos(mixDoPerfil(mistura.perfil, Math.min(5, alvo.c.faltam), mistura.formatoDoPerfil), alvo.c.faltam);
      }
      const pautas = escolherPautas(f.hypes, { hoje, quantas: alvo.c.faltam, temasNaAgenda: f.temas_na_agenda, evitar: (f.ruins ?? []).map((r) => r.titulo), formatos });
      situacaoDoPreparo = pautas.length >= alvo.c.faltam ? "feito" : pautas.length ? "parcial" : !temSaldo && !f.hype_desta_semana ? "sem_saldo" : "parcial";
      alvo.pautas = pautas;
    } catch (e) {
      situacaoDoPreparo = "falhou";
      registrarFalha("agente-calendario: vigia não preparou a pauta", e, { client_id: clientId });
    }
    const taskId = await sincronizarTarefa(alvo, situacaoDoPreparo);
    const custoAnterior = Number(alvo.f.estado_anterior?.custo_usd ?? 0) || 0;
    await servico.from("vigia_calendario_estado").update({
      pautas: alvo.pautas,
      preparo: situacaoDoPreparo,
      preparado_em: agora.toISOString(),
      sugestao: sugestaoDoResumo(alvo.pautas, alvo.decisoes),
      custo_usd: Math.round((custoAnterior + custo) * 10000) / 10000,
      ...(taskId ? { task_id: taskId } : {}),
    }).eq("client_id", clientId);
    preparo = { client_id: clientId, situacao: situacaoDoPreparo, pautas: alvo.pautas.length, custo_usd: custo };
  }

  return json({
    hoje,
    clientes: lidos.length,
    em_risco: lidos.filter((l) => l.c.estado !== "em_dia").map((l) => ({ client_id: l.f.client_id, nome: l.f.nome, estado: l.c.estado, situacao: l.c.situacao, faltam: l.c.faltam })),
    publicados,
    geracao_de_pautas: lidos.filter((l) => l.gera).length,
    preparo,
    na_fila_de_preparo: Math.max(0, fila.length - (alvo ? 1 : 0)),
    tempo_ms: Date.now() - inicio,
  });
}

const ACOES: Record<string, (s: SupabaseClient, c: Chamador, corpo: Record<string, unknown>) => Promise<Response>> = {
  itens_mcp: itensMcp,
  ativar_item_mcp: ativarItemMcp,
  executar_acao_agente: executarAcaoDoMes,
  desfazer_acao_agente: desfazerAcaoDoMes,
  executar_acao_agenda: executarAcaoNaAgenda,
  criar_lote_agenda: criarLoteConfirmado,
  desfazer_acao_agenda: desfazerAcaoNaAgenda,
  registrar_geracao: registrarGeracao,
  planejar_mes: planejarMes,
  aplicar_mudanca: aplicarMudanca,
  tirar_item: tirarItem,
  repor_item: reporItem,
  arquivar_item_agenda: arquivarItemDaAgenda,
  restaurar_item_agenda: restaurarItemDaAgenda,
  pedido_livre: pedidoLivre,
  buscar_hypes: buscarHypes,
  buscar_trending: buscarTrending,
  ordenar_datas_do_hype: ordenarDatasDoHype,
  campanha_criar: campanhaCriar,
  campanha_ajustar: campanhaAjustar,
  ...selo.acoes,
  campanha_conversar: campanhaConversar,
  campanha_salvar: campanhaSalvar,
  // 16/11/2026: arquivar/desarquivar e editar o período, sem IA.
  campanha_arquivar: campanhaArquivar,
  campanha_periodo: campanhaPeriodo,
  campanha_plano_imagens: campanhaPlanoImagens,
  campanha_conferir: campanhaConferir,
  campanha_mudanca_planejar: campanhaMudancaPlanejar,
  campanha_mudanca_confirmar: campanhaMudancaConfirmar,
  campanha_mudanca_desfazer: campanhaMudancaDesfazer,
  campanha_versao_voltar: campanhaVersaoVoltar,
  campanha_sugestoes_ordenar: campanhaSugestoesOrdenar,
  campanha_mercado: campanhaMercado,
  campanha_reescrever_comercial: campanhaReescreverComercial,
  campanha_reorganizar: campanhaReorganizar,
  campanha_roteiro_video: campanhaRoteiroVideo,
  campanha_roteiro_agente: campanhaRoteiroAgente,
  campanha_peca_de_video: campanhaPecaDeVideo,
  // 24/10: o vídeo pronto da peça de vídeo do Mês (A fazer / Pronto), sem IA.
  pauta_video_pronto: pautaVideoPronto,
  propor_temas: proporTemas,
  escolher_temas: escolherTemas,
  detalhar,
  conversar,
  gravar,
  completar_itens: completarItens,
  conteudo_rapido: conteudoRapido,
  editar_item: editarItem,
  trocar_angulo: trocarAngulo,
  campanha_conteudos: campanhaConteudos,
  campanha_trilha: trilhaDaCampanha.campanhaTrilha,
  campanha_narracao: narracaoDaCampanha.campanhaNarracao,
  midia_da_peca: midiaDaPeca,
  foto_real_da_peca: fotoRealDaPecaAcao,
  video_referencias_virais: videoReferenciasVirais,
  sugerir_mistura: sugerirMistura,
  // 24/10: trocar uma peça (3 opções, o Jev recomenda; Confirmar e Desfazer) e trocar várias (refazer com proteção).
  trocar_peca_opcoes: trocarPecaOpcoes,
  trocar_peca_aplicar: trocarPecaAplicar,
  trocar_peca_desfazer: trocarPecaDesfazer,
  propor_refazer_esteira: proporRefazerEsteira,
};

/** Ações com IA: a resposta começa na hora para a plataforma não derrubar com 504 aos 150 s. */
const ACOES_LONGAS = new Set(["criar_lote_agenda", "executar_acao_agenda", "planejar_mes", "pedido_livre","buscar_hypes", "campanha_criar", "campanha_ajustar", "campanha_conversar", "campanha_plano_imagens", "propor_temas", "detalhar", "conversar", "gravar", "completar_itens", "conteudo_rapido", "campanha_conteudos", "trocar_angulo", "executar_acao_agente", "campanha_mudanca_planejar", "campanha_mudanca_confirmar", "campanha_mercado", "campanha_reescrever_comercial", "campanha_reorganizar", "campanha_roteiro_video", "campanha_roteiro_agente", "campanha_trilha", "campanha_narracao", "midia_da_peca", "video_referencias_virais", "sugerir_mistura", "trocar_peca_opcoes", "trocar_peca_aplicar", "propor_refazer_esteira", ...selo.longas]);

// ------------------------------------------ refazer uma proposta no servidor (02/10, chamada interna)

/**
 * O autor da proposta assina a proposta nova: precisa ser da equipe
 * (is_staff) e ter acesso ao cliente pela mesma regra de can_access_client
 * (admin; ou manager, design e traffic atribuídos ao cliente), conferida aqui
 * do lado do serviço porque não há sessão dele.
 */
async function chamadorDoAutor(servico: SupabaseClient, autor: string | null, clientId: string): Promise<Chamador> {
  if (!autor || !UUID.test(autor)) throw new ErroHttp(409, "proposta_sem_autor", "A proposta não tem autor para assinar a nova.");
  const [staff, papeis, atribuicao] = await Promise.all([
    servico.rpc("is_staff", { _user_id: autor }),
    servico.from("user_roles").select("role").eq("user_id", autor),
    servico.from("team_client_assignments").select("client_id").eq("user_id", autor).eq("client_id", clientId).limit(1),
  ]);
  if (staff.error || papeis.error || atribuicao.error) throw new ErroHttp(503, "autorizacao_indisponivel", "Não foi possível conferir o autor da proposta agora.");
  const decisao = criadorPodeRefazer({
    staff: staff.data === true,
    papeis: ((papeis.data ?? []) as Array<{ role: string }>).map((r) => String(r.role)),
    atribuido: ((atribuicao.data ?? []) as unknown[]).length > 0,
  });
  if (!decisao.ok) throw new ErroHttp(403, "autor_sem_acesso", decisao.motivo || "O autor da proposta não tem acesso a este cliente.");
  return { userId: autor, token: "", interno: { clientId } };
}

/**
 * refazer_proposta_interno { proposta_id, cadencia? } (chamada interna): faz
 * uma proposta NOVA (pronta, sem gravar) a partir da antiga, pelo mesmo
 * caminho do pedido normal e com as regras novas:
 * - pedido livre (criar conteúdos do agente do Mês): as linhas da antiga
 *   passam pela cadência do mês (conversa do agente e plano combinado),
 *   ganham vagas, formatos, direção da foto e títulos sem tutorial, e cada
 *   lote de 12 vira um pedido_livre com os parâmetros guardados;
 * - proposta do estrategista: os mesmos temas, na grade da cadência, pelo
 *   detalhar.
 * A antiga não é apagada nem gravada: ganha parametros.substituida_por.
 */
async function refazerPropostaInterno(servico: SupabaseClient, corpo: Record<string, unknown>) {
  const antiga = await carregarProposta(servico, corpo.proposta_id);
  const chamador = await chamadorDoAutor(servico, antiga.criado_por, antiga.client_id);
  const origem = String(antiga.parametros.origem ?? "");
  let periodoGuardado: ReturnType<typeof periodoGuardadoDaProposta>;
  try { periodoGuardado = periodoGuardadoDaProposta(antiga.parametros); }
  catch (e) {
    if (e instanceof ErroDoPeriodoDoPedido) throw new ErroHttp(400, e.codigo, e.message);
    throw e;
  }
  const mes = periodoGuardado?.mes ?? String(antiga.periodo_inicio).slice(0, 7);
  const inicio = periodoGuardado?.inicio ?? `${mes}-01`;
  const fim = periodoGuardado?.fim ?? fimDoMes(mes);
  const hoje = hojeSaoPaulo();
  const ctx = await montarContexto(servico, antiga.client_id, inicio, fim, marcaDaChamada(servico, antiga.client_id, { project_id: antiga.project_id }, antiga.project_id));
  // A cadência: a mandada na chamada, senão a da conversa do agente do Mês e do plano combinado.
  let pedidos: Array<{ papel: string; conteudo: string }> = [];
  if (antiga.conversa_id) {
    const { data } = await servico
      .from("agente_mensagens")
      .select("papel, conteudo")
      .eq("conversa_id", antiga.conversa_id)
      .eq("client_id", antiga.client_id)
      .eq("papel", "usuario")
      .lte("criado_em", antiga.criado_em)
      .order("criado_em", { ascending: false })
      .limit(6);
    pedidos = ((data ?? []) as Array<{ papel: string; conteudo: string }>).reverse();
  }
  // 02/10: o pedido que gerou a proposta (parametros.mensagem) é a fonte mais forte; antes só a conversa e o plano entravam.
  const pedidoOriginal = typeof (antiga.parametros as Record<string, unknown> | null)?.mensagem === "string" ? String((antiga.parametros as Record<string, unknown>).mensagem) : "";
  const cadencia = normalizarCadencia(corpo.cadencia) ?? cadenciaDoPlanejamento(pedidoOriginal, pedidos, [blocoDoPlano(ctx, inicio)], null);
  const marcar = async (novas: string[]) => {
    await servico
      .from("calendario_propostas")
      .update({ parametros: { ...antiga.parametros, substituida_por: novas, substituida_em: new Date().toISOString() } })
      .eq("id", antiga.id)
      .eq("client_id", antiga.client_id);
  };

  if (origem === "pedido_livre" || origem === "pedido_livre_gravada") {
    const linhas = linhasDaPropostaAntiga(antiga.itens as unknown as ItemAntigo[]);
    if (!linhas.length) throw new ErroHttp(409, "proposta_sem_itens", "A proposta não tem conteúdos para refazer.");
    const orientacao = orientacaoDaMensagem(antiga.parametros.mensagem);
    const ajuste = await ajustarCriacao(chamador, {
      clientId: antiga.client_id,
      criacao: { tipo: "criar_conteudos", resumo: "", orientacao, itens: linhas, ignorados: 0 },
      cadencia,
      inicio,
      fim,
      hoje,
      conversaId: antiga.conversa_id ?? antiga.id,
      contexto: contextoEmTexto(ctx, { inicio, fim, parametros: {} }, { enxuto: true }),
    });
    const novas: string[] = [];
    let custo = ajuste.custo;
    for (const lote of lotesDaCriacao(ajuste.criacao.itens)) {
      let corpoDoLote: Record<string, unknown>;
      try { corpoDoLote = corpoDoLoteRefeito(antiga, pedidoParaCriar(lote, orientacao), lote as LinhaRefeita[]); }
      catch (e) {
        if (e instanceof ErroDoPeriodoDoPedido) throw new ErroHttp(400, e.codigo, e.message);
        throw e;
      }
      const r = await pedidoLivre(servico, chamador, corpoDoLote);
      const dados = (await r.json()) as Record<string, unknown>;
      if (r.status !== 200) return json({ ...dados, propostas: novas, conferencia: ajuste.conferencia }, r.status);
      const id = String(((dados.proposta ?? {}) as Record<string, unknown>).id ?? "");
      if (id) novas.push(id);
      custo += Number(dados.custo_usd) || 0;
    }
    await marcar(novas);
    return json({ proposta_id: novas[0] ?? null, propostas: novas, origem, cadencia, conferencia: ajuste.conferencia, avisos: ajuste.avisos, custo_usd: Math.round(custo * 1e6) / 1e6 });
  }

  if (origem) throw new ErroHttp(409, "origem_nao_refeita", "Esta proposta veio de outro caminho (campanha ou conteúdo rápido) e não é refeita por aqui.");
  // Proposta do estrategista: os mesmos temas na grade da cadência, pelo detalhar.
  const grade = cadencia ? gradeDoMes(cadencia, antiga.periodo_inicio, antiga.periodo_fim, hoje) : [];
  const nota = (t: Tema) => (t.jev?.aderencia ?? 0) + (t.jev?.potencial ?? 0);
  const ordem = antiga.temas.map((t, i) => ({ t, i })).sort((a, b) => Number(b.t.escolhido) - Number(a.t.escolhido) || nota(b.t) - nota(a.t) || a.i - b.i);
  const quantos = grade.length || antiga.temas.filter((t) => t.escolhido).length;
  const escolhidos = new Set(ordem.slice(0, quantos).map((x) => x.t.id));
  if (!escolhidos.size) throw new ErroHttp(409, "sem_tema_escolhido", "A proposta não tem temas para refazer.");
  const novaId = crypto.randomUUID();
  const { error } = await servico.from("calendario_propostas").insert({
    id: novaId,
    client_id: antiga.client_id,
    project_id: antiga.project_id,
    periodo_inicio: antiga.periodo_inicio,
    periodo_fim: antiga.periodo_fim,
    parametros: { ...antiga.parametros, cadencia: cadencia ?? undefined, conferencia: undefined, refeita_de: antiga.id, substituida_por: undefined },
    status: "temas",
    diagnostico: antiga.diagnostico,
    temas: antiga.temas.map((t) => ({ ...t, escolhido: escolhidos.has(t.id) })),
    itens: [],
    task_ids: [],
    conversa_id: null,
    criado_por: antiga.criado_por,
  });
  if (error) throw new ErroHttp(503, "proposta_nao_salva", "Não foi possível abrir a proposta nova.");
  let r = await detalhar(servico, chamador, { proposta_id: novaId });
  let dados = (await r.json()) as Record<string, unknown>;
  if (r.status === 200 && Array.isArray(dados.faltam) && dados.faltam.length) {
    r = await detalhar(servico, chamador, { proposta_id: novaId });
    dados = (await r.json()) as Record<string, unknown>;
  }
  await marcar([novaId]);
  return json({ ...dados, proposta_id: novaId, propostas: [novaId], origem: "estrategista", cadencia }, r.status);
}

/** 17/10: saldo mínimo da carteira de IA para a busca semanal automática (a busca custa cerca de US$ 0,25). */
const SALDO_MINIMO_DA_SEMANAL = 1;
/** Tempo da chamada do agendador: o que não coube fica para a próxima chamada da janela. */
const TEMPO_DA_SEMANAL_MS = 240_000;

/**
 * hypes_da_semana_interno (agendador, toda segunda): a busca de hype e de em alta no nicho para cada cliente ativo
 * (proposta ou trabalho do Estúdio nos últimos 45 dias), com saldo na carteira e ainda sem a busca desta semana.
 * Usa a mesma buscarHypes, em nome de quem mexeu no Mês do cliente por último. Um cliente por vez, até o tempo.
 */
async function hypesDaSemanaInterno(servico: SupabaseClient): Promise<Response> {
  const inicio = Date.now();
  const semana = segundaDaSemana(hojeSaoPaulo());
  const ha45 = new Date(Date.now() - 45 * 86_400_000).toISOString();
  const [carteiras, feitas, propostas] = await Promise.all([
    servico.from("ia_carteiras").select("client_id, saldo_usd").gte("saldo_usd", SALDO_MINIMO_DA_SEMANAL).limit(200),
    servico.from("mesa_hypes").select("client_id").eq("semana", semana).limit(500),
    servico.from("calendario_propostas").select("client_id, criado_por, criado_em").gte("criado_em", ha45).order("criado_em", { ascending: false }).limit(500),
  ]);
  if (carteiras.error || propostas.error) return json({ error: "banco_indisponivel" }, 503);
  const jaFeitos = new Set(((feitas.data ?? []) as Array<{ client_id: string }>).map((x) => x.client_id));
  const autor = new Map<string, string>();
  for (const p of (propostas.data ?? []) as Array<{ client_id: string; criado_por: string | null }>) if (p.criado_por && !autor.has(p.client_id)) autor.set(p.client_id, p.criado_por);
  const fila = ((carteiras.data ?? []) as Array<{ client_id: string }>).map((c) => c.client_id).filter((id) => !jaFeitos.has(id) && autor.has(id));
  const saida: Array<{ client_id: string; ok: boolean; motivo?: string }> = [];
  for (const clientId of fila) {
    if (Date.now() - inicio > TEMPO_DA_SEMANAL_MS) break;
    try {
      const r = await buscarHypes(servico, { userId: autor.get(clientId)!, token: "", interno: { clientId } }, { client_id: clientId });
      saida.push({ client_id: clientId, ok: r.status === 200 });
    } catch (e) {
      saida.push({ client_id: clientId, ok: false, motivo: registrarFalha("agente-calendario: hype semanal falhou", e, { client_id: clientId }) });
    }
  }
  return json({ semana, na_fila: fila.length, feitos: saida.length, clientes: saida });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "metodo_nao_permitido" }, 405);
  try {
    const servico = clienteServico();
    let corpo: Record<string, unknown> = {};
    try { corpo = await req.json(); } catch { /* corpo vazio */ }
    const acao = String(corpo.acao ?? corpo.action ?? "");
    // 02/10: refazer uma proposta no servidor. Só com a chave de serviço no Authorization e o x-cron-secret.
    // 17/10: a busca semanal de hype (agendador) usa a mesma porta.
    if (acao === ACAO_REFAZER_INTERNO || acao === "hypes_da_semana_interno" || acao === "campanha_reescrever_comercial_interno" || acao === "vigia_do_calendario_interno" || acao === "campanha_reorganizar_interno" || acao === "agenda_sozinha_interno") {
      const autorizado = autorizarChamadaInterna({
        authorization: req.headers.get("Authorization"),
        cronSecretDoPedido: req.headers.get("x-cron-secret"),
        chavesDeServico: [Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"), Deno.env.get("SUPABASE_SECRET_KEY")],
        cronSecret: await chave("CRON_SECRET").catch(() => ""),
      });
      if (!autorizado.ok) return json({ error: autorizado.codigo, mensagem: autorizado.mensagem }, autorizado.status);
      return respostaComFolego(async () => {
        try {
          if (acao === "hypes_da_semana_interno") return await hypesDaSemanaInterno(servico);
          // 26/10: a vigia do calendário (mede todos, publica o atrasado aprovado uma vez, prepara um cliente).
          if (acao === "vigia_do_calendario_interno") return await vigiaDoCalendarioInterno(servico, corpo);
          // 27/10: peça aprovada sem data entra sozinha no próximo espaço do calendário.
          if (acao === "agenda_sozinha_interno") return await agendaSozinhaInterno(servico, corpo);
          // 22/10/2026: reescrever uma campanha no tom comercial, assinada por um usuário da equipe (nunca aprova nem publica).
          if (acao === "campanha_reescrever_comercial_interno") return await campanhaReescreverComercialInterno(servico, corpo);
          if (acao === "campanha_reorganizar_interno") return await campanhaReorganizarInterno(servico, corpo);
          return await refazerPropostaInterno(servico, corpo);
        } catch (err) {
          return respostaDeErro(err);
        }
      }, corsHeaders);
    }
    const chamador = await identificar(req, servico);
    const fn = ACOES[acao];
    if (!fn) return json({ error: "acao_desconhecida", aceitas: Object.keys(ACOES) }, 400);
    if (ACOES_LONGAS.has(acao)) {
      return respostaComFolego(async () => {
        try {
          return await fn(servico, chamador, corpo);
        } catch (err) {
          return respostaDeErro(err);
        }
      }, corsHeaders);
    }
    return await fn(servico, chamador, corpo);
  } catch (err) {
    return respostaDeErro(err);
  }
});
