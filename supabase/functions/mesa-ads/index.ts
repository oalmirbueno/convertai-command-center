/**
 * mesa-ads: o estrategista de criativos de anúncio da Mesa Ads
 * (docs/mesa-ads/SPEC.md).
 *
 * Ações (POST { acao, ... }, só equipe com acesso ao cliente):
 * - briefing_sugerir { client_id }: propõe o briefing de performance a partir
 *   do kit, do contexto consolidado, do dossiê e das métricas de ads. Não grava.
 * - briefing_salvar { client_id, briefing }: nova versão atual.
 * - referencia_ler { client_id, referencia_id }: o leitor preenche a ficha a
 *   partir da imagem (observado separado do inferido; nunca inventa métrica).
 * - referencias_importar_proprias { client_id }: anúncios do cliente com as
 *   métricas somadas; E3 só com gasto e resultado. Grátis.
 * - plano_gerar { client_id, briefing_id?, pedido?, quantidade_angulos? }: 3 a 6
 *   ângulos com hipótese no formato do dossiê; o Jev dá as notas.
 * - plano_conversar { plano_id, mensagem, anexos? }: ajusta o plano pela conversa.
 * - criativos_produzir { plano_id, angulo_ids[], formatos[] }: copy por ângulo,
 *   conferência de política pelo Jev, ads_criativos e estudio_trabalhos tipo
 *   'ads' já dirigido (direção montada em código).
 * - copy_variar { criativo_id, pedido?, quantidade? }: variações de texto.
 * - resultados_ler { client_id, periodo_inicio?, periodo_fim?, dias? }: métricas
 *   por criativo ligado e diagnóstico em código. Grátis.
 * - aprendizado_registrar { criativo_id, periodo_inicio, periodo_fim, texto? }:
 *   grava o aprendizado (E3; E4 quando confirma em nova janela).
 *
 * Mesa Ads v2 (docs/mesa-ads/v2/CONTRATO-V2.md):
 * - oferta_conversar { client_id, mensagem, conversa_id?, anexos? }: o agente da
 *   aba Oferta conversa, cria ofertas em ads_ofertas (conferidas pelo Jev e
 *   reescritas uma vez se houver alerta de política) e sugere ideias.
 * - oferta_salvar { client_id, oferta_id, campos?, status? } e
 *   oferta_listar { client_id }: sem IA.
 * - plano_gerar aceita oferta_id, objetivo, referencia_ids e modo; laço de
 *   qualidade no servidor (Jev em 6 notas, reescrita dos reprovados).
 * - conta_ao_vivo { client_id, dias? }: campanhas e anúncios com métricas,
 *   tendência e sinal em código. Grátis.
 * - conta_sincronizar { client_id }: collect_ads_now() como o usuário.
 * - conta_analisar { client_id, dias? }: leitura do estrategista (ads_analises).
 * - referencia_abrir { client_id, referencia_id, forcar? }: enriquece o link
 *   (página, imagens no bucket mesa) ou o anúncio próprio (imagem, copy, série).
 * - referencia_importar_url { client_id, url, titulo? }: cria e já abre.
 * - biblioteca_do_nicho { client_id, nicho?, quantidade? }: padrões E0 do nicho.
 * - copy_pacote { criativo_id? | plano_id? }: pacote de copy com conferência.
 * - pacote_enviar { client_id, plano_id?, criativo_ids?, criar_tarefa? }:
 *   Markdown em Arquivos (Criativos de anúncio) e tarefa do gestor de tráfego.
 *
 * Mesa Ads v4, frente E (pedido do dono em 25/09/2026; SQL em
 * docs/mesa-ads/v4/migrations/01_contas_metricas_evolucao.sql, que só amplia):
 * - conta_ao_vivo aceita dias 7 a 90 ou inicio/fim, e devolve também o saldo
 *   e a situação da conta (contas), a comparação com o período anterior, a
 *   série diária, os conjuntos e o resultado certo para o objetivo de cada
 *   campanha (tráfego, alcance, mensagens, cadastros, compras...).
 * - desempenho_cliente { client_id, dias? }: orgânico do Instagram + anúncios
 *   num lugar só, somados onde faz sentido. Grátis.
 * - evolucao { client_id, dias?, explicar?, gravar? }: vencedores, manter,
 *   descartar (com motivo e número), próximos testes e aprendizados, em
 *   código (_shared/evolucao.ts); a IA só explica. Os aprendizados vão para
 *   agente_memoria (estrategista_ads e estrategista).
 *
 * Mesa Ads v3 (pedido do dono em 25/09/2026; sem SQL novo):
 * - oferta_do_contexto { client_id, gravar?, forcar? }: sem IA e grátis; monta a
 *   oferta em rascunho com o contexto do cliente (briefing de ads, contexto
 *   consolidado, brief do cliente, campanhas do mês, conta de anúncios), com a
 *   fonte de cada campo e as lacunas. Com gravar, vira oferta em ads_ofertas.
 * - oferta_conversar aceita oferta_id: a oferta em foco para o agente lapidar.
 * - tom ("sobrio" | "direto" | "agressivo") em plano_gerar, plano_conversar,
 *   criativos_produzir e copy_variar; sem tom, o pedido livre decide
 *   (tomDoPedido). O tom muda os ângulos, a copy e a direção da arte, e o Jev
 *   confere o tom e o "genérico" como aviso (sem laço de correção).
 * - referencia_para_estudio { client_id, referencia_id? | url? }: leva a
 *   referência da Mesa Ads (ou um link novo) para as referências do Estúdio
 *   (cliente_referencias) e devolve o id que o criativo escolhe.
 * - plano: ordem de teste, porquê e regra de corte por ângulo (números do
 *   briefing e da conta, calculados em código).
 *
 * Frente AD4 (28/09/2026, otimizar-conta.ts):
 * - conta_conversar com modo "otimizar" (ou mensagem curta com "otimize"):
 *   régua em código (janela mínima, CTR, CPC, custo por resultado,
 *   frequência contra o nicho, a conta e o dono) + Jev (saúde, substituto do
 *   acervo, copy atual), sem o modelo pesado. Bom não mexe; ruim vira item
 *   trocar_anuncio (anúncio novo no mesmo conjunto com o criativo do acervo e
 *   o antigo pausado) que só roda no Confirmar, com Desfazer e prova.
 *
 * Mesa Ads v5 (pedido do dono em 26/09/2026; docs/mesa-ads/v5/CONTRATO-V5.md,
 * SQL em docs/mesa-ads/v5/01_vinculos_e_biblioteca.sql, sem aplicar):
 * - conta_ao_vivo devolve também, por anúncio, a peça (mesma arte), o grupo do
 *   objetivo e o criativo da Mesa Ads ligado, e o mix de objetivos da conta.
 * - vinculos_automaticos { client_id, jev? }: casa anúncio e criativo sem clique
 *   (imagem, utm, nome, texto, título, campanha, datas; vinculo.ts), liga o que
 *   é certo e manda o incerto ao Jev (Choice com "nenhum"); vinculo_confirmar e
 *   vinculo_desfazer para a equipe.
 * - conta_conversar / conta_conversa_ler: o agente sênior de tráfego (conta,
 *   evolução, criativos, oferta, contexto, cérebro, especialistas, pesquisa web
 *   e a Biblioteca de Anúncios quando o token permite).
 * - pacote_otimizacao_dados: o que o pacote do agente externo leva (grátis).
 * - pacote_importar { pacote, confirmar? }: lê o retorno do agente externo e
 *   cria o plano com os criativos para o Estúdio Ads.
 *
 * 25/09 à noite (agente que age; acoes-conta.ts e kit-recepcao.ts, sem SQL novo):
 * - conta_conversar devolve também numeros (o que o agente viu, com fonte e
 *   período), plano_de_teste e as acoes propostas (apelidos c1/g1/n1/k1
 *   traduzidos no servidor, estado lido na Meta como "antes"; anexo acoes_conta).
 * - conta_acao_executar { mensagem_id, itens?, descartar? } e
 *   conta_acao_desfazer { mensagem_id }: só com ads_management no token do
 *   cofre; relê cada item na Meta, recusa se mudou, confere a conta do
 *   cliente, orçamento com teto de 30% por vez, auditLog em cada escrita.
 * - plano_do_agente { mensagem_id }: o Plano de teste já preenchido, sem IA.
 * - kit_recepcao_gerar { plano_id, angulo_id } e kit_agenda { plano_id,
 *   angulo_id, data | desfazer }: post de recepção e roteiro comercial do
 *   ângulo; o post entra na agenda pelo createEditorialItem.
 *
 * Regras: só dado real; toda leitura e escrita presa ao client_id; nenhuma
 * falha responde 200; toda ação que gasta devolve custo_usd e saldo_usd;
 * números de conta vêm do código, nunca da IA; relógio de 400 s controlado
 * nos laços (rodadas de qualidade e pacote por plano).
 */

import { fecharNucleo, INSTRUCAO_DO_NUCLEO_DAS_MESAS, prepararNucleo } from "../_shared/nucleo-das-mesas.ts";
import type { FonteDeConsulta } from "../_shared/consultas-do-agente.ts";
import { lerComFiltroDoArquivo } from "../_shared/arquivo-da-campanha.ts";
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import {
  carregarModelo,
  chamarTexto,
  cobrarJev,
  IaMotorErro,
  modeloPadrao,
  type Agente,
  type ImagemEntrada,
  type MensagemMotor,
  type ModeloIa,
  type Tarefa,
} from "../_shared/ia-motor.ts";
import { jevPerguntar, JevErro, notaScore, probabilidadeNoul, type PerguntaJev, type RespostaJev } from "../_shared/jev.ts";
import { direcaoDoRoteiro, resumoDaComposicao, type BlocoTexto, type CardDirecao, type LayoutLamina, type MarcaParaDirecao } from "../_shared/direcao-arte.ts";
import { lerContextoConsolidado, lerDocumentosDeMarca, lerMarcaParaDirecao } from "../_shared/contexto-cliente.ts";
import { recortarDossie } from "../_shared/dossie-recortado.ts";
import { campanhaDaMarca, contextoComMarca, lerMarcaParaDirecaoDaMarca, type MarcaDoCliente, marcaDoPedido, marcaParaGravar, marcasDoCliente } from "../_shared/marca.ts";
import { linhaDaMarca, projetoDaMarcaAberta } from "../_shared/heranca-da-marca.ts";
import { contextoCompletoParaPrompt } from "../_shared/contexto-completo-da-marca.ts";
import { respostaComFolego } from "../_shared/resposta-com-folego.ts";
import {
  AGENTE_DO_CANAL,
  chaveDaMemoria,
  compararPeriodos,
  grupoDoTipo,
  type LeituraDeEvolucao,
  mixDeObjetivos,
  lerDesempenhoDoCliente,
  lerDiariasAds,
  lerEvolucao,
  lerSaldosDasContas,
  type LinhaDiariaAds,
  mediasPorTipo,
  metricasCompletas,
  periodoDoPedido,
  PREFIXO_DA_MEMORIA,
  type SaldoDaConta,
  serieDaConta,
  textoDaMemoria,
  tipoDoBriefing,
  type TipoDeResultado,
  tiposPorAnuncio,
} from "../_shared/evolucao.ts";
import {
  CONHECIMENTO_AGRESSIVO,
  CONHECIMENTO_ESTRATEGISTA_ADS,
  CRITERIOS_GENERICO,
  CTAS_META,
  direcaoDoTomParaArte,
  regrasDoTomParaAngulos,
  regrasDoTomParaCopy,
  tomDoPedido,
  TONS,
  tomValido,
  tratamentoDoTom,
  type TomDoCriativo,
  ESCALA_DE_EVIDENCIA,
  ESTILOS_VISUAIS,
  ESTILOS_VISUAIS_IDS,
  METODO_DA_REFERENCIA,
  NICHOS,
  NIVEIS_CLAREZA,
  NIVEIS_DIFERENCIACAO,
  NIVEIS_FORCA_OFERTA,
  NIVEIS_PARADA,
  NIVEIS_PROVA,
  NIVEIS_RELEVANCIA,
  NIVEIS_RISCO_POLITICA,
  OBJETIVOS_DE_CAMPANHA,
  POLITICAS_META,
  REGRAS_DE_HONESTIDADE,
  regrasDoCriativo,
  TAMANHO_DO_FORMATO,
  textoDoNicho,
  type FormatoAds,
  type Nicho,
} from "../_shared/conhecimento-ads.ts";
import { conhecimentoAdsPara, conhecimentoAgenteSenior, type TarefaAds } from "../_shared/conhecimento-dos-agentes.ts";
import { ESTRATEGIA_SENIOR_DE_CONTA, REGRAS_DE_CORTE_E_ESCALA } from "../_shared/conhecimento-especialistas-ads.ts";
import {
  type AnuncioParaVinculo,
  type CriativoParaVinculo,
  decidirVinculos,
  slug as slugDoVinculo,
  textosDoCriativo,
  type VinculoDecidido,
} from "./vinculo.ts";
import { impressaoNoOrcamento, novoOrcamentoDasImpressoes, type OrcamentoDasImpressoes, PENDENTE } from "./vinculo-imagem.ts";
import { anunciosDaBiblioteca, type AnuncioDaBiblioteca, ESQUEMA_AGENTE_SENIOR, estrategiaEmMarkdown, normalizarEstrategia, tarefaDoAgenteSenior } from "./agente-senior.ts";
import { validarRetorno } from "./pacote-retorno.ts";
import {
  type AcoesDaConta,
  alvosComApelido,
  blocoDosAlvos,
  CacheCurto,
  CAMPOS_DO_ESTADO,
  conferenciaValida,
  criativosComApelido,
  escoposConcedidos,
  bloqueioDaGestaoNaConta,
  lerDebugDoToken,
  gestaoDosEscopos,
  marcarEnsaio,
  desfazerNaMeta,
  estadoLido,
  executarNaMeta,
  fotografar,
  foraDasContas,
  ORCAMENTO_MINIMO_BRL,
  TETO_DE_ORCAMENTO,
  grafoDaMeta,
  type GrafoMeta,
  type ItemDaAcaoNaConta,
  normalizarAcoesDaConta,
  permissaoDeGestao,
  planoDeTesteDaEstrategia,
  temReverso,
} from "./acoes-conta.ts";
import { ESQUEMA_KIT_RECEPCAO, itemDaAgendaDoKit, type KitDeRecepcao, normalizarKit, pedidoDoKit } from "./kit-recepcao.ts";
// Frente TR (27/09): agente sênior que faz o seguro sozinho, monta a campanha do plano e a rotina de monitoramento.
import { acaoSemRisco, alvosComNomeRepetido, arquivarMontagem, ativarMontagem, completarMontagem, itemDeMontagem, montarCampanhaNaMeta, type Montagem } from "./acoes-conta.ts";
import {
  avaliarItem,
  type FonteDoLimite,
  type Limites,
  limitesDoDono,
  limitesEfetivos,
  normalizarRegras,
  PADROES_DA_ROTINA,
  perguntasDaRegra,
  regraDasRespostas,
  regraEmTexto,
  regraQueBarra,
  regrasQueValem,
  retratoParaOAgente,
  type AlvoDaRegra,
} from "./rotina-trafego.ts";
// Frente AD (28/09): o Gerenciador ao vivo (árvore da Meta, entrega, links) e as ações da equipe por ele.
import {
  type AnuncioLido,
  anunciosDaMeta,
  arvoreCompacta,
  type CampanhaLida,
  campanhasDaMeta,
  centavosEmReais,
  type ConjuntoLido,
  conjuntosDaMeta,
  type ContaNoGerenciador,
  type HojeDoNo,
  hojeDaMeta,
  linkDaCobranca,
  dataCurtaDaMeta,
  dataDaMeta,
  linkDoGerenciador,
  listaCortada,
  marcasDasAcoes,
  type MetricasDoNo,
  montarArvore,
  type NoDoGerenciador,
  pedidoDaEquipeInvalido,
  resumoDaArvore,
  situacaoDaConta,
  aprendizadoDaMeta,
  escolherProjetoDoRelatorio,
  linksDoAnuncio,
  type ProjetoParaRelatorio,
  qualidadeDaMeta,
  videoDaMeta,
  agruparRegras,
  anuncioReservado,
  assinaturaDasRegras,
  type RegrasDeLeitura,
  semReservadas,
} from "./gerenciador.ts";
import { leituraGravadaRecente } from "./guarda-do-gerenciador.ts";
import { montarRelatorioDeAnuncios, type MetricasParaRelatorio } from "./relatorio-ads.ts";
import { type CandidatoDaOrdem, candidatosDaOrdem, citadosNaMensagem, decidirOrdem, type EscolhaDeAlvo, pareceOrdemDireta, perguntasDaOrdem, trechoParaBuscarNaMeta } from "./ordem-direta.ts";
import { configDaLinha, type DepsDaRodada, type LinhaDaRotina, type RegistroDaRotina, retratoDaContaAoVivo, rodarRotina } from "./rotina-rodada.ts";
import { CONHECIMENTO_TRAFEGO, referenciaDoNicho } from "../_shared/conhecimento-trafego.ts";
// 12/10/2026: memória da conta em 8 camadas (skill memoria-de-conta-ads); C01 calculada em código.
import {
  blocoDaMemoria,
  calcularFinancas,
  type CamadaMontada,
  type CamadasPreenchidas,
  custoAlvoDasFinancas,
  type Financas,
  montarCamadas,
  normalizarCamadas,
} from "./modulos/memoria-da-conta.ts";
// 12/10/2026: alertas da Conta ao vivo e auditoria da conta (checklist do claude-ads adaptado à Meta).
import { type Alerta, alertasDaConta } from "./modulos/alertas-da-conta.ts";
import { boletimMinimo, type FatosDoBoletim, PRINCIPAL_DO_BOLETIM_MINIMO } from "./modulos/boletim-minimo.ts";
import { type Controle, controlesDaConta, notaDaAuditoria } from "./modulos/auditoria-da-conta.ts";
// Frente AD4 (28/09): "otimizar" = régua em código + Jev, troca pelo acervo com Confirmar.
import {
  type AnuncioDaConta,
  candidatosDoAcervo,
  type CriativoDoAcervo,
  decidirOtimizacao,
  DIAS_DO_OTIMIZAR,
  fonteDoAlvoEmTexto,
  julgarConta,
  pareceOtimizar,
  perguntasDoOtimizar,
  reguaDaConta,
  textoDoOtimizar,
} from "./otimizar-conta.ts";
import { caminhoSeguro } from "../_shared/acoes-do-agente.ts";
import { TIPOS_DE_RESULTADO } from "../_shared/evolucao.ts";
import { createEditorialItem, createEditorialItemSchema, WriteError, type WriteCtx } from "../_shared/mcp-write-services.ts";
import { auditLog } from "../_shared/mcp-audit.ts";
// Frente AG (26/09): os agentes de conversa da Mesa Ads conhecem o painel inteiro.
import { blocoDoMapaDoPainel } from "../_shared/mapa-do-painel.ts";
import { gravarNoCerebro, resumoDoCerebro } from "../_shared/cerebro-nas-mesas.ts";
import {
  alertaDePolitica,
  anguloAprovado,
  anguloGenerico,
  aplicarConferenciaNoPacote,
  avisosDeTom,
  type CorteDoAngulo,
  numerosReais,
  ofertaDoContextoEmCodigo,
  ordemDeTeste,
  regraDeCorte,
  cortarNaPalavra,
  chaveDaPeca,
  type CriativoDoPacote,
  type Diaria,
  diagnosticar,
  direcaoDoResultado,
  ESTILOS_DE_TEXTO_PRINCIPAL,
  evidenciaDaImportacao,
  evidenciaDoAprendizado,
  extrairCopyDoRaw,
  idDoYoutube,
  imagensDoBehance,
  imagensDoReadme,
  ipv4Interno,
  ipv6Interno,
  lerMetaTags,
  maiorEvidencia,
  markdownDoPacote,
  type Metricas,
  motivosDoAngulo,
  normalizarPacoteCopy,
  notaDe0a10,
  origemDoLink,
  type PacoteCopy,
  pontuacaoDoAngulo,
  repoDoGithub,
  semTravessao,
  separarAngulos,
  serieDiaria,
  sinalDoAnuncio,
  somarMetricas,
  tendenciaDoAnuncio,
  textosDoPacote,
  tipoDoLink,
  urlPublicaSegura,
} from "./calculos.ts";
// Frente CR (27/09): criativo que converte (formatos, layout, estruturas de copy) e a ordem dos estilos pelo resultado real.
import { copyQueConverteParaOPrompt, formatoDoEstiloParaOPrompt, formatosParaOPlano, FRAMEWORKS_IDS } from "./modulos/conhecimento-criativo.ts";
import { direcaoCriativaParaImagem, rotasVisuaisParaOPrompt } from "../_shared/motor-criativo-campanha.ts";
// Frente ADM (01/10): os números da Meta certos e com o nome certo (Conta da Mesa Ads).
import {
  avisosDoNumero,
  CAMPOS_DO_TEMPO,
  CAMPOS_DOS_INSIGHTS,
  caminhoDosInsights,
  campanhasDoTotal,
  type Classificacao,
  classificacaoDosConjuntos,
  classificar,
  COLUNAS_DE_TODOS,
  contagensDaColeta,
  faixasDoTempo,
  type IdDaMetrica,
  type IdDoObjetivo,
  itemDaLinha,
  type ItemDaMetrica,
  linhasDaColeta,
  MAX_CAMPANHAS_NO_FILTRO,
  melhorHorario,
  METRICAS,
  NIVEIS,
  type NivelDaMetrica,
  objetivoDe,
  OBJETIVOS,
  paginaDosInsights,
  rotuloDaMetrica,
  somarNumeros,
  textoDaJanela,
  totaisPorObjetivo,
} from "./modulos/metricas-meta.ts";
// Frente CPY: o motor de copy da casa (limpeza, clichê de IA e promessa proibida).
import { conferirCopy, LIMIARES, limparCopy, marcasDeIa, perguntaDoCliche } from "../_shared/motor-de-copy.ts";
import {
  anuncioDaReferencia,
  anuncioDasDiarias,
  type AnuncioComEstilo,
  custoMedio,
  desempenhoPorEstilo,
  type EstiloRankeado,
  escolherMelhores,
  estiloConhecido,
  LETRAS_DO_TESTE,
  notaDaCopy,
  porqueDaCopy,
  porqueDoEstilo,
  rankearEstilos,
  rankingParaOPrompt,
  sinaisDaOferta,
  versoesDiferentes,
  versoesDoAngulo,
} from "./melhores-criativos.ts";
// Frente FS (29/09): leitura ou gravação que falha segue opcional, mas fica no log com o motivo.
// Frente SPP (30/09): o método da casa (superpoderes) no estrategista, no plano, na oferta e no sênior. Nunca no leitor.
import { comMetodosUsados, fecharComMetodo, type Momento, superpoderesPara } from "../_shared/superpoderes.ts";
// Base do agente (17/10/2026): as fichas de cada papel (ads.estatico, ads.gestor) vão no fim do sistema da geração. Nunca no leitor nem no Jev.
import { baseDoAgente } from "../_shared/base-do-agente.ts";

import { registrarFalha, registrarSeFalhar } from "../_shared/falha-registrada.ts";
// Frente AG3 (29/09): o tráfego aprende com o dono (Jev decide se é regra), obedece e devolve "Aprendi"/"Segui".
import { anexosDoAprendizado, blocoDasRegras, esquecerRegra, type RegraAtiva, regrasDoAgente, regrasSeguidas } from "../_shared/aprender-com-o-dono.ts";
import { aprenderNoServidor, guardarNoServidor } from "../_shared/aprender-no-servidor.ts";
import { PREFLIGHT_CACHE } from "../_shared/cors.ts";
// 02/10 (dono: "o conteúdo está genérico"): resposta direta com ângulos de venda e conferente anti-genérico
// (uma reescrita só), referência com Fidelidade lida na imagem, mundo real (pesquisa, logos reais, fontes)
// e o "muda todo o conteúdo" que troca no lugar, com Confirmar e Desfazer.
import {
  type AnguloDeVenda,
  ANGULOS_DE_VENDA_IDS,
  anguloDeVenda,
  angulosParaVariacoes,
  avisosDaVenda,
  blocoDeRespostaDireta,
  type ConferenciaDoAnuncio,
  type FatosDaOferta,
  fatosDaOferta,
  ganchosParaACopy,
  humanizarAnuncio,
  motivosDePolitica,
  type NichoDaCopy,
  ousadiaDoPedido,
  perguntasDeVenda,
  resumoDaConferencia,
  type VendaDaCopy,
} from "./modulos/copy-de-resposta.ts";
import {
  avisosDaFidelidade,
  blocoDaReplicacao,
  type FidelidadeAds,
  fidelidadeAds,
  ESQUEMA_TEXTO_DA_REFERENCIA,
  lerTextoDaReferencia,
  ROTULO_DA_FIDELIDADE_ADS,
  SISTEMA_DO_LEITOR_DE_TEXTO,
  type TextoLido,
  textoLidoDaFicha,
} from "./modulos/replicar-referencia.ts";
import {
  blocoDoMundoReal,
  entidadesReais,
  ESQUEMA_PESQUISA_REAL,
  type LogoReal,
  type MarcaReal,
  mundoRealParaGravar,
  pedeTutorial,
  type PesquisaReal,
  pesquisarFatosReais,
  precisaPesquisar,
  regraDosLogosParaArte,
  resolverLogosReais,
  SISTEMA_DA_PESQUISA,
} from "./modulos/mundo-real.ts";
import {
  cardsComTextoNovo,
  copyComProposta,
  copyConfirmada,
  copyDesfeita,
  pedeRefazerTudo,
  propostaDoLote,
  type ReescritaPendente,
  reescreverReprovadas,
  resumoDaProposta,
  type VariacaoBruta,
} from "./modulos/conteudo-do-estudio.ts";
// 22/10/2026: peças prontas de uma campanha da Mesa como criativos (sem IA, sem copiar arquivo).
import { blocoDaCampanhaDaMesa, criativoDaPeca, pecasDoCorpo } from "./campanha-da-mesa.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  ...PREFLIGHT_CACHE,
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATA = /^\d{4}-\d{2}-\d{2}$/;

// O banco aceita a tarefa 'ads' e o agente 'estrategista_ads' (migration
// 20260924015930_mesa_ads); os tipos do motor ainda não listam, daí o cast.
const TAREFA = "ads" as Tarefa;
const AGENTE = "estrategista_ads" as Agente;
const AGENTE_LEITOR = "leitor" as Agente;
const REF_PLANO = "ads_plano";
const REF_CRIATIVO = "ads_criativo";
const REF_REFERENCIA = "ads_referencia";
const REF_CLIENTE = "cliente";
/** Conversa da aba Oferta (agente_conversas.referencia_tipo não tem check; referencia_id = client_id). */
const REF_OFERTA = "ads_oferta";

/**
 * 17/10: o plano e as copies servem também ao anúncio em vídeo (o roteiro, o gancho e a fala nascem aqui; a
 * direção do vídeo na tela só monta o texto). Por isso leem a base do criativo estático e a do criativo em vídeo.
 */
async function basesDosCriativos(
  servico: SupabaseClient,
  e: Omit<Parameters<typeof baseDoAgente>[1], "agente" | "teto">,
): Promise<{ bloco: string; ids: string[] }> {
  const [estatico, video] = await Promise.all([
    baseDoAgente(servico, { ...e, agente: "ads.estatico", teto: 5_000 }),
    baseDoAgente(servico, { ...e, agente: "ads.video", teto: 2_500 }),
  ]);
  return {
    bloco: [estatico.bloco, video.bloco ? `PARA OS ANÚNCIOS EM VÍDEO (gancho, roteiro e fala):\n${video.bloco}` : ""].filter(Boolean).join("\n\n"),
    ids: [...estatico.ids, ...video.ids],
  };
}

export const FORMATOS: FormatoAds[] = ["feed_4x5", "quadrado_1x1", "stories_9x16", "carrossel"];
const ESTAGIOS = ["inconsciente", "problema", "solucao", "produto", "mais_consciente"] as const;
const TIPOS_PROVA = ["depoimento", "numero", "caso", "certificacao", "demonstracao"] as const;
const TIPOS_DESTINO = ["whatsapp", "pagina", "formulario", "direct", "ligacao"] as const;
/** Ids de OBJETIVOS_DE_CAMPANHA (contrato v2): o briefing guarda o objetivo por eles. */
const ACOES_OBJETIVO = ["vendas", "mensagens", "leads", "seguidores", "agendamento", "trafego", "reconhecimento"] as const;
const STATUS_OFERTA = ["rascunho", "escolhida", "arquivada"] as const;

/** Relógio da função (plano Pro: 400 s). Laços longos param antes de estourar. */
const LIMITE_FUNCAO_MS = 400_000;
/** Tempo que uma chamada de texto mais a conferência do Jev podem levar, com folga. */
const TEMPO_DE_UMA_RODADA_MS = 165_000;
/**
 * Sem rodada de reescrita (dono, 24/09/2026: "não é entrar em looping de correção, é entregar o trabalho
 * melhor e rápido"). O estrategista escreve ângulos a mais numa chamada só, o Jev pontua todos de uma vez
 * e saem os melhores na quantidade pedida (ANGULOS_EXTRAS).
 */
const MAX_RODADAS_QUALIDADE = 0;
/**
 * Tempo limite de cada chamada de texto da Mesa Ads. O padrão do motor (120 s)
 * cortava o plano de 6 ângulos no meio: a IA cobrava e o plano não saía.
 * A função responde com fôlego, então pode passar dos 150 s.
 */
const TIMEOUT_TEXTO_ADS_MS = 300_000;
/** Ângulos escritos além do pedido, para a conferência escolher os melhores. */
const ANGULOS_EXTRAS = 2;
/**
 * Frente CR: copies escritas além das variações de cada ângulo, na mesma
 * chamada, para o Jev escolher as melhores (corpo.extras de 0 a 2; padrão 2).
 */
const MAX_COPIES_A_MAIS = 2;
const MAX_IMAGENS_REFERENCIA = 12;
const DOWNLOADS_EM_PARALELO = 4;
const MAX_BYTES_PAGINA = 3 * 1024 * 1024;
const TIMEOUT_BUSCA_MS = 15_000;
const URL_ASSINADA_S = 3600;
/** Imagens de anúncio próprio baixadas por importação (o resto fica para a próxima). */
const MAX_IMAGENS_POR_IMPORTACAO = 40;
const ETAPAS_CARROSSEL = ["tensao", "explicacao", "demonstracao", "objecao", "proximo_passo"] as const;

const MAX_CRIATIVOS_POR_CHAMADA = 24;
const ANGULOS_EM_PARALELO = 3;
const MAX_ANEXOS = 6;
const MAX_BYTES_IMAGEM = 12 * 1024 * 1024;
/** Memória de agente: agente_memoria aceita 'estrategista_ads' desde a migration 20260924021731. */
const MEMORIA_ACEITA_ESTRATEGISTA_ADS = true;

// ------------------------------------------------------------------ tipos

/** inicioMs: quando a requisição começou (controle do relógio de 400 s). */
type Chamador = { userId: string; token: string; inicioMs: number };

/** Milissegundos que ainda restam à requisição. */
const restanteMs = (ch: Chamador) => LIMITE_FUNCAO_MS - (Date.now() - ch.inicioMs);

class ErroHttp extends Error {
  constructor(public status: number, public codigo: string, mensagem: string, public extra: Record<string, unknown> = {}) {
    super(mensagem);
  }
}

/** Notas de 0 a 10, todas "mais alto é melhor"; em risco_politica, 10 = sem risco. */
type NotasJev = {
  clareza: number | null;
  relevancia: number | null;
  prova: number | null;
  risco_politica: number | null;
  parada: number | null;
  diferenciacao: number | null;
  /** v3: quanto cumpre o tom pedido (só medido em sóbrio e agressivo). */
  tom?: number | null;
  alerta_politica: boolean;
};

type Angulo = {
  id: string;
  nome: string;
  situacao: string;
  mecanismo: string;
  tecnica: string;
  referencia_ids: string[];
  prova: string;
  gancho_visual: string;
  gancho_verbal: string;
  hipotese: string;
  metrica: string;
  janela_dias: number;
  formatos: FormatoAds[];
  variacoes: number;
  estagio_consciencia: string | null;
  /** Id de ESTILOS_VISUAIS (v2). */
  estilo_visual: string | null;
  /** Id de OBJETIVOS_DE_CAMPANHA (v2). */
  objetivo: string | null;
  jev: NotasJev | null;
  /** Laço de qualidade (v2): nota final 0 a 10, rodadas de reescrita, aprovação e motivos. */
  pontuacao: number | null;
  rodadas: number;
  aprovado: boolean;
  motivos: string[];
  reprovado?: boolean;
  /** v3: tom pedido, genérico pela nota do Jev, por que testar primeiro, ordem e corte (código). */
  tom?: TomDoCriativo | null;
  generico?: boolean;
  porque_testar_primeiro?: string;
  ordem_teste?: number | null;
  corte?: CorteDoAngulo | null;
  /** Frente CR: por que este estilo, em uma linha (dado real do cliente, da carteira ou padrão do nicho; código). */
  porque_do_estilo?: string;
  fonte_do_estilo?: string;
};

type Plano = {
  id: string;
  client_id: string;
  briefing_id: string | null;
  nome: string;
  status: string;
  angulos: Angulo[];
  estrutura: Record<string, unknown>;
  pedido: string | null;
  conversa_id: string | null;
  custo_usd: number | string;
};

type Briefing = {
  id: string;
  client_id: string;
  versao: number;
  oferta: Record<string, unknown>;
  publico: Record<string, unknown>;
  objecoes: unknown[];
  provas: unknown[];
  destino: Record<string, unknown>;
  objetivo: Record<string, unknown>;
  restricoes: string | null;
};

type Criativo = {
  id: string;
  client_id: string;
  plano_id: string | null;
  angulo_id: string | null;
  trabalho_id: string | null;
  nome: string | null;
  formato: FormatoAds;
  copy: Record<string, unknown>;
  status: string;
  ad_id: string | null;
  evidencia: string;
};

// ------------------------------------------------------------ utilidades

const texto = (v: unknown, max = 2000) => (typeof v === "string" ? semTravessao(v.trim()).slice(0, max) : "");
const textoOuNulo = (v: unknown, max = 2000) => texto(v, max) || null;
const numeroOuNulo = (v: unknown) => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) && n >= 0 ? n : null;
};
const doEnum = <T extends string>(v: unknown, lista: readonly T[]): T | null => (lista as readonly string[]).includes(String(v)) ? (v as T) : null;
const arred6 = (v: number) => Math.round(v * 1e6) / 1e6;

function hojeSaoPaulo(): string {
  return new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
}

function somarDias(data: string, n: number): string {
  const d = new Date(`${data}T12:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function mimeDaImagem(b: Uint8Array): string | null {
  if (b.length < 12) return null;
  if (b[0] === 0x89 && b[1] === 0x50) return "image/png";
  if (b[0] === 0xff && b[1] === 0xd8) return "image/jpeg";
  if (b[0] === 0x52 && b[1] === 0x49 && b[8] === 0x57 && b[9] === 0x45) return "image/webp";
  return null;
}

// ------------------------------------------------------------ esquemas JSON
// Saída estrita: todo campo obrigatório, sem campo extra; opcional vira null.

const S = (type: string | string[], extra: Record<string, unknown> = {}) => ({ type, ...extra });
const Snulo = (lista: readonly string[]) => ({ type: ["string", "null"], enum: [...lista, null] });
const obj = (props: Record<string, unknown>) => ({
  type: "object",
  properties: props,
  required: Object.keys(props),
  additionalProperties: false,
});
const lista = (items: unknown) => ({ type: "array", items });

const ESQUEMA_BRIEFING_CORPO = {
  oferta: obj({
    produto: S(["string", "null"]),
    promessa: S(["string", "null"]),
    condicao: S(["string", "null"]),
    preco_confirmado: S(["string", "null"]),
    garantia: S(["string", "null"]),
  }),
  publico: obj({
    quem: S(["string", "null"]),
    situacoes: lista(obj({ texto: S("string"), fonte: S("string") })),
    estagio_consciencia: Snulo(ESTAGIOS),
    motivacoes: lista(S("string")),
  }),
  objecoes: lista(obj({ texto: S("string"), resposta: S(["string", "null"]), fonte: S("string") })),
  provas: lista(obj({
    tipo: S("string", { enum: [...TIPOS_PROVA] }),
    texto: S("string"),
    fonte: S("string"),
    autorizado: S("boolean"),
    periodo: S(["string", "null"]),
  })),
  destino: obj({ tipo: Snulo(TIPOS_DESTINO), url: S(["string", "null"]), primeira_mensagem: S(["string", "null"]) }),
  objetivo: obj({
    acao: Snulo(ACOES_OBJETIVO),
    metrica_principal: S(["string", "null"]),
    custo_toleravel_brl: S(["number", "null"]),
    verba_diaria_brl: S(["number", "null"]),
  }),
  restricoes: S(["string", "null"]),
};

const ESQUEMA_SUGESTAO = {
  nome: "briefing_sugerido",
  schema: obj({
    ...ESQUEMA_BRIEFING_CORPO,
    lacunas: lista(S("string")),
    observacoes: S("string"),
  }),
};

const ESQUEMA_FICHA = {
  nome: "ficha_de_referencia",
  schema: obj({
    titulo: S(["string", "null"]),
    observado: S("string"),
    inferido: S("string"),
    tipo: Snulo(["anuncio", "organico", "portfolio", "demonstracao"]),
    plataforma: S(["string", "null"]),
    formato: S(["string", "null"]),
    situacao: S(["string", "null"]),
    motivacao: S(["string", "null"]),
    estagio: Snulo(ESTAGIOS),
    gancho_visual: S(["string", "null"]),
    gancho_verbal: S(["string", "null"]),
    texto_apoio: S(["string", "null"]),
    argumento: S(["string", "null"]),
    prova: S(["string", "null"]),
    limite_da_prova: S(["string", "null"]),
    objecao: S(["string", "null"]),
    cta: S(["string", "null"]),
    destino: S(["string", "null"]),
    mecanismo: S("string"),
    o_que_transportar: S(["string", "null"]),
    o_que_substituir: S(["string", "null"]),
    limites: S("string"),
    metricas_visiveis: S(["string", "null"]),
    tags: lista(S("string")),
    // Frente CR: o estilo visual lido liga o anúncio próprio (com métrica real) à ordem dos estilos.
    estilo_visual: Snulo(ESTILOS_VISUAIS_IDS),
  }),
};

const ESQUEMA_ANGULO = obj({
  id: S("string"),
  nome: S("string"),
  situacao: S("string"),
  mecanismo: S("string"),
  tecnica: S("string"),
  referencia_ids: lista(S("string")),
  prova: S("string"),
  gancho_visual: S("string"),
  gancho_verbal: S("string"),
  hipotese: S("string"),
  metrica: S("string"),
  janela_dias: S("integer"),
  formatos: lista(S("string", { enum: [...FORMATOS] })),
  variacoes: S("integer"),
  estagio_consciencia: Snulo(ESTAGIOS),
  estilo_visual: Snulo(ESTILOS_VISUAIS_IDS),
  objetivo: Snulo(ACOES_OBJETIVO),
  porque_testar_primeiro: S("string"),
});

const ESQUEMA_ESTRUTURA = obj({
  conjuntos: lista(obj({ nome: S("string"), angulo_ids: lista(S("string")), verba_diaria_brl: S(["number", "null"]), observacao: S("string") })),
  verba_diaria_total_brl: S(["number", "null"]),
  janela_dias: S("integer"),
  observacoes: S("string"),
});

const ESQUEMA_PLANO = {
  nome: "plano_de_teste",
  schema: obj({
    nome: S("string"),
    resumo: S("string"),
    angulos: lista(ESQUEMA_ANGULO),
    estrutura: ESQUEMA_ESTRUTURA,
    lacunas: lista(S("string")),
  }),
};

const ESQUEMA_CONVERSA_PLANO = {
  nome: "ajuste_do_plano",
  schema: obj({
    resposta: S("string"),
    nome: S(["string", "null"]),
    angulos: { type: ["array", "null"], items: ESQUEMA_ANGULO },
    estrutura: { ...ESQUEMA_ESTRUTURA, type: ["object", "null"] },
    // Frente AG3: apelidos das regras do dono que pesaram (r1, r2...); vazio sem regra.
    regras_seguidas: lista(S("string")),
  }),
};

const ESQUEMA_COPY_CAMPOS = {
  texto_principal: S("string"),
  texto_principal_longo: S("string"),
  titulo: S("string"),
  descricao: S(["string", "null"]),
  cta_meta: S("string", { enum: [...CTAS_META] }),
};

const ESQUEMA_COPIES = {
  nome: "copies_do_angulo",
  schema: obj({
    variacoes: lista(obj({
      variacao: S("integer"),
      // Frente CR: a estrutura de copy da variação (cada variação usa uma diferente).
      framework: S("string", { enum: [...FRAMEWORKS_IDS] }),
      ...ESQUEMA_COPY_CAMPOS,
      // 02/10: o ângulo de venda da variação (dor, desejo, prova, objeção, urgência), com rótulo na tela.
      angulo_de_venda: S("string", { enum: [...ANGULOS_DE_VENDA_IDS] }),
      headline_arte: S("string"),
      apoio_arte: S(["string", "null"]),
      cta_arte: S("string"),
      gancho_visual: S("string"),
      estilo_visual: Snulo(ESTILOS_VISUAIS_IDS),
      carrossel: {
        type: ["array", "null"],
        items: obj({ etapa: S("string", { enum: [...ETAPAS_CARROSSEL] }), texto_exato: S("string"), ilustracao: S("string") }),
      },
    })),
  }),
};

const ESQUEMA_VARIAR = {
  nome: "variacoes_de_copy",
  schema: obj({ variacoes: lista(obj({ ...ESQUEMA_COPY_CAMPOS, framework: S("string", { enum: [...FRAMEWORKS_IDS] }), angulo_de_venda: S("string", { enum: [...ANGULOS_DE_VENDA_IDS] }), o_que_mudou: S("string") })) }),
};

const ESQUEMA_APRENDIZADO = { nome: "aprendizado", schema: obj({ texto: S("string") }) };

// ---- v2

const OFERTA_CAMPOS = {
  nome: S("string"),
  para_quem: S("string"),
  promessa: S("string"),
  mecanismo: S("string"),
  entregaveis: lista(S("string")),
  bonus: lista(S("string")),
  garantia: S(["string", "null"]),
  urgencia_real: S(["string", "null"]),
  ancoragem: S(["string", "null"]),
  cta: S("string"),
  provas_necessarias: lista(S("string")),
  riscos: lista(S("string")),
};

const ESQUEMA_IDEIA = obj({
  titulo: S("string"),
  gancho_verbal: S("string"),
  gancho_visual: S("string"),
  estilo_visual: S("string", { enum: [...ESTILOS_VISUAIS_IDS] }),
  formato: S("string", { enum: [...FORMATOS] }),
});

const ESQUEMA_OFERTA_CONVERSA = {
  nome: "conversa_de_oferta",
  schema: obj({
    resposta: S("string"),
    ofertas: lista(obj(OFERTA_CAMPOS)),
    briefing_sugerido: { ...obj(ESQUEMA_BRIEFING_CORPO), type: ["object", "null"] },
    ideias: lista(ESQUEMA_IDEIA),
    regras_seguidas: lista(S("string")),
  }),
};

const ESQUEMA_OFERTAS_REESCRITAS = {
  nome: "ofertas_reescritas",
  schema: obj({ ofertas: lista(obj({ indice: S("integer"), ...OFERTA_CAMPOS })) }),
};

const ESQUEMA_ANGULOS_REESCRITOS = { nome: "angulos_reescritos", schema: obj({ angulos: lista(ESQUEMA_ANGULO) }) };

const ESQUEMA_ANALISE_CONTA = {
  nome: "analise_da_conta",
  schema: obj({
    resumo: S("string"),
    escalar: lista(obj({ ad_id: S("string"), porque: S("string") })),
    pausar: lista(obj({ ad_id: S("string"), porque: S("string") })),
    renovar: lista(obj({ ad_id: S("string"), porque: S("string"), sugestao: S("string") })),
    copy: lista(obj({ achado: S("string"), recomendacao: S("string") })),
    proximos_testes: lista(obj({ titulo: S("string"), hipotese: S("string"), estilo_visual: Snulo(ESTILOS_VISUAIS_IDS), objetivo: Snulo(ACOES_OBJETIVO) })),
  }),
};

const esquemaPadroesDoNicho = () => ({
  nome: "padroes_do_nicho",
  schema: obj({
    padroes: lista(obj({
      titulo: S("string"),
      estilo_visual: S("string", { enum: [...ESTILOS_VISUAIS_IDS] }),
      formato: S("string", { enum: [...FORMATOS] }),
      situacao: S("string"),
      motivacao: S("string"),
      mecanismo: S("string"),
      gancho_visual: S("string"),
      gancho_verbal: S("string"),
      texto_apoio: S(["string", "null"]),
      argumento: S("string"),
      prova_sugerida: S(["string", "null"]),
      cta: S("string", { enum: [...CTAS_META] }),
      o_que_transportar: S("string"),
      o_que_substituir: S("string"),
      limites: S("string"),
      riscos_de_politica: S("string"),
      tags: lista(S("string")),
    })),
  }),
});

const ESQUEMA_PACOTE = {
  nome: "pacote_de_copy",
  schema: obj({
    textos_principais: lista(obj({ estilo: S("string", { enum: [...ESTILOS_DE_TEXTO_PRINCIPAL] }), texto: S("string") })),
    titulos: lista(S("string")),
    descricoes: lista(S("string")),
    ctas: lista(obj({ cta: S("string", { enum: [...CTAS_META] }), porque: S("string") })),
    ganchos: lista(S("string")),
    gestor: obj({
      objetivo_meta: S("string"),
      evento_otimizacao: S("string"),
      publico_sugerido: S("string"),
      conjuntos: lista(S("string")),
      utm: S("string"),
      regras_de_corte: lista(S("string")),
      regras_de_escala: lista(S("string")),
      verba: S(["string", "null"]),
    }),
  }),
};

const ESQUEMA_TEXTOS_REESCRITOS = {
  nome: "textos_reescritos",
  schema: obj({ textos: lista(obj({ chave: S("string"), texto: S("string") })) }),
};

// ------------------------------------------------------------ banco e acesso

function clienteServico(): SupabaseClient {
  return createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** Cliente do banco com o JWT de quem chamou: can_access_client lê auth.uid(). */
function clienteDoChamador(token: string): SupabaseClient {
  return createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

async function identificar(req: Request, servico: SupabaseClient, inicioMs = Date.now()): Promise<Chamador> {
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!token) throw new ErroHttp(401, "sessao_expirada", "Sessão expirada. Entre de novo no painel.");
  const { data: user } = await servico.auth.getUser(token);
  const userId = user?.user?.id;
  if (!userId) throw new ErroHttp(401, "sessao_expirada", "Sessão expirada. Entre de novo no painel.");
  const { data: staff, error } = await servico.rpc("is_staff", { _user_id: userId });
  if (error) throw new ErroHttp(503, "autorizacao_indisponivel", "Não foi possível conferir a permissão agora.");
  if (staff !== true) throw new ErroHttp(403, "somente_equipe", "Somente a equipe usa a Mesa Ads.");
  return { userId, token, inicioMs };
}

/** Equipe com acesso ao cliente, conferido no banco com o JWT de quem chamou. */
async function exigirAcessoAoCliente(chamador: Chamador, clientId: string) {
  if (!UUID.test(clientId)) throw new ErroHttp(400, "client_id_invalido", "client_id precisa ser um UUID.");
  const { data, error } = await clienteDoChamador(chamador.token).rpc("can_access_client", { _client_id: clientId });
  if (error) throw new ErroHttp(503, "autorizacao_indisponivel", "Não foi possível conferir o acesso ao cliente agora.");
  if (data !== true) throw new ErroHttp(403, "sem_acesso_ao_cliente", "Você não tem acesso a este cliente.");
}

async function carregarPlano(servico: SupabaseClient, id: unknown): Promise<Plano> {
  const pid = String(id ?? "");
  if (!UUID.test(pid)) throw new ErroHttp(400, "plano_id_invalido", "plano_id precisa ser um UUID.");
  const { data, error } = await servico.from("ads_planos").select("*").eq("id", pid).maybeSingle();
  if (error) throw new ErroHttp(503, "plano_indisponivel", "Não foi possível ler o plano.");
  if (!data) throw new ErroHttp(404, "plano_inexistente", "Plano não encontrado.");
  const p = data as Plano;
  p.angulos = Array.isArray(p.angulos) ? p.angulos : [];
  p.estrutura = (p.estrutura ?? {}) as Record<string, unknown>;
  return p;
}

async function carregarCriativo(servico: SupabaseClient, id: unknown): Promise<Criativo> {
  const cid = String(id ?? "");
  if (!UUID.test(cid)) throw new ErroHttp(400, "criativo_id_invalido", "criativo_id precisa ser um UUID.");
  const { data, error } = await servico.from("ads_criativos").select("*").eq("id", cid).maybeSingle();
  if (error) throw new ErroHttp(503, "criativo_indisponivel", "Não foi possível ler o criativo.");
  if (!data) throw new ErroHttp(404, "criativo_inexistente", "Criativo não encontrado.");
  const c = data as Criativo;
  c.copy = (c.copy ?? {}) as Record<string, unknown>;
  return c;
}

/** Briefing pelo id (do mesmo cliente) ou o atual. */
async function carregarBriefing(servico: SupabaseClient, clientId: string, id?: unknown): Promise<Briefing | null> {
  let q = servico.from("ads_briefings").select("*").eq("client_id", clientId);
  if (id != null && id !== "") {
    if (!UUID.test(String(id))) throw new ErroHttp(400, "briefing_id_invalido", "briefing_id precisa ser um UUID.");
    q = q.eq("id", String(id));
  } else {
    q = q.eq("atual", true);
  }
  const { data, error } = await q.order("versao", { ascending: false }).limit(1);
  if (error) throw new ErroHttp(503, "briefing_indisponivel", "Não foi possível ler o briefing.");
  const b = ((data as Briefing[] | null) ?? [])[0] ?? null;
  if (!b && id != null && id !== "") throw new ErroHttp(404, "briefing_inexistente", "Briefing não encontrado para este cliente.");
  return b;
}

async function salvarPlano(servico: SupabaseClient, p: Plano, campos: Record<string, unknown>): Promise<Plano> {
  const { data, error } = await servico.from("ads_planos").update(campos).eq("id", p.id).eq("client_id", p.client_id).select("*").single();
  if (error || !data) throw new ErroHttp(503, "plano_nao_salvo", "Não foi possível salvar o plano.");
  return data as Plano;
}

/** Soma custo no plano com trava otimista (duas chamadas ao mesmo tempo não se perdem). */
async function somarCustoDoPlano(servico: SupabaseClient, id: string | null, clientId: string, valor: number): Promise<number | null> {
  if (!id || !(valor > 0)) return null;
  for (let tentativa = 0; tentativa < 6; tentativa++) {
    const { data } = await servico.from("ads_planos").select("custo_usd").eq("id", id).eq("client_id", clientId).maybeSingle();
    if (!data) return null;
    const bruto = (data as { custo_usd: number | string }).custo_usd;
    const novo = arred6((Number(bruto) || 0) + valor);
    const { data: feito } = await servico.from("ads_planos").update({ custo_usd: novo })
      .eq("id", id).eq("client_id", clientId).eq("custo_usd", bruto).select("id").maybeSingle();
    if (feito) return novo;
  }
  console.error("[mesa-ads] custo do plano nao somado", { plano_id: id, valor });
  return null;
}

async function abrirConversa(servico: SupabaseClient, clientId: string, planoId: string, userId: string): Promise<string> {
  const { data, error } = await servico
    .from("agente_conversas")
    .insert({ client_id: clientId, agente: AGENTE, referencia_tipo: REF_PLANO, referencia_id: planoId, criado_por: userId })
    .select("id")
    .single();
  if (error || !data) throw new ErroHttp(503, "conversa_nao_criada", "Não foi possível abrir a conversa do estrategista de ads.");
  return (data as { id: string }).id;
}

async function registrarMensagens(
  servico: SupabaseClient,
  conversaId: string,
  clientId: string,
  msgs: Array<{ papel: "usuario" | "agente" | "sistema"; conteudo: string; uso_id?: string | null; anexos?: unknown[]; id?: string }>,
) {
  const base = Date.now();
  const linhas = msgs
    .filter((m) => m.conteudo.trim())
    .map((m, i) => ({
      // Frente TR: id escolhido antes (as ações feitas sozinhas apontam para a mensagem).
      // Frente AG3: sempre com id (lote com e sem id mandaria id nulo e o insert inteiro cairia).
      id: m.id || crypto.randomUUID(),
      conversa_id: conversaId,
      client_id: clientId,
      // criado_em crescente: a ordem da conversa não depende do relógio do banco.
      criado_em: new Date(base + i).toISOString(),
      papel: m.papel,
      conteudo: m.conteudo.slice(0, 20000),
      anexos: m.anexos ?? [],
      uso_id: m.uso_id || null,
    }));
  if (!linhas.length) return true;
  const { error } = await servico.from("agente_mensagens").insert(linhas);
  if (!error) return true;
  console.error("[mesa-ads] mensagens nao gravadas", { conversa_id: conversaId, code: error.code, erro: error.message });
  // Frente AG3: a resposta do agente não some por causa de um anexo que o banco recusou: grava de novo
  // sem os anexos (o texto fica na conversa) e o chamador sabe que o cartão não foi guardado.
  const semAnexos = linhas.map((l) => ({ ...l, anexos: [] }));
  const { error: e2 } = await servico.from("agente_mensagens").insert(semAnexos);
  if (e2) console.error("[mesa-ads] mensagens nao gravadas nem sem anexos", { conversa_id: conversaId, code: e2.code, erro: e2.message });
  return false;
}

/** Regras que o dono ensinou ao tráfego (e as gerais do cliente). Falha vira lista vazia. */
function regrasDoTrafego(servico: SupabaseClient, clientId: string): Promise<RegraAtiva[]> {
  return regrasDoAgente(servico as never, { agente: "trafego", clientId }).catch((e) => (registrarFalha("mesa-ads: regras do dono não lidas", e), []));
}

/**
 * esquecer_regra { client_id, regra_id } / guardar_regra { client_id, regra: { texto, categoria } }:
 * o "Esquecer" e o "Guardar como regra" da linha "Aprendi" (frente AG3).
 */
async function esquecerRegraDoTrafego(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const clientId = String(corpo.client_id ?? "");
  await exigirAcessoAoCliente(chamador, clientId);
  const r = await esquecerRegra(servico as never, { id: String(corpo.regra_id ?? ""), donosPermitidos: [clientId] });
  if (!r.ok) throw new ErroHttp(400, "esquecer_falhou", r.motivo || "Não foi possível esquecer agora.");
  return json({ ok: true, custo_usd: 0 });
}

async function guardarRegraDoTrafego(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const clientId = String(corpo.client_id ?? "");
  await exigirAcessoAoCliente(chamador, clientId);
  const g = (corpo.regra && typeof corpo.regra === "object" ? corpo.regra : {}) as Record<string, unknown>;
  try {
    const aprendido = await guardarNoServidor(servico as never, { texto: String(g.texto ?? ""), categoria: g.categoria === "preferencia" ? "preferencia" : "evitar", escopo: "cliente", agente: "trafego", clientId, donoId: chamador.userId });
    return json({ aprendido, custo_usd: 0 });
  } catch (e) {
    throw new ErroHttp(400, "guardar_falhou", e instanceof Error ? e.message : "Não foi possível guardar a regra agora.");
  }
}

/** Campanhas recentes da conta em qualquer status (pausada sem gasto também é alvo de ordem). Só leitura. */
async function campanhasRecentesDaConta(servico: SupabaseClient, clientId: string) {
  const { data } = await servico.from("ads_campaigns").select("campaign_id, name, effective_status, daily_budget").eq("client_id", clientId)
    .not("effective_status", "in", "(DELETED,ARCHIVED)").order("updated_at", { ascending: false }).limit(30);
  return ((data as { campaign_id: string; name: string | null; effective_status: string | null; daily_budget: number | string | null }[] | null) ?? [])
    .map((c) => ({ campaign_id: String(c.campaign_id), nome: c.name, status: c.effective_status, orcamento_diario: c.daily_budget != null && Number(c.daily_budget) > 0 ? Number(c.daily_budget) : null }));
}

/** Imagens anexadas (bucket mesa, só caminho do próprio cliente). */
async function baixarAnexos(servico: SupabaseClient, clientId: string, bruto: unknown): Promise<{ imagens: ImagemEntrada[]; caminhos: string[] }> {
  const caminhos = (Array.isArray(bruto) ? bruto : [])
    .map((c) => String(c ?? ""))
    .filter((c) => c.startsWith(`${clientId}/`) && c.indexOf("..") < 0)
    .slice(0, MAX_ANEXOS);
  const imagens: ImagemEntrada[] = [];
  const validos: string[] = [];
  for (const c of caminhos) {
    const { data, error } = await servico.storage.from("mesa").download(c);
    if (error || !data) continue;
    const bytes = new Uint8Array(await data.arrayBuffer());
    const mime = mimeDaImagem(bytes);
    if (!mime || bytes.byteLength > MAX_BYTES_IMAGEM) continue;
    imagens.push({ bytes, mime, nome: `anexo-${imagens.length + 1}.${mime.split("/")[1]}` });
    validos.push(c);
  }
  return { imagens, caminhos: validos };
}

// ------------------------------------------------------------ métricas de ads

const COLUNAS_DIARIA = "ad_id, campaign_id, day, spend, impressions, reach, clicks, link_clicks, frequency, actions";

/** Linhas diárias do cliente (paginadas), opcionalmente por anúncio e período. */
async function lerDiarias(
  servico: SupabaseClient,
  clientId: string,
  opcoes: { adIds?: string[]; desde?: string | null; ate?: string | null } = {},
): Promise<Diaria[]> {
  const filtrarNoCodigo = !!opcoes.adIds && opcoes.adIds.length > 100;
  if (opcoes.adIds && opcoes.adIds.length === 0) return [];
  const saida: Diaria[] = [];
  for (let pagina = 0; pagina < 30; pagina++) {
    let q = servico.from("ads_creative_daily_leitura").select(COLUNAS_DIARIA).eq("client_id", clientId);
    if (opcoes.adIds && !filtrarNoCodigo) q = q.in("ad_id", opcoes.adIds);
    if (opcoes.desde) q = q.gte("day", opcoes.desde);
    if (opcoes.ate) q = q.lte("day", opcoes.ate);
    const { data, error } = await q.order("day").order("ad_id").range(pagina * 1000, pagina * 1000 + 999);
    if (error) throw new ErroHttp(503, "metricas_indisponiveis", "Não foi possível ler as métricas dos anúncios.");
    const linhas = (data as Diaria[] | null) ?? [];
    saida.push(...linhas);
    if (linhas.length < 1000) break;
  }
  if (!filtrarNoCodigo) return saida;
  const ids = new Set(opcoes.adIds);
  return saida.filter((l) => ids.has(l.ad_id));
}

function porAnuncio(linhas: Diaria[]): Map<string, Diaria[]> {
  const mapa = new Map<string, Diaria[]>();
  for (const l of linhas) {
    const lista = mapa.get(l.ad_id) ?? [];
    lista.push(l);
    mapa.set(l.ad_id, lista);
  }
  return mapa;
}

type AnuncioMeta = {
  ad_id: string;
  ad_name: string | null;
  titulo: string | null;
  corpo: string | null;
  destino: string | null;
  effective_status: string | null;
  image_url: string | null;
  thumbnail_url: string | null;
  video_id: string | null;
  campaign_id: string | null;
  updated_at: string | null;
  /** Anúncio como a Meta devolveu (creative.object_story_spec): copy, CTA e destino. */
  raw: Record<string, unknown> | null;
};

/** comRaw: traz o anúncio inteiro da Meta (copy, CTA, destino); pesado, só quando a ação precisa. */
async function lerAnunciosDoCliente(servico: SupabaseClient, clientId: string, comRaw = false): Promise<AnuncioMeta[]> {
  const { data, error } = await servico
    .from("ads_creatives_leitura")
    .select(`ad_id, ad_name, titulo, corpo, destino, effective_status, image_url, thumbnail_url, video_id, campaign_id, updated_at${comRaw ? ", raw" : ""}`)
    .eq("client_id", clientId)
    .order("updated_at", { ascending: false })
    .limit(500);
  if (error) throw new ErroHttp(503, "anuncios_indisponiveis", "Não foi possível ler os anúncios do cliente.");
  const vistos = new Set<string>();
  return ((data as unknown as AnuncioMeta[] | null) ?? []).map((a) => ({ ...a, raw: a.raw ?? null })).filter((a) => a.ad_id && !vistos.has(a.ad_id) && vistos.add(a.ad_id));
}

// ------------------------------------------------------------ contexto real

type ContextoAds = {
  cliente: string;
  marca: Awaited<ReturnType<typeof lerMarcaParaDirecao>>;
  dados: Record<string, unknown>;
  /** v3: números da conta nos últimos 90 dias (código), para a regra de corte. */
  conta: { gasto: number; resultados: number; custo_por_resultado: number | null; anuncios_com_entrega: number };
  /** v3: o que a Mesa principal sabe do cliente, lido para a oferta do contexto. */
  consolidado: Awaited<ReturnType<typeof lerContextoConsolidado>>;
  campanhas: CampanhaDoMes[];
  brief: Record<string, unknown> | null;
};

type CampanhaDoMes = { nome: string; objetivo: string | null; conceito: string | null; periodo_inicio: string | null; periodo_fim: string | null; status: string };

/** Respostas do brief do cliente (formulário), sem campo vazio e com texto curto. */
function resumoDoBrief(bruto: unknown, limite = 5000): Record<string, unknown> | null {
  if (!bruto || typeof bruto !== "object" || Array.isArray(bruto)) return null;
  const saida: Record<string, unknown> = {};
  let usado = 0;
  for (const [k, v] of Object.entries(bruto as Record<string, unknown>)) {
    if (v == null || v === "" || (Array.isArray(v) && !v.length)) continue;
    const t = typeof v === "string" ? v.trim() : JSON.stringify(v);
    if (!t) continue;
    const corte = t.slice(0, Math.max(0, Math.min(800, limite - usado)));
    if (!corte) break;
    saida[k] = corte;
    usado += corte.length + k.length;
  }
  return Object.keys(saida).length ? saida : null;
}

/**
 * Contexto do estrategista de ads só com dado real: kit, contexto consolidado,
 * dossiê atual, métricas de ads dos últimos 90 dias, aprendizados registrados
 * e memória. O que não existe vai vazio ou null, nunca preenchido.
 */
async function montarContextoAds(
  servico: SupabaseClient,
  clientId: string,
  marcaDoPedidoP: MarcaDoCliente | null | Promise<MarcaDoCliente | null> = null,
): Promise<ContextoAds> {
  // Marca por projeto (Acerbi e CME, _shared/marca.ts): kit e contexto da marca escolhida; sem marca, o do cliente.
  const marcaEscolhida = await marcaDoPedidoP;
  const hoje = hojeSaoPaulo();
  const desde = somarDias(hoje, -90);
  const inicioDoMes = `${hoje.slice(0, 7)}-01`;
  const fimDoMes = somarDias(`${somarDias(`${hoje.slice(0, 7)}-28`, 5).slice(0, 7)}-01`, -1);
  // Cérebro do cliente (Frente H): ads, conta e copy, sem repetir e com teto; lido junto com o resto.
  const cerebroP = resumoDoCerebro(servico, clientId, ["ads", "conta", "copy"], { limite: 2000 });
  // Frente MC (29/09): outra marca (CME) lê o dossiê, as campanhas e os documentos só dela.
  const outraMarca = marcaEscolhida && !marcaEscolhida.principal ? marcaEscolhida : null;
  const marcasDasAds = marcaEscolhida ? await marcasDoCliente(servico, clientId) : [];
  const doProjetoDaMarca = marcaEscolhida ? (p: string | null) => projetoDaMarcaAberta(p, marcaEscolhida, marcasDasAds) : null;
  // Frente SYNC: o que faltava do contexto completo da marca (estratégia aprovada com tom e tagline, decisões do conselho e o Instagram da marca).
  const completoP = contextoCompletoParaPrompt(servico, clientId, marcaEscolhida, { area: "ads", partes: ["estrategia", "decisoes", "instagram"], semTitulo: true, teto: 3500 })
    .then((c) => c.bloco || null, (e) => (registrarFalha("mesa-ads: contexto completo não lido", e), null));
  const [marca, consolidado, dossie, anuncios, diarias, aprendizados, memoria, campanhasQ, briefQ, documentos] = await Promise.all([
    lerMarcaParaDirecaoDaMarca(servico, clientId, marcaEscolhida),
    lerContextoConsolidado(servico, clientId).then((c) => contextoComMarca(c, marcaEscolhida)),
    outraMarca
      ? servico.from("client_dossiers").select("content, summary, version, effective_at")
        .eq("client_id", clientId).eq("is_current", true).eq("project_id", outraMarca.project_id ?? "00000000-0000-0000-0000-000000000000")
        .order("effective_at", { ascending: false }).limit(1)
      : servico.from("client_dossiers").select("content, summary, version, effective_at")
        .eq("client_id", clientId).eq("dossier_type", "contexto").eq("is_current", true)
        .order("effective_at", { ascending: false }).limit(1),
    lerAnunciosDoCliente(servico, clientId),
    lerDiarias(servico, clientId, { desde }),
    servico.from("ads_aprendizados").select("texto, evidencia, periodo_inicio, periodo_fim, criado_em")
      .eq("client_id", clientId).order("criado_em", { ascending: false }).limit(20),
    servico.from("agente_memoria").select("tipo, texto").eq("client_id", clientId).eq("agente", AGENTE).eq("ativa", true)
      .order("criado_em", { ascending: false }).limit(40),
    // Campanhas do mês da Mesa principal (as que valem neste mês ou sem período).
    // 16/11/2026: arquivadas ficam fora, no banco e antes do limite (sem a coluna ainda: refaz sem o filtro).
    lerComFiltroDoArquivo<CampanhaDoMes & { identidade?: unknown }>((filtrar) =>
      filtrar(servico.from("mesa_campanhas").select("nome, objetivo, conceito, periodo_inicio, periodo_fim, status, identidade")
        .eq("client_id", clientId).neq("status", "encerrada")).order("criado_em", { ascending: false }).limit(24))
      .then((r) => ({ data: r.linhas, error: null }), (e) => (registrarFalha("mesa-ads: leitura das campanhas da Mesa falhou", e), { data: null, error: e })),
    // Brief respondido pelo cliente (formulário): produtos, preços e diferenciais costumam estar aqui.
    // Frente SYNC: com a marca de cada briefing (a CME não lê o da Acerbi; filtro logo abaixo).
    servico.from("briefings").select("responses, submitted, created_at, marca_id").eq("client_id", clientId)
      .order("created_at", { ascending: false }).limit(6),
    lerDocumentosDeMarca(servico, clientId, 6000, doProjetoDaMarca).catch((e) => (registrarFalha("mesa-ads: lerDocumentosDeMarca falhou", e), [])),
  ]);
  const campanhas = ((campanhasQ.data as (CampanhaDoMes & { identidade?: unknown })[] | null) ?? [])
    .filter((c) => campanhaDaMarca(c.identidade, marcaEscolhida))
    .map(({ identidade: _identidade, ...c }) => c as CampanhaDoMes)
    .filter((c) => (!c.periodo_fim || c.periodo_fim >= inicioDoMes) && (!c.periodo_inicio || c.periodo_inicio <= fimDoMes))
    .slice(0, 8)
    .map((c) => ({ ...c, conceito: c.conceito ? String(c.conceito).slice(0, 600) : null }));
  const briefs = ((briefQ.data as { responses: unknown; submitted: boolean | null; created_at: string; marca_id?: string | null }[] | null) ?? [])
    .filter((b) => linhaDaMarca(b.marca_id ?? null, marcaEscolhida));
  const briefLinha = briefs.find((b) => b.submitted) ?? briefs[0] ?? null;
  const brief = briefLinha ? resumoDoBrief(briefLinha.responses) : null;
  const totalConta = somarMetricas(diarias);
  const d = ((dossie.data as { content: string; summary: string | null; version: number; effective_at: string }[] | null) ?? [])[0];
  const mapa = porAnuncio(diarias);
  const resumoAnuncios = anuncios
    .map((a) => ({ a, m: somarMetricas(mapa.get(a.ad_id) ?? []) }))
    .filter((x) => x.m.impressoes > 0)
    .sort((x, y) => y.m.gasto - x.m.gasto)
    .slice(0, 15)
    .map(({ a, m }) => ({
      ad_id: a.ad_id,
      nome: a.ad_name,
      titulo: a.titulo,
      texto: a.corpo ? a.corpo.slice(0, 300) : null,
      destino: a.destino,
      status: a.effective_status,
      gasto: m.gasto,
      impressoes: m.impressoes,
      ctr_saida_pct: m.ctr_saida_pct,
      cpm: m.cpm,
      resultados: m.resultados_por_tipo,
      custo_por_resultado: m.custo_por_resultado,
      frequencia_media: m.frequencia_media,
    }));
  return {
    cliente: marca.nomeCliente,
    marca,
    dados: {
      cliente: marca.nomeCliente,
      contexto_consolidado: consolidado,
      kit_de_marca: { estilo: marca.estilo, regras: marca.regras, tom_de_voz: marca.tomDeVoz },
      // AB2: dossiê grande fica com o começo curto e o FIM (seções mais recentes), nunca só o começo.
      dossie_atual: d ? `Versão ${d.version} (${String(d.effective_at).slice(0, 10)}):\n${(d.summary ? `${d.summary}\n` : "") + recortarDossie(String(d.content ?? ""), 12000)}` : null,
      anuncios_ultimos_90_dias: { total_lidos: anuncios.length, com_entrega: resumoAnuncios },
      aprendizados_registrados: aprendizados.data ?? [],
      // O resumo do cérebro substitui a lista crua da memória; ela só volta se o cérebro não responder.
      ...(await cerebroP.then((c) => (c.falhou ? { memoria_do_estrategista_ads: memoria.data ?? [] } : { cerebro_do_cliente: c.texto || null }))),
      campanhas_do_mes: campanhas,
      brief_do_cliente: brief,
      estrategia_e_decisoes_da_marca: await completoP,
      documentos_do_cliente: (documentos as { nome: string; texto: string }[]).map((x) => ({ nome: x.nome, texto: x.texto })),
      conta_ultimos_90_dias: {
        gasto: totalConta.gasto,
        resultados: totalConta.resultados,
        custo_por_resultado: totalConta.custo_por_resultado,
      },
    },
    conta: {
      gasto: totalConta.gasto,
      resultados: totalConta.resultados,
      custo_por_resultado: totalConta.custo_por_resultado,
      anuncios_com_entrega: resumoAnuncios.length,
    },
    consolidado,
    campanhas,
    brief,
  };
}

const REGRAS_DA_EXECUCAO = `REGRAS DESTA EXECUÇÃO NO PAINEL:
- Use somente os dados reais recebidos. Campo vazio ou null significa que o dado não existe: vira lacuna declarada, nunca suposição apresentada como fato.
- Nunca invente depoimento, número, resultado, prazo, preço, desconto, escassez, urgência ou disponibilidade. Prova só a que está no briefing, com a fonte.
- Respeite a política de anúncios da Meta e o destino real do briefing.
- Português do Brasil, sem travessões.
- Responda somente com o JSON pedido.`;

/**
 * Sistema do estrategista de ads: conhecimento inteiro (com as regras de
 * honestidade) mais as regras da execução. Na v2 o conhecimento já traz
 * estilos visuais, objetivos, oferta, agressivo, conta e pacote de copy
 * (conhecimento-ads.ts), então toda ação usa o mesmo sistema e o prompt só
 * leva os dados do caso (e o nicho do cliente, nunca a lista inteira).
 *
 * Frente H (25/09): com a tarefa, entram entre a base e as regras da execução
 * os blocos certos dos especialistas (Pedro Sobral e Natália Torres) e de
 * marketing, com teto e ordem de corte (_shared/conhecimento-dos-agentes.ts).
 * A base inteira continua primeiro (prefixo fixo) e vale sobre eles; com o
 * objetivo, o checklist de criativo dele vai no fim do bloco.
 */
/**
 * Frente SPP (30/09): o método da casa nas gerações do estrategista (ângulos,
 * copy, pacote, oferta, conta). O código escolhe: critério de aceite e prova;
 * no pacote, também o plano. Nunca lança; a chave da mesa fica em cache.
 */
function metodoDoEstrategista(servico: SupabaseClient, momento: Momento = "gerar") {
  return superpoderesPara(servico, { agente: "ads.estrategista", momento });
}

function sistemaDoEstrategista(tarefa?: TarefaAds, objetivo?: unknown): string {
  const extra = tarefa ? conhecimentoAdsPara(tarefa, { objetivo }).texto : "";
  return extra
    ? `${CONHECIMENTO_ESTRATEGISTA_ADS}\n\n${extra}\n\n${REGRAS_DA_EXECUCAO}`
    : `${CONHECIMENTO_ESTRATEGISTA_ADS}\n\n${REGRAS_DA_EXECUCAO}`;
}

const objetivoPorId = (id: unknown) => OBJETIVOS_DE_CAMPANHA.find((o) => o.id === id) ?? null;
const estiloPorId = (id: unknown) => ESTILOS_VISUAIS.find((e) => e.id === id) ?? null;

const SISTEMA_DO_LEITOR = [
  "Você é o leitor de referências de anúncio da agência Aceleriq. Recebe a imagem ou o print de um anúncio (ou peça) e preenche a ficha de referência criativa.",
  REGRAS_DE_HONESTIDADE,
  METODO_DA_REFERENCIA,
  ESCALA_DE_EVIDENCIA,
  `REGRAS DA LEITURA:
- observado: só o que se vê ou se lê na imagem (textos transcritos, elementos, cores, pessoas, produto).
- inferido: o que você interpreta (situação, motivação, estágio, objetivo aparente), sempre marcado como interpretação.
- Nunca invente métrica, resultado, gasto, data ou autoria. metricas_visiveis só quando o número aparece na própria imagem, e diga que é o que a imagem mostra, não resultado comprovado.
- mecanismo descrito sem citar a marca ("objeto comum em condição impossível para representar urgência").
- Campo que a imagem não permite preencher fica null.
- tags curtas pela taxonomia: motivação (clareza, confiança, conveniência, controle, economia, qualidade, pertencimento, desejo), mecanismo (demonstração, comparação, metáfora, personificação, objeção, curiosidade, narrativa, prova, contraste) e formato (estático, carrossel, vídeo com pessoa, tela, produto, entrevista, animação).
- estilo_visual: o id do estilo visual da lista abaixo que a peça mais usa, pelo que se vê; null se nenhum servir.
- Português do Brasil, sem travessões. Responda só com o JSON pedido.`,
  // Frente CR: o estilo lido liga a métrica real do anúncio próprio à ordem dos estilos (melhores-criativos.ts).
  `ESTILOS VISUAIS (id e nome): ${ESTILOS_VISUAIS.map((e) => `${e.id} (${e.nome})`).join(", ")}.`,
].join("\n\n");

// ------------------------------------------------------------ modelo e erros

async function resolverModelo(
  modeloId: unknown,
  raciocinio: unknown,
  papel: "estrategista" | "leitura",
  preferido = "medium",
): Promise<{ modelo: ModeloIa; raciocinio: string | undefined }> {
  let modelo: ModeloIa | null;
  if (typeof modeloId === "string" && modeloId.trim()) modelo = await carregarModelo(modeloId.trim(), "texto");
  else modelo = await modeloPadrao(papel);
  if (!modelo) {
    throw new ErroHttp(409, "sem_modelo_padrao", papel === "leitura"
      ? "Nenhum modelo do catálogo está marcado como padrão de leitura."
      : "Nenhum modelo do catálogo está marcado como padrão do estrategista.");
  }
  const aceitos = modelo.raciocinio ?? [];
  const explicito = typeof raciocinio === "string" && raciocinio.trim() ? raciocinio.trim() : null;
  const r = explicito ?? (aceitos.includes(preferido) ? preferido : aceitos[aceitos.length - 1]);
  return { modelo, raciocinio: r || undefined };
}

// Mensagens claras para os erros de dinheiro e chave. Nunca 200.
const MENSAGEM_ERRO_MOTOR: Record<string, { status: number; mensagem: string }> = {
  saldo_insuficiente: { status: 402, mensagem: "Saldo insuficiente na carteira de IA deste cliente. Peça a recarga a um admin ou manager." },
  cota_da_chave_esgotada: { status: 402, mensagem: "A cota do mês da chave de IA deste cliente acabou. Ajuste a cota ou aguarde o próximo mês." },
  cliente_sem_chave: { status: 403, mensagem: "Este cliente não tem chave de IA própria e o uso da chave da agência está desligado para ele." },
  provedor_sem_chave: { status: 403, mensagem: "O provedor deste modelo está sem chave de API configurada. Escolha outro modelo ou peça a configuração da chave." },
};

function respostaDeErro(err: unknown): Response {
  if (err instanceof ErroHttp) return json({ error: err.codigo, mensagem: err.message, ...err.extra }, err.status);
  if (err instanceof IaMotorErro) {
    const conhecido = MENSAGEM_ERRO_MOTOR[err.codigo];
    const status = conhecido?.status ?? (err.status >= 400 ? err.status : 500);
    return json({ ...err.paraJson(), mensagem: conhecido?.mensagem ?? err.message }, status);
  }
  console.error("[mesa-ads] erro inesperado", { nome: err instanceof Error ? err.name : "desconhecido" });
  return json({ error: "erro_interno", mensagem: "Falha inesperada na Mesa Ads." }, 500);
}

// ------------------------------------------------------------ Jev

// notaDe0a10 e alertaDePolitica ficam em calculos.ts (testados).
// Risco de política em 0 a 10 com 10 = SEM risco (níveis do pior ao melhor).

function resumoDoBriefing(b: Briefing | null) {
  if (!b) return null;
  return { oferta: b.oferta, publico: b.publico, objecoes: b.objecoes, provas: b.provas, destino: b.destino, objetivo: b.objetivo, restricoes: b.restricoes };
}

/**
 * O Jev pontua cada ângulo em seis dimensões (Score de níveis ordenados):
 * clareza, relevância, força da prova, risco de política (10 = sem risco),
 * poder de parar a rolagem e diferenciação do "mais do mesmo". Só pontua os
 * ângulos sem nota. Falha do Jev não derruba o plano: nota null.
 */
async function pontuarAngulosComJev(
  angulos: Angulo[],
  briefing: Briefing | null,
  cobranca: { clientId: string; planoId: string; criadoPor: string },
  extra: { oferta?: Record<string, unknown> | null; jaRodou?: unknown[]; tom?: TomDoCriativo | null } = {},
): Promise<{ angulos: Angulo[]; jev_erro: string | null; custo: number }> {
  // Tom medido só quando foi pedido explicitamente fora do padrão (sóbrio ou agressivo).
  const tomMedido = extra.tom && extra.tom !== "direto" ? TONS[extra.tom] : null;
  const alvo = angulos.map((a, i) => ({ a, i })).filter((x) => !x.a.jev);
  if (!alvo.length) return { angulos, jev_erro: null, custo: 0 };
  const state = {
    oferta: extra.oferta ?? briefing?.oferta ?? "não informada",
    publico: briefing?.publico ?? "não informado",
    provas_disponiveis: briefing?.provas ?? [],
    destino: briefing?.destino ?? "não informado",
    politicas: POLITICAS_META,
    anuncios_que_o_cliente_ja_rodou: extra.jaRodou ?? [],
    angulos: alvo.map(({ a }) => ({
      nome: a.nome,
      situacao: a.situacao,
      mecanismo: a.mecanismo,
      prova: a.prova,
      gancho_visual: a.gancho_visual,
      gancho_verbal: a.gancho_verbal,
      hipotese: a.hipotese,
      estilo_visual: estiloPorId(a.estilo_visual)?.nome ?? null,
    })),
  };
  const questions: Record<string, PerguntaJev> = {};
  alvo.forEach((_, k) => {
    questions[`clareza_${k}`] = {
      type: "score",
      instructions: `Num anúncio visto no celular, quão clara fica a oferta do ângulo \`angulos[${k}]\` (gancho verbal, gancho visual e prova) para o \`publico\`, considerando a \`oferta\` e o \`destino\`?`,
      criteria: NIVEIS_CLAREZA,
    };
    questions[`relevancia_${k}`] = {
      type: "score",
      instructions: `Quanto a situação e o gancho do ângulo \`angulos[${k}]\` conversam com o \`publico\` (quem é, situações vividas, motivações e estágio de consciência)?`,
      criteria: NIVEIS_RELEVANCIA,
    };
    questions[`prova_${k}`] = {
      type: "score",
      instructions: `Quão forte é a prova do ângulo \`angulos[${k}]\`, considerando SOMENTE as \`provas_disponiveis\`? Prova citada que não está em \`provas_disponiveis\` conta como ausente.`,
      criteria: NIVEIS_PROVA,
    };
    questions[`risco_${k}`] = {
      type: "score",
      instructions: `Pelas \`politicas\` de anúncio da Meta, qual o risco de reprovação do ângulo \`angulos[${k}]\` (texto, gancho visual e promessa)?`,
      criteria: NIVEIS_RISCO_POLITICA,
    };
    questions[`parada_${k}`] = {
      type: "score",
      instructions: `Rolando o feed no celular, quanto o gancho visual e o gancho verbal do ângulo \`angulos[${k}]\` fazem o \`publico\` parar para olhar? Contraste, escala, surpresa com sentido e tensão contam; escurecer a foto não conta.`,
      criteria: NIVEIS_PARADA,
    };
    questions[`diferenciacao_${k}`] = {
      type: "score",
      instructions: `Quanto o ângulo \`angulos[${k}]\` foge do "mais do mesmo" da categoria (a mesma cena, a mesma frase, a mesma prova que todo concorrente usa) e dos \`anuncios_que_o_cliente_ja_rodou\`, sem perder a clareza da oferta?`,
      criteria: NIVEIS_DIFERENCIACAO,
    };
    if (tomMedido) {
      questions[`tom_${k}`] = {
        type: "score",
        instructions: `A equipe pediu o tom \`tom_pedido\`. Quanto o gancho verbal, o gancho visual e a situação do ângulo \`angulos[${k}]\` cumprem esse tom, dentro da política?`,
        criteria: tomMedido.niveis_jev,
      };
    }
  });
  if (tomMedido) (state as Record<string, unknown>).tom_pedido = { nome: tomMedido.nome, o_que_e: tomMedido.resumo, regras: tomMedido.angulos };
  try {
    const r = await jevPerguntar({ state, questions });
    const cobrado = await cobrarJev(r, { clientId: cobranca.clientId, tarefa: TAREFA, referencia: { tipo: REF_PLANO, id: cobranca.planoId }, criadoPor: cobranca.criadoPor });
    const saida = [...angulos];
    alvo.forEach(({ a, i }, k) => {
      const risco = notaScore(r.answers[`risco_${k}`]);
      saida[i] = avaliarAngulo({
        ...a,
        jev: {
          clareza: notaDe0a10(notaScore(r.answers[`clareza_${k}`]), NIVEIS_CLAREZA.length),
          relevancia: notaDe0a10(notaScore(r.answers[`relevancia_${k}`]), NIVEIS_RELEVANCIA.length),
          prova: notaDe0a10(notaScore(r.answers[`prova_${k}`]), NIVEIS_PROVA.length),
          risco_politica: notaDe0a10(risco, NIVEIS_RISCO_POLITICA.length),
          parada: notaDe0a10(notaScore(r.answers[`parada_${k}`]), NIVEIS_PARADA.length),
          diferenciacao: notaDe0a10(notaScore(r.answers[`diferenciacao_${k}`]), NIVEIS_DIFERENCIACAO.length),
          ...(tomMedido ? { tom: notaDe0a10(notaScore(r.answers[`tom_${k}`]), tomMedido.niveis_jev.length) } : {}),
          alerta_politica: alertaDePolitica(risco),
        },
      });
    });
    return { angulos: saida, jev_erro: null, custo: cobrado?.custoUsd ?? 0 };
  } catch (err) {
    const codigo = err instanceof JevErro ? err.codigo : "jev_falhou";
    console.error("[mesa-ads] jev falhou", { codigo });
    return { angulos, jev_erro: codigo, custo: 0 };
  }
}

/** Aprovação, pontuação e motivos do ângulo pelas regras em código (calculos.ts). */
function avaliarAngulo(a: Angulo): Angulo {
  return { ...a, aprovado: anguloAprovado(a.jev), motivos: motivosDoAngulo(a.jev), pontuacao: pontuacaoDoAngulo(a.jev), generico: anguloGenerico(a.jev) };
}

/** risco_politica: 0 a 10, 10 = sem risco. v3: genérico (Noul do Jev, aviso) e tom pedido (0 a 10). */
type NotasCopy = {
  risco_politica: number | null;
  clareza: number | null;
  alerta_politica: boolean;
  generico?: boolean | null;
  prob_generico?: number | null;
  tom?: number | null;
  /** Frente CR: poder de parar a rolagem (0 a 10), só quando pedido (produção e refino escolhem a melhor). */
  parada?: number | null;
  /** Frente CPY: soa como texto genérico de IA (Noul do motor de copy), como aviso. */
  cliche_ia?: boolean | null;
  /** 22/10/2026: vende a ideia, especificidade do nicho e prova real (Score do Jev, 0 a 10), só com `venda`. */
  vende?: number | null;
  nicho?: number | null;
  prova_real?: number | null;
};

/** Probabilidade do Noul "genérico" a partir da qual a peça leva o aviso. */
const LIMIAR_GENERICO = 0.6;

/**
 * O Jev confere cada copy: risco de política (10 = sem risco) e clareza da oferta.
 * Frente CR: com `parada`, também o poder de parar a rolagem (a nota composta
 * escolhe a melhor entre as escritas a mais; o Jev julga, não reescreve).
 */
async function conferirCopiesComJev(
  copies: Array<{ texto_principal: string; titulo: string; descricao: string | null; cta_meta: string; texto_na_arte?: string }>,
  briefing: Briefing | null,
  cobranca: { clientId: string; referencia: { tipo: string; id: string }; criadoPor: string },
  tom: TomDoCriativo | null = null,
  opcoes: { parada?: boolean; venda?: { nicho: NichoDaCopy | null; fatos: string[] } | null } = {},
): Promise<{ notas: (NotasCopy | null)[]; jev_erro: string | null; custo: number }> {
  if (!copies.length) return { notas: [], jev_erro: null, custo: 0 };
  const regrasTom = tom ? TONS[tom] : null;
  const state: Record<string, unknown> = {
    oferta: briefing?.oferta ?? "não informada",
    destino: briefing?.destino ?? "não informado",
    provas_disponiveis: briefing?.provas ?? [],
    politicas: POLITICAS_META,
    copies,
  };
  if (regrasTom) state.tom_pedido = { nome: regrasTom.nome, o_que_e: regrasTom.resumo, regras: regrasTom.copy };
  // 22/10/2026: o nicho do cliente e os fatos da oferta, para o Jev medir venda, nicho e prova real.
  if (opcoes.venda) {
    const n = opcoes.venda.nicho;
    state.nicho = n ? { nome: n.nome, dores: n.dores ?? [], desejos: n.desejos ?? [] } : "não identificado: julgue pelo público dos fatos";
    state.fatos = opcoes.venda.fatos.length ? opcoes.venda.fatos : ["sem oferta cadastrada"];
  }
  const questions: Record<string, PerguntaJev> = {};
  copies.forEach((_, i) => {
    questions[`risco_${i}`] = {
      type: "score",
      instructions: `Pelas \`politicas\` de anúncio da Meta, qual o risco de reprovação do anúncio \`copies[${i}]\` (texto principal, título, descrição, CTA e texto na arte)? Número, resultado ou depoimento que não está em \`provas_disponiveis\` conta como alegação não comprovada.`,
      criteria: NIVEIS_RISCO_POLITICA,
    };
    questions[`clareza_${i}`] = {
      type: "score",
      instructions: `Quão clara fica a oferta do anúncio \`copies[${i}]\` para quem lê no celular, considerando a \`oferta\` e o \`destino\`?`,
      criteria: NIVEIS_CLAREZA,
    };
    questions[`generico_${i}`] = {
      type: "noul",
      instructions: `O anúncio \`copies[${i}]\` (texto principal, título e texto na arte) é genérico, isto é, serviria para qualquer concorrente da categoria trocando só o nome, sem situação específica do público nem promessa concreta da \`oferta\`?`,
      criteria: CRITERIOS_GENERICO,
    };
    questions[`cliche_${i}`] = perguntaDoCliche(`\`copies[${i}]\``);
    if (regrasTom) {
      questions[`tom_${i}`] = {
        type: "score",
        instructions: `A equipe pediu o tom \`tom_pedido\`. Quanto o anúncio \`copies[${i}]\` (principalmente a frase da arte e a primeira linha) cumpre esse tom, dentro da política?`,
        criteria: regrasTom.niveis_jev,
      };
    }
    if (opcoes.parada) {
      questions[`parada_${i}`] = {
        type: "score",
        instructions: `Rolando o feed no celular, quanto a frase da arte e a primeira linha do anúncio \`copies[${i}]\` fazem o público da \`oferta\` parar para ler? Situação reconhecível, número real, contraste de ideia e tensão contam; frase de marca e adjetivo vazio não contam.`,
        criteria: NIVEIS_PARADA,
      };
    }
    if (opcoes.venda) {
      const q = perguntasDeVenda(`\`copies[${i}]\``);
      questions[`vende_${i}`] = q.vende;
      questions[`nicho_${i}`] = q.nicho;
      questions[`provareal_${i}`] = q.prova;
    }
  });
  try {
    const r = await jevPerguntar({ state, questions });
    const cobrado = await cobrarJev(r, { clientId: cobranca.clientId, tarefa: TAREFA, referencia: cobranca.referencia, criadoPor: cobranca.criadoPor });
    const deVenda = (k: string, i: number, niveis: number) => notaDe0a10(notaScore(r.answers[`${k}_${i}`]), niveis);
    return {
      notas: copies.map((_, i) => {
        const risco = notaScore(r.answers[`risco_${i}`]);
        const prob = probabilidadeNoul(r.answers[`generico_${i}`]);
        const cliche = probabilidadeNoul(r.answers[`cliche_${i}`]);
        return {
          cliche_ia: cliche == null ? null : cliche >= LIMIARES.cliche,
          risco_politica: notaDe0a10(risco, NIVEIS_RISCO_POLITICA.length),
          clareza: notaDe0a10(notaScore(r.answers[`clareza_${i}`]), NIVEIS_CLAREZA.length),
          alerta_politica: alertaDePolitica(risco),
          generico: prob == null ? null : prob >= LIMIAR_GENERICO,
          prob_generico: prob == null ? null : Math.round(prob * 100) / 100,
          tom: regrasTom ? notaDe0a10(notaScore(r.answers[`tom_${i}`]), regrasTom.niveis_jev.length) : null,
          ...(opcoes.parada ? { parada: notaDe0a10(notaScore(r.answers[`parada_${i}`]), NIVEIS_PARADA.length) } : {}),
          ...(opcoes.venda ? { vende: deVenda("vende", i, 5), nicho: deVenda("nicho", i, 5), prova_real: deVenda("provareal", i, 5) } : {}),
        };
      }),
      jev_erro: null,
      custo: cobrado?.custoUsd ?? 0,
    };
  } catch (err) {
    const codigo = err instanceof JevErro ? err.codigo : "jev_falhou";
    console.error("[mesa-ads] jev da copy falhou", { codigo });
    return { notas: copies.map(() => null), jev_erro: codigo, custo: 0 };
  }
}

// ------------------------------------------------------------ normalização

function normalizarBriefing(b: Record<string, unknown>) {
  const o = (b.oferta ?? {}) as Record<string, unknown>;
  const p = (b.publico ?? {}) as Record<string, unknown>;
  const d = (b.destino ?? {}) as Record<string, unknown>;
  const ob = (b.objetivo ?? {}) as Record<string, unknown>;
  const arr = (v: unknown) => (Array.isArray(v) ? v : []) as Record<string, unknown>[];
  return {
    oferta: {
      produto: textoOuNulo(o.produto, 600),
      promessa: textoOuNulo(o.promessa, 800),
      condicao: textoOuNulo(o.condicao, 600),
      preco_confirmado: textoOuNulo(o.preco_confirmado, 200),
      garantia: textoOuNulo(o.garantia, 400),
    },
    publico: {
      quem: textoOuNulo(p.quem, 800),
      situacoes: arr(p.situacoes).map((s) => ({ texto: texto(s?.texto, 600), fonte: texto(s?.fonte, 300) })).filter((s) => s.texto).slice(0, 20),
      estagio_consciencia: doEnum(p.estagio_consciencia, ESTAGIOS),
      motivacoes: (Array.isArray(p.motivacoes) ? p.motivacoes : []).map((m) => texto(m, 200)).filter(Boolean).slice(0, 12),
    },
    objecoes: arr(b.objecoes).map((x) => ({ texto: texto(x?.texto, 600), resposta: textoOuNulo(x?.resposta, 800), fonte: texto(x?.fonte, 300) })).filter((x) => x.texto).slice(0, 20),
    provas: arr(b.provas).map((x) => ({
      tipo: doEnum(x?.tipo, TIPOS_PROVA) ?? "caso",
      texto: texto(x?.texto, 800),
      fonte: texto(x?.fonte, 300),
      // Depoimento e rosto só com autorização registrada: sem a marca explícita, fica false.
      autorizado: x?.autorizado === true,
      periodo: textoOuNulo(x?.periodo, 120),
    })).filter((x) => x.texto).slice(0, 20),
    destino: {
      tipo: doEnum(d.tipo, TIPOS_DESTINO),
      url: textoOuNulo(d.url, 600),
      primeira_mensagem: textoOuNulo(d.primeira_mensagem, 600),
    },
    objetivo: {
      acao: doEnum(ob.acao, ACOES_OBJETIVO),
      metrica_principal: textoOuNulo(ob.metrica_principal, 200),
      custo_toleravel_brl: numeroOuNulo(ob.custo_toleravel_brl),
      verba_diaria_brl: numeroOuNulo(ob.verba_diaria_brl),
    },
    restricoes: textoOuNulo(b.restricoes, 3000),
  };
}

const assinaturaDoAngulo = (a: Pick<Angulo, "situacao" | "mecanismo" | "prova" | "gancho_visual" | "gancho_verbal" | "hipotese"> & { estilo_visual?: string | null }) =>
  [a.situacao, a.mecanismo, a.prova, a.gancho_visual, a.gancho_verbal, a.hipotese, a.estilo_visual ?? ""].join("|");

function normalizarAngulo(bruto: unknown, id: string, refsValidas: Set<string>, anterior?: Angulo): Angulo {
  const o = (bruto ?? {}) as Record<string, unknown>;
  const formatos = [...new Set((Array.isArray(o.formatos) ? o.formatos : []).map(String).filter((f) => (FORMATOS as string[]).includes(f)))] as FormatoAds[];
  const janela = Math.round(Number(o.janela_dias));
  const variacoes = Math.round(Number(o.variacoes));
  const a: Angulo = {
    id,
    nome: texto(o.nome, 120),
    situacao: texto(o.situacao, 800),
    mecanismo: texto(o.mecanismo, 400),
    tecnica: texto(o.tecnica, 200),
    referencia_ids: [...new Set((Array.isArray(o.referencia_ids) ? o.referencia_ids : []).map(String).filter((r) => refsValidas.has(r)))].slice(0, 6),
    prova: texto(o.prova, 600),
    gancho_visual: texto(o.gancho_visual, 600),
    gancho_verbal: texto(o.gancho_verbal, 300),
    hipotese: texto(o.hipotese, 1200),
    metrica: texto(o.metrica, 200),
    janela_dias: Number.isFinite(janela) ? Math.min(60, Math.max(3, janela)) : 7,
    formatos: formatos.length ? formatos : ["feed_4x5"],
    variacoes: Number.isFinite(variacoes) ? Math.min(3, Math.max(1, variacoes)) : 2,
    estagio_consciencia: doEnum(o.estagio_consciencia, ESTAGIOS),
    estilo_visual: doEnum(o.estilo_visual, ESTILOS_VISUAIS_IDS as readonly string[]),
    objetivo: doEnum(o.objetivo, ACOES_OBJETIVO),
    jev: null,
    pontuacao: null,
    rodadas: anterior?.rodadas ?? 0,
    aprovado: false,
    motivos: [],
    tom: anterior?.tom ?? null,
    porque_testar_primeiro: texto(o.porque_testar_primeiro, 600) || anterior?.porque_testar_primeiro || "",
  };
  // Ângulo que não mudou de conteúdo mantém as notas do Jev (e a avaliação).
  if (anterior && assinaturaDoAngulo(anterior) === assinaturaDoAngulo(a) && anterior.jev) return avaliarAngulo({ ...a, jev: anterior.jev });
  return a;
}

function normalizarEstrutura(bruto: unknown, idsValidos: Set<string>): Record<string, unknown> {
  const o = (bruto ?? {}) as Record<string, unknown>;
  const janela = Math.round(Number(o.janela_dias));
  return {
    conjuntos: (Array.isArray(o.conjuntos) ? o.conjuntos : []).slice(0, 8).map((c) => {
      const x = (c ?? {}) as Record<string, unknown>;
      return {
        nome: texto(x.nome, 120),
        angulo_ids: (Array.isArray(x.angulo_ids) ? x.angulo_ids : []).map(String).filter((i) => idsValidos.has(i)),
        verba_diaria_brl: numeroOuNulo(x.verba_diaria_brl),
        observacao: texto(x.observacao, 600),
      };
    }),
    verba_diaria_total_brl: numeroOuNulo(o.verba_diaria_total_brl),
    janela_dias: Number.isFinite(janela) ? Math.min(60, Math.max(3, janela)) : 7,
    observacoes: texto(o.observacoes, 1500),
  };
}

type CopyAnuncio = {
  texto_principal: string;
  texto_principal_longo: string;
  titulo: string;
  descricao: string | null;
  cta_meta: string;
  avisos: string[];
};

/** Limites da Meta aplicados em código: título até 40, texto principal visível em cerca de 125. */
function normalizarCopy(bruto: Record<string, unknown>): CopyAnuncio {
  const avisos: string[] = [];
  // Frente CPY: limpeza da casa pelo motor de copy (travessão, aspas, espaços) em cada campo, sem cortar (os tetos são os daqui).
  // 22/10/2026: passada de humanizer em código (pontuação repetida, emoji em excesso), sem mudar o sentido.
  const limpo = (v: unknown) => humanizarAnuncio(limparCopy(v, "anuncio", { cortar: false }).texto).texto;
  const o: Record<string, unknown> = { ...bruto, texto_principal: limpo(bruto.texto_principal), texto_principal_longo: limpo(bruto.texto_principal_longo), titulo: limpo(bruto.titulo), descricao: bruto.descricao == null ? null : limpo(bruto.descricao) };
  // Clichê de IA e promessa proibida em código (o Jev confere política, clareza e genérico à parte): aviso, sem reescrever.
  for (const p of conferirCopy(`${o.texto_principal_longo || o.texto_principal}\n${o.titulo}`, "anuncio").problemas) {
    if (p.tipo === "cliche" || p.tipo === "promessa") avisos.push(p.texto);
  }
  const marcas = marcasDeIa(`${o.texto_principal_longo || o.texto_principal}`);
  if (marcas.length) avisos.push(`Soa como texto de IA: ${marcas.join(", ")}.`);
  const principal = texto(o.texto_principal, 400);
  if (principal.length > 125) avisos.push(`Texto principal com ${principal.length} caracteres: só cerca de 125 aparecem antes do "ver mais".`);
  const tituloBruto = texto(o.titulo, 200);
  const titulo = cortarNaPalavra(tituloBruto, 40);
  if (titulo.length < tituloBruto.length) avisos.push("Título cortado em 40 caracteres.");
  const cta = (CTAS_META as readonly string[]).includes(String(o.cta_meta)) ? String(o.cta_meta) : "Saiba mais";
  return {
    texto_principal: cortarNaPalavra(principal, 150),
    texto_principal_longo: texto(o.texto_principal_longo, 2200) || principal,
    titulo,
    descricao: textoOuNulo(o.descricao, 120),
    cta_meta: cta,
    avisos,
  };
}

// ------------------------------------------------------------ direção do anúncio

/** Layout padrão ajustado ao anúncio: zona segura do formato e tratamento de performance. */
function layoutDoAnuncio(layout: LayoutLamina, formato: FormatoAds, funcao: string, ganchoVisual: string): LayoutLamina {
  const ajustado: LayoutLamina = { ...layout };
  if (ganchoVisual) ajustado.imagem = ganchoVisual;
  if (formato === "stories_9x16") {
    // Interface cobre os 14% de cima e os 20% de baixo: texto no miolo.
    // Frente CR: zona segura unificada de março de 2026 (Reels cobre até 35% de baixo; conhecimento-criativo.ts).
    ajustado.zona_texto = funcao === "cta" ? "centro" : "centro-esquerda";
    ajustado.ponto_focal = `${ajustado.ponto_focal}; nada importante nos 14% de cima nem nos 20% de baixo (no Reels a interface cobre até 35% de baixo: manchete e CTA no miolo)`;
  }
  // Frente CR: densidade de texto que converte (uma manchete curta e no máximo uma linha de apoio).
  ajustado.tratamento = `${ajustado.tratamento}; anúncio: contraste que para a rolagem, leitura em 1 segundo no celular, marca presente sem dominar, uma manchete curta e no máximo uma linha de apoio na arte`;
  return ajustado;
}

type RoteiroCard = { funcao: string; etapa?: string; texto: string; ilustracao: string };

/**
 * Direção do criativo montada EM CÓDIGO, sem IA: o roteiro (capa ou
 * sequência do carrossel) passa pelo compositor da Mesa (direcaoDoRoteiro)
 * e cada card ganha o formato, o layout do anúncio e blocos com o CTA. O
 * prompt da lâmina fica vazio: o Estúdio recompõe pelo layout e pelo formato.
 */
function direcaoDoAnuncio(
  roteiro: RoteiroCard[],
  formato: FormatoAds,
  marca: MarcaParaDirecao,
  info: {
    conceito: string;
    fioVisual: string;
    ganchoVisual: string;
    ctaArte: string;
    /** v2: estilo visual do criativo e objetivo da campanha (vão para o layout e as regras). */
    estilo?: { id: string; nome: string; como_fazer: string } | null;
    objetivo?: { id: string; nome: string; como_o_criativo_muda: string } | null;
    /** v3: tom da peça (muda o tratamento do layout e as regras do criativo). */
    tom?: TomDoCriativo | null;
  },
): Record<string, unknown> {
  const tom = info.tom ?? "direto";
  const carrossel = formato === "carrossel";
  const formatoDoCard: Exclude<FormatoAds, "carrossel"> = carrossel ? "feed_4x5" : formato;
  const base = direcaoDoRoteiro(
    roteiro.map((c, i) => ({ ordem: i + 1, funcao: c.funcao, texto: c.texto, ilustracao: c.ilustracao })),
    marca,
    { postUnico: !carrossel, carrosselInfinito: false, conceito: info.conceito, levaLogo: (ordem, total) => ordem === 1 || ordem === total },
  );
  const cards = base.cards.map((c: CardDirecao, i) => {
    const r = roteiro[i];
    const funcao = carrossel ? c.funcao : "capa";
    const layout = layoutDoAnuncio(c.layout!, formatoDoCard, funcao, r?.ilustracao || info.ganchoVisual);
    // O tom vem antes do estilo: se o campo cortar, o tom não se perde.
    layout.tratamento = `${layout.tratamento}; ${tratamentoDoTom(tom)}`;
    if (info.estilo) layout.tratamento = `${layout.tratamento}; estilo ${info.estilo.nome}: ${info.estilo.como_fazer}`.slice(0, 900);
    const linhas = c.texto_exato.split("\n").map((l) => l.trim()).filter(Boolean);
    // Blocos em código: headline, apoio e o CTA escrito na peça (último da capa única ou do fechamento).
    const temCta = linhas.length > 1 && (carrossel ? funcao === "cta" : linhas[linhas.length - 1] === info.ctaArte);
    const blocos: BlocoTexto[] = linhas.map((l, k) => ({
      papel: k === 0 ? "headline" : temCta && k === linhas.length - 1 ? "cta" : k === 1 ? "subtitulo" : "apoio",
      texto: l,
    }));
    return {
      ...c,
      funcao,
      ...(r?.etapa ? { etapa: r.etapa } : {}),
      formato: formatoDoCard,
      blocos,
      layout,
      composicao: resumoDaComposicao(layout),
      ilustracao: layout.imagem,
      prompt_imagem: "",
    };
  });
  return {
    conceito: base.conceito,
    carrossel_infinito: false,
    origem: "roteiro",
    cards,
    fio_visual: info.fioVisual,
    tipo: "ads",
    formato,
    tamanho: TAMANHO_DO_FORMATO[formatoDoCard],
    estilo_visual: info.estilo ? { id: info.estilo.id, nome: info.estilo.nome } : null,
    objetivo: info.objetivo ? { id: info.objetivo.id, nome: info.objetivo.nome } : null,
    tom,
    regras_do_criativo: [
      regrasDoCriativo(formato),
      direcaoCriativaParaImagem({ formato: formatoDoCard, sobrio: tom === "sobrio" }),
      direcaoDoTomParaArte(tom),
      info.estilo ? `ESTILO VISUAL DESTA PEÇA (${info.estilo.nome}): ${info.estilo.como_fazer}` : "",
      info.objetivo ? `OBJETIVO DA CAMPANHA (${info.objetivo.nome}): ${info.objetivo.como_o_criativo_muda}` : "",
      tom === "sobrio" ? "" : CONHECIMENTO_AGRESSIVO,
      tom === "sobrio"
        ? "Sóbrio e vendedor dentro da política da Meta. Nunca escurecer a foto ou a capa para dar destaque: o destaque vem de composição, tipografia, escala e cor."
        : "Vendedor dentro da política da Meta. Nunca escurecer a foto ou a capa para dar destaque: o destaque vem de contraste, composição, tipografia, escala e cor.",
    ].filter(Boolean).join("\n\n"),
  };
}

/** Roteiro da peça: capa única (headline + apoio + CTA) ou 3 a 5 cards do carrossel (técnica 16). */
function roteiroDaVariacao(v: Record<string, unknown>, formato: FormatoAds, ganchoVisual: string, maxHeadline = 60): RoteiroCard[] {
  const headline = cortarNaPalavra(texto(v.headline_arte, 120), maxHeadline);
  const apoio = texto(v.apoio_arte, 160);
  const cta = texto(v.cta_arte, 60);
  const capaTexto = [headline, apoio, cta].filter(Boolean).slice(0, 3).join("\n");
  if (formato !== "carrossel") return [{ funcao: "capa", texto: capaTexto, ilustracao: ganchoVisual }];
  const brutos = (Array.isArray(v.carrossel) ? v.carrossel : []) as Record<string, unknown>[];
  let cards: RoteiroCard[] = brutos
    .map((c) => ({ funcao: "", etapa: doEnum(c.etapa, ETAPAS_CARROSSEL) ?? "explicacao", texto: texto(c.texto_exato, 400), ilustracao: texto(c.ilustracao, 500) || ganchoVisual }))
    .filter((c) => c.texto)
    .slice(0, 5);
  if (cards.length < 3) {
    // Sequência mínima em código: tensão, explicação e próximo passo, com o texto da própria copy.
    cards = [
      { funcao: "", etapa: "tensao", texto: [headline, apoio].filter(Boolean).join("\n"), ilustracao: ganchoVisual },
      { funcao: "", etapa: "explicacao", texto: cortarNaPalavra(texto(v.texto_principal, 300), 160), ilustracao: ganchoVisual },
      { funcao: "", etapa: "proximo_passo", texto: cta || texto(v.cta_meta, 40), ilustracao: ganchoVisual },
    ].filter((c) => c.texto);
  }
  return cards.map((c, i) => ({ ...c, funcao: i === 0 ? "capa" : i === cards.length - 1 ? "cta" : "conteudo" }));
}

// ------------------------------------------------------------ conteúdo inteligente (02/10)

/**
 * Fatos concretos da oferta do plano (ads_ofertas, pela estrutura.oferta_id)
 * e do briefing. Sem oferta (ou sem conseguir ler), só o briefing.
 */
async function fatosDoPlano(servico: SupabaseClient, clientId: string, plano: Plano | null, briefing: Briefing | null): Promise<FatosDaOferta> {
  const id = plano && typeof plano.estrutura?.oferta_id === "string" ? plano.estrutura.oferta_id : null;
  const oferta = id
    ? await carregarOferta(servico, clientId, id).then(ofertaDaLinha).catch((e) => (registrarFalha("mesa-ads: oferta do plano não lida (segue o briefing)", e), null))
    : null;
  return fatosDaOferta(oferta, briefing as never);
}

/** Ganchos lidos do banco por chamada (o nicho decide quais entram). */
const MAX_GANCHOS_LIDOS = 200;

/**
 * 22/10/2026 (dono: "os criativos são pra vender a ideia"): o que a copy recebe
 * para conversar com o nicho, sem custo de IA. O nicho vem do plano
 * (estrutura.nicho), do guardado pela rotina (ads_rotina.estado.nicho) ou do
 * último plano do cliente; os exemplos vêm de ganchos_vencedores (formato
 * "anuncio"), tabela de outra frente (migration 20261023100000): sem a tabela
 * ou com erro, segue sem exemplos e diz isso no aviso. Nunca derruba a copy.
 */
async function vendaDaCopy(servico: SupabaseClient, clientId: string, plano: Plano | null): Promise<{ venda: VendaDaCopy; aviso: string | null }> {
  const porId = (v: unknown) => (typeof v === "string" && v ? NICHOS.find((n) => n.id === v) ?? null : null);
  let nicho: Nicho | null = porId(plano?.estrutura?.nicho);
  if (!nicho) {
    const linha = await lerLinhaDaRotina(servico, clientId).catch(() => null);
    const estado = linha && linha.estado && typeof linha.estado === "object" ? linha.estado as Record<string, unknown> : {};
    nicho = porId(estado.nicho && typeof estado.nicho === "object" ? (estado.nicho as { id?: unknown }).id : null);
  }
  if (!nicho) {
    const { data } = await servico.from("ads_planos").select("estrutura").eq("client_id", clientId).not("estrutura->>nicho", "is", null).order("atualizado_em", { ascending: false }).limit(1);
    const e = ((data ?? [])[0] as { estrutura?: Record<string, unknown> } | undefined)?.estrutura;
    nicho = porId(e?.nicho);
  }
  let ganchos: VendaDaCopy["ganchos"] = [];
  let aviso: string | null = null;
  try {
    const { data, error } = await servico.from("ganchos_vencedores").select("*").eq("formato", "anuncio").limit(MAX_GANCHOS_LIDOS);
    if (error) aviso = "Banco de ganchos vencedores ainda indisponível: a copy saiu sem os exemplos dele.";
    else ganchos = ganchosParaACopy(data ?? [], nicho ? { id: nicho.id, nome: nicho.nome } : null);
  } catch {
    aviso = "Banco de ganchos vencedores ainda indisponível: a copy saiu sem os exemplos dele.";
  }
  const n: NichoDaCopy | null = nicho ? { id: nicho.id, nome: nicho.nome, dores: nicho.dores, desejos: nicho.desejos, ganchos: nicho.ganchos, riscos_de_politica: nicho.riscos_de_politica } : null;
  return { venda: { nicho: n, ganchos }, aviso };
}

/**
 * O texto escrito na imagem da referência: o já lido (ficha.texto_lido) ou a
 * leitura com o leitor barato (padrão de leitura, raciocínio baixo), gravada
 * na ficha para não cobrar de novo. Sem imagem: null, sem custo.
 */
async function textoLidoDaReferenciaAds(servico: SupabaseClient, chamador: Chamador, clientId: string, ref: LinhaReferencia, forcar = false): Promise<{ lido: TextoLido | null; custo: number; saldo: number | null }> {
  const ficha = (ref.ficha ?? {}) as Record<string, unknown>;
  const ja = forcar ? null : textoLidoDaFicha(ficha);
  if (ja) return { lido: ja, custo: 0, saldo: null };
  const imagens = await imagensDaReferencia(servico, clientId, ref);
  if (!imagens.length) return { lido: null, custo: 0, saldo: null };
  const { modelo, raciocinio } = await resolverModelo(undefined, undefined, "leitura", "low");
  const copyDoAnuncio = ref.ad_id ? [ficha.gancho_verbal, ficha.texto_apoio].filter((x) => typeof x === "string" && x).join(" ") : null;
  const r = await lerTextoDaReferencia(async (q) => {
    const s = await chamarTexto({
      timeoutMs: TIMEOUT_TEXTO_ADS_MS,
      clientId,
      tarefa: TAREFA,
      agente: AGENTE_LEITOR,
      modeloId: modelo.id,
      sistema: SISTEMA_DO_LEITOR_DE_TEXTO,
      mensagens: [{ papel: "usuario", conteudo: q.texto, imagens: q.imagens }],
      raciocinio,
      esquemaJson: ESQUEMA_TEXTO_DA_REFERENCIA,
      referencia: { tipo: REF_REFERENCIA, id: ref.id },
      criadoPor: chamador.userId,
    });
    return { json: s.json, custoUsd: s.custoUsd, saldoUsd: s.saldoUsd, modeloId: s.modeloId };
  }, imagens, { titulo: ref.titulo, copyDoAnuncio });
  if (r.lido) {
    await gravarReferencia(servico, ref, { ficha: { ...ficha, texto_lido: r.lido } }).catch((e) => registrarFalha("mesa-ads: texto lido da referência não gravado", e, { referencia_id: ref.id }));
  }
  return { lido: r.lido, custo: r.custoUsd, saldo: r.saldoUsd };
}

type ReplicacaoAds = { ref: LinhaReferencia; fidelidade: FidelidadeAds; lido: TextoLido | null; bloco: string };

/**
 * A referência a replicar (com Fidelidade): lê o texto da imagem quando
 * ainda não foi lido. Leitura que falha não derruba a produção: segue a ficha,
 * com aviso. Sem fidelidade ou sem referência: null.
 */
async function replicacaoDaReferencia(
  servico: SupabaseClient,
  chamador: Chamador,
  clientId: string,
  refId: unknown,
  fidelidadeBruta: unknown,
): Promise<{ rep: ReplicacaoAds | null; custo: number; saldo: number | null; aviso: string | null }> {
  const fidelidade = fidelidadeAds(fidelidadeBruta) ?? (refId ? "proximo" : null);
  if (!fidelidade || typeof refId !== "string" || !UUID.test(refId)) return { rep: null, custo: 0, saldo: null, aviso: null };
  let ref: LinhaReferencia;
  try {
    ref = await carregarReferencia(servico, clientId, refId);
  } catch (e) {
    if (!(e instanceof ErroHttp)) throw e;
    return { rep: null, custo: 0, saldo: null, aviso: `A referência escolhida não foi achada para este cliente (${e.message}): segui sem ela.` };
  }
  let lido: TextoLido | null = null;
  let custo = 0;
  let saldo: number | null = null;
  let aviso: string | null = null;
  try {
    const t = await textoLidoDaReferenciaAds(servico, chamador, clientId, ref);
    lido = t.lido;
    custo = t.custo;
    saldo = t.saldo;
    if (!lido) aviso = `A referência "${ref.titulo}" não tem imagem com texto lido: segui a ficha dela.`;
  } catch (e) {
    registrarFalha("mesa-ads: leitura do texto da referência falhou (segue a ficha)", e, { referencia_id: ref.id });
    aviso = `Não consegui ler o texto da imagem de "${ref.titulo}": segui a ficha dela.`;
  }
  return { rep: { ref, fidelidade, lido, bloco: blocoDaReplicacao({ fidelidade, titulo: ref.titulo, lido, ficha: ref.ficha }) }, custo, saldo, aviso };
}

/**
 * Mundo real do assunto: as marcas citadas e, quando o assunto é tutorial ou
 * marca real, UMA pesquisa com busca web (leitor barato, custo contado).
 * Pesquisa que falha segue sem fatos, com aviso (a copy não cita passo nem botão).
 */
async function mundoRealDoAssunto(
  chamador: Chamador,
  clientId: string,
  assunto: string,
  pesquisar: boolean,
  referencia: { tipo: string; id: string },
): Promise<{ entidades: MarcaReal[]; pesquisa: PesquisaReal | null; custo: number; saldo: number | null; aviso: string | null }> {
  const entidades = entidadesReais(assunto);
  if (!pesquisar || !precisaPesquisar(assunto)) return { entidades, pesquisa: null, custo: 0, saldo: null, aviso: null };
  try {
    const { modelo, raciocinio } = await resolverModelo(undefined, undefined, "leitura", "low");
    const r = await pesquisarFatosReais(async (q) => {
      const s = await chamarTexto({
        timeoutMs: TIMEOUT_TEXTO_ADS_MS,
        clientId,
        tarefa: TAREFA,
        agente: AGENTE_LEITOR,
        modeloId: modelo.id,
        sistema: SISTEMA_DA_PESQUISA,
        mensagens: [{ papel: "usuario", conteudo: q.texto }],
        raciocinio,
        pesquisaWeb: true,
        esquemaJson: ESQUEMA_PESQUISA_REAL,
        referencia,
        criadoPor: chamador.userId,
      });
      return { json: s.json, custoUsd: s.custoUsd, saldoUsd: s.saldoUsd, fontes: s.fontes };
    }, { assunto, entidades, tutorial: pedeTutorial(assunto) });
    return { entidades, pesquisa: r.pesquisa, custo: r.custoUsd, saldo: r.saldoUsd, aviso: null };
  } catch (e) {
    registrarFalha("mesa-ads: pesquisa do mundo real falhou (segue sem fatos pesquisados)", e, { client_id: clientId });
    return { entidades, pesquisa: null, custo: 0, saldo: null, aviso: "A pesquisa na web não respondeu: a copy não cita passo, botão nem número de app." };
  }
}

/** Logos reais das marcas citadas no texto e no assunto (Simple Icons e Wikimedia Commons; grátis). */
async function logosDoTexto(textoDoCriativo: string, doAssunto: MarcaReal[]): Promise<LogoReal[]> {
  const marcas: MarcaReal[] = [];
  for (const m of [...doAssunto, ...entidadesReais(textoDoCriativo)]) if (!marcas.some((x) => x.id === m.id)) marcas.push(m);
  if (!marcas.length) return [];
  return await resolverLogosReais((url) => buscarJson(url), marcas).catch((e) => (registrarFalha("mesa-ads: logos reais não resolvidos", e), [] as LogoReal[]));
}

/** As regras da arte com o mundo real: logo de terceiro entra por código e os nomes exatos da tela. */
function regrasDoMundoRealParaArte(logos: LogoReal[], pesquisa: PesquisaReal | null): string {
  return [
    regraDosLogosParaArte(logos),
    pesquisa && pesquisa.nomes_exatos.length ? `TELA DE APP (recrie idêntica, com estes nomes exatos): ${pesquisa.nomes_exatos.join(", ")}.` : "",
  ].filter(Boolean).join("\n\n");
}

/**
 * A reescrita ÚNICA das variações reprovadas (02/10): a mesma conversa (o
 * pedido e a resposta) e o pedido da reescrita, no mesmo esquema. Chamada no
 * máximo uma vez por pedido (reescreverReprovadas), nunca em laço.
 */
async function chamarReescrita(e: {
  clientId: string;
  modeloId: string;
  objetivo: unknown;
  raciocinio: string | undefined;
  pedido: string;
  escritas: Record<string, unknown>[];
  pedidoDaReescrita: string;
  /** true: o esquema do refino (copy_variar); false: o da produção e da troca. */
  variar: boolean;
  referencia: { tipo: string; id: string };
  criadoPor: string;
  /** O bloco da base do agente da chamada original (mesmo sistema na reescrita); vazio = nada. */
  base?: string;
}): Promise<{ variacoes: Record<string, unknown>[]; custo: number; saldo: number }> {
  const r = await chamarTexto({
    timeoutMs: TIMEOUT_TEXTO_ADS_MS,
    clientId: e.clientId,
    tarefa: TAREFA,
    agente: AGENTE,
    modeloId: e.modeloId,
    sistema: sistemaDoEstrategista("copy", e.objetivo) + (e.base ? `\n\n${e.base}` : ""),
    mensagens: [{ papel: "usuario", conteudo: e.pedido }, { papel: "agente", conteudo: JSON.stringify({ variacoes: e.escritas }).slice(0, 20000) }, { papel: "usuario", conteudo: e.pedidoDaReescrita }],
    raciocinio: e.raciocinio,
    esquemaJson: e.variar ? ESQUEMA_VARIAR : ESQUEMA_COPIES,
    referencia: e.referencia,
    criadoPor: e.criadoPor,
  });
  const novas = (r.json as Record<string, unknown> | undefined)?.variacoes;
  return { variacoes: Array.isArray(novas) ? novas as Record<string, unknown>[] : [], custo: r.custoUsd, saldo: r.saldoUsd };
}

/** Texto inteiro de uma variação bruta (para achar marca citada e conferir). */
function textoDaVariacao(v: VariacaoBruta): string {
  const carrossel = Array.isArray(v.carrossel) ? (v.carrossel as Record<string, unknown>[]).map((c) => String(c?.texto_exato ?? "")).join("\n") : "";
  return [v.texto_principal, v.texto_principal_longo, v.titulo, v.descricao, v.headline_arte, v.apoio_arte, v.cta_arte, carrossel].filter((x) => typeof x === "string" && x).join("\n");
}

/** O que fica na copy do criativo sobre a conferência da casa (aviso, ângulo e se foi reescrita). */
function conferenciaParaGravar(angulo: AnguloDeVenda | null, conf: ConferenciaDoAnuncio, reescrita: boolean) {
  return { reprovada: conf.reprovada, reescrita, motivos: conf.motivos.map((m) => m.texto), citados: conf.citados.slice(0, 8), resumo: resumoDaConferencia(angulo, conf, reescrita) };
}

// ------------------------------------------------------------ ações

/** briefing_sugerir { client_id, modelo_id?, raciocinio? } -> { sugestao, lacunas, observacoes, custo_usd, saldo_usd } */
async function briefingSugerir(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const clientId = String(corpo.client_id ?? "");
  await exigirAcessoAoCliente(chamador, clientId);
  const [ctx, atual, baseAds] = await Promise.all([
    montarContextoAds(servico, clientId, marcaDoPedido(servico, clientId, corpo)),
    carregarBriefing(servico, clientId),
    // Base do gestor de ads: lida junto com o contexto (sem ficha, o sistema sai igual).
    baseDoAgente(servico, {
      agente: "ads.gestor",
      clientId,
      pedido: "Briefing de performance do cliente para anúncios na Meta: oferta, público, situações, objeções, provas e objetivo da campanha.",
      tarefa: TAREFA,
      referencia: { tipo: REF_CLIENTE, id: clientId },
      criadoPor: chamador.userId,
    }),
  ]);
  const { modelo, raciocinio } = await resolverModelo(corpo.modelo_id, corpo.raciocinio, "estrategista");
  const pedido = `DADOS REAIS DO CLIENTE (JSON, lidos do painel agora; null ou vazio = não existe):
${JSON.stringify({ ...ctx.dados, briefing_atual: resumoDoBriefing(atual) }, null, 1)}

TAREFA: proponha o briefing de performance deste cliente para anúncios na Meta.
- Preencha só o que os dados sustentam. Cada situação, objeção e prova leva a fonte exata (ex.: "dossiê v3", "contexto consolidado", "anúncio 1234 com 18 mensagens em 30 dias"). Sem fonte, não entra.
- Preço, condição, garantia e prova só se aparecem nos dados. autorizado = true só quando o dado diz que o uso foi autorizado.
- O que faltar vira null no campo e uma linha em lacunas, dizendo o que perguntar ao cliente.
- observacoes: o que as métricas de anúncio mostram (ou que não há métricas).`;
  const s = await chamarTexto({
    timeoutMs: TIMEOUT_TEXTO_ADS_MS,
    clientId,
    tarefa: TAREFA,
    agente: AGENTE,
    modeloId: modelo.id,
    sistema: sistemaDoEstrategista("oferta") + (baseAds.bloco ? `\n\n${baseAds.bloco}` : ""),
    metodo: await metodoDoEstrategista(servico, "gerar"),
    mensagens: [{ papel: "usuario", conteudo: pedido }],
    raciocinio,
    esquemaJson: ESQUEMA_SUGESTAO,
    referencia: { tipo: REF_CLIENTE, id: clientId },
    criadoPor: chamador.userId,
  });
  const r = (s.json ?? {}) as Record<string, unknown>;
  return json({
    sugestao: normalizarBriefing(r),
    lacunas: (Array.isArray(r.lacunas) ? r.lacunas : []).map((l) => texto(l, 400)).filter(Boolean),
    observacoes: texto(r.observacoes, 3000),
    custo_usd: s.custoUsd,
    saldo_usd: s.saldoUsd,
  });
}

/** briefing_salvar { client_id, briefing } -> { briefing } (nova versão atual). */
async function briefingSalvar(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const clientId = String(corpo.client_id ?? "");
  await exigirAcessoAoCliente(chamador, clientId);
  if (!corpo.briefing || typeof corpo.briefing !== "object") throw new ErroHttp(400, "briefing_vazio", "Envie o briefing para salvar.");
  const b = normalizarBriefing(corpo.briefing as Record<string, unknown>);
  const { data: ultimos, error: erroLer } = await servico.from("ads_briefings").select("id, versao, atual").eq("client_id", clientId).order("versao", { ascending: false }).limit(1);
  if (erroLer) throw new ErroHttp(503, "briefing_indisponivel", "Não foi possível ler o briefing atual.");
  const ultimo = ((ultimos as { id: string; versao: number; atual: boolean }[] | null) ?? [])[0];
  const { data: anteriores } = await servico.from("ads_briefings").update({ atual: false }).eq("client_id", clientId).eq("atual", true).select("id");
  const { data, error } = await servico
    .from("ads_briefings")
    .insert({ client_id: clientId, versao: (ultimo?.versao ?? 0) + 1, atual: true, ...b, criado_por: chamador.userId })
    .select("*")
    .single();
  if (error || !data) {
    // Devolve o posto de atual a quem tinha.
    const ids = ((anteriores as { id: string }[] | null) ?? []).map((x) => x.id);
    if (ids.length) await servico.from("ads_briefings").update({ atual: true }).eq("client_id", clientId).in("id", ids.slice(0, 1));
    throw new ErroHttp(503, "briefing_nao_salvo", "Não foi possível salvar o briefing.");
  }
  return json({ briefing: data });
}

/** Baixa uma imagem do bucket mesa (png, jpeg ou webp, até 12 MB). */
async function imagemDoMesa(servico: SupabaseClient, caminho: string, nome: string): Promise<ImagemEntrada | null> {
  const { data, error } = await servico.storage.from("mesa").download(caminho);
  if (error || !data) return null;
  const bytes = new Uint8Array(await data.arrayBuffer());
  const mime = mimeDaImagem(bytes);
  return mime && bytes.byteLength <= MAX_BYTES_IMAGEM ? { bytes, mime, nome: `${nome}.${mime.split("/")[1]}` } : null;
}

/**
 * Imagens da referência para o leitor (até 3): o print da equipe, a galeria
 * guardada na abertura e, sem nada disso, o link público (busca segura).
 * Caminho só da pasta do cliente ou das pastas compartilhadas da agência.
 */
async function imagensDaReferencia(
  servico: SupabaseClient,
  clientId: string,
  ref: { client_id: string | null; storage_path: string | null; url: string | null; ficha?: Record<string, unknown> | null },
): Promise<ImagemEntrada[]> {
  const caminhos: string[] = [];
  if (caminhoPermitido(ref, clientId, ref.storage_path)) caminhos.push(ref.storage_path);
  const galeria = Array.isArray(ref.ficha?.galeria) ? ref.ficha!.galeria as { caminho?: unknown }[] : [];
  for (const g of galeria) if (caminhoPermitido(ref, clientId, g?.caminho) && !caminhos.includes(g.caminho as string)) caminhos.push(g.caminho as string);
  const imagens: ImagemEntrada[] = [];
  for (const c of caminhos.slice(0, 3)) {
    const img = await imagemDoMesa(servico, c, `referencia-${imagens.length + 1}`);
    if (img) imagens.push(img);
  }
  if (imagens.length || !ref.url) return imagens;
  const tipo = urlPublicaSegura(ref.url) ? tipoDoLink(new URL(ref.url)) : null;
  if (tipo !== "imagem") return imagens;
  const b = await buscarSeguro(ref.url, { maxBytes: MAX_BYTES_IMAGEM, aceitar: "image/webp,image/png,image/jpeg;q=0.9,image/*;q=0.5" });
  const mime = b ? mimeDaImagem(b.bytes) : null;
  if (b && mime) imagens.push({ bytes: b.bytes, mime, nome: `referencia.${mime.split("/")[1]}` });
  return imagens;
}

/**
 * referencia_ler { client_id, referencia_id, modelo_id?, raciocinio? } -> { referencia, custo_usd, saldo_usd }
 * v2: aceita a biblioteca da agência (grava a ficha nela); abre a referência
 * antes se ainda não foi aberta; lê imagens, página, copy e métricas reais.
 */
async function referenciaLer(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const clientId = String(corpo.client_id ?? "");
  await exigirAcessoAoCliente(chamador, clientId);
  let ref = await carregarReferencia(servico, clientId, corpo.referencia_id);
  // Sem abertura ainda: enriquece primeiro (galeria, página, copy do anúncio), sem IA.
  if (!ref.ficha.aberta_em) {
    ref = (await abrirReferenciaInterna(servico, clientId, ref, false)).referencia;
    ref.ficha = (ref.ficha ?? {}) as Record<string, unknown>;
  }
  const imagens = await imagensDaReferencia(servico, clientId, ref);
  const pagina = (ref.ficha.pagina ?? null) as PaginaRef | null;
  const m = (ref.metricas ?? {}) as Record<string, unknown>;
  const metricasReais = ref.ad_id && Object.keys(m).length
    ? { gasto: m.gasto ?? null, impressoes: m.impressoes ?? null, cliques_saida: m.cliques_saida ?? null, ctr_saida_pct: m.ctr_saida_pct ?? null, resultados: m.resultados ?? null, resultados_por_tipo: m.resultados_por_tipo ?? null, custo_por_resultado: m.custo_por_resultado ?? null, periodo: [m.inicio ?? null, m.fim ?? null] }
    : null;
  const copyDoAnuncio = ref.ad_id
    ? { titulo: ref.ficha.gancho_verbal ?? null, texto: ref.ficha.texto_apoio ?? null, descricao: ref.ficha.descricao_anuncio ?? null, cta: ref.ficha.cta ?? null, destino: ref.ficha.destino ?? null }
    : null;
  if (!imagens.length && !pagina && !copyDoAnuncio) {
    throw new ErroHttp(422, "referencia_sem_imagem", "Não consegui abrir a imagem nem a página desta referência (o link pode ter expirado ou o site bloqueou). Suba o print na referência e tente de novo.");
  }

  const { modelo, raciocinio } = await resolverModelo(corpo.modelo_id, corpo.raciocinio, "leitura", "low");
  const contexto = [
    `Referência: "${ref.titulo}"${ref.url ? ` (${ref.url})` : ""}. Origem: ${ref.client_id ? (ref.ad_id ? "anúncio próprio do cliente" : "referência do cliente") : "biblioteca da agência"}. Evidência atual: ${ref.evidencia} (a leitura não muda a evidência).`,
    pagina ? `PÁGINA DO LINK (lida pelo painel): ${JSON.stringify(pagina).slice(0, 5000)}` : "",
    copyDoAnuncio ? `COPY DO ANÚNCIO (como a Meta devolveu): ${JSON.stringify(copyDoAnuncio)}` : "",
    metricasReais ? `MÉTRICAS REAIS DO ANÚNCIO (somadas pelo painel em ads_creative_daily; são fato, não leitura da imagem): ${JSON.stringify(metricasReais)}` : "",
    imagens.length ? `Preencha a ficha a partir das ${imagens.length} imagem(ns) anexa(s) e do contexto acima.` : "Não há imagem: preencha só o que a página ou a copy permitem e deixe null o resto; diga em limites que a leitura foi sem imagem.",
  ].filter(Boolean).join("\n\n");
  const s = await chamarTexto({
    timeoutMs: TIMEOUT_TEXTO_ADS_MS,
    clientId,
    tarefa: TAREFA,
    agente: AGENTE_LEITOR,
    modeloId: modelo.id,
    sistema: SISTEMA_DO_LEITOR,
    mensagens: [{ papel: "usuario", conteudo: contexto, imagens: imagens.length ? imagens : undefined }],
    raciocinio,
    esquemaJson: ESQUEMA_FICHA,
    referencia: { tipo: REF_REFERENCIA, id: ref.id },
    criadoPor: chamador.userId,
  });
  const r = (s.json ?? {}) as Record<string, unknown>;
  const campos = [
    "tipo", "plataforma", "formato", "situacao", "motivacao", "estagio", "gancho_visual", "gancho_verbal", "texto_apoio", "argumento",
    "prova", "limite_da_prova", "objecao", "cta", "destino", "o_que_transportar", "o_que_substituir", "metricas_visiveis",
  ];
  const ficha: Record<string, unknown> = { ...(ref.ficha ?? {}) };
  for (const c of campos) {
    const v = textoOuNulo(r[c], 1200);
    // A copy real do anúncio (vinda da Meta) não é trocada pela leitura.
    if (copyDoAnuncio && ["gancho_verbal", "texto_apoio", "cta", "destino"].includes(c) && !vazio(ficha[c])) continue;
    ficha[c] = v;
  }
  ficha.observado = texto(r.observado, 3000);
  ficha.inferido = texto(r.inferido, 3000);
  // Frente CR: estilo lido (só id válido); o anúncio próprio com métrica passa a contar na ordem dos estilos.
  ficha.estilo_visual = estiloConhecido(r.estilo_visual) ?? (typeof ficha.estilo_visual === "string" ? ficha.estilo_visual : null);
  ficha.mecanismo = texto(r.mecanismo, 600);
  ficha.limites = texto(r.limites, 1200);
  ficha.lido_em = new Date().toISOString();
  ficha.lido_por_modelo = s.modeloId;
  ficha.lido_com = { imagens: imagens.length, pagina: !!pagina, copy_do_anuncio: !!copyDoAnuncio, metricas_reais: !!metricasReais };
  const tags = [...new Set([...(ref.tags ?? []), ...(Array.isArray(r.tags) ? r.tags : []).map((t) => texto(t, 40).toLowerCase()).filter(Boolean)])].slice(0, 20);
  let gravada: LinhaReferencia;
  try {
    gravada = await gravarReferencia(servico, ref, {
      ficha,
      mecanismo: texto(r.mecanismo, 600) || null,
      tags,
      formato: ref.formato ?? textoOuNulo(r.formato, 60),
      plataforma: ref.plataforma ?? textoOuNulo(r.plataforma, 60),
      titulo: ref.titulo || texto(r.titulo, 200) || "Referência",
    });
  } catch {
    throw new ErroHttp(503, "ficha_nao_salva", "A leitura foi feita, mas a ficha não foi salva.", { uso_id: s.usoId });
  }
  return json({ referencia: gravada, custo_usd: s.custoUsd, saldo_usd: s.saldoUsd });
}

/** Métricas de um anúncio no formato guardado na referência. */
function metricasDaReferencia(m: Metricas) {
  return { ...m, fonte: "ads_creative_daily", somado_em: new Date().toISOString() };
}

/**
 * referencias_importar_proprias { client_id }
 * -> { importadas, atualizadas, falhas, e3, imagens_baixadas, imagens_pendentes, avisos, referencias, custo_usd: 0 } (grátis, sem IA).
 * v2: preenche copy, CTA e destino a partir do raw da Meta e baixa a imagem
 * para o bucket mesa (o link da Meta expira), até o limite por importação.
 */
async function referenciasImportarProprias(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const clientId = String(corpo.client_id ?? "");
  await exigirAcessoAoCliente(chamador, clientId);
  const anuncios = await lerAnunciosDoCliente(servico, clientId, true);
  if (!anuncios.length) return json({ importadas: 0, atualizadas: 0, falhas: 0, e3: 0, imagens_baixadas: 0, imagens_pendentes: 0, avisos: [], referencias: [], custo_usd: 0 });
  const diarias = porAnuncio(await lerDiarias(servico, clientId, { adIds: anuncios.map((a) => a.ad_id) }));
  const { data: existentes, error } = await servico.from("ads_referencias").select("id, ad_id, evidencia, ficha, storage_path").eq("client_id", clientId).not("ad_id", "is", null);
  if (error) throw new ErroHttp(503, "referencias_indisponiveis", "Não foi possível ler as referências do cliente.");
  type Existente = { id: string; ad_id: string; evidencia: string; ficha: Record<string, unknown> | null; storage_path: string | null };
  const jaTem = new Map(((existentes as Existente[] | null) ?? []).map((e) => [e.ad_id, e]));

  // A tabela tem índice único parcial (client_id, ad_id): upsert do PostgREST não o
  // enxerga, então atualiza quem existe e insere quem falta.
  const novas: Record<string, unknown>[] = [];
  const atualizar: { id: string; campos: Record<string, unknown> }[] = [];
  const copias = new Map<string, ReturnType<typeof extrairCopyDoRaw>>();
  let e3 = 0;
  for (const a of anuncios) {
    const m = somarMetricas(diarias.get(a.ad_id) ?? []);
    const anterior = jaTem.get(a.ad_id);
    const evidencia = evidenciaDaImportacao(m, anterior?.evidencia);
    if (evidencia === "E3" || evidencia === "E4") e3++;
    const copy = extrairCopyDoRaw(a.raw, a);
    copias.set(a.ad_id, copy);
    // Só o que a Meta devolveu do anúncio (observado); a leitura completa vem do leitor.
    const daMeta: Record<string, unknown> = {
      observado: [copy.titulo ? `Título: ${copy.titulo}` : "", copy.corpo ? `Texto: ${copy.corpo}` : "", copy.descricao ? `Descrição: ${copy.descricao}` : "", copy.cta ? `Botão: ${copy.cta}` : "", copy.destino ? `Destino: ${copy.destino}` : ""].filter(Boolean).join("\n") || null,
      gancho_verbal: copy.titulo,
      texto_apoio: copy.corpo,
      descricao_anuncio: copy.descricao,
      cta: copy.cta,
      destino: copy.destino,
    };
    // Na atualização, título, print (storage_path) e ficha que a equipe ajustou ficam como estão.
    const campos: Record<string, unknown> = {
      url: copy.imagem_url || copy.miniatura_url || null,
      origem: "anuncio_proprio",
      plataforma: "meta",
      formato: copy.video_id ? "video" : "imagem",
      evidencia,
      metricas: metricasDaReferencia(m),
    };
    if (anterior) {
      const ficha: Record<string, unknown> = { ...(anterior.ficha ?? {}) };
      let mudou = false;
      for (const [k, v] of Object.entries(daMeta)) {
        if (vazio(ficha[k]) && !vazio(v)) {
          ficha[k] = v;
          mudou = true;
        }
      }
      atualizar.push({ id: anterior.id, campos: mudou ? { ...campos, ficha } : campos });
    } else {
      novas.push({
        ...campos,
        titulo: texto(a.ad_name, 200) || texto(copy.titulo, 200) || `Anúncio ${a.ad_id}`,
        storage_path: null,
        client_id: clientId,
        ad_id: a.ad_id,
        ficha: daMeta,
        criado_por: chamador.userId,
      });
    }
  }
  const semImagem: { id: string; ad_id: string }[] = [];
  if (novas.length) {
    const { data: inseridas, error: erroInserir } = await servico.from("ads_referencias").insert(novas).select("id, ad_id");
    if (erroInserir) throw new ErroHttp(503, "referencias_nao_importadas", "Não foi possível importar os anúncios do cliente.");
    semImagem.push(...((inseridas as { id: string; ad_id: string }[] | null) ?? []));
  }
  let falhas = 0;
  for (const u of atualizar) {
    const { error: e } = await servico.from("ads_referencias").update(u.campos).eq("id", u.id).eq("client_id", clientId);
    if (e) falhas++;
  }
  if (falhas && falhas === atualizar.length && !novas.length) throw new ErroHttp(503, "referencias_nao_atualizadas", "Não foi possível atualizar as referências dos anúncios.");
  for (const e of jaTem.values()) if (!e.storage_path) semImagem.push({ id: e.id, ad_id: e.ad_id });

  // Imagens: o link da Meta expira, então a imagem vai para o bucket mesa (limite por vez e relógio).
  const avisos: string[] = [];
  const agora = semImagem.slice(0, MAX_IMAGENS_POR_IMPORTACAO);
  let baixadas = 0;
  let naoAbriram = 0;
  let foraDoTempo = 0;
  await emParalelo(agora, DOWNLOADS_EM_PARALELO, async (x) => {
    if (restanteMs(chamador) < 60_000) {
      foraDoTempo++;
      return;
    }
    const copy = copias.get(x.ad_id);
    let guardada: { caminho: string } | null = null;
    for (const fonte of [copy?.imagem_url, copy?.miniatura_url].filter((f): f is string => !!f)) {
      guardada = await guardarImagem(servico, fonte, `${clientId}/ads-proprios/${idSeguro(x.ad_id)}`);
      if (guardada) break;
    }
    if (!guardada) {
      naoAbriram++;
      return;
    }
    const { error: e } = await servico.from("ads_referencias").update({ storage_path: guardada.caminho }).eq("id", x.id).eq("client_id", clientId).is("storage_path", null);
    if (e) naoAbriram++;
    else baixadas++;
  });
  const pendentes = semImagem.length - baixadas - naoAbriram;
  if (naoAbriram) avisos.push(`${naoAbriram} imagem(ns) da Meta não abriram (link expirado): sincronize a conta e importe de novo.`);
  if (pendentes > 0 || foraDoTempo) avisos.push(`${Math.max(pendentes, foraDoTempo)} imagem(ns) ficaram para a próxima importação.`);
  const { data: referencias } = await servico.from("ads_referencias").select("*").eq("client_id", clientId).eq("origem", "anuncio_proprio").order("criado_em", { ascending: false }).limit(500);
  return json({
    importadas: novas.length,
    atualizadas: atualizar.length - falhas,
    falhas,
    e3,
    imagens_baixadas: baixadas,
    imagens_pendentes: Math.max(0, pendentes),
    avisos,
    referencias: referencias ?? [],
    custo_usd: 0,
  });
}

type ReferenciaResumo = { id: string; client_id: string | null; titulo: string; mecanismo: string | null; evidencia: string; destaque: boolean; origem: string; tags: string[]; ficha: Record<string, unknown>; metricas: Record<string, unknown> | null };

/** Referências para o plano: do cliente (destaque primeiro, evidência mais alta) e da biblioteca da agência. */
async function referenciasParaOPlano(servico: SupabaseClient, clientId: string): Promise<ReferenciaResumo[]> {
  const colunas = "id, client_id, titulo, mecanismo, evidencia, destaque, origem, tags, ficha, metricas";
  const [doCliente, daAgencia] = await Promise.all([
    servico.from("ads_referencias").select(colunas).eq("client_id", clientId).eq("ativa", true)
      .order("destaque", { ascending: false }).order("evidencia", { ascending: false }).order("criado_em", { ascending: false }).limit(25),
    servico.from("ads_referencias").select(colunas).is("client_id", null).eq("ativa", true)
      .order("destaque", { ascending: false }).order("criado_em", { ascending: true }).limit(40),
  ]);
  return [...((doCliente.data as ReferenciaResumo[] | null) ?? []), ...((daAgencia.data as ReferenciaResumo[] | null) ?? [])];
}

const resumoDaReferencia = (r: ReferenciaResumo) => {
  const f = r.ficha ?? {};
  return {
    id: r.id,
    de: r.client_id ? "cliente" : "biblioteca_da_agencia",
    destaque: r.destaque,
    titulo: r.titulo,
    evidencia: r.evidencia,
    mecanismo: r.mecanismo || f.mecanismo || null,
    gancho_visual: f.gancho_visual ?? null,
    gancho_verbal: f.gancho_verbal ?? null,
    aplicacao: f.aplicacao ?? f.o_que_transportar ?? null,
    limite: f.limite ?? f.limites ?? null,
    metricas: r.metricas && Object.keys(r.metricas).length ? r.metricas : null,
    tags: r.tags,
  };
};

/** Oferta de ads_ofertas no formato do contrato (Oferta). */
type LinhaOferta = {
  id: string;
  client_id: string;
  briefing_id: string | null;
  conversa_id: string | null;
  nome: string;
  oferta: Record<string, unknown>;
  jev: Record<string, unknown> | null;
  status: string;
  criado_em: string;
  atualizado_em: string;
};

function ofertaDaLinha(l: LinhaOferta) {
  const o = (l.oferta ?? {}) as Record<string, unknown>;
  const lista = (v: unknown) => (Array.isArray(v) ? v.map((x) => String(x)).filter(Boolean) : []);
  return {
    id: l.id,
    nome: l.nome,
    para_quem: String(o.para_quem ?? ""),
    promessa: String(o.promessa ?? ""),
    mecanismo: String(o.mecanismo ?? ""),
    entregaveis: lista(o.entregaveis),
    bonus: lista(o.bonus),
    garantia: (o.garantia as string | null) ?? null,
    urgencia_real: (o.urgencia_real as string | null) ?? null,
    ancoragem: (o.ancoragem as string | null) ?? null,
    cta: String(o.cta ?? ""),
    provas_necessarias: lista(o.provas_necessarias),
    riscos: lista(o.riscos),
    /** v3: "contexto" quando montada em código a partir do contexto do cliente. */
    origem: typeof o.origem === "string" ? o.origem : null,
    fontes: o.fontes && typeof o.fontes === "object" ? o.fontes as Record<string, string> : null,
    lacunas: lista(o.lacunas),
    status: l.status,
    jev: (l.jev ?? null) as { clareza: number | null; forca: number | null; risco_politica: number | null; alerta_politica: boolean } | null,
    briefing_id: l.briefing_id,
    conversa_id: l.conversa_id,
    criado_em: l.criado_em,
    atualizado_em: l.atualizado_em,
  };
}

async function carregarOferta(servico: SupabaseClient, clientId: string, id: unknown): Promise<LinhaOferta> {
  const oid = String(id ?? "");
  if (!UUID.test(oid)) throw new ErroHttp(400, "oferta_id_invalido", "oferta_id precisa ser um UUID.");
  const { data, error } = await servico.from("ads_ofertas").select("*").eq("id", oid).eq("client_id", clientId).maybeSingle();
  if (error) throw new ErroHttp(503, "oferta_indisponivel", "Não foi possível ler a oferta.");
  if (!data) throw new ErroHttp(404, "oferta_inexistente", "Oferta não encontrada para este cliente.");
  return data as LinhaOferta;
}

type ReferenciaCompleta = ReferenciaResumo & { url: string | null; storage_path: string | null; ad_id: string | null; formato: string | null; plataforma: string | null };

/** Exemplos escolhidos pela equipe (do cliente ou da biblioteca da agência). */
async function carregarExemplos(servico: SupabaseClient, clientId: string, bruto: unknown): Promise<ReferenciaCompleta[]> {
  const ids = [...new Set((Array.isArray(bruto) ? bruto : []).map(String).filter((x) => UUID.test(x)))].slice(0, 8);
  if (!ids.length) return [];
  const { data, error } = await servico
    .from("ads_referencias")
    .select("id, client_id, titulo, mecanismo, evidencia, destaque, origem, tags, ficha, metricas, url, storage_path, ad_id, formato, plataforma")
    .in("id", ids);
  if (error) throw new ErroHttp(503, "referencias_indisponiveis", "Não foi possível ler as referências escolhidas.");
  return ((data as ReferenciaCompleta[] | null) ?? []).filter((r) => r.client_id === null || r.client_id === clientId);
}

/** Exemplo escolhido para o prompt: mecanismo, ficha, copy e métricas reais (do código). */
function exemploParaPrompt(r: ReferenciaCompleta) {
  const f = r.ficha ?? {};
  const m = (r.metricas ?? {}) as Record<string, unknown>;
  return {
    ...resumoDaReferencia(r),
    origem: r.origem,
    anuncio_proprio: !!r.ad_id,
    situacao: f.situacao ?? null,
    motivacao: f.motivacao ?? null,
    texto_apoio: f.texto_apoio ?? null,
    argumento: f.argumento ?? null,
    prova: f.prova ?? null,
    cta: f.cta ?? null,
    estilo_visual: f.estilo_visual ?? null,
    metricas_reais: r.ad_id && Object.keys(m).length
      ? { gasto: m.gasto ?? null, impressoes: m.impressoes ?? null, resultados: m.resultados ?? null, custo_por_resultado: m.custo_por_resultado ?? null, ctr_saida_pct: m.ctr_saida_pct ?? null, periodo: [m.inicio ?? null, m.fim ?? null] }
      : null,
  };
}

/**
 * Foco em resultado (v3): ordem de teste pela conferência e regra de corte com
 * os números reais (custo tolerável do briefing ou média da conta), em código.
 */
function comFocoEmResultado(
  angulos: Angulo[],
  briefing: Briefing | null,
  objetivo: { metrica_que_decide: string } | null,
  conta: ContextoAds["conta"],
): Angulo[] {
  const tolera = numeroOuNulo((briefing?.objetivo ?? {}).custo_toleravel_brl);
  const metricaDoPlano = texto((briefing?.objetivo ?? {}).metrica_principal, 200) || null;
  const ordem = ordemDeTeste(angulos);
  return angulos
    .map((a) => ({
      ...a,
      ordem_teste: ordem.get(a.id) ?? null,
      corte: regraDeCorte({
        metrica: metricaDoPlano || a.metrica || (objetivo ? objetivo.metrica_que_decide.split(/[.(]/)[0].trim() : null),
        custoToleravel: tolera,
        custoMedioConta: conta.custo_por_resultado,
        janelaDias: a.janela_dias,
      }),
    }))
    .sort((x, y) => (x.ordem_teste ?? 99) - (y.ordem_teste ?? 99));
}

/** Resumo do foco em resultado para a estrutura do plano (a tela mostra "Testar primeiro"). */
function testarPrimeiro(angulos: Angulo[]) {
  return angulos.slice(0, 3).map((a) => ({
    angulo_id: a.id,
    ordem: a.ordem_teste ?? null,
    nome: a.nome,
    porque: a.porque_testar_primeiro || "",
    hipotese: a.hipotese,
    metrica: a.corte?.metrica ?? a.metrica,
    corte: a.corte?.texto ?? null,
  }));
}

const baseDaConta = (conta: ContextoAds["conta"], briefing: Briefing | null) => ({
  periodo_dias: 90,
  gasto: conta.gasto,
  resultados: conta.resultados,
  custo_por_resultado: conta.custo_por_resultado,
  custo_toleravel: numeroOuNulo((briefing?.objetivo ?? {}).custo_toleravel_brl),
});

const REGRA_PORQUE_TESTAR = `- porque_testar_primeiro: uma frase dizendo por que este ângulo pode mover a métrica que decide, ligada a dado real (o que a conta mostrou, a prova do briefing, a campanha do mês). Sem número inventado.`;

/** O que o cliente já rodou (títulos e começo do texto), para o Jev medir a diferenciação. */
function jaRodouDoContexto(ctx: ContextoAds): unknown[] {
  const bloco = (ctx.dados.anuncios_ultimos_90_dias ?? {}) as { com_entrega?: { titulo: string | null; texto: string | null }[] };
  return (bloco.com_entrega ?? []).slice(0, 10).map((a) => ({ titulo: a.titulo, texto: a.texto ? a.texto.slice(0, 160) : null }));
}

// ------------------------------------------------------------ frente CR: estilos pelo resultado real

/** Janela do resultado por estilo: a mesma dos 90 dias do contexto (a média da conta é a do mesmo período). */
const DIAS_DO_RESULTADO_POR_ESTILO = 90;

type EstiloSalvo = Pick<EstiloRankeado, "estilo" | "nome" | "porque" | "fonte">;

/**
 * O que cada estilo visual deu de resultado de verdade, sem IA.
 * Cliente: criativos da Mesa ligados a anúncio (estilo gravado na copy) com as
 * diárias dos últimos 90 dias, mais os anúncios próprios lidos com o estilo
 * (métrica guardada na referência). Carteira: criativos ligados de outros
 * clientes cujo plano é do mesmo nicho; sai só a soma por estilo, nenhum nome
 * de cliente. Qualquer falha de leitura vira lista vazia: a ordem cai no
 * padrão do nicho e o plano não para.
 */
async function desempenhoDosEstilos(servico: SupabaseClient, clientId: string, nichoId: string | null) {
  const vazio = { cliente: [] as ReturnType<typeof desempenhoPorEstilo>, carteira: [] as ReturnType<typeof desempenhoPorEstilo>, mediaCarteira: null as number | null };
  try {
    const desde = somarDias(hojeSaoPaulo(), -DIAS_DO_RESULTADO_POR_ESTILO);
    const [criativosQ, refsQ] = await Promise.all([
      servico.from("ads_criativos").select("ad_id, copy").eq("client_id", clientId).not("ad_id", "is", null).limit(300),
      servico.from("ads_referencias").select("ad_id, ficha, metricas").eq("client_id", clientId).not("ad_id", "is", null).limit(300),
    ]);
    const doCliente: AnuncioComEstilo[] = [];
    const ligados = ((criativosQ.data ?? []) as { ad_id: string; copy: Record<string, unknown> | null }[])
      .map((c) => ({ ad_id: String(c.ad_id), estilo: estiloConhecido(c.copy?.estilo_visual) }))
      .filter((c): c is { ad_id: string; estilo: string } => !!c.estilo);
    if (ligados.length) {
      const mapa = porAnuncio(await lerDiarias(servico, clientId, { adIds: [...new Set(ligados.map((c) => c.ad_id))], desde }));
      for (const c of ligados) if (mapa.has(c.ad_id)) doCliente.push(anuncioDasDiarias(c.ad_id, c.estilo, mapa.get(c.ad_id) ?? []));
    }
    for (const r of (refsQ.data ?? []) as { ad_id: string; ficha: Record<string, unknown> | null; metricas: Record<string, unknown> | null }[]) {
      const estilo = estiloConhecido(r.ficha?.estilo_visual);
      const a = estilo ? anuncioDaReferencia(String(r.ad_id), estilo, r.metricas) : null;
      if (a) doCliente.push(a);
    }
    const daCarteira: AnuncioComEstilo[] = [];
    if (nichoId) {
      const { data: planos } = await servico.from("ads_planos").select("id").eq("estrutura->>nicho", nichoId).neq("client_id", clientId).limit(200);
      const planoIds = ((planos ?? []) as { id: string }[]).map((p) => p.id);
      const { data: outros } = planoIds.length
        ? await servico.from("ads_criativos").select("ad_id, client_id, copy").in("plano_id", planoIds).not("ad_id", "is", null).limit(300)
        : { data: [] };
      const alvo = ((outros ?? []) as { ad_id: string; client_id: string; copy: Record<string, unknown> | null }[])
        .map((c) => ({ ad_id: String(c.ad_id), client_id: String(c.client_id), estilo: estiloConhecido(c.copy?.estilo_visual) }))
        .filter((c): c is { ad_id: string; client_id: string; estilo: string } => !!c.estilo && c.client_id !== clientId);
      if (alvo.length) {
        const linhas: (Diaria & { client_id: string })[] = [];
        for (let pagina = 0; pagina < 3; pagina++) {
          const { data, error } = await servico.from("ads_creative_daily_leitura").select(`client_id, ${COLUNAS_DIARIA}`)
            .in("ad_id", [...new Set(alvo.map((c) => c.ad_id))]).gte("day", desde).order("day").range(pagina * 1000, pagina * 1000 + 999);
          if (error) break;
          const lote = (data ?? []) as (Diaria & { client_id: string })[];
          linhas.push(...lote);
          if (lote.length < 1000) break;
        }
        for (const c of alvo) {
          const doAnuncio = linhas.filter((l) => l.ad_id === c.ad_id && l.client_id === c.client_id);
          if (doAnuncio.length) daCarteira.push(anuncioDasDiarias(`${c.client_id}:${c.ad_id}`, c.estilo, doAnuncio));
        }
      }
    }
    const carteira = desempenhoPorEstilo(daCarteira, "carteira");
    return { cliente: desempenhoPorEstilo(doCliente, "cliente"), carteira, mediaCarteira: custoMedio(carteira) };
  } catch (err) {
    console.error("[mesa-ads] resultado por estilo indisponivel", { nome: err instanceof Error ? err.name : "desconhecido" });
    return vazio;
  }
}

/** Padrões da biblioteca da agência do nicho do cliente (vão primeiro nas referências do plano). */
async function referenciasDoNicho(servico: SupabaseClient, nichoId: string | null): Promise<ReferenciaResumo[]> {
  if (!nichoId) return [];
  const { data } = await servico.from("ads_referencias").select("id, client_id, titulo, mecanismo, evidencia, destaque, origem, tags, ficha, metricas")
    .is("client_id", null).eq("ativa", true).eq("ficha->>nicho", nichoId).order("destaque", { ascending: false }).limit(20);
  return (data as ReferenciaResumo[] | null) ?? [];
}

/** O porquê do estilo do ângulo (uma linha, da ordem calculada). */
function comPorqueDoEstilo(a: Angulo, ranking: EstiloSalvo[]): Angulo {
  const p = porqueDoEstilo(a.estilo_visual, ranking);
  return p ? { ...a, porque_do_estilo: p.porque, fonte_do_estilo: p.fonte } : a;
}

/** A ordem guardada no plano (estrutura.estilos_que_convertem), para a conversa e a produção. */
function estilosSalvos(estrutura: Record<string, unknown> | null | undefined): EstiloSalvo[] {
  const lista = Array.isArray(estrutura?.estilos_que_convertem) ? (estrutura?.estilos_que_convertem as Record<string, unknown>[]) : [];
  return lista
    .map((x) => ({ estilo: String(x?.estilo ?? ""), nome: String(x?.nome ?? ""), porque: String(x?.porque ?? ""), fonte: String(x?.fonte ?? "base") as EstiloSalvo["fonte"] }))
    .filter((x) => !!estiloConhecido(x.estilo) && !!x.porque);
}

/**
 * plano_gerar { client_id, briefing_id?, pedido?, quantidade_angulos? (3 a 6), oferta_id?, objetivo?,
 *   referencia_ids?, modo? ("novo" | "variar_vencedor"), modelo_id?, raciocinio? }
 * -> { plano, lacunas, aviso, qualidade, custo_usd, saldo_usd, jev_erro }
 * Laço de qualidade ANTES de devolver: o Jev dá as 6 notas; o reprovado volta
 * ao estrategista com os motivos e é repontuado (até 2 rodadas, dentro do
 * relógio). Ordem final por pontuação; reprovados vão para estrutura.descartados.
 */
async function planoGerar(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const clientId = String(corpo.client_id ?? "");
  await exigirAcessoAoCliente(chamador, clientId);
  const briefing = await carregarBriefing(servico, clientId, corpo.briefing_id);
  if (!briefing) throw new ErroHttp(409, "sem_briefing", "Salve o briefing do cliente (etapa Oferta) antes de gerar o plano.");
  const qtd = Math.min(6, Math.max(3, Math.round(Number(corpo.quantidade_angulos) || 4)));
  // Escreve a mais e entrega os melhores pela nota do Jev (sem laço de correção).
  const qtdGerar = Math.min(8, qtd + ANGULOS_EXTRAS);
  const pedidoEquipe = texto(corpo.pedido, 2000);
  const modo = corpo.modo === "variar_vencedor" ? "variar_vencedor" : "novo";
  // v3: tom escolhido na tela; sem escolha, o pedido livre decide ("mais agressivo" vira agressivo).
  const tom: TomDoCriativo = tomValido(corpo.tom) ?? tomDoPedido(pedidoEquipe, "direto");
  if (corpo.objetivo != null && corpo.objetivo !== "" && !objetivoPorId(corpo.objetivo)) {
    throw new ErroHttp(400, "objetivo_invalido", `Objetivo desconhecido. Use um de: ${ACOES_OBJETIVO.join(", ")}.`);
  }
  const objetivo = objetivoPorId(corpo.objetivo) ?? objetivoPorId((briefing.objetivo ?? {}).acao);
  const [ofertaLinha, ctx, refs, exemplos] = await Promise.all([
    corpo.oferta_id ? carregarOferta(servico, clientId, corpo.oferta_id) : Promise.resolve(null),
    montarContextoAds(servico, clientId, marcaDoPedido(servico, clientId, corpo)),
    referenciasParaOPlano(servico, clientId),
    carregarExemplos(servico, clientId, corpo.referencia_ids),
  ]);
  if (modo === "variar_vencedor" && !exemplos.length) {
    throw new ErroHttp(400, "sem_vencedor", "Para variar um vencedor, escolha ao menos um anúncio ou referência de exemplo.");
  }
  const oferta = ofertaLinha ? ofertaDaLinha(ofertaLinha) : null;
  // Médio por padrão: o alto levava perto de 2 min só na primeira versão (Verzelo, 24/09).
  const { modelo, raciocinio } = await resolverModelo(corpo.modelo_id, corpo.raciocinio, "estrategista", "medium");
  const refsValidas = new Set([...refs.map((r) => r.id), ...exemplos.map((r) => r.id)]);
  const jaRodou = jaRodouDoContexto(ctx);

  const planoId = crypto.randomUUID();
  const achado = await nichoDoCliente(ctx, briefing, { clientId, referencia: { tipo: REF_PLANO, id: planoId }, criadoPor: chamador.userId }, corpo.nicho);
  // Frente CR: resultado real por estilo e os padrões do nicho, lidos junto com a conversa (sem IA).
  const [conversaId, desempenho, refsDoNicho, baseAds] = await Promise.all([
    abrirConversa(servico, clientId, planoId, chamador.userId),
    desempenhoDosEstilos(servico, clientId, achado.nicho?.id ?? null),
    referenciasDoNicho(servico, achado.nicho?.id ?? null).catch((e) => (registrarFalha("mesa-ads: referenciasDoNicho falhou", e), [] as ReferenciaResumo[])),
    // Base do criativo estático (os ângulos são das peças em imagem) e a do criativo em vídeo (roteiro e fala).
    basesDosCriativos(servico, {
      clientId,
      pedido: [
        `Ângulos de anúncio estático para um plano de teste${modo === "variar_vencedor" ? ", variando o vencedor escolhido" : ""}.`,
        pedidoEquipe,
        oferta ? `Oferta: ${oferta.nome}. ${oferta.promessa}` : "",
        objetivo ? `Objetivo: ${objetivo.nome}` : "",
        achado.nicho ? `Nicho: ${achado.nicho.nome}` : "",
      ].filter(Boolean).join("\n"),
      tarefa: TAREFA,
      referencia: { tipo: REF_PLANO, id: planoId },
      criadoPor: chamador.userId,
    }),
  ]);
  // Referências: as do cliente, depois os padrões do nicho dele e só então o resto da biblioteca (menos, para o pedido não crescer).
  const idsDoNicho = new Set(refsDoNicho.map((r) => r.id));
  const outrasDaAgencia = refs.filter((r) => !r.client_id && !idsDoNicho.has(r.id));
  refs.splice(0, refs.length, ...refs.filter((r) => !!r.client_id), ...refsDoNicho, ...outrasDaAgencia.slice(0, refsDoNicho.length ? 15 : 40));
  refsDoNicho.forEach((r) => refsValidas.add(r.id));
  const ranking = rankearEstilos({
    nicho: achado.nicho,
    objetivo: objetivo?.id ?? null,
    sinais: sinaisDaOferta(briefing, oferta, achado.nicho),
    cliente: desempenho.cliente,
    carteira: desempenho.carteira,
    mediaConta: ctx.conta.custo_por_resultado,
    mediaCarteira: desempenho.mediaCarteira,
  });
  const pedido = `Gere um plano de teste com ${qtd} ângulos para os anúncios deste cliente${modo === "variar_vencedor" ? ", variando o vencedor escolhido" : ""}.${pedidoEquipe ? ` Pedido da equipe: ${pedidoEquipe}` : ""}`;
  const ofertaParaPrompt = oferta ? (({ status: _s, jev: _j, briefing_id: _b, conversa_id: _c, criado_em: _ce, atualizado_em: _ae, ...o }) => o)(oferta) : null;
  const instrucao = `DADOS REAIS DO CLIENTE (JSON; null ou vazio = não existe):
${JSON.stringify(ctx.dados, null, 1)}

BRIEFING DE PERFORMANCE (versão ${briefing.versao}):
${JSON.stringify(resumoDoBriefing(briefing), null, 1)}

${achado.nicho ? textoDoNicho(achado.nicho) : "NICHO: não identificado com segurança; use o negócio descrito nos dados."}

${formatosParaOPlano()}

${rankingParaOPrompt(ranking)}

OFERTA ESCOLHIDA PARA ESTE PLANO: ${JSON.stringify(ofertaParaPrompt)}

OBJETIVO DA CAMPANHA: ${JSON.stringify(objetivo ?? null)}

${regrasDoTomParaAngulos(tom)}

EXEMPLOS ESCOLHIDOS PELA EQUIPE (métricas reais só dos anúncios próprios, lidas do painel):
${JSON.stringify(exemplos.map(exemploParaPrompt), null, 1)}

REFERÊNCIAS DISPONÍVEIS (use os ids; destaque primeiro; biblioteca_da_agencia é estudo de mecanismo, E0):
${JSON.stringify(refs.map(resumoDaReferencia), null, 1)}

TAREFA: ${pedido}
Regras dos ângulos:
- Exatamente ${qtdGerar} ângulos REALMENTE diferentes (a conferência escolhe os ${qtd} melhores): cada um combina uma situação do público, um mecanismo, uma prova e um estilo visual diferentes (vinte paráfrases não são vinte conceitos).
- Agressivo e vendedor dentro da política: o gancho tem que parar a rolagem e a peça tem que levar à ação do objetivo. Nada de "mais do mesmo" da categoria nem repetir o que o cliente já rodou.
- situacao: a cena concreta vivida pelo comprador, com a linguagem dele, ligada a uma situação do briefing.
- mecanismo e tecnica: qual das dezoito técnicas e qual mecanismo (sem citar marca de terceiros).
- prova: só prova do briefing, com a fonte; se não houver, diga "sem prova no briefing" e use demonstração ou mecanismo.
- gancho_visual: o que aparece na imagem e faz parar a rolagem (sem escurecer a foto: contraste, composição, tipografia, escala e cor); gancho_verbal: a headline curta (até ${TONS[tom].headline_max_palavras} palavras), no tom pedido.
${REGRA_PORQUE_TESTAR}
- estilo_visual: um id da lista de estilos, seguindo a ORDEM DE RESULTADO acima (os primeiros ângulos com os primeiros estilos); ângulos diferentes usam estilos diferentes. Evite estilo de risco de política alto e estilo que pede prova que o briefing não tem.
- objetivo: ${objetivo ? `"${objetivo.id}"` : "o id do objetivo que o briefing sustenta, ou null"}.
- hipotese no formato: "Acreditamos que [situação + mecanismo] aumentará [resultado], porque [evidência do público]. Vamos comparar com [base] durante [janela], mantendo [condições] e registrando [dados]."
- metrica: a métrica do negócio que decide (pelo objetivo), não só clique. janela_dias: de 3 a 60.
- formatos: entre feed_4x5, quadrado_1x1, stories_9x16 e carrossel (carrossel quando a sequência explica melhor). variacoes: 1 a 3.
- referencia_ids: ids da lista acima ou dos exemplos que inspiraram o ângulo (referências do cliente em destaque primeiro); nunca invente id.
${modo === "variar_vencedor" ? "- MODO VARIAR VENCEDOR: mantenha o mecanismo e a promessa do(s) exemplo(s) vencedor(es) e mude a execução (gancho, prova, estilo visual ou formato), uma variável principal por ângulo, dizendo na hipótese qual variável mudou e contra qual base (o vencedor).\n" : ""}- estrutura: conjuntos de anúncio sugeridos, verba só se o briefing tiver verba (senão null), janela e observações.
- lacunas: o que falta no briefing para testar melhor.
- id de cada ângulo: a1, a2, ...`;

  let s;
  try {
    s = await chamarTexto({
      timeoutMs: TIMEOUT_TEXTO_ADS_MS,
      clientId,
      tarefa: TAREFA,
      agente: AGENTE,
      modeloId: modelo.id,
      sistema: sistemaDoEstrategista("angulos", objetivo) + (baseAds.bloco ? `\n\n${baseAds.bloco}` : ""),
      metodo: await metodoDoEstrategista(servico, "gerar"),
      mensagens: [{ papel: "usuario", conteudo: instrucao }],
      raciocinio,
      esquemaJson: ESQUEMA_PLANO,
      referencia: { tipo: REF_PLANO, id: planoId },
      criadoPor: chamador.userId,
    });
  } catch (err) {
    // Sem plano, a conversa aberta fica órfã: apaga (só a desta chamada).
    await servico.from("agente_conversas").delete().eq("id", conversaId).eq("client_id", clientId);
    throw err;
  }
  const r = (s.json ?? {}) as Record<string, unknown>;
  let custo = s.custoUsd + achado.custo;
  let saldo = s.saldoUsd;
  // Frente CR: cada ângulo sai com o porquê do estilo (dado real ou padrão do nicho, da ordem calculada).
  const comObjetivo = (a: Angulo): Angulo => comPorqueDoEstilo({ ...a, objetivo: a.objetivo ?? objetivo?.id ?? null, tom }, ranking);
  let angulos = (Array.isArray(r.angulos) ? r.angulos : []).slice(0, 8).map((a, i) => comObjetivo(normalizarAngulo(a, `a${i + 1}`, refsValidas))).filter((a) => a.nome && a.situacao);
  const cobranca = { clientId, planoId, criadoPor: chamador.userId };
  const extraJev = { oferta: ofertaParaPrompt as Record<string, unknown> | null, jaRodou, tom };
  const primeira = await pontuarAngulosComJev(angulos, briefing, cobranca, extraJev);
  angulos = primeira.angulos;
  custo += primeira.custo;
  let jevErro = primeira.jev_erro;
  const avisos: string[] = [];

  // Grava já a primeira versão conferida: se a rodada de qualidade cair ou o
  // relógio acabar, o plano pago continua na tela (antes só gravava no fim).
  await servico.from("ads_planos").insert({
    id: planoId,
    client_id: clientId,
    briefing_id: briefing.id,
    nome: texto(r.nome, 120) || `Plano de teste ${hojeSaoPaulo()}`,
    status: "rascunho",
    angulos: angulos.slice().sort((a, b) => (b.pontuacao ?? -1) - (a.pontuacao ?? -1)),
    estrutura: {
      resumo: texto(r.resumo, 3000),
      objetivo: objetivo?.id ?? null,
      oferta_id: oferta?.id ?? null,
      modo,
      qualidade: { rodadas: 0, provisorio: true },
      jev_erro: jevErro,
    },
    pedido: pedidoEquipe || null,
    conversa_id: conversaId,
    custo_usd: arred6(custo),
    criado_por: chamador.userId,
  });

  // Laço de qualidade: reescreve só os reprovados, com os motivos, e repontua.
  let rodadas = 0;
  while (!jevErro && rodadas < MAX_RODADAS_QUALIDADE && angulos.some((a) => !a.aprovado)) {
    if (restanteMs(chamador) < TEMPO_DE_UMA_RODADA_MS) {
      avisos.push("O tempo da função acabou antes de todas as rodadas de qualidade.");
      break;
    }
    rodadas++;
    const reprovados = angulos.filter((a) => !a.aprovado);
    const aprovados = angulos.filter((a) => a.aprovado);
    let reescrita;
    try {
      reescrita = await chamarTexto({
        timeoutMs: TIMEOUT_TEXTO_ADS_MS,
        clientId,
        tarefa: TAREFA,
        agente: AGENTE,
        modeloId: modelo.id,
        sistema: sistemaDoEstrategista("angulos", objetivo) + (baseAds.bloco ? `\n\n${baseAds.bloco}` : ""),
        metodo: await metodoDoEstrategista(servico, "ajustar"),
        mensagens: [{
          papel: "usuario",
          conteudo: `BRIEFING: ${JSON.stringify(resumoDoBriefing(briefing))}
OFERTA: ${JSON.stringify(ofertaParaPrompt)}
OBJETIVO: ${JSON.stringify(objetivo ?? null)}
REFERÊNCIAS (ids válidos): ${JSON.stringify([...refs, ...exemplos].map((x) => ({ id: x.id, titulo: x.titulo, mecanismo: x.mecanismo })))}
ÂNGULOS JÁ APROVADOS (não repita situação, mecanismo nem estilo deles): ${JSON.stringify(aprovados.map((a) => ({ id: a.id, nome: a.nome, situacao: a.situacao, mecanismo: a.mecanismo, estilo_visual: a.estilo_visual })))}
ÂNGULOS REPROVADOS NA CONFERÊNCIA (notas de 0 a 10; em risco_politica, 10 = sem risco):
${JSON.stringify(reprovados.map(({ jev, motivos, pontuacao: _p, aprovado: _a, rodadas: _r, reprovado: _x, ...a }) => ({ ...a, notas: jev, motivos })), null, 1)}

Regra de aprovação: clareza >= 7, relevância >= 7, parar a rolagem >= 6, diferenciação >= 6, risco de política >= 7 (10 = sem risco) e sem alerta.
TAREFA: reescreva SOMENTE os ângulos reprovados, mantendo o mesmo id, corrigindo cada motivo: oferta mais clara para quem lê no celular, situação mais específica do público, gancho visual e verbal que param a rolagem (contraste, escala, tensão; nunca escurecer a foto), fuga do clichê da categoria e zero risco de política (sem atributo pessoal, promessa de resultado, antes e depois, sensacionalismo ou imitação de interface). Mesmas regras de hipótese, prova (só do briefing) e referências. Devolva só os reescritos.`,
        }],
        raciocinio,
        esquemaJson: ESQUEMA_ANGULOS_REESCRITOS,
        referencia: { tipo: REF_PLANO, id: planoId },
        criadoPor: chamador.userId,
      });
    } catch (err) {
      // Saldo, cota ou provedor falharam no meio: o plano sai com o que já foi conferido.
      avisos.push(`A rodada ${rodadas} de qualidade não foi feita: ${err instanceof Error ? err.message : "falha do estrategista"}.`);
      rodadas--;
      break;
    }
    custo += reescrita.custoUsd;
    saldo = reescrita.saldoUsd;
    const novos = new Map(
      (((reescrita.json as Record<string, unknown> | undefined)?.angulos as unknown[] | undefined) ?? [])
        .map((b) => [String((b as Record<string, unknown>)?.id ?? ""), b] as const),
    );
    angulos = angulos.map((a) => {
      if (a.aprovado || !novos.has(a.id)) return a;
      const novo = comObjetivo(normalizarAngulo(novos.get(a.id), a.id, refsValidas));
      return novo.nome && novo.situacao ? { ...novo, rodadas: a.rodadas + 1 } : a;
    });
    const repontuado = await pontuarAngulosComJev(angulos, briefing, cobranca, extraJev);
    angulos = repontuado.angulos;
    custo += repontuado.custo;
    if (repontuado.jev_erro) jevErro = repontuado.jev_erro;
  }

  let principais: Angulo[];
  let descartados: Angulo[];
  if (jevErro) {
    // Sem a conferência não há como aprovar nem descartar: tudo fica, marcado sem nota.
    principais = angulos.map((a) => (a.jev ? a : { ...a, aprovado: false, motivos: ["Sem nota do Jev: a conferência não respondeu."] }));
    descartados = [];
    avisos.push("O Jev não respondeu: os ângulos ficaram sem a conferência de qualidade.");
  } else {
    const separados = separarAngulos(angulos, 3, qtd);
    principais = separados.principais;
    descartados = separados.descartados;
  }
  // Foco em resultado: ordem de teste e regra de corte (números do código).
  principais = comFocoEmResultado(principais, briefing, objetivo, ctx.conta);
  const aprovadosTotal = angulos.filter((a) => a.aprovado).length;
  const qualidade = { rodadas, aprovados: aprovadosTotal, reprovados: angulos.length - aprovadosTotal };
  const estrutura = normalizarEstrutura(r.estrutura, new Set(principais.map((a) => a.id)));
  const lacunas = (Array.isArray(r.lacunas) ? r.lacunas : []).map((l) => texto(l, 400)).filter(Boolean);
  if (principais.length < 3) avisos.push(`O estrategista devolveu ${principais.length} ângulos (o pedido era ${qtd}).`);
  if (principais.some((a) => a.reprovado)) avisos.push("Menos de 3 ângulos passaram na conferência: os melhores reprovados ficaram na lista, marcados como reprovados.");
  const aviso = avisos.length ? avisos.join(" ") : null;
  custo = arred6(custo);

  const { data: plano, error } = await servico
    .from("ads_planos")
    .upsert({
      id: planoId,
      client_id: clientId,
      briefing_id: briefing.id,
      nome: texto(r.nome, 120) || `Plano de teste ${hojeSaoPaulo()}`,
      status: "rascunho",
      angulos: principais,
      estrutura: {
        ...estrutura,
        lacunas,
        resumo: texto(r.resumo, 3000),
        jev_erro: jevErro,
        objetivo: objetivo?.id ?? null,
        oferta_id: oferta?.id ?? null,
        nicho: achado.nicho?.id ?? null,
        modo,
        referencia_ids: exemplos.map((x) => x.id),
        descartados,
        qualidade,
        tom,
        base_da_conta: baseDaConta(ctx.conta, briefing),
        testar_primeiro: testarPrimeiro(principais),
        // Frente CR: a ordem dos estilos com o porquê (a tela mostra; a conversa e a produção reaproveitam).
        estilos_que_convertem: ranking.map((x) => ({ estilo: x.estilo, nome: x.nome, formato: x.formato, fonte: x.fonte, porque: x.porque })),
      },
      pedido: pedidoEquipe || null,
      conversa_id: conversaId,
      custo_usd: custo,
      criado_por: chamador.userId,
    })
    .select("*")
    .single();
  if (error || !plano) throw new ErroHttp(503, "plano_nao_salvo", "Os ângulos foram gerados, mas o plano não foi salvo.", { uso_id: s.usoId });

  await registrarMensagens(servico, conversaId, clientId, [
    { papel: "usuario", conteudo: pedido },
    {
      papel: "agente",
      conteudo: `${texto(r.resumo, 3000)}\n\nÂngulos:\n${principais.map((a) => `${a.id}. ${a.nome}${a.pontuacao != null ? ` (nota ${String(a.pontuacao).replace(".", ",")})` : ""}: ${a.hipotese}`).join("\n")}${descartados.length ? `\n\nDescartados na conferência: ${descartados.map((a) => `${a.nome} (${a.motivos.join(" ")})`).join("; ")}` : ""}${lacunas.length ? `\n\nLacunas: ${lacunas.join("; ")}` : ""}`,
      uso_id: s.usoId,
    },
  ]);
  return json({
    plano, lacunas, aviso, qualidade, custo_usd: custo, saldo_usd: saldo, jev_erro: jevErro, reserva_usada: s.reservaUsada ?? null,
    // Contrato comum dos agentes (caminho): o próximo passo é criar os criativos deste plano.
    caminho: caminhoDaMesaAds("Criar os criativos deste plano", clientId, { etapa: "plano", plano: planoId }),
  });
}

/** plano_conversar { plano_id, mensagem, anexos?, modelo_id?, raciocinio? } -> { plano, resposta, conversa_id, custo_usd, saldo_usd, jev_erro } */
const ESQUEMA_CONVERSA_PLANO_COM_METODO = comMetodosUsados(ESQUEMA_CONVERSA_PLANO);

async function planoConversar(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const p = await carregarPlano(servico, corpo.plano_id);
  await exigirAcessoAoCliente(chamador, p.client_id);
  const mensagem = texto(corpo.mensagem, 4000);
  if (!mensagem) throw new ErroHttp(400, "mensagem_vazia", "Escreva o que você quer no plano.");
  const podeMudar = p.status !== "concluido";
  // Frente SPP: o Jev escolhe o método da casa em paralelo com as leituras (nunca lança).
  const spPlanoP = superpoderesPara(servico, { agente: "ads.plano", pedido: mensagem });
  // Base do gestor de ads (a conversa do plano), também em paralelo com as leituras (nunca lança).
  const baseAdsP = baseDoAgente(servico, { agente: "ads.gestor", clientId: p.client_id, pedido: `Plano de teste "${p.nome}": ${mensagem}`, tarefa: TAREFA, referencia: { tipo: REF_PLANO, id: p.id }, criadoPor: chamador.userId });

  const [briefing, ctx, refs, anexos] = await Promise.all([
    carregarBriefing(servico, p.client_id, p.briefing_id ?? undefined).catch((e) => (registrarFalha("mesa-ads: carregarBriefing falhou", e), null)),
    montarContextoAds(servico, p.client_id, marcaDoPedido(servico, p.client_id, corpo)),
    referenciasParaOPlano(servico, p.client_id),
    baixarAnexos(servico, p.client_id, corpo.anexos),
  ]);
  const { modelo, raciocinio } = await resolverModelo(corpo.modelo_id, corpo.raciocinio, "estrategista");
  // v3: o tom do plano, trocado pela tela (tom) ou pela fala ("deixa mais agressivo").
  const tomAnterior = tomValido(p.estrutura.tom) ?? "direto";
  const tom: TomDoCriativo = tomValido(corpo.tom) ?? tomDoPedido(mensagem, tomAnterior);
  let conversaId = p.conversa_id;
  // Retomada pelo Histórico: outra conversa deste mesmo plano, não arquivada, passa a ser a do plano.
  const pedidaNoHistorico = String(corpo.conversa_id ?? "");
  if (UUID.test(pedidaNoHistorico) && pedidaNoHistorico !== conversaId) {
    const { data: outra } = await servico.from("agente_conversas").select("id").eq("id", pedidaNoHistorico).eq("client_id", p.client_id).eq("referencia_tipo", "ads_plano").eq("referencia_id", p.id).is("arquivada_em", null).maybeSingle();
    if (outra) {
      conversaId = pedidaNoHistorico;
      await salvarPlano(servico, p, { conversa_id: conversaId });
    }
  }
  if (conversaId) {
    // Arquivada no Histórico: o plano ganha uma conversa nova (a antiga continua guardada).
    const { data: atual } = await servico.from("agente_conversas").select("arquivada_em").eq("id", conversaId).maybeSingle();
    if ((atual as { arquivada_em: string | null } | null)?.arquivada_em) conversaId = null;
  }
  if (!conversaId) {
    conversaId = await abrirConversa(servico, p.client_id, p.id, chamador.userId);
    await salvarPlano(servico, p, { conversa_id: conversaId });
  }
  const { data: historico } = await servico.from("agente_mensagens").select("papel, conteudo").eq("conversa_id", conversaId).order("criado_em", { ascending: false }).limit(12);
  const anteriores: MensagemMotor[] = ((historico ?? []) as Array<{ papel: string; conteudo: string }>)
    .reverse()
    .filter((m) => m.papel === "usuario" || m.papel === "agente")
    .map((m) => ({ papel: m.papel as "usuario" | "agente", conteudo: m.conteudo.slice(0, 2000) }));

  const [regrasDoPlano] = await Promise.all([regrasDoTrafego(servico, p.client_id)]);
  const aprendizadoDoPlano = aprenderNoServidor(servico as never, { texto: mensagem, agente: "trafego", clientId: p.client_id, donoId: chamador.userId, contexto: `plano de teste ${p.nome}` });
  const pedido = `HOJE: ${hojeSaoPaulo()}

DADOS REAIS DO CLIENTE (JSON):
${JSON.stringify(ctx.dados)}

BRIEFING: ${JSON.stringify(resumoDoBriefing(briefing))}

REFERÊNCIAS DISPONÍVEIS: ${JSON.stringify(refs.map(resumoDaReferencia))}

PLANO ATUAL (${p.status}${podeMudar ? "" : "; CONCLUÍDO, NÃO MUDE OS ÂNGULOS"}):
${JSON.stringify({ nome: p.nome, angulos: p.angulos.map(({ jev: _j, ...a }) => a), estrutura: p.estrutura })}

${regrasDoTomParaAngulos(tom)}${tom !== tomAnterior ? `\nO TOM MUDOU de ${TONS[tomAnterior].nome.toLowerCase()} para ${TONS[tom].nome.toLowerCase()}: reescreva os ganchos, as situações e as hipóteses para cumprir o tom novo de verdade, não só trocar adjetivos.` : ""}

PEDIDO DA EQUIPE: ${mensagem}
${anexos.imagens.length ? `A equipe anexou ${anexos.imagens.length} imagem(ns); use o conteúdo com fidelidade.\n` : ""}
Aplique o pedido. Devolva:
- resposta: o que mudou ou a resposta, em até 4 frases.
- nome: novo nome só se mudou; senão null.
- angulos: ${podeMudar ? `a lista COMPLETA atualizada só se algum ângulo mudou, entrou ou saiu (mantenha o id dos que ficam; novo recebe id novo); senão null. Mesmas regras de ângulo, hipótese e referências.\n${REGRA_PORQUE_TESTAR}` : "sempre null."}
- estrutura: a estrutura completa só se mudou; senão null.`;
  // Núcleo comum (lote B): consultar antes (o Jev escolhe as leituras), instrução comum e conferência dos quadros.
  const cobrarDoPlano = (j: Parameters<typeof cobrarJev>[0]) => cobrarJev(j, { clientId: p.client_id, tarefa: TAREFA, referencia: { tipo: REF_PLANO, id: p.id }, criadoPor: chamador.userId });
  const previasDoPlano = await prepararNucleo(servico, { clientId: p.client_id, pedido: mensagem, agente: "ads (plano de teste)", ignorar: ["ler_agenda"], cobrar: cobrarDoPlano });
  const baseAds = await baseAdsP;
  let s;
  try {
    s = await chamarTexto({
      timeoutMs: TIMEOUT_TEXTO_ADS_MS,
      clientId: p.client_id,
      tarefa: TAREFA,
      agente: AGENTE,
      modeloId: modelo.id,
      sistema: sistemaDoEstrategista("angulos", p.estrutura.objetivo) + mapaDoPainelNaConversa() + blocoDasRegras(regrasDoPlano) + `\n\n${INSTRUCAO_DO_NUCLEO_DAS_MESAS}${previasDoPlano.bloco ? `\n\n${previasDoPlano.bloco}` : ""}${baseAds.bloco ? `\n\n${baseAds.bloco}` : ""}`,
      mensagens: [...anteriores, { papel: "usuario", conteudo: pedido, imagens: anexos.imagens.length ? anexos.imagens : undefined }],
      raciocinio,
      esquemaJson: ESQUEMA_CONVERSA_PLANO_COM_METODO,
      referencia: { tipo: REF_PLANO, id: p.id },
      criadoPor: chamador.userId,
      metodo: await spPlanoP,
    });
  } catch (err) {
    // Frente AG3: a mensagem do dono não some quando o modelo falha (antes só era gravada depois da resposta).
    const motivo = err instanceof ErroHttp || err instanceof IaMotorErro ? err.message : "falha inesperada no servidor";
    await registrarMensagens(servico, conversaId, p.client_id, [
      { papel: "usuario", conteudo: mensagem, anexos: anexos.caminhos.map((c) => ({ caminho: c })) },
      { papel: "agente", conteudo: `Não consegui responder: ${motivo}. O plano ficou como estava.` },
    ]).catch((e) => (registrarFalha("mesa-ads: registrarMensagens falhou", e), undefined));
    throw err;
  }
  const r = (s.json ?? {}) as Record<string, unknown>;
  const campos: Record<string, unknown> = {};
  let jevErro: string | null = null;
  let custoJev = 0;
  if (typeof r.nome === "string" && texto(r.nome, 120)) campos.nome = texto(r.nome, 120);
  if (podeMudar && Array.isArray(r.angulos)) {
    const porId = new Map(p.angulos.map((a) => [a.id, a]));
    let seq = Math.max(p.angulos.length, ...p.angulos.map((a) => Number(String(a.id).replace(/^a/, "")) || 0));
    const usados = new Set<string>();
    let angulos: Angulo[] = r.angulos.slice(0, 6).map((bruto): Angulo => {
      let id = String((bruto as Record<string, unknown>)?.id ?? "");
      if (!porId.has(id) || usados.has(id)) {
        do id = `a${++seq}`; while (usados.has(id) || porId.has(id));
      }
      usados.add(id);
      // Tom novo invalida as notas antigas (o Jev mede o tom de novo).
      const anterior = porId.get(id);
      // Frente CR: o porquê do estilo sai da ordem guardada no plano (sem recalcular).
      return comPorqueDoEstilo({ ...normalizarAngulo(bruto, id, new Set(refs.map((x) => x.id)), tom === tomAnterior ? anterior : undefined), tom }, estilosSalvos(p.estrutura));
    }).filter((a) => a.nome && a.situacao);
    if (angulos.length) {
      const jev = await pontuarAngulosComJev(angulos, briefing, { clientId: p.client_id, planoId: p.id, criadoPor: chamador.userId }, { tom });
      angulos = comFocoEmResultado(jev.angulos, briefing, objetivoPorId(p.estrutura.objetivo), ctx.conta);
      jevErro = jev.jev_erro;
      custoJev = jev.custo;
      campos.angulos = angulos;
    }
  }
  if (tom !== tomAnterior || campos.angulos) {
    const lista = (campos.angulos as Angulo[] | undefined) ?? p.angulos;
    campos.estrutura = { ...p.estrutura, tom, testar_primeiro: testarPrimeiro(lista), base_da_conta: baseDaConta(ctx.conta, briefing) };
  }
  if (r.estrutura && typeof r.estrutura === "object") {
    const ids = new Set(((campos.angulos as Angulo[] | undefined) ?? p.angulos).map((a) => a.id));
    campos.estrutura = { ...((campos.estrutura as Record<string, unknown> | undefined) ?? p.estrutura), ...normalizarEstrutura(r.estrutura, ids) };
  }
  // Lote B (09/10): toda mudança do plano pela conversa guarda o antes e o depois (Desfazer) e fica na auditoria.
  const mudouAlgo = Object.keys(campos).length > 0;
  const antesDoPlano: Record<string, unknown> = {};
  for (const k of Object.keys(campos)) antesDoPlano[k] = (p as unknown as Record<string, unknown>)[k] ?? null;
  const plano = mudouAlgo ? await salvarPlano(servico, p, campos) : p;
  const idDaResposta = crypto.randomUUID();
  const mudancaDoPlano = mudouAlgo
    ? { tipo: TIPO_MUDANCA_DO_PLANO, id: `plano-${Date.now().toString(36)}`, plano_id: p.id, campos: Object.keys(campos), antes: antesDoPlano, depois: campos, executada_em: new Date().toISOString(), desfeita_em: null }
    : null;
  if (mudancaDoPlano) {
    await auditLog({
      correlationId: crypto.randomUUID(), toolName: "ads_plano_conversa_mudou", origin: "mesa:mesa-ads",
      keyId: `mesa:mesa-ads:${chamador.userId}`, scopes: ["aceleriq:write"],
      input: { plano_id: p.id, client_id: p.client_id, campos: Object.keys(campos), nome_antes: p.nome, nome_depois: (campos.nome as string | undefined) ?? p.nome },
      success: true, statusCode: 200, durationMs: 0, resultRef: idDaResposta,
    }).catch((e) => registrarFalha("mesa-ads: auditoria da mudança do plano", e));
  }
  const custo = arred6(s.custoUsd + custoJev);
  const total = await somarCustoDoPlano(servico, p.id, p.client_id, custo);
  if (total != null) plano.custo_usd = total;

  // Frente SPP: a prova confere se o que a resposta diz feito foi aplicado no plano (só aviso).
  const falaDoPlano = (await fecharNucleo(servico, texto(r.resposta, 9000), previasDoPlano, { clientId: p.client_id, agente: "ads (plano de teste)", pedido: mensagem, userId: chamador.userId, cobrar: cobrarDoPlano })).texto;
  const fechadoDoPlano = await fecharComMetodo(servico, { usoId: s.usoId, metodo: await spPlanoP, resposta: falaDoPlano || "Plano atualizado.", declarados: r.metodos_usados, acaoFeita: Object.keys(campos).length > 0 });
  const resposta = fechadoDoPlano.resposta;
  const aprendizado = anexosDoAprendizado(await aprendizadoDoPlano, regrasSeguidas(r.regras_seguidas, regrasDoPlano));
  await registrarMensagens(servico, conversaId, p.client_id, [
    { papel: "usuario", conteudo: mensagem, anexos: anexos.caminhos.map((x) => ({ caminho: x })) },
    { id: idDaResposta, papel: "agente", conteudo: resposta, uso_id: s.usoId, anexos: [...(mudancaDoPlano ? [mudancaDoPlano] : []), ...aprendizado, ...(fechadoDoPlano.anexo ? [fechadoDoPlano.anexo] : [])] },
  ]);
  return json({ plano, resposta, conversa_id: conversaId, mensagem_id: idDaResposta, mudanca: mudancaDoPlano ? { id: mudancaDoPlano.id, campos: mudancaDoPlano.campos } : null, custo_usd: custo, saldo_usd: s.saldoUsd, jev_erro: jevErro, aprendizado });
}

const TIPO_MUDANCA_DO_PLANO = "mudanca_do_plano";

/**
 * plano_desfazer { mensagem_id } (lote B, 09/10): volta o plano ao "antes" guardado na mudança feita pela
 * conversa. Só desfaz se o plano ainda está como a mudança deixou (mudança mais nova por cima: recusa,
 * para não apagar trabalho de depois). Fica na auditoria.
 */
async function planoDesfazer(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const mensagemId = String(corpo.mensagem_id ?? "");
  if (!UUID.test(mensagemId)) throw new ErroHttp(400, "mensagem_invalida", "Informe a mensagem da mudança.");
  const { data: m } = await servico.from("agente_mensagens").select("id, client_id, anexos").eq("id", mensagemId).maybeSingle();
  const msg = m as { id: string; client_id: string; anexos: unknown[] | null } | null;
  if (!msg) throw new ErroHttp(404, "mensagem_inexistente", "Mudança não encontrada.");
  await exigirAcessoAoCliente(chamador, msg.client_id);
  const anexos = Array.isArray(msg.anexos) ? msg.anexos.slice() : [];
  const i = anexos.findIndex((a) => !!a && typeof a === "object" && (a as Record<string, unknown>).tipo === TIPO_MUDANCA_DO_PLANO);
  if (i < 0) throw new ErroHttp(404, "sem_mudanca", "Esta mensagem não mudou o plano.");
  const mud = anexos[i] as { plano_id: string; campos: string[]; antes: Record<string, unknown>; depois: Record<string, unknown>; desfeita_em: string | null };
  if (mud.desfeita_em) throw new ErroHttp(409, "ja_desfeita", "Esta mudança já foi desfeita.");
  const p = await carregarPlano(servico, mud.plano_id);
  if (p.client_id !== msg.client_id) throw new ErroHttp(403, "plano_de_outro_cliente", "Este plano é de outro cliente.");
  const atual = p as unknown as Record<string, unknown>;
  const mexeramDepois = mud.campos.filter((k) => JSON.stringify(atual[k] ?? null) !== JSON.stringify(mud.depois[k] ?? null));
  if (mexeramDepois.length) throw new ErroHttp(409, "plano_mudou_depois", `O plano mudou depois desta conversa (${mexeramDepois.join(", ")}). Desfaça a mudança mais nova primeiro.`);
  const plano = await salvarPlano(servico, p, mud.antes);
  anexos[i] = { ...mud, desfeita_em: new Date().toISOString() };
  await servico.from("agente_mensagens").update({ anexos }).eq("id", msg.id);
  await auditLog({
    correlationId: crypto.randomUUID(), toolName: "ads_plano_conversa_desfeita", origin: "mesa:mesa-ads",
    keyId: `mesa:mesa-ads:${chamador.userId}`, scopes: ["aceleriq:write"],
    input: { plano_id: p.id, client_id: p.client_id, campos: mud.campos, nome_volta_para: (mud.antes.nome as string | undefined) ?? null },
    success: true, statusCode: 200, durationMs: 0, resultRef: msg.id,
  }).catch((e) => registrarFalha("mesa-ads: auditoria do desfazer do plano", e));
  return json({ plano, desfeita: true });
}

/**
 * criativos_produzir { plano_id, angulo_ids[], formatos[], modelo_id?, raciocinio?, tom?, extras?, versoes? }
 * -> { criativos, trabalho_ids, avisos, falhas, custo_usd, saldo_usd, jev_erro }
 * Uma chamada de copy por ângulo; cada variação x formato vira um ads_criativo
 * e um estudio_trabalhos tipo 'ads' já dirigido (direção em código).
 * Frente CR (27/09): a chamada escreve `extras` copies a mais (padrão 2), o Jev
 * dá as notas (com o poder de parar) e ficam as melhores; as outras vão para
 * copy.alternativas da V1. Cada criativo leva copy.escolha (posição, nota e o
 * porquê) e copy.porque_do_estilo. A tela chama um ângulo por vez (progresso e
 * parar entre um e outro).
 * Teste A/B (18/10): por padrão cada ângulo sai com duas versões (A = a melhor do
 * Jev, B = a próxima que é outra ideia), cada uma o seu ads_criativo, com
 * copy.teste_ab { grupo, versao }; `versoes: 1` produz uma só. A B que o plano não
 * pediu (ângulo de 1 variação) leva arte_sob_demanda: a tela não gera a arte dela sozinha.
 */
async function criativosProduzir(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const p = await carregarPlano(servico, corpo.plano_id);
  await exigirAcessoAoCliente(chamador, p.client_id);
  const ids = new Set((Array.isArray(corpo.angulo_ids) ? corpo.angulo_ids : []).map(String));
  // Teste A/B: a.variacoes passa a ser o número de versões; o que o plano pediu fica para saber qual B é extra.
  const doPlano = new Map(p.angulos.map((a) => [a.id, a.variacoes]));
  const angulos = p.angulos.filter((a) => ids.has(a.id)).map((a) => ({ ...a, variacoes: versoesDoAngulo(a.variacoes, corpo.versoes) }));
  if (!angulos.length) throw new ErroHttp(400, "nenhum_angulo_valido", "Escolha ao menos um ângulo do plano.");
  const pedidos = [...new Set((Array.isArray(corpo.formatos) ? corpo.formatos : []).map(String).filter((f) => (FORMATOS as string[]).includes(f)))] as FormatoAds[];
  const formatosDo = (a: Angulo) => (pedidos.length ? pedidos : a.formatos.length ? a.formatos : (["feed_4x5"] as FormatoAds[]));
  const total = angulos.reduce((s, a) => s + a.variacoes * formatosDo(a).length, 0);
  if (total > MAX_CRIATIVOS_POR_CHAMADA) {
    throw new ErroHttp(400, "criativos_demais", `Isso daria ${total} criativos; o limite por vez é ${MAX_CRIATIVOS_POR_CHAMADA}. Escolha menos ângulos ou formatos.`);
  }
  // Marca por projeto (Acerbi e CME): a escolhida na tela vai para a direção e o Estúdio usa a logo dela.
  const marcaDosCriativos = await marcaDoPedido(servico, p.client_id, corpo);
  const [briefing, marca, modeloImagem] = await Promise.all([
    carregarBriefing(servico, p.client_id, p.briefing_id ?? undefined).catch((e) => (registrarFalha("mesa-ads: carregarBriefing falhou", e), null)),
    lerMarcaParaDirecaoDaMarca(servico, p.client_id, marcaDosCriativos),
    modeloPadrao("imagem"),
  ]);
  if (!modeloImagem) throw new ErroHttp(409, "sem_modelo_de_imagem", "O catálogo não tem gerador de imagem padrão.");
  const { modelo, raciocinio } = await resolverModelo(corpo.modelo_id, corpo.raciocinio, "estrategista");

  let custo = 0;
  let saldo: number | null = null;
  let jevErro: string | null = null;
  const avisos: string[] = [];

  // Objetivo do plano (v2): o do ângulo, o do plano ou o do briefing.
  const objetivoDoPlano = objetivoPorId(p.estrutura.objetivo) ?? objetivoPorId((briefing?.objetivo ?? {}).acao);
  // v3: tom da produção (tela, pedido ou o do plano) e os números reais da oferta para o aviso de tom.
  const tom: TomDoCriativo = tomValido(corpo.tom) ?? tomDoPedido(texto(corpo.pedido, 1000), tomValido(p.estrutura.tom) ?? "direto");
  const regrasTom = TONS[tom];
  const bo = (briefing?.oferta ?? {}) as Record<string, unknown>;
  const numerosDaOferta = numerosReais([bo.preco_confirmado as string, bo.condicao as string, bo.garantia as string, bo.promessa as string]);
  // Frente CR: escreve copies a mais numa chamada só e o Jev escolhe as melhores (sem laço de correção).
  const extras = Number.isFinite(Number(corpo.extras)) ? Math.min(MAX_COPIES_A_MAIS, Math.max(0, Math.round(Number(corpo.extras)))) : MAX_COPIES_A_MAIS;
  const ordemDosEstilos = estilosSalvos(p.estrutura);

  // 02/10: os fatos concretos da oferta, o mundo real do assunto (uma pesquisa para a chamada inteira)
  // e a referência com Fidelidade (a escolhida ou, com fidelidade pedida, a 1ª do ângulo; lida uma vez).
  const [fatos, vendaLida] = await Promise.all([fatosDoPlano(servico, p.client_id, p, briefing), vendaDaCopy(servico, p.client_id, p)]);
  const venda = vendaLida.venda;
  if (vendaLida.aviso) avisos.push(vendaLida.aviso);
  const assunto = [texto(corpo.pedido, 1000), ...angulos.map((a) => `${a.nome}. ${a.situacao} ${a.mecanismo} ${a.gancho_verbal}`)].filter(Boolean).join("\n");
  // Base do criativo estático: uma leitura para a chamada inteira, em paralelo com a pesquisa do mundo real.
  const baseAdsP = basesDosCriativos(servico, { clientId: p.client_id, pedido: assunto, tarefa: TAREFA, referencia: { tipo: REF_PLANO, id: p.id }, criadoPor: chamador.userId });
  const mundo = await mundoRealDoAssunto(chamador, p.client_id, assunto, corpo.pesquisar !== false, { tipo: REF_PLANO, id: p.id });
  custo += mundo.custo;
  if (mundo.saldo != null) saldo = mundo.saldo;
  if (mundo.aviso) avisos.push(mundo.aviso);
  const blocoMundo = blocoDoMundoReal(mundo.pesquisa, mundo.entidades);
  const replicacoes = new Map<string, ReturnType<typeof replicacaoDaReferencia>>();
  const replicacaoDoAngulo = (a: Angulo) => {
    const refId = typeof corpo.referencia_id === "string" && corpo.referencia_id ? corpo.referencia_id : fidelidadeAds(corpo.fidelidade) ? a.referencia_ids[0] : null;
    if (!refId) return Promise.resolve({ rep: null, custo: 0, saldo: null, aviso: null } as Awaited<ReturnType<typeof replicacaoDaReferencia>>);
    if (!replicacoes.has(refId)) {
      const lendo = replicacaoDaReferencia(servico, chamador, p.client_id, refId, corpo.fidelidade);
      replicacoes.set(refId, lendo);
      // O custo da leitura entra uma vez só, quando a leitura é nova.
      lendo.then((r) => {
        custo += r.custo;
        if (r.saldo != null) saldo = r.saldo;
        if (r.aviso) avisos.push(r.aviso);
      }).catch(() => {});
    }
    return replicacoes.get(refId)!;
  };

  const produzirAngulo = async (a: Angulo) => {
    const formatos = formatosDo(a);
    const estilo = estiloPorId(a.estilo_visual);
    const objetivo = objetivoPorId(a.objetivo) ?? objetivoDoPlano;
    const escrever = a.variacoes + extras;
    const { rep } = await replicacaoDoAngulo(a);
    const angulosDeVenda = angulosParaVariacoes(escrever, fatos);
    const pedido = `BRIEFING: ${JSON.stringify(resumoDoBriefing(briefing))}
MARCA: ${JSON.stringify({ nome: marca.nomeCliente, tom_de_voz: marca.tomDeVoz, regras: marca.regras })}
ÂNGULO: ${JSON.stringify({ nome: a.nome, situacao: a.situacao, mecanismo: a.mecanismo, tecnica: a.tecnica, prova: a.prova, gancho_visual: a.gancho_visual, gancho_verbal: a.gancho_verbal, hipotese: a.hipotese, estagio: a.estagio_consciencia })}
ESTILO VISUAL DO ÂNGULO: ${JSON.stringify(estilo ? { id: estilo.id, nome: estilo.nome, como_fazer: estilo.como_fazer, por_que: a.porque_do_estilo ?? null } : null)}
${formatoDoEstiloParaOPrompt(a.estilo_visual)}
OBJETIVO DA CAMPANHA: ${JSON.stringify(objetivo ? { id: objetivo.id, nome: objetivo.nome, ctas: objetivo.ctas, como_o_criativo_muda: objetivo.como_o_criativo_muda } : null)}
FORMATOS: ${formatos.join(", ")}
NÚMEROS REAIS DA OFERTA (os únicos que podem aparecer): ${JSON.stringify(numerosDaOferta)}

${blocoDeRespostaDireta({ fatos, angulos: angulosDeVenda, venda })}
${rep ? `\n${rep.bloco}\n` : ""}${blocoMundo ? `\n${blocoMundo}\n` : ""}
${copyQueConverteParaOPrompt({ comLayout: true })}
${rotasVisuaisParaOPrompt(escrever, { sobrio: tom === "sobrio", preservarPrimeira: !!estilo || !!rep })}

${regrasDoTomParaCopy(tom)}

TAREFA: escreva ${escrever} variação(ões) de anúncio para este ângulo${extras ? ` (a conferência escolhe as ${a.variacoes} melhores; capriche em todas)` : ""}, no tom ${regrasTom.nome.toLowerCase()} e vendedoras dentro da política da Meta, feitas para parar a rolagem e converter no objetivo acima. Nada genérico: cada peça tem a situação concreta do público e a promessa concreta da oferta. Mantenha o mecanismo do ângulo; entre uma variação e outra mude o gancho, a estrutura de copy E a execução visual (composição, escala, estilo), para que as peças NÃO fiquem parecidas entre si nem com o "mais do mesmo" da categoria.
Para cada variação (variacao = 1, 2, ...):
- framework: o id da estrutura de copy usada; cada variação usa uma estrutura diferente, a que melhor serve ao estágio do público e à prova disponível.
- angulo_de_venda: o id do ângulo de venda pedido para a variação na COPY DE RESPOSTA DIRETA.
- estilo_visual: a variação 1 usa o estilo do ângulo (se houver); as outras podem usar outro estilo da ORDEM DE RESULTADO que sirva ao mesmo mecanismo. Evite estilo de risco de política alto.
- texto_principal: a ideia inteira em até 125 caracteres (o que aparece antes do "ver mais").
- texto_principal_longo: a versão completa do texto do anúncio (pode repetir o início do texto_principal).
- titulo: até 40 caracteres, com o benefício ou a oferta. descricao: curta ou null.
- cta_meta: um dos botões da Meta coerente com o destino do briefing.
- headline_arte: até ${regrasTom.headline_max_palavras} palavras, a frase grande na imagem, no tom pedido. apoio_arte: uma linha curta ou null (no tom agressivo, a promessa concreta com o número real). cta_arte: o CTA escrito na peça, coerente com o botão.
- gancho_visual: o que a imagem mostra (o gancho visual do ângulo, ajustado à variação), descrito para o diretor de arte.
- carrossel: ${formatos.includes("carrossel") ? "de 3 a 5 cards seguindo a sequência tensão, explicação, demonstração, objeção, próximo passo (cada lâmina acrescenta algo; a primeira é a capa com o gancho, a última o próximo passo); texto_exato curto por card e a ilustracao de cada um" : "null"}.
Nada de número, depoimento, prazo, preço ou urgência que não esteja no briefing. Nunca peça para escurecer a foto: o destaque vem de contraste, composição, tipografia, escala e cor.`;
    const baseAds = await baseAdsP;
    const s = await chamarTexto({
      timeoutMs: TIMEOUT_TEXTO_ADS_MS,
      clientId: p.client_id,
      tarefa: TAREFA,
      agente: AGENTE,
      modeloId: modelo.id,
      sistema: sistemaDoEstrategista("copy", objetivo) + (baseAds.bloco ? `\n\n${baseAds.bloco}` : ""),
      metodo: await metodoDoEstrategista(servico, "gerar"),
      mensagens: [{ papel: "usuario", conteudo: pedido }],
      raciocinio,
      esquemaJson: ESQUEMA_COPIES,
      referencia: { tipo: REF_PLANO, id: p.id },
      criadoPor: chamador.userId,
    });
    custo += s.custoUsd;
    saldo = s.saldoUsd;
    const brutas = (s.json as Record<string, unknown> | undefined)?.variacoes;
    const escritas = (Array.isArray(brutas) ? brutas as Record<string, unknown>[] : []).slice(0, escrever);
    // 02/10: conferente anti-genérico em código; as reprovadas vão para UMA reescrita (mesma conversa, uma chamada).
    const revisao = await reescreverReprovadas(async (pedidoDaReescrita) => {
      const r = await chamarReescrita({ clientId: p.client_id, modeloId: modelo.id, objetivo, raciocinio, pedido, escritas, pedidoDaReescrita, variar: false, referencia: { tipo: REF_PLANO, id: p.id }, criadoPor: chamador.userId, base: baseAds.bloco });
      custo += r.custo;
      saldo = r.saldo;
      return r.variacoes;
    }, escritas, fatos, angulosDeVenda);
    if (revisao.erro) avisos.push(`${a.nome}: a reescrita das copies reprovadas falhou; ficaram as primeiras, com aviso.`);
    const variacoes = revisao.variacoes as Record<string, unknown>[];
    const copies = variacoes.map((v) => normalizarCopy(v));
    const conferencia = await conferirCopiesComJev(
      copies.map((c, i) => ({
        texto_principal: c.texto_principal,
        titulo: c.titulo,
        descricao: c.descricao,
        cta_meta: c.cta_meta,
        texto_na_arte: [texto(variacoes[i].headline_arte, 120), texto(variacoes[i].apoio_arte, 160), texto(variacoes[i].cta_arte, 60)].filter(Boolean).join(" / "),
      })),
      briefing,
      { clientId: p.client_id, referencia: { tipo: REF_PLANO, id: p.id }, criadoPor: chamador.userId },
      tom === "direto" ? null : tom,
      { parada: true, venda: { nicho: venda.nicho, fatos: fatos.linhas } },
    );
    custo += conferencia.custo;
    if (conferencia.jev_erro) jevErro = conferencia.jev_erro;
    // As melhores pela nota composta do Jev (política como trava); as outras ficam guardadas como alternativas.
    // Teste A/B: a B é a próxima da ordem que traz outra ideia (gancho, estrutura ou ângulo de venda).
    const assinaturas = variacoes.map((v, i) => ({ framework: doEnum(v.framework, FRAMEWORKS_IDS), angulo_de_venda: anguloDeVenda(v.angulo_de_venda) ?? angulosDeVenda[i] ?? null, gancho: texto(v.headline_arte, 120) || copies[i].texto_principal }));
    const escolha = versoesDiferentes(escolherMelhores(conferencia.notas, a.variacoes), assinaturas, conferencia.notas);
    return { angulo: a, formatos, variacoes, copies, notas: conferencia.notas, escolha, usoId: s.usoId, estilo, objetivo, revisao, angulosDeVenda, rep };
  };

  // Pool simples: até ANGULOS_EM_PARALELO chamadas ao mesmo tempo.
  const resultados: PromiseSettledResult<Awaited<ReturnType<typeof produzirAngulo>>>[] = new Array(angulos.length);
  let proximo = 0;
  const trabalhador = async () => {
    while (proximo < angulos.length) {
      const i = proximo++;
      try {
        resultados[i] = { status: "fulfilled", value: await produzirAngulo(angulos[i]) };
      } catch (reason) {
        resultados[i] = { status: "rejected", reason };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(ANGULOS_EM_PARALELO, angulos.length) }, trabalhador));
  const feitos = resultados.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
  const falhas = resultados.map((r, i) => ({ r, id: angulos[i].id })).filter((x) => x.r.status === "rejected");
  if (!feitos.length) {
    await somarCustoDoPlano(servico, p.id, p.client_id, custo);
    throw (falhas[0].r as PromiseRejectedResult).reason;
  }

  const trabalhos: Record<string, unknown>[] = [];
  const criativos: Record<string, unknown>[] = [];
  // 02/10: logos reais das marcas citadas (assunto e copies escolhidas), resolvidos uma vez para a chamada (grátis).
  const textoEscolhido = feitos.map((f) => f.escolha.escolhidos.map((k) => textoDaVariacao(f.variacoes[k])).join("\n")).join("\n");
  const logosDaChamada = await logosDoTexto(textoEscolhido, mundo.entidades);
  for (const f of feitos) {
    const a = f.angulo;
    const escritas = f.variacoes.length;
    // Teste A/B: um grupo por ângulo e por produção (o mesmo ângulo produzido de novo é outro teste).
    const grupoDoTeste = f.escolha.escolhidos.length > 1 ? crypto.randomUUID() : null;
    // As que não entraram ficam guardadas na melhor (a equipe vê em Refinar e pode usar).
    const alternativas = f.escolha.descartados.map((k) => ({
      ...f.copies[k],
      framework: doEnum(f.variacoes[k].framework, FRAMEWORKS_IDS),
      headline_arte: texto(f.variacoes[k].headline_arte, 120),
      jev: f.notas[k] ?? null,
      o_que_mudou: `Escrita junto e deixada de fora pela conferência (${f.escolha.ordem.indexOf(k) + 1}ª de ${escritas}).`,
      tom,
      gerado_em: new Date().toISOString(),
    }));
    // A variação i é a de índice escolhido; V1 é a melhor pela conferência.
    f.escolha.escolhidos.map((k) => f.variacoes[k]).forEach((v, i) => {
      const k = f.escolha.escolhidos[i];
      const copy = f.copies[k];
      const nota = f.notas[k];
      if (nota?.alerta_politica) avisos.push(`${a.nome}, variação ${i + 1}: o Jev viu risco de política. Revise antes de subir.`);
      // Conferência como aviso (sem laço): genérico pelo Jev, tom abaixo do pedido e as regras em código.
      const avisosTom = avisosDeTom({ headline: texto(v.headline_arte, 120), texto_principal: copy.texto_principal }, regrasTom, numerosDaOferta);
      if (nota?.generico) avisosTom.unshift("Genérico pela conferência do Jev: serviria para qualquer concorrente.");
      if (nota?.cliche_ia) avisosTom.unshift("Soa como texto genérico de IA pela conferência do Jev.");
      avisosTom.unshift(...avisosDaVenda(nota));
      if (typeof nota?.tom === "number" && nota.tom < 6) avisosTom.unshift(`Abaixo do tom ${regrasTom.nome.toLowerCase()} pedido (nota ${String(nota.tom).replace(".", ",")}).`);
      for (const x of avisosTom) avisos.push(`${a.nome}, variação ${i + 1}: ${x}`);
      // 02/10: ângulo de venda, conferência da casa (com a reescrita única), fidelidade à referência e mundo real.
      const anguloVenda = anguloDeVenda(v.angulo_de_venda) ?? f.angulosDeVenda[k] ?? null;
      const confCasa = f.revisao.conferencias[k];
      const reescrita = f.revisao.reescritas.indexOf(k) >= 0;
      if (confCasa && confCasa.reprovada) avisos.push(`${a.nome}, variação ${i + 1}: ${resumoDaConferencia(anguloVenda, confCasa, reescrita)}`);
      if (confCasa && motivosDePolitica(confCasa).length) avisos.push(`${a.nome}, variação ${i + 1}: revise a política antes de subir (${motivosDePolitica(confCasa).map((m) => m.texto).join(" ")}).`);
      const avisosFidelidade = f.rep ? avisosDaFidelidade({ fidelidade: f.rep.fidelidade, lido: f.rep.lido, headline: texto(v.headline_arte, 120), textoNaArte: [texto(v.headline_arte, 120), texto(v.apoio_arte, 160), texto(v.cta_arte, 60)], textoPrincipal: copy.texto_principal }) : [];
      for (const x of avisosFidelidade) avisos.push(`${a.nome}, variação ${i + 1} (${ROTULO_DA_FIDELIDADE_ADS[f.rep!.fidelidade]}): ${x}`);
      const textoDaPeca = textoDaVariacao(v);
      const logos = logosDaChamada.filter((l) => mundo.entidades.some((m) => m.id === l.marca) || entidadesReais(textoDaPeca).some((m) => m.id === l.marca));
      const mundoReal = mundoRealParaGravar([...mundo.entidades, ...entidadesReais(textoDaPeca)].filter((m, n, l) => l.findIndex((x) => x.id === m.id) === n), mundo.pesquisa, logos);
      const regrasDoMundo = regrasDoMundoRealParaArte(logos, mundo.pesquisa);
      const gancho = texto(v.gancho_visual, 600) || a.gancho_visual;
      const estiloDaVariacao = estiloPorId(v.estilo_visual) ?? f.estilo;
      for (const formato of f.formatos) {
        const trabalhoId = crypto.randomUUID();
        const criativoId = crypto.randomUUID();
        const roteiro = roteiroDaVariacao(v, formato, gancho, regrasTom.headline_max_caracteres);
        const direcao = direcaoDoAnuncio(roteiro, formato, marca, {
          conceito: `${a.nome}. Situação: ${a.situacao} Mecanismo: ${a.mecanismo}.${estiloDaVariacao ? ` Estilo visual: ${estiloDaVariacao.nome}.` : ""}`.slice(0, 900),
          fioVisual: `${gancho}${marca.estilo ? ` Estilo da marca: ${marca.estilo}` : ""}`.slice(0, 800),
          ganchoVisual: gancho,
          ctaArte: texto(v.cta_arte, 60),
          estilo: estiloDaVariacao ? { id: estiloDaVariacao.id, nome: estiloDaVariacao.nome, como_fazer: estiloDaVariacao.como_fazer } : null,
          objetivo: f.objetivo ? { id: f.objetivo.id, nome: f.objetivo.nome, como_o_criativo_muda: f.objetivo.como_o_criativo_muda } : null,
          tom,
        });
        direcao.ads = { criativo_id: criativoId, plano_id: p.id, angulo_id: a.id, variacao: i + 1 };
        // O Estúdio lê a marca do trabalho de anúncio por aqui (não há item da agenda).
        if (marcaDosCriativos) (direcao as Record<string, unknown>).marca_id = marcaDosCriativos.id;
        // 02/10: logo de terceiro nunca desenhado (entra por código) e a tela do app com os nomes exatos.
        if (regrasDoMundo) direcao.regras_do_criativo = `${direcao.regras_do_criativo}

${regrasDoMundo}`;
        if (logos.length) direcao.logos_reais = logos;
        trabalhos.push({
          id: trabalhoId,
          client_id: p.client_id,
          task_id: null,
          tipo: "ads",
          status: "dirigido",
          direcao,
          modelo_imagem_id: modeloImagem.id,
          qualidade: "media",
          cards: [],
          legenda: copy.texto_principal_longo,
          custo_usd: 0,
          criado_por: chamador.userId,
        });
        criativos.push({
          id: criativoId,
          client_id: p.client_id,
          plano_id: p.id,
          angulo_id: a.id,
          trabalho_id: trabalhoId,
          nome: `${a.nome}${grupoDoTeste ? ` · ${LETRAS_DO_TESTE[i]}` : ""} | V${i + 1} | ${formato}`.slice(0, 200),
          formato,
          copy: {
            ...copy,
            headline_arte: texto(v.headline_arte, 120),
            apoio_arte: textoOuNulo(v.apoio_arte, 160),
            cta_arte: texto(v.cta_arte, 60),
            estilo_visual: estiloDaVariacao?.id ?? null,
            jev: nota,
            tom,
            variacao: i + 1,
            avisos_tom: avisosTom,
            angulo_de_venda: anguloVenda,
            conferencia_casa: confCasa ? conferenciaParaGravar(anguloVenda, confCasa, reescrita) : null,
            ...(f.rep ? { referencia_replicada: { id: f.rep.ref.id, titulo: f.rep.ref.titulo, fidelidade: f.rep.fidelidade, gancho_lido: f.rep.lido ? f.rep.lido.gancho : null, avisos: avisosFidelidade } } : {}),
            ...(mundoReal ? { mundo_real: mundoReal } : {}),
            // Frente CR: prova do porquê, em uma linha cada (estilo com o dado real ou padrão do nicho; copy com a nota do Jev).
            framework: doEnum(v.framework, FRAMEWORKS_IDS),
            porque_do_estilo: (porqueDoEstilo(estiloDaVariacao?.id, ordemDosEstilos) ?? { porque: a.porque_do_estilo ?? null }).porque,
            escolha: { posicao: i + 1, de: escritas, nota: notaDaCopy(nota), porque: porqueDaCopy(nota, doEnum(v.framework, FRAMEWORKS_IDS), f.escolha.ordem.indexOf(k) + 1, escritas) },
            ...(i === 0 && alternativas.length ? { alternativas } : {}),
            ...(grupoDoTeste ? { teste_ab: { grupo: grupoDoTeste, versao: LETRAS_DO_TESTE[i], ...(i >= (doPlano.get(a.id) ?? 1) ? { arte_sob_demanda: true } : {}) } } : {}),
          },
          roteiro_video: null,
          status: "rascunho",
          evidencia: "E0",
          criado_por: chamador.userId,
        });
      }
    });
  }

  const custoFinal = arred6(custo);
  const totalPlano = await somarCustoDoPlano(servico, p.id, p.client_id, custoFinal);
  if (!criativos.length) throw new ErroHttp(502, "sem_copy", "O estrategista não devolveu nenhuma variação de copy.", { custo_usd: custoFinal });
  const { error: erroTrabalhos } = await servico.from("estudio_trabalhos").insert(trabalhos);
  if (erroTrabalhos) throw new ErroHttp(503, "trabalhos_nao_criados", "A copy foi escrita, mas os trabalhos do Estúdio não foram criados.", { custo_usd: custoFinal });
  const { data: gravados, error: erroCriativos } = await servico.from("ads_criativos").insert(criativos).select("*");
  if (erroCriativos || !gravados) {
    await servico.from("estudio_trabalhos").delete().eq("client_id", p.client_id).in("id", trabalhos.map((t) => t.id as string));
    throw new ErroHttp(503, "criativos_nao_salvos", "A copy foi escrita, mas os criativos não foram salvos.", { custo_usd: custoFinal });
  }
  for (const f of falhas) avisos.push(`Ângulo ${f.id} não foi produzido: ${(f.r as PromiseRejectedResult).reason instanceof Error ? ((f.r as PromiseRejectedResult).reason as Error).message : "falha"}.`);
  for (const f of feitos) for (const k of f.escolha.escolhidos) avisos.push(...f.copies[k].avisos.map((x) => `${f.angulo.nome}: ${x}`));

  return json({
    criativos: gravados,
    trabalho_ids: trabalhos.map((t) => t.id),
    avisos,
    falhas: falhas.map((f) => f.id),
    custo_usd: custoFinal,
    custo_plano_usd: totalPlano,
    saldo_usd: saldo,
    jev_erro: jevErro,
    // Contrato comum dos agentes (caminho): o Estúdio Ads no lote deste plano, com o melhor criativo aberto.
    caminho: caminhoDaMesaAds("Abrir no Estúdio Ads", p.client_id, { etapa: "estudio", plano: p.id, criativo: String((gravados[0] as { id?: unknown } | undefined)?.id ?? "") }, true),
  });
}

/** Caminho interno da Mesa Ads (rota do painel com cliente, etapa e o que abrir), no formato do contrato dos agentes. */
function caminhoDaMesaAds(rotulo: string, clientId: string, alvo: { etapa: string; plano?: string | null; criativo?: string | null }, abrirSozinho = false) {
  const q = new URLSearchParams({ client: clientId, etapa: alvo.etapa });
  if (alvo.plano && UUID.test(alvo.plano)) q.set("plano", alvo.plano);
  if (alvo.criativo && UUID.test(alvo.criativo)) q.set("criativo", alvo.criativo);
  return { rotulo, destino: `/mesa-ads?${q.toString()}`, ...(abrirSozinho ? { abrir_sozinho: true } : {}) };
}

/**
 * copy_variar { criativo_id, pedido?, quantidade? (1 a 5), modelo_id?, referencia_id?, fidelidade?, pesquisar? }
 * -> { criativo, variacoes, avisos, custo_usd, saldo_usd, jev_erro }
 * 02/10: pedido de trocar TODO o conteúdo ("muda todo o conteúdo", "refaz tudo") não acrescenta variação:
 * vira a proposta de criativos_reescrever (todas as variações e cards no lugar, com Confirmar e Desfazer).
 */
async function copyVariar(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const c = await carregarCriativo(servico, corpo.criativo_id);
  await exigirAcessoAoCliente(chamador, c.client_id);
  const qtd = Math.min(5, Math.max(1, Math.round(Number(corpo.quantidade) || 3)));
  // 22/10/2026: "mais ousada" / "mais segura" em um clique (tom e pedido prontos) a partir de uma variação da tela (base).
  const ousadia = ousadiaDoPedido(corpo.ousadia);
  const pedidoEquipe = [ousadia ? ousadia.pedido : "", texto(corpo.pedido, 1500)].filter(Boolean).join(" ");
  const baseDaTela = corpo.base && typeof corpo.base === "object" ? corpo.base as Record<string, unknown> : null;
  if (!ousadia && pedeRefazerTudo(pedidoEquipe)) return await criativosReescrever(servico, chamador, { ...corpo, criativo_id: c.id, plano_id: undefined });
  const plano = c.plano_id ? await carregarPlano(servico, c.plano_id).catch((e) => (registrarFalha("mesa-ads: carregarPlano falhou", e), null)) : null;
  const angulo = plano?.angulos.find((a) => a.id === c.angulo_id) ?? null;
  const briefing = await carregarBriefing(servico, c.client_id, plano?.briefing_id ?? undefined).catch((e) => (registrarFalha("mesa-ads: carregarBriefing falhou", e), null));
  const { modelo, raciocinio } = await resolverModelo(corpo.modelo_id, corpo.raciocinio, "estrategista");
  const tom: TomDoCriativo = (ousadia ? ousadia.tom : null) ?? tomValido(corpo.tom) ?? tomDoPedido(pedidoEquipe, tomValido(c.copy.tom) ?? tomValido(plano?.estrutura.tom) ?? "direto");
  // 02/10: fatos da oferta, ângulos de venda, referência com Fidelidade e mundo real do pedido.
  const avisos: string[] = [];
  let custoExtra = 0;
  const [fatos, vendaLida] = await Promise.all([fatosDoPlano(servico, c.client_id, plano, briefing), vendaDaCopy(servico, c.client_id, plano)]);
  const venda = vendaLida.venda;
  if (vendaLida.aviso) avisos.push(vendaLida.aviso);
  // Da variação da tela, mantém o ângulo de venda dela; senão, a roda de ângulos distintos.
  const anguloDaBase = baseDaTela ? anguloDeVenda(baseDaTela.angulo_de_venda) : null;
  const angulosDeVenda = anguloDaBase ? Array.from({ length: qtd }, () => anguloDaBase) : angulosParaVariacoes(qtd, fatos);
  const replicacao = await replicacaoDaReferencia(servico, chamador, c.client_id, corpo.referencia_id, corpo.fidelidade);
  custoExtra += replicacao.custo;
  if (replicacao.aviso) avisos.push(replicacao.aviso);
  const assunto = [pedidoEquipe, angulo ? `${angulo.nome}. ${angulo.situacao} ${angulo.mecanismo}` : ""].filter(Boolean).join("\n");
  // Base do criativo estático, em paralelo com a pesquisa do mundo real (sem assunto, a copy atual guia a escolha).
  const baseAdsP = baseDoAgente(servico, { agente: "ads.estatico", clientId: c.client_id, pedido: assunto || `${c.copy.titulo ?? ""} ${c.copy.texto_principal ?? ""}`, tarefa: TAREFA, referencia: { tipo: REF_CRIATIVO, id: c.id }, criadoPor: chamador.userId });
  const mundo = await mundoRealDoAssunto(chamador, c.client_id, assunto, corpo.pesquisar !== false, { tipo: REF_CRIATIVO, id: c.id });
  custoExtra += mundo.custo;
  if (mundo.aviso) avisos.push(mundo.aviso);
  const blocoMundo = blocoDoMundoReal(mundo.pesquisa, mundo.entidades);
  // 22/10/2026: criativo vindo de uma campanha da Mesa: a copy parte da peça e do briefing atual da campanha.
  const blocoCampanha = await blocoDaCampanhaParaCopy(servico, c);
  const pedidoDaVariacao = `BRIEFING: ${JSON.stringify(resumoDoBriefing(briefing))}
ÂNGULO: ${JSON.stringify(angulo ? { nome: angulo.nome, situacao: angulo.situacao, mecanismo: angulo.mecanismo, prova: angulo.prova, hipotese: angulo.hipotese } : null)}
COPY ATUAL: ${JSON.stringify(baseDaTela
    ? { texto_principal: texto(baseDaTela.texto_principal, 400), texto_principal_longo: texto(baseDaTela.texto_principal_longo, 2200), titulo: texto(baseDaTela.titulo, 120), descricao: textoOuNulo(baseDaTela.descricao, 120), cta_meta: texto(baseDaTela.cta_meta, 40), framework: doEnum(baseDaTela.framework, FRAMEWORKS_IDS) }
    : { texto_principal: c.copy.texto_principal, titulo: c.copy.titulo, descricao: c.copy.descricao, cta_meta: c.copy.cta_meta, framework: c.copy.framework ?? null })}

${blocoDeRespostaDireta({ fatos, angulos: angulosDeVenda, venda })}
${replicacao.rep ? `\n${replicacao.rep.bloco}\n` : ""}${blocoMundo ? `\n${blocoMundo}\n` : ""}${blocoCampanha ? `\n${blocoCampanha}\n` : ""}
${copyQueConverteParaOPrompt()}

${regrasDoTomParaCopy(tom)}

TAREFA: escreva ${qtd} variação(ões) de texto principal (até 125 caracteres), texto principal longo, título (até 40), descrição e CTA do botão, no tom ${TONS[tom].nome.toLowerCase()}, mudando uma coisa por vez e mantendo o mecanismo do ângulo. Cada variação usa uma estrutura de copy diferente (framework, id da lista), de preferência diferente da atual, e o ângulo de venda pedido (angulo_de_venda). Nada genérico.${pedidoEquipe ? ` Pedido da equipe: ${pedidoEquipe}` : ""}
o_que_mudou: uma frase dizendo a variável que mudou.`;
  const baseAds = await baseAdsP;
  const s = await chamarTexto({
    timeoutMs: TIMEOUT_TEXTO_ADS_MS,
    clientId: c.client_id,
    tarefa: TAREFA,
    agente: AGENTE,
    modeloId: modelo.id,
    sistema: sistemaDoEstrategista("copy", objetivoPorId(plano?.estrutura?.objetivo) ?? objetivoPorId((briefing?.objetivo ?? {}).acao)) + (baseAds.bloco ? `\n\n${baseAds.bloco}` : ""),
    metodo: await metodoDoEstrategista(servico, "gerar"),
    mensagens: [{ papel: "usuario", conteudo: pedidoDaVariacao }],
    raciocinio,
    esquemaJson: ESQUEMA_VARIAR,
    referencia: { tipo: REF_CRIATIVO, id: c.id },
    criadoPor: chamador.userId,
  });
  const escritas = (((s.json as Record<string, unknown>)?.variacoes as Record<string, unknown>[] | undefined) ?? []).slice(0, qtd);
  // 02/10: conferente anti-genérico em código e UMA reescrita das reprovadas.
  const revisao = await reescreverReprovadas(async (pedidoDaReescrita) => {
    const r = await chamarReescrita({
      clientId: c.client_id,
      modeloId: modelo.id,
      objetivo: objetivoPorId(plano?.estrutura?.objetivo) ?? objetivoPorId((briefing?.objetivo ?? {}).acao),
      raciocinio,
      pedido: pedidoDaVariacao,
      escritas,
      pedidoDaReescrita,
      variar: true,
      referencia: { tipo: REF_CRIATIVO, id: c.id },
      criadoPor: chamador.userId,
      base: baseAds.bloco,
    });
    custoExtra += r.custo;
    return r.variacoes;
  }, escritas, fatos, angulosDeVenda);
  if (revisao.erro) avisos.push("A reescrita das variações reprovadas falhou; ficaram as primeiras, com aviso.");
  const brutas = revisao.variacoes as Record<string, unknown>[];
  const copies = brutas.map((v, k) => {
    const anguloVenda = anguloDeVenda(v.angulo_de_venda) ?? angulosDeVenda[k] ?? null;
    const conf = revisao.conferencias[k];
    const reescrita = revisao.reescritas.indexOf(k) >= 0;
    if (conf && conf.reprovada) avisos.push(`Variação ${k + 1}: ${resumoDaConferencia(anguloVenda, conf, reescrita)}`);
    return {
      ...normalizarCopy(v),
      framework: doEnum(v.framework, FRAMEWORKS_IDS),
      o_que_mudou: texto(v.o_que_mudou, 300),
      angulo_de_venda: anguloVenda,
      conferencia_casa: conf ? conferenciaParaGravar(anguloVenda, conf, reescrita) : null,
      ...(replicacao.rep ? { referencia_replicada: { id: replicacao.rep.ref.id, titulo: replicacao.rep.ref.titulo, fidelidade: replicacao.rep.fidelidade, gancho_lido: replicacao.rep.lido ? replicacao.rep.lido.gancho : null } } : {}),
    };
  });
  const conferencia = await conferirCopiesComJev(copies, briefing, { clientId: c.client_id, referencia: { tipo: REF_CRIATIVO, id: c.id }, criadoPor: chamador.userId }, tom === "direto" ? null : tom, { parada: true, venda: { nicho: venda.nicho, fatos: fatos.linhas } });
  // Frente CR: a melhor primeiro pela nota composta do Jev (política como trava), com o porquê em uma linha.
  const ordem = escolherMelhores(conferencia.notas, copies.length).ordem;
  const variacoes = ordem.map((k, i) => ({
    ...copies[k],
    tom,
    jev: conferencia.notas[k] ?? null,
    melhor: i === 0 && copies.length > 1,
    porque: porqueDaCopy(conferencia.notas[k], copies[k].framework, i + 1, copies.length),
    // A nota do Jev como aviso na tela (nunca reescreve sozinho).
    avisos_venda: avisosDaVenda(conferencia.notas[k]),
    ...(ousadia ? { ousadia: ousadia.ousadia } : {}),
    gerado_em: new Date().toISOString(),
  }));
  // Guarda as alternativas no criativo (as 10 mais recentes); a equipe escolhe e salva a copy na tela.
  const alternativas = [...variacoes, ...(Array.isArray(c.copy.alternativas) ? c.copy.alternativas : [])].slice(0, 10);
  const { data: criativo, error } = await servico.from("ads_criativos").update({ copy: { ...c.copy, alternativas } }).eq("id", c.id).eq("client_id", c.client_id).select("*").single();
  if (error || !criativo) throw new ErroHttp(503, "variacoes_nao_salvas", "As variações foram escritas, mas não foram salvas.", { variacoes, uso_id: s.usoId });
  const custo = arred6(s.custoUsd + conferencia.custo + custoExtra);
  await somarCustoDoPlano(servico, c.plano_id, c.client_id, custo);
  return json({ criativo, variacoes, avisos, custo_usd: custo, saldo_usd: s.saldoUsd, jev_erro: conferencia.jev_erro });
}

// ------------------------------------------------------------ "muda todo o conteúdo" (02/10)

/** Criativos por chamada no "muda todo o conteúdo" (um ângulo inteiro com os formatos irmãos). */
const MAX_REESCRITA_POR_VEZ = 24;

/** Parecida demais com a anterior (palavras de 4+ letras em comum): paráfrase, não conteúdo novo. */
function parecidaDemais(nova: string, antiga: string): boolean {
  const palavras = (t: string) => new Set(t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 4));
  const a = palavras(nova), b = palavras(antiga);
  if (a.size < 4 || b.size < 4) return false;
  let comum = 0;
  a.forEach((w) => { if (b.has(w)) comum++; });
  return comum / Math.min(a.size, b.size) >= 0.6;
}

type TrabalhoDoCriativo = { id: string; direcao: Record<string, unknown> | null; legenda: string | null; status: string | null };

async function trabalhosDosCriativos(servico: SupabaseClient, clientId: string, ids: (string | null)[]): Promise<Map<string, TrabalhoDoCriativo>> {
  const validos = [...new Set(ids.filter((x): x is string => !!x && UUID.test(x)))];
  const mapa = new Map<string, TrabalhoDoCriativo>();
  if (!validos.length) return mapa;
  const { data, error } = await servico.from("estudio_trabalhos").select("id, direcao, legenda, status").eq("client_id", clientId).in("id", validos);
  if (error) throw new ErroHttp(503, "trabalhos_indisponiveis", "Não foi possível ler as artes dos criativos.");
  for (const t of (data ?? []) as TrabalhoDoCriativo[]) mapa.set(t.id, t);
  return mapa;
}

/**
 * criativos_reescrever { criativo_id | plano_id, angulo_id?, pedido?, referencia_id?, fidelidade?, tom?, pesquisar?, modelo_id?, raciocinio? }
 * -> { refazer_tudo: true, lote_id, propostas: [{ criativo_id, nome, formato, variacao, antes, depois }], avisos, custo_usd, saldo_usd, jev_erro }
 *
 * "Muda todo o conteúdo" / "refaz tudo" (dono, 02/10: "pedi para mudar todo o conteúdo e ele só
 * acrescentou um card com o mesmo conteúdo"): reescreve TODAS as variações do ângulo numa chamada,
 * no lugar. A variação k substitui a variação k; os formatos irmãos dividem a copy nova; o carrossel
 * mantém a quantidade de cards. Nada muda até o Confirmar (criativos_reescrever_confirmar); o
 * Desfazer volta o conteúdo de antes. Criativo ligado a anúncio da Meta fica como está (aviso).
 */
async function criativosReescrever(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  let base: Criativo | null = null;
  let plano: Plano | null = null;
  if (typeof corpo.criativo_id === "string" && corpo.criativo_id) {
    base = await carregarCriativo(servico, corpo.criativo_id);
    await exigirAcessoAoCliente(chamador, base.client_id);
    plano = base.plano_id ? await carregarPlano(servico, base.plano_id).catch((e) => (registrarFalha("mesa-ads: carregarPlano falhou", e), null)) : null;
  } else {
    plano = await carregarPlano(servico, corpo.plano_id);
    await exigirAcessoAoCliente(chamador, plano.client_id);
  }
  const clientId = base ? base.client_id : plano!.client_id;
  const anguloId = typeof corpo.angulo_id === "string" && corpo.angulo_id ? corpo.angulo_id : base ? base.angulo_id : null;
  let q = servico.from("ads_criativos").select("*").eq("client_id", clientId);
  q = plano ? q.eq("plano_id", plano.id) : q.eq("id", base!.id);
  if (plano && anguloId) q = q.eq("angulo_id", anguloId);
  const { data, error } = await q.order("criado_em", { ascending: true }).limit(MAX_REESCRITA_POR_VEZ);
  if (error) throw new ErroHttp(503, "criativos_indisponiveis", "Não foi possível ler os criativos para reescrever.");
  const lidos = (data ?? []) as Criativo[];
  const avisos: string[] = [];
  const naMeta = lidos.filter((c) => c.ad_id);
  if (naMeta.length) avisos.push(`${naMeta.length} criativo(s) ligado(s) a anúncio na Meta ficaram como estão.`);
  const todos = lidos.filter((c) => !c.ad_id);
  if (!todos.length) throw new ErroHttp(409, "nada_para_reescrever", naMeta.length ? "Todos os criativos deste ângulo estão ligados a anúncios na Meta: crie novas variações em vez de trocar." : "Nenhum criativo para reescrever.");
  // Grupos por variação: os formatos irmãos (mesmo ângulo e variação) dividem a mesma copy.
  const grupos: Criativo[][] = [];
  const porChave = new Map<string, Criativo[]>();
  for (const c of todos) {
    const v = Number(c.copy?.variacao);
    const chave = v > 0 ? `${c.angulo_id}|${v}` : `so|${c.id}`;
    if (!porChave.has(chave)) {
      porChave.set(chave, []);
      grupos.push(porChave.get(chave)!);
    }
    porChave.get(chave)!.push(c);
  }
  const n = grupos.length;
  const trabalhos = await trabalhosDosCriativos(servico, clientId, todos.map((c) => c.trabalho_id));
  const briefing = await carregarBriefing(servico, clientId, plano?.briefing_id ?? undefined).catch((e) => (registrarFalha("mesa-ads: carregarBriefing falhou", e), null));
  const pedidoEquipe = texto(corpo.pedido, 1500) || "muda todo o conteúdo";
  const tom: TomDoCriativo = tomValido(corpo.tom) ?? tomDoPedido(pedidoEquipe, tomValido(base?.copy.tom) ?? tomValido(plano?.estrutura.tom) ?? "direto");
  const regrasTom = TONS[tom];
  const { modelo, raciocinio } = await resolverModelo(corpo.modelo_id, corpo.raciocinio, "estrategista");
  const marca = await lerMarcaParaDirecaoDaMarca(servico, clientId, null).catch((e) => (registrarFalha("mesa-ads: marca não lida na reescrita", e), null));
  let custo = 0;
  let saldo: number | null = null;
  const [fatos, vendaLida] = await Promise.all([fatosDoPlano(servico, clientId, plano, briefing), vendaDaCopy(servico, clientId, plano)]);
  const venda = vendaLida.venda;
  if (vendaLida.aviso) avisos.push(vendaLida.aviso);
  const angulosDeVenda = angulosParaVariacoes(n, fatos);
  const replicacao = await replicacaoDaReferencia(servico, chamador, clientId, corpo.referencia_id, corpo.fidelidade);
  custo += replicacao.custo;
  if (replicacao.aviso) avisos.push(replicacao.aviso);
  const anguloDe = (c: Criativo) => (plano ? plano.angulos.find((a) => a.id === c.angulo_id) ?? null : null);
  const angulosDoLote = grupos.map((g) => anguloDe(g[0])).filter((a, i, l): a is Angulo => !!a && l.findIndex((x) => x && x.id === a.id) === i);
  const assunto = [pedidoEquipe, ...angulosDoLote.map((a) => `${a.nome}. ${a.situacao} ${a.mecanismo}`)].join("\n");
  const cobrarEm = { tipo: REF_CRIATIVO, id: grupos[0][0].id };
  // Base do criativo estático, em paralelo com a pesquisa do mundo real.
  const baseAdsP = baseDoAgente(servico, { agente: "ads.estatico", clientId, pedido: assunto, tarefa: TAREFA, referencia: cobrarEm, criadoPor: chamador.userId });
  const mundo = await mundoRealDoAssunto(chamador, clientId, assunto, corpo.pesquisar !== false, cobrarEm);
  custo += mundo.custo;
  if (mundo.saldo != null) saldo = mundo.saldo;
  if (mundo.aviso) avisos.push(mundo.aviso);
  const blocoMundo = blocoDoMundoReal(mundo.pesquisa, mundo.entidades);
  const cardsDoCarrossel = (g: Criativo[]) => {
    const c = g.find((x) => x.formato === "carrossel");
    const t = c && c.trabalho_id ? trabalhos.get(c.trabalho_id) : null;
    const cards = t && t.direcao && Array.isArray(t.direcao.cards) ? (t.direcao.cards as unknown[]).length : 0;
    return c ? Math.max(3, Math.min(5, cards || 3)) : null;
  };
  const atuais = grupos.map((g, k) => {
    const cp = g[0].copy ?? {};
    const a = anguloDe(g[0]);
    return {
      variacao: k + 1,
      angulo: a ? { nome: a.nome, situacao: a.situacao, mecanismo: a.mecanismo } : null,
      formatos: g.map((x) => x.formato),
      cards_do_carrossel: cardsDoCarrossel(g),
      texto_principal: cp.texto_principal ?? null,
      titulo: cp.titulo ?? null,
      headline_arte: cp.headline_arte ?? null,
      apoio_arte: cp.apoio_arte ?? null,
      cta_arte: cp.cta_arte ?? null,
      cta_meta: cp.cta_meta ?? null,
    };
  });
  const pedido = `BRIEFING: ${JSON.stringify(resumoDoBriefing(briefing))}
MARCA: ${JSON.stringify(marca ? { nome: marca.nomeCliente, tom_de_voz: marca.tomDeVoz, regras: marca.regras } : null)}
CONTEÚDO ATUAL (vai ser TROCADO; não repita nem parafraseie): ${JSON.stringify(atuais)}

${blocoDeRespostaDireta({ fatos, angulos: angulosDeVenda, venda })}
${replicacao.rep ? `\n${replicacao.rep.bloco}\n` : ""}${blocoMundo ? `\n${blocoMundo}\n` : ""}
${copyQueConverteParaOPrompt({ comLayout: true })}

${regrasDoTomParaCopy(tom)}

PEDIDO DA EQUIPE: ${pedidoEquipe}

TAREFA: reescreva TODO o conteúdo das ${n} variação(ões) acima, NO LUGAR: a variação k substitui a variação k (mesma quantidade e mesma ordem; nunca acrescente variação nem card). Conteúdo novo de verdade: outro gancho, outra situação, outro argumento e outra frase da arte; nada de paráfrase do atual nem da mesma ideia com outras palavras. Mantenha o objetivo, a oferta e os formatos de cada variação.
Para cada variação (variacao = 1, 2, ...): framework, angulo_de_venda, texto_principal (até 125 caracteres), texto_principal_longo, titulo (até 40), descricao, cta_meta, headline_arte (até ${regrasTom.headline_max_palavras} palavras), apoio_arte, cta_arte, gancho_visual, estilo_visual (null para manter) e carrossel: nas variações com cards_do_carrossel, exatamente essa quantidade de cards (tensão, explicação, demonstração, objeção, próximo passo), texto_exato curto e a ilustracao de cada um; nas outras, null.
Nada de número, depoimento, prazo, preço ou urgência fora dos FATOS.`;
  const objetivoDaTroca = objetivoPorId(plano?.estrutura?.objetivo) ?? objetivoPorId((briefing?.objetivo ?? {}).acao);
  const baseAds = await baseAdsP;
  const s = await chamarTexto({
    timeoutMs: TIMEOUT_TEXTO_ADS_MS,
    clientId,
    tarefa: TAREFA,
    agente: AGENTE,
    modeloId: modelo.id,
    sistema: sistemaDoEstrategista("copy", objetivoDaTroca) + (baseAds.bloco ? `\n\n${baseAds.bloco}` : ""),
    metodo: await metodoDoEstrategista(servico, "gerar"),
    mensagens: [{ papel: "usuario", conteudo: pedido }],
    raciocinio,
    esquemaJson: ESQUEMA_COPIES,
    referencia: cobrarEm,
    criadoPor: chamador.userId,
  });
  custo += s.custoUsd;
  saldo = s.saldoUsd;
  const brutas = (s.json as Record<string, unknown> | undefined)?.variacoes;
  const escritas = (Array.isArray(brutas) ? brutas as Record<string, unknown>[] : []).slice(0, n);
  if (!escritas.length) throw new ErroHttp(502, "sem_copy", "O estrategista não devolveu o conteúdo novo.", { custo_usd: arred6(custo) });
  if (escritas.length < n) avisos.push(`Vieram ${escritas.length} de ${n} variações; as outras ficam como estão.`);
  const revisao = await reescreverReprovadas(async (pedidoDaReescrita) => {
    const r = await chamarReescrita({ clientId, modeloId: modelo.id, objetivo: objetivoDaTroca, raciocinio, pedido, escritas, pedidoDaReescrita, variar: false, referencia: cobrarEm, criadoPor: chamador.userId, base: baseAds.bloco });
    custo += r.custo;
    saldo = r.saldo;
    return r.variacoes;
  }, escritas, fatos, angulosDeVenda);
  if (revisao.erro) avisos.push("A reescrita das variações reprovadas falhou; ficaram as primeiras, com aviso.");
  const variacoes = revisao.variacoes as Record<string, unknown>[];
  const copies = variacoes.map((v) => normalizarCopy(v));
  const conferencia = await conferirCopiesComJev(
    copies.map((c, i) => ({ texto_principal: c.texto_principal, titulo: c.titulo, descricao: c.descricao, cta_meta: c.cta_meta, texto_na_arte: [texto(variacoes[i].headline_arte, 120), texto(variacoes[i].apoio_arte, 160), texto(variacoes[i].cta_arte, 60)].filter(Boolean).join(" / ") })),
    briefing,
    { clientId, referencia: cobrarEm, criadoPor: chamador.userId },
    tom === "direto" ? null : tom,
    { parada: true, venda: { nicho: venda.nicho, fatos: fatos.linhas } },
  );
  custo += conferencia.custo;
  const logos = await logosDoTexto(variacoes.map(textoDaVariacao).join("\n"), mundo.entidades);
  const lote = crypto.randomUUID();
  const agora = new Date().toISOString();
  const propostas: Record<string, unknown>[] = [];
  for (let k = 0; k < grupos.length; k++) {
    const v = variacoes[k];
    if (!v) continue;
    const copy = normalizarCopy(v);
    const nota = conferencia.notas[k] ?? null;
    const anguloVenda = anguloDeVenda(v.angulo_de_venda) ?? angulosDeVenda[k] ?? null;
    const conf = revisao.conferencias[k];
    const reescrita = revisao.reescritas.indexOf(k) >= 0;
    if (conf && conf.reprovada) avisos.push(`Variação ${k + 1}: ${resumoDaConferencia(anguloVenda, conf, reescrita)}`);
    if (nota?.alerta_politica) avisos.push(`Variação ${k + 1}: o Jev viu risco de política. Revise antes de subir.`);
    const antes = grupos[k][0].copy ?? {};
    if (parecidaDemais(textoDaVariacao(v), textoDaVariacao(antes as VariacaoBruta))) avisos.push(`Variação ${k + 1}: ficou parecida com o conteúdo atual.`);
    const textoDaPeca = textoDaVariacao(v);
    const logosDaPeca = logos.filter((l) => mundo.entidades.some((m) => m.id === l.marca) || entidadesReais(textoDaPeca).some((m) => m.id === l.marca));
    const mundoReal = mundoRealParaGravar([...mundo.entidades, ...entidadesReais(textoDaPeca)].filter((m, i, l) => l.findIndex((x) => x.id === m.id) === i), mundo.pesquisa, logosDaPeca);
    const depois: Record<string, unknown> = {
      texto_principal: copy.texto_principal,
      texto_principal_longo: copy.texto_principal_longo,
      titulo: copy.titulo,
      descricao: copy.descricao,
      cta_meta: copy.cta_meta,
      headline_arte: texto(v.headline_arte, 120),
      apoio_arte: textoOuNulo(v.apoio_arte, 160),
      cta_arte: texto(v.cta_arte, 60),
      framework: doEnum(v.framework, FRAMEWORKS_IDS),
      angulo_de_venda: anguloVenda,
      jev: nota,
      avisos_tom: copy.avisos,
      conferencia_casa: conf ? conferenciaParaGravar(anguloVenda, conf, reescrita) : null,
      escolha: { posicao: k + 1, de: n, nota: notaDaCopy(nota), porque: `Reescrita a pedido da equipe (${pedidoEquipe.slice(0, 80)}).` },
      ...(replicacao.rep ? { referencia_replicada: { id: replicacao.rep.ref.id, titulo: replicacao.rep.ref.titulo, fidelidade: replicacao.rep.fidelidade, gancho_lido: replicacao.rep.lido ? replicacao.rep.lido.gancho : null } } : {}),
      ...(mundoReal ? { mundo_real: mundoReal } : {}),
    };
    for (const c of grupos[k]) {
      const gancho = texto(v.gancho_visual, 600) || String((c.copy && c.copy.gancho_visual) || "");
      const textos = roteiroDaVariacao(v, c.formato, gancho, regrasTom.headline_max_caracteres).map((r) => r.texto);
      const pendente: ReescritaPendente = { lote, pedido: pedidoEquipe, depois, textos_dos_cards: textos, criado_em: agora };
      const { error: e } = await servico.from("ads_criativos").update({ copy: copyComProposta(c.copy ?? {}, pendente) }).eq("id", c.id).eq("client_id", clientId);
      if (e) throw new ErroHttp(503, "proposta_nao_salva", "O conteúdo novo foi escrito, mas a proposta não foi salva.", { custo_usd: arred6(custo) });
      propostas.push({ criativo_id: c.id, nome: c.nome, formato: c.formato, variacao: k + 1, angulo_de_venda: anguloVenda, ...resumoDaProposta(c.copy ?? {}, depois) });
    }
  }
  const custoFinal = arred6(custo);
  await somarCustoDoPlano(servico, plano ? plano.id : null, clientId, custoFinal);
  return json({ refazer_tudo: true, lote_id: lote, propostas, avisos, custo_usd: custoFinal, saldo_usd: saldo, jev_erro: conferencia.jev_erro });
}

/** Os criativos do lote pedidos pela tela (só os do cliente). */
async function criativosDoLote(servico: SupabaseClient, clientId: string, bruto: unknown): Promise<Criativo[]> {
  const ids = [...new Set((Array.isArray(bruto) ? bruto : []).map(String).filter((x) => UUID.test(x)))].slice(0, MAX_REESCRITA_POR_VEZ);
  if (!ids.length) throw new ErroHttp(400, "criativo_ids_vazio", "Diga quais criativos fazem parte da troca.");
  const { data, error } = await servico.from("ads_criativos").select("*").eq("client_id", clientId).in("id", ids);
  if (error) throw new ErroHttp(503, "criativos_indisponiveis", "Não foi possível ler os criativos.");
  return (data ?? []) as Criativo[];
}

function loteValido(v: unknown): string {
  const lote = String(v ?? "");
  if (!UUID.test(lote)) throw new ErroHttp(400, "lote_id_invalido", "lote_id precisa ser um UUID.");
  return lote;
}

/**
 * criativos_reescrever_confirmar { client_id, lote_id, criativo_ids[] } -> { criativos, aplicados, aviso, custo_usd: 0 }
 * Troca NO LUGAR: a copy de cada criativo e o texto dos cards da arte (mesmos cards, mesma ordem,
 * layout intacto). O antes fica guardado para o Desfazer. Sem IA.
 */
async function criativosReescreverConfirmar(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const clientId = String(corpo.client_id ?? "");
  await exigirAcessoAoCliente(chamador, clientId);
  const lote = loteValido(corpo.lote_id);
  const criativos = await criativosDoLote(servico, clientId, corpo.criativo_ids);
  const trabalhos = await trabalhosDosCriativos(servico, clientId, criativos.map((c) => c.trabalho_id));
  const aplicados: unknown[] = [];
  let artesSemTexto = 0;
  const agora = new Date().toISOString();
  for (const c of criativos) {
    const p = propostaDoLote(c.copy, lote);
    if (!p) continue;
    const t = c.trabalho_id ? trabalhos.get(c.trabalho_id) ?? null : null;
    const cardsAntes = t && t.direcao && Array.isArray(t.direcao.cards) ? t.direcao.cards as Record<string, unknown>[] : null;
    const nova = copyConfirmada(c.copy, p, { cards: cardsAntes, legenda: t ? t.legenda : null }, agora);
    const { data, error } = await servico.from("ads_criativos").update({ copy: nova }).eq("id", c.id).eq("client_id", clientId).select("*").single();
    if (error || !data) throw new ErroHttp(503, "reescrita_nao_aplicada", "Não foi possível trocar o conteúdo de um dos criativos. O que já foi trocado pode ser desfeito.");
    if (t && cardsAntes) {
      const mundo = p.depois.mundo_real as { logos?: LogoReal[] } | undefined;
      const direcao: Record<string, unknown> = { ...t.direcao, cards: cardsComTextoNovo(cardsAntes, p.textos_dos_cards, String(p.depois.cta_arte ?? "")), conteudo_trocado_em: agora };
      if (mundo && Array.isArray(mundo.logos) && mundo.logos.length) direcao.logos_reais = mundo.logos;
      const { error: e } = await servico.from("estudio_trabalhos").update({ direcao, legenda: String(p.depois.texto_principal_longo ?? t.legenda ?? "") }).eq("id", t.id).eq("client_id", clientId);
      if (e) {
        registrarFalha("mesa-ads: texto novo não foi para a direção da arte", e, { trabalho_id: t.id });
        artesSemTexto++;
      }
    }
    aplicados.push(data);
  }
  if (!aplicados.length) throw new ErroHttp(409, "proposta_inexistente", "Esta troca já foi confirmada, descartada ou substituída por outra.");
  return json({
    criativos: aplicados,
    aplicados: aplicados.length,
    aviso: artesSemTexto ? `A copy foi trocada, mas ${artesSemTexto} arte(s) não receberam o texto novo.` : "Conteúdo trocado no lugar. Gere a arte de novo para o texto novo entrar na peça.",
    custo_usd: 0,
  });
}

/** criativos_reescrever_desfazer { client_id, lote_id, criativo_ids[] } -> { criativos, desfeitos, custo_usd: 0 } (sem IA). */
async function criativosReescreverDesfazer(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const clientId = String(corpo.client_id ?? "");
  await exigirAcessoAoCliente(chamador, clientId);
  const lote = loteValido(corpo.lote_id);
  const criativos = await criativosDoLote(servico, clientId, corpo.criativo_ids);
  const trabalhos = await trabalhosDosCriativos(servico, clientId, criativos.map((c) => c.trabalho_id));
  const desfeitos: unknown[] = [];
  for (const c of criativos) {
    const volta = copyDesfeita(c.copy ?? {}, lote);
    if (!volta) continue;
    const { data, error } = await servico.from("ads_criativos").update({ copy: volta.copy }).eq("id", c.id).eq("client_id", clientId).select("*").single();
    if (error || !data) throw new ErroHttp(503, "desfazer_falhou", "Não foi possível voltar o conteúdo de um dos criativos.");
    const t = c.trabalho_id ? trabalhos.get(c.trabalho_id) ?? null : null;
    if (t && volta.cards) {
      const direcao: Record<string, unknown> = { ...t.direcao, cards: volta.cards };
      delete direcao.conteudo_trocado_em;
      const { error: e } = await servico.from("estudio_trabalhos").update({ direcao, legenda: volta.legenda ?? t.legenda }).eq("id", t.id).eq("client_id", clientId);
      if (e) registrarFalha("mesa-ads: texto antigo não voltou para a direção da arte", e, { trabalho_id: t.id });
    }
    desfeitos.push(data);
  }
  if (!desfeitos.length) throw new ErroHttp(409, "nada_para_desfazer", "Não há troca confirmada deste lote para desfazer.");
  return json({ criativos: desfeitos, desfeitos: desfeitos.length, custo_usd: 0 });
}

/** criativos_reescrever_descartar { client_id, lote_id, criativo_ids[] } -> { descartados, custo_usd: 0 }: apaga a proposta sem mudar nada. */
async function criativosReescreverDescartar(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const clientId = String(corpo.client_id ?? "");
  await exigirAcessoAoCliente(chamador, clientId);
  const lote = loteValido(corpo.lote_id);
  const criativos = await criativosDoLote(servico, clientId, corpo.criativo_ids);
  let descartados = 0;
  for (const c of criativos) {
    if (!propostaDoLote(c.copy, lote)) continue;
    const copy = { ...c.copy };
    delete copy.reescrita_pendente;
    const { error } = await servico.from("ads_criativos").update({ copy }).eq("id", c.id).eq("client_id", clientId);
    if (error) throw new ErroHttp(503, "descartar_falhou", "Não foi possível descartar a proposta.");
    descartados++;
  }
  return json({ descartados, custo_usd: 0 });
}

/** referencia_ler_texto { client_id, referencia_id, forcar? } -> { referencia_id, texto_lido, custo_usd, saldo_usd }: o texto escrito na imagem (leitor barato). */
async function referenciaLerTexto(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const clientId = String(corpo.client_id ?? "");
  await exigirAcessoAoCliente(chamador, clientId);
  const ref = await carregarReferencia(servico, clientId, corpo.referencia_id);
  const r = await textoLidoDaReferenciaAds(servico, chamador, clientId, ref, corpo.forcar === true);
  if (!r.lido) throw new ErroHttp(422, "referencia_sem_imagem", "Esta referência não tem imagem guardada para ler o texto. Abra a referência e suba um print.");
  return json({ referencia_id: ref.id, texto_lido: r.lido, custo_usd: arred6(r.custo), saldo_usd: r.saldo });
}

/**
 * mundo_real_ler { criativo_id, pesquisar? } -> { criativo, mundo_real, avisos, custo_usd, saldo_usd }
 * Logos reais das marcas citadas no criativo (grátis) e, só com pesquisar: true, a pesquisa web
 * (fatos, passos e fontes; leitor barato, custo contado). Grava em copy.mundo_real.
 */
async function mundoRealLer(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const c = await carregarCriativo(servico, corpo.criativo_id);
  await exigirAcessoAoCliente(chamador, c.client_id);
  const textoDoCriativo = textoDaVariacao(c.copy as VariacaoBruta);
  const mundo = await mundoRealDoAssunto(chamador, c.client_id, textoDoCriativo, corpo.pesquisar === true, { tipo: REF_CRIATIVO, id: c.id });
  const logos = await logosDoTexto(textoDoCriativo, mundo.entidades);
  const anterior = (c.copy.mundo_real ?? null) as { pesquisa?: PesquisaReal | null } | null;
  const mundoReal = mundoRealParaGravar(mundo.entidades, mundo.pesquisa ?? (anterior && anterior.pesquisa) ?? null, logos);
  const avisos = mundo.aviso ? [mundo.aviso] : [];
  if (!mundoReal) return json({ criativo: c, mundo_real: null, avisos: [...avisos, "Nenhuma marca ou app real citado neste criativo."], custo_usd: arred6(mundo.custo), saldo_usd: mundo.saldo });
  const { data, error } = await servico.from("ads_criativos").update({ copy: { ...c.copy, mundo_real: mundoReal } }).eq("id", c.id).eq("client_id", c.client_id).select("*").single();
  if (error || !data) throw new ErroHttp(503, "mundo_real_nao_salvo", "Os logos e as fontes foram achados, mas não foram salvos.", { custo_usd: arred6(mundo.custo) });
  if (mundo.custo) await somarCustoDoPlano(servico, c.plano_id, c.client_id, arred6(mundo.custo));
  return json({ criativo: data, mundo_real: mundoReal, avisos, custo_usd: arred6(mundo.custo), saldo_usd: mundo.saldo });
}

/** Período pedido: periodo_inicio/periodo_fim ou os últimos `dias` (padrão 30), fechando hoje em São Paulo. */
function lerPeriodo(corpo: Record<string, unknown>): { inicio: string; fim: string } {
  const p = (corpo.periodo ?? {}) as Record<string, unknown>;
  const inicio = String(corpo.periodo_inicio ?? p.inicio ?? "");
  const fim = String(corpo.periodo_fim ?? p.fim ?? "");
  if (inicio || fim) {
    if (!DATA.test(inicio) || !DATA.test(fim) || fim < inicio) {
      throw new ErroHttp(400, "periodo_invalido", "Informe periodo_inicio e periodo_fim (AAAA-MM-DD), com o fim depois do início.");
    }
    return { inicio, fim };
  }
  const dias = Math.min(365, Math.max(1, Math.round(Number(corpo.dias) || 30)));
  const hoje = hojeSaoPaulo();
  return { inicio: somarDias(hoje, -(dias - 1)), fim: hoje };
}

/**
 * resultados_ler { client_id, periodo_inicio?, periodo_fim?, dias? (padrão 30) }
 * -> { periodo, criativos: [{ ...criativo, metricas, diagnostico }], sem_vinculo, custo_usd: 0 }
 * Grátis e sem IA: conta e tabela DIAGNOSTICO em código (calculos.ts).
 */
async function resultadosLer(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const clientId = String(corpo.client_id ?? "");
  await exigirAcessoAoCliente(chamador, clientId);
  const periodo = lerPeriodo(corpo);
  const [{ data: ligados, error }, anuncios, briefing] = await Promise.all([
    servico.from("ads_criativos").select("id, nome, plano_id, angulo_id, formato, status, ad_id, evidencia, trabalho_id, copy").eq("client_id", clientId).not("ad_id", "is", null).limit(500),
    lerAnunciosDoCliente(servico, clientId),
    carregarBriefing(servico, clientId).catch((e) => (registrarFalha("mesa-ads: carregarBriefing falhou", e), null)),
  ]);
  if (error) throw new ErroHttp(503, "criativos_indisponiveis", "Não foi possível ler os criativos do cliente.");
  const lista = (ligados as (Criativo & { ad_id: string })[] | null) ?? [];
  const diarias = porAnuncio(await lerDiarias(servico, clientId, { desde: periodo.inicio, ate: periodo.fim }));
  const tolera = numeroOuNulo((briefing?.objetivo ?? {}).custo_toleravel_brl);
  const criativos = lista.map((c) => {
    const linhas = diarias.get(c.ad_id) ?? [];
    const metricas = somarMetricas(linhas);
    return { ...c, metricas, diagnostico: diagnosticar(metricas, linhas, tolera) };
  });
  const vinculados = new Set(lista.map((c) => c.ad_id));
  const semVinculo = anuncios
    .filter((a) => !vinculados.has(a.ad_id))
    .map((a) => {
      const m = somarMetricas(diarias.get(a.ad_id) ?? []);
      return { ad_id: a.ad_id, ad_name: a.ad_name, titulo: a.titulo, thumbnail_url: a.thumbnail_url || a.image_url, effective_status: a.effective_status, gasto: m.gasto, impressoes: m.impressoes, resultados: m.resultados };
    })
    .sort((x, y) => y.gasto - x.gasto);
  return json({ periodo, criativos, sem_vinculo: semVinculo, custo_toleravel_brl: tolera, custo_usd: 0 });
}

/**
 * aprendizado_registrar { criativo_id, periodo_inicio, periodo_fim, texto?, modelo_id? }
 * -> { aprendizado, criativo, memoria, custo_usd, saldo_usd }
 */
async function aprendizadoRegistrar(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const c = await carregarCriativo(servico, corpo.criativo_id);
  await exigirAcessoAoCliente(chamador, c.client_id);
  if (!c.ad_id) throw new ErroHttp(409, "criativo_sem_anuncio", "Ligue o criativo ao anúncio da Meta antes de registrar o aprendizado.");
  const inicio = String(corpo.periodo_inicio ?? "");
  const fim = String(corpo.periodo_fim ?? "");
  if (!DATA.test(inicio) || !DATA.test(fim) || fim < inicio) {
    throw new ErroHttp(400, "periodo_invalido", "Informe periodo_inicio e periodo_fim (AAAA-MM-DD), com o fim depois do início.");
  }
  const linhas = await lerDiarias(servico, c.client_id, { adIds: [c.ad_id], desde: inicio, ate: fim });
  const m = somarMetricas(linhas);
  // E3 pede resultado documentado: sem gasto e entrega no período, não há o que registrar.
  if (!(m.gasto > 0) || m.impressoes <= 0) {
    throw new ErroHttp(409, "sem_metricas_no_periodo", "Este anúncio não tem gasto nem impressões no período. Sem dado documentado, não há aprendizado E3.");
  }
  const plano = c.plano_id ? await carregarPlano(servico, c.plano_id).catch((e) => (registrarFalha("mesa-ads: carregarPlano falhou", e), null)) : null;
  const angulo = plano?.angulos.find((a) => a.id === c.angulo_id) ?? null;
  const briefing = await carregarBriefing(servico, c.client_id, plano?.briefing_id ?? undefined).catch((e) => (registrarFalha("mesa-ads: carregarBriefing falhou", e), null));
  const tolera = numeroOuNulo((briefing?.objetivo ?? {}).custo_toleravel_brl);
  const diagnostico = diagnosticar(m, linhas, tolera);
  const direcao = direcaoDoResultado(m, tolera);

  // Aprendizados anteriores do mesmo ângulo (mesmo plano e angulo_id) para a E4.
  let anteriores: { evidencia: string; periodo_fim: string | null; direcao: string | null }[] = [];
  if (c.plano_id && c.angulo_id) {
    const { data: irmaos } = await servico.from("ads_criativos").select("id").eq("client_id", c.client_id).eq("plano_id", c.plano_id).eq("angulo_id", c.angulo_id);
    const idsIrmaos = ((irmaos as { id: string }[] | null) ?? []).map((x) => x.id);
    if (idsIrmaos.length) {
      const { data: aps } = await servico.from("ads_aprendizados").select("evidencia, periodo_fim, diagnostico").eq("client_id", c.client_id).in("criativo_id", idsIrmaos);
      anteriores = ((aps as { evidencia: string; periodo_fim: string | null; diagnostico: Record<string, unknown> }[] | null) ?? [])
        .map((x) => ({ evidencia: x.evidencia, periodo_fim: x.periodo_fim, direcao: typeof x.diagnostico?.direcao === "string" ? x.diagnostico.direcao : null }));
    }
  }
  const evidencia = evidenciaDoAprendizado(anteriores, direcao, inicio);

  let textoFinal = texto(corpo.texto, 4000);
  let custo = 0;
  let saldo: number | null = null;
  let usoId: string | null = null;
  if (!textoFinal) {
    const [{ modelo, raciocinio }, baseAds] = await Promise.all([
      resolverModelo(corpo.modelo_id, corpo.raciocinio, "estrategista", "low"),
      // Base do gestor de ads: a leitura dos números e o próximo teste.
      baseDoAgente(servico, {
        agente: "ads.gestor",
        clientId: c.client_id,
        pedido: `Aprendizado do anúncio "${c.nome}" (${c.formato}) de ${inicio} a ${fim} e o próximo teste.${angulo ? ` Hipótese do ângulo: ${angulo.hipotese}` : ""}`,
        tarefa: TAREFA,
        referencia: { tipo: REF_CRIATIVO, id: c.id },
        criadoPor: chamador.userId,
      }),
    ]);
    const s = await chamarTexto({
      timeoutMs: TIMEOUT_TEXTO_ADS_MS,
      clientId: c.client_id,
      tarefa: TAREFA,
      agente: AGENTE,
      modeloId: modelo.id,
      sistema: sistemaDoEstrategista("conta") + (baseAds.bloco ? `\n\n${baseAds.bloco}` : ""),
      metodo: await metodoDoEstrategista(servico, "gerar"),
      mensagens: [{
        papel: "usuario",
        conteudo: `Registre o aprendizado deste criativo em até 4 frases, exatamente no formato: "No projeto X, para a oferta Y, no período Z, a execução A apresentou [resultado] em comparação com B, sob [condições]. Ainda não sabemos [incerteza]. O próximo teste mudará [componente]."
Use só os números abaixo; comparação sem base vira "sem base de comparação registrada".
CLIENTE: ${JSON.stringify({ oferta: briefing?.oferta ?? null, objetivo: briefing?.objetivo ?? null })}
CRIATIVO: ${JSON.stringify({ nome: c.nome, formato: c.formato, copy: { texto_principal: c.copy.texto_principal, titulo: c.copy.titulo }, angulo: angulo ? { nome: angulo.nome, hipotese: angulo.hipotese } : null })}
PERÍODO: ${inicio} a ${fim}
MÉTRICAS: ${JSON.stringify(m)}
DIAGNÓSTICO (código): ${JSON.stringify({ situacao: diagnostico.situacao, sinais: diagnostico.sinais, direcao })}`,
      }],
      raciocinio,
      esquemaJson: ESQUEMA_APRENDIZADO,
      referencia: { tipo: REF_CRIATIVO, id: c.id },
      criadoPor: chamador.userId,
      maxTokensSaida: 1500,
    });
    textoFinal = texto((s.json as Record<string, unknown>)?.texto, 4000);
    custo = s.custoUsd;
    saldo = s.saldoUsd;
    usoId = s.usoId;
    if (!textoFinal) throw new ErroHttp(502, "aprendizado_vazio", "O estrategista não devolveu o texto do aprendizado. Escreva o texto e tente de novo.", { uso_id: usoId });
  }

  const { data: aprendizado, error } = await servico
    .from("ads_aprendizados")
    .insert({
      client_id: c.client_id,
      criativo_id: c.id,
      plano_id: c.plano_id,
      periodo_inicio: inicio,
      periodo_fim: fim,
      metricas: m,
      diagnostico: { ...diagnostico, direcao, angulo_id: c.angulo_id },
      texto: textoFinal,
      evidencia,
      criado_por: chamador.userId,
    })
    .select("*")
    .single();
  if (error || !aprendizado) throw new ErroHttp(503, "aprendizado_nao_salvo", "Não foi possível salvar o aprendizado.", { uso_id: usoId });

  const novaEvidencia = maiorEvidencia(c.evidencia, evidencia);
  const { data: criativo } = await servico.from("ads_criativos").update({ evidencia: novaEvidencia }).eq("id", c.id).eq("client_id", c.client_id).select("*").single();
  // A referência do anúncio próprio acompanha a evidência conquistada.
  const { data: refs } = await servico.from("ads_referencias").select("id, evidencia").eq("client_id", c.client_id).eq("ad_id", c.ad_id);
  for (const r of (refs as { id: string; evidencia: string }[] | null) ?? []) {
    const e = maiorEvidencia(r.evidencia, evidencia);
    if (e !== r.evidencia) await servico.from("ads_referencias").update({ evidencia: e }).eq("id", r.id).eq("client_id", c.client_id);
  }
  await somarCustoDoPlano(servico, c.plano_id, c.client_id, custo);

  // Memória do estrategista de ads: o aprendizado também vira memória do
  // agente (além de ads_aprendizados, que o contexto do estrategista já lê).
  // Frente H: grava pelo cérebro do cliente (área ads, resultado medido), que
  // conta reforço em vez de duplicar e aposenta o que o novo contradiz.
  let memoria: Record<string, unknown> = { gravada: false, onde_fica: "ads_aprendizados" };
  if (MEMORIA_ACEITA_ESTRATEGISTA_ADS) {
    const g = await gravarNoCerebro(servico, {
      client_id: c.client_id,
      area: "ads",
      categoria: "performou",
      texto: String((aprendizado as { texto?: string } | null)?.texto ?? ""),
      evidencia: `Evidência ${evidencia}, período ${inicio} a ${fim}`,
      fonte: "mesa_ads",
      criado_por: chamador.userId,
      referencia_id: (aprendizado as { id?: string } | null)?.id ?? null,
    });
    memoria = g.gravada
      ? { gravada: true, onde_fica: "agente_memoria e ads_aprendizados", situacao: g.situacao, avisos: g.avisos }
      : { gravada: false, motivo: g.erro, onde_fica: "ads_aprendizados" };
  }
  return json({ aprendizado, criativo: criativo ?? c, memoria, custo_usd: custo, saldo_usd: saldo });
}

// ============================================================ Mesa Ads v2

// ------------------------------------------------------------ busca segura

const AGENTE_HTTP = "Mozilla/5.0 (compatible; AceleriqMesaAds/2.0)";
const AVISO_INSTAGRAM = "O Instagram não liberou a imagem sem login. Suba o print da peça na referência para completar a ficha.";
const AVISO_BEHANCE = "O Behance bloqueia a leitura automática da página. Abra o projeto, clique com o botão direito em cada imagem, copie o endereço da imagem e cole aqui em Adicionar imagens (ou suba prints).";
/** Máximo de links de imagem colados pela equipe numa abertura. */
const MAX_IMAGENS_COLADAS = 12;

/** Confere no DNS que o host não aponta para rede interna (quando o runtime deixa resolver). */
async function hostResolvePublico(host: string): Promise<boolean> {
  if (/^[\d.]+$/.test(host) || host.startsWith("[")) return true; // IP literal já conferido em urlPublicaSegura
  const resolver = (Deno as unknown as { resolveDns?: (h: string, t: "A" | "AAAA") => Promise<string[]> }).resolveDns;
  if (typeof resolver !== "function") return true;
  const [v4, v6] = await Promise.all([
    resolver(host, "A").catch(() => [] as string[]),
    resolver(host, "AAAA").catch(() => [] as string[]),
  ]);
  return !v4.some((ip) => ipv4Interno(ip)) && !v6.some((ip) => ipv6Interno(ip));
}

type Buscado = { url: URL; tipo: string; bytes: Uint8Array };

/**
 * GET de um link público: redirecionamento conferido a cada salto (só https
 * público, nada de IP interno), tempo limite e teto de bytes. `cortar` guarda
 * só o começo (páginas grandes); sem ele, passar do teto devolve null.
 * Nunca lança: falha vira null.
 */
async function buscarSeguro(inicial: string, opcoes: { maxBytes: number; aceitar?: string; cortar?: boolean; timeoutMs?: number }): Promise<Buscado | null> {
  let url = urlPublicaSegura(inicial);
  for (let salto = 0; url && salto < 5; salto++) {
    if (!(await hostResolvePublico(url.hostname))) return null;
    let res: Response;
    try {
      res = await fetch(url, {
        redirect: "manual",
        headers: { "User-Agent": AGENTE_HTTP, "Accept-Language": "pt-BR,pt;q=0.9,en;q=0.8", ...(opcoes.aceitar ? { Accept: opcoes.aceitar } : {}) },
        signal: AbortSignal.timeout(opcoes.timeoutMs ?? TIMEOUT_BUSCA_MS),
      });
    } catch {
      return null;
    }
    if (res.status >= 300 && res.status < 400) {
      const destino = res.headers.get("location");
      await res.body?.cancel().catch(() => {});
      if (!destino) return null;
      try {
        url = urlPublicaSegura(new URL(destino, url).toString());
      } catch {
        return null;
      }
      continue;
    }
    if (!res.ok || !res.body) {
      await res.body?.cancel().catch(() => {});
      return null;
    }
    const declarado = Number(res.headers.get("content-length") || 0);
    if (declarado > opcoes.maxBytes && !opcoes.cortar) {
      await res.body.cancel().catch(() => {});
      return null;
    }
    const partes: Uint8Array[] = [];
    let total = 0;
    const leitor = res.body.getReader();
    try {
      for (;;) {
        const { done, value } = await leitor.read();
        if (done) break;
        if (total + value.byteLength > opcoes.maxBytes) {
          await leitor.cancel().catch(() => {});
          if (!opcoes.cortar) return null;
          partes.push(value.slice(0, opcoes.maxBytes - total));
          total = opcoes.maxBytes;
          break;
        }
        partes.push(value);
        total += value.byteLength;
      }
    } catch {
      return null;
    }
    const bytes = new Uint8Array(total);
    let pos = 0;
    for (const p of partes) {
      bytes.set(p, pos);
      pos += p.byteLength;
    }
    return { url, tipo: (res.headers.get("content-type") || "").toLowerCase(), bytes };
  }
  return null;
}

const textoDe = (b: Buscado) => new TextDecoder().decode(b.bytes);

async function buscarJson(url: string, aceitar = "application/json"): Promise<Record<string, unknown> | null> {
  const b = await buscarSeguro(url, { maxBytes: 1024 * 1024, aceitar });
  if (!b) return null;
  try {
    const v = JSON.parse(textoDe(b));
    return v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

/** Executa `fn` sobre os itens com no máximo `n` ao mesmo tempo; o resultado segue a ordem da lista. */
async function emParalelo<T, R>(itens: T[], n: number, fn: (x: T, i: number) => Promise<R>): Promise<R[]> {
  const saida: R[] = new Array(itens.length);
  let proximo = 0;
  const trabalhador = async () => {
    while (proximo < itens.length) {
      const i = proximo++;
      saida[i] = await fn(itens[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(n, itens.length) }, trabalhador));
  return saida;
}

const extDoMime = (m: string) => (m === "image/png" ? "png" : m === "image/webp" ? "webp" : "jpg");
const idSeguro = (s: string) => s.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 80) || "sem-id";

/** Baixa uma imagem pública (png, jpeg ou webp, até 12 MB) e guarda no bucket mesa. */
async function guardarImagem(servico: SupabaseClient, url: string, caminhoSemExt: string): Promise<{ caminho: string; mime: string } | null> {
  const b = await buscarSeguro(url, { maxBytes: MAX_BYTES_IMAGEM, aceitar: "image/webp,image/png,image/jpeg;q=0.9,image/*;q=0.5" });
  if (!b) return null;
  const mime = mimeDaImagem(b.bytes);
  if (!mime) return null;
  const caminho = `${caminhoSemExt}.${extDoMime(mime)}`;
  const { error } = await servico.storage.from("mesa").upload(caminho, new Blob([new Uint8Array(b.bytes)], { type: mime }), { contentType: mime, upsert: true });
  return error ? null : { caminho, mime };
}

/** URLs assinadas (1 h) do bucket mesa, por caminho. */
async function assinarCaminhos(servico: SupabaseClient, caminhos: string[]): Promise<Map<string, string>> {
  const unicos = [...new Set(caminhos.filter(Boolean))];
  const mapa = new Map<string, string>();
  if (!unicos.length) return mapa;
  const { data } = await servico.storage.from("mesa").createSignedUrls(unicos, URL_ASSINADA_S);
  for (const d of (data ?? []) as { path: string | null; signedUrl: string | null }[]) {
    if (d.path && d.signedUrl) mapa.set(d.path, d.signedUrl);
  }
  return mapa;
}

/** Caminho do bucket mesa que esta referência pode usar (pasta do cliente ou pastas compartilhadas da agência). */
function caminhoPermitido(ref: { client_id: string | null }, clientId: string, caminho: unknown): caminho is string {
  if (typeof caminho !== "string" || !caminho || caminho.includes("..")) return false;
  if (ref.client_id) return caminho.startsWith(`${clientId}/`);
  return caminho.startsWith("biblioteca/") || caminho.startsWith("globais/");
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", new Uint8Array(bytes));
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const slugArquivo = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80) || "arquivo";

// ------------------------------------------------------------ enriquecer link

type PaginaRef = { titulo: string | null; descricao: string | null; site: string | null; tipo: string; extra: Record<string, unknown> };
type Enriquecido = { pagina: PaginaRef | null; imagens: { url: string; legenda: string }[]; aviso: string | null };

const strOuNulo = (v: unknown, max = 2000) => (typeof v === "string" && v.trim() ? semTravessao(v.trim()).slice(0, max) : null);

/**
 * Enriquecimento de um link de referência, sem IA: YouTube pela miniatura do
 * id e oEmbed; GitHub pela API pública (descrição, estrelas, tópicos, começo do
 * README e imagens dele); Spotify pelo oEmbed; Behance pelas imagens dos
 * módulos; o resto (Instagram, Pinterest, sites) pelas og:tags.
 */
async function enriquecerLink(bruto: string): Promise<Enriquecido> {
  const u = urlPublicaSegura(bruto);
  if (!u) return { pagina: null, imagens: [], aviso: "O link precisa ser https público." };
  const tipo = tipoDoLink(u);
  const link = u.toString();

  if (tipo === "imagem") {
    return { pagina: { titulo: null, descricao: null, site: u.hostname, tipo: "imagem", extra: {} }, imagens: [{ url: link, legenda: "Imagem do link" }], aviso: null };
  }

  if (tipo === "youtube") {
    const id = idDoYoutube(u);
    const o = await buscarJson(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(link)}`);
    return {
      pagina: {
        titulo: strOuNulo(o?.title, 300),
        descricao: o?.author_name ? `Canal: ${String(o.author_name)}` : null,
        site: "YouTube",
        tipo: "video",
        extra: { video_id: id, canal: strOuNulo(o?.author_name, 200), canal_url: strOuNulo(o?.author_url, 400) },
      },
      imagens: id ? [{ url: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`, legenda: "Miniatura do vídeo" }] : [],
      aviso: id ? null : "Não achei o id do vídeo neste link do YouTube.",
    };
  }

  const repo = tipo === "github" ? repoDoGithub(u) : null;
  if (repo) {
    const base = `https://api.github.com/repos/${repo.dono}/${repo.repo}`;
    const [info, readme] = await Promise.all([
      buscarJson(base, "application/vnd.github+json"),
      buscarSeguro(`${base}/readme`, { maxBytes: 400 * 1024, aceitar: "application/vnd.github.raw", cortar: true }),
    ]);
    const md = readme ? textoDe(readme) : "";
    const licenca = (info?.license ?? null) as { spdx_id?: string } | null;
    return {
      pagina: {
        titulo: strOuNulo(info?.full_name, 200) ?? `${repo.dono}/${repo.repo}`,
        descricao: strOuNulo(info?.description, 1000),
        site: "GitHub",
        tipo: "repositorio",
        extra: {
          estrelas: typeof info?.stargazers_count === "number" ? info.stargazers_count : null,
          topicos: Array.isArray(info?.topics) ? (info!.topics as unknown[]).map(String).slice(0, 20) : [],
          linguagem: strOuNulo(info?.language, 60),
          site_do_projeto: strOuNulo(info?.homepage, 400),
          licenca: licenca?.spdx_id ?? null,
          atualizado_em: strOuNulo(info?.pushed_at, 40),
          readme_inicio: md ? semTravessao(md.slice(0, 3000)) : null,
        },
      },
      imagens: [
        { url: `https://opengraph.githubassets.com/1/${repo.dono}/${repo.repo}`, legenda: "Cartão do repositório" },
        ...imagensDoReadme(md, repo.dono, repo.repo, 8).map((x, i) => ({ url: x, legenda: `Imagem ${i + 1} do README` })),
      ],
      aviso: info ? null : "A API pública do GitHub não respondeu (limite de 60 consultas por hora sem chave). Abra de novo mais tarde para trazer descrição e estrelas.",
    };
  }

  if (tipo === "spotify") {
    const o = await buscarJson(`https://open.spotify.com/oembed?url=${encodeURIComponent(link)}`);
    const capa = strOuNulo(o?.thumbnail_url, 800);
    return {
      pagina: { titulo: strOuNulo(o?.title, 300), descricao: null, site: "Spotify", tipo: strOuNulo(o?.type, 40) ?? "audio", extra: {} },
      imagens: capa ? [{ url: capa, legenda: "Capa" }] : [],
      aviso: o ? null : "O Spotify não respondeu agora. Abra de novo mais tarde.",
    };
  }

  const [b, oembedBehance] = await Promise.all([
    buscarSeguro(link, { maxBytes: MAX_BYTES_PAGINA, aceitar: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5", cortar: true }),
    tipo === "behance" ? buscarJson(`https://www.behance.net/services/oembed?url=${encodeURIComponent(link)}`) : Promise.resolve(null),
  ]);
  if (!b) {
    if (tipo === "behance" && oembedBehance) {
      // A página do Behance devolve 403 para servidor; o oEmbed oficial traz título e autor.
      return {
        pagina: {
          titulo: strOuNulo(oembedBehance.title, 300),
          descricao: oembedBehance.author_name ? `Projeto de ${String(oembedBehance.author_name)} no Behance` : null,
          site: "Behance",
          tipo: "behance",
          extra: { autor: strOuNulo(oembedBehance.author_name, 200), autor_url: strOuNulo(oembedBehance.author_url, 400) },
        },
        imagens: [],
        aviso: AVISO_BEHANCE,
      };
    }
    return { pagina: null, imagens: [], aviso: tipo === "instagram" ? AVISO_INSTAGRAM : tipo === "behance" ? AVISO_BEHANCE : "Não consegui abrir a página deste link (fora do ar, bloqueada ou lenta). Suba um print para completar." };
  }
  if (b.tipo.startsWith("image/")) {
    return { pagina: { titulo: null, descricao: null, site: u.hostname, tipo: "imagem", extra: {} }, imagens: [{ url: b.url.toString(), legenda: "Imagem do link" }], aviso: null };
  }
  const html = textoDe(b);
  const meta = lerMetaTags(html, b.url.toString());
  const modulos = tipo === "behance" ? imagensDoBehance(html, MAX_IMAGENS_REFERENCIA) : [];
  const vistas = new Set<string>();
  const imagens = [
    ...modulos.map((x, i) => ({ url: x, legenda: `Módulo ${i + 1} do projeto` })),
    ...meta.imagens.map((x, i) => ({ url: x, legenda: i === 0 ? "Imagem de capa da página" : `Imagem ${i + 1} da página` })),
  ].filter((x) => (vistas.has(x.url) ? false : (vistas.add(x.url), true)));
  let aviso: string | null = null;
  if (!imagens.length) aviso = tipo === "instagram" ? AVISO_INSTAGRAM : "A página não tem imagem de capa. Suba um print para completar a referência.";
  return {
    pagina: {
      titulo: meta.titulo ? semTravessao(meta.titulo).slice(0, 300) : null,
      descricao: meta.descricao ? semTravessao(meta.descricao).slice(0, 1500) : null,
      site: meta.site ?? u.hostname.replace(/^www\./, ""),
      tipo: tipo === "pagina" ? meta.tipo ?? "pagina" : tipo,
      extra: tipo === "behance" ? { modulos: modulos.length } : {},
    },
    imagens,
    aviso,
  };
}

// ------------------------------------------------------------ abrir referência

type LinhaReferencia = {
  id: string;
  client_id: string | null;
  titulo: string;
  url: string | null;
  origem: string;
  storage_path: string | null;
  ad_id: string | null;
  plataforma: string | null;
  formato: string | null;
  evidencia: string;
  metricas: Record<string, unknown> | null;
  ficha: Record<string, unknown>;
  mecanismo: string | null;
  tags: string[];
};

type Galeria = { url: string; legenda: string }[];
type AnuncioAberto = {
  ad_id: string;
  status: string | null;
  campanha: string | null;
  titulo: string | null;
  corpo: string | null;
  descricao: string | null;
  cta: string | null;
  destino: string | null;
  metricas: Metricas;
  serie: ReturnType<typeof serieDiaria>;
  diagnostico: ReturnType<typeof diagnosticar>;
};
type Aberta = { referencia: LinhaReferencia; galeria: Galeria; pagina: PaginaRef | null; anuncio: AnuncioAberto | null; aviso: string | null };

/** Referência do cliente ou da biblioteca da agência (client_id null). */
async function carregarReferencia(servico: SupabaseClient, clientId: string, id: unknown): Promise<LinhaReferencia> {
  const refId = String(id ?? "");
  if (!UUID.test(refId)) throw new ErroHttp(400, "referencia_id_invalido", "referencia_id precisa ser um UUID.");
  const { data, error } = await servico.from("ads_referencias").select("*").eq("id", refId).maybeSingle();
  if (error) throw new ErroHttp(503, "referencia_indisponivel", "Não foi possível ler a referência.");
  if (!data) throw new ErroHttp(404, "referencia_inexistente", "Referência não encontrada.");
  const ref = data as LinhaReferencia;
  if (ref.client_id !== null && ref.client_id !== clientId) throw new ErroHttp(403, "referencia_de_outro_cliente", "Esta referência é de outro cliente.");
  ref.ficha = (ref.ficha ?? {}) as Record<string, unknown>;
  return ref;
}

/** Grava na referência (a da biblioteca da agência só pela chave de serviço, presa a client_id nulo). */
async function gravarReferencia(servico: SupabaseClient, ref: LinhaReferencia, campos: Record<string, unknown>): Promise<LinhaReferencia> {
  let q = servico.from("ads_referencias").update(campos).eq("id", ref.id);
  q = ref.client_id ? q.eq("client_id", ref.client_id) : q.is("client_id", null);
  const { data, error } = await q.select("*").single();
  if (error || !data) throw new ErroHttp(503, "referencia_nao_salva", "Não foi possível salvar a referência.");
  return data as LinhaReferencia;
}

const vazio = (v: unknown) => v == null || (typeof v === "string" && !v.trim());

/** Anúncio próprio: imagem da Meta para o storage, copy do raw, série diária e diagnóstico. */
async function abrirAnuncioProprio(servico: SupabaseClient, clientId: string, ref: LinhaReferencia, forcar: boolean): Promise<Aberta> {
  const adId = String(ref.ad_id);
  const [{ data: criativos }, linhas, briefing] = await Promise.all([
    servico.from("ads_creatives")
      .select("ad_id, ad_name, titulo, corpo, destino, effective_status, image_url, thumbnail_url, video_id, campaign_id, updated_at, raw")
      .eq("client_id", clientId).eq("ad_id", adId).order("updated_at", { ascending: false }).limit(1),
    lerDiarias(servico, clientId, { adIds: [adId] }),
    carregarBriefing(servico, clientId).catch((e) => (registrarFalha("mesa-ads: carregarBriefing falhou", e), null)),
  ]);
  const criativo = ((criativos as AnuncioMeta[] | null) ?? [])[0] ?? null;
  const copy = extrairCopyDoRaw(criativo?.raw, criativo ?? {});
  let campanha: string | null = null;
  if (criativo?.campaign_id) {
    const { data: c } = await servico.from("ads_campaigns").select("name").eq("client_id", clientId).eq("campaign_id", criativo.campaign_id).limit(1);
    campanha = ((c as { name: string | null }[] | null) ?? [])[0]?.name ?? null;
  }
  const avisos: string[] = [];
  let caminho = caminhoPermitido(ref, clientId, ref.storage_path) ? ref.storage_path : null;
  if (!caminho || forcar) {
    let guardada: { caminho: string } | null = null;
    for (const fonte of [copy.imagem_url, copy.miniatura_url].filter((x): x is string => !!x)) {
      guardada = await guardarImagem(servico, fonte, `${clientId}/ads-proprios/${idSeguro(adId)}`);
      if (guardada) break;
    }
    if (guardada) caminho = guardada.caminho;
    else if (!caminho) {
      avisos.push(criativo
        ? "O link da imagem da Meta expirou ou não abriu. Sincronize a conta (Conta ao vivo) e abra de novo."
        : "Este anúncio não veio na última sincronização da Meta. Sincronize a conta e abra de novo.");
    }
  }
  const metricas = somarMetricas(linhas);
  const tolera = numeroOuNulo((briefing?.objetivo ?? {}).custo_toleravel_brl);
  const diagnostico = diagnosticar(metricas, linhas, tolera);
  const desde = somarDias(hojeSaoPaulo(), -89);
  const serie = serieDiaria(linhas.filter((l) => String(l.day).slice(0, 10) >= desde));

  // Ficha: só completa o que está vazio (o que a equipe ajustou fica).
  const ficha: Record<string, unknown> = { ...ref.ficha };
  const completar: [string, unknown][] = [
    ["gancho_verbal", copy.titulo],
    ["texto_apoio", copy.corpo],
    ["descricao_anuncio", copy.descricao],
    ["cta", copy.cta],
    ["destino", copy.destino],
    ["plataforma", "meta"],
  ];
  for (const [k, v] of completar) if (vazio(ficha[k]) && !vazio(v)) ficha[k] = v;
  if (vazio(ficha.observado)) {
    ficha.observado = [copy.titulo ? `Título: ${copy.titulo}` : "", copy.corpo ? `Texto: ${copy.corpo}` : "", copy.descricao ? `Descrição: ${copy.descricao}` : "", copy.cta ? `Botão: ${copy.cta}` : "", copy.destino ? `Destino: ${copy.destino}` : ""].filter(Boolean).join("\n") || null;
  }
  if (caminho) ficha.galeria = [{ caminho, legenda: "Imagem do anúncio", origem_url: null }];
  ficha.aberta_em = new Date().toISOString();
  ficha.aviso_abertura = avisos[0] ?? null;
  const referencia = await gravarReferencia(servico, ref, {
    ficha,
    storage_path: caminho,
    metricas: metricasDaReferencia(metricas),
    evidencia: evidenciaDaImportacao(metricas, ref.evidencia),
  });
  const assinadas = await assinarCaminhos(servico, caminho ? [caminho] : []);
  const galeria: Galeria = caminho && assinadas.get(caminho)
    ? [{ url: assinadas.get(caminho)!, legenda: "Imagem do anúncio" }]
    : copy.imagem_url ? [{ url: copy.imagem_url, legenda: "Imagem do anúncio (link da Meta, expira)" }] : [];
  return {
    referencia,
    galeria,
    pagina: null,
    anuncio: {
      ad_id: adId,
      status: criativo?.effective_status ?? null,
      campanha,
      titulo: copy.titulo,
      corpo: copy.corpo,
      descricao: copy.descricao,
      cta: copy.cta,
      destino: copy.destino,
      metricas,
      serie,
      diagnostico,
    },
    aviso: avisos.length ? avisos.join(" ") : null,
  };
}

/** Link de catálogo ou URL: página e até 12 imagens no bucket mesa; enriquece uma vez (ou com forcar). */
async function abrirLink(servico: SupabaseClient, clientId: string, ref: LinhaReferencia, forcar: boolean, coladas: string[] = []): Promise<Aberta> {
  const ficha = ref.ficha ?? {};
  type ItemGaleria = { caminho: string; legenda: string; origem_url: string | null };
  let galeriaSalva: ItemGaleria[] = (Array.isArray(ficha.galeria) ? ficha.galeria as ItemGaleria[] : []).filter((g) => caminhoPermitido(ref, clientId, g?.caminho));
  let pagina = (ficha.pagina ?? null) as PaginaRef | null;
  let aviso = (ficha.aviso_abertura ?? null) as string | null;
  let referencia = ref;
  if (!ficha.aberta_em || forcar) {
    if (!ref.url) {
      aviso = ref.storage_path ? null : "Esta referência não tem link nem imagem. Suba um print para completar.";
    } else {
      const e = await enriquecerLink(ref.url);
      const pasta = ref.client_id ? `${ref.client_id}/referencias/${ref.id}` : `biblioteca/${ref.id}`;
      const guardadas = await emParalelo(e.imagens.slice(0, MAX_IMAGENS_REFERENCIA), DOWNLOADS_EM_PARALELO, async (img, i): Promise<ItemGaleria | null> => {
        const g = await guardarImagem(servico, img.url, `${pasta}/${String(i + 1).padStart(2, "0")}`);
        return g ? { caminho: g.caminho, legenda: img.legenda, origem_url: img.url } : null;
      });
      const novas = guardadas.filter((g): g is ItemGaleria => !!g);
      // Reabertura: tira do storage o que a galeria nova não usa mais.
      const sobras = galeriaSalva.map((g) => g.caminho).filter((c) => !novas.some((n) => n.caminho === c) && c !== ref.storage_path);
      if (sobras.length) await servico.storage.from("mesa").remove(sobras).catch(() => {});
      galeriaSalva = novas;
      pagina = e.pagina;
      aviso = e.aviso ?? (e.imagens.length && !novas.length ? "As imagens do link não puderam ser baixadas (bloqueio do site ou formato não aceito). Suba um print." : null);
      const campos: Record<string, unknown> = { ficha: { ...ficha, galeria: galeriaSalva, pagina, aberta_em: new Date().toISOString(), aviso_abertura: aviso } };
      if (!ref.storage_path && galeriaSalva[0]) campos.storage_path = galeriaSalva[0].caminho;
      if ((!ref.titulo || ref.titulo === ref.url) && pagina?.titulo) campos.titulo = pagina.titulo.slice(0, 200);
      if (!ref.plataforma) campos.plataforma = tipoDoLink(new URL(ref.url));
      referencia = await gravarReferencia(servico, ref, campos);
    }
  }
  // Imagens coladas pela equipe (sites que bloqueiam leitura, como o Behance): somam à galeria.
  if (coladas.length) {
    const pasta = ref.client_id ? `${ref.client_id}/referencias/${ref.id}` : `biblioteca/${ref.id}`;
    const jaTem = new Set(galeriaSalva.map((g) => g.origem_url).filter(Boolean));
    const novasUrls = coladas.filter((u) => !jaTem.has(u)).slice(0, MAX_IMAGENS_REFERENCIA * 2);
    const base = galeriaSalva.length;
    const guardadas = await emParalelo(novasUrls, DOWNLOADS_EM_PARALELO, async (url, i): Promise<ItemGaleria | null> => {
      const g = await guardarImagem(servico, url, `${pasta}/colada-${String(base + i + 1).padStart(2, "0")}`);
      return g ? { caminho: g.caminho, legenda: `Imagem ${base + i + 1}`, origem_url: url } : null;
    });
    const novas = guardadas.filter((g): g is ItemGaleria => !!g);
    if (novas.length) {
      galeriaSalva = [...galeriaSalva, ...novas];
      aviso = novas.length < novasUrls.length ? `${novasUrls.length - novas.length} imagem(ns) não puderam ser baixadas.` : null;
      const fichaAtual = (referencia.ficha ?? {}) as Record<string, unknown>;
      const campos: Record<string, unknown> = { ficha: { ...fichaAtual, galeria: galeriaSalva, aberta_em: fichaAtual.aberta_em ?? new Date().toISOString(), aviso_abertura: aviso } };
      if (!referencia.storage_path) campos.storage_path = galeriaSalva[0].caminho;
      referencia = await gravarReferencia(servico, referencia, campos);
    } else {
      aviso = "Nenhuma das imagens coladas pôde ser baixada. Confira se o link é da imagem (termina em .png, .jpg ou .webp).";
    }
  }
  const itens: { caminho: string; legenda: string }[] = [...galeriaSalva];
  if (caminhoPermitido(ref, clientId, referencia.storage_path) && !itens.some((g) => g.caminho === referencia.storage_path)) {
    itens.unshift({ caminho: referencia.storage_path!, legenda: "Imagem enviada pela equipe" });
  }
  const assinadas = await assinarCaminhos(servico, itens.map((g) => g.caminho));
  const galeria = itens.flatMap((g) => (assinadas.get(g.caminho) ? [{ url: assinadas.get(g.caminho)!, legenda: g.legenda }] : []));
  return { referencia, galeria, pagina, anuncio: null, aviso };
}

async function abrirReferenciaInterna(servico: SupabaseClient, clientId: string, ref: LinhaReferencia, forcar: boolean, coladas: string[] = []): Promise<Aberta> {
  if (ref.ad_id && ref.client_id) return await abrirAnuncioProprio(servico, clientId, ref, forcar);
  return await abrirLink(servico, clientId, ref, forcar, coladas);
}

/** Links de imagem colados pela equipe: só https público, sem repetir, no máximo MAX_IMAGENS_COLADAS. */
function imagensColadas(v: unknown): string[] {
  const lista = Array.isArray(v) ? v : typeof v === "string" ? v.split(/\s+/) : [];
  const vistas = new Set<string>();
  const saida: string[] = [];
  for (const bruto of lista) {
    const u = urlPublicaSegura(bruto);
    if (!u) continue;
    // Behance: a versão webp pequena vira a original em png de 1200 px.
    const url = u.toString().replace(/\/project_modules\/(?:max_1200_webp|1400_webp|disp_webp|fs_webp)\//, "/project_modules/max_1200/");
    if (vistas.has(url)) continue;
    vistas.add(url);
    saida.push(url);
    if (saida.length >= MAX_IMAGENS_COLADAS) break;
  }
  return saida;
}

/**
 * referencia_abrir { client_id, referencia_id, forcar?, imagens_urls? (links de imagem colados pela equipe) }
 * -> { referencia, galeria: [{ url, legenda }], pagina, anuncio, aviso, custo_usd: 0 }
 * Sem IA: enriquece uma vez (ficha.aberta_em) e devolve tudo para a janela de detalhe.
 */
async function referenciaAbrir(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const clientId = String(corpo.client_id ?? "");
  await exigirAcessoAoCliente(chamador, clientId);
  const ref = await carregarReferencia(servico, clientId, corpo.referencia_id);
  const aberta = await abrirReferenciaInterna(servico, clientId, ref, corpo.forcar === true, imagensColadas(corpo.imagens_urls));
  return json({ ...aberta, custo_usd: 0 });
}

/**
 * referencia_importar_url { client_id, url, titulo? }
 * -> { referencia, galeria, pagina, anuncio: null, aviso, criada, custo_usd: 0 }
 * Cria a referência do cliente a partir de qualquer link público e já abre.
 */
async function referenciaImportarUrl(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const clientId = String(corpo.client_id ?? "");
  await exigirAcessoAoCliente(chamador, clientId);
  const r = await importarUrlInterno(servico, chamador, clientId, corpo.url, corpo.titulo);
  return json({ ...r.aberta, criada: r.criada, custo_usd: 0 });
}

async function importarUrlInterno(servico: SupabaseClient, chamador: Chamador, clientId: string, urlBruta: unknown, titulo: unknown): Promise<{ aberta: Aberta; criada: boolean }> {
  const corpo = { url: urlBruta, titulo };
  const u = urlPublicaSegura(corpo.url);
  if (!u) throw new ErroHttp(400, "url_invalida", "Cole um link https público (Pinterest, Instagram, Behance, imagem ou página).");
  const url = u.toString();
  const { data: existentes, error } = await servico.from("ads_referencias").select("*").eq("client_id", clientId).eq("url", url).limit(1);
  if (error) throw new ErroHttp(503, "referencias_indisponiveis", "Não foi possível ler as referências do cliente.");
  let ref = ((existentes as LinhaReferencia[] | null) ?? [])[0] ?? null;
  const criada = !ref;
  if (!ref) {
    const { data, error: erroCriar } = await servico
      .from("ads_referencias")
      .insert({
        client_id: clientId,
        titulo: texto(corpo.titulo, 200) || u.hostname.replace(/^www\./, ""),
        url,
        origem: origemDoLink(u),
        plataforma: tipoDoLink(u),
        evidencia: "E0",
        criado_por: chamador.userId,
      })
      .select("*")
      .single();
    if (erroCriar || !data) throw new ErroHttp(503, "referencia_nao_criada", "Não foi possível criar a referência a partir do link.");
    ref = data as LinhaReferencia;
  }
  ref.ficha = (ref.ficha ?? {}) as Record<string, unknown>;
  const aberta = await abrirReferenciaInterna(servico, clientId, ref, false);
  return { aberta, criada };
}

/** Imagem da referência já guardada no bucket mesa (print, galeria ou imagem do anúncio). */
function imagemGuardada(ref: LinhaReferencia, clientId: string): string | null {
  if (caminhoPermitido(ref, clientId, ref.storage_path)) return ref.storage_path;
  const galeria = Array.isArray(ref.ficha?.galeria) ? ref.ficha.galeria as { caminho?: unknown }[] : [];
  for (const g of galeria) if (caminhoPermitido(ref, clientId, g?.caminho)) return g.caminho as string;
  return null;
}

/** Leitura curta para o diretor de arte: o mecanismo e o que transportar, sem inventar. */
function leituraParaOEstudio(ref: LinhaReferencia): string {
  const f = ref.ficha ?? {};
  const partes = [
    `Referência de anúncio da Mesa Ads: ${ref.titulo}.`,
    ref.mecanismo || f.mecanismo ? `Mecanismo: ${String(ref.mecanismo || f.mecanismo)}.` : "",
    f.gancho_visual ? `Gancho visual: ${String(f.gancho_visual)}.` : "",
    f.gancho_verbal ? `Gancho verbal: ${String(f.gancho_verbal)}.` : "",
    f.o_que_transportar ? `Transportar: ${String(f.o_que_transportar)}.` : "",
    f.o_que_substituir ? `Substituir: ${String(f.o_que_substituir)}.` : "",
    f.estilo_visual ? `Estilo visual: ${String(f.estilo_visual)}.` : "",
  ];
  return semTravessao(partes.filter(Boolean).join(" ")).slice(0, 1500);
}

/**
 * referencia_para_estudio { client_id, referencia_id? | url?, titulo? }
 * -> { estudio_referencia_id, referencia_id, titulo, criada, aviso, custo_usd: 0 }
 * Sem IA (v3): a referência da Mesa Ads (biblioteca da agência, padrão do
 * nicho, anúncio próprio, link) ou um link novo vira referência do Estúdio
 * (cliente_referencias, papel técnica) apontando para a imagem já guardada
 * no bucket mesa. O criativo escolhe pelo id devolvido (configurar do
 * estudio-arte), e a escolha da equipe é seguida de perto.
 */
async function referenciaParaEstudio(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const clientId = String(corpo.client_id ?? "");
  await exigirAcessoAoCliente(chamador, clientId);
  let aviso: string | null = null;
  let ref: LinhaReferencia;
  if (corpo.url) {
    const r = await importarUrlInterno(servico, chamador, clientId, corpo.url, corpo.titulo);
    ref = r.aberta.referencia;
    aviso = r.aberta.aviso;
  } else {
    ref = await carregarReferencia(servico, clientId, corpo.referencia_id);
  }
  let caminho = imagemGuardada(ref, clientId);
  if (!caminho) {
    // Ainda não aberta: baixa as imagens uma vez (sem IA) e tenta de novo.
    const aberta = await abrirReferenciaInterna(servico, clientId, { ...ref, ficha: ref.ficha ?? {} }, false);
    ref = aberta.referencia;
    aviso = aberta.aviso ?? aviso;
    caminho = imagemGuardada(ref, clientId);
  }
  if (!caminho) {
    throw new ErroHttp(409, "referencia_sem_imagem", aviso || "Esta referência não tem imagem guardada. Abra a referência e suba um print ou cole o link da imagem.");
  }
  const leitura = leituraParaOEstudio(ref);
  // Cópia própria na pasta do cliente: tirar a referência no Contexto apaga o
  // arquivo dela, e a imagem da Mesa Ads (ou da biblioteca) tem que ficar.
  const ext = (/\.(png|jpe?g|webp)$/i.exec(caminho) || [".png"])[0].toLowerCase();
  const destino = `${clientId}/referencias/mesa-ads-${ref.id}${ext}`;
  const { data: ja, error: erroLer } = await servico.from("cliente_referencias").select("id, ativa").eq("client_id", clientId).eq("storage_path", destino).limit(1);
  if (erroLer) throw new ErroHttp(503, "referencias_indisponiveis", "Não foi possível ler as referências do Estúdio.");
  const existente = ((ja as { id: string; ativa: boolean }[] | null) ?? [])[0] ?? null;
  if (existente) {
    await servico.from("cliente_referencias").update({ ativa: true, leitura }).eq("id", existente.id).eq("client_id", clientId);
    return json({ estudio_referencia_id: existente.id, referencia_id: ref.id, titulo: ref.titulo, criada: false, aviso, custo_usd: 0 });
  }
  const { error: erroCopia } = await servico.storage.from("mesa").copy(caminho, destino);
  if (erroCopia && !/exist/i.test(erroCopia.message || "")) {
    throw new ErroHttp(503, "referencia_nao_copiada", "Não foi possível copiar a imagem da referência para o Estúdio.");
  }
  const { data, error } = await servico
    .from("cliente_referencias")
    // Com a marca escolhida no topo (ex.: CME), a referência entra como dela.
    .insert({ client_id: clientId, origem: "upload", papel: "tecnica", storage_path: destino, leitura, tags: ["mesa-ads", ...(ref.tags ?? []).slice(0, 6)], ...marcaParaGravar(await marcaDoPedido(servico, clientId, corpo)) })
    .select("id")
    .single();
  if (error || !data) throw new ErroHttp(503, "referencia_nao_ligada", "Não foi possível levar a referência para o Estúdio.");
  return json({ estudio_referencia_id: (data as { id: string }).id, referencia_id: ref.id, titulo: ref.titulo, criada: true, aviso, custo_usd: 0 });
}

// ------------------------------------------------------------ Jev: política e ofertas

type NotaPolitica = { risco_politica: number | null; alerta_politica: boolean };

/** O Jev dá o risco de política de cada item (lotes de até 40 perguntas). Falha não derruba: nota null. */
async function conferirPoliticaComJev(
  itens: unknown[],
  contexto: Record<string, unknown>,
  cobranca: { clientId: string; referencia: { tipo: string; id: string }; criadoPor: string },
  oQue: string,
): Promise<{ notas: (NotaPolitica | null)[]; jev_erro: string | null; custo: number }> {
  const notas: (NotaPolitica | null)[] = itens.map(() => null);
  let custo = 0;
  let jevErro: string | null = null;
  for (let inicio = 0; inicio < itens.length; inicio += 40) {
    const lote = itens.slice(inicio, inicio + 40);
    const questions: Record<string, PerguntaJev> = {};
    lote.forEach((_, k) => {
      questions[`risco_${k}`] = {
        type: "score",
        instructions: `Pelas \`politicas\` de anúncio da Meta, qual o risco de reprovação de \`itens[${k}]\` (${oQue})? Número, resultado, depoimento ou garantia que não está em \`provas_disponiveis\` conta como alegação não comprovada.`,
        criteria: NIVEIS_RISCO_POLITICA,
      };
    });
    try {
      const r = await jevPerguntar({ state: { ...contexto, politicas: POLITICAS_META, itens: lote }, questions });
      const cobrado = await cobrarJev(r, { clientId: cobranca.clientId, tarefa: TAREFA, referencia: cobranca.referencia, criadoPor: cobranca.criadoPor });
      custo += cobrado?.custoUsd ?? 0;
      lote.forEach((_, k) => {
        const bruta = notaScore(r.answers[`risco_${k}`]);
        notas[inicio + k] = { risco_politica: notaDe0a10(bruta, NIVEIS_RISCO_POLITICA.length), alerta_politica: alertaDePolitica(bruta) };
      });
    } catch (err) {
      jevErro = err instanceof JevErro ? err.codigo : "jev_falhou";
      console.error("[mesa-ads] jev de politica falhou", { codigo: jevErro });
    }
  }
  return { notas, jev_erro: jevErro, custo };
}

/**
 * Confiança mínima da escolha do nicho pelo Jev (a distribuição fica
 * espalhada entre ~19 opções; abaixo disso o prompt segue sem nicho).
 */
const CONFIANCA_MINIMA_NICHO = 0.3;

/**
 * Nicho do cliente para o prompt (só ele, nunca a lista inteira): o pedido
 * explícito ou uma escolha do Jev (Choice) sobre o contexto real do cliente.
 * "nenhum", confiança baixa ou falha do Jev = sem nicho.
 */
async function nichoDoCliente(
  ctx: ContextoAds,
  briefing: Briefing | null,
  cobranca: { clientId: string; referencia: { tipo: string; id: string }; criadoPor: string },
  pedido?: unknown,
): Promise<{ nicho: Nicho | null; custo: number; jev_erro: string | null }> {
  const explicito = pedido != null && pedido !== "" ? NICHOS.find((n) => n.id === pedido) ?? null : null;
  if (explicito) return { nicho: explicito, custo: 0, jev_erro: null };
  const criteria: Record<string, string> = { nenhum: "Nenhum destes nichos descreve o negócio do cliente." };
  for (const n of NICHOS) criteria[n.id] = n.nome;
  const consolidado = ctx.dados.contexto_consolidado;
  const state = {
    cliente: ctx.cliente,
    contexto: (typeof consolidado === "string" ? consolidado : JSON.stringify(consolidado ?? null)).slice(0, 6000),
    dossie: recortarDossie(String(ctx.dados.dossie_atual ?? ""), 3000),
    oferta: briefing?.oferta ?? null,
    publico: briefing?.publico ?? null,
  };
  try {
    const r = await jevPerguntar({
      state,
      questions: {
        nicho: {
          type: "choice",
          instructions: "Qual nicho de mercado descreve o negócio deste cliente (o que ele vende e para quem), pelo `contexto`, pelo `dossie` e pela `oferta`?",
          criteria,
        },
      },
    });
    const cobrado = await cobrarJev(r, { clientId: cobranca.clientId, tarefa: TAREFA, referencia: cobranca.referencia, criadoPor: cobranca.criadoPor });
    const a = r.answers.nicho;
    const confiante = typeof a?.confidence === "number" && a.confidence >= CONFIANCA_MINIMA_NICHO;
    const nicho = a?.choice && a.choice !== "nenhum" && confiante ? NICHOS.find((n) => n.id === a.choice) ?? null : null;
    return { nicho, custo: cobrado?.custoUsd ?? 0, jev_erro: null };
  } catch (err) {
    const codigo = err instanceof JevErro ? err.codigo : "jev_falhou";
    console.error("[mesa-ads] jev do nicho falhou", { codigo });
    return { nicho: null, custo: 0, jev_erro: codigo };
  }
}

type NotasOferta = { clareza: number | null; forca: number | null; risco_politica: number | null; alerta_politica: boolean };

/** O Jev confere cada oferta: clareza, força (valor x risco x esforço) e risco de política (10 = sem risco). */
async function conferirOfertasComJev(
  ofertas: { nome: string; oferta: Record<string, unknown> }[],
  briefing: Briefing | null,
  cobranca: { clientId: string; referencia: { tipo: string; id: string }; criadoPor: string },
): Promise<{ notas: (NotasOferta | null)[]; jev_erro: string | null; custo: number }> {
  if (!ofertas.length) return { notas: [], jev_erro: null, custo: 0 };
  const state = {
    publico: briefing?.publico ?? "não informado",
    provas_disponiveis: briefing?.provas ?? [],
    destino: briefing?.destino ?? "não informado",
    politicas: POLITICAS_META,
    ofertas: ofertas.map((o) => ({ nome: o.nome, ...o.oferta })),
  };
  const questions: Record<string, PerguntaJev> = {};
  ofertas.forEach((_, i) => {
    questions[`clareza_${i}`] = {
      type: "score",
      instructions: `Quão clara é a oferta \`ofertas[${i}]\` (o que é, para quem, o que inclui e o próximo passo) para o \`publico\`?`,
      criteria: NIVEIS_CLAREZA,
    };
    questions[`forca_${i}`] = {
      type: "score",
      instructions: `Quão forte é a oferta \`ofertas[${i}]\` para o \`publico\`: valor percebido contra risco e esforço de quem compra, com garantia, bônus e urgência só quando reais?`,
      criteria: NIVEIS_FORCA_OFERTA,
    };
    questions[`risco_${i}`] = {
      type: "score",
      instructions: `Pelas \`politicas\` de anúncio da Meta, qual o risco de reprovação de anunciar a oferta \`ofertas[${i}]\` (promessa, garantia, urgência e ancoragem)? Prova ou número que não está em \`provas_disponiveis\` conta como alegação não comprovada.`,
      criteria: NIVEIS_RISCO_POLITICA,
    };
  });
  try {
    const r = await jevPerguntar({ state, questions });
    const cobrado = await cobrarJev(r, { clientId: cobranca.clientId, tarefa: TAREFA, referencia: cobranca.referencia, criadoPor: cobranca.criadoPor });
    return {
      notas: ofertas.map((_, i) => {
        const risco = notaScore(r.answers[`risco_${i}`]);
        return {
          clareza: notaDe0a10(notaScore(r.answers[`clareza_${i}`]), NIVEIS_CLAREZA.length),
          forca: notaDe0a10(notaScore(r.answers[`forca_${i}`]), NIVEIS_FORCA_OFERTA.length),
          risco_politica: notaDe0a10(risco, NIVEIS_RISCO_POLITICA.length),
          alerta_politica: alertaDePolitica(risco),
        };
      }),
      jev_erro: null,
      custo: cobrado?.custoUsd ?? 0,
    };
  } catch (err) {
    const codigo = err instanceof JevErro ? err.codigo : "jev_falhou";
    console.error("[mesa-ads] jev da oferta falhou", { codigo });
    return { notas: ofertas.map(() => null), jev_erro: codigo, custo: 0 };
  }
}

// ------------------------------------------------------------ ofertas

function normalizarOferta(o: Record<string, unknown>): { nome: string; oferta: Record<string, unknown> } {
  const lista = (v: unknown, n: number, max: number) => (Array.isArray(v) ? v : []).map((x) => texto(x, max)).filter(Boolean).slice(0, n);
  return {
    nome: texto(o.nome, 120),
    oferta: {
      para_quem: texto(o.para_quem, 600),
      promessa: texto(o.promessa, 800),
      mecanismo: texto(o.mecanismo, 800),
      entregaveis: lista(o.entregaveis, 12, 300),
      bonus: lista(o.bonus, 8, 300),
      garantia: textoOuNulo(o.garantia, 400),
      urgencia_real: textoOuNulo(o.urgencia_real, 400),
      ancoragem: textoOuNulo(o.ancoragem, 400),
      cta: texto(o.cta, 120),
      provas_necessarias: lista(o.provas_necessarias, 10, 300),
      riscos: lista(o.riscos, 10, 300),
    },
  };
}

function normalizarIdeia(bruto: unknown) {
  const o = (bruto ?? {}) as Record<string, unknown>;
  return {
    titulo: texto(o.titulo, 160),
    gancho_verbal: texto(o.gancho_verbal, 200),
    gancho_visual: texto(o.gancho_visual, 600),
    estilo_visual: doEnum(o.estilo_visual, ESTILOS_VISUAIS_IDS as readonly string[]),
    formato: doEnum(o.formato, FORMATOS),
  };
}

/**
 * oferta_conversar { client_id, mensagem, conversa_id?, anexos?, modelo_id?, raciocinio? }
 * -> { conversa_id, resposta, ofertas: Oferta[] (as criadas nesta mensagem), briefing_sugerido, ideias, custo_usd, saldo_usd, jev_erro }
 * O Jev confere cada oferta nova ANTES de responder; a que vier com alerta de
 * política é reescrita uma vez e conferida de novo.
 */
const ESQUEMA_OFERTA_CONVERSA_COM_METODO = comMetodosUsados(ESQUEMA_OFERTA_CONVERSA);

async function ofertaConversar(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const clientId = String(corpo.client_id ?? "");
  await exigirAcessoAoCliente(chamador, clientId);
  const mensagem = texto(corpo.mensagem, 6000);
  if (!mensagem) throw new ErroHttp(400, "mensagem_vazia", "Escreva o que você quer para a oferta.");

  let conversaId = "";
  let conversaNova = false;
  if (corpo.conversa_id) {
    const cid = String(corpo.conversa_id);
    if (!UUID.test(cid)) throw new ErroHttp(400, "conversa_id_invalido", "conversa_id precisa ser um UUID.");
    const { data } = await servico.from("agente_conversas").select("id, client_id, referencia_tipo, arquivada_em").eq("id", cid).maybeSingle();
    const c = data as { id: string; client_id: string; referencia_tipo: string | null; arquivada_em: string | null } | null;
    if (!c || c.client_id !== clientId || c.referencia_tipo !== REF_OFERTA) throw new ErroHttp(404, "conversa_inexistente", "Conversa de oferta não encontrada para este cliente.");
    // Arquivada no Histórico: a mensagem abre outra conversa (a antiga continua guardada).
    if (!c.arquivada_em) conversaId = c.id;
  }
  if (!conversaId) {
    const { data, error } = await servico
      .from("agente_conversas")
      .insert({ client_id: clientId, agente: AGENTE, referencia_tipo: REF_OFERTA, referencia_id: clientId, criado_por: chamador.userId })
      .select("id")
      .single();
    if (error || !data) throw new ErroHttp(503, "conversa_nao_criada", "Não foi possível abrir a conversa de oferta.");
    conversaId = (data as { id: string }).id;
    conversaNova = true;
  }

  // Frente SPP: o Jev escolhe o método da casa em paralelo com as leituras (nunca lança).
  const spOfertaP = superpoderesPara(servico, { agente: "ads.oferta", pedido: mensagem });
  // Base do gestor de ads (a oferta), também em paralelo com as leituras (nunca lança).
  const baseAdsP = baseDoAgente(servico, { agente: "ads.gestor", clientId, pedido: `Oferta para anúncios: ${mensagem}`, tarefa: TAREFA, referencia: { tipo: REF_OFERTA, id: conversaId }, criadoPor: chamador.userId });
  const [emFoco, briefing, ctx, anexos, { data: ofertasAtuais }, { data: historico }] = await Promise.all([
    corpo.oferta_id ? carregarOferta(servico, clientId, corpo.oferta_id) : Promise.resolve(null),
    carregarBriefing(servico, clientId).catch((e) => (registrarFalha("mesa-ads: carregarBriefing falhou", e), null)),
    montarContextoAds(servico, clientId, marcaDoPedido(servico, clientId, corpo)),
    baixarAnexos(servico, clientId, corpo.anexos),
    servico.from("ads_ofertas").select("*").eq("client_id", clientId).neq("status", "arquivada").order("criado_em", { ascending: false }).limit(12),
    servico.from("agente_mensagens").select("papel, conteudo").eq("conversa_id", conversaId).order("criado_em", { ascending: false }).limit(16),
  ]);
  const { modelo, raciocinio } = await resolverModelo(corpo.modelo_id, corpo.raciocinio, "estrategista");
  const achado = await nichoDoCliente(ctx, briefing, { clientId, referencia: { tipo: REF_OFERTA, id: conversaId }, criadoPor: chamador.userId });
  const anteriores: MensagemMotor[] = ((historico ?? []) as Array<{ papel: string; conteudo: string }>)
    .reverse()
    .filter((m) => m.papel === "usuario" || m.papel === "agente")
    .map((m) => ({ papel: m.papel as "usuario" | "agente", conteudo: m.conteudo.slice(0, 3000) }));
  const existentes = ((ofertasAtuais as LinhaOferta[] | null) ?? []).map(ofertaDaLinha)
    .map((o) => ({ id: o.id, nome: o.nome, promessa: o.promessa, para_quem: o.para_quem, status: o.status, origem: o.origem }));
  const foco = emFoco ? (({ status: _s, jev: _j, briefing_id: _b, conversa_id: _c, criado_em: _ce, atualizado_em: _ae, ...o }) => o)(ofertaDaLinha(emFoco)) : null;

  const regrasDaOferta = await regrasDoTrafego(servico, clientId);
  const aprendizadoDaOferta = aprenderNoServidor(servico as never, { texto: mensagem, agente: "trafego", clientId, donoId: chamador.userId, contexto: "oferta do cliente" });
  const pedido = `HOJE: ${hojeSaoPaulo()} (use para urgência real e datas do ano; nunca invente prazo)

DADOS REAIS DO CLIENTE (JSON; null ou vazio = não existe):
${JSON.stringify(ctx.dados)}

BRIEFING ATUAL: ${JSON.stringify(resumoDoBriefing(briefing))}
OFERTAS JÁ CRIADAS: ${JSON.stringify(existentes)}
${foco ? `OFERTA EM FOCO (a equipe quer lapidar esta; ${foco.origem === "contexto" ? "foi montada em código a partir do contexto, com as fontes de cada campo, e ainda está crua" : "já existe"}):\n${JSON.stringify(foco)}\nNesta resposta, a primeira oferta de "ofertas" é a versão lapidada DESTA oferta: mais vendedora, com promessa específica, entregáveis, bônus, reversão de risco e CTA, mantendo o que é fato (preço, garantia, datas) e sem inventar número. No máximo 1 alternativa além dela.\n` : ""}${achado.nicho ? textoDoNicho(achado.nicho) : "NICHO: não identificado com segurança; use o negócio descrito nos dados."}

MENSAGEM DA EQUIPE: ${mensagem}
${anexos.imagens.length ? `A equipe anexou ${anexos.imagens.length} imagem(ns) (exemplos ou material do cliente); use o conteúdo com fidelidade.\n` : ""}
Responda como o estrategista de ofertas da agência. Devolva:
- resposta: a conversa, direta, em até 8 frases. Se faltar dado para uma oferta honesta, pergunte objetivamente o que falta.
- ofertas: de 0 a 3 ofertas NOVAS e específicas, só quando a equipe pediu ou quando já há dado suficiente. Oferta VENDEDORA e agressiva dentro da política (equação de valor: resultado desejado grande, prova de que acontece, pouco tempo, pouco esforço, risco revertido). Cada campo segue a montagem de oferta:
  - nome: nome de oferta que dá vontade (até 6 palavras), não descrição de serviço.
  - para_quem: a situação concreta de quem compra.
  - promessa: o resultado que o comprador quer, na língua dele, forte e específico (ex.: "árvore podada com segurança e quintal limpo no mesmo dia"). Sem garantia absoluta de resultado e sem número inventado, mas SEM ressalva dentro da promessa: ressalvas e limites vão em riscos e provas_necessarias.
  - mecanismo: por que funciona, em uma frase concreta.
  - entregaveis: tudo que a pessoa leva, item por item, para o valor ficar visível.
  - bonus: bônus que resolvem o próximo problema do comprador; os que o cliente ainda não confirmou vêm com "(sugestão, confirmar com o cliente)".
  - garantia, urgencia_real e ancoragem: as reais; se não houver, proponha uma possível marcada "(sugestão, confirmar com o cliente)" ou null. Nunca urgência falsa.
  - cta: verbo de ação e o próximo passo em até 8 palavras (ex.: "Mande a foto da árvore no Direct").
  - provas_necessarias (o que o cliente precisa confirmar ou enviar) e riscos (de política e de entrega).
  - Toda oferta leva pelo menos 1 bônus e 1 reversão de risco (reais ou sugestão marcada). Nada de "a confirmar" dentro de nome, promessa ou entregáveis: isso vai em provas_necessarias. Veja os exemplos de promessa fraca e forte na MONTAGEM DE OFERTA.
- briefing_sugerido: o briefing COMPLETO atualizado só quando a conversa trouxe dado novo para ele; senão null.
- ideias: de 0 a 6 ideias de criativo quando a equipe pedir criativos a partir de uma oferta ou de exemplos; cada uma com gancho verbal, gancho visual (sem escurecer a foto), estilo_visual da lista e formato.`;

  // Núcleo comum (lote B): consultar antes (o Jev escolhe as leituras), instrução comum e conferência dos quadros.
  const cobrarDaOferta = (j: Parameters<typeof cobrarJev>[0]) => cobrarJev(j, { clientId, tarefa: TAREFA, referencia: { tipo: REF_OFERTA, id: conversaId }, criadoPor: chamador.userId });
  const previasDaOferta = await prepararNucleo(servico, { clientId, pedido: mensagem, agente: "ads (oferta)", ignorar: ["ler_agenda"], cobrar: cobrarDaOferta });
  const baseAds = await baseAdsP;
  let s;
  try {
    s = await chamarTexto({
      timeoutMs: TIMEOUT_TEXTO_ADS_MS,
      clientId,
      tarefa: TAREFA,
      agente: AGENTE,
      modeloId: modelo.id,
      sistema: sistemaDoEstrategista("oferta") + mapaDoPainelNaConversa() + blocoDasRegras(regrasDaOferta) + `\n\n${INSTRUCAO_DO_NUCLEO_DAS_MESAS}${previasDaOferta.bloco ? `\n\n${previasDaOferta.bloco}` : ""}${baseAds.bloco ? `\n\n${baseAds.bloco}` : ""}`,
      mensagens: [...anteriores, { papel: "usuario", conteudo: pedido, imagens: anexos.imagens.length ? anexos.imagens : undefined }],
      raciocinio,
      esquemaJson: ESQUEMA_OFERTA_CONVERSA_COM_METODO,
      referencia: { tipo: REF_OFERTA, id: conversaId },
      criadoPor: chamador.userId,
      metodo: await spOfertaP,
    });
  } catch (err) {
    // Frente AG3: antes a conversa nova era apagada e a mensagem do dono sumia. Agora fica, com o motivo.
    const motivo = err instanceof ErroHttp || err instanceof IaMotorErro ? err.message : "falha inesperada no servidor";
    await registrarMensagens(servico, conversaId, clientId, [
      { papel: "usuario", conteudo: mensagem, anexos: anexos.caminhos.map((c) => ({ caminho: c })) },
      { papel: "agente", conteudo: `Não consegui responder: ${motivo}. Nenhuma oferta foi criada.` },
    ]).catch((e) => (registrarFalha("mesa-ads: registrarMensagens falhou", e), undefined));
    void conversaNova;
    throw err;
  }
  const r = (s.json ?? {}) as Record<string, unknown>;
  let custo = s.custoUsd + achado.custo;
  let saldo = s.saldoUsd;
  let novas =(Array.isArray(r.ofertas) ? r.ofertas : []).slice(0, 3).map((o) => normalizarOferta((o ?? {}) as Record<string, unknown>))
    .filter((o) => o.nome && o.oferta.promessa);
  const cobranca = { clientId, referencia: { tipo: REF_OFERTA, id: conversaId }, criadoPor: chamador.userId };
  const conferencia = await conferirOfertasComJev(novas, briefing, cobranca);
  custo += conferencia.custo;
  let notas = conferencia.notas;
  let jevErro = conferencia.jev_erro;

  // Alerta de política ou oferta fraca (força ou clareza abaixo de 7): reescreve uma vez e confere de novo antes de responder.
  // Sem reforço por nota (sem laço): só alerta de política é reescrito, porque oferta com alerta não pode ir ao ar.
  const precisaReforco = (n: (typeof notas)[number]) => !!n && n.alerta_politica;
  const alertadas = notas.map((n, i) => (precisaReforco(n) ? i : -1)).filter((i) => i >= 0);
  if (alertadas.length && restanteMs(chamador) > TEMPO_DE_UMA_RODADA_MS) {
    try {
      const re = await chamarTexto({
        // Frente AG3: a reescrita cabe no que sobra da função (antes 300 s com a guarda de 165 s estourava os 400 s e perdia tudo).
        timeoutMs: Math.max(30_000, Math.min(TIMEOUT_TEXTO_ADS_MS, restanteMs(chamador) - 60_000)),
        clientId,
        tarefa: TAREFA,
        agente: AGENTE,
        modeloId: modelo.id,
        sistema: sistemaDoEstrategista("oferta") + (baseAds.bloco ? `\n\n${baseAds.bloco}` : ""),
        metodo: await metodoDoEstrategista(servico, "ajustar"),
        mensagens: [{
          papel: "usuario",
          conteudo: `BRIEFING: ${JSON.stringify(resumoDoBriefing(briefing))}
OFERTAS QUE A CONFERÊNCIA DO JEV REPROVOU (indice = posição; notas de 0 a 10: clareza e força, quanto maior melhor; risco_politica 10 = sem risco):
${JSON.stringify(alertadas.map((i) => ({ indice: i, ...novas[i], notas: notas[i] })))}

Reescreva cada uma para passar: força e clareza 7 ou mais e sem alerta de política.
- Força baixa: promessa mais desejável e específica na língua do comprador, entregáveis concretos, bônus que resolvem o próximo problema, reversão de risco e CTA curto com verbo de ação. Ressalvas saem da promessa e vão para riscos.
- Clareza baixa: em 1 segundo precisa ficar claro o que é, para quem e qual o próximo passo.
- Alerta de política: sem atributo pessoal, sem promessa de resultado garantido, sem antes e depois, sem urgência ou escassez que não seja real, sem número ou prova fora do briefing.
Devolva cada oferta com o mesmo indice.`,
        }],
        raciocinio,
        esquemaJson: ESQUEMA_OFERTAS_REESCRITAS,
        referencia: { tipo: REF_OFERTA, id: conversaId },
        criadoPor: chamador.userId,
      });
      custo += re.custoUsd;
      saldo = re.saldoUsd;
      const trocadas = new Map<number, { nome: string; oferta: Record<string, unknown> }>();
      for (const b of (((re.json as Record<string, unknown> | undefined)?.ofertas as unknown[] | undefined) ?? [])) {
        const o = (b ?? {}) as Record<string, unknown>;
        const i = Math.round(Number(o.indice));
        const n = normalizarOferta(o);
        if (alertadas.includes(i) && n.nome && n.oferta.promessa) trocadas.set(i, n);
      }
      if (trocadas.size) {
        const idx = [...trocadas.keys()];
        const segunda = await conferirOfertasComJev(idx.map((i) => trocadas.get(i)!), briefing, cobranca);
        custo += segunda.custo;
        if (segunda.jev_erro) jevErro = segunda.jev_erro;
        // Só troca quando a reescrita ficou melhor (sem alerta e força mais clareza maior ou igual).
        const valor = (n: NotasOferta | null) => (n ? (n.forca ?? 0) + (n.clareza ?? 0) : -1);
        const melhorou = (i: number) => {
          const nova = segunda.notas[idx.indexOf(i)] ?? null;
          if (!nova || nova.alerta_politica) return !!notas[i]?.alerta_politica && !!nova && !nova.alerta_politica;
          return !!notas[i]?.alerta_politica || valor(nova) >= valor(notas[i]);
        };
        const aceitas = new Set(idx.filter(melhorou));
        novas = novas.map((o, i) => (aceitas.has(i) ? trocadas.get(i)! : o));
        notas = notas.map((n, i) => (aceitas.has(i) ? segunda.notas[idx.indexOf(i)] ?? null : n));
      }
    } catch (err) {
      console.error("[mesa-ads] reescrita da oferta falhou", { nome: err instanceof Error ? err.name : "desconhecido" });
    }
  }

  let criadas: ReturnType<typeof ofertaDaLinha>[] = [];
  if (novas.length) {
    const { data, error } = await servico
      .from("ads_ofertas")
      .insert(novas.map((o, i) => ({
        client_id: clientId,
        briefing_id: briefing?.id ?? null,
        conversa_id: conversaId,
        nome: o.nome,
        oferta: o.oferta,
        jev: notas[i] ?? null,
        status: "rascunho",
        criado_por: chamador.userId,
      })))
      .select("*");
    if (error || !data) throw new ErroHttp(503, "ofertas_nao_salvas", "As ofertas foram escritas, mas não foram salvas.", { uso_id: s.usoId, custo_usd: arred6(custo) });
    criadas = (data as LinhaOferta[]).map(ofertaDaLinha);
  }
  // Frente SPP: "criei" só com as ofertas gravadas de fato (só aviso, sem refazer).
  const falaDaOferta = (await fecharNucleo(servico, texto(r.resposta, 9000), previasDaOferta, { clientId, agente: "ads (oferta)", pedido: mensagem, userId: chamador.userId, cobrar: cobrarDaOferta })).texto;
  const fechadoDaOferta = await fecharComMetodo(servico, { usoId: s.usoId, metodo: await spOfertaP, resposta: falaDaOferta || (criadas.length ? "Ofertas criadas." : "Certo."), declarados: r.metodos_usados, acaoFeita: criadas.length > 0 });
  const resposta = fechadoDaOferta.resposta;
  const comAlerta = criadas.filter((o) => o.jev?.alerta_politica).map((o) => o.nome);
  const aprendizadoSemMetodo = anexosDoAprendizado(await aprendizadoDaOferta, regrasSeguidas(r.regras_seguidas, regrasDaOferta));
  const aprendizado = fechadoDaOferta.anexo ? [...aprendizadoSemMetodo, fechadoDaOferta.anexo] : aprendizadoSemMetodo;
  await registrarMensagens(servico, conversaId, clientId, [
    { papel: "usuario", conteudo: mensagem, anexos: anexos.caminhos.map((x) => ({ caminho: x })) },
    {
      papel: "agente",
      conteudo: `${resposta}${criadas.length ? `\n\nOfertas criadas: ${criadas.map((o) => o.nome).join("; ")}.` : ""}${comAlerta.length ? `\nAinda com alerta de política: ${comAlerta.join("; ")}.` : ""}`,
      uso_id: s.usoId,
      anexos: aprendizado,
    },
  ]);
  const sugerido = r.briefing_sugerido && typeof r.briefing_sugerido === "object" ? normalizarBriefing(r.briefing_sugerido as Record<string, unknown>) : null;
  const ideias = (Array.isArray(r.ideias) ? r.ideias : []).slice(0, 6).map(normalizarIdeia).filter((x) => x.titulo);
  return json({ conversa_id: conversaId, resposta, ofertas: criadas, briefing_sugerido: sugerido, ideias, custo_usd: arred6(custo), saldo_usd: saldo, jev_erro: jevErro, aprendizado });
}

/** oferta_salvar { client_id, oferta_id, campos?, status? } -> { oferta } (sem IA; mudar o conteúdo apaga a nota do Jev, que ficou velha). */
async function ofertaSalvar(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const clientId = String(corpo.client_id ?? "");
  await exigirAcessoAoCliente(chamador, clientId);
  const linha = await carregarOferta(servico, clientId, corpo.oferta_id);
  const update: Record<string, unknown> = {};
  if (corpo.campos && typeof corpo.campos === "object") {
    const base = { nome: linha.nome, ...(linha.oferta ?? {}) };
    const n = normalizarOferta({ ...base, ...(corpo.campos as Record<string, unknown>) });
    if (!n.nome) throw new ErroHttp(400, "oferta_sem_nome", "A oferta precisa de um nome.");
    const mudou = n.nome !== linha.nome || JSON.stringify(n.oferta) !== JSON.stringify(normalizarOferta(base).oferta);
    if (mudou) {
      update.nome = n.nome;
      // Origem e fontes (oferta do contexto) continuam com a oferta editada.
      const o = (linha.oferta ?? {}) as Record<string, unknown>;
      update.oferta = { ...n.oferta, ...(o.origem ? { origem: o.origem } : {}), ...(o.fontes ? { fontes: o.fontes } : {}), ...(o.lacunas ? { lacunas: o.lacunas } : {}) };
      update.jev = null;
    }
  }
  if (corpo.status != null) {
    const st = doEnum(corpo.status, STATUS_OFERTA);
    if (!st) throw new ErroHttp(400, "status_invalido", "Status da oferta: rascunho, escolhida ou arquivada.");
    update.status = st;
  }
  if (!Object.keys(update).length) return json({ oferta: ofertaDaLinha(linha) });
  const { data, error } = await servico.from("ads_ofertas").update(update).eq("id", linha.id).eq("client_id", clientId).select("*").single();
  if (error || !data) throw new ErroHttp(503, "oferta_nao_salva", "Não foi possível salvar a oferta.");
  return json({ oferta: ofertaDaLinha(data as LinhaOferta) });
}

/**
 * oferta_do_contexto { client_id, gravar?, forcar? }
 * -> { rascunho, fontes, lacunas, contexto, oferta, criada, custo_usd: 0 }
 * Sem IA e grátis (v3): a oferta montada em código com o contexto do cliente
 * (briefing de ads, contexto consolidado da Mesa, brief, campanhas do mês e
 * a conta). gravar = vira oferta em ads_ofertas (origem "contexto"); se já
 * houver uma oferta do contexto em uso, devolve ela (forcar = remonta a que
 * ainda é rascunho).
 */
async function ofertaDoContexto(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const clientId = String(corpo.client_id ?? "");
  await exigirAcessoAoCliente(chamador, clientId);
  const [briefing, ctx, ofertasQ] = await Promise.all([
    carregarBriefing(servico, clientId).catch((e) => (registrarFalha("mesa-ads: carregarBriefing falhou", e), null)),
    montarContextoAds(servico, clientId, marcaDoPedido(servico, clientId, corpo)),
    servico.from("ads_ofertas").select("*").eq("client_id", clientId).neq("status", "arquivada").order("criado_em", { ascending: false }).limit(50),
  ]);
  const bloco = (ctx.dados.anuncios_ultimos_90_dias ?? {}) as { com_entrega?: { nome: string | null; titulo: string | null; custo_por_resultado: number | null; resultados: Record<string, number> }[] };
  const comResultado = (bloco.com_entrega ?? [])
    .map((a) => ({ ...a, total: Object.values(a.resultados ?? {}).reduce((x, y) => x + (Number(y) || 0), 0) }))
    .filter((a) => a.total > 0)
    .sort((x, y) => (x.custo_por_resultado ?? Infinity) - (y.custo_por_resultado ?? Infinity));
  const melhor = comResultado[0] ?? null;
  const montada = ofertaDoContextoEmCodigo({
    cliente: ctx.cliente,
    briefing: briefing ? { oferta: briefing.oferta, publico: briefing.publico, destino: briefing.destino, provas: briefing.provas as { texto?: string; autorizado?: boolean }[] } : null,
    consolidado: ctx.consolidado,
    brief: ctx.brief,
    campanhas: ctx.campanhas,
    melhorAnuncio: melhor ? { nome: melhor.nome, titulo: melhor.titulo, custo_por_resultado: melhor.custo_por_resultado, resultados: melhor.total } : null,
  });
  const contexto = {
    tem_briefing: !!briefing,
    tem_contexto_consolidado: Object.keys(ctx.consolidado ?? {}).length > 0,
    tem_brief: !!ctx.brief,
    campanhas: ctx.campanhas.map((c) => ({ nome: c.nome, periodo_fim: c.periodo_fim })),
    conta: ctx.conta,
  };
  let oferta: ReturnType<typeof ofertaDaLinha> | null = null;
  let criada = false;
  if (corpo.gravar === true) {
    const doContexto = ((ofertasQ.data as LinhaOferta[] | null) ?? []).find((l) => (l.oferta ?? {}).origem === "contexto") ?? null;
    const conteudo = { ...montada.campos, origem: "contexto", fontes: montada.fontes, lacunas: montada.lacunas };
    const { nome, ...campos } = conteudo;
    if (doContexto && !(corpo.forcar === true && doContexto.status === "rascunho")) {
      oferta = ofertaDaLinha(doContexto);
    } else if (doContexto) {
      const { data, error } = await servico.from("ads_ofertas").update({ nome, oferta: campos, jev: null, briefing_id: briefing?.id ?? null })
        .eq("id", doContexto.id).eq("client_id", clientId).select("*").single();
      if (error || !data) throw new ErroHttp(503, "oferta_nao_salva", "Não foi possível remontar a oferta do contexto.");
      oferta = ofertaDaLinha(data as LinhaOferta);
    } else {
      const { data, error } = await servico.from("ads_ofertas")
        .insert({ client_id: clientId, briefing_id: briefing?.id ?? null, conversa_id: null, nome, oferta: campos, jev: null, status: "rascunho", criado_por: chamador.userId })
        .select("*").single();
      if (error || !data) throw new ErroHttp(503, "oferta_nao_salva", "Não foi possível gravar a oferta do contexto.");
      oferta = ofertaDaLinha(data as LinhaOferta);
      criada = true;
    }
  }
  return json({ rascunho: montada.campos, fontes: montada.fontes, lacunas: montada.lacunas, contexto, oferta, criada, custo_usd: 0 });
}

/** oferta_listar { client_id, incluir_arquivadas? } -> { ofertas } */
async function ofertaListar(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const clientId = String(corpo.client_id ?? "");
  await exigirAcessoAoCliente(chamador, clientId);
  let q = servico.from("ads_ofertas").select("*").eq("client_id", clientId);
  if (corpo.incluir_arquivadas !== true) q = q.neq("status", "arquivada");
  const { data, error } = await q.order("criado_em", { ascending: false }).limit(100);
  if (error) throw new ErroHttp(503, "ofertas_indisponiveis", "Não foi possível ler as ofertas.");
  return json({ ofertas: ((data as LinhaOferta[] | null) ?? []).map(ofertaDaLinha) });
}

// ------------------------------------------------------------ conta ao vivo

/** Períodos da conta: 7 a 90 dias (a coleta guarda 90 dias por anúncio desde a v4). */
const DIAS_CONTA = [7, 14, 30, 60, 90];

/**
 * Métricas do anúncio (ou da campanha) como a tela lê: as de sempre
 * (calculos.ts) com o resultado certo para o OBJETIVO da campanha. Antes o
 * resultado só contava mensagem, cadastro e compra, e campanha de tráfego ou
 * de reconhecimento aparecia com zero resultado e sinal de "pausar".
 */
type MetricasDaConta = Metricas & {
  resultado_tipo: TipoDeResultado | null;
  resultado_rotulo: string;
  alcance: number | null;
  ctr: number | null;
  cpc_link: number | null;
  valor_conversao: number | null;
  roas: number | null;
  acoes: Record<TipoDeResultado, number>;
};

function metricasDaConta(linhas: Diaria[], tipo: TipoDeResultado | null | Map<string, TipoDeResultado | null>, objetivos?: Map<string, string | null>): MetricasDaConta {
  const base = somarMetricas(linhas);
  const c = metricasCompletas(linhas as LinhaDiariaAds[], tipo, objetivos);
  const porTipo: Record<string, number> = { ...base.resultados_por_tipo };
  for (const t of ["visitas", "cliques_link", "engajamento", "video"] as TipoDeResultado[]) if (c.acoes[t] > 0) porTipo[t] = c.acoes[t];
  return {
    ...base,
    resultados: c.resultados,
    resultados_por_tipo: porTipo,
    custo_por_resultado: c.custo_por_resultado,
    resultado_tipo: c.resultado_tipo,
    resultado_rotulo: c.resultado_rotulo,
    alcance: c.alcance_aprox,
    ctr: c.ctr,
    cpc_link: c.cpc_link,
    valor_conversao: c.valor_conversao,
    roas: c.roas,
    acoes: c.acoes,
  };
}

/** Anúncio com o `raw` da Meta só para os que vão para a tela (o raw é pesado). */
async function lerRawDosAnuncios(servico: SupabaseClient, clientId: string, adIds: string[]): Promise<Map<string, Record<string, unknown> | null>> {
  const mapa = new Map<string, Record<string, unknown> | null>();
  for (let i = 0; i < adIds.length; i += 100) {
    const { data } = await servico.from("ads_creatives").select("ad_id, raw").eq("client_id", clientId).in("ad_id", adIds.slice(i, i + 100));
    for (const r of (data as { ad_id: string; raw: Record<string, unknown> | null }[] | null) ?? []) mapa.set(r.ad_id, r.raw ?? null);
  }
  return mapa;
}

/** Conta do cliente no período, tudo em código (métricas, tendência, sinal e diagnóstico). */
async function lerContaAoVivo(servico: SupabaseClient, clientId: string, diasBruto: unknown, extra: { inicio?: unknown; fim?: unknown } = {}) {
  const periodo = periodoDoPedido({ dias: diasBruto, inicio: extra.inicio, fim: extra.fim }, DIAS_CONTA, 14, hojeSaoPaulo());
  const { inicio, fim } = periodo;
  const antesFim = somarDias(inicio, -1);
  const antesInicio = somarDias(inicio, -periodo.dias);
  const [contas, campanhasQ, anuncios, diariasBrutas, anterioresBrutas, briefing, refsQ, saldos, ligadosQ] = await Promise.all([
    servico.from("external_accounts").select("id, status").eq("client_id", clientId).eq("platform", "meta_ads"),
    servico.from("ads_campaigns_leitura").select("campaign_id, name, effective_status, objective, daily_budget, lifetime_budget, updated_at, leitura_estado, ativa_confirmada").eq("client_id", clientId).order("updated_at", { ascending: false }).limit(300),
    lerAnunciosDoCliente(servico, clientId, false),
    lerDiariasAds(servico, clientId, inicio, fim).catch((e) => { registrarFalha("mesa-ads: lerDiariasAds falhou", e); throw new ErroHttp(503, "metricas_indisponiveis", "Não foi possível ler as métricas dos anúncios."); }),
    lerDiariasAds(servico, clientId, antesInicio, antesFim).catch((e) => (registrarFalha("mesa-ads: lerDiariasAds falhou", e), [] as LinhaDiariaAds[])),
    carregarBriefing(servico, clientId).catch((e) => (registrarFalha("mesa-ads: carregarBriefing falhou", e), null)),
    servico.from("ads_referencias").select("id, ad_id, storage_path").eq("client_id", clientId).not("ad_id", "is", null),
    lerSaldosDasContas(servico, clientId).catch((e) => (registrarFalha("mesa-ads: lerSaldosDasContas falhou", e), ({ contas: [] as SaldoDaConta[], disponivel: false }))),
    // v5: criativos da Mesa Ads já ligados a anúncio (a mesma arte em outro anúncio herda o vínculo pela peça).
    servico.from("ads_criativos").select("id, nome, ad_id").eq("client_id", clientId).not("ad_id", "is", null).limit(500),
  ]);
  if (campanhasQ.error) throw new ErroHttp(503, "campanhas_indisponiveis", "Não foi possível ler as campanhas do cliente.");
  const diarias = diariasBrutas as unknown as Diaria[];
  const campanhasLidas = (campanhasQ.data as { campaign_id: string; name: string | null; effective_status: string | null; objective: string | null; daily_budget: number | string | null; lifetime_budget: number | string | null; updated_at: string | null; leitura_estado?: string | null; ativa_confirmada?: boolean | null }[] | null) ?? [];
  const refs = (refsQ.data as { id: string; ad_id: string; storage_path: string | null }[] | null) ?? [];
  const refPorAd = new Map(refs.map((r) => [r.ad_id, r]));
  const conectada = ((contas.data as unknown[] | null) ?? []).length > 0 || anuncios.length > 0 || campanhasLidas.length > 0;
  const datas = [...anuncios.map((a) => a.updated_at), ...campanhasLidas.map((c) => c.updated_at), ...saldos.contas.map((c) => c.coletado_em)].filter((x): x is string => !!x).sort();
  const objetivos = new Map<string, string | null>(campanhasLidas.map((c) => [c.campaign_id, c.objective]));
  const tipos = tiposPorAnuncio([...anterioresBrutas, ...diariasBrutas], objetivos);
  const totais = metricasDaConta(diarias, tipos, objetivos);
  const anteriores = metricasCompletas(anterioresBrutas, tipos, objetivos);
  const tolera = numeroOuNulo((briefing?.objetivo ?? {}).custo_toleravel_brl);
  const tipoTolera = tipoDoBriefing(String((briefing?.objetivo ?? {}).acao ?? ""));
  const porAd = porAnuncio(diarias);
  // Custo de referência POR TIPO de resultado: comparar custo por conversa com custo por clique não diz nada.
  const mediasTipo = mediasPorTipo([...porAd.entries()].map(([adId, linhas]) => ({
    ad_id: adId, nome: adId, campanha: null, imagem_url: null, formato: null, cta: null,
    metricas: metricasCompletas(linhas as LinhaDiariaAds[], tipos.get(adId) ?? null, objetivos),
  })));
  const referenciaDoTipo = (t: TipoDeResultado | null) => (tolera && t && t === tipoTolera ? tolera : t ? mediasTipo[t] ?? null : null);
  const custoReferenciaConta = referenciaDoTipo(totais.resultado_tipo) ?? totais.custo_por_resultado;
  const nomeCampanha = new Map(campanhasLidas.map((c) => [c.campaign_id, c.name]));
  const campanhaDoAd = new Map(anuncios.map((a) => [a.ad_id, a.campaign_id]));
  const porCampanha = new Map<string, Diaria[]>();
  const porConjunto = new Map<string, { nome: string | null; campaign_id: string | null; linhas: Diaria[] }>();
  for (const l of diariasBrutas) {
    const cid = l.campaign_id ?? campanhaDoAd.get(l.ad_id) ?? null;
    if (cid) porCampanha.set(cid, [...(porCampanha.get(cid) ?? []), l as unknown as Diaria]);
    if (l.adset_id) {
      const c = porConjunto.get(l.adset_id) ?? { nome: l.adset_name ?? null, campaign_id: cid, linhas: [] };
      c.linhas.push(l as unknown as Diaria);
      porConjunto.set(l.adset_id, c);
    }
  }
  const idsCampanha = [...new Set([...campanhasLidas.filter((c) => c.effective_status === "ACTIVE").map((c) => c.campaign_id), ...porCampanha.keys()])];
  const campanhaLida = new Map(campanhasLidas.map((c) => [c.campaign_id, c]));
  const campanhas = idsCampanha.map((id) => {
    const c = campanhaLida.get(id);
    const linhas = porCampanha.get(id) ?? [];
    return {
      campaign_id: id,
      nome: c?.name ?? null,
      status: c?.effective_status ?? null,
      leitura_estado: c?.leitura_estado ?? null,
      ativa_confirmada: c?.ativa_confirmada === true,
      objetivo: c?.objective ?? null,
      orcamento_diario: c?.daily_budget != null ? Number(c.daily_budget) : null,
      orcamento_total: c?.lifetime_budget != null ? Number(c.lifetime_budget) : null,
      metricas: metricasDaConta(linhas, tipos, objetivos),
    };
  }).sort((a, b) => b.metricas.gasto - a.metricas.gasto);
  const conjuntos = [...porConjunto.entries()].map(([adsetId, c]) => ({
    adset_id: adsetId,
    nome: c.nome,
    campaign_id: c.campaign_id,
    campanha: c.campaign_id ? nomeCampanha.get(c.campaign_id) ?? null : null,
    metricas: metricasDaConta(c.linhas, tipos, objetivos),
  })).sort((a, b) => b.metricas.gasto - a.metricas.gasto);

  const adsNoPeriodo = new Set(porAd.keys());
  const alvo = anuncios.filter((a) => a.effective_status === "ACTIVE" || adsNoPeriodo.has(a.ad_id)).slice(0, 200);
  const [assinadas, raws] = await Promise.all([
    assinarCaminhos(servico, alvo.map((a) => refPorAd.get(a.ad_id)?.storage_path ?? "").filter((c) => c.startsWith(`${clientId}/`))),
    lerRawDosAnuncios(servico, clientId, alvo.map((a) => a.ad_id)),
  ]);
  const ligados = (ligadosQ.data as { id: string; nome: string | null; ad_id: string }[] | null) ?? [];
  const criativoPorAd = new Map(ligados.map((c) => [c.ad_id, c]));
  const pecaPorAd = new Map(alvo.map((a) => [a.ad_id, chaveDaPeca(raws.get(a.ad_id) ?? null, a)]));
  const criativoPorPeca = new Map<string, { id: string; nome: string | null }>();
  for (const a of alvo) {
    const c = criativoPorAd.get(a.ad_id);
    const peca = pecaPorAd.get(a.ad_id);
    if (c && peca && !criativoPorPeca.has(peca)) criativoPorPeca.set(peca, c);
  }
  const lista = alvo.map((a) => {
    const linhas = porAd.get(a.ad_id) ?? [];
    const metricas = metricasDaConta(linhas, tipos.get(a.ad_id) ?? null, objetivos);
    const tendencia = tendenciaDoAnuncio(linhas);
    const copy = extrairCopyDoRaw(raws.get(a.ad_id) ?? null, a);
    const ref = refPorAd.get(a.ad_id) ?? null;
    const custoReferencia = referenciaDoTipo(metricas.resultado_tipo);
    const conjunto = linhas.length ? (linhas[linhas.length - 1] as unknown as LinhaDiariaAds).adset_name ?? null : null;
    return {
      ad_id: a.ad_id,
      nome: a.ad_name,
      status: a.effective_status,
      campaign_id: a.campaign_id,
      campanha: a.campaign_id ? nomeCampanha.get(a.campaign_id) ?? null : null,
      conjunto,
      // Frente TR: o id do conjunto (regras do dono por conjunto e a rotina de monitoramento).
      conjunto_id: linhas.length ? (linhas[linhas.length - 1] as unknown as LinhaDiariaAds).adset_id ?? null : null,
      formato: copy.video_id || a.video_id ? "video" : "imagem",
      imagem_url: (ref?.storage_path && assinadas.get(ref.storage_path)) || copy.imagem_url || copy.miniatura_url,
      titulo: copy.titulo,
      corpo: copy.corpo,
      descricao: copy.descricao,
      cta: copy.cta,
      destino: copy.destino,
      metricas,
      diagnostico: diagnosticar(metricas, linhas, tolera && metricas.resultado_tipo === tipoTolera ? tolera : null),
      tendencia,
      sinal: sinalDoAnuncio(metricas, tendencia, custoReferencia),
      referencia_id: ref?.id ?? null,
      // v5: peça (mesma arte em vários anúncios), grupo do objetivo e o criativo da Mesa Ads ligado.
      peca: pecaPorAd.get(a.ad_id) ?? null,
      grupo: grupoDoTipo(metricas.resultado_tipo),
      criativo: (() => {
        const direto = criativoPorAd.get(a.ad_id);
        if (direto) return { id: direto.id, nome: direto.nome, origem: "ligado" as const };
        const pela = pecaPorAd.get(a.ad_id) ? criativoPorPeca.get(pecaPorAd.get(a.ad_id)!) : null;
        return pela ? { id: pela.id, nome: pela.nome, origem: "mesma_peca" as const } : null;
      })(),
    };
  }).sort((x, y) => Number(y.status === "ACTIVE") - Number(x.status === "ACTIVE") || y.metricas.gasto - x.metricas.gasto);
  return {
    conectada,
    atualizado_em: datas[datas.length - 1] ?? null,
    periodo: { inicio, fim, dias: periodo.dias },
    totais,
    comparacao: compararPeriodos(metricasCompletas(diariasBrutas, tipos, objetivos), anteriores),
    serie: serieDaConta(diariasBrutas, objetivos),
    resultado_principal: { tipo: totais.resultado_tipo, rotulo: totais.resultado_rotulo },
    custo_referencia: {
      valor: custoReferenciaConta,
      fonte: tolera && totais.resultado_tipo === tipoTolera ? "briefing" : custoReferenciaConta != null ? "media_da_conta" : null,
      por_tipo: mediasTipo,
    },
    contas: saldos.contas,
    campanhas: campanhas.map((c) => ({ ...c, grupo: grupoDoTipo(c.metricas.resultado_tipo) })),
    conjuntos,
    anuncios: lista,
    // v5: onde o dinheiro está por objetivo, com os alertas em código ("tudo em engajamento sem objetivo de venda").
    mix_objetivos: mixDeObjetivos(lista.map((a) => ({ tipo: a.metricas.resultado_tipo, gasto: a.metricas.gasto, resultados: a.metricas.resultados }))),
  };
}

/**
 * conta_ao_vivo { client_id, dias?: 7 | 14 | 30 | 60 | 90 (padrão 14), inicio?, fim? }
 * -> { conectada, atualizado_em, periodo, totais, comparacao, serie, resultado_principal,
 *      custo_referencia, contas (saldo, gasto total, limite), campanhas, conjuntos, anuncios, custo_usd: 0 }
 * Grátis e sem IA: sinal, tendência e diagnóstico em código (calculos.ts e _shared/evolucao.ts).
 */
async function contaAoVivo(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const clientId = String(corpo.client_id ?? "");
  await exigirAcessoAoCliente(chamador, clientId);
  return json({ ...(await lerContaAoVivo(servico, clientId, corpo.dias, { inicio: corpo.inicio, fim: corpo.fim })), custo_usd: 0 });
}

/** conta_sincronizar { client_id } -> o que collect_ads_now() devolveu ({ campanhas, criativos }) + custo_usd: 0. */
async function contaSincronizar(_servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const clientId = String(corpo.client_id ?? "");
  await exigirAcessoAoCliente(chamador, clientId);
  // Como o usuário (JWT dele): a RPC confere is_staff(auth.uid()). Nunca com a chave de serviço.
  const { data, error } = await clienteDoChamador(chamador.token).rpc("collect_ads_now");
  esquecerContextoDoCliente(clientId);
  if (error) throw new ErroHttp(503, "sincronizacao_falhou", "A sincronização com a Meta não respondeu agora. Tente de novo em instantes.", { detalhe: error.message });
  const r = data && typeof data === "object" && !Array.isArray(data) ? data as Record<string, unknown> : { resultado: data ?? null };
  return json({ ...r, custo_usd: 0 });
}

/**
 * conta_analisar { client_id, dias?, modelo_id?, raciocinio? }
 * -> { analise: { resumo, escalar, pausar, renovar, copy, proximos_testes }, analise_id, custo_usd, saldo_usd }
 * O estrategista lê os dados da conta; os números vêm do código.
 */
async function contaAnalisar(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const clientId = String(corpo.client_id ?? "");
  await exigirAcessoAoCliente(chamador, clientId);
  // Frente AD3: o período da aba (inicio e fim quando não é "últimos N dias").
  const conta = await lerContaAoVivo(servico, clientId, corpo.dias, { inicio: corpo.inicio, fim: corpo.fim });
  const comDados = conta.anuncios.filter((a) => a.metricas.impressoes > 0).slice(0, 40);
  if (!comDados.length) throw new ErroHttp(409, "sem_dados_de_conta", "Nenhum anúncio com entrega no período. Sincronize a conta ou escolha um período maior.");
  const briefing = await carregarBriefing(servico, clientId).catch((e) => (registrarFalha("mesa-ads: carregarBriefing falhou", e), null));
  const m = (x: MetricasDaConta) => ({ gasto: x.gasto, impressoes: x.impressoes, ctr_saida_pct: x.ctr_saida_pct, cpm: x.cpm, cpc: x.cpc, frequencia_media: x.frequencia_media, resultado: x.resultado_rotulo, resultados: x.resultados, resultados_por_tipo: x.resultados_por_tipo, custo_por_resultado: x.custo_por_resultado, roas: x.roas });
  const dados = {
    periodo: conta.periodo,
    totais: m(conta.totais),
    custo_referencia: conta.custo_referencia,
    campanhas: conta.campanhas.slice(0, 20).map((c) => ({ campaign_id: c.campaign_id, nome: c.nome, status: c.status, objetivo: c.objetivo, orcamento_diario: c.orcamento_diario, metricas: m(c.metricas) })),
    anuncios: comDados.map((a) => ({
      ad_id: a.ad_id,
      nome: a.nome,
      status: a.status,
      campanha: a.campanha,
      titulo: a.titulo,
      corpo: a.corpo ? a.corpo.slice(0, 400) : null,
      cta: a.cta,
      destino: a.destino,
      metricas: m(a.metricas),
      tendencia: a.tendencia,
      sinal_do_codigo: a.sinal,
      diagnostico: a.diagnostico.sinais.map((x) => x.sinal),
    })),
  };
  // Frente TR: a leitura da conta também é do agente de tráfego (padrão GPT-6 Luna no máximo; a escolha da tela vale).
  const [{ modelo, raciocinio }, baseAds] = await Promise.all([
    modeloDoTrafego(corpo),
    // Base do gestor de ads: a leitura da conta e os próximos testes.
    baseDoAgente(servico, {
      agente: "ads.gestor",
      clientId,
      pedido: "Análise da conta de anúncios na Meta: o que escalar, pausar e renovar, achados de copy (ganchos, títulos, CTAs) e os próximos testes.",
      tarefa: TAREFA,
      referencia: { tipo: REF_CLIENTE, id: clientId },
      criadoPor: chamador.userId,
    }),
  ]);
  const s = await chamarTexto({
    timeoutMs: TIMEOUT_TEXTO_ADS_MS,
    clientId,
    tarefa: TAREFA,
    agente: AGENTE,
    modeloId: modelo.id,
    sistema: sistemaDoEstrategista("conta") + (baseAds.bloco ? `\n\n${baseAds.bloco}` : ""),
    metodo: await metodoDoEstrategista(servico, "gerar"),
    mensagens: [{
      papel: "usuario",
      conteudo: `BRIEFING: ${JSON.stringify(resumoDoBriefing(briefing))}
DADOS DA CONTA (calculados pelo painel; use SÓ estes números, sem arredondar para mais nem estimar):
${JSON.stringify(dados)}

TAREFA: leia a conta e ajude a otimizar criativos e estratégia de copy.
- resumo: o que a conta mostra em até 6 frases, citando só números acima.
- escalar, pausar, renovar: ad_ids da lista com o porquê (renovar leva a sugestão de nova execução). O sinal_do_codigo é a regra da agência: discorde só com motivo claro nos números.
- copy: achados sobre os textos (ganchos, títulos, CTAs) que performam melhor ou pior, com a recomendação.
- proximos_testes: de 2 a 5 testes com hipótese no formato da agência, estilo visual e objetivo.
Período curto ou pouco volume: diga que é inconclusivo em vez de decidir.`,
    }],
    raciocinio,
    esquemaJson: ESQUEMA_ANALISE_CONTA,
    referencia: { tipo: REF_CLIENTE, id: clientId },
    criadoPor: chamador.userId,
  });
  const r = (s.json ?? {}) as Record<string, unknown>;
  const porId = new Map(comDados.map((a) => [a.ad_id, a]));
  const itens = (v: unknown) => (Array.isArray(v) ? v : []) as Record<string, unknown>[];
  const analise = {
    resumo: texto(r.resumo, 3000),
    // Escalar só com resultado real registrado (regra da honestidade).
    escalar: itens(r.escalar).filter((x) => (porId.get(String(x.ad_id))?.metricas.resultados ?? 0) > 0).map((x) => ({ ad_id: String(x.ad_id), porque: texto(x.porque, 800) })),
    pausar: itens(r.pausar).filter((x) => porId.has(String(x.ad_id))).map((x) => ({ ad_id: String(x.ad_id), porque: texto(x.porque, 800) })),
    renovar: itens(r.renovar).filter((x) => porId.has(String(x.ad_id))).map((x) => ({ ad_id: String(x.ad_id), porque: texto(x.porque, 800), sugestao: texto(x.sugestao, 800) })),
    copy: itens(r.copy).map((x) => ({ achado: texto(x.achado, 800), recomendacao: texto(x.recomendacao, 800) })).filter((x) => x.achado),
    proximos_testes: itens(r.proximos_testes).slice(0, 5).map((x) => ({
      titulo: texto(x.titulo, 200),
      hipotese: texto(x.hipotese, 1200),
      estilo_visual: doEnum(x.estilo_visual, ESTILOS_VISUAIS_IDS as readonly string[]),
      objetivo: doEnum(x.objetivo, ACOES_OBJETIVO),
    })).filter((x) => x.titulo),
  };
  const { data, error } = await servico
    .from("ads_analises")
    .insert({
      client_id: clientId,
      periodo_inicio: conta.periodo.inicio,
      periodo_fim: conta.periodo.fim,
      dados,
      analise,
      custo_usd: s.custoUsd,
      criado_por: chamador.userId,
    })
    .select("id")
    .single();
  if (error || !data) throw new ErroHttp(503, "analise_nao_salva", "A análise foi feita, mas não foi salva.", { analise, uso_id: s.usoId, custo_usd: s.custoUsd });
  return json({ analise, analise_id: (data as { id: string }).id, custo_usd: s.custoUsd, saldo_usd: s.saldoUsd });
}

// ------------------------------------------------------------ desempenho e evolução (v4)

const DIAS_DESEMPENHO = [7, 14, 30, 60, 90];

/**
 * desempenho_cliente { client_id, dias?: 7 | 14 | 30 | 60 | 90 (padrão 30), inicio?, fim? }
 * -> { periodo, organico, anuncios, somado, custo_usd: 0 }
 * A visão única do cliente: perfil do Instagram (semanas, posts, seguidores)
 * e anúncios (investimento, resultado pelo objetivo, saldo da conta) no mesmo
 * período, somados onde a soma faz sentido. Grátis e sem IA.
 */
async function desempenhoCliente(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const clientId = String(corpo.client_id ?? "");
  await exigirAcessoAoCliente(chamador, clientId);
  const periodo = periodoDoPedido(corpo, DIAS_DESEMPENHO, 30, hojeSaoPaulo());
  const { _anuncios: _a, _posts: _p, ...desempenho } = await lerDesempenhoDoCliente(servico, clientId, periodo);
  return json({ ...desempenho, custo_usd: 0 });
}

const ESQUEMA_EVOLUCAO = {
  nome: "explicacao_da_evolucao",
  schema: obj({
    resumo: S("string"),
    por_item: lista(obj({ id: S("string"), explicacao: S("string") })),
    atencao: lista(S("string")),
  }),
};

/** Memórias de evolução ativas por agente: no máximo esta quantidade (as mais antigas saem). */
const MAX_MEMORIAS_DE_EVOLUCAO = 15;

/**
 * Grava os aprendizados em agente_memoria (origem 'metrica'): anúncios para o
 * estrategista de ads, orgânico para o estrategista da Mesa. Não repete o que
 * já está ativo (a chave vai no texto) e mantém só as 15 mais novas por agente.
 */
async function gravarAprendizados(servico: SupabaseClient, clientId: string, leitura: LeituraDeEvolucao) {
  if (!leitura.aprendizados.length) return { gravadas: 0, repetidas: 0, erro: null as string | null };
  const agentes = [...new Set(leitura.aprendizados.map((a) => AGENTE_DO_CANAL[a.canal]))];
  const { data: ativas, error: erroLeitura } = await servico.from("agente_memoria")
    .select("id, agente, texto, criado_em").eq("client_id", clientId).eq("ativa", true).eq("origem", "metrica")
    .in("agente", agentes).like("texto", `${PREFIXO_DA_MEMORIA}%`).order("criado_em", { ascending: false }).limit(200);
  if (erroLeitura) return { gravadas: 0, repetidas: 0, erro: "Não foi possível ler a memória dos agentes." };
  const existentes = (ativas as { id: string; agente: string; texto: string }[] | null) ?? [];
  const chaves = new Set(existentes.map((m) => `${m.agente}|${chaveDaMemoria(m.texto)}`));
  const novas = leitura.aprendizados
    .filter((a) => !chaves.has(`${AGENTE_DO_CANAL[a.canal]}|${a.chave}`))
    .slice(0, 8)
    .map((a) => ({
      client_id: clientId,
      agente: AGENTE_DO_CANAL[a.canal],
      tipo: a.tipo === "evitar" ? "evitar" : "aprendizado",
      origem: "metrica",
      texto: textoDaMemoria(a, leitura.periodo),
    }));
  if (novas.length) {
    const { error } = await servico.from("agente_memoria").insert(novas);
    if (error) return { gravadas: 0, repetidas: leitura.aprendizados.length - novas.length, erro: "A memória dos agentes recusou o aprendizado." };
  }
  // Teto por agente: a memória é para lembrar o que importa, não para acumular.
  for (const agente of agentes) {
    const { data } = await servico.from("agente_memoria").select("id").eq("client_id", clientId).eq("agente", agente)
      .eq("ativa", true).eq("origem", "metrica").like("texto", `${PREFIXO_DA_MEMORIA}%`)
      .order("criado_em", { ascending: false }).range(MAX_MEMORIAS_DE_EVOLUCAO, MAX_MEMORIAS_DE_EVOLUCAO + 100);
    const velhas = ((data as { id: string }[] | null) ?? []).map((m) => m.id);
    if (velhas.length) await servico.from("agente_memoria").update({ ativa: false }).eq("client_id", clientId).in("id", velhas);
  }
  return { gravadas: novas.length, repetidas: leitura.aprendizados.length - novas.length, erro: null as string | null };
}

/**
 * evolucao { client_id, dias?: 7 | 14 | 30 | 60 | 90 (padrão 30), inicio?, fim?, explicar?, gravar?, modelo_id?, raciocinio? }
 * -> { leitura: { vencedores, manter, descartar, observar, conteudo, proximos_testes, aprendizados, base, limites, regras },
 *      explicacao: { resumo, por_item, atencao } | null, memorias: { gravadas, repetidas, erro },
 *      somado, leitura_id, custo_usd, saldo_usd }
 * A decisão é regra em código (_shared/evolucao.ts). Com explicar=true, o
 * estrategista escreve o porquê em linguagem de gente, uma chamada só, sem
 * mexer em número nem em grupo (sem laço de correção).
 */
async function evolucao(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const clientId = String(corpo.client_id ?? "");
  await exigirAcessoAoCliente(chamador, clientId);
  const periodo = periodoDoPedido(corpo, DIAS_DESEMPENHO, 30, hojeSaoPaulo());
  const [d, briefing] = await Promise.all([
    lerDesempenhoDoCliente(servico, clientId, periodo),
    carregarBriefing(servico, clientId).catch((e) => (registrarFalha("mesa-ads: carregarBriefing falhou", e), null)),
  ]);
  const leitura = lerEvolucao({
    periodo: { inicio: periodo.inicio, fim: periodo.fim },
    anuncios: d._anuncios,
    posts: d._posts,
    custoToleravel: numeroOuNulo((briefing?.objetivo ?? {}).custo_toleravel_brl),
    tipoToleravel: tipoDoBriefing(String((briefing?.objetivo ?? {}).acao ?? "")),
  });

  let explicacao: { resumo: string; por_item: { id: string; explicacao: string }[]; atencao: string[] } | null = null;
  let custo = 0;
  let saldo: number | null = null;
  if (corpo.explicar === true) {
    const itens = [...leitura.vencedores, ...leitura.manter, ...leitura.descartar, ...leitura.conteudo.destaques, ...leitura.conteudo.abaixo, ...leitura.conteudo.sinais];
    if (itens.length || leitura.aprendizados.length) {
      const ids = new Set(itens.map((i) => i.id));
      const [{ modelo, raciocinio }, baseAds] = await Promise.all([
        resolverModelo(corpo.modelo_id, corpo.raciocinio, "estrategista", "low"),
        // Base do gestor de ads: o porquê do que funciona e do que não funciona.
        baseDoAgente(servico, {
          agente: "ads.gestor",
          clientId,
          pedido: "Explicar a evolução dos anúncios e posts: o porquê dos vencedores, dos que ficam e dos descartados, os próximos testes e os cuidados.",
          tarefa: TAREFA,
          referencia: { tipo: REF_CLIENTE, id: clientId },
          criadoPor: chamador.userId,
        }),
      ]);
      const s = await chamarTexto({
        timeoutMs: TIMEOUT_TEXTO_ADS_MS,
        clientId,
        tarefa: TAREFA,
        agente: AGENTE,
        modeloId: modelo.id,
        sistema: sistemaDoEstrategista("conta") + (baseAds.bloco ? `\n\n${baseAds.bloco}` : ""),
        metodo: await metodoDoEstrategista(servico, "gerar"),
        mensagens: [{
          papel: "usuario",
          conteudo: `LEITURA DE EVOLUÇÃO DO CLIENTE (calculada pelo painel; os grupos e os números são DEFINITIVOS, não mude nenhum):
${JSON.stringify({ periodo: leitura.periodo, base: leitura.base, vencedores: leitura.vencedores, manter: leitura.manter, descartar: leitura.descartar, conteudo: leitura.conteudo, proximos_testes: leitura.proximos_testes, aprendizados: leitura.aprendizados, limites: leitura.limites })}

TAREFA: explique a leitura para a equipe, em português simples e sem travessão.
- resumo: até 5 frases com o que está funcionando e o que não está, citando só números acima.
- por_item: para cada id dos grupos (anúncios e posts), uma frase do PORQUÊ provável (gancho, formato, oferta, público, momento), como hipótese, nunca como certeza.
- atencao: até 3 cuidados (volume baixo, período curto, dado que falta).
Não invente número, não mude grupo, não crie item novo.`,
        }],
        raciocinio,
        esquemaJson: ESQUEMA_EVOLUCAO,
        referencia: { tipo: REF_CLIENTE, id: clientId },
        criadoPor: chamador.userId,
      });
      const r = (s.json ?? {}) as Record<string, unknown>;
      explicacao = {
        resumo: texto(r.resumo, 2500),
        por_item: (Array.isArray(r.por_item) ? r.por_item as Record<string, unknown>[] : [])
          .filter((x) => ids.has(String(x.id))).map((x) => ({ id: String(x.id), explicacao: texto(x.explicacao, 600) })).filter((x) => x.explicacao),
        atencao: (Array.isArray(r.atencao) ? r.atencao : []).map((x) => texto(x, 400)).filter(Boolean).slice(0, 3),
      };
      custo = s.custoUsd;
      saldo = s.saldoUsd;
    }
  }

  const memorias = corpo.gravar === false
    ? { gravadas: 0, repetidas: 0, erro: null as string | null }
    : await gravarAprendizados(servico, clientId, leitura);
  let leituraId: string | null = null;
  const { data: salva, error: erroSalvar } = await servico.from("evolucao_leituras").insert({
    client_id: clientId,
    periodo_inicio: periodo.inicio,
    periodo_fim: periodo.fim,
    leitura,
    explicacao,
    memorias_gravadas: memorias.gravadas,
    custo_usd: custo,
    criado_por: chamador.userId,
  }).select("id").single();
  // Sem a tabela nova (SQL da v4 ainda não aplicado), a leitura volta igual; só não fica no histórico.
  if (!erroSalvar && salva) leituraId = (salva as { id: string }).id;
  return json({ leitura, explicacao, memorias, somado: d.somado, leitura_id: leituraId, custo_usd: custo, saldo_usd: saldo });
}

// ------------------------------------------------------------ biblioteca do nicho

/**
 * biblioteca_do_nicho { client_id, nicho?, quantidade? (6 a 16), modelo_id?, raciocinio? }
 * -> { nicho, referencias, descartados, aviso, custo_usd, saldo_usd, jev_erro }
 * Padrões de criativo do nicho (E0, origem 'padrao', ficha completa), conferidos
 * pelo Jev (risco de política): padrão com alerta não entra.
 */
async function bibliotecaDoNicho(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const clientId = String(corpo.client_id ?? "");
  await exigirAcessoAoCliente(chamador, clientId);
  const qtd = Math.min(16, Math.max(6, Math.round(Number(corpo.quantidade) || 10)));
  if (corpo.nicho != null && corpo.nicho !== "" && !NICHOS.some((n) => n.id === corpo.nicho)) throw new ErroHttp(400, "nicho_invalido", "Nicho desconhecido.");
  const [ctx, briefing] = await Promise.all([montarContextoAds(servico, clientId, marcaDoPedido(servico, clientId, corpo)), carregarBriefing(servico, clientId).catch((e) => (registrarFalha("mesa-ads: carregarBriefing falhou", e), null))]);
  const achado = await nichoDoCliente(ctx, briefing, { clientId, referencia: { tipo: REF_CLIENTE, id: clientId }, criadoPor: chamador.userId }, corpo.nicho);
  const nicho = achado.nicho;
  const [{ modelo, raciocinio }, baseAds] = await Promise.all([
    resolverModelo(corpo.modelo_id, corpo.raciocinio, "estrategista"),
    // Base do criativo estático: os padrões são de peça em imagem.
    baseDoAgente(servico, {
      agente: "ads.estatico",
      clientId,
      pedido: `Padrões de criativo estático que param a rolagem e vendem para o nicho ${nicho ? nicho.nome : "do cliente"}.`,
      tarefa: TAREFA,
      referencia: { tipo: REF_CLIENTE, id: clientId },
      criadoPor: chamador.userId,
    }),
  ]);
  const s = await chamarTexto({
    timeoutMs: TIMEOUT_TEXTO_ADS_MS,
    clientId,
    tarefa: TAREFA,
    agente: AGENTE,
    modeloId: modelo.id,
    sistema: sistemaDoEstrategista("angulos") + (baseAds.bloco ? `\n\n${baseAds.bloco}` : ""),
    metodo: await metodoDoEstrategista(servico, "gerar"),
    mensagens: [{
      papel: "usuario",
      conteudo: `DADOS REAIS DO CLIENTE: ${JSON.stringify(ctx.dados)}
BRIEFING: ${JSON.stringify(resumoDoBriefing(briefing))}
${nicho ? textoDoNicho(nicho) : "NICHO: não identificado nos dados; use o negócio descrito acima."}

TAREFA: crie ${qtd} padrões de criativo estático para este nicho e este cliente, realmente diferentes entre si (situação, mecanismo e estilo visual), que param a rolagem e vendem dentro da política da Meta.
- São PADRÕES de estudo (E0), não anúncios reais: nada de métrica, resultado, marca de terceiros ou depoimento.
- prova_sugerida: o TIPO de prova que o cliente teria de ter (ou null); nunca uma prova inventada.
- gancho_visual sem escurecer a foto: contraste, composição, tipografia, escala e cor.
- riscos_de_politica: o que evitar ao executar.
- tags curtas (motivação, mecanismo, formato).`,
    }],
    raciocinio,
    esquemaJson: esquemaPadroesDoNicho(),
    referencia: { tipo: REF_CLIENTE, id: clientId },
    criadoPor: chamador.userId,
  });
  const r = (s.json ?? {}) as Record<string, unknown>;
  const padroes =(Array.isArray(r.padroes) ? r.padroes as Record<string, unknown>[] : []).slice(0, qtd)
    .map((p) => ({
      titulo: texto(p.titulo, 200),
      estilo_visual: doEnum(p.estilo_visual, ESTILOS_VISUAIS_IDS as readonly string[]),
      formato: doEnum(p.formato, FORMATOS) ?? "feed_4x5",
      situacao: texto(p.situacao, 800),
      motivacao: texto(p.motivacao, 300),
      mecanismo: texto(p.mecanismo, 600),
      gancho_visual: texto(p.gancho_visual, 600),
      gancho_verbal: texto(p.gancho_verbal, 200),
      texto_apoio: textoOuNulo(p.texto_apoio, 400),
      argumento: texto(p.argumento, 800),
      prova_sugerida: textoOuNulo(p.prova_sugerida, 400),
      cta: doEnum(p.cta, CTAS_META) ?? "Saiba mais",
      o_que_transportar: texto(p.o_que_transportar, 600),
      o_que_substituir: texto(p.o_que_substituir, 600),
      limites: texto(p.limites, 600),
      riscos_de_politica: texto(p.riscos_de_politica, 600),
      tags: (Array.isArray(p.tags) ? p.tags : []).map((t) => texto(t, 40).toLowerCase()).filter(Boolean).slice(0, 10),
    }))
    .filter((p) => p.titulo && p.mecanismo);
  const conferencia = await conferirPoliticaComJev(
    padroes.map((p) => ({ titulo: p.titulo, gancho_visual: p.gancho_visual, gancho_verbal: p.gancho_verbal, texto_apoio: p.texto_apoio, argumento: p.argumento, cta: p.cta })),
    { provas_disponiveis: briefing?.provas ?? [] },
    { clientId, referencia: { tipo: REF_CLIENTE, id: clientId }, criadoPor: chamador.userId },
    "padrão de criativo: gancho visual, gancho verbal, texto de apoio, argumento e CTA",
  );
  const descartados: { titulo: string; motivo: string }[] = [];
  const linhas: Record<string, unknown>[] = [];
  padroes.forEach((p, i) => {
    const nota = conferencia.notas[i];
    if (nota?.alerta_politica) {
      descartados.push({ titulo: p.titulo, motivo: `Alerta de política da Meta (nota de risco ${String(nota.risco_politica ?? "").replace(".", ",")}; 10 = sem risco).` });
      return;
    }
    const estilo = estiloPorId(p.estilo_visual);
    linhas.push({
      client_id: clientId,
      titulo: p.titulo,
      url: null,
      origem: "padrao",
      plataforma: "meta",
      formato: p.formato,
      evidencia: "E0",
      mecanismo: p.mecanismo,
      tags: [...new Set([...(nicho ? [nicho.id] : []), ...(estilo ? [estilo.id] : []), ...p.tags])].slice(0, 20),
      ficha: {
        observado: "Padrão criado pelo estrategista para o nicho: não é anúncio real e não tem métrica (E0).",
        inferido: `${p.situacao} Motivação: ${p.motivacao}`.trim(),
        tipo: "anuncio",
        plataforma: "meta",
        formato: p.formato,
        situacao: p.situacao,
        motivacao: p.motivacao,
        estilo_visual: p.estilo_visual,
        gancho_visual: p.gancho_visual,
        gancho_verbal: p.gancho_verbal,
        texto_apoio: p.texto_apoio,
        argumento: p.argumento,
        prova: p.prova_sugerida,
        cta: p.cta,
        mecanismo: p.mecanismo,
        o_que_transportar: p.o_que_transportar,
        o_que_substituir: p.o_que_substituir,
        limites: p.limites,
        riscos_de_politica: p.riscos_de_politica,
        nicho: nicho ? { id: nicho.id, nome: nicho.nome } : null,
        jev: nota ?? null,
        conferencia_politica: nota ? "feita" : "pendente",
        criado_pelo_modelo: s.modeloId,
      },
      criado_por: chamador.userId,
    });
  });
  let referencias: unknown[] = [];
  if (linhas.length) {
    const { data, error } = await servico.from("ads_referencias").insert(linhas).select("*");
    if (error || !data) throw new ErroHttp(503, "padroes_nao_salvos", "Os padrões foram criados, mas não foram salvos.", { uso_id: s.usoId });
    referencias = data as unknown[];
  }
  const custo = arred6(s.custoUsd + conferencia.custo + achado.custo);
  const avisos = [
    conferencia.jev_erro ? "O Jev não respondeu: os padrões entraram sem a conferência de política (marcados como pendentes)." : "",
    nicho ? "" : "Não deu para identificar o nicho do cliente com segurança: os padrões seguem o negócio descrito nos dados. Escolha o nicho para refazer.",
  ].filter(Boolean);
  return json({
    nicho: nicho ? { id: nicho.id, nome: nicho.nome } : null,
    referencias,
    descartados,
    aviso: avisos.length ? avisos.join(" ") : null,
    custo_usd: custo,
    saldo_usd: s.saldoUsd,
    jev_erro: conferencia.jev_erro ?? achado.jev_erro,
  });
}

// ------------------------------------------------------------ pacote de copy

type ContextoDoPacote = {
  briefing: Briefing | null;
  plano: Plano | null;
  oferta: ReturnType<typeof ofertaDaLinha> | null;
  objetivo: ReturnType<typeof objetivoPorId>;
  marca: Awaited<ReturnType<typeof lerMarcaParaDirecao>>;
};

async function contextoDoPacote(
  servico: SupabaseClient,
  clientId: string,
  plano: Plano | null,
  marcaDoPedidoP: MarcaDoCliente | null | Promise<MarcaDoCliente | null> = null,
): Promise<ContextoDoPacote> {
  const [briefing, marca] = await Promise.all([
    carregarBriefing(servico, clientId, plano?.briefing_id ?? undefined).catch((e) => (registrarFalha("mesa-ads: carregarBriefing falhou", e), null)),
    // Marca por projeto (Acerbi e CME): a da tela; sem marca, a do cliente.
    Promise.resolve(marcaDoPedidoP).then((m) => lerMarcaParaDirecaoDaMarca(servico, clientId, m)),
  ]);
  const ofertaId = plano?.estrutura?.oferta_id;
  const ofertaLinha = ofertaId ? await carregarOferta(servico, clientId, ofertaId).catch((e) => (registrarFalha("mesa-ads: carregarOferta falhou", e), null)) : null;
  const objetivo = objetivoPorId(plano?.estrutura?.objetivo) ?? objetivoPorId((briefing?.objetivo ?? {}).acao);
  return { briefing, plano, oferta: ofertaLinha ? ofertaDaLinha(ofertaLinha) : null, objetivo, marca };
}

type PacoteGerado = { pacote: PacoteCopy; avisos: string[]; conferencia: Record<string, unknown>; custo: number; saldo: number | null; jev_erro: string | null; usoId: string };

/**
 * Pacote de um criativo: o estrategista escreve; o código aplica limites e
 * os campos da Meta (objetivo e evento vêm de OBJETIVOS_DE_CAMPANHA, verba só
 * do briefing); o Jev confere a política de todos os textos numa chamada e o
 * texto com alerta é reescrito uma vez ou sai.
 */
async function gerarPacoteDoCriativo(
  chamador: Chamador,
  c: Criativo,
  ctx: ContextoDoPacote,
  modelo: ModeloIa,
  raciocinio: string | undefined,
): Promise<PacoteGerado> {
  const angulo = ctx.plano?.angulos.find((a) => a.id === c.angulo_id) ?? null;
  const verba = numeroOuNulo((ctx.briefing?.objetivo ?? {}).verba_diaria_brl);
  // Base do criativo estático: o pacote de copy é do anúncio em imagem (mesmo serviço do método).
  const baseAds = await baseDoAgente(clienteServico(), {
    agente: "ads.estatico",
    clientId: c.client_id,
    pedido: [`Pacote de copy do anúncio "${c.nome}" (${c.formato}).`, c.copy.texto_principal, angulo ? `${angulo.nome}. ${angulo.situacao}` : ""].filter(Boolean).join("\n"),
    tarefa: TAREFA,
    referencia: { tipo: REF_CRIATIVO, id: c.id },
    criadoPor: chamador.userId,
  });
  const s = await chamarTexto({
    timeoutMs: TIMEOUT_TEXTO_ADS_MS,
    clientId: c.client_id,
    tarefa: TAREFA,
    agente: AGENTE,
    modeloId: modelo.id,
    sistema: sistemaDoEstrategista("pacote", ctx.objetivo) + (baseAds.bloco ? `\n\n${baseAds.bloco}` : ""),
    metodo: await metodoDoEstrategista(clienteServico(), "lote"),
    mensagens: [{
      papel: "usuario",
      conteudo: `BRIEFING: ${JSON.stringify(resumoDoBriefing(ctx.briefing))}
OFERTA: ${JSON.stringify(ctx.oferta ? { nome: ctx.oferta.nome, promessa: ctx.oferta.promessa, para_quem: ctx.oferta.para_quem, entregaveis: ctx.oferta.entregaveis, garantia: ctx.oferta.garantia, urgencia_real: ctx.oferta.urgencia_real, cta: ctx.oferta.cta } : null)}
OBJETIVO DA CAMPANHA: ${JSON.stringify(ctx.objetivo ?? null)}
MARCA: ${JSON.stringify({ nome: ctx.marca.nomeCliente, tom_de_voz: ctx.marca.tomDeVoz, regras: ctx.marca.regras })}
ÂNGULO: ${JSON.stringify(angulo ? { nome: angulo.nome, situacao: angulo.situacao, mecanismo: angulo.mecanismo, prova: angulo.prova, gancho_verbal: angulo.gancho_verbal, hipotese: angulo.hipotese, estagio: angulo.estagio_consciencia } : null)}
CRIATIVO: ${JSON.stringify({ nome: c.nome, formato: c.formato, texto_principal: c.copy.texto_principal, titulo: c.copy.titulo, descricao: c.copy.descricao, cta_meta: c.copy.cta_meta, headline_arte: c.copy.headline_arte })}
VERBA DIÁRIA DO BRIEFING: ${verba != null ? `R$ ${verba}` : "não informada"}

${copyQueConverteParaOPrompt()}

TAREFA: escreva o pacote completo de copy deste criativo para o gestor de tráfego, agressivo e vendedor dentro da política da Meta.
- textos_principais: pelo menos 6, um de cada estilo (curto, medio, longo, pas, historia, prova_objecao); o começo de cada um carrega a ideia inteira (cerca de 125 caracteres aparecem antes do "ver mais").
- titulos: pelo menos 8, até 40 caracteres cada. descricoes: pelo menos 5, até 30 caracteres cada.
- ctas: de 2 a 4 botões da lista da Meta coerentes com o destino e o objetivo, com o porquê.
- ganchos: pelo menos 5 primeiras linhas diferentes (situação, pergunta, contraintuitiva, objeção, demonstração).
- gestor: objetivo_meta e evento_otimizacao do objetivo acima; publico_sugerido (sem atributo sensível); conjuntos; utm (utm_source=meta&utm_medium=paid&utm_campaign=...&utm_content=...); regras_de_corte e regras_de_escala pela métrica que decide, sem prometer número; verba só se o briefing informou (senão null).
- Prova, número, prazo, preço, desconto ou urgência só se estiverem no briefing ou na oferta.`,
    }],
    raciocinio,
    esquemaJson: ESQUEMA_PACOTE,
    referencia: { tipo: REF_CRIATIVO, id: c.id },
    criadoPor: chamador.userId,
  });
  let custo = s.custoUsd;
  let saldo: number | null = s.saldoUsd;
  const normalizado = normalizarPacoteCopy(s.json, CTAS_META);
  let pacote = normalizado.pacote;
  const avisos = [...normalizado.avisos];
  // Campos da Meta vêm do código, não da IA.
  if (ctx.objetivo) pacote.gestor = { ...pacote.gestor, objetivo_meta: ctx.objetivo.objetivo_meta, evento_otimizacao: ctx.objetivo.evento_otimizacao };
  if (verba == null) pacote.gestor = { ...pacote.gestor, verba: null };

  const lista = textosDoPacote(pacote);
  const cobranca = { clientId: c.client_id, referencia: { tipo: REF_CRIATIVO, id: c.id }, criadoPor: chamador.userId };
  const contexto = { oferta: ctx.oferta ?? ctx.briefing?.oferta ?? "não informada", destino: ctx.briefing?.destino ?? "não informado", provas_disponiveis: ctx.briefing?.provas ?? [] };
  const oQue = "texto de anúncio: texto principal, título, descrição ou gancho";
  const conf = await conferirPoliticaComJev(lista.map((t) => ({ campo: t.campo, texto: t.texto })), contexto, cobranca, oQue);
  custo += conf.custo;
  let jevErro = conf.jev_erro;
  const trocas = new Map<string, string>();
  const remover = new Set<string>();
  const alertados = lista.filter((_, i) => conf.notas[i]?.alerta_politica);
  if (alertados.length) {
    const chave = (t: { campo: string; indice: number }) => `${t.campo}:${t.indice}`;
    let reescritos: { chave: string; texto: string }[] = [];
    if (restanteMs(chamador) > TEMPO_DE_UMA_RODADA_MS / 2) {
      try {
        const re = await chamarTexto({
          timeoutMs: TIMEOUT_TEXTO_ADS_MS,
          clientId: c.client_id,
          tarefa: TAREFA,
          agente: AGENTE,
          modeloId: modelo.id,
          sistema: sistemaDoEstrategista("copy", ctx.objetivo) + (baseAds.bloco ? `\n\n${baseAds.bloco}` : ""),
          metodo: await metodoDoEstrategista(clienteServico(), "ajustar"),
          mensagens: [{
            papel: "usuario",
            conteudo: `BRIEFING: ${JSON.stringify(resumoDoBriefing(ctx.briefing))}
TEXTOS COM ALERTA DE POLÍTICA DA META: ${JSON.stringify(alertados.map((t) => ({ chave: chave(t), campo: t.campo, texto: t.texto, limite: t.campo === "titulo" ? 40 : t.campo === "descricao" ? 30 : null })))}

Reescreva cada texto mantendo a força de venda e tirando o risco (sem atributo pessoal, promessa de resultado, antes e depois, sensacionalismo, urgência falsa ou prova fora do briefing), respeitando o limite de caracteres. Devolva com a mesma chave.`,
          }],
          raciocinio,
          esquemaJson: ESQUEMA_TEXTOS_REESCRITOS,
          referencia: { tipo: REF_CRIATIVO, id: c.id },
          criadoPor: chamador.userId,
        });
        custo += re.custoUsd;
        saldo = re.saldoUsd;
        const validas = new Set(alertados.map(chave));
        reescritos = ((((re.json as Record<string, unknown> | undefined)?.textos as unknown[] | undefined) ?? []) as Record<string, unknown>[])
          .map((x) => ({ chave: String(x.chave ?? ""), texto: texto(x.texto, LIMITES_TEXTO_PACOTE) }))
          .filter((x) => validas.has(x.chave) && x.texto);
      } catch (err) {
        console.error("[mesa-ads] reescrita do pacote falhou", { nome: err instanceof Error ? err.name : "desconhecido" });
      }
    }
    if (reescritos.length) {
      const segunda = await conferirPoliticaComJev(reescritos.map((x) => ({ campo: x.chave.split(":")[0], texto: x.texto })), contexto, cobranca, oQue);
      custo += segunda.custo;
      if (segunda.jev_erro) jevErro = segunda.jev_erro;
      reescritos.forEach((x, i) => {
        const nota = segunda.notas[i];
        if (nota && !nota.alerta_politica) trocas.set(x.chave, x.texto);
      });
    }
    for (const t of alertados) if (!trocas.has(chave(t))) remover.add(chave(t));
    pacote = aplicarConferenciaNoPacote(pacote, trocas, remover);
    if (remover.size) avisos.push(`${remover.size} texto(s) com risco de política saíram do pacote.`);
  }
  if (jevErro) avisos.push("O Jev não respondeu a toda a conferência de política: revise os textos antes de subir.");
  return {
    pacote,
    avisos,
    conferencia: { verificados: lista.length, reescritos: trocas.size, removidos: remover.size, jev_erro: jevErro, pendente: !!jevErro },
    custo,
    saldo,
    jev_erro: jevErro,
    usoId: s.usoId,
  };
}

/** Teto de caracteres de um texto reescrito do pacote. */
const LIMITES_TEXTO_PACOTE = 2200;

/**
 * copy_pacote { criativo_id? | plano_id?, refazer?, modelo_id?, raciocinio? }
 * -> { pacotes: [{ criativo_id, pacote, avisos, conferencia }], criativo (só com criativo_id), pendentes, falhas, custo_usd, saldo_usd, jev_erro }
 * Grava em ads_criativos.copy.pacote. Com plano_id, faz os criativos do plano
 * (a mesma copy em formatos diferentes compartilha o pacote) até o tempo
 * acabar e devolve os pendentes.
 */
async function copyPacote(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  let criativos: Criativo[];
  let plano: Plano | null = null;
  let unico: Criativo | null = null;
  if (corpo.criativo_id) {
    unico = await carregarCriativo(servico, corpo.criativo_id);
    await exigirAcessoAoCliente(chamador, unico.client_id);
    plano = unico.plano_id ? await carregarPlano(servico, unico.plano_id).catch((e) => (registrarFalha("mesa-ads: carregarPlano falhou", e), null)) : null;
    criativos = [unico];
  } else if (corpo.plano_id) {
    plano = await carregarPlano(servico, corpo.plano_id);
    await exigirAcessoAoCliente(chamador, plano.client_id);
    const { data, error } = await servico.from("ads_criativos").select("*").eq("plano_id", plano.id).eq("client_id", plano.client_id).order("criado_em").limit(200);
    if (error) throw new ErroHttp(503, "criativos_indisponiveis", "Não foi possível ler os criativos do plano.");
    criativos = ((data as Criativo[] | null) ?? []).map((c) => ({ ...c, copy: (c.copy ?? {}) as Record<string, unknown> }));
    if (corpo.refazer !== true) criativos = criativos.filter((c) => !c.copy.pacote);
    if (!criativos.length) return json({ pacotes: [], criativo: null, pendentes: [], falhas: [], custo_usd: 0, saldo_usd: null, jev_erro: null, aviso: "Todos os criativos deste plano já têm pacote. Use refazer para gerar de novo." });
  } else {
    throw new ErroHttp(400, "sem_alvo", "Informe criativo_id ou plano_id.");
  }
  const clientId = criativos[0].client_id;
  const ctx = await contextoDoPacote(servico, clientId, plano, marcaDoPedido(servico, clientId, corpo));
  const { modelo, raciocinio } = await resolverModelo(corpo.modelo_id, corpo.raciocinio, "estrategista");

  // A mesma copy em formatos diferentes (feed, stories...) divide o pacote.
  const grupos = new Map<string, Criativo[]>();
  for (const c of criativos) {
    const k = `${c.angulo_id ?? c.id}|${String(c.copy.texto_principal ?? c.id)}`;
    const g = grupos.get(k) ?? [];
    g.push(c);
    grupos.set(k, g);
  }
  const lista = [...grupos.values()];
  let custo = 0;
  let saldo: number | null = null;
  let jevErro: string | null = null;
  const pacotes: { criativo_id: string; pacote: PacoteCopy; avisos: string[]; conferencia: Record<string, unknown> }[] = [];
  const pendentes: string[] = [];
  const falhas: { criativo_id: string; erro: string }[] = [];
  let atualizado: unknown = null;
  let primeiroErro: unknown = null;

  await emParalelo(lista, 3, async (grupo, i) => {
    // O primeiro grupo sempre roda; os outros só se ainda cabe uma rodada no relógio.
    if (i > 0 && restanteMs(chamador) < TEMPO_DE_UMA_RODADA_MS) {
      pendentes.push(...grupo.map((c) => c.id));
      return;
    }
    const base = grupo[0];
    try {
      const g = await gerarPacoteDoCriativo(chamador, base, ctx, modelo, raciocinio);
      custo += g.custo;
      if (g.saldo != null) saldo = g.saldo;
      if (g.jev_erro) jevErro = g.jev_erro;
      const registro = { ...g.pacote, avisos: g.avisos, conferencia: g.conferencia, gerado_em: new Date().toISOString(), modelo_id: modelo.id };
      for (const c of grupo) {
        const { data, error } = await servico.from("ads_criativos").update({ copy: { ...c.copy, pacote: registro } }).eq("id", c.id).eq("client_id", c.client_id).select("*").single();
        if (error || !data) {
          falhas.push({ criativo_id: c.id, erro: "O pacote foi escrito, mas não foi salvo neste criativo." });
          continue;
        }
        if (unico && c.id === unico.id) atualizado = data;
        pacotes.push({ criativo_id: c.id, pacote: g.pacote, avisos: g.avisos, conferencia: g.conferencia });
      }
    } catch (err) {
      if (!primeiroErro) primeiroErro = err;
      const msg = err instanceof Error ? err.message : "falha";
      falhas.push(...grupo.map((c) => ({ criativo_id: c.id, erro: msg })));
    }
  });
  custo = arred6(custo);
  await somarCustoDoPlano(servico, plano?.id ?? null, clientId, custo);
  if (!pacotes.length && primeiroErro) throw primeiroErro;
  return json({
    pacotes, criativo: atualizado, pendentes, falhas, custo_usd: custo, saldo_usd: saldo, jev_erro: jevErro,
    // Contrato comum dos agentes (caminho): o criativo com o pacote de copy aberto no Estúdio Ads.
    caminho: pacotes.length ? caminhoDaMesaAds("Abrir o pacote da copy", clientId, { etapa: "estudio", plano: plano?.id ?? null, criativo: pacotes[0].criativo_id }) : null,
  });
}

// ------------------------------------------------------------ pacote para o gestor

/**
 * Tarefa do gestor de tráfego: projeto ativo do cliente (tarefa sempre tem
 * projeto) e o membro da equipe ligado ao cliente (team_client_assignments)
 * com o papel 'traffic' (user_roles). Criada com o JWT de quem chamou (RLS de
 * tasks). Sem projeto ou com erro: tarefa_id null e o motivo no aviso.
 */
async function criarTarefaDoGestor(servico: SupabaseClient, chamador: Chamador, clientId: string, titulo: string, descricao: string): Promise<{ tarefa_id: string | null; responsavel_id: string | null; aviso: string | null }> {
  const doChamador = clienteDoChamador(chamador.token);
  const { data: projetos } = await doChamador.from("projects").select("id, status, updated_at").eq("client_id", clientId).is("deleted_at", null).order("updated_at", { ascending: false }).limit(20);
  const fechados = ["done", "completed", "concluido", "concluded", "cancelled", "canceled", "cancelado", "archived", "arquivado"];
  const projeto = ((projetos as { id: string; status: string | null }[] | null) ?? []).find((p) => !fechados.includes(String(p.status ?? "").toLowerCase()));
  if (!projeto) {
    return { tarefa_id: null, responsavel_id: null, aviso: "Este cliente não tem projeto ativo, e toda tarefa precisa de um projeto: a tarefa não foi criada. O pacote está em Arquivos." };
  }
  const { data: ligados } = await servico.from("team_client_assignments").select("user_id").eq("client_id", clientId);
  const ids = [...new Set(((ligados as { user_id: string }[] | null) ?? []).map((x) => x.user_id))];
  let gestores: string[] = [];
  if (ids.length) {
    const { data: papeis } = await servico.from("user_roles").select("user_id").eq("role", "traffic").in("user_id", ids);
    gestores = [...new Set(((papeis as { user_id: string }[] | null) ?? []).map((x) => x.user_id))];
  }
  const responsavel = gestores.length === 1 ? gestores[0] : null;
  const { data: tarefa, error } = await doChamador
    .from("tasks")
    .insert({
      project_id: projeto.id,
      title: titulo.slice(0, 200),
      description: descricao.slice(0, 8000),
      status: "todo",
      kanban_status: "todo",
      priority: "medium",
      delivery_type: "traffic",
      workstream: "traffic",
      assigned_to: responsavel,
    })
    .select("id")
    .single();
  if (error || !tarefa) return { tarefa_id: null, responsavel_id: null, aviso: `A tarefa do gestor não foi criada: ${error?.message ?? "sem resposta do banco"}. O pacote está em Arquivos.` };
  const aviso = gestores.length === 0
    ? "Nenhum gestor de tráfego está ligado a este cliente: a tarefa ficou sem responsável."
    : gestores.length > 1
    ? "Mais de um gestor de tráfego está ligado a este cliente: a tarefa ficou sem responsável para a equipe escolher."
    : null;
  return { tarefa_id: (tarefa as { id: string }).id, responsavel_id: responsavel, aviso };
}

/**
 * pacote_enviar { client_id, plano_id?, criativo_ids?, criar_tarefa? }
 * -> { file_id, tarefa_id, markdown, responsavel_id, aviso, custo_usd: 0 }
 * Monta o pacote do gestor (Markdown, sem IA), grava em Arquivos (pasta
 * criativos, tipo "outro": a pasta não aceita "documento") e, com
 * criar_tarefa, abre a tarefa do gestor de tráfego.
 */
async function pacoteEnviar(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const clientId = String(corpo.client_id ?? "");
  await exigirAcessoAoCliente(chamador, clientId);
  const ids = [...new Set((Array.isArray(corpo.criativo_ids) ? corpo.criativo_ids : []).map(String).filter((x) => UUID.test(x)))];
  let plano: Plano | null = null;
  if (corpo.plano_id) {
    plano = await carregarPlano(servico, corpo.plano_id);
    if (plano.client_id !== clientId) throw new ErroHttp(403, "plano_de_outro_cliente", "Este plano é de outro cliente.");
  }
  if (!plano && !ids.length) throw new ErroHttp(400, "sem_criativos", "Informe o plano ou os criativos do pacote.");
  let q = servico.from("ads_criativos").select("*").eq("client_id", clientId);
  if (plano) q = q.eq("plano_id", plano.id);
  if (ids.length) q = q.in("id", ids);
  const { data, error } = await q.order("criado_em").limit(200);
  if (error) throw new ErroHttp(503, "criativos_indisponiveis", "Não foi possível ler os criativos.");
  const criativos = ((data as Criativo[] | null) ?? []).map((c) => ({ ...c, copy: (c.copy ?? {}) as Record<string, unknown> }));
  if (!criativos.length) throw new ErroHttp(404, "sem_criativos", "Nenhum criativo encontrado para o pacote.");
  if (!plano && criativos[0].plano_id) plano = await carregarPlano(servico, criativos[0].plano_id).catch((e) => (registrarFalha("mesa-ads: carregarPlano falhou", e), null));
  const ctx = await contextoDoPacote(servico, clientId, plano, marcaDoPedido(servico, clientId, corpo));

  const trabalhoIds = criativos.map((c) => c.trabalho_id).filter((x): x is string => !!x);
  const { data: trabalhos } = trabalhoIds.length
    ? await servico.from("estudio_trabalhos").select("id, status, direcao").eq("client_id", clientId).in("id", trabalhoIds)
    : { data: [] };
  const porTrabalho = new Map(((trabalhos as { id: string; status: string; direcao: Record<string, unknown> | null }[] | null) ?? []).map((t) => [t.id, t]));
  const itens: CriativoDoPacote[] = criativos.map((c) => {
    const t = c.trabalho_id ? porTrabalho.get(c.trabalho_id) : undefined;
    const entrega = (t?.direcao?.entrega_ads ?? null) as { file_ids?: string[] } | null;
    const arte = entrega?.file_ids?.length
      ? `Entregue em Arquivos > Criativos de anúncio (${entrega.file_ids.length} arquivo(s)).`
      : t ? `Ainda no Estúdio (${t.status}).` : "Sem arte no Estúdio.";
    const angulo = plano?.angulos.find((a) => a.id === c.angulo_id) ?? null;
    const p = c.copy.pacote as (PacoteCopy & Record<string, unknown>) | undefined;
    return {
      nome: c.nome ?? `Criativo ${c.formato}`,
      formato: c.formato,
      angulo: angulo?.nome ?? null,
      hipotese: angulo?.hipotese ?? null,
      arte,
      copy: { texto_principal: c.copy.texto_principal as string | null, titulo: c.copy.titulo as string | null, descricao: c.copy.descricao as string | null, cta_meta: c.copy.cta_meta as string | null },
      pacote: p && Array.isArray(p.titulos) ? p : null,
    };
  });
  const agora = new Date().toISOString();
  const verba = numeroOuNulo((ctx.briefing?.objetivo ?? {}).verba_diaria_brl);
  const destino = ctx.briefing?.destino as Record<string, unknown> | undefined;
  const markdown = markdownDoPacote({
    cliente: ctx.marca.nomeCliente,
    plano: plano?.nome ?? null,
    gerado_em: agora,
    objetivo: ctx.objetivo ? { nome: ctx.objetivo.nome, objetivo_meta: ctx.objetivo.objetivo_meta, evento_otimizacao: ctx.objetivo.evento_otimizacao, metrica_que_decide: ctx.objetivo.metrica_que_decide } : null,
    oferta: ctx.oferta ? { nome: ctx.oferta.nome, promessa: ctx.oferta.promessa } : null,
    destino: destino ? [destino.tipo, destino.url].filter(Boolean).join(": ") || null : null,
    verba_diaria_brl: verba,
    criativos: itens,
  });

  const doChamador = clienteDoChamador(chamador.token);
  const fileId = crypto.randomUUID();
  const nome = `Pacote do gestor ${plano?.nome ?? "de criativos"} ${hojeSaoPaulo()}`.slice(0, 150);
  const caminho = `${clientId}/${fileId}/v1/${slugArquivo(nome)}.md`;
  const bytes = new TextEncoder().encode(markdown);
  const { error: erroUpload } = await doChamador.storage.from("files").upload(caminho, new Blob([bytes], { type: "text/markdown" }), { contentType: "text/markdown; charset=utf-8", upsert: false });
  if (erroUpload) throw new ErroHttp(503, "envio_de_arquivo_falhou", "Não foi possível enviar o pacote para Arquivos. Tente de novo.", { detalhe: erroUpload.message, markdown });
  const { data: registro, error: erroRegistro } = await doChamador.rpc("create_file_record", {
    p_file: {
      id: fileId,
      client_id: clientId,
      file_name: `${nome}.md`,
      file_url: `files://${caminho}`,
      file_type: "outro",
      mime_type: "text/markdown",
      extension: "md",
      storage_bucket: "files",
      storage_path: caminho,
      size_bytes: bytes.byteLength,
      sha256: await sha256Hex(bytes),
      folder: "criativos",
      project_id: null,
      status: "ready",
      version: 1,
      description: `Pacote do gestor de tráfego da Mesa Ads: ${criativos.length} criativo(s)${plano ? ` do plano ${plano.nome}` : ""}.`.slice(0, 1000),
      idempotency_key: `mesa-ads:pacote:${fileId}`,
    },
  });
  if (erroRegistro || !registro) {
    await doChamador.storage.from("files").remove([caminho]).catch(() => {});
    throw new ErroHttp(503, "registro_de_arquivo_falhou", "O pacote subiu, mas o registro em Arquivos falhou. Tente de novo.", { detalhe: erroRegistro?.message ?? null, markdown });
  }
  const avisos: string[] = [];
  const semPacote = itens.filter((x) => !x.pacote).length;
  if (semPacote) avisos.push(`${semPacote} criativo(s) foram só com a copy principal: gere o pacote de copy para ter as variações.`);
  let tarefa: { tarefa_id: string | null; responsavel_id: string | null; aviso: string | null } = { tarefa_id: null, responsavel_id: null, aviso: null };
  if (corpo.criar_tarefa === true) {
    tarefa = await criarTarefaDoGestor(
      servico,
      chamador,
      clientId,
      `Subir criativos da Mesa Ads${plano ? `: ${plano.nome}` : ""}`,
      `Pacote do gestor em Arquivos > Criativos de anúncio: "${nome}.md".\n\n${criativos.length} criativo(s). Conferir artes, textos, CTA, UTM e regras de corte e escala antes de subir.${ctx.objetivo ? `\nObjetivo na Meta: ${ctx.objetivo.objetivo_meta} (otimizar para ${ctx.objetivo.evento_otimizacao}).` : ""}`,
    );
    if (tarefa.aviso) avisos.push(tarefa.aviso);
  }
  return json({
    file_id: (registro as { id: string }).id,
    tarefa_id: tarefa.tarefa_id,
    markdown,
    responsavel_id: tarefa.responsavel_id,
    aviso: avisos.length ? avisos.join(" ") : null,
    custo_usd: 0,
  });
}

// ------------------------------------------------------------ v5 (pedido do dono em 26/09/2026)
// Vínculo automático anúncio x criativo, agente sênior de tráfego e o pacote
// do agente externo (docs/mesa-ads/v5/CONTRATO-V5.md; SQL em docs/mesa-ads/v5).

/** Conversa do agente sênior (agente_conversas.referencia_tipo sem check; referencia_id = client_id). */
const REF_CONTA = "ads_conta";
const MAX_ADS_NO_VINCULO = 150;
const MAX_CRIATIVOS_NO_VINCULO = 80;
/** Impressões digitais novas por chamada (o resto fica no cache para a próxima). */
const MAX_IMPRESSOES_POR_CHAMADA = 90;
const TEMPO_DAS_IMPRESSOES_MS = 90_000;
/** Confiança mínima da escolha do Jev (Choice) para ligar sozinho ou recusar com "nenhum". */
const CONFIANCA_DO_JEV_NO_VINCULO = 0.6;
const MAX_INCERTOS_NO_JEV = 20;
const HISTORICO_DO_AGENTE_SENIOR = 10;

type CriativoDoVinculo = {
  id: string;
  nome: string | null;
  copy: Record<string, unknown> | null;
  criado_em: string | null;
  ad_id: string | null;
  plano_id: string | null;
  angulo_id: string | null;
  trabalho_id: string | null;
  formato: string | null;
  status: string | null;
};

/** Arte principal de um trabalho do Estúdio: a entregue (bucket files) ou a versão mais recente da primeira lâmina (bucket mesa). */
function arteDoTrabalho(t: { cards?: unknown; direcao?: unknown } | null | undefined): { bucket: string; caminho: string } | null {
  if (!t) return null;
  const direcao = (t.direcao && typeof t.direcao === "object" ? t.direcao : {}) as Record<string, unknown>;
  const entrega = (direcao.entrega_ads && typeof direcao.entrega_ads === "object" ? direcao.entrega_ads : {}) as Record<string, unknown>;
  const entregues = (Array.isArray(entrega.arquivos) ? entrega.arquivos : []) as Record<string, unknown>[];
  const primeiraEntregue = entregues.filter((a) => typeof a?.storage_path === "string" && a.storage_path).sort((a, b) => Number(a.ordem ?? 1) - Number(b.ordem ?? 1))[0];
  if (primeiraEntregue) return { bucket: "files", caminho: String(primeiraEntregue.storage_path) };
  const cards = (Array.isArray(t.cards) ? t.cards : []) as Record<string, unknown>[];
  const validos = cards.filter((c) => typeof c?.storage_path === "string" && c.storage_path);
  if (!validos.length) return null;
  const menorOrdem = Math.min(...validos.map((c) => Number(c.ordem ?? 1)));
  const daCapa = validos.filter((c) => Number(c.ordem ?? 1) === menorOrdem).sort((a, b) => Number(b.versao ?? 0) - Number(a.versao ?? 0))[0];
  return { bucket: "mesa", caminho: String(daCapa.storage_path) };
}

/** Pares recusados (pela equipe ou pelo Jev com "nenhum") e peças já julgadas pelo Jev sem certeza. Sem a tabela (SQL v5), vazio. */
async function lerDecisoesDeVinculo(servico: SupabaseClient, clientId: string): Promise<{ recusados: Set<string>; julgadas: Set<string>; disponivel: boolean }> {
  const { data, error } = await servico.from("ads_vinculos").select("criativo_id, ad_id, estado").eq("client_id", clientId).in("estado", ["recusado", "jev_incerto"]).limit(3000);
  if (error) return { recusados: new Set(), julgadas: new Set(), disponivel: false };
  const recusados = new Set<string>();
  const julgadas = new Set<string>();
  for (const l of (data as { criativo_id: string | null; ad_id: string; estado: string }[] | null) ?? []) {
    if (l.estado === "recusado" && l.criativo_id) recusados.add(`${l.criativo_id}|${l.ad_id}`);
    if (l.estado === "jev_incerto") julgadas.add(l.ad_id);
  }
  return { recusados, julgadas, disponivel: true };
}

/** Registro da decisão (histórico e memória do "não é este"). Sem a tabela, só não grava. */
async function gravarDecisoesDeVinculo(servico: SupabaseClient, linhas: Record<string, unknown>[]): Promise<boolean> {
  if (!linhas.length) return true;
  const { error } = await servico.from("ads_vinculos").insert(linhas);
  if (error) console.error("[mesa-ads] vinculo nao registrado", { code: error.code });
  return !error;
}

async function impressoesEmCache(servico: SupabaseClient, clientId: string, chaves: string[]): Promise<Map<string, string>> {
  const mapa = new Map<string, string>();
  for (let i = 0; i < chaves.length; i += 50) {
    const { data, error } = await servico.from("ads_impressoes").select("chave, impressao").eq("client_id", clientId).in("chave", chaves.slice(i, i + 50));
    if (error) return mapa;
    for (const l of (data as { chave: string; impressao: string }[] | null) ?? []) mapa.set(l.chave, l.impressao);
  }
  return mapa;
}

async function impressaoDeUrl(url: string | null, orcamento: OrcamentoDasImpressoes): Promise<string | null | typeof PENDENTE> {
  if (!url) return null;
  const b = await buscarSeguro(url, { maxBytes: 6 * 1024 * 1024, aceitar: "image/png,image/jpeg;q=0.9,image/*;q=0.5", timeoutMs: 10_000 });
  return b ? await impressaoNoOrcamento(b.bytes, orcamento) : null;
}

async function impressaoDoStorage(servico: SupabaseClient, bucket: string, caminho: string, orcamento: OrcamentoDasImpressoes): Promise<string | null | typeof PENDENTE> {
  const { data, error } = await servico.storage.from(bucket).download(caminho);
  if (error || !data) return null;
  const bytes = new Uint8Array(await data.arrayBuffer());
  return bytes.byteLength > MAX_BYTES_IMAGEM ? null : await impressaoNoOrcamento(bytes, orcamento);
}

type ItemDoVinculo = {
  peca: string;
  estado: "ligado" | "automatico" | "incerto" | "sem_par";
  origem: "ja_ligado" | "automatico" | "jev" | "confirmar" | "sem_par";
  confianca: number;
  sinais: { tipo: string; detalhe: string }[];
  anuncio: { ad_id: string; ad_ids: string[]; nome: string | null; titulo: string | null; corpo: string | null; imagem_url: string | null; status: string | null; campanha: string | null; gasto_90d: number; primeiro_dia: string | null };
  criativo: { id: string; nome: string | null; plano: string | null; angulo: string | null; formato: string | null; criado_em: string | null } | null;
  candidatos: { criativo_id: string; nome: string | null; confianca: number; sinais: string[] }[];
};

/**
 * Casa os anúncios da conta com os criativos da Mesa Ads (vinculo.ts) e liga
 * sozinho o que tem confiança alta. Com `jev`, os incertos vão ao Jev
 * (Choice com "nenhum", uma chamada para todos); o que o Jev não decidir com
 * confiança fica para a equipe confirmar. Sem laço: uma rodada por chamada.
 */
async function vinculosAutomaticos(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const clientId = String(corpo.client_id ?? "");
  await exigirAcessoAoCliente(chamador, clientId);
  const usarJev = corpo.jev !== false;
  const hoje = hojeSaoPaulo();
  const desde = somarDias(hoje, -90);
  const [anuncios, diarias, criativosQ, planosQ, campanhasQ, decisoes, refsQ] = await Promise.all([
    lerAnunciosDoCliente(servico, clientId, true),
    lerDiarias(servico, clientId, { desde }),
    servico.from("ads_criativos").select("id, nome, copy, criado_em, ad_id, plano_id, angulo_id, trabalho_id, formato, status").eq("client_id", clientId).order("criado_em", { ascending: false }).limit(300),
    servico.from("ads_planos").select("id, nome, angulos").eq("client_id", clientId).limit(100),
    servico.from("ads_campaigns_leitura").select("campaign_id, name").eq("client_id", clientId).limit(300),
    lerDecisoesDeVinculo(servico, clientId),
    servico.from("ads_referencias").select("ad_id, storage_path").eq("client_id", clientId).not("ad_id", "is", null),
  ]);
  if (criativosQ.error) throw new ErroHttp(503, "criativos_indisponiveis", "Não foi possível ler os criativos da Mesa Ads.");
  const todosCriativos = (criativosQ.data as CriativoDoVinculo[] | null) ?? [];
  const planos = (planosQ.data as { id: string; nome: string; angulos: { id: string; nome: string }[] | null }[] | null) ?? [];
  const nomeCampanha = new Map(((campanhasQ.data as { campaign_id: string; name: string | null }[] | null) ?? []).map((c) => [c.campaign_id, c.name]));
  const refPorAd = new Map(((refsQ.data as { ad_id: string; storage_path: string | null }[] | null) ?? []).map((r) => [r.ad_id, r.storage_path]));

  // Anúncios: com entrega nos últimos 90 dias ou ativos, os de maior gasto primeiro.
  const porAd = porAnuncio(diarias);
  const brutos = anuncios
    .map((a) => {
      const linhas = porAd.get(a.ad_id) ?? [];
      const gasto = linhas.reduce((s, l) => s + (Number(l.spend) || 0), 0);
      const dias = linhas.map((l) => String(l.day).slice(0, 10)).sort();
      return { a, gasto: Math.round(gasto * 100) / 100, primeiro: dias[0] ?? null };
    })
    .filter((x) => x.gasto > 0 || x.a.effective_status === "ACTIVE")
    .sort((x, y) => y.gasto - x.gasto)
    .slice(0, MAX_ADS_NO_VINCULO);
  const adsParaVinculo: AnuncioParaVinculo[] = brutos.map(({ a, gasto, primeiro }) => {
    const copy = extrairCopyDoRaw(a.raw, a);
    return {
      ad_id: a.ad_id,
      nome: a.ad_name,
      titulo: copy.titulo,
      corpo: copy.corpo,
      destino: copy.destino,
      campanha: a.campaign_id ? nomeCampanha.get(a.campaign_id) ?? null : null,
      primeiro_dia: primeiro,
      gasto,
      status: a.effective_status,
      peca: chaveDaPeca(a.raw, a),
      impressao: null,
      imagem_url: copy.imagem_url || copy.miniatura_url,
    };
  });

  const criativos = todosCriativos.filter((c) => c.status !== "encerrado").slice(0, MAX_CRIATIVOS_NO_VINCULO);
  const planoDe = new Map(planos.map((p) => [p.id, p]));
  const trabalhoIds = criativos.filter((c) => !c.ad_id && c.trabalho_id).map((c) => c.trabalho_id as string);
  const trabalhosQ = trabalhoIds.length
    ? await servico.from("estudio_trabalhos").select("id, cards, direcao").eq("client_id", clientId).in("id", trabalhoIds)
    : { data: [] as unknown[] };
  const arteDe = new Map(((trabalhosQ.data as { id: string; cards: unknown; direcao: unknown }[] | null) ?? []).map((t) => [t.id, arteDoTrabalho(t)]));
  const criativosParaVinculo: CriativoParaVinculo[] = criativos.map((c) => {
    const p = c.plano_id ? planoDe.get(c.plano_id) : null;
    const angulo = p && Array.isArray(p.angulos) ? p.angulos.find((x) => x && x.id === c.angulo_id) : null;
    const { textos, titulos } = textosDoCriativo(c.copy);
    return {
      id: c.id,
      nome: c.nome,
      textos,
      titulos,
      criado_em: c.criado_em,
      plano: p?.nome ?? null,
      angulo: angulo?.nome ?? null,
      ad_id: c.ad_id,
      impressao: null,
      nome_do_anuncio: c.nome ? slugDoVinculo(c.nome).slice(0, 60) : null,
    };
  });

  // Impressões digitais: só de quem ainda pode casar (anúncio sem criativo, criativo sem anúncio), com cache.
  const ligadosPorAd = new Set(criativos.filter((c) => c.ad_id).map((c) => c.ad_id as string));
  const adsSoltos = adsParaVinculo.filter((a) => !ligadosPorAd.has(a.ad_id));
  const criativosLivres = criativosParaVinculo.filter((c) => !c.ad_id);
  const chaveDoAd = (a: AnuncioParaVinculo) => `peca:${a.peca ?? `ad:${a.ad_id}`}`;
  const chaveDaArte = (c: CriativoParaVinculo) => {
    const t = criativos.find((x) => x.id === c.id)?.trabalho_id;
    const arte = t ? arteDe.get(t) : null;
    return arte ? `arte:${arte.bucket}/${arte.caminho}` : null;
  };
  let cacheDisponivel = true;
  const cache = await impressoesEmCache(servico, clientId, [
    ...adsSoltos.map(chaveDoAd),
    ...criativosLivres.map(chaveDaArte).filter((x): x is string => !!x),
  ]).catch(() => {
    cacheDisponivel = false;
    return new Map<string, string>();
  });
  // CPU: abrir imagem é o que pesa (limite de 2 s por chamada); o que passar do orçamento fica pendente.
  const orcamento = novoOrcamentoDasImpressoes();
  const tarefas: { chave: string; rodar: () => Promise<string | null | typeof PENDENTE>; aplicar: (h: string) => void }[] = [];
  const pedidas = new Set<string>();
  for (const c of criativosLivres) {
    const k = chaveDaArte(c);
    if (!k) continue;
    const emCache = cache.get(k);
    if (emCache) c.impressao = emCache;
    else if (!pedidas.has(k)) {
      pedidas.add(k);
      const [bucket, ...resto] = k.slice(5).split("/");
      const alvos = criativosLivres.filter((x) => chaveDaArte(x) === k);
      tarefas.push({ chave: k, rodar: () => impressaoDoStorage(servico, bucket, resto.join("/"), orcamento), aplicar: (h) => alvos.forEach((x) => (x.impressao = h)) });
    }
  }
  for (const a of adsSoltos) {
    const k = chaveDoAd(a);
    const emCache = cache.get(k);
    if (emCache) a.impressao = emCache;
    else if (!pedidas.has(k)) {
      pedidas.add(k);
      const alvos = adsSoltos.filter((x) => chaveDoAd(x) === k);
      const guardada = refPorAd.get(a.ad_id);
      tarefas.push({
        chave: k,
        rodar: () => (guardada && guardada.startsWith(`${clientId}/`) ? impressaoDoStorage(servico, "mesa", guardada, orcamento) : impressaoDeUrl(a.imagem_url, orcamento)),
        aplicar: (h) => alvos.forEach((x) => (x.impressao = h)),
      });
    }
  }
  const inicioDasImpressoes = Date.now();
  const novas: { client_id: string; chave: string; impressao: string }[] = [];
  let impressoesPendentes = Math.max(0, tarefas.length - MAX_IMPRESSOES_POR_CHAMADA);
  await emParalelo(tarefas.slice(0, MAX_IMPRESSOES_POR_CHAMADA), 6, async (t) => {
    if (Date.now() - inicioDasImpressoes > TEMPO_DAS_IMPRESSOES_MS || restanteMs(chamador) < 120_000 || orcamento.gastoMs >= orcamento.limiteMs) {
      impressoesPendentes++;
      return;
    }
    const h = await t.rodar().catch((e) => (registrarFalha("mesa-ads: tarefa de impressão falhou", e), null));
    if (h === PENDENTE) {
      impressoesPendentes++;
      return;
    }
    if (h) {
      t.aplicar(h);
      novas.push({ client_id: clientId, chave: t.chave, impressao: h });
    }
  });
  if (novas.length && cacheDisponivel) {
    const { error } = await servico.from("ads_impressoes").upsert(novas, { onConflict: "client_id,chave" });
    if (error) console.error("[mesa-ads] impressoes nao guardadas", { code: error.code });
  }

  let decididos = decidirVinculos(adsParaVinculo, criativosParaVinculo, { recusados: decisoes.recusados });
  const registros: Record<string, unknown>[] = [];
  const origemDe = new Map<string, ItemDoVinculo["origem"]>();

  // Liga sozinho o que tem confiança alta (ads_criativos.ad_id = o anúncio de maior gasto da peça).
  const ligarNoBanco = async (criativoId: string, adId: string) => {
    const { data, error } = await servico.from("ads_criativos").update({ ad_id: adId }).eq("id", criativoId).eq("client_id", clientId).is("ad_id", null).select("id").maybeSingle();
    return !error && !!data;
  };
  for (const d of decididos) {
    if (d.estado !== "automatico" || !d.criativo_id) continue;
    if (await ligarNoBanco(d.criativo_id, d.ad_principal)) {
      origemDe.set(d.peca, "automatico");
      registros.push({ client_id: clientId, criativo_id: d.criativo_id, ad_id: d.ad_principal, estado: "ligado", origem: "automatico", confianca: d.confianca, sinais: d.sinais, criado_por: chamador.userId });
    } else d.estado = "incerto";
  }

  // Incertos: o Jev escolhe entre os candidatos ou "nenhum" (uma chamada só).
  let custo = 0;
  let jevErro: string | null = null;
  const incertos = decididos.filter((d) => d.estado === "incerto" && d.candidatos.length && !decisoes.julgadas.has(d.ad_principal)).slice(0, MAX_INCERTOS_NO_JEV);
  if (usarJev && incertos.length) {
    const adPorId = new Map(adsParaVinculo.map((a) => [a.ad_id, a]));
    const crPorId = new Map(criativosParaVinculo.map((c) => [c.id, c]));
    const casos = incertos.map((d) => {
      const a = adPorId.get(d.ad_principal)!;
      const candidatos: Record<string, unknown> = {};
      d.candidatos.forEach((p, k) => {
        const c = crPorId.get(p.criativo_id);
        candidatos[`c${k + 1}`] = { nome: c?.nome ?? null, plano: c?.plano ?? null, angulo: c?.angulo ?? null, criado_em: c?.criado_em?.slice(0, 10) ?? null, titulos: c?.titulos.slice(0, 3) ?? [], textos: (c?.textos ?? []).slice(0, 2).map((x) => x.slice(0, 300)), sinais_do_codigo: p.sinais.map((s) => s.detalhe) };
      });
      return { anuncio: { nome: a.nome, titulo: a.titulo, texto: (a.corpo ?? "").slice(0, 400), campanha: a.campanha, primeiro_dia: a.primeiro_dia }, candidatos };
    });
    const questions: Record<string, PerguntaJev> = {};
    casos.forEach((c, i) => {
      const criteria: Record<string, string> = {};
      for (const k of Object.keys(c.candidatos)) criteria[k] = `O anúncio foi feito a partir do criativo \`casos[${i}].candidatos.${k}\`.`;
      criteria.nenhum = "Nenhum destes criativos: o anúncio foi feito fora da Mesa Ads ou a partir de outra peça.";
      questions[`caso_${i}`] = {
        type: "choice",
        instructions: `O anúncio \`casos[${i}].anuncio\` da conta da Meta foi feito a partir de qual criativo da Mesa Ads em \`casos[${i}].candidatos\`? Compare o texto, o título, o nome, a campanha e as datas. Mesmo nicho ou mesmo assunto sozinhos não bastam: precisa ser a mesma peça (mesma ideia com o mesmo texto ou título, ou o nome do anúncio igual ao do criativo).`,
        criteria,
      };
    });
    try {
      const r = await jevPerguntar({ state: { casos }, questions });
      const cobrado = await cobrarJev(r, { clientId, tarefa: TAREFA, referencia: { tipo: REF_CLIENTE, id: clientId }, criadoPor: chamador.userId });
      custo += cobrado?.custoUsd ?? 0;
      const ocupados = new Set(decididos.filter((d) => d.estado === "ligado" || d.estado === "automatico").map((d) => d.criativo_id));
      for (let i = 0; i < incertos.length; i++) {
        const d = incertos[i];
        const resp = r.answers[`caso_${i}`];
        const confiante = typeof resp?.confidence === "number" && resp.confidence >= CONFIANCA_DO_JEV_NO_VINCULO;
        if (resp?.choice === "nenhum" && confiante) {
          for (const p of d.candidatos) registros.push({ client_id: clientId, criativo_id: p.criativo_id, ad_id: d.ad_principal, estado: "recusado", origem: "jev", confianca: resp.confidence, sinais: p.sinais, criado_por: chamador.userId });
          d.estado = "sem_par";
          d.criativo_id = null;
          origemDe.set(d.peca, "sem_par");
          continue;
        }
        const k = resp?.choice ? Number(String(resp.choice).slice(1)) - 1 : -1;
        const escolhido = k >= 0 ? d.candidatos[k] : null;
        if (escolhido && confiante && !ocupados.has(escolhido.criativo_id) && (await ligarNoBanco(escolhido.criativo_id, d.ad_principal))) {
          ocupados.add(escolhido.criativo_id);
          d.estado = "automatico";
          d.criativo_id = escolhido.criativo_id;
          d.confianca = escolhido.confianca;
          d.sinais = escolhido.sinais;
          origemDe.set(d.peca, "jev");
          registros.push({ client_id: clientId, criativo_id: escolhido.criativo_id, ad_id: d.ad_principal, estado: "ligado", origem: "jev", confianca: resp?.confidence ?? null, sinais: escolhido.sinais, criado_por: chamador.userId });
        } else {
          // Sem certeza: fica para a equipe; o Jev não é perguntado de novo sobre esta peça.
          registros.push({ client_id: clientId, criativo_id: null, ad_id: d.ad_principal, estado: "jev_incerto", origem: "jev", confianca: resp?.confidence ?? null, sinais: [], criado_por: chamador.userId });
        }
      }
    } catch (err) {
      jevErro = err instanceof JevErro ? err.codigo : "jev_falhou";
      console.error("[mesa-ads] jev do vinculo falhou", { codigo: jevErro });
    }
  }
  const registrado = await gravarDecisoesDeVinculo(servico, registros);

  const adPorId = new Map(adsParaVinculo.map((a) => [a.ad_id, a]));
  const crPorId = new Map(criativos.map((c) => [c.id, c]));
  const infoDoCriativo = (id: string | null) => {
    const c = id ? crPorId.get(id) : null;
    if (!c) return null;
    const cv = criativosParaVinculo.find((x) => x.id === c.id);
    return { id: c.id, nome: c.nome, plano: cv?.plano ?? null, angulo: cv?.angulo ?? null, formato: c.formato, criado_em: c.criado_em };
  };
  const itens: ItemDoVinculo[] = decididos.map((d: VinculoDecidido) => {
    const a = adPorId.get(d.ad_principal)!;
    const origem: ItemDoVinculo["origem"] = origemDe.get(d.peca) ?? (d.estado === "ligado" ? "ja_ligado" : d.estado === "incerto" ? "confirmar" : d.estado === "automatico" ? "automatico" : "sem_par");
    return {
      peca: d.peca,
      estado: d.estado,
      origem,
      confianca: d.confianca,
      sinais: d.sinais.map((s) => ({ tipo: s.tipo, detalhe: s.detalhe })),
      anuncio: {
        ad_id: a.ad_id,
        ad_ids: d.ad_ids,
        nome: a.nome,
        titulo: a.titulo,
        corpo: a.corpo ? a.corpo.slice(0, 300) : null,
        imagem_url: a.imagem_url,
        status: a.status,
        campanha: a.campanha,
        gasto_90d: d.ad_ids.reduce((s, id) => s + (adPorId.get(id)?.gasto ?? 0), 0),
        primeiro_dia: a.primeiro_dia,
      },
      criativo: d.estado === "sem_par" ? null : infoDoCriativo(d.criativo_id),
      candidatos: d.estado === "ligado" || d.estado === "automatico" ? [] : d.candidatos.map((p) => ({ criativo_id: p.criativo_id, nome: crPorId.get(p.criativo_id)?.nome ?? null, confianca: p.confianca, sinais: p.sinais.map((s) => s.detalhe) })),
    };
  });
  const conta = (o: ItemDoVinculo["origem"]) => itens.filter((i) => i.origem === o).length;
  return json({
    itens,
    resumo: { ja_ligados: conta("ja_ligado"), automaticos: conta("automatico"), pelo_jev: conta("jev"), confirmar: conta("confirmar"), sem_par: conta("sem_par"), criativos_livres: criativosLivres.length - itens.filter((i) => i.origem === "automatico" || i.origem === "jev").length },
    impressoes: { novas: novas.length, pendentes: impressoesPendentes },
    historico_disponivel: decisoes.disponivel && registrado,
    jev_erro: jevErro,
    custo_usd: arred6(custo),
  });
}

/** Criativo e anúncio do mesmo cliente (o anúncio precisa existir na conta coletada). */
async function conferirParDoVinculo(servico: SupabaseClient, clientId: string, criativoId: unknown, adId: unknown) {
  const cid = String(criativoId ?? "");
  const aid = String(adId ?? "").trim();
  if (!UUID.test(cid)) throw new ErroHttp(400, "criativo_id_invalido", "criativo_id precisa ser um UUID.");
  if (!/^[0-9]{3,30}$/.test(aid)) throw new ErroHttp(400, "ad_id_invalido", "ad_id precisa ser o número do anúncio da Meta.");
  const [cq, aq] = await Promise.all([
    servico.from("ads_criativos").select("id, ad_id").eq("id", cid).eq("client_id", clientId).maybeSingle(),
    servico.from("ads_creatives").select("ad_id").eq("client_id", clientId).eq("ad_id", aid).limit(1),
  ]);
  if (cq.error || !cq.data) throw new ErroHttp(404, "criativo_inexistente", "Criativo não encontrado neste cliente.");
  if (!((aq.data as unknown[] | null) ?? []).length) throw new ErroHttp(404, "anuncio_inexistente", "Anúncio não encontrado na conta deste cliente.");
  return { criativoId: cid, adId: aid, atual: (cq.data as { ad_id: string | null }).ad_id };
}

/** vinculo_confirmar { client_id, criativo_id, ad_id } -> { criativo_id, ad_id, custo_usd: 0 }: a equipe confirma o par incerto. */
async function vinculoConfirmar(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const clientId = String(corpo.client_id ?? "");
  await exigirAcessoAoCliente(chamador, clientId);
  const par = await conferirParDoVinculo(servico, clientId, corpo.criativo_id, corpo.ad_id);
  const { data: outro } = await servico.from("ads_criativos").select("id, nome").eq("client_id", clientId).eq("ad_id", par.adId).neq("id", par.criativoId).limit(1);
  if (((outro as unknown[] | null) ?? []).length) throw new ErroHttp(409, "anuncio_ja_ligado", "Este anúncio já está ligado a outro criativo. Desfaça aquele vínculo antes.");
  const { error } = await servico.from("ads_criativos").update({ ad_id: par.adId }).eq("id", par.criativoId).eq("client_id", clientId);
  if (error) throw new ErroHttp(503, "vinculo_nao_salvo", "Não foi possível ligar o anúncio ao criativo.");
  await gravarDecisoesDeVinculo(servico, [{ client_id: clientId, criativo_id: par.criativoId, ad_id: par.adId, estado: "ligado", origem: "equipe", confianca: 1, sinais: [], criado_por: chamador.userId }]);
  return json({ criativo_id: par.criativoId, ad_id: par.adId, custo_usd: 0 });
}

/**
 * vinculo_desfazer { client_id, criativo_id, ad_id, recusar? } -> { criativo_id, ad_id, recusado, custo_usd: 0 }
 * Tira o vínculo (se for este) e, com recusar, grava que o par não é este para não voltar como sugestão.
 */
async function vinculoDesfazer(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const clientId = String(corpo.client_id ?? "");
  await exigirAcessoAoCliente(chamador, clientId);
  const par = await conferirParDoVinculo(servico, clientId, corpo.criativo_id, corpo.ad_id);
  if (par.atual === par.adId) {
    const { error } = await servico.from("ads_criativos").update({ ad_id: null }).eq("id", par.criativoId).eq("client_id", clientId).eq("ad_id", par.adId);
    if (error) throw new ErroHttp(503, "vinculo_nao_desfeito", "Não foi possível desfazer o vínculo.");
  }
  const recusar = corpo.recusar !== false;
  const gravado = recusar
    ? await gravarDecisoesDeVinculo(servico, [{ client_id: clientId, criativo_id: par.criativoId, ad_id: par.adId, estado: "recusado", origem: "equipe", confianca: 1, sinais: [], criado_por: chamador.userId }])
    : true;
  return json({
    criativo_id: par.criativoId,
    ad_id: par.adId,
    recusado: recusar && gravado,
    aviso: recusar && !gravado ? "O vínculo saiu, mas a recusa não ficou guardada (tabela ads_vinculos ainda não aplicada): o par pode voltar como sugestão." : null,
    custo_usd: 0,
  });
}

// ---- agente sênior de tráfego

/** Sistema do agente sênior: a base da Mesa Ads inteira e os blocos de conta e estratégia dos especialistas, com teto. */
function sistemaDoAgenteSenior(objetivo?: unknown): string {
  // Frente W (25/09): a lista de blocos (ESTRATEGIA_SENIOR_DE_CONTA, conta,
  // teste, corte e escala, ganchos, erros, orçamento, Natália, checklist do
  // objetivo e agora a Meta na prática e o portfólio de estáticos) mora em
  // _shared/conhecimento-dos-agentes.ts, onde o índice motores.ts e o teste a veem.
  const extra = conhecimentoAgenteSenior(objetivo).texto;
  // Frente AG: o sênior conhece o painel inteiro (mapa do painel no fim).
  // Frente TR (27/09): gestão de tráfego atual (Andromeda, aprendizado, corte, escala, fadiga, mensagens) com fonte.
  return `${CONHECIMENTO_ESTRATEGISTA_ADS}\n\n${extra}\n\n${CONHECIMENTO_TRAFEGO}\n\n${REGRAS_DA_EXECUCAO}${mapaDoPainelNaConversa()}`;
}

/** Frente AG (26/09): mapa do painel só nos agentes de conversa (plano, oferta e sênior), nunca nas gerações. */
function mapaDoPainelNaConversa(): string {
  return `\n\n${blocoDoMapaDoPainel("ads")}`;
}

/** Conversa do agente sênior do cliente: a pedida (se for dele) ou a mais recente; cria se não houver. */
async function conversaDoAgenteSenior(servico: SupabaseClient, clientId: string, pedida: unknown, userId: string | null): Promise<string | null> {
  const id = String(pedida ?? "");
  if (UUID.test(id)) {
    // Conversa arquivada no Histórico não é continuada (a próxima mensagem abre outra).
    const { data } = await servico.from("agente_conversas").select("id").eq("id", id).eq("client_id", clientId).eq("referencia_tipo", REF_CONTA).is("arquivada_em", null).maybeSingle();
    if (data) return id;
  }
  const { data: ultima } = await servico.from("agente_conversas").select("id").eq("client_id", clientId).eq("referencia_tipo", REF_CONTA).eq("referencia_id", clientId).is("arquivada_em", null)
    .order("criado_em", { ascending: false }).limit(1);
  const achada = ((ultima as { id: string }[] | null) ?? [])[0];
  if (achada) return achada.id;
  if (!userId) return null;
  const { data, error } = await servico.from("agente_conversas")
    .insert({ client_id: clientId, agente: AGENTE, referencia_tipo: REF_CONTA, referencia_id: clientId, criado_por: userId }).select("id").single();
  if (error || !data) throw new ErroHttp(503, "conversa_nao_criada", "Não foi possível abrir a conversa do agente sênior.");
  return (data as { id: string }).id;
}

type MensagemDoAgente = {
  id: string;
  papel: string;
  conteudo: string;
  criado_em: string;
  estrategia: Record<string, unknown> | null;
  /** O que o agente viu (números do código, com período e data da coleta). */
  numeros: Record<string, unknown> | null;
  /** As ações propostas na conta (acoes-conta.ts), com o estado de cada uma. */
  acoes: Record<string, unknown> | null;
  /** Frente AD: o andamento do pedido (etapa, rótulo, histórico), gravado na mensagem do dono. */
  andamento: Record<string, unknown> | null;
};

async function mensagensDoAgenteSenior(servico: SupabaseClient, conversaId: string, limite = 60): Promise<MensagemDoAgente[]> {
  const { data } = await servico.from("agente_mensagens").select("id, papel, conteudo, anexos, criado_em").eq("conversa_id", conversaId)
    .order("criado_em", { ascending: false }).limit(limite);
  return ((data as { id: string; papel: string; conteudo: string; anexos: unknown; criado_em: string }[] | null) ?? []).reverse().map((m) => {
    const anexos = (Array.isArray(m.anexos) ? m.anexos : []) as Record<string, unknown>[];
    const anexo = anexos.find((a) => a && typeof a === "object" && a.tipo === "estrategia");
    const acoes = anexos.find((a) => a && typeof a === "object" && a.tipo === "acoes_conta") ?? null;
    // Frente AD: o andamento do pedido (na mensagem do dono), que a tela mostra enquanto espera.
    const andamento = anexos.find((a) => a && typeof a === "object" && a.tipo === "andamento") ?? null;
    // Frente AG3: "Aprendi" e "Segui" (formato comum dos agentes) vão para a tela como vieram.
    const aprendizado = anexos.filter((a) => a && typeof a === "object" && (a.tipo === "aprendizado_do_agente" || a.tipo === "regras_seguidas"));
    return {
      id: m.id,
      papel: m.papel,
      conteudo: m.conteudo,
      criado_em: m.criado_em,
      andamento,
      aprendizado,
      estrategia: anexo && anexo.estrategia && typeof anexo.estrategia === "object" ? anexo.estrategia as Record<string, unknown> : null,
      numeros: anexo && anexo.numeros && typeof anexo.numeros === "object" ? anexo.numeros as Record<string, unknown> : null,
      acoes,
    };
  });
}

/**
 * Biblioteca de Anúncios da Meta (ads_archive), só leitura e só quando dá: o
 * token vem do cofre por uma função que só a chave de serviço chama (SQL v5)
 * e nunca sai do servidor. No Brasil a API só devolve anúncios de tema
 * social, eleitoral ou político: comercial fica na pesquisa web.
 */
async function pesquisarBibliotecaMeta(servico: SupabaseClient, clientId: string, termos: string): Promise<{ consultada: boolean; motivo: string | null; anuncios: AnuncioDaBiblioteca[] }> {
  const busca = termos.replace(/\s+/g, " ").trim().slice(0, 100);
  if (!busca) return { consultada: false, motivo: "Sem termo de busca (nicho ou produto do briefing).", anuncios: [] };
  const { data, error } = await servico.rpc("ads_token_para_biblioteca", { _client_id: clientId });
  if (error) {
    const semFuncao = error.code === "PGRST202" || error.code === "42883";
    return { consultada: false, motivo: semFuncao ? "A leitura do token para a Biblioteca ainda não foi aplicada no banco (docs/mesa-ads/v5)." : "O token de anúncios não pôde ser lido agora.", anuncios: [] };
  }
  const token = typeof data === "string" && data.trim() ? data.trim() : null;
  if (!token) return { consultada: false, motivo: "Não há token de anúncios no cofre para este cliente.", anuncios: [] };
  const u = new URL("https://graph.facebook.com/v21.0/ads_archive");
  u.searchParams.set("search_terms", busca);
  u.searchParams.set("ad_reached_countries", '["BR"]');
  u.searchParams.set("ad_type", "ALL");
  u.searchParams.set("ad_active_status", "ACTIVE");
  u.searchParams.set("fields", "id,page_name,ad_creative_bodies,ad_creative_link_titles,ad_delivery_start_time");
  u.searchParams.set("limit", "25");
  u.searchParams.set("access_token", token);
  try {
    const res = await fetch(u, { signal: AbortSignal.timeout(12_000) });
    const corpo = await res.json().catch(() => null) as Record<string, unknown> | null;
    const erro = corpo && typeof corpo.error === "object" ? corpo.error as Record<string, unknown> : null;
    if (!res.ok || erro) {
      const codigo = Number(erro?.code ?? 0);
      return {
        consultada: false,
        motivo: codigo === 10 || codigo === 200 || codigo === 2332002 || codigo === 2332004
          ? "O token do cofre não tem permissão para a API da Biblioteca de Anúncios (a Meta pede a confirmação de identidade no app). Fica a pesquisa web."
          : "A Meta recusou a consulta à Biblioteca de Anúncios agora. Fica a pesquisa web.",
        anuncios: [],
      };
    }
    const anuncios = anunciosDaBiblioteca(corpo);
    return {
      consultada: true,
      motivo: anuncios.length ? null : "A API da Biblioteca só devolve anúncios de tema social, eleitoral ou político no Brasil; os comerciais do nicho ficam na pesquisa web.",
      anuncios,
    };
  } catch {
    return { consultada: false, motivo: "A Biblioteca de Anúncios não respondeu a tempo. Fica a pesquisa web.", anuncios: [] };
  }
}

/** Métricas curtas para o prompt (números do código). */
const metricasCurtas = (x: MetricasDaConta) => ({
  gasto: x.gasto, impressoes: x.impressoes, ctr_link_pct: x.ctr_saida_pct, cpm: x.cpm, frequencia: x.frequencia_media,
  resultado: x.resultado_rotulo, resultados: x.resultados, custo_por_resultado: x.custo_por_resultado, roas: x.roas,
});

/**
 * Contexto completo do agente sênior: conta ao vivo, mix de objetivos,
 * evolução (código), criativos da Mesa Ads, oferta escolhida, briefing,
 * contexto da Mesa e da marca, cérebro do cliente e planos recentes.
 */
/**
 * Leituras da conta em cache curto (5 min) na memória da função: a segunda
 * mensagem seguida, e a leitura dos números enquanto o agente pensa, não
 * refazem tudo. Sincronizar e executar ações esquecem o cache do cliente.
 */
const contextosEmCache = new CacheCurto<Awaited<ReturnType<typeof lerContextoDoAgenteSenior>>>(5 * 60_000, 30);
const chaveDoContexto = (clientId: string, corpo: Record<string, unknown>) =>
  `${clientId}|${periodoDoPedido({ dias: corpo.dias ?? 30 }, DIAS_DESEMPENHO, 30, hojeSaoPaulo()).dias}|${String(corpo.marca_id ?? "")}|${String(corpo.project_id ?? "")}`;
function esquecerContextoDoCliente(clientId: string) {
  contextosEmCache.esquecer(`${clientId}|`);
  // Frente AD: o Gerenciador relê na próxima abertura (a marca da ação e o status novo aparecem).
  leiturasDoGerenciador.esquecer(`${clientId}:`);
}

function contextoDoAgenteSenior(servico: SupabaseClient, clientId: string, corpo: Record<string, unknown>) {
  return contextosEmCache.obter(chaveDoContexto(clientId, corpo), () => lerContextoDoAgenteSenior(servico, clientId, corpo));
}

/**
 * conta_numeros { client_id, dias? } -> { numeros, custo_usd: 0 }: o que o
 * agente vai ver (a tela mostra enquanto ele pensa). Grátis, sem IA, e aquece
 * o cache da conversa.
 */
async function contaNumeros(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const clientId = String(corpo.client_id ?? "");
  await exigirAcessoAoCliente(chamador, clientId);
  const c = await contextoDoAgenteSenior(servico, clientId, corpo);
  return json({ numeros: numerosVistos(c.conta), custo_usd: 0 });
}

async function lerContextoDoAgenteSenior(servico: SupabaseClient, clientId: string, corpo: Record<string, unknown>) {
  const periodo = periodoDoPedido({ dias: corpo.dias ?? 30 }, DIAS_DESEMPENHO, 30, hojeSaoPaulo());
  const [ctx, conta, briefing, ofertasQ, criativosQ, planosQ, desempenho] = await Promise.all([
    montarContextoAds(servico, clientId, marcaDoPedido(servico, clientId, corpo)),
    lerContaAoVivo(servico, clientId, periodo.dias),
    carregarBriefing(servico, clientId).catch((e) => (registrarFalha("mesa-ads: carregarBriefing falhou", e), null)),
    servico.from("ads_ofertas").select("*").eq("client_id", clientId).neq("status", "arquivada").order("atualizado_em", { ascending: false }).limit(6),
    servico.from("ads_criativos").select("id, nome, formato, status, ad_id, plano_id, copy, criado_em").eq("client_id", clientId).order("criado_em", { ascending: false }).limit(40),
    servico.from("ads_planos").select("id, nome, status, angulos, estrutura, criado_em").eq("client_id", clientId).order("criado_em", { ascending: false }).limit(4),
    lerDesempenhoDoCliente(servico, clientId, periodo).catch((e) => (registrarFalha("mesa-ads: lerDesempenhoDoCliente falhou", e), null)),
  ]);
  const evolucaoLida = desempenho
    ? lerEvolucao({
      periodo: { inicio: periodo.inicio, fim: periodo.fim },
      anuncios: desempenho._anuncios,
      posts: desempenho._posts,
      custoToleravel: numeroOuNulo((briefing?.objetivo ?? {}).custo_toleravel_brl),
      tipoToleravel: tipoDoBriefing(String((briefing?.objetivo ?? {}).acao ?? "")),
    })
    : null;
  const ofertas = ((ofertasQ.data as LinhaOferta[] | null) ?? []).map(ofertaDaLinha);
  const oferta = ofertas.find((o) => o.status === "escolhida") ?? ofertas[0] ?? null;
  const criativos = ((criativosQ.data as { id: string; nome: string | null; formato: string; status: string; ad_id: string | null; plano_id: string | null; copy: Record<string, unknown> | null; criado_em: string }[] | null) ?? []);
  const planos = ((planosQ.data as { id: string; nome: string; status: string; angulos: Angulo[] | null; estrutura: Record<string, unknown> | null; criado_em: string }[] | null) ?? []);
  return { ctx, conta, briefing, oferta, criativos, planos, evolucao: evolucaoLida, periodo };
}

/** O contexto em JSON para o prompt (e para o pacote do agente externo), com teto por parte. */
function contextoEmJson(c: Awaited<ReturnType<typeof contextoDoAgenteSenior>>, plano: Plano | null, biblioteca: { consultada: boolean; motivo: string | null; anuncios: AnuncioDaBiblioteca[] } | null) {
  const comEntrega = c.conta.anuncios.filter((a) => a.metricas.impressoes > 0 || a.status === "ACTIVE").slice(0, 40);
  return {
    periodo: c.conta.periodo,
    cliente: c.ctx.cliente,
    contexto_do_cliente: c.ctx.dados,
    briefing: resumoDoBriefing(c.briefing),
    oferta_escolhida: c.oferta,
    conta: {
      totais: metricasCurtas(c.conta.totais),
      comparacao_com_periodo_anterior: c.conta.comparacao,
      custo_referencia: c.conta.custo_referencia,
      contas: c.conta.contas.map((x) => ({ nome: x.nome, status: x.status, saldo_disponivel: x.saldo_disponivel, gasto_total: x.gasto_total })),
    },
    MIX_DE_OBJETIVOS: c.conta.mix_objetivos,
    CAMPANHAS: c.conta.campanhas.slice(0, 20).map((x) => ({ campaign_id: x.campaign_id, nome: x.nome, status: x.status, objetivo_na_meta: x.objetivo, grupo: x.grupo, orcamento_diario: x.orcamento_diario, metricas: metricasCurtas(x.metricas) })),
    ANUNCIOS: comEntrega.map((a) => ({
      ad_id: a.ad_id, nome: a.nome, status: a.status, campanha: a.campanha, conjunto: a.conjunto, formato: a.formato, grupo: a.grupo,
      titulo: a.titulo, texto: a.corpo ? a.corpo.slice(0, 300) : null, cta: a.cta, destino: a.destino,
      metricas: metricasCurtas(a.metricas), tendencia: a.tendencia, sinal_do_codigo: a.sinal,
      criativo_da_mesa: a.criativo ? a.criativo.nome : null,
    })),
    EVOLUCAO: c.evolucao ? { vencedores: c.evolucao.vencedores, descartar: c.evolucao.descartar, proximos_testes: c.evolucao.proximos_testes, aprendizados: c.evolucao.aprendizados, limites: c.evolucao.limites } : null,
    CRIATIVOS_DA_MESA: c.criativos.slice(0, 20).map((x) => ({
      nome: x.nome, formato: x.formato, status: x.status, ligado_ao_anuncio: x.ad_id,
      texto_principal: typeof x.copy?.texto_principal === "string" ? (x.copy.texto_principal as string).slice(0, 200) : null,
      titulo: x.copy?.titulo ?? null, frase_da_arte: x.copy?.headline_arte ?? null,
    })),
    PLANOS_RECENTES: c.planos.map((p) => ({ nome: p.nome, status: p.status, objetivo: p.estrutura?.objetivo ?? null, angulos: (p.angulos ?? []).slice(0, 6).map((a) => ({ nome: a.nome, hipotese: String(a.hipotese ?? "").slice(0, 300) })) })),
    PLANO_ABERTO: plano ? { nome: plano.nome, estrutura: plano.estrutura, angulos: plano.angulos.map((a) => ({ id: a.id, nome: a.nome, hipotese: a.hipotese, gancho_verbal: a.gancho_verbal, objetivo: a.objetivo, estilo_visual: a.estilo_visual })) } : null,
    BIBLIOTECA_DE_ANUNCIOS: biblioteca && biblioteca.anuncios.length ? biblioteca.anuncios : null,
  };
}

/**
 * conta_conversar { client_id, mensagem, conversa_id?, plano_id?, dias? (30), pesquisar? (true), nicho?, modelo_id?, raciocinio? }
 * -> { conversa_id, resposta, estrategia, markdown, mix_objetivos, nicho, pesquisa: { web, biblioteca }, custo_usd, saldo_usd, jev_erro }
 * Uma chamada por mensagem (sem laço), com pesquisa web do motor e a Biblioteca
 * da Meta quando o token permite. Números do código; a estratégia fica na
 * conversa (agente_mensagens.anexos) para a tela e para o pacote.
 */
async function contaConversar(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const clientId = String(corpo.client_id ?? "");
  await exigirAcessoAoCliente(chamador, clientId);
  // Frente TR: "Enviar ao agente sênior" (Plano de teste) = assumir o plano e montar a campanha, pausada.
  const modoAssumir = corpo.modo === "assumir_plano";
  const mensagem = texto(corpo.mensagem, 4000) || (modoAssumir ? MENSAGEM_DE_ASSUMIR_O_PLANO : "");
  if (!mensagem) throw new ErroHttp(400, "mensagem_vazia", "Escreva a mensagem para o agente sênior.");
  let pesquisar = corpo.pesquisar !== false;
  let plano: Plano | null = null;
  if (corpo.plano_id) {
    plano = await carregarPlano(servico, corpo.plano_id);
    if (plano.client_id !== clientId) throw new ErroHttp(403, "plano_de_outro_cliente", "Este plano é de outro cliente.");
  }
  if (modoAssumir && !plano) throw new ErroHttp(400, "plano_obrigatorio", "Mande um plano de teste para o agente sênior assumir.");
  const conversaId = (await conversaDoAgenteSenior(servico, clientId, corpo.conversa_id, chamador.userId)) as string;
  const modoAgir = corpo.modo === "agir" || modoAssumir;
  // Frente AD (28/09, teste real na Verzelo: 6 min e provedor_timeout, nada gravado): a mensagem do dono
  // fica gravada AO CHEGAR, com o andamento que a tela acompanha; qualquer falha também fica na conversa.
  const pedidoId = crypto.randomUUID();
  const inicioDoPedido = Date.now();
  let acaoClara = false;
  const andamento = andamentoDoPedido(servico, clientId, pedidoId);
  await registrarMensagens(servico, conversaId, clientId, [{ id: pedidoId, papel: "usuario", conteudo: mensagem, anexos: [andamento.primeiro()] }]);
  const cobranca = { clientId, referencia: { tipo: REF_CLIENTE, id: clientId }, criadoPor: chamador.userId };
  try {
  // Frente AD4: "otimizar" (o botão ou a mensagem curta) = régua + Jev + acervo, sem o modelo pesado; troca só com Confirmar.
  if (!modoAssumir && (corpo.modo === "otimizar" || pareceOtimizar(mensagem))) {
    return await otimizarNaConversa(servico, { clientId, conversaId, andamento, cobranca, inicioDoPedido, nichoPedido: corpo.nicho });
  }
  // Ordem direta e única (pausar, ativar, renomear, verba com valor): sem o modelo pesado, em segundos.
  if (!modoAssumir && pareceOrdemDireta(mensagem)) {
    const direta = await tentarOrdemDireta(servico, chamador, { clientId, conversaId, mensagem, andamento, cobranca, inicioDoPedido });
    if (direta instanceof Response) return direta;
    // Frente AD (teste real 28/09, 3 min 19 s): é uma ação clara que não fechou sozinha (item incerto,
    // valor faltando): o modelo pensa mais leve e sem pesquisa na web, porque não é análise.
    acaoClara = !!(direta && direta.ehAcao);
    if (acaoClara) pesquisar = false;
  }
  await andamento.passo("lendo", "Lendo a conta, os criativos e o que já foi feito");
  // Frente AG3: aprende com o pedido (Jev decide se é regra) enquanto lê a conta.
  const aprendizadoDaConta = aprenderNoServidor(servico as never, { texto: mensagem, agente: "trafego", clientId, donoId: chamador.userId, contexto: "conversa da conta de anúncios" });
  // Frente SPP: o Jev escolhe o método da casa do sênior em paralelo com a leitura da conta (nunca lança).
  const spSeniorP = superpoderesPara(servico, { agente: "ads.senior", pedido: mensagem });
  // Base do gestor de ads, também em paralelo com a leitura da conta (nunca lança).
  const baseAdsP = baseDoAgente(servico, { agente: "ads.gestor", clientId, pedido: mensagem, tarefa: TAREFA, referencia: cobranca.referencia, criadoPor: chamador.userId });
  // Núcleo comum (lote B): consultar antes de responder (briefing, contexto, métricas das redes, cérebro); a agenda não entra.
  const cobrarDoSenior = (j: Parameters<typeof cobrarJev>[0]) => cobrarJev(j, { clientId, tarefa: TAREFA, referencia: cobranca.referencia, criadoPor: chamador.userId });
  const previasP = prepararNucleo(servico, { clientId, pedido: mensagem, agente: "ads (sênior de tráfego)", ignorar: ["ler_agenda"], cobrar: cobrarDoSenior });
  const [c, historico, modeloBase, criativosDaMesa, rotina, feito, citados, recentes, regrasEnsinadas, memoria] = await Promise.all([
    contextoDoAgenteSenior(servico, clientId, corpo),
    mensagensDoAgenteSenior(servico, conversaId, HISTORICO_DO_AGENTE_SENIOR),
    // Padrão GPT-6 Luna no raciocínio máximo; o modelo escolhido na tela vale.
    modeloDoTrafego(corpo),
    criativosParaAcoes(servico, clientId),
    lerLinhaDaRotina(servico, clientId),
    oQueFoiFeitoParaOAgente(servico, clientId),
    // Frente AD: o que a mensagem cita pelo nome (pausado, encerrado, fora do período ou só na Meta).
    itensCitadosNaMensagem(servico, clientId, mensagem).catch((e) => (registrarFalha("mesa-ads: itensCitadosNaMensagem falhou", e), ({ campanhas: [], conjuntos: [], anuncios: [] }))),
    // Frente AG3 (evidência de 28/09: "a campanha não aparece nos alvos"): pausada sem gasto também entra, depois das ativas.
    campanhasRecentesDaConta(servico, clientId).catch((e) => (registrarFalha("mesa-ads: campanhas recentes não lidas", e), [])),
    regrasDoTrafego(servico, clientId),
    lerMemoriaDaConta(servico, clientId),
  ]);
  const leve = acaoClara ? raciocinioMaisLeve(modeloBase.modelo, modeloBase.raciocinio) : undefined;
  const modeloEscolhido = leve ? { ...modeloBase, raciocinio: leve } : modeloBase;
  // Apelidos (c1, g1, n1, k1): o agente nunca vê nem devolve id da Meta nem UUID (acoes-conta.ts).
  // Os itens citados vão primeiro: antes, campanha pausada fora do período "não aparecia nos alvos".
  const semRepetir = <T,>(lista: T[], id: (x: T) => string) => {
    const vistos = new Set<string>();
    return lista.filter((x) => (vistos.has(id(x)) ? false : (vistos.add(id(x)), true)));
  };
  const alvos = alvosComApelido({
    campanhas: semRepetir([...citados.campanhas, ...c.conta.campanhas.map((x) => ({ campaign_id: x.campaign_id, nome: x.nome, status: x.status, orcamento_diario: x.orcamento_diario })), ...recentes], (x) => x.campaign_id),
    conjuntos: semRepetir([...citados.conjuntos, ...c.conta.conjuntos.map((x) => ({ adset_id: x.adset_id, nome: x.nome, campanha: x.campanha }))], (x) => x.adset_id),
    anuncios: semRepetir([...citados.anuncios, ...c.conta.anuncios.map((x) => ({ ad_id: x.ad_id, nome: x.nome, status: x.status, campanha: x.campanha }))], (x) => x.ad_id),
  });
  const criativosComRef = criativosComApelido(criativosDaMesa);
  const achado = await nichoDoCliente(c.ctx, c.briefing, cobranca, corpo.nicho);
  // "Ele já vai fazendo": o Jev confere, junto com o agente, se a mensagem pede para fazer (não só analisar).
  const pedidoP = modoAgir ? Promise.resolve({ faz: true, custo: 0, prob: null as number | null }) : pedeParaFazer(mensagem, cobranca);
  const termos = [achado.nicho?.nome, String((c.briefing?.oferta ?? {}).produto ?? "")].filter(Boolean).join(" ");
  const biblioteca = pesquisar ? await pesquisarBibliotecaMeta(servico, clientId, termos) : null;
  const objetivo = plano?.estrutura?.objetivo ?? (c.briefing?.objetivo ?? {}).acao;
  const regrasDoDono = regrasQueValem(configDaLinha(rotina).regras, hojeSaoPaulo());
  // Retrato da campanha antes de responder: cada nível com os números, a fase, o sinal da regra, o
  // custo-alvo com a fonte, a referência do nicho e o que já foi feito (rotina-trafego.ts).
  const contexto = {
    ...contextoEmJson(c, plano, biblioteca),
    RETRATO_DA_CAMPANHA: retratoDoAgenteSenior(c, achado.nicho, rotina, feito, plano, memoria),
    // 12/10: fadiga, custo subindo, acima do custo máximo e ROAS abaixo do equilíbrio (código, régua C01 e C04).
    ALERTAS_DA_CONTA: alertasParaAConta(c.conta, memoria, limitesParaAMemoria(memoria, c.conta, rotina, c.briefing).limites, null).map((a) => ({ nivel: a.nivel, titulo: a.titulo, alvo: a.alvo ? a.alvo.nome : "conta toda", texto: a.texto, camada: a.camada })),
    REGRAS_DO_DONO: regrasDoDono.map((r) => regraEmTexto(r)),
    HOJE: hojeSaoPaulo(),
  };
  // O retrato da campanha (calculado pelo painel a partir da Meta) também é fonte para os quadros.
  const previas = await previasP;
  const fonteDoRetrato: FonteDeConsulta = { apelido: `L${previas.fontes.length + 1}`, ferramenta: "retrato_da_campanha" as FonteDeConsulta["ferramenta"], argumento: "", texto: JSON.stringify(contexto.RETRATO_DA_CAMPANHA).slice(0, 5000) };
  const fontesDoSenior = [...previas.fontes, fonteDoRetrato];
  // A memória da conta (8 camadas) entra em toda conversa; o agente cita a camada ao decidir.
  const limitesDaMemoria = limitesParaAMemoria(memoria, c.conta, rotina, c.briefing);
  const camadasDaMemoria = await memoriaMontada(servico, clientId, { memoria, conta: c.conta, feito, limites: limitesDaMemoria.limites, fontes: limitesDaMemoria.fontes, regrasDoDono: regrasDoDono.map((r) => regraEmTexto(r)) })
    .catch((e) => (registrarFalha("mesa-ads: memória da conta não montada", e), [] as CamadaMontada[]));
  const blocoDasFontes = `${camadasDaMemoria.length ? `${blocoDaMemoria(camadasDaMemoria)}\n\n` : ""}${previas.bloco ? `${previas.bloco}\n\n` : ""}FONTE ${fonteDoRetrato.apelido}: o RETRATO_DA_CAMPANHA do CONTEXTO acima. Quadro com número da conta cita ${fonteDoRetrato.apelido} em "fontes".`;
  // A base do gestor vai no pedido, depois das fontes: o sistema do sênior fica fixo (sem ficha, o pedido sai igual).
  const baseAds = await baseAdsP;
  await andamento.passo("pensando", `Pensando (${modeloEscolhido.modelo.rotulo || modeloEscolhido.modelo.id}${modeloEscolhido.raciocinio ? `, raciocínio ${modeloEscolhido.raciocinio}` : ""})`);
  const tentativa = await chamarComTetoDeTempo({
    timeoutMs: TIMEOUT_TEXTO_ADS_MS,
    clientId,
    tarefa: TAREFA,
    agente: AGENTE,
    modeloId: modeloEscolhido.modelo.id,
    sistema: sistemaDoAgenteSenior(objetivo) + blocoDasRegras(regrasEnsinadas) + "\n\n" + INSTRUCAO_DO_NUCLEO_DAS_MESAS,
    mensagens: [
      // A mensagem de agora já está gravada (pedidoId): vai uma vez só, no fim, com o contexto.
      ...historico.filter((m) => m.id !== pedidoId && (m.papel === "usuario" || m.papel === "agente")).map((m) => ({ papel: m.papel === "usuario" ? "usuario" as const : "agente" as const, conteudo: m.conteudo.slice(0, 3000) })),
      {
        papel: "usuario",
        conteudo: `CONTEXTO (calculado pelo painel; use SÓ estes números):\n${JSON.stringify(contexto)}\n\n${blocoDasFontes}${baseAds.bloco ? `\n\n${baseAds.bloco}` : ""}\n\nNICHO: ${achado.nicho ? textoDoNicho(achado.nicho) : "não identificado; deduza pelo contexto e diga a dúvida em perguntas"}\n\nMENSAGEM DA EQUIPE: ${mensagem}\n${blocoDosAlvos(alvos, criativosComRef)}\n${tarefaDoAgenteSenior({ pesquisaWeb: pesquisar, bibliotecaConsultada: !!(biblioteca && biblioteca.anuncios.length), temPlano: !!plano, modoAgir, assumirPlano: modoAssumir })}`,
      },
    ],
    raciocinio: modeloEscolhido.raciocinio,
    pesquisaWeb: pesquisar,
    esquemaJson: ESQUEMA_AGENTE_SENIOR,
    referencia: { tipo: REF_CLIENTE, id: clientId },
    criadoPor: chamador.userId,
    metodo: await spSeniorP,
  }, modeloEscolhido, chamador, andamento);
  if (!("s" in tentativa)) {
    // O modelo não respondeu nem na segunda tentativa: diz na conversa o que não deu, sem travar e sem mexer na conta.
    const texto = `Não consegui terminar a análise: ${tentativa.falhou} Nada foi feito na conta. Para uma ordem simples (pausar, ativar, renomear ou mudar a verba de um item pelo nome), mande só a ordem que eu faço na hora; para a análise, tente de novo ou escolha um raciocínio mais leve na linha do modelo.`;
    const mensagemId = crypto.randomUUID();
    await registrarMensagens(servico, conversaId, clientId, [{ id: mensagemId, papel: "agente", conteudo: texto }]);
    await andamento.passo("falhou", "O modelo não respondeu a tempo: nada foi feito", { fim: true, erro: tentativa.falhou });
    return json({ conversa_id: conversaId, mensagem_id: mensagemId, resposta: texto, estrategia: null, markdown: texto, acoes: null, feitas_sozinho: 0, pediu_para_fazer: false, erro_do_modelo: tentativa.falhou, numeros: null, tempo_ms: Date.now() - inicioDoPedido, custo_usd: 0 });
  }
  const s = tentativa.s;
  const ads = new Map(c.conta.anuncios.map((a) => [a.ad_id, { resultados: a.metricas.resultados }]));
  const estrategia = normalizarEstrategia(s.json, ads);
  const nomes = new Map(c.conta.anuncios.map((a) => [a.ad_id, a.nome ?? `Anúncio ${a.ad_id}`]));
  // Quadros do texto conferidos contra as leituras e o retrato (o que não bate sai).
  // A fala (o que a tela mostra no topo da estratégia) passa pelo núcleo: quadros conferidos e "peça ao Hermes".
  estrategia.resposta = (await fecharNucleo(servico, estrategia.resposta, { ...previas, fontes: fontesDoSenior }, { clientId, agente: "ads (sênior de tráfego)", pedido: mensagem, userId: chamador.userId, cobrar: cobrarDoSenior })).texto;
  const markdown = estrategiaEmMarkdown(estrategia, (id) => nomes.get(id) ?? id);
  const pedido = await pedidoP;
  const custo = arred6(s.custoUsd + achado.custo + pedido.custo);
  // Ações: a lista com o estado lido na Meta. Com o pedido de fazer, o seguro (reversível e sem aumento
  // de gasto) já é feito aqui, com Desfazer; o resto a equipe confirma (conta_acao_executar).
  const bruto = (s.json && typeof s.json === "object" ? s.json : {}) as Record<string, unknown>;
  const mensagemId = crypto.randomUUID();
  const doPlano = plano ? { id: plano.id, nome: plano.nome } : null;
  let lista = normalizarAcoesDaConta(bruto.acoes, alvos, criativosComRef, bruto.resumo_das_acoes, doPlano);
  if (modoAssumir && doPlano && !(lista && lista.itens.some((i) => i.tipo === "montar_campanha_do_plano"))) {
    const montar = itemDeMontagem(doPlano, "Você mandou o plano ao agente sênior. Confirme e ele monta a campanha na Meta com os criativos aprovados, tudo pausado (criar campanha é sempre com o seu Confirmar).", `i${(lista ? lista.itens.length : 0) + 1}`);
    lista = lista ? { ...lista, itens: [...lista.itens, montar] } : { tipo: "acoes_conta", resumo: "Montar a campanha do plano na Meta, pausada, para você ativar.", itens: [montar], ignorados: [], gestao: null };
  }
  if (lista && lista.itens.length) await andamento.passo("executando", pedido.faz ? "Conferindo cada item na Meta e fazendo o que é seguro" : "Conferindo na Meta os itens propostos");
  const preparadas = await prepararAcoesDaConta(servico, clientId, lista, { plano, conta: c.conta, teto: configDaLinha(rotina).teto_diario_brl });
  const acoes = preparadas
    ? await fazerOQueESeguro(servico, chamador, { clientId, mensagemId, acoes: preparadas, executar: pedido.faz, montar: modoAssumir, conta: c.conta, regras: regrasDoDono, repetidos: alvosComNomeRepetido(alvos) })
    : null;
  const numeros = numerosVistos(c.conta);
  const aprendizado = anexosDoAprendizado(await aprendizadoDaConta, regrasSeguidas(bruto.regras_seguidas, regrasEnsinadas));
  // Frente SPP: "pausei", "ativei" só com o item feito e conferido na Meta (só aviso, sem refazer).
  const autos = acoes ? acoes.itens.filter((i) => i.auto && i.resultado).map((i) => i.resultado as unknown) : [];
  const fechadoDoSenior = await fecharComMetodo(servico, { usoId: s.usoId, metodo: await spSeniorP, resposta: markdown || estrategia.resposta || "Sem resposta.", declarados: undefined, acaoFeita: autos.length > 0, resultados: autos });
  if (fechadoDoSenior.anexo) aprendizado.push(fechadoDoSenior.anexo as unknown as (typeof aprendizado)[number]);
  const gravou = await registrarMensagens(servico, conversaId, clientId, [
    {
      id: mensagemId,
      papel: "agente",
      conteudo: fechadoDoSenior.resposta,
      uso_id: s.usoId,
      anexos: [
        { tipo: "estrategia", estrategia, numeros, periodo: c.conta.periodo, plano_id: plano?.id ?? null, biblioteca: biblioteca ? { consultada: biblioteca.consultada, motivo: biblioteca.motivo, total: biblioteca.anuncios.length } : null },
        ...(acoes ? [acoes] : []),
        ...aprendizado,
      ],
    },
  ]);
  // Frente AD: o que ele fez sozinho E o que tentou e não deu entram em "O que o agente fez" (com o motivo).
  if (acoes) await registrarFeitosDoAgente(servico, chamador, clientId, mensagemId, acoes.itens.filter((i) => i.auto && i.resultado));
  const feitasAgora = acoes ? acoes.itens.filter((i) => i.auto && i.resultado && i.resultado.ok).length : 0;
  const falhasAgora = acoes ? acoes.itens.filter((i) => i.auto && i.resultado && !i.resultado.ok).length : 0;
  await andamento.passo("pronto", feitasAgora || falhasAgora ? `Pronto: ${feitasAgora} feita(s) e conferida(s) na Meta${falhasAgora ? `, ${falhasAgora} não deu (motivo no cartão)` : ""}` : "Pronto", { fim: true });
  return json({
    conversa_id: conversaId,
    mensagem_id: mensagemId,
    tempo_ms: Date.now() - inicioDoPedido,
    modelo_mais_leve: tentativa.leve ? tentativa.raciocinio ?? null : null,
    resposta: estrategia.resposta,
    estrategia,
    markdown,
    acoes,
    feitas_sozinho: acoes ? acoes.itens.filter((i) => i.auto && i.resultado && i.resultado.ok).length : 0,
    pediu_para_fazer: pedido.faz,
    numeros,
    mix_objetivos: c.conta.mix_objetivos,
    nicho: achado.nicho ? { id: achado.nicho.id, nome: achado.nicho.nome } : null,
    modelo: { id: modeloEscolhido.modelo.id, raciocinio: modeloEscolhido.raciocinio ?? null },
    pesquisa: { web: pesquisar, biblioteca },
    custo_usd: custo,
    saldo_usd: s.saldoUsd,
    jev_erro: achado.jev_erro,
    reserva_usada: s.reservaUsada ?? null,
    aprendizado,
    // Frente AG3: o cartão não ficou guardado na conversa (o texto ficou): a tela avisa e mostra a resposta daqui.
    aviso_da_conversa: gravou ? null : "A resposta foi dada, mas o cartão das ações não ficou guardado na conversa. O que foi feito está em \"O que o agente fez\".",
  });
  } catch (err) {
    // Nunca some: o motivo fica na conversa (e o erro segue para a tela como antes).
    const motivo = err instanceof ErroHttp || err instanceof IaMotorErro ? err.message : "falha inesperada no servidor";
    await registrarMensagens(servico, conversaId, clientId, [{ papel: "agente", conteudo: `Não consegui responder: ${motivo}. Nada foi feito na conta.` }]).catch((e) => (registrarFalha("mesa-ads: registrarMensagens falhou", e), undefined));
    await andamento.passo("falhou", `Não deu: ${motivo}`, { fim: true, erro: motivo }).catch(() => undefined);
    throw err;
  }
}

/** conta_conversa_ler { client_id } -> { conversa_id, mensagens: [{ id, papel, conteudo, criado_em, estrategia }], custo_usd: 0 }. Grátis. */
async function contaConversaLer(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const clientId = String(corpo.client_id ?? "");
  await exigirAcessoAoCliente(chamador, clientId);
  const conversaId = await conversaDoAgenteSenior(servico, clientId, corpo.conversa_id, null);
  return json({ conversa_id: conversaId, mensagens: conversaId ? await mensagensDoAgenteSenior(servico, conversaId) : [], custo_usd: 0 });
}

// ---- conta_conversar: andamento, teto de tempo do modelo e ordem direta (frente AD, 28/09)

type ItensParaOrdem = {
  campanhas: { campaign_id: string; nome: string | null; status: string | null; orcamento_diario: number | null }[];
  conjuntos: { adset_id: string; nome: string | null; campanha: string | null }[];
  anuncios: { ad_id: string; nome: string | null; status: string | null; campanha: string | null }[];
};

/**
 * Todos os itens da conta pela coleta (qualquer status), mais o que a Meta acha pelo nome entre aspas
 * quando a coleta não tem (campanha nova, antiga, ou de fora do período). Só leitura.
 */
async function itensDaContaParaOrdem(servico: SupabaseClient, clientId: string, mensagem: string): Promise<ItensParaOrdem> {
  const [campQ, adsQ] = await Promise.all([
    servico.from("ads_campaigns").select("campaign_id, name, effective_status, daily_budget").eq("client_id", clientId).order("updated_at", { ascending: false }).limit(300),
    servico.from("ads_creatives").select("ad_id, ad_name, adset_id, adset_name, campaign_id, effective_status").eq("client_id", clientId).limit(800),
  ]);
  const camps = ((campQ.data as { campaign_id: string; name: string | null; effective_status: string | null; daily_budget: number | string | null }[] | null) ?? [])
    .map((c) => ({ campaign_id: String(c.campaign_id), nome: c.name, status: c.effective_status, orcamento_diario: c.daily_budget != null && Number(c.daily_budget) > 0 ? Number(c.daily_budget) : null }));
  const nomeDaCampanha = new Map(camps.map((c) => [c.campaign_id, c.nome]));
  const ads = (adsQ.data as { ad_id: string; ad_name: string | null; adset_id: string | null; adset_name: string | null; campaign_id: string | null; effective_status: string | null }[] | null) ?? [];
  const conjuntos = new Map<string, { adset_id: string; nome: string | null; campanha: string | null }>();
  for (const a of ads) if (a.adset_id && !conjuntos.has(a.adset_id)) conjuntos.set(a.adset_id, { adset_id: a.adset_id, nome: a.adset_name, campanha: a.campaign_id ? nomeDaCampanha.get(a.campaign_id) ?? null : null });
  const itens: ItensParaOrdem = {
    campanhas: camps,
    conjuntos: [...conjuntos.values()],
    anuncios: ads.map((a) => ({ ad_id: String(a.ad_id), nome: a.ad_name, status: a.effective_status, campanha: a.campaign_id ? nomeDaCampanha.get(a.campaign_id) ?? null : null })),
  };
  const trecho = trechoParaBuscarNaMeta(mensagem, [...itens.campanhas.map((c) => c.nome || ""), ...itens.conjuntos.map((c) => c.nome || ""), ...itens.anuncios.map((a) => a.nome || "")]);
  if (!trecho) return itens;
  const achados = await buscarNaMetaPeloNome(servico, clientId, trecho).catch((e) => (registrarFalha("mesa-ads: buscarNaMetaPeloNome falhou", e), null));
  if (!achados) return itens;
  const ja = new Set([...itens.campanhas.map((c) => c.campaign_id), ...itens.conjuntos.map((c) => c.adset_id), ...itens.anuncios.map((a) => a.ad_id)]);
  for (const c of achados.campanhas) if (!ja.has(c.id)) itens.campanhas.unshift({ campaign_id: c.id, nome: c.nome, status: c.efetivo, orcamento_diario: c.orcamento_diario_brl });
  for (const c of achados.conjuntos) if (!ja.has(c.id)) itens.conjuntos.unshift({ adset_id: c.id, nome: c.nome, campanha: null });
  for (const a of achados.anuncios) if (!ja.has(a.id)) itens.anuncios.unshift({ ad_id: a.id, nome: a.nome, status: a.efetivo, campanha: null });
  return itens;
}

/** Busca na Meta, pelo nome (contém), campanhas, conjuntos e anúncios das contas do cliente. Só leitura, até 10 de cada. */
async function buscarNaMetaPeloNome(servico: SupabaseClient, clientId: string, trecho: string) {
  const [acesso, contas] = await Promise.all([acessoDeGestao(servico, clientId), contasMetaDoCliente(servico, clientId)]);
  if (!acesso.grafo) return null;
  const grafo = acesso.grafo;
  const filtro = encodeURIComponent(JSON.stringify([{ field: "name", operator: "CONTAIN", value: trecho }]));
  const saida = { campanhas: [] as CampanhaLida[], conjuntos: [] as ConjuntoLido[], anuncios: [] as AnuncioLido[] };
  for (const act of [...contas].slice(0, 3)) {
    const [c, g, a] = await Promise.all([
      grafo.ler(`act_${act}/campaigns?limit=10&filtering=${filtro}`, "id,name,status,effective_status,daily_budget").catch((e) => (registrarFalha("mesa-ads: leitura na Meta falhou", e), null)),
      grafo.ler(`act_${act}/adsets?limit=10&filtering=${filtro}`, "id,name,campaign_id,status,effective_status").catch((e) => (registrarFalha("mesa-ads: leitura na Meta falhou", e), null)),
      grafo.ler(`act_${act}/ads?limit=10&filtering=${filtro}`, "id,name,campaign_id,adset_id,status,effective_status").catch((e) => (registrarFalha("mesa-ads: leitura na Meta falhou", e), null)),
    ]);
    saida.campanhas.push(...campanhasDaMeta(c));
    saida.conjuntos.push(...conjuntosDaMeta(g));
    saida.anuncios.push(...anunciosDaMeta(a));
  }
  return saida;
}

/** Só os itens que a mensagem cita pelo nome (para irem primeiro nos alvos do agente). */
async function itensCitadosNaMensagem(servico: SupabaseClient, clientId: string, mensagem: string): Promise<ItensParaOrdem> {
  const todos = await itensDaContaParaOrdem(servico, clientId, mensagem);
  return { campanhas: citadosNaMensagem(mensagem, todos.campanhas), conjuntos: citadosNaMensagem(mensagem, todos.conjuntos), anuncios: citadosNaMensagem(mensagem, todos.anuncios) };
}

const STATUS_CURTO: Record<string, string> = { ACTIVE: "ativa", PAUSED: "pausada", ARCHIVED: "arquivada", CAMPAIGN_PAUSED: "pausada pela campanha", ADSET_PAUSED: "pausado pelo conjunto", DELETED: "excluída" };
// Data vazia da Meta vem como o zero de 1970 ("31/12/1969" no fuso de Brasília): dataCurtaDaMeta devolve vazio.
const dataBr = (iso: unknown) => dataCurtaDaMeta(iso);

/** O que diferencia um item do outro de mesmo nome: id curto, status, início e fim, e o gasto total (lidos na Meta). */
async function detalheParaEscolher(grafo: GrafoMeta | null, c: CandidatoDaOrdem): Promise<string> {
  const partes = [`id final ${c.meta_id.slice(-6)}`];
  if (!grafo) return partes.concat(c.status ? [STATUS_CURTO[c.status] ?? c.status.toLowerCase()] : []).join(" · ");
  const [info, ins] = await Promise.all([
    grafo.ler(c.meta_id, c.nivel === "anuncio" ? "effective_status,created_time" : "effective_status,start_time,stop_time").catch((e) => (registrarFalha("mesa-ads: leitura na Meta falhou", e), null)),
    grafo.ler(`${c.meta_id}/insights?date_preset=maximum`, "spend").catch((e) => (registrarFalha("mesa-ads: leitura na Meta falhou", e), null)),
  ]);
  const efetivo = info && typeof info.effective_status === "string" ? info.effective_status : c.status;
  if (efetivo) partes.push(STATUS_CURTO[efetivo] ?? efetivo.toLowerCase());
  const inicio = info ? dataBr(info.start_time ?? info.created_time) : "";
  const fim = info ? dataBr(info.stop_time) : "";
  partes.push(inicio ? `início ${inicio}` : "sem data de início");
  if (fim) partes.push(`fim ${fim}`);
  const linhas = ins && Array.isArray(ins.data) ? (ins.data as Record<string, unknown>[]) : null;
  if (linhas) partes.push(`${brlDaAcao(linhas.reduce((soma, l) => soma + (Number(l.spend) || 0), 0))} gastos no total`);
  return partes.join(" · ");
}

/**
 * Nomes iguais (teste real: duas campanhas "[NÃO ATIVAR] Tentativa técnica incompleta"): responde em
 * segundos, sem o modelo, "Achei 2 com esse nome; qual?", cada opção com id curto, status, datas e
 * gasto; um clique escolhe e executa pelo Confirmar de sempre (relê, faz, relê, Desfazer).
 */
async function perguntarQualDosIguais(
  servico: SupabaseClient,
  e: { clientId: string; conversaId: string; mensagem: string; andamento: Andamento; inicioDoPedido: number },
  esc: EscolhaDeAlvo,
  custo: number,
): Promise<Response> {
  const base = esc.opcoes[0];
  const plural = base.nivel === "campanha" ? "campanhas" : base.nivel === "conjunto" ? "conjuntos" : "anúncios";
  await e.andamento.passo("executando", `Achei ${esc.opcoes.length} ${plural} com o mesmo nome: lendo cada uma na Meta para você escolher`);
  const [acesso, contas] = await Promise.all([acessoDeGestao(servico, e.clientId, { conferir: true }), contasMetaDoCliente(servico, e.clientId)]);
  const preparados = await Promise.all(esc.opcoes.map(async (c, k) => {
    const r = await executarPedidoNaConta(servico, e.clientId, {
      tipo: esc.tipo, nivel: c.nivel, meta_id: c.meta_id, nome_atual: c.nome, nome_novo: esc.nome_novo, orcamento_diario_brl: esc.orcamento_diario_brl,
      motivo: `Ordem direta da equipe: "${semTravessao(e.mensagem).slice(0, 200)}"`, id: `i${k + 1}`, soPreparar: true,
    }, { acesso, contas });
    return { ...r, detalhe: await detalheParaEscolher(acesso.grafo, c) };
  }));
  const mensagemId = crypto.randomUUID();
  const semGestao = preparados.every((x) => !x.preparado);
  const verbo = esc.tipo === "pausar" ? "pauso" : esc.tipo === "ativar" ? "ativo" : esc.tipo === "renomear" ? "renomeio" : "mudo a verba";
  const texto = semGestao
    ? `Achei ${esc.opcoes.length} ${plural} com o nome "${base.nome}", mas não fiz: ${(preparados[0].item.resultado && preparados[0].item.resultado.motivo) || acesso.gestao.motivo || "sem permissão de gestão."} Nada mudou na conta.`
    : `Achei ${esc.opcoes.length} ${plural} com o nome "${base.nome}". Qual delas? Um clique escolhe e eu ${verbo} na hora, relendo na Meta antes e depois, com o Voltar.`;
  const acoes: AcoesDaConta = {
    tipo: "acoes_conta",
    resumo: texto.slice(0, 300),
    itens: preparados.map((x) => ({ ...x.item, detalhe: x.detalhe, ...(x.preparado ? {} : { auto: true }) })),
    ignorados: [],
    gestao: { disponivel: acesso.gestao.disponivel, motivo: acesso.gestao.motivo },
    modo: "real",
    escolher_um: !semGestao,
  };
  await registrarMensagens(servico, e.conversaId, e.clientId, [{ id: mensagemId, papel: "agente", conteudo: texto, anexos: [acoes] }]);
  await e.andamento.passo("pronto", semGestao ? "Não deu: sem gestão na conta" : `Pronto: esperando você escolher entre ${esc.opcoes.length}`, { fim: true, erro: semGestao ? acesso.gestao.motivo : null });
  return json({
    conversa_id: e.conversaId,
    mensagem_id: mensagemId,
    resposta: texto,
    estrategia: null,
    markdown: texto,
    acoes,
    feitas_sozinho: 0,
    pediu_para_fazer: true,
    ordem_direta: { tipo: esc.tipo, escolher: esc.opcoes.length },
    numeros: null,
    tempo_ms: Date.now() - e.inicioDoPedido,
    custo_usd: custo,
  });
}

/** O andamento do pedido, gravado na própria mensagem do dono (a tela relê a conversa enquanto espera). */
function andamentoDoPedido(servico: SupabaseClient, clientId: string, mensagemId: string) {
  const historico: { etapa: string; rotulo: string; em: string }[] = [{ etapa: "recebido", rotulo: "Recebi o pedido", em: new Date().toISOString() }];
  const anexo = (fim: boolean, erro: string | null) => ({ tipo: "andamento", etapa: historico[historico.length - 1].etapa, rotulo: historico[historico.length - 1].rotulo, fim, erro, historico: historico.slice(-12) });
  return {
    primeiro: () => anexo(false, null),
    passo: async (etapa: string, rotulo: string, extra: { fim?: boolean; erro?: string | null } = {}) => {
      historico.push({ etapa, rotulo: semTravessao(rotulo).slice(0, 200), em: new Date().toISOString() });
      const { error } = await servico.from("agente_mensagens").update({ anexos: [anexo(!!extra.fim, extra.erro ?? null)] }).eq("id", mensagemId).eq("client_id", clientId);
      if (error) console.error("[mesa-ads] andamento nao gravado", { code: error.code });
    },
  };
}
type Andamento = ReturnType<typeof andamentoDoPedido>;

/**
 * Teto de tempo por chamada do modelo, abaixo do limite da função (400 s): a primeira vai até 150 s;
 * estourou, tenta UMA vez o mesmo modelo com raciocínio mais leve e sem pesquisa na web (até 90 s).
 * Estourou de novo: devolve o motivo (a conversa diz o que não deu, sem travar).
 */
const TETO_DO_MODELO_MS = 150_000;
const TETO_DA_SEGUNDA_TENTATIVA_MS = 90_000;

function raciocinioMaisLeve(modelo: ModeloIa, atual: string | undefined): string | undefined {
  const niveis = modelo.raciocinio ?? [];
  if (!niveis.length) return undefined;
  const i = atual ? niveis.indexOf(atual) : niveis.length - 1;
  for (const alvo of ["medium", "low"]) {
    const k = niveis.indexOf(alvo);
    if (k >= 0 && (i < 0 || k < i)) return alvo;
  }
  return i > 0 ? niveis[0] : undefined;
}

async function chamarComTetoDeTempo(
  pedido: Parameters<typeof chamarTexto>[0],
  escolhido: { modelo: ModeloIa; raciocinio: string | undefined },
  chamador: Chamador,
  andamento: Andamento,
): Promise<{ s: Awaited<ReturnType<typeof chamarTexto>>; leve: boolean; raciocinio?: string } | { falhou: string }> {
  const teto1 = Math.max(30_000, Math.min(TETO_DO_MODELO_MS, restanteMs(chamador) - 150_000));
  try {
    return { s: await chamarTexto({ ...pedido, timeoutMs: teto1 }), leve: false };
  } catch (e) {
    if (!(e instanceof IaMotorErro && e.codigo === "provedor_timeout")) throw e;
  }
  const leve = raciocinioMaisLeve(escolhido.modelo, escolhido.raciocinio);
  const teto2 = Math.min(TETO_DA_SEGUNDA_TENTATIVA_MS, restanteMs(chamador) - 40_000);
  if (teto2 < 30_000) return { falhou: `o modelo não respondeu em ${Math.round(teto1 / 1000)} s.` };
  await andamento.passo("pensando_leve", `Passou de ${Math.round(teto1 / 1000)} s: tentando de novo com raciocínio ${leve ?? "padrão"} e sem pesquisa na web`);
  try {
    return { s: await chamarTexto({ ...pedido, timeoutMs: teto2, raciocinio: leve ?? pedido.raciocinio, pesquisaWeb: false }), leve: true, raciocinio: leve };
  } catch (e) {
    if (e instanceof IaMotorErro && e.codigo === "provedor_timeout") return { falhou: `o modelo não respondeu em ${Math.round(teto1 / 1000)} s nem na segunda tentativa, mais leve (${Math.round(teto2 / 1000)} s).` };
    throw e;
  }
}

const horaDeSaoPaulo = (iso: string | null | undefined) => {
  const t = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(t)) return "";
  return new Date(t - 3 * 3600_000).toISOString().slice(11, 16);
};

function estadoEmTexto(e: { status: string | null; orcamento_diario_brl: number | null; nome: string | null } | null | undefined, tipo: string): string {
  if (!e) return "sem releitura";
  if (tipo === "renomear") return `o nome agora é "${e.nome ?? ""}"`;
  if (tipo === "orcamento") return `a verba diária agora é ${brlDaAcao(e.orcamento_diario_brl)}`;
  return e.status === "PAUSED" ? "está pausado" : e.status === "ACTIVE" ? "está ativo" : `status ${e.status ?? "?"}`;
}

/**
 * Ordem direta ao agente (ordem-direta.ts): candidatos da coleta, o Jev confirma a ordem e o item (se o
 * nome não casou sozinho), o acoes-conta faz e confere. Devolve a resposta pronta, ou null para seguir
 * pelo modelo (não é ordem simples, item incerto, valor faltando, Jev fora do ar).
 */
async function tentarOrdemDireta(
  servico: SupabaseClient,
  chamador: Chamador,
  e: { clientId: string; conversaId: string; mensagem: string; andamento: Andamento; cobranca: { clientId: string; referencia: { tipo: string; id: string }; criadoPor: string }; inicioDoPedido: number },
): Promise<Response | { ehAcao: boolean } | null> {
  await e.andamento.passo("entendendo", "Entendendo a ordem e achando o item na conta");
  const conta = await itensDaContaParaOrdem(servico, e.clientId, e.mensagem);
  const { candidatos, direto, iguais } = candidatosDaOrdem(e.mensagem, {
    campanhas: conta.campanhas.map((c) => ({ id: c.campaign_id, nome: c.nome, status: c.status })),
    conjuntos: conta.conjuntos.map((c) => ({ id: c.adset_id, nome: c.nome, campanha: c.campanha })),
    anuncios: conta.anuncios.map((a) => ({ id: a.ad_id, nome: a.nome, status: a.status, campanha: a.campanha })),
  });
  if (!candidatos.length) return null;
  let custo = 0;
  let respostas: Record<string, RespostaJev>;
  try {
    const r = await jevPerguntar({
      state: { mensagem_da_equipe: e.mensagem.slice(0, 1500), ...(direto ? {} : { itens: candidatos.map((c) => ({ ref: c.ref, nivel: c.nivel, nome: c.nome, status: c.status, campanha: c.campanha })) }) },
      questions: perguntasDaOrdem(candidatos, !direto && !iguais.length),
    });
    const cobrado = await cobrarJev(r, { clientId: e.clientId, tarefa: TAREFA, referencia: e.cobranca.referencia, criadoPor: e.cobranca.criadoPor });
    custo = cobrado?.custoUsd ?? 0;
    respostas = r.answers;
  } catch (err) {
    console.error("[mesa-ads] jev da ordem direta falhou", { codigo: err instanceof JevErro ? err.codigo : "jev_falhou" });
    return null;
  }
  const d = decidirOrdem(e.mensagem, respostas, candidatos, direto, undefined, iguais);
  if ("escolher" in d) return await perguntarQualDosIguais(servico, e, d.escolher, custo);
  if (!("ordem" in d)) {
    await e.andamento.passo("modelo", `Não fechou sozinha (${d.motivo}): vou ler a conta${d.eh_acao ? ", pensando mais leve (é uma ação, não análise)" : " inteira"}`);
    return { ehAcao: d.eh_acao };
  }
  const o = d.ordem;
  const nivelTxt = o.alvo.nivel === "campanha" ? "a campanha" : o.alvo.nivel === "conjunto" ? "o conjunto" : "o anúncio";
  const verbo = o.tipo === "pausar" ? "Pausando" : o.tipo === "ativar" ? "Preparando a ativação de" : o.tipo === "renomear" ? "Renomeando" : "Mudando a verba de";
  await e.andamento.passo("executando", `${verbo} ${nivelTxt} ${o.alvo.nome}: relendo na Meta, fazendo e conferindo`);
  const exec = await executarPedidoNaConta(servico, e.clientId, {
    tipo: o.tipo,
    nivel: o.alvo.nivel,
    meta_id: o.alvo.meta_id,
    nome_atual: o.alvo.nome,
    nome_novo: o.nome_novo,
    orcamento_diario_brl: o.orcamento_diario_brl,
    motivo: `Ordem direta da equipe: "${semTravessao(e.mensagem).slice(0, 200)}"`,
    id: "i1",
    soSeSeguro: true,
  });
  const item: ItemDaAcaoNaConta = exec.preparado ? exec.item : { ...exec.item, auto: true };
  const r = item.resultado;
  const mensagemId = crypto.randomUUID();
  let texto: string;
  if (exec.preparado) {
    texto = `Preparei: ${o.tipo === "ativar" ? `ativar ${nivelTxt} ${o.alvo.nome}` : `mudar a verba diária de ${nivelTxt} ${o.alvo.nome} de ${brlDaAcao(item.de ? item.de.orcamento_diario_brl : null)} para ${brlDaAcao(item.para ? item.para.orcamento_diario_brl ?? null : null)}`}. Como isso aumenta o gasto, falta o seu Confirmar aqui embaixo. Li na Meta agora: ${estadoEmTexto(item.de, o.tipo)}.`;
  } else if (r && r.ok) {
    texto = `Feito. ${resumoDoItemFeito(item)} Conferi na Meta às ${horaDeSaoPaulo(r.relido_em || r.feito_em)}: ${estadoEmTexto(r.depois, o.tipo)}. Para voltar, use o Voltar este no cartão.`;
  } else {
    texto = `Não fiz: ${(r && r.motivo) || "a Meta recusou."} Nada mudou na conta.`;
  }
  const acoes: AcoesDaConta = { tipo: "acoes_conta", resumo: texto.slice(0, 300), itens: [item], ignorados: [], gestao: exec.gestao, modo: "real", caminho: caminhoDasAcoes(e.clientId, [item]) };
  await registrarMensagens(servico, e.conversaId, e.clientId, [{ id: mensagemId, papel: "agente", conteudo: texto, anexos: [acoes] }]);
  if (r) await registrarFeitosDoAgente(servico, chamador, e.clientId, mensagemId, [item]);
  if (r && r.ok) esquecerContextoDoCliente(e.clientId);
  await e.andamento.passo("pronto", exec.preparado ? "Pronto: espera o seu Confirmar" : r && r.ok ? `Feito e conferido na Meta às ${horaDeSaoPaulo(r.relido_em || r.feito_em)}` : `Não deu: ${(r && r.motivo) || "a Meta recusou"}`, { fim: true, erro: r && !r.ok ? r.motivo ?? null : null });
  return json({
    conversa_id: e.conversaId,
    mensagem_id: mensagemId,
    resposta: texto,
    estrategia: null,
    markdown: texto,
    acoes,
    feitas_sozinho: r && r.ok ? 1 : 0,
    pediu_para_fazer: true,
    ordem_direta: { tipo: o.tipo, alvo_por: o.alvo_por, prob_ordem: o.prob_ordem, prob_alvo: o.prob_alvo, preparado: exec.preparado },
    numeros: null,
    tempo_ms: Date.now() - e.inicioDoPedido,
    custo_usd: custo,
  });
}

/**
 * pacote_otimizacao_dados { client_id, dias? } -> tudo o que o pacote do agente
 * externo leva além da conta ao vivo: contexto do cliente e da marca, oferta,
 * briefing, evolução, criativos da Mesa Ads, a última estratégia do agente
 * sênior e as regras (política da Meta, botões, estilos, objetivos). Grátis e sem IA.
 */
async function pacoteOtimizacaoDados(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const clientId = String(corpo.client_id ?? "");
  await exigirAcessoAoCliente(chamador, clientId);
  const [c, conversaId] = await Promise.all([
    contextoDoAgenteSenior(servico, clientId, corpo),
    conversaDoAgenteSenior(servico, clientId, null, null),
  ]);
  const mensagens = conversaId ? await mensagensDoAgenteSenior(servico, conversaId, 30) : [];
  const ultima = mensagens.slice().reverse().find((m) => m.estrategia);
  return json({
    cliente: c.ctx.cliente,
    periodo: c.conta.periodo,
    contexto: contextoEmJson(c, null, null),
    estrategia: ultima?.estrategia ?? null,
    estrategia_markdown: ultima?.conteudo ?? null,
    estrategia_em: ultima?.criado_em ?? null,
    regras: {
      politicas_meta: POLITICAS_META,
      honestidade: REGRAS_DE_HONESTIDADE,
      ctas_meta: CTAS_META,
      estilos_visuais: ESTILOS_VISUAIS.map((e) => ({ id: e.id, nome: e.nome, quando_usar: e.quando_usar })),
      objetivos: OBJETIVOS_DE_CAMPANHA.map((o) => ({ id: o.id, nome: o.nome, objetivo_meta: o.objetivo_meta, evento_otimizacao: o.evento_otimizacao, metrica_que_decide: o.metrica_que_decide })),
      estrategia_de_conta: ESTRATEGIA_SENIOR_DE_CONTA,
      corte_e_escala: REGRAS_DE_CORTE_E_ESCALA,
      formato_do_criativo: FORMATOS.map((f) => ({ formato: f, regras: regrasDoCriativo(f) })),
    },
    custo_usd: 0,
  });
}

// ---- ações do agente sênior na conta (pedido do dono em 25/09; acoes-conta.ts)

const PRINCIPAL_MESA_ADS = "mesa:mesa-ads";
const STATUS_APROVADOS = ["pronto", "no_ar", "pausado"];

/**
 * Token de anúncios do cliente (conta própria primeiro, depois o da carteira),
 * pela mesma porta estreita da Biblioteca (só a chave de serviço chama). Fica
 * no servidor: vai direto para o grafo da Meta e nunca para a resposta.
 */
async function tokenDeAnuncios(servico: SupabaseClient, clientId: string): Promise<string | null> {
  const { data, error } = await servico.rpc("ads_token_para_biblioteca", { _client_id: clientId });
  if (error) return null;
  return typeof data === "string" && data.trim() ? data.trim() : null;
}

type Gestao = { disponivel: boolean; motivo: string | null; faltam: string[]; escopos: string[] | null; conferido_em: string | null; tem_token: boolean; guardada: boolean; diagnostico?: Record<string, unknown> | null };
type AcessoDeGestao = { grafo: GrafoMeta | null; gestao: Gestao };

/** A conferência guardada no banco vale 6 h; a da memória da função, 10 min (sem o SQL X2). */
const VALIDADE_DA_CONFERENCIA_MS = 6 * 3600_000;
const conferenciasEmMemoria = new CacheCurto<{ escopos: string[] | null; em: string }>(10 * 60_000);
/** Bloqueio por conta (conta não marcada no login ou perfil só de análise), lido junto da conferência. */
type LeituraDasContas = { motivo: string | null; diagnostico: Record<string, unknown> | null };
const bloqueiosEmMemoria = new CacheCurto<LeituraDasContas>(10 * 60_000);

/** Confere as contas de anúncio do cliente (até 3): a primeira que bloqueia a gestão dá o motivo. */
async function bloqueioNasContas(servico: SupabaseClient, token: string, grafo: GrafoMeta, clientId: string): Promise<LeituraDasContas> {
  const contas = [...(await contasMetaDoCliente(servico, clientId))].slice(0, 3);
  if (!contas.length) return { motivo: null, diagnostico: null };
  const debug = await lerDebugDoToken(token);
  const dados = (debug && typeof debug.data === "object" ? debug.data : {}) as Record<string, unknown>;
  // O que a Meta diz do acesso, sem o token: tipo, escopos por conta e tarefas do perfil.
  const diagnostico: Record<string, unknown> = {
    tipo: dados.type ?? null,
    valido: dados.is_valid ?? null,
    escopos_por_alvo: Array.isArray(dados.granular_scopes) ? (dados.granular_scopes as Record<string, unknown>[]).map((g) => ({ escopo: g.scope, alvos: Array.isArray(g.target_ids) ? g.target_ids : null })) : null,
    contas: [] as Record<string, unknown>[],
  };
  let motivo: string | null = null;
  for (const id of contas) {
    const conta = await grafo.ler(`act_${id}`, "name,user_tasks,account_status,business{id,name}").catch((e) => (registrarFalha("mesa-ads: leitura na Meta falhou", e), null));
    (diagnostico.contas as Record<string, unknown>[]).push({ id, nome: conta?.name ?? null, tarefas: conta?.user_tasks ?? null, status: conta?.account_status ?? null, empresa: conta?.business ?? null, lida: !!conta });
    motivo = motivo ?? bloqueioDaGestaoNaConta(debug, conta, id);
  }
  return { motivo, diagnostico };
}

/** Token do cliente para a gestão: com o id e a última conferência (SQL X2); sem ele, o da Biblioteca. */
async function tokenDeGestao(servico: SupabaseClient, clientId: string | null): Promise<{ token: string | null; tokenId: string | null; escopos: string[] | null; conferidoEm: string | null; guardada: boolean }> {
  const { data, error } = await servico.rpc("ads_token_de_gestao", { _client_id: clientId });
  if (!error) {
    const linha = (Array.isArray(data) ? data[0] : data) as { token_id?: string; token?: string; escopos?: string[] | null; conferido_em?: string | null } | null;
    const token = linha && typeof linha.token === "string" && linha.token.trim() ? linha.token.trim() : null;
    return { token, tokenId: linha?.token_id ?? null, escopos: Array.isArray(linha?.escopos) ? linha!.escopos! : null, conferidoEm: linha?.conferido_em ?? null, guardada: true };
  }
  // Sem o SQL X2: mesma porta da Biblioteca (a carteira vale para /anuncios sem cliente).
  const token = await tokenDeAnuncios(servico, clientId ?? "00000000-0000-0000-0000-000000000000");
  return { token, tokenId: null, escopos: null, conferidoEm: null, guardada: false };
}

/**
 * O grafo da Meta com o token do cofre e a gestão (ads_management). Sem
 * `conferir`, usa a última conferência guardada (6 h) ou a da memória (10
 * min), para a tela não perguntar à Meta a cada abertura; com `conferir`,
 * pergunta a /me/permissions e guarda o resultado.
 */
// ---- "otimizar" na conta (frente AD4, 28/09): régua em código + Jev, troca pelo acervo com Confirmar

/**
 * O acervo da Mesa Ads que o agente da conta enxerga: cada criativo com arte,
 * status (enviado para a conta = pronto, no ar ou pausado), ângulo do plano,
 * copy e a nota do Jev da produção. Só leitura.
 */
async function acervoDaConta(servico: SupabaseClient, clientId: string): Promise<CriativoDoAcervo[]> {
  const { data } = await servico.from("ads_criativos").select("id, nome, formato, status, ad_id, trabalho_id, plano_id, angulo_id, copy").eq("client_id", clientId).order("criado_em", { ascending: false }).limit(120);
  const lista = (data as { id: string; nome: string | null; formato: string; status: string | null; ad_id: string | null; trabalho_id: string | null; plano_id: string | null; angulo_id: string | null; copy: Record<string, unknown> | null }[] | null) ?? [];
  if (!lista.length) return [];
  const idsT = [...new Set(lista.map((c) => c.trabalho_id).filter((x): x is string => !!x))];
  const idsP = [...new Set(lista.map((c) => c.plano_id).filter((x): x is string => !!x))];
  const [ts, ps] = await Promise.all([
    idsT.length ? servico.from("estudio_trabalhos").select("id, cards, direcao").eq("client_id", clientId).in("id", idsT) : Promise.resolve({ data: [] as unknown[] }),
    idsP.length ? servico.from("ads_planos").select("id, nome, angulos").eq("client_id", clientId).in("id", idsP) : Promise.resolve({ data: [] as unknown[] }),
  ]);
  const arte = new Map(((ts.data as { id: string; cards: unknown; direcao: unknown }[] | null) ?? []).map((t) => [t.id, arteDoTrabalho(t)]));
  const planos = new Map(((ps.data as { id: string; nome: string; angulos: Angulo[] | null }[] | null) ?? []).map((p) => [p.id, p]));
  return lista.map((c, k) => {
    const plano = c.plano_id ? planos.get(c.plano_id) ?? null : null;
    const angulo = plano && Array.isArray(plano.angulos) ? plano.angulos.find((a) => a && a.id === c.angulo_id) ?? null : null;
    const copy = (c.copy && typeof c.copy === "object" ? c.copy : {}) as Record<string, unknown>;
    const escolha = (copy.escolha && typeof copy.escolha === "object" ? copy.escolha : {}) as Record<string, unknown>;
    const nota = numeroOuNulo(escolha.nota);
    const texto = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
    return {
      id: c.id,
      nome: semTravessao(c.nome || (angulo ? `${angulo.nome} · ${c.formato}` : `Criativo ${k + 1}`)).slice(0, 160),
      formato: c.formato,
      status: String(c.status ?? "rascunho"),
      ad_id: c.ad_id,
      tem_arte: !!(c.trabalho_id && arte.get(c.trabalho_id)),
      angulo: angulo ? { nome: angulo.nome, hipotese: angulo.hipotese || null, promessa: angulo.gancho_verbal || null } : null,
      plano: plano ? plano.nome : null,
      copy: { texto_principal: texto(copy.texto_principal), titulo: texto(copy.titulo), descricao: texto(copy.descricao) },
      nota_copy: nota,
      melhor: numeroOuNulo(escolha.posicao) === 1 && (numeroOuNulo(escolha.de) ?? 0) > 1,
    };
  });
}

/**
 * O "otimizar" pedido na conversa do agente sênior: lê a conta (7 dias), a
 * régua (rotina: dono, plano, briefing, conta, nicho), julga cada anúncio
 * ativo em código, pergunta ao Jev (uma chamada) e devolve o plano de trocas
 * como cartão com Confirmar (nada é escrito aqui). Sem o modelo pesado: rápido
 * e barato (só o Jev).
 */
async function otimizarNaConversa(
  servico: SupabaseClient,
  e: { clientId: string; conversaId: string; andamento: Andamento; cobranca: { clientId: string; referencia: { tipo: string; id: string }; criadoPor: string }; inicioDoPedido: number; nichoPedido?: unknown },
): Promise<Response> {
  await e.andamento.passo("lendo", `Lendo os anúncios ativos (${DIAS_DO_OTIMIZAR} dias), a régua e o acervo`);
  const [conta, acervo, briefing, rotina, planosQ, ctx] = await Promise.all([
    lerContaAoVivo(servico, e.clientId, DIAS_DO_OTIMIZAR),
    acervoDaConta(servico, e.clientId),
    carregarBriefing(servico, e.clientId).catch((e) => (registrarFalha("mesa-ads: carregarBriefing falhou", e), null)),
    lerLinhaDaRotina(servico, e.clientId),
    servico.from("ads_planos").select("*").eq("client_id", e.clientId).in("status", ["em_teste", "aprovado"]).order("atualizado_em", { ascending: false }).limit(1),
    montarContextoAds(servico, e.clientId, null),
  ]);
  const achado = await nichoDoCliente(ctx, briefing, e.cobranca, e.nichoPedido);
  const plano = (((planosQ.data as Plano[] | null) ?? [])[0]) ?? null;
  const retrato = retratoDaContaAoVivo(conta);
  const referencia = referenciaDoNicho(achado.nicho ? achado.nicho.id : null, retrato.objetivo_tipo);
  const { limites, fontes } = limitesEfetivos({
    dono: configDaLinha(rotina).limites,
    custoDaFinanca: custoAlvoDasFinancas((await lerMemoriaDaConta(servico, e.clientId)).financas, retrato.objetivo_tipo),
    custoDoPlano: custoDoPlanoDeTeste(plano ? { ...plano, angulos: Array.isArray(plano.angulos) ? plano.angulos : [] } : null),
    custoDoBriefing: numeroOuNulo((briefing?.objetivo ?? {}).custo_toleravel_brl),
    custoMedioDaConta: retrato.totais.custo_por_resultado,
    resultadosDaConta: retrato.totais.resultados,
    referencia,
  });
  const anuncios: AnuncioDaConta[] = conta.anuncios.map((a) => ({
    ad_id: a.ad_id, nome: a.nome, status: a.status, campanha: a.campanha, conjunto: a.conjunto, conjunto_id: a.conjunto_id ?? null, formato: a.formato,
    metricas: {
      gasto: a.metricas.gasto, impressoes: a.metricas.impressoes, resultados: a.metricas.resultados, custo_por_resultado: a.metricas.custo_por_resultado,
      ctr_saida_pct: a.metricas.ctr_saida_pct, cpc: a.metricas.cpc, cpm: a.metricas.cpm, frequencia_media: a.metricas.frequencia_media, dias: a.metricas.dias,
      resultado_rotulo: (a.metricas as { resultado_rotulo?: string | null }).resultado_rotulo ?? null,
    },
    tendencia: a.tendencia ?? null,
    titulo: a.titulo ?? null,
    corpo: a.corpo ?? null,
    criativo: a.criativo ? { id: a.criativo.id, nome: a.criativo.nome } : null,
  }));
  const regua = reguaDaConta(anuncios, limites, fontes);
  const julgados = julgarConta(anuncios, regua);
  const adsAtivos = new Set(anuncios.filter((a) => String(a.status).toUpperCase() === "ACTIVE").map((a) => a.ad_id));
  const candidatos = candidatosDoAcervo(acervo, adsAtivos);
  const regras = regrasQueValem(configDaLinha(rotina).regras, hojeSaoPaulo());
  const barrado = (a: AnuncioDaConta) => {
    const r = regraQueBarra("trocar_criativo", { meta_id: a.ad_id, campanha_id: (conta.anuncios.find((x) => x.ad_id === a.ad_id) || { campaign_id: null }).campaign_id ?? null, conjunto_id: a.conjunto_id }, regras);
    return r ? r.texto : null;
  };

  let answers: Record<string, RespostaJev> | null = null;
  let custo = achado.custo;
  const perguntas = perguntasDoOtimizar(julgados, candidatos, regua, { nicho: achado.nicho ? achado.nicho.nome : null, objetivo: typeof (briefing?.objetivo ?? {}).acao === "string" ? String((briefing?.objetivo ?? {}).acao) : null, resultado_principal: retrato.resultado_rotulo });
  if (Object.keys(perguntas.questions).length) {
    await e.andamento.passo("pensando", `O Jev julga ${perguntas.julgados.length} ${perguntas.julgados.length === 1 ? "anúncio" : "anúncios"} e escolhe no acervo (${candidatos.length} ${candidatos.length === 1 ? "candidato" : "candidatos"})`);
    try {
      const r = await jevPerguntar({ state: perguntas.state, questions: perguntas.questions });
      const cobrado = await cobrarJev(r, { clientId: e.clientId, tarefa: TAREFA, referencia: e.cobranca.referencia, criadoPor: e.cobranca.criadoPor });
      custo = arred6(custo + (cobrado ? cobrado.custoUsd : 0));
      answers = r.answers;
    } catch (err) {
      console.error("[mesa-ads] otimizar: Jev falhou", { erro: err instanceof JevErro ? err.codigo : "desconhecido" });
      answers = null;
    }
  } else {
    // Nada com janela para julgar: sem Jev e sem troca (o texto diz o porquê).
    answers = {};
  }
  const plano2 = decidirOtimizacao(julgados, candidatos, answers, barrado);
  const texto = textoDoOtimizar(plano2, conta.periodo, regua);

  let acoes: AcoesDaConta | null = null;
  if (plano2.trocas.length) {
    const brutas: AcoesDaConta = {
      tipo: "acoes_conta",
      resumo: `${plano2.trocas.length} ${plano2.trocas.length === 1 ? "troca pronta" : "trocas prontas"} para você confirmar: anúncio novo no mesmo conjunto com o criativo do acervo e o antigo pausado. Nada muda antes do Confirmar.`,
      itens: plano2.trocas.map((t, k) => ({
        id: `i${k + 1}`,
        tipo: "trocar_anuncio" as const,
        na_meta: true,
        alvo: { ref: `n${k + 1}`, nivel: "anuncio" as const, meta_id: t.anuncio.ad_id, nome: semTravessao(t.anuncio.nome || `Anúncio ${t.anuncio.ad_id}`).slice(0, 160) },
        criativo: { ref: `a${k + 1}`, id: t.candidato.id, nome: t.candidato.nome },
        texto: null,
        variacao_pct: null,
        motivo: semTravessao(t.motivo).slice(0, 900),
        de: null,
        para: { status: "PAUSED" as const },
        limitado: false,
        indisponivel: null,
        troca: {
          numeros: {
            periodo: conta.periodo ?? null,
            gasto: t.anuncio.metricas.gasto,
            impressoes: t.anuncio.metricas.impressoes,
            resultados: t.anuncio.metricas.resultados,
            resultado_rotulo: t.anuncio.metricas.resultado_rotulo || retrato.resultado_rotulo,
            custo_por_resultado: t.anuncio.metricas.custo_por_resultado,
            ctr_link_pct: t.anuncio.metricas.ctr_saida_pct,
            cpc: t.anuncio.metricas.cpc,
            frequencia: (t.anuncio.tendencia && t.anuncio.tendencia.frequencia) ?? t.anuncio.metricas.frequencia_media,
          },
          regua: { ctr_minimo_pct: regua.ctr_minimo_pct, ctr_mediana_pct: regua.ctr_mediana_pct, custo_alvo_brl: regua.custo_alvo_brl, fonte_do_alvo: fonteDoAlvoEmTexto(regua.fonte_do_alvo) },
          problemas: t.problemas,
          jev: { saude: t.saude, prob_candidato: t.prob, nota_copy_atual: t.nota_copy_atual },
          candidato: { id: t.candidato.id, nome: t.candidato.nome, angulo: t.candidato.angulo ? t.candidato.angulo.nome : null, formato: t.candidato.formato },
          copy: t.copy,
          sincronizado_em: conta.atualizado_em ?? null,
        },
      })),
      ignorados: [],
      gestao: null,
    };
    await e.andamento.passo("executando", "Lendo cada anúncio na Meta para a prova do antes (nada é escrito)");
    acoes = await prepararAcoesDaConta(servico, e.clientId, brutas, { conta, teto: configDaLinha(rotina).teto_diario_brl });
  }
  const mensagemId = crypto.randomUUID();
  const resumoDaOtimizacao = {
    tipo: "otimizacao",
    periodo: conta.periodo,
    sincronizado_em: conta.atualizado_em ?? null,
    regua,
    avaliados: plano2.avaliados,
    jev_ok: plano2.jev_ok,
    candidatos: candidatos.length,
  };
  await registrarMensagens(servico, e.conversaId, e.clientId, [{ id: mensagemId, papel: "agente", conteudo: texto, anexos: [resumoDaOtimizacao, ...(acoes ? [acoes] : [])] }]);
  await e.andamento.passo("pronto", plano2.trocas.length ? `Pronto: ${plano2.trocas.length} ${plano2.trocas.length === 1 ? "troca espera" : "trocas esperam"} o seu Confirmar` : "Pronto: nada a trocar", { fim: true });
  return json({
    conversa_id: e.conversaId,
    mensagem_id: mensagemId,
    resposta: texto,
    estrategia: null,
    markdown: texto,
    acoes,
    otimizacao: resumoDaOtimizacao,
    feitas_sozinho: 0,
    pediu_para_fazer: false,
    numeros: numerosVistos(conta),
    nicho: achado.nicho ? { id: achado.nicho.id, nome: achado.nicho.nome } : null,
    tempo_ms: Date.now() - e.inicioDoPedido,
    custo_usd: custo,
    jev_erro: plano2.jev_ok ? achado.jev_erro : "jev_indisponivel",
  });
}

async function acessoDeGestao(servico: SupabaseClient, clientId: string | null, opcoes: { conferir?: boolean } = {}): Promise<AcessoDeGestao> {
  const t = await tokenDeGestao(servico, clientId);
  if (!t.token) {
    return {
      grafo: null,
      gestao: { disponivel: false, motivo: "Não há acesso de anúncios no cofre para este cliente. Conecte a conta de anúncios com permissão de gestão.", faltam: ["ads_read", "ads_management"], escopos: null, conferido_em: null, tem_token: false, guardada: t.guardada },
    };
  }
  const grafo = grafoDaMeta(t.token);
  let escopos = t.escopos;
  let em = t.conferidoEm;
  if (opcoes.conferir || !conferenciaValida(em, Date.now(), VALIDADE_DA_CONFERENCIA_MS)) {
    const chave = t.tokenId ?? `cliente:${clientId ?? "carteira"}`;
    if (opcoes.conferir) conferenciasEmMemoria.esquecer(chave);
    const lida = await conferenciasEmMemoria.obter(chave, async () => {
      const bruto = await grafo.ler("me/permissions", "permission,status").catch((e) => (registrarFalha("mesa-ads: leitura na Meta falhou", e), null));
      const concedidos = escoposConcedidos(bruto);
      if (concedidos && t.tokenId) await servico.rpc("ads_token_registrar_escopos", { _token_id: t.tokenId, _escopos: concedidos });
      return { escopos: concedidos, em: new Date().toISOString() };
    });
    escopos = lida.escopos;
    em = lida.em;
  }
  const g = gestaoDosEscopos(escopos);
  if (g.disponivel && clientId) {
    // O escopo no token não basta: a conta precisa ter sido marcada no login e o perfil precisa poder anunciar.
    const chaveDaConta = `${t.tokenId ?? "cliente"}:${clientId}`;
    if (opcoes.conferir) bloqueiosEmMemoria.esquecer(chaveDaConta);
    // Uma leitura a cada 10 min por cliente (conta + debug_token); Conferir agora lê de novo.
    const token = t.token;
    const leitura = await bloqueiosEmMemoria.obter(chaveDaConta, () => bloqueioNasContas(servico, token, grafo, clientId)).catch((e) => (registrarFalha("mesa-ads: leitura dos bloqueios das contas falhou", e), ({ motivo: null, diagnostico: null })));
    if (leitura.motivo) return { grafo, gestao: { disponivel: false, motivo: leitura.motivo, faltam: [], escopos, conferido_em: em, tem_token: true, guardada: t.guardada, diagnostico: leitura.diagnostico } };
    if (leitura.diagnostico) return { grafo, gestao: { ...g, escopos, conferido_em: em, tem_token: true, guardada: t.guardada, diagnostico: leitura.diagnostico } };
  }
  return { grafo, gestao: { ...g, escopos, conferido_em: em, tem_token: true, guardada: t.guardada } };
}

/**
 * gestao_status { client_id?, conferir? } -> { gestao, custo_usd: 0 }
 * Situação da gestão de campanhas (a tela "Ativar gestão"): disponível ou
 * exatamente o que falta, com a hora da última conferência. Sem client_id
 * (tela /anuncios), o token da carteira. Grátis.
 */
async function gestaoStatus(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const clientId = corpo.client_id ? String(corpo.client_id) : null;
  if (clientId) await exigirAcessoAoCliente(chamador, clientId);
  const acesso = await acessoDeGestao(servico, clientId, { conferir: corpo.conferir === true });
  return json({ gestao: acesso.gestao, custo_usd: 0 });
}

/** Números das contas de anúncio da Meta ligadas ao cliente (sem "act_"): toda escrita confere contra elas. */
async function contasMetaDoCliente(servico: SupabaseClient, clientId: string): Promise<Set<string>> {
  const { data } = await servico.from("external_accounts").select("external_id").eq("client_id", clientId).eq("platform", "meta_ads");
  return new Set(((data as { external_id: string | null }[] | null) ?? []).map((c) => String(c.external_id ?? "").replace(/^act_/, "")).filter(Boolean));
}

/** Criativos da Mesa Ads para as ações, com "arte aprovada" (entregue ou status pronto, no ar ou pausado com arte). */
async function criativosParaAcoes(servico: SupabaseClient, clientId: string, planoId?: string | null) {
  let q = servico.from("ads_criativos").select("id, nome, formato, ad_id, trabalho_id, status, plano_id").eq("client_id", clientId);
  // Frente TR: só os do plano (a montagem da campanha do plano de teste).
  if (planoId) q = q.eq("plano_id", planoId);
  const { data } = await q.order("criado_em", { ascending: false }).limit(60);
  const lista = (data as { id: string; nome: string | null; formato: string; ad_id: string | null; trabalho_id: string | null; status: string | null; plano_id: string | null }[] | null) ?? [];
  const ids = [...new Set(lista.map((c) => c.trabalho_id).filter((x): x is string => !!x))];
  const { data: ts } = ids.length
    ? await servico.from("estudio_trabalhos").select("id, cards, direcao").eq("client_id", clientId).in("id", ids)
    : { data: [] as { id: string; cards: unknown; direcao: unknown }[] };
  const arte = new Map(((ts as { id: string; cards: unknown; direcao: unknown }[] | null) ?? []).map((t) => [t.id, arteDoTrabalho(t)]));
  return lista.map((c) => {
    const a = c.trabalho_id ? arte.get(c.trabalho_id) ?? null : null;
    return { id: c.id, nome: c.nome, formato: c.formato, ad_id: c.ad_id, plano_id: c.plano_id ?? null, tem_arte: !!a && (a.bucket === "files" || STATUS_APROVADOS.indexOf(String(c.status ?? "")) >= 0) };
  });
}

/**
 * Fotografia das ações da Meta na hora da proposta: o estado lido vira o
 * "antes" (e o orçamento é recalculado sobre o real, com o teto). Sem
 * ads_management, modo ensaio (marcarEnsaio): a lista fica igual, com antes e
 * depois quando o token lê, e a tela mostra "Seria feito assim".
 */
async function prepararAcoesDaConta(
  servico: SupabaseClient,
  clientId: string,
  acoesBrutas: AcoesDaConta | null,
  extra: { plano?: Plano | null; conta?: Awaited<ReturnType<typeof lerContaAoVivo>>; teto?: number | null } = {},
): Promise<AcoesDaConta | null> {
  if (!acoesBrutas) return null;
  // Frente TR: a montagem ganha os criativos aprovados do plano, o anúncio modelo e a verba (ou o que falta).
  const acoes = await completarMontagensDoPlano(servico, clientId, acoesBrutas, extra);
  if (!acoes.itens.some((i) => i.na_meta)) return acoes;
  const acesso = await acessoDeGestao(servico, clientId);
  const gestao = { disponivel: acesso.gestao.disponivel, motivo: acesso.gestao.motivo };
  if (!acesso.grafo) return marcarEnsaio(acoes, gestao);
  const grafo = acesso.grafo;
  const itens = await Promise.all(acoes.itens.map(async (i) => {
    if (!i.na_meta || !i.alvo) return i;
    const lido = await grafo.ler(i.alvo.meta_id, CAMPOS_DO_ESTADO(i.alvo.nivel)).catch((e) => (registrarFalha("mesa-ads: leitura na Meta falhou", e), null));
    return fotografar(i, estadoLido(lido));
  }));
  return marcarEnsaio({ ...acoes, itens }, gestao);
}

/** O que o agente viu: números do código, com o período e a hora da coleta (a tela mostra a fonte). */
function numerosVistos(conta: Awaited<ReturnType<typeof lerContaAoVivo>>) {
  const t = conta.totais;
  const cmp = conta.comparacao as Record<string, unknown> | null;
  return {
    fonte: "Meta Ads, coletado pelo painel",
    periodo: conta.periodo,
    atualizado_em: conta.atualizado_em,
    gasto: t.gasto,
    resultados: t.resultados,
    resultado_rotulo: t.resultado_rotulo,
    custo_por_resultado: t.custo_por_resultado,
    ctr_link_pct: t.ctr_saida_pct,
    cpm: t.cpm,
    frequencia: t.frequencia_media,
    comparacao: cmp ? { gasto_pct: cmp.gasto_pct ?? null, resultados_pct: cmp.resultados_pct ?? null, custo_por_resultado_pct: cmp.custo_por_resultado_pct ?? null } : null,
    mix: conta.mix_objetivos.por_grupo.slice(0, 4).map((g) => ({ rotulo: g.rotulo, pct: g.pct, gasto: g.gasto, resultados: g.resultados })),
    alertas: conta.mix_objetivos.alertas.slice(0, 2),
    anuncios_ativos: conta.anuncios.filter((a) => a.status === "ACTIVE").length,
  };
}

/** Mensagem do agente sênior com o anexo pedido, o acesso conferido e o jeito de regravar o anexo. */
async function anexoDaMensagemDoAgente(servico: SupabaseClient, chamador: Chamador, mensagemId: unknown, tipo: "acoes_conta" | "estrategia") {
  const id = String(mensagemId ?? "");
  if (!UUID.test(id)) throw new ErroHttp(400, "mensagem_invalida", "mensagem_id precisa ser um UUID.");
  const { data: msg, error } = await servico.from("agente_mensagens").select("id, client_id, conversa_id, anexos").eq("id", id).maybeSingle();
  if (error) throw new ErroHttp(503, "mensagem_indisponivel", "Não foi possível ler a mensagem do agente.");
  if (!msg) throw new ErroHttp(404, "mensagem_inexistente", "Mensagem não encontrada.");
  const m = msg as { id: string; client_id: string; conversa_id: string; anexos: unknown };
  await exigirAcessoAoCliente(chamador, m.client_id);
  const anexos = Array.isArray(m.anexos) ? (m.anexos as Record<string, unknown>[]) : [];
  const i = anexos.findIndex((a) => a && a.tipo === tipo);
  if (i < 0) throw new ErroHttp(404, "anexo_inexistente", tipo === "acoes_conta" ? "Esta mensagem não tem ações na conta." : "Esta mensagem não tem a estratégia do agente.");
  const gravar = async (novo: Record<string, unknown>) => {
    // Relê os anexos logo antes: outra gravação na mesma mensagem (o plano criado por um item) não se perde.
    const { data: fresca } = await servico.from("agente_mensagens").select("anexos").eq("id", m.id).maybeSingle();
    const atuais = Array.isArray((fresca as { anexos?: unknown } | null)?.anexos) ? ((fresca as { anexos: Record<string, unknown>[] }).anexos) : anexos;
    const lista = atuais.slice();
    const k = lista.findIndex((a) => a && a.tipo === tipo);
    if (k >= 0) lista[k] = novo;
    else lista.push(novo);
    const { error: e } = await servico.from("agente_mensagens").update({ anexos: lista }).eq("id", m.id).eq("client_id", m.client_id);
    if (e) throw new ErroHttp(503, "mensagem_nao_salva", "A ação foi feita, mas o registro na conversa não foi salvo. Recarregue a tela antes de repetir.");
    return novo;
  };
  return { m, anexo: anexos[i], gravar };
}

/** Arte (base64) e copy do criativo da Mesa, para subir como anúncio novo. */
async function apoioDoCriativo(servico: SupabaseClient, clientId: string, criativoId: string) {
  const c = await carregarCriativo(servico, criativoId).catch((e) => (registrarFalha("mesa-ads: carregarCriativo falhou", e), null));
  if (!c || c.client_id !== clientId) return null;
  const { data: t } = c.trabalho_id
    ? await servico.from("estudio_trabalhos").select("id, cards, direcao").eq("id", c.trabalho_id).eq("client_id", clientId).maybeSingle()
    : { data: null };
  const arte = arteDoTrabalho(t as { cards?: unknown; direcao?: unknown } | null);
  const copy = c.copy ?? {};
  return {
    nome: c.nome || "Criativo da Mesa Ads",
    copy: {
      texto_principal: typeof copy.texto_principal === "string" ? copy.texto_principal : null,
      titulo: typeof copy.titulo === "string" ? copy.titulo : null,
      descricao: typeof copy.descricao === "string" ? copy.descricao : null,
    },
    imagemBase64: async () => {
      if (!arte) return null;
      const { data, error } = await servico.storage.from(arte.bucket).download(arte.caminho);
      if (error || !data) return null;
      const b = new Uint8Array(await data.arrayBuffer());
      if (b.byteLength > 8 * 1024 * 1024) return null;
      let s = "";
      for (let k = 0; k < b.length; k += 0x8000) s += String.fromCharCode(...b.subarray(k, k + 0x8000));
      return btoa(s);
    },
  };
}

/** Projeto ativo do cliente (a tarefa e o post da agenda sempre têm projeto). */
async function projetoAtivo(servico: SupabaseClient, clientId: string): Promise<string | null> {
  const { data } = await servico.from("projects").select("id, status, updated_at").eq("client_id", clientId).is("deleted_at", null).order("updated_at", { ascending: false }).limit(20);
  const fechados = ["done", "completed", "concluido", "concluded", "cancelled", "canceled", "cancelado", "archived", "arquivado"];
  const p = ((data as { id: string; status: string | null }[] | null) ?? []).find((x) => fechados.indexOf(String(x.status ?? "").toLowerCase()) < 0);
  return p ? p.id : null;
}

/**
 * Cria o plano de teste já preenchido a partir da estratégia de uma mensagem
 * (plano_do_agente e o item plano_de_teste). Idempotente: a mensagem guarda o
 * plano criado e o segundo clique devolve o mesmo.
 */
async function criarPlanoDoAgente(servico: SupabaseClient, chamador: Chamador, mensagemId: unknown): Promise<{ plano: Plano; lacunas: string[]; ja_existia: boolean }> {
  const { m, anexo, gravar } = await anexoDaMensagemDoAgente(servico, chamador, mensagemId, "estrategia");
  if (typeof anexo.plano_criado_id === "string" && UUID.test(anexo.plano_criado_id)) {
    const existente = await carregarPlano(servico, anexo.plano_criado_id).catch((e) => (registrarFalha("mesa-ads: carregarPlano falhou", e), null));
    if (existente && existente.client_id === m.client_id) return { plano: existente, lacunas: Array.isArray(existente.estrutura.lacunas) ? existente.estrutura.lacunas as string[] : [], ja_existia: true };
  }
  const e = anexo.estrategia && typeof anexo.estrategia === "object" ? anexo.estrategia as Record<string, unknown> : null;
  if (!e) throw new ErroHttp(404, "estrategia_inexistente", "Esta mensagem não tem a estratégia do agente.");
  const numeros = (anexo.numeros && typeof anexo.numeros === "object" ? anexo.numeros : {}) as Record<string, unknown>;
  const periodo = (numeros.periodo && typeof numeros.periodo === "object" ? numeros.periodo : {}) as Record<string, unknown>;
  const briefing = await carregarBriefing(servico, m.client_id).catch((e) => (registrarFalha("mesa-ads: carregarBriefing falhou", e), null));
  const gasto = numeroOuNulo(numeros.gasto);
  const dias = numeroOuNulo(periodo.dias);
  const re = (e.reestruturacao && typeof e.reestruturacao === "object" ? e.reestruturacao : {}) as Record<string, unknown>;
  const montado = planoDeTesteDaEstrategia({
    reestruturacao: {
      objetivo: typeof re.objetivo === "string" ? re.objetivo : null,
      campanhas: (Array.isArray(re.campanhas) ? re.campanhas : []) as never,
      verba_total_diaria_brl: numeroOuNulo(re.verba_total_diaria_brl),
    },
    proximos_criativos: (Array.isArray(e.proximos_criativos) ? e.proximos_criativos : []) as never,
    plano_de_teste: (e.plano_de_teste && typeof e.plano_de_teste === "object" ? e.plano_de_teste : null) as never,
  }, {
    objetivoDoBriefing: typeof (briefing?.objetivo ?? {}).acao === "string" ? String((briefing?.objetivo ?? {}).acao) : null,
    publicoDoBriefing: typeof (briefing?.publico ?? {}).quem === "string" ? String((briefing?.publico ?? {}).quem) : null,
    custoToleravel: numeroOuNulo((briefing?.objetivo ?? {}).custo_toleravel_brl),
    custoMedioConta: numeroOuNulo(numeros.custo_por_resultado),
    gastoMedioDiario: gasto !== null && dias ? gasto / dias : null,
    hoje: hojeSaoPaulo(),
  });
  const { data, error } = await servico.from("ads_planos").insert({
    client_id: m.client_id,
    briefing_id: briefing?.id ?? null,
    nome: montado.nome,
    status: "rascunho",
    angulos: montado.angulos,
    estrutura: { ...montado.estrutura, mensagem_id: m.id, criado_do_agente_em: new Date().toISOString() },
    pedido: "Montado pelo agente sênior de tráfego a partir da análise da conta.",
    custo_usd: 0,
    criado_por: chamador.userId,
  }).select("*").single();
  if (error || !data) throw new ErroHttp(503, "plano_nao_salvo", "Não foi possível criar o plano de teste.");
  const plano = data as Plano;
  await gravar({ ...anexo, plano_criado_id: plano.id }).catch((e) => (registrarFalha("mesa-ads: gravar falhou", e), null));
  return { plano, lacunas: montado.lacunas, ja_existia: false };
}

/** plano_do_agente { mensagem_id } -> { plano, lacunas, ja_existia, custo_usd: 0 }: o Plano de teste já preenchido, sem IA. */
async function planoDoAgente(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const r = await criarPlanoDoAgente(servico, chamador, corpo.mensagem_id);
  await auditLog({
    correlationId: crypto.randomUUID(), toolName: "mesa_ads_plano_do_agente", origin: PRINCIPAL_MESA_ADS,
    keyId: `${PRINCIPAL_MESA_ADS}:${chamador.userId}`, scopes: ["ads:mesa"],
    input: { client_id: r.plano.client_id, mensagem_id: corpo.mensagem_id, ja_existia: r.ja_existia },
    success: true, statusCode: 200, durationMs: 0, resultRef: r.plano.id,
  });
  return json({ plano: r.plano, lacunas: r.lacunas, ja_existia: r.ja_existia, custo_usd: 0 });
}

/** Itens que não são da Meta: plano de teste, tarefa da equipe, vínculo anúncio x criativo. */
async function executarItemInterno(servico: SupabaseClient, chamador: Chamador, m: { id: string; client_id: string }, i: ItemDaAcaoNaConta): Promise<NonNullable<ItemDaAcaoNaConta["resultado"]>> {
  try {
    if (i.tipo === "plano_de_teste") {
      const r = await criarPlanoDoAgente(servico, chamador, m.id);
      return { ok: true, feito_em: new Date().toISOString(), criado: { plano_id: r.plano.id } };
    }
    if (i.tipo === "tarefa_equipe") {
      const t = await criarTarefaDoGestor(servico, chamador, m.client_id, i.texto || "Tarefa do agente sênior", `${i.motivo || ""}\n\nCriada pelo agente sênior de tráfego (Mesa Ads) com a confirmação da equipe.`.trim());
      return t.tarefa_id ? { ok: true, feito_em: new Date().toISOString(), criado: { tarefa_id: t.tarefa_id }, motivo: t.aviso ?? undefined } : { ok: false, motivo: t.aviso || "A tarefa não foi criada." };
    }
    if (i.tipo === "vincular_criativo" && i.alvo && i.criativo) {
      await vinculoConfirmar(servico, chamador, { client_id: m.client_id, criativo_id: i.criativo.id, ad_id: i.alvo.meta_id });
      return { ok: true, feito_em: new Date().toISOString() };
    }
    return { ok: false, motivo: "Ação desconhecida." };
  } catch (e) {
    return { ok: false, motivo: e instanceof Error ? e.message : "Não foi possível fazer." };
  }
}

/**
 * conta_acao_executar { mensagem_id, itens?: string[], descartar? }: o botão
 * Confirmar da equipe. Cada item: relê o estado na Meta, recusa se mudou
 * desde a proposta, escreve e grava no auditLog. Sem ads_management, os itens
 * da Meta voltam com o motivo (nada é escrito). Dá para desfazer o que tem
 * reverso (conta_acao_desfazer).
 */
async function contaAcaoExecutar(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const { m, anexo, gravar } = await anexoDaMensagemDoAgente(servico, chamador, corpo.mensagem_id, "acoes_conta");
  const acoes = anexo as unknown as AcoesDaConta;
  if (acoes.executada_em) throw new ErroHttp(409, "acao_ja_feita", "Estas ações já foram confirmadas.");
  if (acoes.descartada_em) throw new ErroHttp(409, "acao_descartada", "Estas ações foram canceladas. Peça de novo ao agente.");
  if (corpo.descartar === true) return json({ anexo: await gravar({ ...anexo, descartada_em: new Date().toISOString(), descartada_por: chamador.userId }), custo_usd: 0 });
  // Frente AG3: dois cliques (ou duas abas) não executam duas vezes (montar e duplicar criariam em dobro).
  await travarConfirmacao(servico, m.id, m.client_id);
  try {
    return await executarAcoesConfirmadas(servico, chamador, corpo, m, anexo, acoes, gravar);
  } catch (err) {
    // Falhou no meio: solta a trava (o que foi feito já está no registro da Meta e em "O que o agente fez").
    await soltarTrava(servico, m.id, m.client_id).catch(() => undefined);
    throw err;
  }
}

const TRAVA_DA_CONFIRMACAO_MS = 10 * 60_000;

/** Marca a mensagem como "em execução" só se ninguém marcou antes (update condicional no banco). */
async function travarConfirmacao(servico: SupabaseClient, mensagemId: string, clientId: string) {
  const ler = async () => {
    const { data } = await servico.from("agente_mensagens").select("anexos").eq("id", mensagemId).maybeSingle();
    return Array.isArray((data as { anexos?: unknown } | null)?.anexos) ? ((data as { anexos: Record<string, unknown>[] }).anexos) : [];
  };
  const tentar = async (anexos: Record<string, unknown>[]) => {
    const lista = anexos.map((a) => (a && a.tipo === "acoes_conta" ? { ...a, travada: true, travada_em: new Date().toISOString() } : a));
    const { data, error } = await servico.from("agente_mensagens").update({ anexos: lista }).eq("id", mensagemId).eq("client_id", clientId)
      .not("anexos", "cs", JSON.stringify([{ tipo: "acoes_conta", travada: true }])).select("id");
    if (error) throw new ErroHttp(503, "trava_indisponivel", "Não foi possível começar agora. Tente de novo.");
    return ((data as unknown[] | null) ?? []).length > 0;
  };
  const anexos = await ler();
  if (await tentar(anexos)) return;
  // Trava velha (a função caiu no meio): passado o prazo, pode tentar de novo.
  const atual = anexos.find((a) => a && a.tipo === "acoes_conta") as { travada_em?: string } | undefined;
  const velha = atual && atual.travada_em && Date.now() - Date.parse(atual.travada_em) > TRAVA_DA_CONFIRMACAO_MS;
  if (velha) {
    await soltarTrava(servico, mensagemId, clientId);
    if (await tentar(await ler())) return;
  }
  throw new ErroHttp(409, "acao_em_andamento", "Estas ações já estão sendo feitas (outro clique ou outra aba). Espere terminar.");
}

async function soltarTrava(servico: SupabaseClient, mensagemId: string, clientId: string) {
  const { data } = await servico.from("agente_mensagens").select("anexos").eq("id", mensagemId).maybeSingle();
  const anexos = Array.isArray((data as { anexos?: unknown } | null)?.anexos) ? ((data as { anexos: Record<string, unknown>[] }).anexos) : [];
  const lista = anexos.map((a) => {
    if (!a || a.tipo !== "acoes_conta") return a;
    const { travada: _t, travada_em: _e, ...resto } = a;
    return resto;
  });
  await servico.from("agente_mensagens").update({ anexos: lista }).eq("id", mensagemId).eq("client_id", clientId);
}

async function executarAcoesConfirmadas(
  servico: SupabaseClient,
  chamador: Chamador,
  corpo: Record<string, unknown>,
  m: { id: string; client_id: string; conversa_id: string },
  anexo: Record<string, unknown>,
  acoes: AcoesDaConta,
  gravar: (novo: Record<string, unknown>) => Promise<Record<string, unknown>>,
) {
  const escolhidos = Array.isArray(corpo.itens) ? new Set(corpo.itens.map(String)) : null;
  const itensDaMensagem = Array.isArray(acoes.itens) ? acoes.itens : [];
  // Frente TR: o que o agente já fez sozinho fica como está (tem o próprio Desfazer).
  const jaFeito = (i: ItemDaAcaoNaConta) => !!(i.auto && i.resultado);
  const precisaMeta = itensDaMensagem.some((i) => i.na_meta && !jaFeito(i) && (!escolhidos || escolhidos.has(i.id)));
  const [acesso, contas] = precisaMeta ? await Promise.all([acessoDeGestao(servico, m.client_id, { conferir: true }), contasMetaDoCliente(servico, m.client_id)]) : [null, new Set<string>()];
  const itens: ItemDaAcaoNaConta[] = [];
  const agoraFeitos: ItemDaAcaoNaConta[] = [];
  // Frente AD: o que foi tentado agora (feito ou não), para "O que o agente fez" mostrar também o que não deu e por quê.
  const agoraTentados: ItemDaAcaoNaConta[] = [];
  // Um de cada vez: a Meta limita chamadas por conta, e a ordem da lista é a ordem da confirmação.
  for (const i of itensDaMensagem) {
    if (jaFeito(i)) {
      itens.push(i);
      continue;
    }
    if (escolhidos && !escolhidos.has(i.id)) {
      itens.push({ ...i, resultado: { ok: false, motivo: "Não marcado nesta confirmação." } });
      continue;
    }
    const inicio = Date.now();
    let resultado: NonNullable<ItemDaAcaoNaConta["resultado"]>;
    if (i.na_meta && i.ensaio) {
      resultado = { ok: false, motivo: "Proposta feita em modo ensaio (sem gestão). Com a gestão ativa, peça de novo ao agente para fazer de verdade." };
    } else if (i.na_meta) {
      if (!acesso || !acesso.grafo || !acesso.gestao.disponivel) {
        resultado = { ok: false, motivo: (acesso && acesso.gestao.motivo) || "Sem permissão de gestão na Meta." };
      } else if (i.tipo === "montar_campanha_do_plano") {
        resultado = await montarComApoios(servico, m.client_id, i, acesso.grafo, contas);
      } else {
        const apoio = (i.tipo === "trocar_criativo" || i.tipo === "trocar_anuncio") && i.criativo ? await apoioDoCriativo(servico, m.client_id, i.criativo.id) : null;
        resultado = await executarNaMeta(i, acesso.grafo, apoio, contas);
        if (resultado.ok && i.tipo === "trocar_criativo" && i.criativo && resultado.criado && resultado.criado.anuncio_id) {
          await servico.from("ads_criativos").update({ ad_id: resultado.criado.anuncio_id }).eq("id", i.criativo.id).eq("client_id", m.client_id).is("ad_id", null);
        }
        // Frente AD4: o criativo do acervo passa a estar no ar, ligado ao anúncio novo (a conta ao vivo já mostra o vínculo).
        if (resultado.ok && i.tipo === "trocar_anuncio" && i.criativo && resultado.criado && resultado.criado.anuncio_id) {
          await servico.from("ads_criativos").update({ ad_id: resultado.criado.anuncio_id, status: "no_ar" }).eq("id", i.criativo.id).eq("client_id", m.client_id);
        }
      }
    } else {
      resultado = await executarItemInterno(servico, chamador, m, i);
    }
    itens.push({ ...i, resultado });
    agoraTentados.push({ ...i, resultado });
    if (resultado.ok) agoraFeitos.push({ ...i, resultado });
    await auditLog({
      correlationId: crypto.randomUUID(), toolName: `mesa_ads_acao_${i.tipo}`, origin: PRINCIPAL_MESA_ADS,
      keyId: `${PRINCIPAL_MESA_ADS}:${chamador.userId}`, scopes: [i.na_meta ? "ads:write" : "ads:mesa"],
      input: { client_id: m.client_id, mensagem_id: m.id, item: i.id, tipo: i.tipo, alvo: i.alvo, criativo_id: i.criativo ? i.criativo.id : null, de: i.de, para: i.para },
      success: !!resultado.ok, statusCode: resultado.ok ? 200 : 409, durationMs: Date.now() - inicio,
      errorCode: resultado.ok ? null : "nao_feito", errorMessage: resultado.ok ? null : resultado.motivo ?? null,
      resultRef: (resultado.criado && (resultado.criado.anuncio_id || resultado.criado.plano_id || resultado.criado.tarefa_id)) || (i.alvo ? i.alvo.meta_id : m.id),
    });
  }
  const feitos = agoraFeitos.length;
  const tentados = itens.filter((i) => !jaFeito(i) && (!escolhidos || escolhidos.has(i.id))).length;
  esquecerContextoDoCliente(m.client_id);
  const novo = await gravar({
    ...anexo,
    itens,
    gestao: acesso ? { disponivel: acesso.gestao.disponivel, motivo: acesso.gestao.motivo } : acoes.gestao,
    caminho: caminhoDasAcoes(m.client_id, itens) ?? acoes.caminho ?? null,
    executada_em: new Date().toISOString(),
    executada_por: chamador.userId,
  });
  // Frente TR: o que foi feito entra em "O que foi feito" (com a prova) e no dossiê; frente AD: o que não deu também (com o motivo).
  await registrarFeitosDoAgente(servico, chamador, m.client_id, m.id, agoraTentados);
  if (m.conversa_id) {
    await registrarMensagens(servico, m.conversa_id, m.client_id, [{
      papel: "sistema",
      conteudo: `Conta: ${feitos} de ${tentados} ${tentados === 1 ? "ação feita" : "ações feitas"}${tentados - feitos ? `; ${tentados - feitos} não ${tentados - feitos === 1 ? "pôde" : "puderam"} (motivo no cartão)` : ""}.${itens.some(temReverso) ? " Dá para desfazer." : ""}`,
    }]);
  }
  return json({ anexo: novo, feitos, falhas: tentados - feitos, custo_usd: 0 });
}

/**
 * conta_acao_desfazer { mensagem_id, itens? }: volta pausar, ativar, orçamento, nome, vínculo e a
 * montagem (arquiva o que criou), só onde ninguém mexeu depois. Com `itens`, só esses (o Desfazer
 * de cada ação que o agente fez sozinho e o de "O que foi feito").
 */
async function contaAcaoDesfazer(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const { m, anexo, gravar } = await anexoDaMensagemDoAgente(servico, chamador, corpo.mensagem_id, "acoes_conta");
  const acoes = anexo as unknown as AcoesDaConta;
  const itensDaMensagem = Array.isArray(acoes.itens) ? acoes.itens : [];
  // Frente TR: o que o agente fez sozinho já pode voltar antes de a equipe confirmar o resto.
  if (!acoes.executada_em && !itensDaMensagem.some((i) => i.auto && i.resultado && i.resultado.ok)) throw new ErroHttp(409, "acao_nao_feita", "Estas ações ainda não foram confirmadas.");
  if (acoes.desfeita_em) throw new ErroHttp(409, "acao_ja_desfeita", "Estas ações já foram desfeitas.");
  const soEstes = Array.isArray(corpo.itens) ? new Set(corpo.itens.map(String)) : null;
  const precisaMeta = itensDaMensagem.some((i) => i.na_meta && temReverso(i) && (!soEstes || soEstes.has(i.id)));
  const [acesso, contas] = precisaMeta ? await Promise.all([acessoDeGestao(servico, m.client_id, { conferir: true }), contasMetaDoCliente(servico, m.client_id)]) : [null, new Set<string>()];
  let voltaram = 0;
  const voltaramIds: string[] = [];
  const itens: ItemDaAcaoNaConta[] = [];
  for (const i of itensDaMensagem) {
    if (!temReverso(i) || (soEstes && !soEstes.has(i.id))) {
      itens.push(i);
      continue;
    }
    let r: { ok: boolean; motivo?: string };
    if (i.na_meta) {
      r = acesso && acesso.grafo && acesso.gestao.disponivel ? await desfazerNaMeta(i, acesso.grafo, contas) : { ok: false, motivo: (acesso && acesso.gestao.motivo) || "Sem permissão de gestão na Meta." };
    } else {
      try {
        await vinculoDesfazer(servico, chamador, { client_id: m.client_id, criativo_id: i.criativo?.id, ad_id: i.alvo?.meta_id, recusar: false });
        r = { ok: true };
      } catch (e) {
        r = { ok: false, motivo: e instanceof Error ? e.message : "Não foi possível desfazer." };
      }
    }
    if (r.ok) {
      voltaram++;
      voltaramIds.push(i.id);
      // Frente AD4: desfeita a troca, o criativo do acervo volta a "na conta" (pronto), sem o anúncio novo.
      const novoAd = i.tipo === "trocar_anuncio" && i.criativo && i.resultado && i.resultado.criado ? i.resultado.criado.anuncio_id : null;
      if (novoAd && i.criativo) {
        await servico.from("ads_criativos").update({ ad_id: null, status: "pronto" }).eq("id", i.criativo.id).eq("client_id", m.client_id).eq("ad_id", novoAd);
      }
    }
    itens.push({ ...i, resultado: { ...(i.resultado as NonNullable<ItemDaAcaoNaConta["resultado"]>), desfeito: r.ok, motivo_desfazer: r.ok ? undefined : r.motivo } });
    await auditLog({
      correlationId: crypto.randomUUID(), toolName: `mesa_ads_desfazer_${i.tipo}`, origin: PRINCIPAL_MESA_ADS,
      keyId: `${PRINCIPAL_MESA_ADS}:${chamador.userId}`, scopes: [i.na_meta ? "ads:write" : "ads:mesa"],
      input: { client_id: m.client_id, mensagem_id: m.id, item: i.id, tipo: i.tipo, alvo: i.alvo, volta_para: i.de },
      success: r.ok, statusCode: r.ok ? 200 : 409, durationMs: 0, errorCode: r.ok ? null : "nao_desfeito", errorMessage: r.ok ? null : r.motivo ?? null,
      resultRef: i.alvo ? i.alvo.meta_id : m.id,
    });
  }
  // Desfeito por inteiro só quando não sobra nada com volta (o Desfazer de um item deixa o resto como está).
  // Frente AG3: item que falhou ao voltar continua com volta: o cartão não é marcado desfeito e dá para tentar de novo.
  const inteiro = !itens.some(temReverso);
  const novo = await gravar({ ...anexo, itens, ...(inteiro && acoes.executada_em ? { desfeita_em: new Date().toISOString(), desfeita_por: chamador.userId } : {}) });
  await marcarDesfeitosNoRegistro(servico, chamador, m.client_id, m.id, itens.filter((i) => voltaramIds.indexOf(i.id) >= 0));
  const naoVoltaram = itens.filter((i) => i.resultado && i.resultado.motivo_desfazer && voltaramIds.indexOf(i.id) < 0 && (!soEstes || soEstes.has(i.id)))
    .map((i) => ({ id: i.id, motivo: i.resultado!.motivo_desfazer as string }));
  return json({ anexo: novo, voltaram, nao_voltaram: naoVoltaram, custo_usd: 0 });
}

// ---- kit de recepção do ângulo (kit-recepcao.ts)

const NIVEIS_COERENCIA_POST = [
  "O post fala de outra coisa: quem veio do anúncio não reconhece a promessa.",
  "O post toca no assunto, mas não confirma a promessa do anúncio.",
  "Confirma a promessa em parte, sem a prova ou o mecanismo do ângulo.",
  "Confirma a promessa com prova ou mecanismo do ângulo.",
  "Confirma a mesma promessa, com a prova do ângulo, e leva direto para a conversa.",
];
const NIVEIS_FIDELIDADE_ROTEIRO = [
  "Promete preço, prazo, garantia ou resultado que não estão na oferta nem no briefing.",
  "Tem promessa duvidosa ou fora da oferta.",
  "Fiel à oferta, com um ponto vago.",
  "Fiel à oferta e ao briefing.",
  "Fiel à oferta e ao briefing, e responde às objeções com o que a equipe já escreveu.",
];

/** O Jev confere o kit (aviso, sem laço de correção): o post confirma a promessa? o roteiro é fiel? risco de política? */
async function conferirKitComJev(
  kit: KitDeRecepcao,
  angulo: Angulo,
  briefing: Briefing | null,
  oferta: Record<string, unknown> | null,
  cobranca: { clientId: string; referencia: { tipo: string; id: string }; criadoPor: string },
): Promise<{ conferencia: NonNullable<KitDeRecepcao["conferencia"]>; custo: number }> {
  const questions: Record<string, PerguntaJev> = {
    post_confirma: { type: "score", instructions: "O post em `kit.post` confirma, para quem clicou no anúncio, a mesma promessa do ângulo em `angulo` (gancho, mecanismo e prova)?", criteria: NIVEIS_COERENCIA_POST },
    roteiro_fiel: { type: "score", instructions: "O roteiro de atendimento em `kit.comercial` fica fiel a `oferta` e a `briefing`, sem prometer preço, prazo, garantia ou resultado que não estão lá?", criteria: NIVEIS_FIDELIDADE_ROTEIRO },
    risco: { type: "score", instructions: "Pelas `politicas` de anúncio da Meta, qual o risco de reprovação ou denúncia do texto do post e das mensagens em `kit`? Número, depoimento ou garantia fora do `briefing` conta como alegação não comprovada.", criteria: NIVEIS_RISCO_POLITICA },
  };
  const vazio = { post_confirma: null, roteiro_fiel: null, risco_politica: null, alerta: false, jev_erro: null as string | null };
  try {
    const r = await jevPerguntar({
      state: {
        angulo: { nome: angulo.nome, situacao: angulo.situacao, mecanismo: angulo.mecanismo, prova: angulo.prova, gancho_verbal: angulo.gancho_verbal, gancho_visual: angulo.gancho_visual },
        oferta,
        briefing: briefing ? { oferta: briefing.oferta, provas: briefing.provas, objecoes: briefing.objecoes } : null,
        politicas: POLITICAS_META,
        kit: { promessa: kit.promessa_do_anuncio, post: kit.post, comercial: kit.comercial },
      },
      questions,
    });
    const cobrado = await cobrarJev(r, { clientId: cobranca.clientId, tarefa: TAREFA, referencia: cobranca.referencia, criadoPor: cobranca.criadoPor });
    const post = notaDe0a10(notaScore(r.answers.post_confirma), NIVEIS_COERENCIA_POST.length);
    const fiel = notaDe0a10(notaScore(r.answers.roteiro_fiel), NIVEIS_FIDELIDADE_ROTEIRO.length);
    const brutaRisco = notaScore(r.answers.risco);
    const risco = notaDe0a10(brutaRisco, NIVEIS_RISCO_POLITICA.length);
    return {
      conferencia: { post_confirma: post, roteiro_fiel: fiel, risco_politica: risco, alerta: alertaDePolitica(brutaRisco) || (post !== null && post < 5) || (fiel !== null && fiel < 5), jev_erro: null },
      custo: cobrado?.custoUsd ?? 0,
    };
  } catch (err) {
    const codigo = err instanceof JevErro ? err.codigo : "jev_falhou";
    console.error("[mesa-ads] jev do kit falhou", { codigo });
    return { conferencia: { ...vazio, jev_erro: codigo }, custo: 0 };
  }
}

/** Plano e ângulo do pedido, com o acesso conferido. */
async function anguloDoPedido(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const plano = await carregarPlano(servico, corpo.plano_id);
  await exigirAcessoAoCliente(chamador, plano.client_id);
  const anguloId = String(corpo.angulo_id ?? "");
  const angulo = plano.angulos.find((a) => a.id === anguloId);
  if (!angulo) throw new ErroHttp(404, "angulo_inexistente", "Este ângulo não está no plano.");
  return { plano, angulo };
}

/** Grava o kit no ângulo relendo o plano logo antes (não pisa em outra mudança do plano). */
async function gravarKitNoAngulo(servico: SupabaseClient, planoId: string, anguloId: string, kit: KitDeRecepcao | ((anterior: KitDeRecepcao | null) => KitDeRecepcao)) {
  const atual = await carregarPlano(servico, planoId);
  const angulos = atual.angulos.map((a) => {
    if (a.id !== anguloId) return a;
    const anterior = ((a as unknown as { kit_recepcao?: KitDeRecepcao }).kit_recepcao) ?? null;
    return { ...a, kit_recepcao: typeof kit === "function" ? kit(anterior) : kit };
  });
  return await salvarPlano(servico, atual, { angulos });
}

/**
 * kit_recepcao_gerar { plano_id, angulo_id, modelo_id?, raciocinio? }
 * -> { kit, plano, custo_usd, saldo_usd, jev_erro }
 * Uma chamada do estrategista (post de recepção, ajustes do perfil e roteiro
 * comercial, a partir da oferta e das objeções do briefing) e uma conferência
 * do Jev como aviso. Fica no ângulo (ads_planos.angulos[i].kit_recepcao).
 */
async function kitRecepcaoGerar(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const { plano, angulo } = await anguloDoPedido(servico, chamador, corpo);
  const clientId = plano.client_id;
  const ofertaId = typeof plano.estrutura.oferta_id === "string" ? plano.estrutura.oferta_id : null;
  const [briefing, ofertasQ, perfil, modeloEscolhido, baseAds] = await Promise.all([
    carregarBriefing(servico, clientId).catch((e) => (registrarFalha("mesa-ads: carregarBriefing falhou", e), null)),
    servico.from("ads_ofertas").select("*").eq("client_id", clientId).neq("status", "arquivada").order("atualizado_em", { ascending: false }).limit(6),
    servico.from("profiles").select("company_name, full_name").eq("id", clientId).maybeSingle(),
    resolverModelo(corpo.modelo_id, corpo.raciocinio, "estrategista"),
    // Base do gestor de ads: o kit nasce da oferta e do ângulo (recepção de quem chega pelo anúncio).
    baseDoAgente(servico, {
      agente: "ads.gestor",
      clientId,
      pedido: `Kit de recepção do ângulo "${angulo.nome}": post de recepção, ajustes do perfil e roteiro comercial de atendimento. ${angulo.situacao}`,
      tarefa: TAREFA,
      referencia: { tipo: REF_PLANO, id: plano.id },
      criadoPor: chamador.userId,
    }),
  ]);
  const ofertas = ((ofertasQ.data as LinhaOferta[] | null) ?? []).map(ofertaDaLinha);
  const oferta = ofertas.find((o) => o.id === ofertaId) ?? ofertas.find((o) => o.status === "escolhida") ?? ofertas[0] ?? null;
  const ofertaCurta = oferta ? { nome: oferta.nome, para_quem: oferta.para_quem, promessa: oferta.promessa, mecanismo: oferta.mecanismo, entregaveis: oferta.entregaveis, bonus: oferta.bonus, garantia: oferta.garantia, urgencia_real: oferta.urgencia_real, cta: oferta.cta } : null;
  const p = (perfil.data ?? {}) as { company_name?: string | null; full_name?: string | null };
  const cliente = String(p.company_name || p.full_name || "Cliente");
  const cobranca = { clientId, referencia: { tipo: REF_PLANO, id: plano.id }, criadoPor: chamador.userId };
  const s = await chamarTexto({
    timeoutMs: TIMEOUT_TEXTO_ADS_MS,
    clientId,
    tarefa: TAREFA,
    agente: AGENTE,
    modeloId: modeloEscolhido.modelo.id,
    sistema: sistemaDoEstrategista("oferta", angulo.objetivo) + (baseAds.bloco ? `\n\n${baseAds.bloco}` : ""),
    metodo: await metodoDoEstrategista(servico, "gerar"),
    mensagens: [{ papel: "usuario", conteudo: pedidoDoKit(angulo, briefing, ofertaCurta, cliente) }],
    raciocinio: modeloEscolhido.raciocinio,
    esquemaJson: ESQUEMA_KIT_RECEPCAO,
    referencia: cobranca.referencia,
    criadoPor: chamador.userId,
  });
  const kit = normalizarKit(s.json);
  if (!kit) throw new ErroHttp(502, "kit_vazio", "O estrategista não devolveu o kit. Tente de novo.", { custo_usd: s.custoUsd });
  const conf = await conferirKitComJev(kit, angulo, briefing, ofertaCurta, cobranca);
  const custo = arred6(s.custoUsd + conf.custo);
  const salvo = await gravarKitNoAngulo(servico, plano.id, angulo.id, (anterior) => ({
    ...kit,
    conferencia: conf.conferencia,
    gerado_em: new Date().toISOString(),
    custo_usd: custo,
    agenda: anterior && anterior.agenda ? anterior.agenda : null,
  }));
  await somarCustoDoPlano(servico, plano.id, clientId, custo);
  const final = (salvo.angulos.find((a) => a.id === angulo.id) as unknown as { kit_recepcao?: KitDeRecepcao }).kit_recepcao ?? kit;
  return json({ kit: final, plano: salvo, custo_usd: custo, saldo_usd: s.saldoUsd, jev_erro: conf.conferencia.jev_erro });
}

/**
 * kit_agenda { plano_id, angulo_id, data } -> { task_id, data, kit, custo_usd: 0 }
 * O post de recepção entra na agenda da Mesa pelo mesmo serviço do MCP que o
 * agente do Mês usa para gravar (createEditorialItem), com idempotência por
 * ângulo e versão. A tela mostra antes o que vai entrar e só chama isto no
 * Confirmar. Com { desfazer: true } (depois de arquivar a peça pela Agenda),
 * só esquece o vínculo do kit com a tarefa.
 */
async function kitAgenda(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const { plano, angulo } = await anguloDoPedido(servico, chamador, corpo);
  const kit = (angulo as unknown as { kit_recepcao?: KitDeRecepcao }).kit_recepcao ?? null;
  if (!kit) throw new ErroHttp(409, "kit_inexistente", "Gere o kit de recepção deste ângulo antes.");
  if (corpo.desfazer === true) {
    const salvo = await gravarKitNoAngulo(servico, plano.id, angulo.id, (anterior) => ({ ...(anterior ?? kit), agenda: null }));
    return json({ plano: salvo, custo_usd: 0 });
  }
  if (kit.agenda && kit.agenda.task_id) throw new ErroHttp(409, "ja_na_agenda", "O post de recepção deste ângulo já está na agenda.", { task_id: kit.agenda.task_id });
  const data = String(corpo.data ?? "");
  if (!DATA.test(data) || data < hojeSaoPaulo()) throw new ErroHttp(400, "data_invalida", "Escolha uma data de hoje em diante (AAAA-MM-DD).");
  const projectId = await projetoAtivo(servico, plano.client_id);
  if (!projectId) throw new ErroHttp(409, "sem_projeto_ativo", "Este cliente não tem projeto ativo, e todo post da agenda precisa de um projeto.");
  const versao = Number((kit as unknown as { agenda_versao?: number }).agenda_versao ?? 0) + 1;
  const item = itemDaAgendaDoKit(kit, angulo, { plano_id: plano.id, angulo_id: angulo.id, versao });
  const correlationId = crypto.randomUUID();
  const ctx: WriteCtx = {
    keyId: PRINCIPAL_MESA_ADS,
    origin: PRINCIPAL_MESA_ADS,
    correlationId,
    dataScope: { unrestricted: false, clientIds: [plano.client_id], principalUserId: chamador.userId, source: "oauth" as const },
    resultRefHolder: {},
  };
  const entrada = { client_id: plano.client_id, project_id: projectId, title: item.title, description: item.description, format: item.format, due_date: data, priority: "medium" as const, idempotency_key: item.idempotency_key };
  const inicio = Date.now();
  let taskId: string;
  try {
    const r = await createEditorialItem(createEditorialItemSchema.parse(entrada), ctx);
    taskId = String((r.record as Record<string, unknown>).id);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await auditLog({
      correlationId, toolName: "aceleriq_create_editorial_item", origin: PRINCIPAL_MESA_ADS, keyId: `${PRINCIPAL_MESA_ADS}:${chamador.userId}`, scopes: ["editorial:write"],
      input: { ...entrada, description: "[post de recepção]", plano_id: plano.id, angulo_id: angulo.id }, success: false,
      statusCode: err instanceof WriteError && err.code === "conflict" ? 409 : 500, durationMs: Date.now() - inicio, errorCode: "handler_error", errorMessage: msg,
    });
    throw new ErroHttp(503, "agenda_nao_gravada", "O post não entrou na agenda. Tente de novo.", { detalhe: msg.slice(0, 200) });
  }
  await auditLog({
    correlationId, toolName: "aceleriq_create_editorial_item", origin: PRINCIPAL_MESA_ADS, keyId: `${PRINCIPAL_MESA_ADS}:${chamador.userId}`, scopes: ["editorial:write"],
    input: { ...entrada, description: "[post de recepção]", plano_id: plano.id, angulo_id: angulo.id }, success: true, statusCode: 200, durationMs: Date.now() - inicio, resultRef: taskId,
  });
  const salvo = await gravarKitNoAngulo(servico, plano.id, angulo.id, (anterior) => ({ ...(anterior ?? kit), agenda: { task_id: taskId, data, gravado_em: new Date().toISOString() }, agenda_versao: versao } as KitDeRecepcao));
  return json({ task_id: taskId, data, plano: salvo, custo_usd: 0 });
}


const ETAPAS_POR_POSICAO = (i: number, total: number) => (i === 0 ? "tensao" : i === total - 1 ? "proximo_passo" : i === 1 ? "explicacao" : i === 2 ? "demonstracao" : "objecao");

/**
 * pacote_importar { client_id, pacote, confirmar?, tom? }
 * Sem confirmar: só valida e devolve o que entendeu ({ entendido }), grátis.
 * Com confirmar: cria o plano (origem agente_externo) com um ângulo por
 * criativo, confere a política pelo Jev (aviso, sem laço) e cria os criativos
 * e os trabalhos do Estúdio Ads já dirigidos (mesma direção em código de
 * criativos_produzir). -> { plano, criativos, entendido, avisos, custo_usd, saldo_usd, jev_erro }
 */
async function pacoteImportar(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const clientId = String(corpo.client_id ?? "");
  await exigirAcessoAoCliente(chamador, clientId);
  const { data: adsQ } = await servico.from("ads_creatives").select("ad_id").eq("client_id", clientId).limit(1000);
  const conhecidos = new Set(((adsQ as { ad_id: string }[] | null) ?? []).map((a) => String(a.ad_id)));
  const entendido = validarRetorno(corpo.pacote, conhecidos);
  if (corpo.confirmar !== true) return json({ entendido, custo_usd: 0 });
  if (!entendido.aceitos.length) throw new ErroHttp(422, "pacote_sem_criativo_valido", "Nenhum criativo do retorno passou na validação. Veja os motivos e peça ao agente externo para corrigir.", { entendido });

  const marcaDosCriativos = await marcaDoPedido(servico, clientId, corpo);
  const [briefing, marca, modeloImagem] = await Promise.all([
    carregarBriefing(servico, clientId).catch((e) => (registrarFalha("mesa-ads: carregarBriefing falhou", e), null)),
    lerMarcaParaDirecaoDaMarca(servico, clientId, marcaDosCriativos),
    modeloPadrao("imagem"),
  ]);
  if (!modeloImagem) throw new ErroHttp(409, "sem_modelo_de_imagem", "O catálogo não tem gerador de imagem padrão.");
  const tom: TomDoCriativo = tomValido(corpo.tom) ?? "direto";
  const planoId = crypto.randomUUID();
  const aceitos = entendido.aceitos;
  const angulos: Angulo[] = aceitos.map((c, i) => ({
    id: `a${i + 1}`,
    nome: c.titulo,
    situacao: c.angulo,
    mecanismo: "",
    tecnica: "",
    referencia_ids: [],
    prova: "",
    gancho_visual: c.gancho_visual,
    gancho_verbal: c.headline_arte,
    hipotese: c.hipotese,
    metrica: "",
    janela_dias: 7,
    formatos: [c.formato],
    variacoes: 1,
    estagio_consciencia: null,
    estilo_visual: c.estilo_visual,
    objetivo: c.objetivo,
    jev: null,
    pontuacao: null,
    rodadas: 0,
    aprovado: false,
    motivos: [],
    tom,
  }));
  const conferencia = await conferirCopiesComJev(
    aceitos.map((c) => ({ texto_principal: c.texto_principal, titulo: c.titulo_anuncio, descricao: c.descricao, cta_meta: c.cta_meta, texto_na_arte: [c.headline_arte, c.apoio_arte, c.cta_arte].filter(Boolean).join(" / ") })),
    briefing,
    { clientId, referencia: { tipo: REF_PLANO, id: planoId }, criadoPor: chamador.userId },
    null,
  );
  const custo = arred6(conferencia.custo);
  const nomePlano = entendido.plano.nome || `Agente externo ${hojeSaoPaulo()}`;
  const { data: plano, error: erroPlano } = await servico.from("ads_planos").insert({
    id: planoId,
    client_id: clientId,
    briefing_id: briefing?.id ?? null,
    nome: nomePlano.slice(0, 120),
    status: "rascunho",
    angulos,
    estrutura: {
      resumo: entendido.plano.resumo,
      objetivo: entendido.plano.objetivo,
      origem: "agente_externo",
      importado_em: new Date().toISOString(),
      tom,
      qualidade: { rodadas: 0, importado: true },
      jev_erro: conferencia.jev_erro,
    },
    pedido: "Importado do pacote do agente externo.",
    custo_usd: custo,
    criado_por: chamador.userId,
  }).select("*").single();
  if (erroPlano || !plano) throw new ErroHttp(503, "plano_nao_salvo", "O pacote foi lido, mas o plano não foi criado.", { entendido });

  const avisos: string[] = [...entendido.avisos];
  const trabalhos: Record<string, unknown>[] = [];
  const criativos: Record<string, unknown>[] = [];
  aceitos.forEach((c, i) => {
    const a = angulos[i];
    const nota = conferencia.notas[i];
    if (nota?.alerta_politica) avisos.push(`${c.titulo}: o Jev viu risco de política. Revise antes de subir.`);
    for (const x of c.avisos) avisos.push(`${c.titulo}: ${x}.`);
    const estilo = estiloPorId(c.estilo_visual);
    const objetivo = objetivoPorId(c.objetivo);
    const v: Record<string, unknown> = {
      headline_arte: c.headline_arte,
      apoio_arte: c.apoio_arte,
      cta_arte: c.cta_arte,
      texto_principal: c.texto_principal,
      cta_meta: c.cta_meta,
      carrossel: c.carrossel ? c.carrossel.map((k, j, todos) => ({ etapa: ETAPAS_POR_POSICAO(j, todos.length), texto_exato: k.texto, ilustracao: k.ilustracao || c.gancho_visual })) : null,
    };
    const trabalhoId = crypto.randomUUID();
    const criativoId = crypto.randomUUID();
    const roteiro = roteiroDaVariacao(v, c.formato, c.gancho_visual, TONS[tom].headline_max_caracteres);
    const direcao = direcaoDoAnuncio(roteiro, c.formato, marca, {
      conceito: `${c.titulo}. ${c.angulo}`.slice(0, 900),
      fioVisual: `${c.gancho_visual}${marca.estilo ? ` Estilo da marca: ${marca.estilo}` : ""}`.slice(0, 800),
      ganchoVisual: c.gancho_visual,
      ctaArte: c.cta_arte,
      estilo: estilo ? { id: estilo.id, nome: estilo.nome, como_fazer: estilo.como_fazer } : null,
      objetivo: objetivo ? { id: objetivo.id, nome: objetivo.nome, como_o_criativo_muda: objetivo.como_o_criativo_muda } : null,
      tom,
    });
    direcao.ads = { criativo_id: criativoId, plano_id: planoId, angulo_id: a.id, variacao: 1, origem: "agente_externo" };
    if (marcaDosCriativos) (direcao as Record<string, unknown>).marca_id = marcaDosCriativos.id;
    trabalhos.push({
      id: trabalhoId, client_id: clientId, task_id: null, tipo: "ads", status: "dirigido", direcao,
      modelo_imagem_id: modeloImagem.id, qualidade: "media", cards: [], legenda: c.texto_principal_longo, custo_usd: 0, criado_por: chamador.userId,
    });
    criativos.push({
      id: criativoId,
      client_id: clientId,
      plano_id: planoId,
      angulo_id: a.id,
      trabalho_id: trabalhoId,
      nome: `${c.titulo} | ${c.formato}`.slice(0, 200),
      formato: c.formato,
      copy: {
        texto_principal: c.texto_principal,
        texto_principal_longo: c.texto_principal_longo,
        titulo: c.titulo_anuncio,
        descricao: c.descricao,
        cta_meta: c.cta_meta,
        headline_arte: c.headline_arte,
        apoio_arte: c.apoio_arte,
        cta_arte: c.cta_arte,
        estilo_visual: c.estilo_visual,
        jev: nota,
        tom,
        variacao: 1,
        origem: "agente_externo",
        base_ad_id: c.base_ad_id,
        avisos_tom: c.avisos,
      },
      roteiro_video: null,
      status: "rascunho",
      evidencia: "E0",
      criado_por: chamador.userId,
    });
  });
  const { error: erroTrabalhos } = await servico.from("estudio_trabalhos").insert(trabalhos);
  if (erroTrabalhos) {
    await servico.from("ads_planos").delete().eq("id", planoId).eq("client_id", clientId);
    throw new ErroHttp(503, "trabalhos_nao_criados", "O pacote foi lido, mas os trabalhos do Estúdio não foram criados.", { custo_usd: custo });
  }
  const { data: gravados, error: erroCriativos } = await servico.from("ads_criativos").insert(criativos).select("*");
  if (erroCriativos || !gravados) {
    await servico.from("estudio_trabalhos").delete().eq("client_id", clientId).in("id", trabalhos.map((t) => t.id as string));
    await servico.from("ads_planos").delete().eq("id", planoId).eq("client_id", clientId);
    throw new ErroHttp(503, "criativos_nao_salvos", "O pacote foi lido, mas os criativos não foram salvos.", { custo_usd: custo });
  }
  return json({ plano, criativos: gravados, entendido, avisos, custo_usd: custo, saldo_usd: null, jev_erro: conferencia.jev_erro });
}

// ============================================================ frente TR (27/09/2026): tráfego que age sozinho com juízo
//
// Pedido do dono: "hiper inteligente com base na campanha, faz tudo sozinho quando eu pedir,
// o Plano de teste manda ao agente sênior e ele assume, e uma rotina que monitora, pausa o que
// gasta sem resultado, monta estratégia e só avisa quando fez; tudo no dossiê". Regras dele logo
// depois: menos burocracia, autonomia com trava dura em código, acompanhamento humano claro
// (Pausar a rotina, Desfazer por ação, Interferir) e prova em toda ação.
// Tabelas novas: public.ads_rotina e public.ads_rotina_acoes (SQL TR-01, sem aplicar). Sem elas,
// o agente funciona igual e a rotina responde "em preparação".

/** Mensagem do agente quando o dono manda o plano pelo botão (sem texto). */
const MENSAGEM_DE_ASSUMIR_O_PLANO = "Assuma este plano de teste: prepare a montagem da campanha na Meta com os criativos aprovados, tudo pausado (eu confirmo antes de criar), e me diga como vai rodar e o que eu preciso confirmar para ativar.";

/** Padrão do agente de tráfego: GPT-6 Luna no raciocínio máximo (o mesmo do diretor da Mesa Vídeos). */
const MODELO_DO_TRAFEGO = "openrouter:openai/gpt-6-luna";
const RACIOCINIO_DO_TRAFEGO = "max";

/** Modelo do agente de tráfego: o escolhido na tela; sem escolha, o Luna no máximo; sem Luna ativo, o estrategista padrão. */
async function modeloDoTrafego(corpo: Record<string, unknown>): Promise<{ modelo: ModeloIa; raciocinio: string | undefined }> {
  const nivelValido = (m: ModeloIa, r: string | undefined) => {
    const aceitos = m.raciocinio ?? [];
    if (!aceitos.length) return undefined;
    return r && aceitos.includes(r) ? r : aceitos[aceitos.length - 1];
  };
  const pedido = typeof corpo.raciocinio === "string" && corpo.raciocinio.trim() ? corpo.raciocinio.trim() : undefined;
  if (typeof corpo.modelo_id === "string" && corpo.modelo_id.trim()) {
    const r = await resolverModelo(corpo.modelo_id, pedido, "estrategista");
    return { modelo: r.modelo, raciocinio: pedido ? nivelValido(r.modelo, pedido) : r.raciocinio };
  }
  try {
    const m = await carregarModelo(MODELO_DO_TRAFEGO, "texto");
    return { modelo: m, raciocinio: nivelValido(m, pedido ?? RACIOCINIO_DO_TRAFEGO) };
  } catch {
    return await resolverModelo(undefined, pedido, "estrategista", "high");
  }
}

/** Probabilidade mínima de "a equipe pediu para fazer" para o agente já fazer o que é seguro. */
const LIMIAR_PEDE_PARA_FAZER = 0.7;

/**
 * A mensagem pede para o agente FAZER mudanças na conta agora (e não só analisar)? Julgamento de
 * linguagem: um Noul do Jev (centavos), em paralelo com a resposta do agente. Falha do Jev = não faz
 * sozinho (fica tudo para confirmar, como antes).
 */
async function pedeParaFazer(mensagem: string, cobranca: { clientId: string; referencia: { tipo: string; id: string }; criadoPor: string }): Promise<{ faz: boolean; custo: number; prob: number | null }> {
  try {
    const r = await jevPerguntar({
      state: { mensagem_da_equipe: mensagem.slice(0, 1500) },
      questions: {
        pede_para_fazer: {
          type: "noul",
          instructions: "A `mensagem_da_equipe` para o gestor de tráfego pede para ele FAZER mudanças na conta de anúncios agora (pausar, ajustar, otimizar, resolver, corrigir), e não só analisar, explicar ou sugerir?",
          criteria: { true: "Pede para fazer: \"otimiza\", \"resolve\", \"pausa o que queima\", \"faz o que precisar\", \"corrige isso\".", false: "Pede análise, opinião, explicação, plano ou só pergunta: \"o que você acha\", \"analisa\", \"quais anúncios cortar?\"." },
        },
      },
    });
    const cobrado = await cobrarJev(r, { clientId: cobranca.clientId, tarefa: TAREFA, referencia: cobranca.referencia, criadoPor: cobranca.criadoPor });
    const prob = probabilidadeNoul(r.answers.pede_para_fazer);
    return { faz: prob !== null && prob >= LIMIAR_PEDE_PARA_FAZER, custo: cobrado?.custoUsd ?? 0, prob };
  } catch (err) {
    console.error("[mesa-ads] jev do pedido de fazer falhou", { codigo: err instanceof JevErro ? err.codigo : "jev_falhou" });
    return { faz: false, custo: 0, prob: null };
  }
}

const erroDeTabelaAusente = (e: { code?: string; message?: string } | null | undefined) =>
  !!e && (e.code === "42P01" || e.code === "PGRST205" || e.code === "PGRST204" || /ads_rotina/.test(String(e.message ?? "")));

/** Linha da rotina do cliente (null sem a tabela ou sem linha). */
async function lerLinhaDaRotina(servico: SupabaseClient, clientId: string): Promise<LinhaDaRotina | null> {
  const { data, error } = await servico.from("ads_rotina").select("*").eq("client_id", clientId).maybeSingle();
  if (error) return null;
  return (data as LinhaDaRotina | null) ?? null;
}

/** O que já foi feito na conta (rotina e agente), curto, para o agente não repetir nem desfazer sem querer. */
async function oQueFoiFeitoParaOAgente(servico: SupabaseClient, clientId: string): Promise<{ quando: string; resumo: string; porque: string }[]> {
  const { data, error } = await servico.from("ads_rotina_acoes").select("criado_em, resumo, porque, estado").eq("client_id", clientId).in("estado", ["feita", "desfeita"]).order("criado_em", { ascending: false }).limit(12);
  if (error) return [];
  return ((data as { criado_em: string; resumo: string; porque: string; estado: string }[] | null) ?? []).map((x) => ({ quando: x.criado_em, resumo: `${x.resumo}${x.estado === "desfeita" ? " (desfeito depois)" : ""}`, porque: String(x.porque ?? "").slice(0, 300) }));
}

/** Custo por resultado que o plano de teste aceita (o corte do ângulo), ou null. */
function custoDoPlanoDeTeste(plano: Plano | null | undefined): number | null {
  if (!plano) return null;
  for (const a of plano.angulos ?? []) {
    const limite = a && a.corte && typeof a.corte.limite_brl === "number" ? a.corte.limite_brl : null;
    if (limite && limite > 0) return limite;
  }
  return null;
}

/** Retrato da campanha para o agente sênior (rotina-trafego.ts), com a referência do nicho e o custo-alvo com a fonte. */
function retratoDoAgenteSenior(c: Awaited<ReturnType<typeof contextoDoAgenteSenior>>, nicho: Nicho | null, rotina: LinhaDaRotina | null, feito: { quando: string; resumo: string; porque: string }[], plano: Plano | null, memoria: MemoriaLida | null = null) {
  const r = retratoDaContaAoVivo(c.conta);
  const ref = referenciaDoNicho(nicho ? nicho.id : null, r.objetivo_tipo);
  const { limites, fontes } = limitesEfetivos({
    dono: configDaLinha(rotina).limites,
    custoDaFinanca: memoria ? custoAlvoDasFinancas(memoria.financas, r.objetivo_tipo) : null,
    custoDoPlano: custoDoPlanoDeTeste(plano),
    custoDoBriefing: numeroOuNulo((c.briefing?.objetivo ?? {}).custo_toleravel_brl),
    custoMedioDaConta: r.totais.custo_por_resultado,
    resultadosDaConta: r.totais.resultados,
    referencia: ref,
  });
  return retratoParaOAgente(r, r.itens.map((i) => avaliarItem(i, limites)), limites, fontes, feito, ref);
}

/**
 * Montagem do plano: criativos do plano com arte pronta, o anúncio modelo (o ativo de imagem com
 * mais resultado no grupo do objetivo do plano; sem ele, o ativo com mais gasto) e a verba do plano.
 * O que falta deixa o item indisponível com o motivo.
 */
async function completarMontagensDoPlano(servico: SupabaseClient, clientId: string, acoes: AcoesDaConta, extra: { plano?: Plano | null; conta?: Awaited<ReturnType<typeof lerContaAoVivo>>; teto?: number | null }): Promise<AcoesDaConta> {
  if (!acoes.itens.some((i) => i.tipo === "montar_campanha_do_plano" && i.montagem)) return acoes;
  const plano = extra.plano ?? null;
  const [criativos, conta] = await Promise.all([
    plano ? criativosParaAcoes(servico, clientId, plano.id) : Promise.resolve([] as Awaited<ReturnType<typeof criativosParaAcoes>>),
    extra.conta ? Promise.resolve(extra.conta) : lerContaAoVivo(servico, clientId, 30),
  ]);
  const itens = acoes.itens.map((i) => {
    if (i.tipo !== "montar_campanha_do_plano" || !i.montagem) return i;
    const doPlano = criativos.filter((c) => plano && c.plano_id === plano.id);
    const objetivo = plano && typeof plano.estrutura.objetivo === "string" ? plano.estrutura.objetivo : null;
    const grupo = grupoDoTipo(tipoDoBriefing(objetivo));
    const ativos = conta.anuncios.filter((a) => a.status === "ACTIVE" && a.formato === "imagem");
    const modelo = ativos.filter((a) => grupo && a.grupo === grupo).sort((a, b) => b.metricas.resultados - a.metricas.resultados || b.metricas.gasto - a.metricas.gasto)[0]
      ?? ativos.sort((a, b) => b.metricas.gasto - a.metricas.gasto)[0] ?? null;
    const teste = plano && plano.estrutura.teste && typeof plano.estrutura.teste === "object" ? plano.estrutura.teste as Record<string, unknown> : {};
    const verba = numeroOuNulo(plano ? (plano.estrutura.verba_diaria_total_brl ?? teste.orcamento_diario_brl) : null);
    const montagem: Montagem = completarMontagem(i.montagem, {
      criativos: doPlano.map((c) => ({ id: c.id, nome: c.nome, tem_arte: c.tem_arte })),
      modelo: modelo ? { ad_id: modelo.ad_id, nome: modelo.nome } : null,
      verba_diaria_brl: verba,
      objetivo,
      hoje: hojeSaoPaulo(),
      teto_diario_brl: extra.teto ?? null,
    });
    return { ...i, montagem, indisponivel: montagem.faltas.length ? montagem.faltas.join(" ") : i.indisponivel };
  });
  return { ...acoes, itens };
}

/** Monta na Meta com a arte e a copy de cada criativo aprovado do plano. */
async function montarComApoios(servico: SupabaseClient, clientId: string, i: ItemDaAcaoNaConta, grafo: GrafoMeta, contas: Set<string>): Promise<NonNullable<ItemDaAcaoNaConta["resultado"]>> {
  const m = i.montagem;
  if (!m) return { ok: false, motivo: "Montagem sem os dados do plano." };
  const apoios = (await Promise.all(m.criativos.map((c) => apoioDoCriativo(servico, clientId, c.id)))).filter((a): a is NonNullable<typeof a> => !!a);
  return await montarCampanhaNaMeta(i, grafo, apoios, contas);
}

/** Para onde ir depois de feito (contrato comum dos agentes): a campanha montada, ou "O que foi feito" na aba Conta. */
function caminhoDasAcoes(clientId: string, itens: ItemDaAcaoNaConta[]) {
  const montada = itens.find((i) => i.tipo === "montar_campanha_do_plano" && i.resultado && i.resultado.ok && i.resultado.criado && i.resultado.criado.campanha_id);
  if (montada && montada.resultado && montada.resultado.criado) {
    return caminhoSeguro({ rotulo: "Ir para a campanha montada", destino: `/mesa-ads?client=${clientId}&etapa=conta&campanha=${montada.resultado.criado.campanha_id}` });
  }
  if (itens.some((i) => i.resultado && i.resultado.ok && i.na_meta)) return caminhoSeguro({ rotulo: "Ver o que foi feito", destino: `/mesa-ads?client=${clientId}&etapa=conta&ver=feito` });
  return null;
}

/**
 * "Ele já vai fazendo": com o pedido de fazer (ou o plano mandado ao agente), executa agora o que é
 * seguro (acaoSemRisco: reversível e sem aumento de gasto; a montagem do plano quando o dono mandou o
 * plano), relendo a Meta antes. Travas: gestão ativa, nada em ensaio, nunca o último anúncio ativo,
 * regras do dono, no máximo 5 por mensagem. O resto fica para Confirmar.
 */
async function fazerOQueESeguro(
  servico: SupabaseClient,
  chamador: Chamador,
  e: { clientId: string; mensagemId: string; acoes: AcoesDaConta; executar: boolean; montar: boolean; conta: Awaited<ReturnType<typeof lerContaAoVivo>>; regras: RegraDoDonoTR[]; repetidos?: Set<string> },
): Promise<AcoesDaConta> {
  // Frente AG3 (29/09), regra inegociável: criar campanha (montar o plano) só com Confirmar, mesmo com o
  // plano mandado ao agente. `e.montar` segue aceito para não mudar quem chama, mas não executa mais sozinho.
  const candidato = (i: ItemDaAcaoNaConta) => !i.resultado && !i.ensaio && !i.indisponivel && acaoSemRisco(i);
  if (!e.executar || !e.acoes.itens.some(candidato)) return e.acoes;
  const precisaMeta = e.acoes.itens.some((i) => candidato(i) && i.na_meta);
  const [acesso, contas] = precisaMeta ? await Promise.all([acessoDeGestao(servico, e.clientId, { conferir: true }), contasMetaDoCliente(servico, e.clientId)]) : [null, new Set<string>()];
  const doAnuncio = new Map(e.conta.anuncios.map((a) => [a.ad_id, a]));
  const doConjunto = new Map(e.conta.conjuntos.map((g) => [g.adset_id, g]));
  const idsDoAlvo = (i: ItemDaAcaoNaConta) => {
    const id = i.alvo ? i.alvo.meta_id : "";
    const a = doAnuncio.get(id);
    if (a) return { meta_id: id, campanha_id: a.campaign_id ?? null, conjunto_id: a.conjunto_id ?? null };
    const g = doConjunto.get(id);
    if (g) return { meta_id: id, campanha_id: g.campaign_id ?? null, conjunto_id: id };
    return { meta_id: id, campanha_id: id, conjunto_id: null };
  };
  let ativos = e.conta.anuncios.filter((a) => a.status === "ACTIVE").length;
  let feitas = 0;
  const itens: ItemDaAcaoNaConta[] = [];
  for (const i of e.acoes.itens) {
    if (!candidato(i) || feitas >= 5) {
      itens.push(i);
      continue;
    }
    if (i.alvo && e.repetidos && e.repetidos.has(i.alvo.meta_id)) {
      itens.push({ ...i, motivo: `${i.motivo} Há mais de um item com este nome: fica para você confirmar que é este.`.trim() });
      continue;
    }
    if (i.tipo === "pausar" && i.alvo && i.alvo.nivel === "anuncio" && ativos <= 1) {
      itens.push({ ...i, motivo: `${i.motivo} Último anúncio ativo da conta: fica para você confirmar.`.trim() });
      continue;
    }
    const regra = i.alvo ? regraQueBarra(i.tipo === "pausar" ? "pausar" : "ajustar", idsDoAlvo(i), e.regras) : null;
    if (regra) {
      itens.push({ ...i, motivo: `${i.motivo} Regra sua ("${regra.texto}"): fica para você confirmar.`.trim() });
      continue;
    }
    const inicio = Date.now();
    let resultado: NonNullable<ItemDaAcaoNaConta["resultado"]>;
    if (i.na_meta) {
      if (!acesso || !acesso.grafo || !acesso.gestao.disponivel) {
        itens.push(i);
        continue;
      }
      resultado = i.tipo === "montar_campanha_do_plano" ? await montarComApoios(servico, e.clientId, i, acesso.grafo, contas) : await executarNaMeta(i, acesso.grafo, null, contas);
    } else {
      resultado = await executarItemInterno(servico, chamador, { id: e.mensagemId, client_id: e.clientId }, i);
    }
    await auditLog({
      correlationId: crypto.randomUUID(), toolName: `mesa_ads_acao_${i.tipo}`, origin: PRINCIPAL_MESA_ADS,
      keyId: `${PRINCIPAL_MESA_ADS}:${chamador.userId}`, scopes: [i.na_meta ? "ads:write" : "ads:mesa"],
      input: { client_id: e.clientId, mensagem_id: e.mensagemId, item: i.id, tipo: i.tipo, alvo: i.alvo, de: i.de, para: i.para, sozinho: true },
      success: !!resultado.ok, statusCode: resultado.ok ? 200 : 409, durationMs: Date.now() - inicio,
      errorCode: resultado.ok ? null : "nao_feito", errorMessage: resultado.ok ? null : resultado.motivo ?? null,
      resultRef: (resultado.criado && resultado.criado.campanha_id) || (i.alvo ? i.alvo.meta_id : e.mensagemId),
    });
    if (resultado.ok && i.tipo === "pausar" && i.alvo && i.alvo.nivel === "anuncio") ativos--;
    if (resultado.ok) feitas++;
    itens.push({ ...i, auto: true, resultado });
  }
  if (feitas) esquecerContextoDoCliente(e.clientId);
  const tudoFeito = itens.every((i) => !!i.resultado);
  return {
    ...e.acoes,
    itens,
    gestao: acesso ? { disponivel: acesso.gestao.disponivel, motivo: acesso.gestao.motivo } : e.acoes.gestao,
    caminho: caminhoDasAcoes(e.clientId, itens),
    ...(tudoFeito ? { executada_em: new Date().toISOString(), executada_por: chamador.userId } : {}),
  };
}

type RegraDoDonoTR = ReturnType<typeof normalizarRegras>[number];

/** Tipo de "O que foi feito" para cada ação do agente. */
const TIPO_NO_REGISTRO: Partial<Record<ItemDaAcaoNaConta["tipo"], string>> = {
  pausar: "pausar", ativar: "ativar", orcamento: "orcamento", renomear: "renomear", duplicar_anuncio: "duplicar_anuncio",
  trocar_criativo: "trocar_criativo", vincular_criativo: "vincular_criativo", montar_campanha_do_plano: "montar_campanha",
  // Frente AD4: a troca do "otimizar" entra como troca de criativo (mesma coluna, sem SQL novo).
  trocar_anuncio: "trocar_criativo",
};

/** Uma linha de "O que foi feito" (sem a tabela aplicada, não grava e segue). */
async function registrarNoQueFoiFeito(servico: SupabaseClient, clientId: string, criadoPor: string | null, linha: Omit<RegistroDaRotina, "tipo" | "estado"> & { tipo: string; estado: string; item_id?: string | null }): Promise<string | null> {
  const { data, error } = await servico.from("ads_rotina_acoes").insert({
    client_id: clientId,
    rodada_id: linha.rodada_id,
    origem: linha.origem,
    tipo: linha.tipo,
    estado: linha.estado,
    alvo: linha.alvo,
    resumo: semTravessao(linha.resumo).slice(0, 600),
    porque: semTravessao(linha.porque).slice(0, 2000),
    prova: linha.prova,
    desfazer: linha.desfazer,
    mensagem_id: linha.mensagem_id ?? null,
    item_id: linha.item_id ?? null,
    criado_por: criadoPor,
  }).select("id").maybeSingle();
  if (error) {
    if (!erroDeTabelaAusente(error)) console.error("[mesa-ads] o que foi feito nao gravado", { code: error.code });
    return null;
  }
  return data ? (data as { id: string }).id : null;
}

/**
 * Dossiê: cada ação feita vira movimento do cliente pelo caminho que já existe (project_memory do
 * tipo 'acao' entra em movimentos_do_cliente como "Ação feita", interno) e o cliente vai para a fila
 * do dossiê (dossie_enfileirar; o cron de 1 min reescreve). Nunca reescreve o dossiê aqui.
 */
async function mandarAoDossie(servico: SupabaseClient, clientId: string, criadoPor: string | null, titulo: string, conteudo: string, metadata: Record<string, unknown>) {
  const projeto = await projetoAtivo(servico, clientId).catch((e) => (registrarFalha("mesa-ads: projetoAtivo falhou", e), null));
  const { error } = await servico.from("project_memory").insert({
    client_id: clientId,
    project_id: projeto,
    kind: "acao",
    source: "mesa_ads",
    title: semTravessao(`Feito · ${titulo}`).slice(0, 200),
    content: semTravessao(conteudo).slice(0, 8000),
    tags: ["acao", "trafego", "mesa_ads"],
    metadata: { ...metadata, client_visible: false, auto: true },
    created_by: criadoPor,
  });
  if (error) console.error("[mesa-ads] dossie: movimento nao gravado", { code: error.code });
  await Promise.resolve(servico.rpc("dossie_enfileirar", { _client_id: clientId, _motivo: "mesa_ads_trafego" })).then(...registrarSeFalhar("mesa-ads: dossie_enfileirar falhou", { client_id: clientId }));
}

/** Aviso para quem cuida do cliente (um fato, um aviso; avisar_equipe_do_cliente, SQL N-01). */
async function avisarEquipeDoCliente(servico: SupabaseClient, clientId: string, mensagem: string) {
  const { error } = await servico.rpc("avisar_equipe_do_cliente", { _client_id: clientId, _message: semTravessao(mensagem).slice(0, 500), _type: "update", _link: `/mesa-ads?client=${clientId}&etapa=conta&ver=feito` });
  if (error) console.error("[mesa-ads] aviso da rotina nao enviado", { code: error.code });
}

/** Frase curta do que o agente fez num item (para "O que foi feito" e o dossiê). */
function resumoDoItemFeito(i: ItemDaAcaoNaConta): string {
  const alvo = i.alvo ? `${i.alvo.nivel === "campanha" ? "a campanha" : i.alvo.nivel === "conjunto" ? "o conjunto" : "o anúncio"} ${i.alvo.nome}` : "";
  const de = i.de && typeof i.de.orcamento_diario_brl === "number" ? i.de.orcamento_diario_brl : null;
  const para = i.para && typeof i.para.orcamento_diario_brl === "number" ? i.para.orcamento_diario_brl : null;
  const brlCurto = (v: number | null) => (v === null ? "?" : `R$ ${v.toFixed(2).replace(".", ",")}`);
  switch (i.tipo) {
    case "pausar": return `Pausei ${alvo}.`;
    case "ativar": return `Ativei ${alvo}.`;
    case "orcamento": return `Mudei a verba diária de ${alvo} de ${brlCurto(de)} para ${brlCurto(para)}.`;
    case "renomear": return `Renomeei ${alvo} para ${i.texto ?? ""}.`;
    case "duplicar_anuncio": return `Dupliquei ${alvo} num conjunto novo pausado.`;
    case "trocar_criativo": return `Subi o criativo ${i.criativo ? i.criativo.nome : ""} como anúncio novo pausado.`;
    case "vincular_criativo": return `Liguei ${alvo} ao criativo ${i.criativo ? i.criativo.nome : ""}.`;
    case "montar_campanha_do_plano": return `Montei a campanha do plano ${i.montagem ? i.montagem.plano_nome : ""} na Meta, pausada.`;
    case "trocar_anuncio": return `Troquei o criativo de ${alvo}: anúncio novo com ${i.criativo ? i.criativo.nome : "o criativo do acervo"} no mesmo conjunto e o antigo pausado.`;
    default: return `${i.tipo}: feito.`;
  }
}

/** "Tentei pausar o anúncio X." (o que o agente tentou e a Meta ou o painel recusou). */
function resumoDaTentativa(i: ItemDaAcaoNaConta): string {
  const alvo = i.alvo ? `${i.alvo.nivel === "campanha" ? "a campanha" : i.alvo.nivel === "conjunto" ? "o conjunto" : "o anúncio"} ${i.alvo.nome}` : "";
  const verbo: Partial<Record<ItemDaAcaoNaConta["tipo"], string>> = {
    pausar: "pausar", ativar: "ativar", orcamento: "mudar a verba diária de", renomear: "renomear", duplicar_anuncio: "duplicar",
    trocar_criativo: "subir o criativo novo em", vincular_criativo: "ligar ao criativo da Mesa", montar_campanha_do_plano: "montar a campanha do plano",
    trocar_anuncio: "trocar o criativo de",
  };
  return `Tentei ${verbo[i.tipo] ?? i.tipo} ${alvo}`.replace(/\s+/g, " ").trim() + ", mas não deu.";
}

/**
 * Ações do agente sênior tentadas agora: as feitas vão para "O que foi feito" (com a prova) e o dossiê;
 * as que não deram (frente AD, 28/09: "quando eu pedi, eu não sei se ele fez") ficam registradas como
 * "falhou", com o motivo e o que fazer, sem Desfazer e sem ir ao dossiê.
 */
async function registrarFeitosDoAgente(servico: SupabaseClient, chamador: Chamador, clientId: string, mensagemId: string, itens: ItemDaAcaoNaConta[]) {
  const daConta = itens.filter((i) => i.resultado && TIPO_NO_REGISTRO[i.tipo]);
  if (!daConta.length) return;
  const { data: msg } = await servico.from("agente_mensagens").select("anexos").eq("id", mensagemId).maybeSingle();
  const anexos = Array.isArray((msg as { anexos?: unknown } | null)?.anexos) ? (msg as { anexos: Record<string, unknown>[] }).anexos : [];
  const estrategia = anexos.find((a) => a && a.tipo === "estrategia") ?? null;
  const numeros = estrategia && estrategia.numeros && typeof estrategia.numeros === "object" ? estrategia.numeros : null;
  for (const i of daConta) {
    const ok = !!(i.resultado && i.resultado.ok);
    const resumo = ok ? resumoDoItemFeito(i) : resumoDaTentativa(i);
    const prova = {
      numeros,
      fonte: numeros ? "Meta Ads, coletado pelo painel (o que o agente viu)" : "Conversa com o agente sênior",
      sincronizado_em: numeros && typeof (numeros as Record<string, unknown>).atualizado_em === "string" ? (numeros as Record<string, unknown>).atualizado_em : null,
      regra: i.motivo,
      antes: i.de,
      depois: i.resultado ? i.resultado.depois ?? null : null,
      // Frente AD: a hora da escrita, a hora da releitura na Meta e o que a Meta respondeu.
      feito_em: i.resultado ? i.resultado.feito_em ?? null : null,
      relido_na_meta_em: i.resultado ? i.resultado.relido_em ?? null : null,
      resposta_meta: i.resultado ? i.resultado.resposta ?? null : null,
      decisao: !ok
        ? `Não feito: ${(i.resultado && i.resultado.motivo) || "a Meta recusou."}`
        : i.auto ? "Feito sozinho: a equipe pediu para fazer e a ação é reversível e sem aumento de gasto." : "Confirmado pela equipe no cartão do agente sênior.",
      criado: i.resultado ? i.resultado.criado ?? null : null,
      // Contrato comum dos agentes: a campanha montada abre filtrada na aba Conta.
      caminho: i.resultado && i.resultado.criado && i.resultado.criado.campanha_id ? caminhoSeguro({ rotulo: "Ir para a campanha montada", destino: `/mesa-ads?client=${clientId}&etapa=conta&campanha=${i.resultado.criado.campanha_id}` }) : null,
    };
    await registrarNoQueFoiFeito(servico, clientId, chamador.userId, {
      rodada_id: null,
      origem: "agente",
      tipo: TIPO_NO_REGISTRO[i.tipo] as string,
      estado: ok ? "feita" : "falhou",
      alvo: i.alvo ? { nivel: i.alvo.nivel, meta_id: i.alvo.meta_id, nome: i.alvo.nome } : i.resultado && i.resultado.criado && i.resultado.criado.campanha_id ? { nivel: "campanha", meta_id: i.resultado.criado.campanha_id, nome: i.montagem ? i.montagem.campanha_nome : "Campanha montada" } : null,
      resumo,
      porque: ok ? i.motivo || "Pedido da equipe ao agente sênior." : (i.resultado && i.resultado.motivo) || "A Meta recusou.",
      prova,
      desfazer: ok && temReverso(i) ? { mensagem_id: mensagemId, item_id: i.id } : null,
      mensagem_id: mensagemId,
      item_id: i.id,
    });
    if (!ok) continue;
    await mandarAoDossie(servico, clientId, chamador.userId, `Agente sênior de tráfego: ${resumo}`, `${i.motivo || ""} ${prova.decisao}`.trim(), { origem: "mesa_ads_agente", mensagem_id: mensagemId, item: i.id, tipo: i.tipo });
  }
}

/** Marca em "O que foi feito" o que voltou pelo Desfazer (e manda ao dossiê). */
async function marcarDesfeitosNoRegistro(servico: SupabaseClient, chamador: Chamador, clientId: string, mensagemId: string, itens: ItemDaAcaoNaConta[]) {
  for (const i of itens) {
    const { error } = await servico.from("ads_rotina_acoes").update({ estado: "desfeita", desfeita_em: new Date().toISOString(), desfeita_por: chamador.userId })
      .eq("client_id", clientId).eq("mensagem_id", mensagemId).eq("item_id", i.id).eq("estado", "feita");
    if (error && !erroDeTabelaAusente(error)) console.error("[mesa-ads] desfeito nao marcado", { code: error.code });
    await mandarAoDossie(servico, clientId, chamador.userId, `Desfeito pela equipe: ${resumoDoItemFeito(i)}`, "A equipe desfez a ação do agente de tráfego; a conta voltou como estava.", { origem: "mesa_ads_desfazer", mensagem_id: mensagemId, item: i.id });
  }
}

/**
 * conta_montagem_ativar { mensagem_id, item } -> { anexo, custo_usd: 0 }
 * O Confirmar para ativar a campanha montada (começa a gastar): relê cada parte e só ativa o que
 * ainda está pausado como o painel deixou. Desfazer depois arquiva a campanha.
 */
async function contaMontagemAtivar(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const { m, anexo, gravar } = await anexoDaMensagemDoAgente(servico, chamador, corpo.mensagem_id, "acoes_conta");
  const acoes = anexo as unknown as AcoesDaConta;
  const i = (Array.isArray(acoes.itens) ? acoes.itens : []).find((x) => x.id === String(corpo.item ?? "") && x.tipo === "montar_campanha_do_plano");
  if (!i) throw new ErroHttp(404, "montagem_inexistente", "Esta mensagem não tem campanha montada com este item.");
  const [acesso, contas] = await Promise.all([acessoDeGestao(servico, m.client_id, { conferir: true }), contasMetaDoCliente(servico, m.client_id)]);
  if (!acesso.grafo || !acesso.gestao.disponivel) throw new ErroHttp(409, "sem_gestao", acesso.gestao.motivo || "Sem permissão de gestão na Meta.");
  const inicio = Date.now();
  const r = await ativarMontagem(i, acesso.grafo, contas);
  await auditLog({
    correlationId: crypto.randomUUID(), toolName: "mesa_ads_ativar_campanha_montada", origin: PRINCIPAL_MESA_ADS,
    keyId: `${PRINCIPAL_MESA_ADS}:${chamador.userId}`, scopes: ["ads:write"],
    input: { client_id: m.client_id, mensagem_id: m.id, item: i.id, criado: i.resultado ? i.resultado.criado : null },
    success: r.ok, statusCode: r.ok ? 200 : 409, durationMs: Date.now() - inicio, errorCode: r.ok ? null : "nao_ativada", errorMessage: r.ok ? null : r.motivo ?? null,
    resultRef: i.resultado && i.resultado.criado ? i.resultado.criado.campanha_id : m.id,
  });
  if (!r.ok) throw new ErroHttp(409, "campanha_nao_ativada", r.motivo || "A campanha não foi ativada.");
  const agora = new Date().toISOString();
  const itens = acoes.itens.map((x) => (x.id === i.id && x.resultado ? { ...x, resultado: { ...x.resultado, ativada_em: agora } } : x));
  esquecerContextoDoCliente(m.client_id);
  const novo = await gravar({ ...anexo, itens });
  const campanhaId = i.resultado && i.resultado.criado ? i.resultado.criado.campanha_id : "";
  const resumo = `Ativei a campanha montada ${i.montagem ? i.montagem.campanha_nome : ""}.`;
  await registrarNoQueFoiFeito(servico, m.client_id, chamador.userId, {
    rodada_id: null, origem: "agente", tipo: "ativar_campanha", estado: "feita",
    alvo: { nivel: "campanha", meta_id: campanhaId, nome: i.montagem ? i.montagem.campanha_nome : "Campanha montada" },
    resumo, porque: "Confirmado pela equipe: a campanha do plano de teste começa a rodar.",
    prova: { antes: { status: "PAUSED" }, depois: r.depois ?? null, verba_diaria_brl: i.montagem ? i.montagem.verba_diaria_brl : null, decisao: "Confirmado pela equipe." },
    desfazer: null, mensagem_id: m.id, item_id: i.id,
  });
  await mandarAoDossie(servico, m.client_id, chamador.userId, `Agente sênior de tráfego: ${resumo}`, `Verba diária de R$ ${(i.montagem?.verba_diaria_brl ?? 0).toFixed(2).replace(".", ",")}, confirmada pela equipe.`, { origem: "mesa_ads_agente", mensagem_id: m.id, item: i.id, tipo: "ativar_campanha" });
  return json({ anexo: novo, caminho: caminhoSeguro({ rotulo: "Ir para a campanha", destino: `/mesa-ads?client=${m.client_id}&etapa=conta&campanha=${campanhaId}` }), custo_usd: 0 });
}

// ---- memória da conta em 8 camadas (modulos/memoria-da-conta.ts, 12/10/2026)

type MemoriaLida = { disponivel: boolean; versao: number; preenchidas: CamadasPreenchidas; financas: Financas; atualizada_em: string | null };

/** A versão atual do que a equipe preencheu, com as contas da C01. Nunca lança: sem tabela ou sem linha, volta vazia. */
async function lerMemoriaDaConta(servico: SupabaseClient, clientId: string): Promise<MemoriaLida> {
  const { data, error } = await servico.from("ads_memoria_da_conta").select("versao, camadas, criado_em").eq("client_id", clientId).eq("atual", true).maybeSingle();
  if (error && !erroDeTabelaAusente(error)) registrarFalha("mesa-ads: memória da conta não lida", error);
  const linha = (data as { versao: number; camadas: unknown; criado_em: string } | null) ?? null;
  const preenchidas = normalizarCamadas(linha ? linha.camadas : {});
  return { disponivel: !error, versao: linha ? linha.versao : 0, preenchidas, financas: calcularFinancas(preenchidas.financas), atualizada_em: linha ? linha.criado_em : null };
}

const NOME_DO_LIMITE: Record<keyof Limites, string> = {
  custo_alvo_brl: "Custo-alvo por resultado",
  multiplo_sem_resultado: "Pausar sem resultado depois de gastar",
  gasto_minimo_brl: "Gasto mínimo antes de julgar",
  multiplo_custo_alto: "Custo alto quando passa do alvo em",
  resultados_min_para_custo: "Resultados mínimos para julgar custo",
  ctr_minimo_pct: "CTR de link mínimo",
  impressoes_minimas: "Impressões mínimas para julgar CTR",
  frequencia_maxima: "Frequência de alerta (7 dias)",
  dias_aprendizado: "Dias de aprendizado antes de julgar custo",
  queda_ctr_pct: "Fadiga: queda do CTR na semana",
  alta_custo_pct: "Alerta: alta do custo por resultado na semana",
};
function valorDoLimite(k: keyof Limites, v: number | null): string {
  if (v === null) return "sem valor";
  const n = String(v).replace(".", ",");
  if (k === "custo_alvo_brl" || k === "gasto_minimo_brl") return `R$ ${v.toFixed(2).replace(".", ",")}`;
  if (k === "multiplo_sem_resultado") return `${n} vezes o custo-alvo`;
  if (k === "multiplo_custo_alto") return `${n} vezes`;
  if (k === "ctr_minimo_pct" || k === "queda_ctr_pct" || k === "alta_custo_pct") return `${n}%`;
  if (k === "dias_aprendizado") return `${n} dias`;
  return n;
}

/** As 8 camadas montadas: o que a equipe preencheu + o que o código lê das tabelas que já existem. */
async function memoriaMontada(servico: SupabaseClient, clientId: string, e: {
  memoria: MemoriaLida;
  conta: Awaited<ReturnType<typeof lerContaAoVivo>>;
  feito: { quando: string; resumo: string; porque: string }[];
  limites: Limites;
  fontes: Record<keyof Limites, FonteDoLimite>;
  regrasDoDono: string[];
}): Promise<CamadaMontada[]> {
  const [aprendQ, ofertasQ, coletaQ] = await Promise.all([
    servico.from("ads_aprendizados").select("texto").eq("client_id", clientId).order("criado_em", { ascending: false }).limit(6),
    servico.from("ads_ofertas").select("nome").eq("client_id", clientId).eq("status", "arquivada").order("atualizado_em", { ascending: false }).limit(5),
    servico.from("ads_creative_daily").select("captured_at").eq("client_id", clientId).order("captured_at", { ascending: false }).limit(1),
  ]);
  const reais = (v: number | null) => (v === null ? "sem dado" : `R$ ${v.toFixed(2).replace(".", ",")}`);
  const anuncios = e.conta.anuncios;
  const comResultado = anuncios.filter((a) => a.metricas.resultados > 0 && a.metricas.gasto >= e.limites.gasto_minimo_brl && a.metricas.custo_por_resultado !== null);
  const porCusto = [...comResultado].sort((a, b) => (a.metricas.custo_por_resultado as number) - (b.metricas.custo_por_resultado as number));
  const linhaDoAnuncio = (a: (typeof anuncios)[number]) =>
    `${a.nome ?? "anúncio"} (${a.metricas.resultado_rotulo}: ${reais(a.metricas.custo_por_resultado)} cada, ${a.metricas.resultados} no período, CTR ${a.metricas.ctr_saida_pct !== null ? String(a.metricas.ctr_saida_pct).replace(".", ",") + "%" : "sem dado"})`;
  const alvo = e.limites.custo_alvo_brl;
  const semResultado = alvo !== null
    ? anuncios.filter((a) => a.metricas.resultados === 0 && a.metricas.gasto >= alvo * e.limites.multiplo_sem_resultado).map((a) => `${a.nome ?? "anúncio"} (gastou ${reais(a.metricas.gasto)} sem resultado)`)
    : [];
  const ultima = ((coletaQ.data as { captured_at: string }[] | null) ?? [])[0]?.captured_at ?? null;
  const horas = ultima ? Math.round((Date.now() - Date.parse(ultima)) / 3600_000) : null;
  return montarCamadas({
    preenchidas: e.memoria.preenchidas,
    financas: e.memoria.financas,
    mapa: {
      campanhas_ativas: e.conta.campanhas.filter((c) => c.ativa_confirmada).slice(0, 8).map((c) => `${c.nome ?? c.campaign_id}${c.orcamento_diario !== null ? ` (verba diária ${reais(c.orcamento_diario)})` : ""}`),
      pausados_recentes: anuncios.filter((a) => a.status !== "ACTIVE" && a.metricas.gasto > 0).slice(0, 6).map((a) => a.nome ?? "anúncio"),
      feito_recente: e.feito.slice(0, 6).map((f) => `${f.quando.slice(0, 10)}: ${f.resumo}`),
      ofertas_arquivadas: ((ofertasQ.data as { nome: string | null }[] | null) ?? []).map((o) => o.nome ?? "oferta").filter(Boolean),
    },
    regras: {
      limites: (Object.keys(NOME_DO_LIMITE) as (keyof Limites)[]).map((k) => ({ nome: NOME_DO_LIMITE[k], valor: valorDoLimite(k, e.limites[k] as number | null), fonte: fonteDoAlvoEmTexto(e.fontes[k]) })),
      // Só as regras da rotina de tráfego: as aprendidas na conversa (inclusive as gerais, de outras áreas)
      // já vão no bloco de regras do sistema; repetir aqui só fazia ruído (teste real de 12/10).
      ensinadas: e.regrasDoDono.slice(0, 12),
    },
    biblioteca: {
      aprendizados: ((aprendQ.data as { texto: string | null }[] | null) ?? []).map((a) => String(a.texto ?? "").slice(0, 240)).filter(Boolean),
      vencedores: porCusto.slice(0, 3).map(linhaDoAnuncio),
      perdedores: [...porCusto.slice(3).slice(-2).reverse().map(linhaDoAnuncio), ...semResultado].slice(0, 4),
    },
    atualidade: { ultima_coleta: ultima, horas_desde_a_coleta: horas, contas_conectadas: e.conta.contas.length },
  });
}

/** Limites efetivos para a memória (sem o Jev do nicho, que custa: a referência do nicho fica de fora aqui). */
function limitesParaAMemoria(memoria: MemoriaLida, conta: Awaited<ReturnType<typeof lerContaAoVivo>>, rotina: LinhaDaRotina | null, briefing: { objetivo?: Record<string, unknown> | null } | null) {
  const r = retratoDaContaAoVivo(conta);
  return limitesEfetivos({
    dono: configDaLinha(rotina).limites,
    custoDaFinanca: custoAlvoDasFinancas(memoria.financas, r.objetivo_tipo),
    custoDoBriefing: numeroOuNulo((briefing?.objetivo ?? {}).custo_toleravel_brl),
    custoMedioDaConta: r.totais.custo_por_resultado,
    resultadosDaConta: r.totais.resultados,
  });
}

/** memoria_ler { client_id } -> { disponivel, versao, atualizada_em, preenchidas, financas, camadas, custo_usd: 0 }. Grátis. */
async function memoriaLer(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const clientId = String(corpo.client_id ?? "");
  await exigirAcessoAoCliente(chamador, clientId);
  const [memoria, conta, rotina, briefing, feito] = await Promise.all([
    lerMemoriaDaConta(servico, clientId),
    lerContaAoVivo(servico, clientId, 30),
    lerLinhaDaRotina(servico, clientId),
    carregarBriefing(servico, clientId).catch(() => null),
    oQueFoiFeitoParaOAgente(servico, clientId),
  ]);
  const { limites, fontes } = limitesParaAMemoria(memoria, conta, rotina, briefing);
  const regrasDoDono = regrasQueValem(configDaLinha(rotina).regras, hojeSaoPaulo()).map((x) => regraEmTexto(x));
  const camadas = await memoriaMontada(servico, clientId, { memoria, conta, feito, limites, fontes, regrasDoDono });
  return json({ disponivel: memoria.disponivel, versao: memoria.versao, atualizada_em: memoria.atualizada_em, preenchidas: memoria.preenchidas, financas: memoria.financas, camadas, custo_usd: 0 });
}

/**
 * memoria_salvar { client_id, camadas, versao } -> igual ao memoria_ler.
 * Grava uma versão nova (a anterior vira histórico). Conflito de versão: 409, a tela relê.
 */
async function memoriaSalvar(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const clientId = String(corpo.client_id ?? "");
  await exigirAcessoAoCliente(chamador, clientId);
  const camadas = normalizarCamadas(corpo.camadas);
  const esperada = typeof corpo.versao === "number" && Number.isInteger(corpo.versao) ? corpo.versao : null;
  const { data, error } = await servico.rpc("ads_memoria_salvar", { _client_id: clientId, _camadas: camadas, _motivo: texto(corpo.motivo, 200) || "Atualizada na Conta da Mesa Ads", _autor: chamador.userId, _versao_esperada: esperada });
  if (error) {
    if (erroDeTabelaAusente(error)) throw new ErroHttp(409, "memoria_em_preparacao", "A memória da conta está em preparação no banco.");
    if (/conflict/i.test(error.message)) throw new ErroHttp(409, "memoria_mudou", "Alguém salvou a memória enquanto você editava. Abra de novo para ver a versão atual.");
    throw new ErroHttp(503, "memoria_nao_salva", "Não foi possível salvar a memória da conta.");
  }
  const nova = data as { versao: number } | null;
  await auditLog({
    correlationId: crypto.randomUUID(), toolName: "mesa_ads_memoria_salvar", origin: PRINCIPAL_MESA_ADS, keyId: `${PRINCIPAL_MESA_ADS}:${chamador.userId}`, scopes: ["ads:mesa"],
    input: { client_id: clientId, versao: nova ? nova.versao : null }, success: true, statusCode: 200, durationMs: 0, resultRef: clientId,
  });
  return memoriaLer(servico, chamador, { client_id: clientId });
}

// ---- alertas da Conta ao vivo e auditoria da conta (modulos/alertas-da-conta.ts e auditoria-da-conta.ts, 12/10/2026)

/** Horas desde a última coleta da Meta (ads_creative_daily) e os tipos de ação que chegaram (para saber se há conversão). */
async function coletaDaConta(servico: SupabaseClient, clientId: string): Promise<{ horas: number | null; tipos: string[] }> {
  const desde = new Date(Date.now() - 30 * 86400_000).toISOString().slice(0, 10);
  const [ultimaQ, acoesQ] = await Promise.all([
    servico.from("ads_creative_daily").select("captured_at").eq("client_id", clientId).order("captured_at", { ascending: false }).limit(1),
    servico.from("ads_creative_daily_leitura").select("actions").eq("client_id", clientId).gte("day", desde).limit(400),
  ]);
  const ultima = ((ultimaQ.data as { captured_at: string }[] | null) ?? [])[0]?.captured_at ?? null;
  const tipos = new Set<string>();
  for (const l of (acoesQ.data as { actions: unknown }[] | null) ?? []) {
    if (Array.isArray(l.actions)) for (const a of l.actions) if (a && typeof a === "object" && typeof (a as { action_type?: unknown }).action_type === "string") tipos.add((a as { action_type: string }).action_type);
  }
  return { horas: ultima ? Math.round((Date.now() - Date.parse(ultima)) / 3600_000) : null, tipos: [...tipos] };
}

/** Os alertas da conta com a régua da memória (C01 e C04). Nunca lança. */
function alertasParaAConta(conta: Awaited<ReturnType<typeof lerContaAoVivo>>, memoria: MemoriaLida, limites: Limites, horas: number | null): Alerta[] {
  try {
    return alertasDaConta({
      retrato: retratoDaContaAoVivo(conta),
      limites,
      custo_maximo_brl: memoria.financas.custo_maximo_brl,
      roas_de_equilibrio: memoria.financas.roas_de_equilibrio,
      roas_da_conta: typeof conta.totais.roas === "number" ? conta.totais.roas : null,
      horas_desde_a_coleta: horas,
    });
  } catch (e) {
    registrarFalha("mesa-ads: alertas da conta não calculados", e);
    return [];
  }
}

/** conta_alertas { client_id, dias? (14) } -> { alertas, periodo, custo_usd: 0 }. Grátis, só leitura. */
async function contaAlertas(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const clientId = String(corpo.client_id ?? "");
  await exigirAcessoAoCliente(chamador, clientId);
  const dias = [7, 14, 30].includes(Number(corpo.dias)) ? Number(corpo.dias) : 14;
  const [conta, memoria, rotina, briefing, coleta] = await Promise.all([
    lerContaAoVivo(servico, clientId, dias),
    lerMemoriaDaConta(servico, clientId),
    lerLinhaDaRotina(servico, clientId),
    carregarBriefing(servico, clientId).catch(() => null),
    coletaDaConta(servico, clientId),
  ]);
  const { limites } = limitesParaAMemoria(memoria, conta, rotina, briefing);
  return json({ alertas: alertasParaAConta(conta, memoria, limites, coleta.horas), periodo: conta.periodo, conectada: conta.conectada, custo_usd: 0 });
}

const COLUNAS_DA_AUDITORIA = "id, plataforma, nota, cobertura, faixa, categorias, controles, periodo, criado_em";

/** A auditoria de um cliente (código, sem IA, sem custo), guardada. Serve à tela (com a pessoa) e ao robô semanal (sem pessoa). */
async function auditoriaDoCliente(servico: SupabaseClient, clientId: string, criadoPor: string | null) {
  const [conta, memoria, rotina, briefing, coleta, anteriorQ] = await Promise.all([
    lerContaAoVivo(servico, clientId, 30),
    lerMemoriaDaConta(servico, clientId),
    lerLinhaDaRotina(servico, clientId),
    carregarBriefing(servico, clientId).catch(() => null),
    coletaDaConta(servico, clientId),
    servico.from("ads_auditorias").select(COLUNAS_DA_AUDITORIA).eq("client_id", clientId).order("criado_em", { ascending: false }).limit(1),
  ]);
  if (!conta.conectada) throw new ErroHttp(409, "conta_nao_conectada", "A conta de anúncios deste cliente não está conectada.");
  const { limites } = limitesParaAMemoria(memoria, conta, rotina, briefing);
  const alertas = alertasParaAConta(conta, memoria, limites, coleta.horas);
  const controles = controlesDaConta({
    conectada: conta.conectada,
    retrato: retratoDaContaAoVivo(conta),
    anuncios: conta.anuncios.map((a) => ({ ad_id: a.ad_id, nome: a.nome ?? null, status: a.status ?? null, formato: a.formato ?? null, peca: a.peca ?? null, gasto: a.metricas.gasto, impressoes: a.metricas.impressoes, resultados: a.metricas.resultados, ctr_saida_pct: a.metricas.ctr_saida_pct })),
    limites,
    financas: { custo_maximo_brl: memoria.financas.custo_maximo_brl, faltando: memoria.financas.faltando },
    confiabilidade: memoria.preenchidas.confiabilidade,
    alertas,
    mix_alertas: conta.mix_objetivos.alertas,
    horas_desde_a_coleta: coleta.horas,
    tipos_de_acao_vistos: coleta.tipos,
  });
  const nota = notaDaAuditoria(controles);
  const linha = { client_id: clientId, plataforma: "meta", nota: nota.nota, cobertura: nota.cobertura, faixa: nota.faixa, categorias: nota.categorias, controles, periodo: conta.periodo, criado_por: criadoPor };
  const { data, error } = await servico.from("ads_auditorias").insert(linha).select(COLUNAS_DA_AUDITORIA).single();
  if (error && !erroDeTabelaAusente(error)) registrarFalha("mesa-ads: auditoria não guardada", error);
  const anterior = ((anteriorQ.data as Record<string, unknown>[] | null) ?? [])[0] ?? null;
  return { auditoria: { ...(data ?? { ...linha, criado_em: new Date().toISOString() }), prioridades: nota.prioridades }, anterior, alertas, nota };
}

/** auditoria_rodar { client_id } -> { auditoria, anterior, custo_usd: 0 }. Calculada em código (sem IA, sem custo) e guardada. */
async function auditoriaRodar(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const clientId = String(corpo.client_id ?? "");
  await exigirAcessoAoCliente(chamador, clientId);
  const { auditoria, anterior, alertas, nota } = await auditoriaDoCliente(servico, clientId, chamador.userId);
  await auditLog({
    correlationId: crypto.randomUUID(), toolName: "mesa_ads_auditoria_rodar", origin: PRINCIPAL_MESA_ADS, keyId: `${PRINCIPAL_MESA_ADS}:${chamador.userId}`, scopes: ["ads:mesa"],
    input: { client_id: clientId, nota: nota.nota, cobertura: nota.cobertura }, success: true, statusCode: 200, durationMs: 0, resultRef: clientId,
  });
  return json({ auditoria, anterior, alertas, custo_usd: 0 });
}

/** Uma auditoria por semana: o robô pula quem já foi auditado nos últimos 6 dias (na tela ou pelo robô). */
const DIAS_ENTRE_AUDITORIAS_DO_ROBO = 6;

/**
 * auditoria_cron (só com x-cron-secret; 12/10/2026): até 2 clientes com conta de anúncios ativa e
 * sem auditoria nos últimos 6 dias, quem nunca foi auditado primeiro. Código puro (sem IA, sem
 * custo, sem tocar na conta); o resultado fica em ads_auditorias para a tela e para o Hermes (MCP).
 */
async function auditoriaCron(servico: SupabaseClient, inicioMs: number) {
  const { data: contas, error } = await servico.from("external_accounts").select("client_id").eq("platform", "meta_ads").eq("status", "active");
  if (error) return json({ auditorias: [], motivo: "contas_indisponiveis", custo_usd: 0 });
  const clientes = [...new Set(((contas as { client_id: string }[] | null) ?? []).map((c) => c.client_id).filter(Boolean))];
  if (!clientes.length) return json({ auditorias: [], custo_usd: 0 });
  const desde = new Date(Date.now() - DIAS_ENTRE_AUDITORIAS_DO_ROBO * 86_400_000).toISOString();
  const { data: recentes } = await servico.from("ads_auditorias").select("client_id, criado_em").in("client_id", clientes).order("criado_em", { ascending: false }).limit(500);
  const ultima = new Map<string, string>();
  for (const r of (recentes as { client_id: string; criado_em: string }[] | null) ?? []) if (!ultima.has(r.client_id)) ultima.set(r.client_id, r.criado_em);
  const fila = clientes
    .filter((c) => !ultima.has(c) || (ultima.get(c) as string) < desde)
    .sort((a, b) => (ultima.get(a) ?? "").localeCompare(ultima.get(b) ?? ""))
    .slice(0, CLIENTES_POR_RODADA_DO_CRON);
  const auditorias: Record<string, unknown>[] = [];
  for (const clientId of fila) {
    if (Date.now() - inicioMs > 250_000) break;
    try {
      const r = await auditoriaDoCliente(servico, clientId, null);
      auditorias.push({ client_id: clientId, nota: r.nota.nota, faixa: r.nota.faixa });
    } catch (e) {
      console.error("[mesa-ads] auditoria do robô falhou", { client_id: clientId, erro: e instanceof Error ? e.name : "desconhecido" });
      auditorias.push({ client_id: clientId, nota: null, motivo: e instanceof ErroHttp ? e.codigo : "falha" });
    }
  }
  return json({ auditorias, restam: Math.max(0, clientes.filter((c) => !ultima.has(c) || (ultima.get(c) as string) < desde).length - fila.length), custo_usd: 0 });
}

/** auditoria_ler { client_id } -> { ultimas: até 6 rodadas, custo_usd: 0 }. */
async function auditoriaLer(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const clientId = String(corpo.client_id ?? "");
  await exigirAcessoAoCliente(chamador, clientId);
  const { data, error } = await servico.from("ads_auditorias").select(COLUNAS_DA_AUDITORIA).eq("client_id", clientId).order("criado_em", { ascending: false }).limit(6);
  if (error && !erroDeTabelaAusente(error)) throw new ErroHttp(503, "auditoria_indisponivel", "Não foi possível ler as auditorias agora.");
  const ultimas = ((data as Record<string, unknown>[] | null) ?? []).map((a) => ({ ...a, prioridades: notaDaAuditoria((a.controles as Controle[]) ?? []).prioridades }));
  return json({ ultimas, custo_usd: 0 });
}

// ---- rotina de monitoramento (rotina-trafego.ts e rotina-rodada.ts)

const COLUNAS_DA_ROTINA = "client_id, ligada, teto_diario_brl, subida_max_pct, max_acoes_rodada, max_acoes_dia, limites, regras, estado, ultima_rodada_em, proxima_rodada_em, ligada_em, ligada_por, pausada_em, pausada_por, atualizado_em";

/** A rotina do cliente para a tela (config, regras, estado) e o "O que foi feito" recente. */
async function rotinaParaATela(servico: SupabaseClient, clientId: string) {
  const [linhaQ, acoesQ] = await Promise.all([
    servico.from("ads_rotina").select(COLUNAS_DA_ROTINA).eq("client_id", clientId).maybeSingle(),
    servico.from("ads_rotina_acoes").select("id, rodada_id, origem, tipo, estado, alvo, resumo, porque, prova, resultado_depois, mensagem_id, item_id, desfazer, criado_em, desfeita_em").eq("client_id", clientId).order("criado_em", { ascending: false }).limit(40),
  ]);
  if (linhaQ.error && erroDeTabelaAusente(linhaQ.error)) return { disponivel: false, motivo: "A rotina está em preparação: falta aplicar o SQL TR-01 no banco." };
  if (linhaQ.error) throw new ErroHttp(503, "rotina_indisponivel", "Não foi possível ler a rotina agora.");
  const linha = linhaQ.data as (LinhaDaRotina & Record<string, unknown>) | null;
  const config = configDaLinha(linha);
  const estado = linha && linha.estado && typeof linha.estado === "object" ? { ...(linha.estado as Record<string, unknown>) } : null;
  if (estado) delete estado.avisos;
  return {
    disponivel: true,
    motivo: null,
    rotina: {
      ligada: config.ligada,
      teto_diario_brl: config.teto_diario_brl,
      subida_max_pct: config.subida_max_pct,
      max_acoes_rodada: config.max_acoes_rodada,
      max_acoes_dia: config.max_acoes_dia,
      limites: config.limites,
      regras: config.regras.map((r) => ({ ...r, texto_da_regra: regraEmTexto(r), vale: regrasQueValem([r], hojeSaoPaulo()).length > 0 })),
      estado,
      ultima_rodada_em: linha ? linha.ultima_rodada_em : null,
      proxima_rodada_em: linha ? (linha.proxima_rodada_em as string | null) ?? null : null,
      ligada_em: linha ? (linha.ligada_em as string | null) ?? null : null,
      pausada_em: linha ? (linha.pausada_em as string | null) ?? null : null,
    },
    acoes: ((acoesQ.data as Record<string, unknown>[] | null) ?? []).map((a) => ({ ...a, pode_desfazer: a.estado === "feita" && !!a.desfazer })),
  };
}

/** rotina_ler { client_id } -> { disponivel, rotina, acoes, custo_usd: 0 }. Grátis. */
async function rotinaLer(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const clientId = String(corpo.client_id ?? "");
  await exigirAcessoAoCliente(chamador, clientId);
  return json({ ...(await rotinaParaATela(servico, clientId)), custo_usd: 0 });
}

/**
 * rotina_salvar { client_id, ligada?, teto_diario_brl?, subida_max_pct?, max_acoes_rodada?, max_acoes_dia?, limites? }
 * Ligar, pausar (vale na hora, também para a rodada em curso: ela relê a flag antes de cada ação) e ajustes.
 */
async function rotinaSalvar(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const clientId = String(corpo.client_id ?? "");
  await exigirAcessoAoCliente(chamador, clientId);
  const atual = await lerLinhaDaRotina(servico, clientId);
  const agora = new Date().toISOString();
  const campos: Record<string, unknown> = { client_id: clientId, atualizado_em: agora, atualizado_por: chamador.userId };
  if (typeof corpo.ligada === "boolean") {
    campos.ligada = corpo.ligada;
    if (corpo.ligada) Object.assign(campos, { ligada_em: agora, ligada_por: chamador.userId, pausada_em: null, pausada_por: null, proxima_rodada_em: agora });
    else Object.assign(campos, { pausada_em: agora, pausada_por: chamador.userId });
  }
  if ("teto_diario_brl" in corpo) {
    const teto = numeroOuNulo(corpo.teto_diario_brl);
    campos.teto_diario_brl = teto !== null && teto >= 5 && teto <= 100000 ? Math.round(teto * 100) / 100 : null;
  }
  if ("subida_max_pct" in corpo) campos.subida_max_pct = configDaLinha({ subida_max_pct: numeroOuNulo(corpo.subida_max_pct) }).subida_max_pct;
  if ("max_acoes_rodada" in corpo) campos.max_acoes_rodada = configDaLinha({ max_acoes_rodada: numeroOuNulo(corpo.max_acoes_rodada) }).max_acoes_rodada;
  if ("max_acoes_dia" in corpo) campos.max_acoes_dia = configDaLinha({ max_acoes_dia: numeroOuNulo(corpo.max_acoes_dia) }).max_acoes_dia;
  if ("limites" in corpo) campos.limites = limitesDoDono(corpo.limites);
  const { error } = await servico.from("ads_rotina").upsert(campos, { onConflict: "client_id" });
  if (error) {
    if (erroDeTabelaAusente(error)) throw new ErroHttp(409, "rotina_em_preparacao", "A rotina está em preparação: falta aplicar o SQL TR-01 no banco.");
    throw new ErroHttp(503, "rotina_nao_salva", "Não foi possível salvar a rotina.");
  }
  await auditLog({
    correlationId: crypto.randomUUID(), toolName: "mesa_ads_rotina_salvar", origin: PRINCIPAL_MESA_ADS, keyId: `${PRINCIPAL_MESA_ADS}:${chamador.userId}`, scopes: ["ads:mesa"],
    input: { client_id: clientId, antes: atual ? { ligada: atual.ligada, teto: atual.teto_diario_brl } : null, campos: { ...campos, client_id: undefined } }, success: true, statusCode: 200, durationMs: 0, resultRef: clientId,
  });
  if (typeof corpo.ligada === "boolean" && (!atual || atual.ligada !== corpo.ligada)) {
    await mandarAoDossie(servico, clientId, chamador.userId, corpo.ligada ? "Rotina de monitoramento de tráfego ligada" : "Rotina de monitoramento de tráfego pausada", corpo.ligada ? `A equipe ligou a rotina que monitora os anúncios${campos.teto_diario_brl ? ` com teto diário de R$ ${Number(campos.teto_diario_brl).toFixed(2).replace(".", ",")}` : ""}.` : "A equipe pausou a rotina; nada muda na conta até ligar de novo.", { origem: "mesa_ads_rotina", ligada: corpo.ligada });
  }
  return json({ ...(await rotinaParaATela(servico, clientId)), custo_usd: 0 });
}

/**
 * rotina_regra { client_id, texto } | { client_id, remover }
 * "Interferir": a instrução do dono vira regra da rotina (e do agente). O Jev escolhe o tipo, o alvo
 * (entre os itens reais da conta) e o prazo (entre datas calculadas aqui). Sem o Jev, a regra entra
 * como "só avisar" na conta toda, por segurança, até o dono revisar.
 */
async function rotinaRegra(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const clientId = String(corpo.client_id ?? "");
  await exigirAcessoAoCliente(chamador, clientId);
  const atual = await lerLinhaDaRotina(servico, clientId);
  const regras = configDaLinha(atual).regras;
  let custo = 0;
  let aviso: string | null = null;
  let novas = regras;
  if (typeof corpo.remover === "string" && corpo.remover) {
    novas = regras.map((r) => (r.id === corpo.remover ? { ...r, ativa: false } : r));
  } else {
    const textoDaRegra = texto(corpo.texto, 400);
    if (!textoDaRegra) throw new ErroHttp(400, "regra_vazia", "Escreva a instrução para a rotina.");
    const conta = await lerContaAoVivo(servico, clientId, 30);
    const alvos: AlvoDaRegra[] = [
      ...conta.campanhas.map((x) => ({ nivel: "campanha" as const, meta_id: x.campaign_id, nome: x.nome || `Campanha ${x.campaign_id}` })),
      ...conta.conjuntos.map((x) => ({ nivel: "conjunto" as const, meta_id: x.adset_id, nome: x.nome || `Conjunto ${x.adset_id}` })),
      ...conta.anuncios.filter((a) => a.status === "ACTIVE" || a.metricas.gasto > 0).map((x) => ({ nivel: "anuncio" as const, meta_id: x.ad_id, nome: x.nome || `Anúncio ${x.ad_id}` })),
    ].filter((a) => /^[0-9]{3,30}$/.test(a.meta_id)).slice(0, 60);
    const hoje = hojeSaoPaulo();
    const meta = { id: crypto.randomUUID().slice(0, 8), criada_em: new Date().toISOString(), criada_por: chamador.userId };
    let regra;
    try {
      const q = perguntasDaRegra(textoDaRegra, alvos, hoje);
      const r = await jevPerguntar({ state: q.state, questions: q.questions as unknown as Record<string, PerguntaJev> });
      const cobrado = await cobrarJev(r, { clientId, tarefa: TAREFA, referencia: { tipo: REF_CLIENTE, id: clientId }, criadoPor: chamador.userId });
      custo = cobrado?.custoUsd ?? 0;
      regra = regraDasRespostas(textoDaRegra, alvos, hoje, r.answers, meta);
    } catch (e) {
      // Frente FS: o aviso já vai para a tela; o motivo agora também fica no log.
      registrarFalha("mesa-ads: jev da regra da rotina falhou (fica só avisando)", e, { client_id: clientId });
      regra = { ...regraDasRespostas(textoDaRegra, alvos, hoje, null, meta), tipo: "so_avisar" as const };
      aviso = "Não consegui entender a instrução agora. Por segurança, a rotina fica só avisando (sem agir) até você revisar ou tirar esta regra.";
    }
    novas = [...regras.filter((r) => r.ativa || regras.indexOf(r) >= regras.length - 20), regra].slice(-30);
  }
  const { error } = await servico.from("ads_rotina").upsert({ client_id: clientId, regras: novas, atualizado_em: new Date().toISOString(), atualizado_por: chamador.userId }, { onConflict: "client_id" });
  if (error) {
    if (erroDeTabelaAusente(error)) throw new ErroHttp(409, "rotina_em_preparacao", "A rotina está em preparação: falta aplicar o SQL TR-01 no banco.");
    throw new ErroHttp(503, "regra_nao_salva", "Não foi possível salvar a regra.");
  }
  return json({ ...(await rotinaParaATela(servico, clientId)), aviso, custo_usd: arred6(custo) });
}

/** Trava da rodada (duas rodadas do mesmo cliente nunca ao mesmo tempo); solta sozinha em 10 min. */
async function travarRodada(servico: SupabaseClient, clientId: string): Promise<boolean> {
  const agora = new Date().toISOString();
  const limite = new Date(Date.now() - 10 * 60_000).toISOString();
  const { data, error } = await servico.from("ads_rotina").update({ rodando_desde: agora }).eq("client_id", clientId).or(`rodando_desde.is.null,rodando_desde.lt."${limite}"`).select("client_id");
  return !error && ((data as unknown[] | null) ?? []).length > 0;
}

async function soltarRodada(servico: SupabaseClient, clientId: string) {
  // Não lança: a trava se solta sozinha em 10 min (pegarRodada); a falha vai para o log.
  await Promise.resolve(servico.from("ads_rotina").update({ rodando_desde: null }).eq("client_id", clientId)).then(...registrarSeFalhar("mesa-ads: trava da rodada nao solta", { client_id: clientId }));
}

/** As dependências reais da rodada (banco, Meta, Jev, avisos, dossiê). `ator` = quem ligou a rotina. */
function depsDaRotina(servico: SupabaseClient, clientId: string, ator: string | null, nomeDoCliente: string): DepsDaRodada {
  let nichoGuardado: { id: string; nome: string; em: string } | null = null;
  return {
    agoraMs: () => Date.now(),
    hoje: hojeSaoPaulo(),
    novoId: () => crypto.randomUUID(),
    nomeDoCliente,
    lerRotina: async () => {
      const { data } = await servico.from("ads_rotina").select(COLUNAS_DA_ROTINA).eq("client_id", clientId).maybeSingle();
      return (data as LinhaDaRotina | null) ?? null;
    },
    lerRetrato: async () => {
      const [conta, briefing, planosQ, linha] = await Promise.all([
        lerContaAoVivo(servico, clientId, 7),
        carregarBriefing(servico, clientId).catch((e) => (registrarFalha("mesa-ads: carregarBriefing falhou", e), null)),
        servico.from("ads_planos").select("*").eq("client_id", clientId).in("status", ["em_teste", "aprovado"]).order("atualizado_em", { ascending: false }).limit(1),
        lerLinhaDaRotina(servico, clientId),
      ]);
      const estado = linha && linha.estado && typeof linha.estado === "object" ? linha.estado as Record<string, unknown> : {};
      const guardado = estado.nicho && typeof estado.nicho === "object" ? estado.nicho as { id?: string; nome?: string; em?: string } : null;
      let nicho: Nicho | null = guardado && guardado.id && guardado.em && Date.now() - Date.parse(guardado.em) < 7 * 86400_000 ? NICHOS.find((n) => n.id === guardado.id) ?? null : null;
      if (!nicho) {
        // A rotina roda sem pedido de marca: o contexto do cliente (null explícito).
        const ctx = await montarContextoAds(servico, clientId, null);
        const achado = await nichoDoCliente(ctx, briefing, { clientId, referencia: { tipo: REF_CLIENTE, id: clientId }, criadoPor: (ator ?? null) as unknown as string });
        nicho = achado.nicho;
        if (nicho) nichoGuardado = { id: nicho.id, nome: nicho.nome, em: new Date().toISOString() };
      }
      const plano = (((planosQ.data as Plano[] | null) ?? [])[0]) ?? null;
      const retrato = retratoDaContaAoVivo(conta);
      const teste = plano && plano.estrutura && typeof plano.estrutura.teste === "object" && plano.estrutura.teste ? plano.estrutura.teste as Record<string, unknown> : null;
      return {
        retrato,
        nicho: nicho ? { id: nicho.id, nome: nicho.nome } : null,
        objetivo: typeof (briefing?.objetivo ?? {}).acao === "string" ? String((briefing?.objetivo ?? {}).acao) : null,
        estrategia: plano ? `${plano.nome}${teste && typeof teste.hipotese === "string" ? `: ${teste.hipotese}` : ""}${teste && typeof teste.criterio_vitoria === "string" ? ` Critério: ${teste.criterio_vitoria}` : ""}`.slice(0, 600) : null,
        custoDoPlano: plano ? custoDoPlanoDeTeste({ ...plano, angulos: Array.isArray(plano.angulos) ? plano.angulos : [] }) : null,
        custoDoBriefing: numeroOuNulo((briefing?.objetivo ?? {}).custo_toleravel_brl),
        custoDaFinanca: custoAlvoDasFinancas((await lerMemoriaDaConta(servico, clientId)).financas, retrato.objetivo_tipo),
        referencia: referenciaDoNicho(nicho ? nicho.id : null, retrato.objetivo_tipo),
        tiposDeAcao: (tipo) => (TIPOS_DE_RESULTADO.find((t) => t.tipo === tipo)?.acoes ?? []),
      };
    },
    acesso: async () => {
      const a = await acessoDeGestao(servico, clientId);
      return { grafo: a.grafo, disponivel: a.gestao.disponivel, motivo: a.gestao.motivo };
    },
    contas: () => contasMetaDoCliente(servico, clientId),
    recentes: async () => {
      const desde = new Date(Date.now() - 72 * 3600_000).toISOString();
      const { data } = await servico.from("ads_rotina_acoes").select("alvo, tipo, criado_em, origem").eq("client_id", clientId).eq("estado", "feita").gte("criado_em", desde).limit(200);
      return ((data as { alvo: { meta_id?: string } | null; tipo: string; criado_em: string; origem: string }[] | null) ?? [])
        .filter((x) => x.alvo && x.alvo.meta_id).map((x) => ({ meta_id: String(x.alvo!.meta_id), tipo: x.tipo, criado_em: x.criado_em, origem: x.origem }));
    },
    propostasAbertas: async () => {
      const desde = new Date(Date.now() - 72 * 3600_000).toISOString();
      const { data } = await servico.from("ads_rotina_acoes").select("alvo").eq("client_id", clientId).eq("tipo", "proposta").gte("criado_em", desde).limit(100);
      return new Set(((data as { alvo: { meta_id?: string } | null }[] | null) ?? []).map((x) => String(x.alvo?.meta_id ?? "")).filter(Boolean));
    },
    jev: async (state, questions) => {
      const r = await jevPerguntar({ state, questions: questions as unknown as Record<string, PerguntaJev> });
      await cobrarJev(r, { clientId, tarefa: TAREFA, referencia: { tipo: REF_CLIENTE, id: clientId }, criadoPor: ator });
      return { answers: r.answers };
    },
    registrar: (r) => registrarNoQueFoiFeito(servico, clientId, ator, r),
    avisar: (mensagem) => avisarEquipeDoCliente(servico, clientId, mensagem),
    dossie: (titulo, conteudo, metadata) => mandarAoDossie(servico, clientId, ator, titulo, conteudo, metadata),
    salvarEstado: async (e) => {
      const estado = { ...e, ...(nichoGuardado ? { nicho: nichoGuardado } : {}) };
      if (!nichoGuardado) {
        const atual = await lerLinhaDaRotina(servico, clientId);
        const antes = atual && atual.estado && typeof atual.estado === "object" ? (atual.estado as Record<string, unknown>).nicho : null;
        if (antes) (estado as Record<string, unknown>).nicho = antes;
      }
      await servico.from("ads_rotina").update({ estado, ultima_rodada_em: e.rodada_em, proxima_rodada_em: e.proxima_rodada_em }).eq("client_id", clientId);
    },
    auditar: async (ferramenta, entrada, ok, motivo, ref) => {
      await auditLog({
        correlationId: crypto.randomUUID(), toolName: ferramenta, origin: PRINCIPAL_MESA_ADS, keyId: `${PRINCIPAL_MESA_ADS}:rotina${ator ? `:${ator}` : ""}`, scopes: ["ads:write"],
        input: { client_id: clientId, ...entrada }, success: ok, statusCode: ok ? 200 : 409, durationMs: 0, errorCode: ok ? null : "nao_feito", errorMessage: motivo, resultRef: ref,
      });
    },
    resultadoDepois: async (totais, periodo) => {
      const antes = new Date(Date.now() - 24 * 3600_000).toISOString();
      await servico.from("ads_rotina_acoes").update({ resultado_depois: { em: new Date().toISOString(), periodo, conta: totais } })
        .eq("client_id", clientId).eq("estado", "feita").is("resultado_depois", null).lt("criado_em", antes);
    },
  };
}

async function nomeDoClienteParaAviso(servico: SupabaseClient, clientId: string): Promise<string> {
  const { data } = await servico.from("profiles").select("company_name, full_name").eq("id", clientId).maybeSingle();
  const p = (data ?? {}) as { company_name?: string | null; full_name?: string | null };
  return String(p.company_name || p.full_name || "cliente");
}

/** Uma rodada de um cliente com a trava (cron e botão "Rodar agora"). */
async function rodadaDoCliente(servico: SupabaseClient, clientId: string, ator: string | null, manual: boolean) {
  if (!(await travarRodada(servico, clientId))) return { rodou: false, motivo: "Já tem uma rodada em andamento para este cliente.", feitas: 0, propostas: 0, barradas: 0, estado: null };
  try {
    const deps = depsDaRotina(servico, clientId, ator, await nomeDoClienteParaAviso(servico, clientId));
    const r = await rodarRotina(deps, { manual });
    esquecerContextoDoCliente(clientId);
    return r;
  } finally {
    await soltarRodada(servico, clientId);
  }
}

/** rotina_rodar { client_id } -> { resumo, rotina, acoes, custo_usd }: a rodada agora (mesmas travas do cron). */
async function rotinaRodar(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const clientId = String(corpo.client_id ?? "");
  await exigirAcessoAoCliente(chamador, clientId);
  const linha = await lerLinhaDaRotina(servico, clientId);
  if (!linha) throw new ErroHttp(409, "rotina_desligada", "Ligue a rotina antes de rodar.");
  if (!linha.ligada) throw new ErroHttp(409, "rotina_pausada", "A rotina está pausada. Ligue para ela rodar.");
  const resumo = await rodadaDoCliente(servico, clientId, chamador.userId, true);
  return json({ resumo: { ...resumo, estado: undefined }, ...(await rotinaParaATela(servico, clientId)), custo_usd: 0 });
}

/**
 * rotina_desfazer { acao_id } -> { rotina, acoes, custo_usd: 0 }
 * Desfazer de "O que foi feito": a ação da rotina volta na Meta (só se ninguém mexeu depois); a do
 * agente sênior volta pelo cartão da conversa (mesmo item).
 */
async function rotinaDesfazer(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const id = String(corpo.acao_id ?? "");
  if (!UUID.test(id)) throw new ErroHttp(400, "acao_invalida", "acao_id precisa ser um UUID.");
  const { data, error } = await servico.from("ads_rotina_acoes").select("id, client_id, origem, estado, desfazer, mensagem_id, item_id, resumo").eq("id", id).maybeSingle();
  if (error || !data) throw new ErroHttp(404, "acao_inexistente", "Ação não encontrada.");
  const a = data as { id: string; client_id: string; origem: string; estado: string; desfazer: Record<string, unknown> | null; mensagem_id: string | null; item_id: string | null; resumo: string };
  await exigirAcessoAoCliente(chamador, a.client_id);
  if (a.estado !== "feita" || !a.desfazer) throw new ErroHttp(409, "sem_desfazer", "Esta ação não tem como desfazer.");
  if (a.origem === "agente" && a.mensagem_id && a.item_id) {
    // Frente AG3: antes o resultado era ignorado e a tela dizia "Desfeito" sem ter desfeito.
    const r = await contaAcaoDesfazer(servico, chamador, { mensagem_id: a.mensagem_id, itens: [a.item_id] });
    const d = await r.json().catch(() => ({})) as { voltaram?: number; nao_voltaram?: Array<{ motivo: string }> };
    if (!d.voltaram) throw new ErroHttp(409, "nao_desfeito", (d.nao_voltaram && d.nao_voltaram[0] && d.nao_voltaram[0].motivo) || "Não foi possível desfazer.");
  } else {
    const item = a.desfazer.item as ItemDaAcaoNaConta | undefined;
    if (!item) throw new ErroHttp(409, "sem_desfazer", "Esta ação não tem como desfazer.");
    const [acesso, contas] = await Promise.all([acessoDeGestao(servico, a.client_id, { conferir: true }), contasMetaDoCliente(servico, a.client_id)]);
    const r = acesso.grafo && acesso.gestao.disponivel ? await desfazerNaMeta(item, acesso.grafo, contas) : { ok: false, motivo: acesso.gestao.motivo || "Sem permissão de gestão na Meta." };
    await auditLog({
      correlationId: crypto.randomUUID(), toolName: `mesa_ads_rotina_desfazer_${item.tipo}`, origin: PRINCIPAL_MESA_ADS, keyId: `${PRINCIPAL_MESA_ADS}:${chamador.userId}`, scopes: ["ads:write"],
      input: { client_id: a.client_id, acao_id: a.id, alvo: item.alvo, volta_para: item.de }, success: r.ok, statusCode: r.ok ? 200 : 409, durationMs: 0,
      errorCode: r.ok ? null : "nao_desfeito", errorMessage: r.ok ? null : r.motivo ?? null, resultRef: item.alvo ? item.alvo.meta_id : a.id,
    });
    if (!r.ok) throw new ErroHttp(409, "nao_desfeito", r.motivo || "Não foi possível desfazer.");
    await servico.from("ads_rotina_acoes").update({ estado: "desfeita", desfeita_em: new Date().toISOString(), desfeita_por: chamador.userId }).eq("id", a.id).eq("estado", "feita");
    await mandarAoDossie(servico, a.client_id, chamador.userId, `Desfeito pela equipe: ${a.resumo}`, "A equipe desfez a ação da rotina de tráfego; a conta voltou como estava.", { origem: "mesa_ads_rotina_desfazer", acao_id: a.id });
    esquecerContextoDoCliente(a.client_id);
  }
  return json({ ...(await rotinaParaATela(servico, a.client_id)), custo_usd: 0 });
}

/** rotina_proposta_descartar { acao_id }: a proposta de estratégia sai da lista (a ação fica registrada como descartada). */
async function rotinaPropostaDescartar(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const id = String(corpo.acao_id ?? "");
  if (!UUID.test(id)) throw new ErroHttp(400, "acao_invalida", "acao_id precisa ser um UUID.");
  const { data } = await servico.from("ads_rotina_acoes").select("id, client_id, estado").eq("id", id).maybeSingle();
  const a = data as { id: string; client_id: string; estado: string } | null;
  if (!a) throw new ErroHttp(404, "acao_inexistente", "Proposta não encontrada.");
  await exigirAcessoAoCliente(chamador, a.client_id);
  await servico.from("ads_rotina_acoes").update({ estado: "descartada", desfeita_em: new Date().toISOString(), desfeita_por: chamador.userId }).eq("id", a.id).eq("estado", "proposta");
  return json({ ...(await rotinaParaATela(servico, a.client_id)), custo_usd: 0 });
}

// ---- Gerenciador ao vivo (frente AD, 28/09; gerenciador.ts)
//
// Pedido do dono: "abrir a telinha do gerenciador de anúncios dentro do painel, o gerenciador real da
// Meta, para fazer tudo por um lugar só; ver o que está ativo, o que está rodando e monitorar em tempo
// real", e "o agente fazer, a gente vendo ele fazer; quando eu pedi, eu não sei se ele fez".
// A Meta bloqueia o Gerenciador num iframe: a tela é nossa, fiel a ele, lida na Graph API na hora.
// Cada leitura fica gravada em ads_gerenciador_leituras (SQL AD-01) para a Central ler; cada ação da
// equipe vai para ads_rotina_acoes (origem "equipe") com a prova, como as do agente e da rotina.

/** Leitura do gerenciador por cliente e período: 45 s na memória da função (a Graph limita chamadas por conta). */
const leiturasDoGerenciador = new CacheCurto<Record<string, unknown>>(45_000, 40);
/** "Atualizar agora" relê na Meta no máximo a cada 15 s por cliente. */
const forcadasDoGerenciador = new Map<string, number>();
const RELEITURA_FORCADA_MIN_MS = 15_000;
/** Para a Central: grava uma leitura a cada 10 min por cliente, e toda leitura forçada. */
const gravadasDoGerenciador = new Map<string, number>();
const GRAVAR_LEITURA_A_CADA_MS = 10 * 60_000;
/** Contas de anúncio lidas por cliente (a Graph lê cada uma com 5 chamadas). */
const MAX_CONTAS_NO_GERENCIADOR = 3;

const PLATAFORMAS_DE_ANUNCIO = [
  { id: "meta", plataforma: "meta_ads", nome: "Meta Ads" },
  { id: "google", plataforma: "google_ads", nome: "Google Ads" },
  { id: "tiktok", plataforma: "tiktok_ads", nome: "TikTok Ads" },
] as const;

const CAMPOS_DA_CONTA_NO_GERENCIADOR = "name,account_status,disable_reason,currency,balance,amount_spent";
const CAMPOS_DAS_CAMPANHAS = "id,name,status,effective_status,objective,daily_budget,lifetime_budget,stop_time,issues_info";
const CAMPOS_DOS_CONJUNTOS = "id,name,campaign_id,status,effective_status,daily_budget,lifetime_budget,optimization_goal,end_time,issues_info";
const CAMPOS_DOS_ANUNCIOS = "id,name,campaign_id,adset_id,status,effective_status,issues_info,ad_review_feedback";

const tabelaDoGerenciadorAusente = (e: { code?: string; message?: string } | null | undefined) =>
  !!e && (e.code === "42P01" || e.code === "PGRST205" || e.code === "PGRST204" || /ads_gerenciador/.test(String(e.message ?? "")));

/**
 * FN-04 (30/09): cada pedido sobe uma instância nova da função, então as guardas em memória acima quase
 * nunca valem. Esta pergunta ao banco se há leitura gravada do cliente dentro da janela. Consulta que
 * falha segue como antes (responde "não") e vai para o log, menos quando a tabela ainda não existe.
 */
async function leituraRecenteNoBanco(servico: SupabaseClient, clientId: string, janelaMs: number, soForcadas = false): Promise<boolean> {
  const r = await leituraGravadaRecente(servico, clientId, janelaMs, Date.now(), soForcadas);
  if (r.erro && !tabelaDoGerenciadorAusente(r.erro)) console.error("[mesa-ads] guarda do gerenciador sem leitura do banco", { code: r.erro.code ?? null });
  return r.recente;
}

type EstruturaDaConta = {
  conta: ContaNoGerenciador;
  campanhas: CampanhaLida[];
  conjuntos: ConjuntoLido[];
  anuncios: AnuncioLido[];
  hoje: Map<string, HojeDoNo> | null;
  avisos: string[];
};

/** Uma conta lida na Meta agora: conta, campanhas, conjuntos, anúncios e o gasto de hoje (5 chamadas em paralelo). */
async function estruturaDaMeta(grafo: GrafoMeta, act: string, nomeNoPainel: string | null): Promise<EstruturaDaConta> {
  const [contaR, campR, setsR, adsR, hojeR] = await Promise.allSettled([
    grafo.ler(`act_${act}`, CAMPOS_DA_CONTA_NO_GERENCIADOR),
    grafo.ler(`act_${act}/campaigns?limit=200`, CAMPOS_DAS_CAMPANHAS),
    grafo.ler(`act_${act}/adsets?limit=300`, CAMPOS_DOS_CONJUNTOS),
    grafo.ler(`act_${act}/ads?limit=400`, CAMPOS_DOS_ANUNCIOS),
    grafo.ler(`act_${act}/insights?level=ad&date_preset=today&limit=500`, "ad_id,spend,impressions"),
  ]);
  // Sem conta ou sem estrutura, não dá para afirmar nada ao vivo: quem chama cai na coleta do painel.
  for (const r of [contaR, campR, setsR, adsR]) if (r.status === "rejected") throw r.reason;
  const valor = (r: PromiseSettledResult<Record<string, unknown> | null>) => (r.status === "fulfilled" ? r.value : null);
  const conta = valor(contaR);
  if (!conta) throw new Error("A Meta não devolveu a conta de anúncios.");
  const avisos: string[] = [];
  const listas: [PromiseSettledResult<Record<string, unknown> | null>, string][] = [[campR, "campanhas"], [setsR, "conjuntos"], [adsR, "anúncios"]];
  for (const [r, nome] of listas) {
    if (listaCortada(valor(r))) avisos.push(`A lista de ${nome} veio cortada pela Meta (muitos itens): os mais antigos podem não aparecer.`);
  }
  if (hojeR.status === "rejected" || !valor(hojeR)) avisos.push("O gasto de hoje não veio da Meta nesta leitura: a entrega aparece como Ativo, sem afirmar que está entregando.");
  const lidoEm = new Date().toISOString();
  return {
    conta: {
      id: act,
      nome: (typeof conta.name === "string" && conta.name.trim()) || nomeNoPainel || `Conta ${act}`,
      moeda: typeof conta.currency === "string" ? conta.currency : null,
      situacao: situacaoDaConta(conta.account_status),
      saldo_a_pagar_brl: centavosEmReais(conta.balance),
      gasto_total_brl: centavosEmReais(conta.amount_spent),
      link_meta: linkDoGerenciador(act),
      link_cobranca: linkDaCobranca(act),
      fonte: "meta_ao_vivo",
      lido_em: lidoEm,
      aviso: null,
    },
    campanhas: campanhasDaMeta(valor(campR)),
    conjuntos: conjuntosDaMeta(valor(setsR)),
    anuncios: anunciosDaMeta(valor(adsR)),
    hoje: hojeR.status === "fulfilled" && hojeR.value ? hojeDaMeta(hojeR.value) : null,
    avisos,
  };
}

/** A mesma conta pela última coleta do painel (sem acesso à Meta agora): status da coleta, sem o gasto de hoje. */
async function estruturaDaColeta(
  servico: SupabaseClient,
  clientId: string,
  externa: { id: string; external_id: string; display_name: string | null },
  foto: Record<string, unknown> | null,
  motivo: string,
): Promise<EstruturaDaConta> {
  const [campQ, adsQ] = await Promise.all([
    servico.from("ads_campaigns_leitura").select("campaign_id, name, status, effective_status, objective, daily_budget, lifetime_budget, stop_time, ativa_confirmada").eq("client_id", clientId).eq("external_account_id", externa.id).limit(300),
    servico.from("ads_creatives_leitura").select("ad_id, ad_name, campaign_id, adset_id, adset_name, status, effective_status").eq("client_id", clientId).eq("external_account_id", externa.id).limit(800),
  ]);
  // Erro de banco nunca vira lista vazia: a tela precisa saber que não houve leitura.
  if (campQ.error || adsQ.error) throw new ErroHttp(503, "coleta_indisponivel", "Não foi possível ler a coleta desta conta agora. Tente de novo em instantes.");
  const reais = (v: unknown) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) || Number(v) <= 0 ? null : Number(v));
  const ID = /^[0-9]{3,30}$/;
  const campanhas: CampanhaLida[] = ((campQ.data as Record<string, unknown>[] | null) ?? []).filter((c) => ID.test(String(c.campaign_id ?? ""))).map((c) => ({
    id: String(c.campaign_id),
    nome: semTravessao(String(c.name ?? "")).slice(0, 200) || `Campanha ${c.campaign_id}`,
    status: typeof c.status === "string" ? c.status : null,
    efetivo: typeof c.effective_status === "string" ? c.effective_status : null,
    objetivo: typeof c.objective === "string" ? c.objective : null,
    orcamento_diario_brl: reais(c.daily_budget),
    orcamento_total_brl: reais(c.lifetime_budget),
    fim: dataDaMeta(c.stop_time),
    problemas: [],
    ativa_confirmada: c.ativa_confirmada === true,
  }));
  const ads = ((adsQ.data as Record<string, unknown>[] | null) ?? []).filter((a) => ID.test(String(a.ad_id ?? "")));
  const anuncios: AnuncioLido[] = ads.map((a) => ({
    id: String(a.ad_id),
    nome: semTravessao(String(a.ad_name ?? "")).slice(0, 200) || `Anúncio ${a.ad_id}`,
    campaign_id: typeof a.campaign_id === "string" ? a.campaign_id : null,
    adset_id: typeof a.adset_id === "string" ? a.adset_id : null,
    status: typeof a.status === "string" ? a.status : null,
    efetivo: typeof a.effective_status === "string" ? a.effective_status : null,
    problemas: [],
    revisao: [],
  }));
  // Conjunto não é coletado com status próprio: ativo se algum anúncio dele está ativo.
  const porConjunto = new Map<string, { nome: string; campaign_id: string | null; efetivos: string[] }>();
  for (const a of ads) {
    const id = String(a.adset_id ?? "");
    if (!ID.test(id)) continue;
    const g = porConjunto.get(id) ?? { nome: semTravessao(String(a.adset_name ?? "")).slice(0, 200) || `Conjunto ${id}`, campaign_id: typeof a.campaign_id === "string" ? a.campaign_id : null, efetivos: [] };
    g.efetivos.push(String(a.effective_status ?? ""));
    porConjunto.set(id, g);
  }
  const conjuntos: ConjuntoLido[] = [...porConjunto.entries()].map(([id, g]) => {
    const efetivo = g.efetivos.indexOf("ACTIVE") >= 0 ? "ACTIVE" : g.efetivos.every((e) => e === "CAMPAIGN_PAUSED") ? "CAMPAIGN_PAUSED" : "PAUSED";
    return { id, nome: g.nome, campaign_id: g.campaign_id, status: null, efetivo, orcamento_diario_brl: null, orcamento_total_brl: null, otimizacao: null, fim: null, problemas: [] };
  });
  const numeroOuNada = (v: unknown) => (v != null && Number.isFinite(Number(v)) ? Number(v) : null);
  return {
    conta: {
      id: externa.external_id,
      nome: externa.display_name || `Conta ${externa.external_id}`,
      moeda: foto && typeof foto.currency === "string" ? foto.currency : null,
      situacao: situacaoDaConta(foto ? foto.account_status : null),
      saldo_a_pagar_brl: foto ? numeroOuNada(foto.balance) : null,
      gasto_total_brl: foto ? numeroOuNada(foto.amount_spent) : null,
      link_meta: linkDoGerenciador(externa.external_id),
      link_cobranca: linkDaCobranca(externa.external_id),
      fonte: "coleta",
      lido_em: foto && typeof foto.coletado_em === "string" ? foto.coletado_em : null,
      aviso: motivo,
    },
    campanhas,
    conjuntos,
    anuncios,
    hoje: null,
    avisos: [],
  };
}

/** Números do período por campanha, conjunto e anúncio (coleta do painel; resultado certo para o objetivo). */
async function metricasDoGerenciador(servico: SupabaseClient, clientId: string, periodo: { inicio: string; fim: string }, paisDoAnuncio: Map<string, { campanha: string | null; conjunto: string | null }>) {
  const [diarias, campQ] = await Promise.all([
    lerDiariasAds(servico, clientId, periodo.inicio, periodo.fim).catch((e) => (registrarFalha("mesa-ads: lerDiariasAds falhou", e), null)),
    servico.from("ads_campaigns_leitura").select("campaign_id, objective, updated_at").eq("client_id", clientId).order("updated_at", { ascending: false }).limit(500),
  ]);
  const campanhasLidas = (campQ.data as { campaign_id: string; objective: string | null; updated_at: string | null }[] | null) ?? [];
  const sincronizadoEm = campanhasLidas.length ? campanhasLidas[0].updated_at : null;
  const vazio = { campanha: new Map<string, MetricasDoNo>(), conjunto: new Map<string, MetricasDoNo>(), anuncio: new Map<string, MetricasDoNo>() };
  if (!diarias || campQ.error) return { metricas: vazio, sincronizadoEm, lidas: false };
  const objetivos = new Map(campanhasLidas.map((c) => [c.campaign_id, c.objective]));
  const tipos = tiposPorAnuncio(diarias, objetivos);
  const grupos = { campanha: new Map<string, LinhaDiariaAds[]>(), conjunto: new Map<string, LinhaDiariaAds[]>(), anuncio: new Map<string, LinhaDiariaAds[]>() };
  const juntar = (m: Map<string, LinhaDiariaAds[]>, k: string | null | undefined, l: LinhaDiariaAds) => {
    if (!k) return;
    const x = m.get(k);
    if (x) x.push(l);
    else m.set(k, [l]);
  };
  for (const l of diarias) {
    const pais = paisDoAnuncio.get(l.ad_id);
    juntar(grupos.anuncio, l.ad_id, l);
    juntar(grupos.conjunto, l.adset_id || (pais ? pais.conjunto : null), l);
    juntar(grupos.campanha, l.campaign_id || (pais ? pais.campanha : null), l);
  }
  const calcular = (m: Map<string, LinhaDiariaAds[]>) => {
    const saida = new Map<string, MetricasDoNo>();
    for (const [k, ls] of m) {
      const x = metricasCompletas(ls, tipos, objetivos);
      saida.set(k, { gasto: x.gasto, impressoes: x.impressoes, resultados: x.resultados, resultado_rotulo: x.resultado_rotulo, custo_por_resultado: x.custo_por_resultado, ctr_link: x.ctr_link, cpm: x.cpm, frequencia: x.frequencia, cliques_link: x.cliques_link, alcance: x.alcance_aprox });
    }
    return saida;
  };
  return { metricas: { campanha: calcular(grupos.campanha), conjunto: calcular(grupos.conjunto), anuncio: calcular(grupos.anuncio) }, sincronizadoEm, lidas: true };
}

/** As regras de leitura ativas do cliente. Sem elas nada pode ser mostrado: avisa a falha em vez de mostrar dado sem filtro. */
async function regrasDeLeitura(servico: SupabaseClient, clientId: string): Promise<RegrasDeLeitura> {
  const { data, error } = await servico.from("ads_regras_de_leitura").select("external_account_id, campaign_id").eq("client_id", clientId).eq("ativa", true);
  if (error) throw new ErroHttp(503, "regras_de_leitura_indisponiveis", "Não foi possível ler as regras de leitura dos anúncios agora. Tente de novo em instantes.");
  return agruparRegras((data as { external_account_id: string; campaign_id: string }[] | null) ?? []);
}

/** A leitura inteira do gerenciador de um cliente (sem gravar). */
/** Teto da leitura ao vivo de uma conta: passou, cai na coleta do painel (com o aviso) e responde. */
const TETO_DA_LEITURA_AO_VIVO_MS = 20_000;

async function lerGerenciador(servico: SupabaseClient, clientId: string, periodo: { inicio: string; fim: string; dias: number }) {
  const agoraMs = Date.now();
  // Frente AD (teste real 28/09): o tempo de cada etapa vai na resposta, para medir onde está a demora.
  const tempos: Record<string, number> = {};
  const marcar = (etapa: string, desde: number) => { tempos[etapa] = Date.now() - desde; };
  const [extQ, acesso, fotosQ, marcasQ, reservadas] = await Promise.all([
    servico.from("external_accounts").select("id, platform, external_id, display_name, status").eq("client_id", clientId).in("platform", PLATAFORMAS_DE_ANUNCIO.map((p) => p.plataforma)),
    acessoDeGestao(servico, clientId).catch((e) => (registrarFalha("mesa-ads: acessoDeGestao falhou", e), null)),
    servico.from("ads_account_snapshot").select("external_account_id, account_status, balance, amount_spent, currency, coletado_em").eq("client_id", clientId),
    servico.from("ads_rotina_acoes").select("id, origem, tipo, estado, alvo, resumo, criado_em, desfazer, prova").eq("client_id", clientId)
      .gte("criado_em", new Date(agoraMs - 7 * 86400_000).toISOString()).order("criado_em", { ascending: false }).limit(150),
    regrasDeLeitura(servico, clientId),
  ]);
  if (extQ.error) throw new ErroHttp(503, "contas_indisponiveis", "Não foi possível ler as contas de anúncios agora. Tente de novo em instantes.");
  const externas = ((extQ.data as { id: string; platform: string; external_id: string | null; display_name: string | null; status: string | null }[] | null) ?? [])
    .filter((x) => x.status !== "inactive" && x.status !== "disconnected");
  const metas = externas.filter((x) => x.platform === "meta_ads" && /^(act_)?[0-9]{3,30}$/.test(String(x.external_id ?? "")))
    .map((x) => ({ id: x.id, external_id: String(x.external_id).replace(/^act_/, ""), display_name: x.display_name }))
    .slice(0, MAX_CONTAS_NO_GERENCIADOR);
  const plataformas = PLATAFORMAS_DE_ANUNCIO.map((p) => {
    const ligadas = externas.filter((x) => x.platform === p.plataforma).length;
    if (p.id === "meta") return { id: p.id, nome: p.nome, conectada: ligadas > 0, lida: ligadas > 0, motivo: ligadas ? null : "Nenhuma conta de anúncios da Meta ligada a este cliente. Ligue no cadastro do cliente." };
    return { id: p.id, nome: p.nome, conectada: ligadas > 0, lida: false, motivo: ligadas ? `${p.nome} está ligado, mas a leitura das campanhas ainda não existe no painel.` : `${p.nome} não está conectado.` };
  });
  const fotos = new Map(((fotosQ.data as Record<string, unknown>[] | null) ?? []).map((f) => [String(f.external_account_id), f]));
  const marcas = marcasDasAcoes(marcasQ.error ? [] : ((marcasQ.data as Record<string, unknown>[] | null) ?? []));
  const grafo = acesso ? acesso.grafo : null;
  const avisos: string[] = [];

  marcar("banco_e_acesso", agoraMs);
  const inicioMeta = Date.now();
  const estruturas = await Promise.all(metas.map(async (x) => {
    if (!grafo) return await estruturaDaColeta(servico, clientId, x, fotos.get(x.id) ?? null, (acesso && acesso.gestao.motivo) || "Sem acesso à Meta agora: mostrando a última coleta do painel.");
    try {
      let relogio: ReturnType<typeof setTimeout> | undefined;
      const teto = new Promise<never>((_, falhar) => { relogio = setTimeout(() => falhar(new Error(`a Meta passou de ${TETO_DA_LEITURA_AO_VIVO_MS / 1000} s`)), TETO_DA_LEITURA_AO_VIVO_MS); });
      try {
        return await Promise.race([estruturaDaMeta(grafo, x.external_id, x.display_name), teto]);
      } finally {
        if (relogio !== undefined) clearTimeout(relogio);
      }
    } catch (e) {
      const motivo = e instanceof Error ? e.message : "A Meta não respondeu.";
      return await estruturaDaColeta(servico, clientId, x, fotos.get(x.id) ?? null, `A leitura ao vivo falhou (${motivo}). Mostrando a última coleta do painel.`);
    }
  }));
  const paisDoAnuncio = new Map<string, { campanha: string | null; conjunto: string | null }>();
  for (const e of estruturas) for (const a of e.anuncios) paisDoAnuncio.set(a.id, { campanha: a.campaign_id, conjunto: a.adset_id });
  marcar("meta_ao_vivo", inicioMeta);
  const inicioNumeros = Date.now();
  const m = await metricasDoGerenciador(servico, clientId, periodo, paisDoAnuncio);
  marcar("numeros_do_periodo", inicioNumeros);
  if (!m.lidas) avisos.push("Os números do período não puderam ser lidos agora; o status e o gasto de hoje continuam valendo.");

  const contas: ContaNoGerenciador[] = [];
  let campanhas: NoDoGerenciador[] = [];
  let semPai = 0;
  for (const [i, e] of estruturas.entries()) {
    contas.push(e.conta);
    avisos.push(...e.avisos);
    // estruturas sai de metas, na mesma ordem.
    const arvore = montarArvore({ conta: e.conta.id, situacao: e.conta.situacao, campanhas: e.campanhas, conjuntos: e.conjuntos, anuncios: e.anuncios, hoje: e.hoje, metricas: m.metricas, marcas, agoraMs, reservadas: reservadas.get(metas[i].id) });
    campanhas = campanhas.concat(arvore.campanhas);
    semPai += arvore.sem_pai;
  }
  if (semPai) avisos.push(`${semPai} ${semPai === 1 ? "item ficou" : "itens ficaram"} fora da árvore (a campanha ou o conjunto dele não veio na leitura).`);
  const aoVivo = contas.some((c) => c.fonte === "meta_ao_vivo");
  return {
    plataformas,
    contas,
    campanhas,
    resumo: resumoDaArvore(campanhas, contas),
    periodo,
    fonte: contas.length && contas.every((c) => c.fonte === "meta_ao_vivo") ? "meta_ao_vivo" : aoVivo ? "misto" : "coleta",
    lido_em: new Date().toISOString(),
    sincronizado_em: m.sincronizadoEm,
    gestao: acesso ? { disponivel: acesso.gestao.disponivel, motivo: acesso.gestao.motivo } : null,
    avisos: [...new Set(avisos)].slice(0, 6),
    tempos: { ...tempos, total: Date.now() - agoraMs },
  };
}

/** Grava a leitura para a Central (uma a cada 10 min por cliente, ou a forçada). Sem a tabela (SQL AD-01), segue sem gravar. */
async function gravarLeituraDoGerenciador(servico: SupabaseClient, clientId: string, userId: string, l: Awaited<ReturnType<typeof lerGerenciador>>, forcada: boolean): Promise<string | null> {
  const agora = Date.now();
  if (!forcada && agora - (gravadasDoGerenciador.get(clientId) ?? 0) < GRAVAR_LEITURA_A_CADA_MS) return null;
  // FN-04: a regra "uma a cada 10 min" vale entre instâncias pela última linha gravada (forçada ou não).
  if (!forcada && (await leituraRecenteNoBanco(servico, clientId, GRAVAR_LEITURA_A_CADA_MS))) return null;
  gravadasDoGerenciador.set(clientId, agora);
  const { error } = await servico.from("ads_gerenciador_leituras").insert({
    client_id: clientId,
    plataforma: "meta",
    fonte: l.fonte,
    lido_em: l.lido_em,
    sincronizado_em: l.sincronizado_em,
    periodo_inicio: l.periodo.inicio,
    periodo_fim: l.periodo.fim,
    dias: l.periodo.dias,
    contas: l.contas.map((c) => ({ id: c.id, nome: c.nome, moeda: c.moeda, situacao: c.situacao, saldo_a_pagar_brl: c.saldo_a_pagar_brl, gasto_total_brl: c.gasto_total_brl, fonte: c.fonte, lido_em: c.lido_em, aviso: c.aviso })),
    resumo: l.resumo,
    arvore: arvoreCompacta(l.campanhas),
    gestao: l.gestao ?? {},
    avisos: l.avisos,
    forcada,
    lido_por: userId,
  });
  if (error) {
    gravadasDoGerenciador.delete(clientId);
    if (!tabelaDoGerenciadorAusente(error)) console.error("[mesa-ads] leitura do gerenciador nao gravada", { code: error.code });
    return null;
  }
  return l.lido_em;
}

/**
 * gerenciador_ler { client_id, dias?: 7 | 14 | 30 | 60 | 90, ao_vivo? } -> { plataformas, contas, campanhas (árvore),
 *   resumo, periodo, fonte, lido_em, sincronizado_em, gestao, avisos, gravada_em, custo_usd: 0 }
 * A árvore campanha, conjunto e anúncio lida na Meta agora (status, entrega e o motivo, verba, gasto de
 * hoje), com os números do período da coleta e a marca da última ação em cada item. Sem acesso à Meta,
 * a última coleta do painel (e o aviso). `ao_vivo` ("Atualizar agora") ignora a memória de 45 s. Grátis.
 */
async function gerenciadorLer(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const clientId = String(corpo.client_id ?? "");
  await exigirAcessoAoCliente(chamador, clientId);
  // Frente AD3: o período da aba vale aqui também (hoje, ontem, este mês, mês passado e livre vêm com inicio e fim).
  const periodo = periodoDoPedido({ dias: corpo.dias, inicio: corpo.inicio, fim: corpo.fim }, DIAS_CONTA, 14, hojeSaoPaulo());
  const chave = `${clientId}:${periodo.inicio}:${periodo.fim}`;
  let forcada = false;
  const inicioDoPedido = Date.now();
  // "forcar" também vale (nome usado no teste real), igual a "ao_vivo".
  // FN-04: o limite de 15 s do forçado vale entre instâncias pela última leitura forçada gravada.
  if (
    (corpo.ao_vivo === true || corpo.forcar === true) &&
    Date.now() - (forcadasDoGerenciador.get(clientId) ?? 0) >= RELEITURA_FORCADA_MIN_MS &&
    !(await leituraRecenteNoBanco(servico, clientId, RELEITURA_FORCADA_MIN_MS, true))
  ) {
    forcadasDoGerenciador.set(clientId, Date.now());
    leiturasDoGerenciador.esquecer(`${clientId}:`);
    forcada = true;
  }
  const leitura = (await leiturasDoGerenciador.obter(chave, () => lerGerenciador(servico, clientId, periodo))) as Awaited<ReturnType<typeof lerGerenciador>>;
  const gravadaEm = await gravarLeituraDoGerenciador(servico, clientId, chamador.userId, leitura, forcada);
  return json({ ...leitura, forcada, gravada_em: gravadaEm, tempo_ms: Date.now() - inicioDoPedido, custo_usd: 0 });
}

// ------------------------------------------------------------------ Números da Meta (frente ADM, 01/10)
// "Os números não estão marcando correto: está engajamento 5, mas só chegou 1 mensagem" (dono, 01/10).
// Lidos na Meta agora (só leitura), com a janela de atribuição do Gerenciador e o resultado
// certo de cada conjunto (modulos/metricas-meta.ts). Sem acesso à Meta, a coleta do painel com o aviso.

const leiturasDasMetricas = new CacheCurto<Record<string, unknown>>(60_000, 40);
const TETO_DAS_METRICAS_MS = 25_000;
const PAGINAS_DE_INSIGHTS = 10;

/** Todas as páginas de uma leitura de insights (até 10 x 500 linhas). */
async function insightsDaMeta(grafo: GrafoMeta, act: string, opcoes: Parameters<typeof caminhoDosInsights>[1], campos: string) {
  const linhas: Record<string, unknown>[] = [];
  let depois: string | null = null;
  let cortada = false;
  for (let p = 0; p < PAGINAS_DE_INSIGHTS; p++) {
    const bruto = await grafo.ler(caminhoDosInsights(act, { ...opcoes, depois }), campos);
    const pagina = paginaDosInsights(bruto);
    linhas.push(...pagina.linhas);
    depois = pagina.depois;
    if (!depois) break;
    if (p === PAGINAS_DE_INSIGHTS - 1) cortada = true;
  }
  return { linhas, cortada };
}

async function comTetoDaMeta<T>(promessa: Promise<T>, ms: number, oQue: string): Promise<T> {
  let relogio: ReturnType<typeof setTimeout> | undefined;
  const teto = new Promise<never>((_, falhar) => { relogio = setTimeout(() => falhar(new Error(`${oQue} passou de ${ms / 1000} s`)), ms); });
  try {
    return await Promise.race([promessa, teto]);
  } finally {
    if (relogio !== undefined) clearTimeout(relogio);
  }
}

async function contasMetaParaMetricas(servico: SupabaseClient, clientId: string) {
  const { data } = await servico.from("external_accounts").select("id, external_id, display_name, status").eq("client_id", clientId).eq("platform", "meta_ads");
  return ((data as { id: string; external_id: string | null; display_name: string | null; status: string | null }[] | null) ?? [])
    .filter((x) => x.status !== "inactive" && x.status !== "disconnected" && /^(act_)?[0-9]{3,30}$/.test(String(x.external_id ?? "")))
    .map((x) => ({ id: x.id, act: String(x.external_id).replace(/^act_/, ""), nome: x.display_name }))
    .slice(0, MAX_CONTAS_NO_GERENCIADOR);
}

const NIVEL_VALIDO = (v: unknown): NivelDaMetrica => (NIVEIS.indexOf(String(v) as NivelDaMetrica) >= 0 ? String(v) as NivelDaMetrica : "campanha");
const OBJETIVO_VALIDO = (v: unknown): IdDoObjetivo | null => (objetivoDe(String(v ?? "")) ? String(v) as IdDoObjetivo : null);

/** Nomes da coleta (campanha e anúncio) para a leitura sem Meta. */
async function nomesDaColeta(servico: SupabaseClient, clientId: string) {
  const [c, a] = await Promise.all([
    servico.from("ads_campaigns_leitura").select("campaign_id, name").eq("client_id", clientId).limit(500),
    servico.from("ads_creatives_leitura").select("ad_id, ad_name").eq("client_id", clientId).limit(1500),
  ]);
  return {
    campanhas: new Map(((c.data as { campaign_id: string; name: string | null }[] | null) ?? []).map((x) => [String(x.campaign_id), String(x.name ?? "")])),
    anuncios: new Map(((a.data as { ad_id: string; ad_name: string | null }[] | null) ?? []).map((x) => [String(x.ad_id), String(x.ad_name ?? "")])),
  };
}

async function lerMetricasDaConta(servico: SupabaseClient, clientId: string, periodo: { inicio: string; fim: string; dias: number }, nivel: NivelDaMetrica, objetivo: IdDoObjetivo | null, regras: RegrasDeLeitura) {
  const [contas, acesso, diarias] = await Promise.all([
    contasMetaParaMetricas(servico, clientId),
    acessoDeGestao(servico, clientId).catch((e) => (registrarFalha("mesa-ads: acessoDeGestao falhou (métricas)", e), null)),
    lerDiariasAds(servico, clientId, periodo.inicio, periodo.fim).catch((e) => (registrarFalha("mesa-ads: lerDiariasAds falhou (métricas)", e), null)),
  ]);
  const grafo = acesso ? acesso.grafo : null;
  const avisos: string[] = [];
  let fonte: "meta_ao_vivo" | "coleta" = grafo ? "meta_ao_vivo" : "coleta";
  const conjuntosLidos: Record<string, unknown>[] = [];
  const nivelLido: Record<string, unknown>[] = [];
  const totaisDasContas: Record<string, unknown>[] = [];
  const especificacoes: unknown[] = [];
  // Com regra e lista cortada (ou grande demais para o filtro), o total sairia pela metade: fica sem alcance.
  let alcanceIncompleto = false;
  if (grafo && contas.length) {
    try {
      await comTetoDaMeta(Promise.all(contas.map(async (c) => {
        const reservadas = regras.get(c.id);
        const base = { inicio: periodo.inicio, fim: periodo.fim };
        const [conj, doNivel, specs] = await Promise.all([
          insightsDaMeta(grafo, c.act, { ...base, nivel: "conjunto" }, CAMPOS_DOS_INSIGHTS),
          nivel === "campanha" || nivel === "anuncio" ? insightsDaMeta(grafo, c.act, { ...base, nivel }, CAMPOS_DOS_INSIGHTS) : Promise.resolve(null),
          grafo.ler(`act_${c.act}/adsets?limit=300`, "id,campaign_id,attribution_spec").catch(() => null),
        ]);
        if (conj.cortada || (doNivel && doNivel.cortada)) avisos.push("A Meta mandou muitas linhas: a lista pode ter vindo cortada.");
        // As campanhas reservadas DESTA conta saem antes de classificar, somar, ordenar e cortar.
        const linhasDosConjuntos = semReservadas(conj.linhas, reservadas);
        conjuntosLidos.push(...linhasDosConjuntos);
        if (doNivel) nivelLido.push(...semReservadas(doNivel.linhas, reservadas));
        for (const s of semReservadas(paginaDosInsights(specs).linhas, reservadas)) if (Array.isArray(s.attribution_spec)) especificacoes.push(s.attribution_spec);
        // O total exato (alcance não soma entre linhas): a conta inteira, ou só as campanhas permitidas (objetivo e regra).
        const campanhas = campanhasDoTotal(classificacaoDosConjuntos(linhasDosConjuntos), objetivo, !!reservadas);
        if (campanhas && reservadas && (conj.cortada || campanhas.length > MAX_CAMPANHAS_NO_FILTRO)) {
          alcanceIncompleto = true;
          return;
        }
        if (campanhas && !campanhas.length) return;
        const total = await insightsDaMeta(grafo, c.act, { ...base, nivel: "conta", campanhas }, CAMPOS_DOS_INSIGHTS);
        totaisDasContas.push(...total.linhas);
      })), TETO_DAS_METRICAS_MS, "A Meta");
    } catch (e) {
      registrarFalha("mesa-ads: leitura das métricas na Meta falhou", e);
      fonte = "coleta";
      conjuntosLidos.length = 0;
      nivelLido.length = 0;
      totaisDasContas.length = 0;
      avisos.push(`A leitura na Meta falhou (${e instanceof Error ? e.message : "sem resposta"}).`);
    }
  } else if (!contas.length) {
    avisos.push("Nenhuma conta de anúncios da Meta ligada a este cliente.");
  } else if (acesso && acesso.gestao && acesso.gestao.motivo) {
    avisos.push(acesso.gestao.motivo);
  }

  // Sem Meta: a coleta do painel, no mesmo formato.
  if (fonte === "coleta" && diarias && diarias.length) {
    const nomes = await nomesDaColeta(servico, clientId).catch(() => ({ campanhas: new Map<string, string>(), anuncios: new Map<string, string>() }));
    const brutas = diarias as unknown as Record<string, unknown>[];
    conjuntosLidos.push(...linhasDaColeta(brutas, "conjunto", nomes));
    if (nivel === "campanha" || nivel === "anuncio") nivelLido.push(...linhasDaColeta(brutas, nivel, nomes));
  }

  const classes = classificacaoDosConjuntos(conjuntosLidos);
  const conjuntos = conjuntosLidos.map((l) => itemDaLinha("conjunto", l, classes)).filter((i): i is ItemDaMetrica => !!i);
  const objetivos = totaisPorObjetivo(conjuntos);
  const doObjetivo = (i: ItemDaMetrica) => !objetivo || i.objetivo === objetivo;
  const base = conjuntos.filter(doObjetivo);
  const alcanceExato = totaisDasContas.length && !alcanceIncompleto ? totaisDasContas.reduce((s, l) => s + (Number(l.reach) || 0), 0) : null;
  const total = somarNumeros(base.map((i) => ({ numeros: i.numeros, resultado: i.resultado })), alcanceExato);
  const itens = (nivel === "conjunto" ? conjuntos : nivel === "conta" ? [] : nivelLido.map((l) => itemDaLinha(nivel, l, classes)).filter((i): i is ItemDaMetrica => !!i))
    .filter(doObjetivo)
    .sort((a, b) => (b.numeros.gasto ?? 0) - (a.numeros.gasto ?? 0))
    .slice(0, 500);
  const porResultado = new Map<IdDaMetrica, number>();
  for (const i of base) if (i.resultado && i.resultado !== "alcance") porResultado.set(i.resultado, (porResultado.get(i.resultado) ?? 0) + (i.numeros[i.resultado] ?? 0));

  // A coleta do painel (o que o resto da aba usa) contra a Meta: diferença vira aviso.
  const diariasDoObjetivo = (diarias ?? []).filter((d) => !objetivo || classificar(d.objective ?? null, d.optimization_goal ?? null).objetivo === objetivo);
  avisos.push(...avisosDoNumero({
    fim: periodo.fim,
    hoje: hojeSaoPaulo(),
    fonte,
    aoVivo: fonte === "meta_ao_vivo" ? { conversas: total.numeros.conversas ?? 0, leads: total.numeros.leads ?? 0, compras: total.numeros.compras ?? 0, gasto: total.numeros.gasto ?? 0 } : null,
    coleta: fonte === "meta_ao_vivo" && diarias ? contagensDaColeta(diariasDoObjetivo) : null,
  }));
  if (contas.length > 1 && alcanceExato !== null) avisos.push("Alcance somado de mais de uma conta: a mesma pessoa pode contar duas vezes.");

  return {
    periodo,
    nivel,
    objetivo,
    fonte,
    janela: fonte === "meta_ao_vivo" ? textoDaJanela(especificacoes) : "a da coleta do painel (padrão da Meta: 7 dias após o clique ou 1 dia após ver)",
    total: {
      numeros: total.numeros,
      resultado: total.resultado,
      resultado_rotulo: total.resultado ? rotuloDaMetrica(total.resultado) : "Resultados",
      misto: total.misto,
      por_resultado: [...porResultado].map(([metrica, valor]) => ({ metrica, rotulo: rotuloDaMetrica(metrica), valor })),
    },
    objetivos,
    itens,
    catalogo: METRICAS.map((m) => ({ id: m.id, rotulo: m.rotulo, ajuda: m.ajuda, formato: m.formato, bomQuandoSobe: m.bomQuandoSobe, acoes: m.acoes ?? [] })),
    definicoes_de_objetivo: OBJETIVOS,
    colunas_de_todos: COLUNAS_DE_TODOS,
    contas: contas.map((c) => ({ id: c.act, nome: c.nome })),
    avisos: [...new Set(avisos)],
    lido_em: new Date().toISOString(),
  };
}

/**
 * metricas_meta { client_id, nivel?: conta | campanha | conjunto | anuncio, objetivo?, dias? | inicio, fim }
 *   -> { periodo, fonte, janela, total, objetivos, itens, catalogo, definicoes_de_objetivo, avisos, custo_usd: 0 }
 * Os números da Meta como no Gerenciador (só leitura; mesma janela de atribuição), com o
 * resultado certo de cada conjunto e todas as métricas do catálogo. Grátis.
 */
async function metricasMeta(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const clientId = String(corpo.client_id ?? "");
  await exigirAcessoAoCliente(chamador, clientId);
  const periodo = periodoDoPedido({ dias: corpo.dias, inicio: corpo.inicio, fim: corpo.fim }, DIAS_CONTA, 14, hojeSaoPaulo());
  const nivel = NIVEL_VALIDO(corpo.nivel);
  const objetivo = OBJETIVO_VALIDO(corpo.objetivo);
  // As regras são lidas antes da memória curta e entram na chave: ligar ou desligar uma regra vale na hora.
  const regras = await regrasDeLeitura(servico, clientId);
  const chave = `m:${clientId}:${periodo.inicio}:${periodo.fim}:${nivel}:${objetivo ?? ""}:${assinaturaDasRegras(regras)}`;
  if (corpo.ao_vivo === true) leiturasDasMetricas.esquecer(`m:${clientId}:`);
  const r = await leiturasDasMetricas.obter(chave, () => lerMetricasDaConta(servico, clientId, periodo, nivel, objetivo, regras) as unknown as Promise<Record<string, unknown>>);
  return json({ ...r, custo_usd: 0 });
}

async function lerMetricasNoTempo(servico: SupabaseClient, clientId: string, periodo: { inicio: string; fim: string; dias: number }, objetivo: IdDoObjetivo | null, campanha: string | null, regras: RegrasDeLeitura) {
  const [contas, acesso] = await Promise.all([
    contasMetaParaMetricas(servico, clientId),
    acessoDeGestao(servico, clientId).catch((e) => (registrarFalha("mesa-ads: acessoDeGestao falhou (horário)", e), null)),
  ]);
  const grafo = acesso ? acesso.grafo : null;
  const avisos: string[] = [];
  const conj: Record<string, unknown>[] = [];
  const horas: Record<string, unknown>[] = [];
  const dias: Record<string, unknown>[] = [];
  let fonte: "meta_ao_vivo" | "coleta" = grafo && contas.length ? "meta_ao_vivo" : "coleta";
  if (fonte === "meta_ao_vivo" && grafo) {
    try {
      await comTetoDaMeta(Promise.all(contas.map(async (c) => {
        const base = { inicio: periodo.inicio, fim: periodo.fim, nivel: "conjunto" as NivelDaMetrica };
        const [a, b, d] = await Promise.all([
          insightsDaMeta(grafo, c.act, base, "adset_id,campaign_id,objective,optimization_goal,spend"),
          insightsDaMeta(grafo, c.act, { ...base, quebra: "hora" }, CAMPOS_DO_TEMPO),
          insightsDaMeta(grafo, c.act, { ...base, quebra: "dia" }, CAMPOS_DO_TEMPO),
        ]);
        const reservadas = regras.get(c.id);
        conj.push(...semReservadas(a.linhas, reservadas));
        horas.push(...semReservadas(b.linhas, reservadas));
        dias.push(...semReservadas(d.linhas, reservadas));
      })), TETO_DAS_METRICAS_MS, "A Meta");
    } catch (e) {
      registrarFalha("mesa-ads: leitura por horário na Meta falhou", e);
      fonte = "coleta";
      avisos.push(`A leitura na Meta falhou (${e instanceof Error ? e.message : "sem resposta"}).`);
    }
  }
  if (fonte === "coleta") {
    // A coleta guarda o dia, não a hora: sem Meta, só o dia da semana.
    const diarias = await lerDiariasAds(servico, clientId, periodo.inicio, periodo.fim).catch(() => []);
    for (const l of diarias as unknown as Record<string, unknown>[]) dias.push({ ...l, date_start: l.day, inline_link_clicks: l.link_clicks });
    conj.push(...(diarias as unknown as Record<string, unknown>[]));
    avisos.push("Sem leitura da Meta agora: o horário não aparece (a coleta do painel guarda só o dia).");
  }
  const classes = classificacaoDosConjuntos(conj);
  const classe = (l: Record<string, unknown>): Classificacao => {
    const c = classes.get(String(l.adset_id ?? ""));
    return c ? { objetivo: c.objetivo, resultado: c.resultado } : classificar(String(l.objective ?? ""), String(l.optimization_goal ?? ""));
  };
  const filtroDaCampanha = campanha ? (l: Record<string, unknown>) => String(l.campaign_id ?? "") === campanha : () => true;
  const filtro = (c: Classificacao) => !objetivo || c.objetivo === objetivo;
  const porHora = faixasDoTempo(horas.filter(filtroDaCampanha), "hora", classe, filtro);
  const porDia = faixasDoTempo(dias.filter(filtroDaCampanha), "dia_da_semana", classe, filtro);
  const temConversa = porHora.faixas.some((f) => f.conversas > 0) || porDia.faixas.some((f) => f.conversas > 0);
  const chave: "resultados" | "conversas" | "cliques_link" = porHora.resultado || porDia.resultado ? "resultados" : temConversa ? "conversas" : "cliques_link";
  const rotuloDaChave = chave === "resultados" ? rotuloDaMetrica(porHora.resultado || porDia.resultado) : chave === "conversas" ? "Conversas iniciadas" : "Cliques no link";
  return {
    periodo,
    objetivo,
    fonte,
    medida: { chave, rotulo: rotuloDaChave },
    fuso: "o fuso da conta de anúncios",
    hora: fonte === "meta_ao_vivo" ? { faixas: porHora.faixas, melhor: melhorHorario(porHora.faixas, chave, "hora") } : null,
    dia_da_semana: { faixas: porDia.faixas, melhor: melhorHorario(porDia.faixas, chave, "dia_da_semana") },
    avisos: [...new Set(avisos.concat(periodo.fim >= hojeSaoPaulo() ? ["O período inclui hoje: os números de hoje ainda podem subir."] : []))],
    lido_em: new Date().toISOString(),
  };
}

/**
 * metricas_por_hora { client_id, objetivo?, campanha_id?, dias? | inicio, fim }
 *   -> { hora: { faixas[24], melhor }, dia_da_semana: { faixas[7], melhor }, medida, avisos, custo_usd: 0 }
 * Em que hora (fuso da conta) e em que dia da semana as conversas e os resultados acontecem,
 * pela quebra hourly_stats_aggregated_by_advertiser_time_zone da Meta. Só leitura. Grátis.
 */
async function metricasPorHora(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const clientId = String(corpo.client_id ?? "");
  await exigirAcessoAoCliente(chamador, clientId);
  const periodo = periodoDoPedido({ dias: corpo.dias, inicio: corpo.inicio, fim: corpo.fim }, DIAS_CONTA, 14, hojeSaoPaulo());
  const objetivo = OBJETIVO_VALIDO(corpo.objetivo);
  const campanha = typeof corpo.campanha_id === "string" && /^[0-9]{3,30}$/.test(corpo.campanha_id) ? corpo.campanha_id : null;
  const regras = await regrasDeLeitura(servico, clientId);
  const chave = `h:${clientId}:${periodo.inicio}:${periodo.fim}:${objetivo ?? ""}:${campanha ?? ""}:${assinaturaDasRegras(regras)}`;
  if (corpo.ao_vivo === true) leiturasDasMetricas.esquecer(`h:${clientId}:`);
  const r = await leiturasDasMetricas.obter(chave, () => lerMetricasNoTempo(servico, clientId, periodo, objetivo, campanha, regras) as unknown as Promise<Record<string, unknown>>);
  return json({ ...r, custo_usd: 0 });
}

const NOME_DO_NIVEL_COM_ARTIGO: Record<string, string> = { campanha: "a campanha", conjunto: "o conjunto", anuncio: "o anúncio" };
const brlDaAcao = (v: number | null | undefined) => (typeof v === "number" ? `R$ ${v.toFixed(2).replace(".", ",")}` : "?");

/** Frase do que a equipe fez (ou tentou) pelo Gerenciador, para "O que foi feito" e o dossiê. */
function resumoDaEquipe(i: ItemDaAcaoNaConta, ok: boolean): string {
  const alvo = i.alvo ? `${NOME_DO_NIVEL_COM_ARTIGO[i.alvo.nivel] ?? ""} ${i.alvo.nome}`.trim() : "";
  const de = i.de ? i.de.orcamento_diario_brl : null;
  const para = i.para && typeof i.para.orcamento_diario_brl === "number" ? i.para.orcamento_diario_brl : null;
  if (!ok) {
    const verbo = i.tipo === "pausar" ? "pausar" : i.tipo === "ativar" ? "ativar" : i.tipo === "orcamento" ? "mudar a verba diária de" : "renomear";
    return `Tentativa de ${verbo} ${alvo}: não feito.`;
  }
  if (i.tipo === "pausar") return `Pausou ${alvo}.`;
  if (i.tipo === "ativar") return `Ativou ${alvo}.`;
  if (i.tipo === "orcamento") return `Mudou a verba diária de ${alvo} de ${brlDaAcao(de)} para ${brlDaAcao(para)}.`;
  return `Renomeou ${alvo} para ${i.texto ?? ""}.`;
}

/**
 * "O que foi feito" da equipe: origem "equipe" (SQL AD-01). Sem o SQL, a origem cai para "agente" com
 * prova.pela_equipe = true (a tela e a Central leem as duas formas). Devolve o id da linha.
 */
async function registrarDaEquipe(servico: SupabaseClient, clientId: string, userId: string, linha: Record<string, unknown>): Promise<string | null> {
  const inserir = (origem: string) => servico.from("ads_rotina_acoes").insert({ ...linha, client_id: clientId, origem, criado_por: userId }).select("id").maybeSingle();
  let r = await inserir("equipe");
  if (r.error && r.error.code === "23514") r = await inserir("agente");
  if (r.error) {
    if (!erroDeTabelaAusente(r.error)) console.error("[mesa-ads] acao da equipe nao gravada", { code: r.error.code });
    return null;
  }
  return r.data ? (r.data as { id: string }).id : null;
}

/**
 * gerenciador_acao { client_id, tipo: pausar | ativar | orcamento | renomear, nivel, meta_id, nome?, orcamento_diario_brl? }
 * -> { resultado: { ok, motivo, feito_em, relido_em, antes, depois, resposta }, acao_id, gestao, custo_usd: 0 }
 * A ação da equipe no Gerenciador, pelo mesmo caminho do agente (acoes-conta.ts): confere a gestão e a
 * conta na Meta agora, relê o item, recusa se não é deste cliente, escreve, relê de novo (a prova) e
 * grava em "O que foi feito" com o Desfazer. Verba muda até 30% por vez (o mesmo teto do agente). Não
 * feito = motivo claro (conta travada, sem gestão, já estava assim) e também fica registrado.
 */
async function gerenciadorAcao(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const clientId = String(corpo.client_id ?? "");
  await exigirAcessoAoCliente(chamador, clientId);
  const invalido = pedidoDaEquipeInvalido(corpo);
  if (invalido) throw new ErroHttp(400, "pedido_invalido", invalido);
  const tipo = String(corpo.tipo) as "pausar" | "ativar" | "orcamento" | "renomear";
  const nivel = String(corpo.nivel) as "campanha" | "conjunto" | "anuncio";
  const metaId = String(corpo.meta_id);
  const nomeNovo = tipo === "renomear" ? semTravessao(String(corpo.nome ?? "")).replace(/\s+/g, " ").trim().slice(0, 250) : null;
  const r = await executarPedidoNaConta(servico, clientId, {
    tipo,
    nivel,
    meta_id: metaId,
    nome_atual: String(corpo.nome_atual ?? ""),
    nome_novo: nomeNovo,
    orcamento_diario_brl: tipo === "orcamento" ? Number(corpo.orcamento_diario_brl) : null,
    motivo: "Pedido da equipe no Gerenciador do painel.",
  });
  const feito = r.item;
  const res = feito.resultado as NonNullable<ItemDaAcaoNaConta["resultado"]>;
  await auditLog({
    correlationId: crypto.randomUUID(), toolName: `mesa_ads_gerenciador_${tipo}`, origin: PRINCIPAL_MESA_ADS,
    keyId: `${PRINCIPAL_MESA_ADS}:${chamador.userId}`, scopes: ["ads:write"],
    input: { client_id: clientId, tipo, nivel, meta_id: metaId, de: feito.de, para: feito.para },
    success: !!res.ok, statusCode: res.ok ? 200 : 409, durationMs: r.duracaoMs,
    errorCode: res.ok ? null : "nao_feito", errorMessage: res.ok ? null : res.motivo ?? null, resultRef: metaId,
  });
  const resumo = resumoDaEquipe(feito, !!res.ok);
  const acaoId = await registrarDaEquipe(servico, clientId, chamador.userId, {
    rodada_id: null,
    tipo,
    estado: res.ok ? "feita" : "falhou",
    alvo: { nivel, meta_id: metaId, nome: feito.alvo ? feito.alvo.nome : metaId },
    resumo: semTravessao(resumo).slice(0, 600),
    porque: semTravessao(res.ok ? "Pedido da equipe no Gerenciador do painel." : res.motivo || "A Meta recusou.").slice(0, 2000),
    prova: {
      pela_equipe: true,
      fonte: "Meta Ads ao vivo (Gerenciador do painel)",
      antes: feito.de,
      depois: res.depois ?? null,
      feito_em: res.feito_em ?? null,
      relido_na_meta_em: res.relido_em ?? null,
      resposta_meta: res.resposta ?? null,
      decisao: res.ok ? "Feito pela equipe no Gerenciador do painel." : `Não feito: ${res.motivo || "a Meta recusou."}`,
    },
    desfazer: res.ok && temReverso(feito) ? { item: feito } : null,
    mensagem_id: null,
    item_id: feito.id,
  });
  if (res.ok) {
    await mandarAoDossie(servico, clientId, chamador.userId, `Equipe no Gerenciador: ${resumo}`, "Feito pela equipe no Gerenciador da Mesa Ads, com a releitura na Meta como prova.", { origem: "mesa_ads_gerenciador", tipo, meta_id: metaId });
  }
  esquecerContextoDoCliente(clientId);
  return json({
    resultado: { ok: !!res.ok, motivo: res.motivo ?? null, feito_em: res.feito_em ?? null, relido_em: res.relido_em ?? null, antes: feito.de, depois: res.depois ?? null, resposta: res.resposta ?? null },
    resumo,
    acao_id: acaoId,
    gestao: r.gestao,
    custo_usd: 0,
  });
}

/**
 * Um pedido direto na conta (pausar, ativar, verba com valor, renomear), sem modelo: confere a gestão e a
 * conta na Meta agora, relê o item, recusa se não é deste cliente, escreve pelo acoes-conta e relê de
 * novo (a prova). Usado pelo Gerenciador (equipe) e pela ordem direta ao agente sênior. Nunca lança.
 */
async function executarPedidoNaConta(
  servico: SupabaseClient,
  clientId: string,
  p: { tipo: "pausar" | "ativar" | "orcamento" | "renomear"; nivel: "campanha" | "conjunto" | "anuncio"; meta_id: string; nome_atual: string; nome_novo: string | null; orcamento_diario_brl: number | null; motivo: string; id?: string; soSeSeguro?: boolean; soPreparar?: boolean },
  ja?: { acesso: AcessoDeGestao; contas: Set<string> },
): Promise<{ item: ItemDaAcaoNaConta; gestao: { disponivel: boolean; motivo: string | null }; duracaoMs: number; preparado: boolean }> {
  const inicio = Date.now();
  let item: ItemDaAcaoNaConta = {
    id: p.id ?? `eq-${crypto.randomUUID().slice(0, 8)}`,
    tipo: p.tipo,
    na_meta: true,
    alvo: { ref: "direto", nivel: p.nivel, meta_id: p.meta_id, nome: semTravessao(p.nome_atual).slice(0, 200) || `${p.nivel} ${p.meta_id}` },
    criativo: null,
    texto: p.tipo === "renomear" ? p.nome_novo : null,
    variacao_pct: null,
    motivo: p.motivo,
    de: null,
    para: p.tipo === "pausar" ? { status: "PAUSED" } : p.tipo === "ativar" ? { status: "ACTIVE" } : p.tipo === "renomear" ? { nome: p.nome_novo ?? "" } : null,
    limitado: false,
    indisponivel: null,
  };
  let gestao = { disponivel: false, motivo: null as string | null };
  let resultado: NonNullable<ItemDaAcaoNaConta["resultado"]> | null = null;
  try {
    const [acesso, contas] = ja ? [ja.acesso, ja.contas] : await Promise.all([acessoDeGestao(servico, clientId, { conferir: true }), contasMetaDoCliente(servico, clientId)]);
    gestao = { disponivel: acesso.gestao.disponivel, motivo: acesso.gestao.motivo };
    if (!acesso.grafo || !acesso.gestao.disponivel) {
      resultado = { ok: false, motivo: acesso.gestao.motivo || "Sem permissão de gestão na Meta." };
    } else {
      const bruto = await acesso.grafo.ler(p.meta_id, CAMPOS_DO_ESTADO(p.nivel));
      const fora = foraDasContas(bruto, contas);
      const lido = estadoLido(bruto);
      if (fora) resultado = { ok: false, motivo: fora };
      else if (!lido) resultado = { ok: false, motivo: "Não achei este item na Meta agora (pode ter sido excluído). Atualize o Gerenciador." };
      else {
        if (item.alvo) item.alvo.nome = lido.nome || item.alvo.nome;
        if (p.tipo === "orcamento") {
          const atual = lido.orcamento_diario_brl;
          const novo = Math.round(Number(p.orcamento_diario_brl) * 100) / 100;
          if (atual === null) {
            resultado = { ok: false, motivo: p.nivel === "campanha" ? "Esta campanha não tem verba diária própria (a verba fica nos conjuntos). Mude no conjunto." : "Este conjunto não tem verba diária própria (a verba fica na campanha). Mude na campanha." };
          } else if (!Number.isFinite(novo) || Math.abs(novo - atual) < 0.01) {
            resultado = { ok: false, motivo: "A verba diária já é essa." };
          } else if (novo < ORCAMENTO_MINIMO_BRL) {
            resultado = { ok: false, motivo: `Verba diária mínima pelo painel: ${brlDaAcao(ORCAMENTO_MINIMO_BRL)}.` };
          } else if (Math.abs(novo - atual) / atual > TETO_DE_ORCAMENTO + 0.0001) {
            const min = Math.max(ORCAMENTO_MINIMO_BRL, Math.ceil(atual * (1 - TETO_DE_ORCAMENTO) * 100) / 100);
            const max = Math.floor(atual * (1 + TETO_DE_ORCAMENTO) * 100) / 100;
            resultado = { ok: false, motivo: `Pelo painel a verba muda até 30% por vez, para não reiniciar o aprendizado da Meta: hoje ${brlDaAcao(atual)}, dá de ${brlDaAcao(min)} a ${brlDaAcao(max)}. Mude em passos ou direto no Gerenciador da Meta.` };
          } else {
            item.variacao_pct = ((novo - atual) / atual) * 100;
          }
        }
        if (!resultado) {
          item = fotografar(item, lido);
          if (item.indisponivel) resultado = { ok: false, motivo: item.indisponivel };
          // Ordem ao agente: o que aumenta gasto (ativar, subir verba) fica pronto para o Confirmar, lido na Meta agora.
          else if (p.soPreparar || (p.soSeSeguro && !acaoSemRisco(item))) return { item, gestao, duracaoMs: Date.now() - inicio, preparado: true };
          else resultado = await executarNaMeta(item, acesso.grafo, null, contas);
        }
      }
    }
  } catch (e) {
    resultado = { ok: false, motivo: e instanceof Error ? e.message : "A Meta não respondeu agora." };
  }
  return { item: { ...item, resultado: resultado as NonNullable<ItemDaAcaoNaConta["resultado"]> }, gestao, duracaoMs: Date.now() - inicio, preparado: false };
}

// ---- Frente AD3 (28/09): o anúncio aberto no Gerenciador e o relatório de anúncios do período

/** O anúncio aberto: 60 s na memória da função por cliente e anúncio (abrir e fechar não relê a Meta). */
const anunciosAbertos = new CacheCurto<Record<string, unknown>>(60_000, 60);
/** Teto da leitura do anúncio na Meta: passou, responde com o que a coleta tem. */
const TETO_DO_ANUNCIO_MS = 15_000;

/** Promessa com teto: passou do prazo, vira null (a leitura do anúncio nunca trava a tela). */
async function comTeto<T>(p: Promise<T>, ms: number): Promise<T | null> {
  let relogio: ReturnType<typeof setTimeout> | undefined;
  const teto = new Promise<null>((ok) => { relogio = setTimeout(() => ok(null), ms); });
  try {
    return await Promise.race([p.catch(() => null), teto]);
  } finally {
    if (relogio !== undefined) clearTimeout(relogio);
  }
}

const CAMPOS_DO_ANUNCIO_ABERTO = "id,name,account_id,adset_id,campaign_id,preview_shareable_link,creative{id,title,body,image_url,thumbnail_url,video_id,object_story_spec,asset_feed_spec,instagram_permalink_url,call_to_action_type}";

/**
 * gerenciador_anuncio { client_id, ad_id, dias?, inicio?, fim? } -> { anuncio: { ad_id, nome, criativo: { titulo, corpo,
 *   descricao, cta, destino, imagem_url, video }, links: { previa, instagram, meta }, qualidade, aprendizado, fonte, lido_em }, custo_usd: 0 }
 * O criativo lido na Meta agora (imagem ou vídeo, título, texto), a qualidade do período (rankings) e o aprendizado
 * do conjunto. Recusa anúncio de conta que não é deste cliente. Sem acesso à Meta, o que a coleta guardou. Grátis.
 */
async function gerenciadorAnuncio(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const clientId = String(corpo.client_id ?? "");
  await exigirAcessoAoCliente(chamador, clientId);
  const adId = String(corpo.ad_id ?? "");
  if (!/^[0-9]{3,30}$/.test(adId)) throw new ErroHttp(400, "anuncio_invalido", "Anúncio da Meta inválido.");
  const periodo = periodoDoPedido({ dias: corpo.dias, inicio: corpo.inicio, fim: corpo.fim }, DIAS_CONTA, 14, hojeSaoPaulo());
  const inicioDoPedido = Date.now();
  const regras = await regrasDeLeitura(servico, clientId);
  const anuncio = await anunciosAbertos.obter(`${clientId}:${adId}:${periodo.inicio}:${periodo.fim}:${assinaturaDasRegras(regras)}`, async () => {
    const [acesso, contas, coletaQ, vinculosQ] = await Promise.all([
      acessoDeGestao(servico, clientId).catch((e) => (registrarFalha("mesa-ads: acessoDeGestao falhou", e), null)),
      contasMetaDoCliente(servico, clientId),
      servico.from("ads_creatives_leitura").select("ad_id, ad_name, raw, titulo, corpo, destino, image_url, thumbnail_url, video_id").eq("client_id", clientId).eq("ad_id", adId)
        .order("updated_at", { ascending: false }).limit(1).maybeSingle(),
      regras.size ? servico.from("external_accounts").select("id, external_id").eq("client_id", clientId).eq("platform", "meta_ads") : Promise.resolve(null),
    ]);
    // Sem os vínculos não dá para saber se a regra vale para esta conta: não mostra.
    if (vinculosQ && vinculosQ.error) throw new ErroHttp(503, "contas_indisponiveis", "Não foi possível ler as contas de anúncios agora. Tente de novo em instantes.");
    const vinculos = (vinculosQ ? vinculosQ.data as { id: string; external_id: string | null }[] | null : null) ?? [];
    const coleta = (coletaQ.data ?? null) as Record<string, unknown> | null;
    const grafo = acesso ? acesso.grafo : null;
    let bruto: Record<string, unknown> | null = null;
    let insights: Record<string, unknown> | null = null;
    let aviso: string | null = null;
    if (grafo) {
      const faixa = encodeURIComponent(JSON.stringify({ since: periodo.inicio, until: periodo.fim }));
      [bruto, insights] = await Promise.all([
        comTeto(grafo.ler(adId, CAMPOS_DO_ANUNCIO_ABERTO), TETO_DO_ANUNCIO_MS),
        comTeto(grafo.ler(`${adId}/insights?time_range=${faixa}`, "quality_ranking,engagement_rate_ranking,conversion_rate_ranking"), TETO_DO_ANUNCIO_MS),
      ]);
      if (!bruto) aviso = "A Meta não devolveu o anúncio agora: mostrando o que a última coleta guardou.";
    } else {
      aviso = (acesso && acesso.gestao.motivo) || "Sem acesso à Meta agora: mostrando o que a última coleta guardou.";
    }
    // O id vem da tela: só mostra anúncio de conta ligada a este cliente.
    if (bruto) {
      const fora = foraDasContas(bruto, contas);
      if (fora) throw new ErroHttp(403, "anuncio_de_outra_conta", fora.replace(" Nada foi feito.", ""));
      if (anuncioReservado(bruto, vinculos, regras)) throw new ErroHttp(404, "anuncio_nao_encontrado", "Este anúncio não está disponível nas leituras deste cliente.");
    } else if (!coleta) {
      throw new ErroHttp(404, "anuncio_nao_encontrado", "Não achei este anúncio na Meta nem na coleta do painel. Clique em Atualizar agora.");
    }
    const criativoBruto = bruto && bruto.creative && typeof bruto.creative === "object" ? bruto.creative as Record<string, unknown> : null;
    const copy = criativoBruto
      ? extrairCopyDoRaw({ creative: criativoBruto })
      : extrairCopyDoRaw(coleta ? coleta.raw ?? null : null, {
        titulo: coleta ? (coleta.titulo as string | null) : null,
        corpo: coleta ? (coleta.corpo as string | null) : null,
        destino: coleta ? (coleta.destino as string | null) : null,
        image_url: coleta ? (coleta.image_url as string | null) : null,
        thumbnail_url: coleta ? (coleta.thumbnail_url as string | null) : null,
        video_id: coleta ? (coleta.video_id as string | null) : null,
      });
    const adsetId = bruto && typeof bruto.adset_id === "string" ? bruto.adset_id : null;
    const [videoBruto, conjuntoBruto] = grafo && bruto
      ? await Promise.all([
        copy.video_id && /^[0-9]{3,30}$/.test(copy.video_id) ? comTeto(grafo.ler(copy.video_id, "source,picture,length,permalink_url,thumbnails{uri,width,is_preferred}"), TETO_DO_ANUNCIO_MS) : Promise.resolve(null),
        adsetId && /^[0-9]{3,30}$/.test(adsetId) ? comTeto(grafo.ler(adsetId, "learning_stage_info"), TETO_DO_ANUNCIO_MS) : Promise.resolve(null),
      ])
      : [null, null];
    const links = linksDoAnuncio(bruto);
    const conta = bruto ? String(bruto.account_id ?? "").replace(/^act_/, "") : [...contas][0] ?? "";
    return {
      ad_id: adId,
      nome: semTravessao(String((bruto && bruto.name) || (coleta && coleta.ad_name) || `Anúncio ${adId}`)).slice(0, 200),
      criativo: {
        titulo: copy.titulo,
        corpo: copy.corpo,
        descricao: copy.descricao,
        cta: copy.cta,
        destino: copy.destino,
        imagem_url: copy.imagem_url || copy.miniatura_url,
        video: videoDaMeta(videoBruto),
        video_id: copy.video_id,
      },
      links: { previa: links.previa, instagram: links.instagram, meta: conta ? linkDoGerenciador(conta, "anuncio", { anuncio: adId }) : null },
      qualidade: qualidadeDaMeta(insights),
      aprendizado: aprendizadoDaMeta(conjuntoBruto),
      periodo,
      fonte: bruto ? "meta_ao_vivo" : "coleta",
      aviso,
      lido_em: new Date().toISOString(),
    };
  });
  return json({ anuncio, tempo_ms: Date.now() - inicioDoPedido, custo_usd: 0 });
}

/** Métricas da conta (lerContaAoVivo) no formato do relatório. */
function paraRelatorio(m: MetricasDaConta): MetricasParaRelatorio {
  const acoes = (m.acoes ?? {}) as Record<string, number>;
  return {
    gasto: m.gasto,
    impressoes: m.impressoes,
    alcance: m.alcance,
    cliques_link: typeof acoes.cliques_link === "number" ? acoes.cliques_link : null,
    resultados: m.resultados,
    resultado_rotulo: m.resultado_rotulo,
    resultado_tipo: m.resultado_tipo,
    custo_por_resultado: m.custo_por_resultado,
    cpm: m.cpm,
    frequencia: m.frequencia_media,
    valor_conversao: m.valor_conversao,
    roas: m.roas,
    acoes,
  };
}

/**
 * relatorio_ads_gerar { client_id, dias?, inicio?, fim?, project_id? } -> { relatorio: { id, titulo, status: "draft",
 *   periodo, projeto: { id, nome }, atualizado: boolean, link }, custo_usd: 0 }
 * O relatório de anúncios do período, montado em código com os números da conta (relatorio-ads.ts), gravado como
 * RASCUNHO em reports: aparece na área de Relatórios do painel e só vai ao cliente quando a equipe publicar. Gerar de
 * novo no mesmo período regrava o mesmo rascunho (não empilha cópias). Grátis.
 */
async function relatorioAdsGerar(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const clientId = String(corpo.client_id ?? "");
  await exigirAcessoAoCliente(chamador, clientId);
  const pedidoDeProjeto = typeof corpo.project_id === "string" && UUID.test(corpo.project_id) ? corpo.project_id : null;
  const [conta, perfilQ, projetosQ] = await Promise.all([
    lerContaAoVivo(servico, clientId, corpo.dias, { inicio: corpo.inicio, fim: corpo.fim }),
    servico.from("profiles").select("company_name, full_name").eq("id", clientId).maybeSingle(),
    servico.from("projects").select("id, name, project_type, status, deleted_at, updated_at").eq("client_id", clientId).limit(100),
  ]);
  if (!conta.conectada) throw new ErroHttp(409, "conta_nao_conectada", "A conta de anúncios deste cliente não está conectada: não há o que relatar.");
  const projeto = escolherProjetoDoRelatorio(((projetosQ.data as ProjetoParaRelatorio[] | null) ?? []), pedidoDeProjeto);
  if (!projeto) throw new ErroHttp(409, "sem_projeto", "Este cliente não tem projeto no painel, e todo relatório fica num projeto. Crie o projeto de tráfego do cliente e gere de novo.");
  const perfil = (perfilQ.data ?? {}) as { company_name?: string | null; full_name?: string | null };
  const cliente = semTravessao(String(perfil.company_name || perfil.full_name || "Cliente")).slice(0, 80);
  const montado = montarRelatorioDeAnuncios({
    cliente,
    periodo: conta.periodo,
    totais: paraRelatorio(conta.totais),
    comparacao: conta.comparacao,
    serie: conta.serie.map((d) => ({ dia: d.dia, gasto: d.gasto, resultados: d.resultados })),
    campanhas: conta.campanhas.map((c) => ({ nome: semTravessao(String(c.nome || `Campanha ${c.campaign_id}`)).slice(0, 200), status: c.status, metricas: paraRelatorio(c.metricas) })),
    anuncios: conta.anuncios.map((a) => ({
      nome: semTravessao(String(a.nome || `Anúncio ${a.ad_id}`)).slice(0, 200),
      status: a.status,
      sinal: String(a.sinal),
      metricas: paraRelatorio(a.metricas),
      frequencia: a.tendencia ? a.tendencia.frequencia : null,
      ctr_var_pct: a.tendencia ? a.tendencia.ctr_var_pct : null,
    })),
    contas: conta.contas.map((c) => ({ nome: String(c.nome || c.numero || "de anúncios"), saldo_a_pagar: c.saldo_a_pagar })),
    gerado_em: new Date().toISOString(),
  });
  const linha = {
    project_id: projeto.id,
    title: montado.title,
    period_start: conta.periodo.inicio,
    period_end: conta.periodo.fim,
    summary: montado.summary,
    highlights: montado.highlights || null,
    next_steps: montado.next_steps || null,
    metrics: montado.metrics,
    chart_type: montado.chart_type,
    chart_data: montado.chart_data,
  };
  // O mesmo período já tem rascunho da Mesa Ads? Regrava (a área de Relatórios mostra o número novo).
  const { data: existente } = await servico.from("reports").select("id").eq("client_id", clientId).eq("status", "draft")
    .eq("period_start", conta.periodo.inicio).eq("period_end", conta.periodo.fim).contains("metrics", { source: "mesa_ads" })
    .order("created_at", { ascending: false }).limit(1).maybeSingle();
  const idExistente = existente ? (existente as { id: string }).id : null;
  const gravado = idExistente
    ? await servico.from("reports").update(linha).eq("id", idExistente).eq("status", "draft").select("id").maybeSingle()
    : await servico.from("reports").insert({ ...linha, client_id: clientId, status: "draft", created_by: chamador.userId }).select("id").maybeSingle();
  if (gravado.error || !gravado.data) {
    console.error("[mesa-ads] relatorio de anuncios nao gravado", { code: gravado.error ? gravado.error.code : "sem_linha" });
    throw new ErroHttp(503, "relatorio_nao_gravado", "Não foi possível gravar o relatório agora. Tente de novo.");
  }
  const id = (gravado.data as { id: string }).id;
  return json({
    relatorio: {
      id,
      titulo: montado.title,
      status: "draft",
      periodo: conta.periodo,
      projeto: { id: projeto.id, nome: projeto.name || "Projeto" },
      atualizado: !!idExistente,
      link: `/relatorios/${id}`,
      resumo: montado.summary.split("\n\n")[0] || "",
    },
    custo_usd: 0,
  });
}

/** Clientes por chamada do cron (a função tem 2 s de CPU por chamada e o relógio de 400 s). */
const CLIENTES_POR_RODADA_DO_CRON = 2;

/**
 * rotina_cron (só com x-cron-secret): até 2 clientes com a rotina ligada e a última rodada há mais
 * de 55 min, o mais atrasado primeiro. Uma rodada por cliente; nada de nova tentativa imediata.
 */
async function rotinaCron(servico: SupabaseClient, inicioMs: number) {
  const limite = new Date(Date.now() - PADROES_DA_ROTINA.intervalo_entre_rodadas_min * 60_000).toISOString();
  const { data, error } = await servico.from("ads_rotina").select("client_id, ligada_por, ultima_rodada_em").eq("ligada", true)
    .or(`ultima_rodada_em.is.null,ultima_rodada_em.lt."${limite}"`).order("ultima_rodada_em", { ascending: true, nullsFirst: true }).limit(CLIENTES_POR_RODADA_DO_CRON);
  if (error) return json({ rodadas: [], motivo: erroDeTabelaAusente(error) ? "rotina_em_preparacao" : "rotina_indisponivel", custo_usd: 0 });
  const rodadas: Record<string, unknown>[] = [];
  for (const l of (data as { client_id: string; ligada_por: string | null }[] | null) ?? []) {
    if (Date.now() - inicioMs > 250_000) break;
    try {
      const r = await rodadaDoCliente(servico, l.client_id, l.ligada_por, false);
      rodadas.push({ client_id: l.client_id, rodou: r.rodou, feitas: r.feitas, propostas: r.propostas, barradas: r.barradas, motivo: r.motivo });
    } catch (e) {
      console.error("[mesa-ads] rodada da rotina falhou", { client_id: l.client_id, erro: e instanceof Error ? e.name : "desconhecido" });
      rodadas.push({ client_id: l.client_id, rodou: false, motivo: "falha" });
    }
  }
  return json({ rodadas, custo_usd: 0 });
}

// ------------------------------------------------------------ peças da campanha da Mesa (22/10/2026)

/** O bloco da campanha da Mesa para o copy_variar (briefing lido agora; vazio quando o criativo não veio de campanha). */
async function blocoDaCampanhaParaCopy(servico: SupabaseClient, c: Criativo): Promise<string> {
  const id = typeof c.copy.campanha_mesa_id === "string" && UUID.test(c.copy.campanha_mesa_id) ? c.copy.campanha_mesa_id : null;
  if (!id) return "";
  const { data, error } = await servico.from("mesa_campanhas").select("briefing").eq("id", id).eq("client_id", c.client_id).maybeSingle();
  if (error) registrarFalha("mesa-ads: briefing da campanha da Mesa não lido", error, { criativo_id: c.id });
  const bruto = data ? (data as { briefing?: unknown }).briefing : null;
  const briefing = bruto && typeof bruto === "object" && !Array.isArray(bruto) ? (bruto as Record<string, unknown>) : null;
  return blocoDaCampanhaDaMesa(c.copy, briefing);
}

/**
 * criativos_da_campanha_mesa { client_id, campanha_id, pecas: [{ trabalho_id, formato, titulo?, tema_id?, sequencia_id?, fase?, data? }] }
 * -> { criativos, ja_existiam: [criativo_id], recusadas: [trabalho_id], custo_usd: 0 }
 *
 * As peças prontas da campanha da Mesa viram criativos (rascunho) apontando para o MESMO trabalho do Estúdio:
 * nenhum arquivo é copiado e nada vai à Meta (subir continua pausado e com aprovação, pelo fluxo de sempre).
 * Cada peça é conferida: arte rápida da campanha (direcao.arte_rapida.campanha_id) ou imagem de uma sequência
 * de stories da campanha (escolha.campanha). Peça que já é criativo não duplica. Grátis, sem IA.
 */
async function criativosDaCampanhaMesa(servico: SupabaseClient, chamador: Chamador, corpo: Record<string, unknown>) {
  const clientId = String(corpo.client_id ?? "");
  await exigirAcessoAoCliente(chamador, clientId);
  const campanhaId = String(corpo.campanha_id ?? "").toLowerCase();
  if (!UUID.test(campanhaId)) throw new ErroHttp(400, "campanha_invalida", "campanha_id precisa ser um UUID.");
  const pecas = pecasDoCorpo(corpo.pecas);
  if (!pecas.length) throw new ErroHttp(400, "sem_pecas", "Escolha ao menos uma peça pronta.");
  const { data: linha, error: erroCampanha } = await servico.from("mesa_campanhas").select("id, nome, briefing").eq("id", campanhaId).eq("client_id", clientId).maybeSingle();
  if (erroCampanha) throw new ErroHttp(503, "campanha_indisponivel", "Não foi possível ler a campanha.");
  if (!linha) throw new ErroHttp(404, "campanha_inexistente", "Campanha não encontrada para este cliente.");
  const campanha = linha as { id: string; nome: string | null; briefing: Record<string, unknown> | null };
  const ids = pecas.map((p) => p.trabalho_id);
  const [lidos, existentes] = await Promise.all([
    servico.from("estudio_trabalhos").select("id, direcao, cards, legenda").eq("client_id", clientId).in("id", ids),
    servico.from("ads_criativos").select("id, trabalho_id").eq("client_id", clientId).in("trabalho_id", ids),
  ]);
  if (lidos.error || existentes.error) throw new ErroHttp(503, "pecas_indisponiveis", "Não foi possível ler as peças da campanha.");
  // Stories: a sequência precisa ser da campanha e ter story com a imagem deste trabalho.
  const seqIds = [...new Set(pecas.map((p) => p.sequencia_id).filter((x): x is string => !!x))];
  const doStory = new Set<string>();
  if (seqIds.length) {
    const { data: seqs, error: erroSeq } = await servico.from("cliente_stories_sequencias").select("id, escolha").eq("client_id", clientId).in("id", seqIds);
    if (erroSeq) throw new ErroHttp(503, "stories_indisponiveis", "Não foi possível ler os stories da campanha.");
    const daCampanha = ((seqs ?? []) as { id: string; escolha: Record<string, unknown> | null }[])
      .filter((s) => {
        const v = s.escolha && s.escolha.campanha && typeof s.escolha.campanha === "object" ? (s.escolha.campanha as Record<string, unknown>) : null;
        return !!v && String(v.campanha_id ?? "").toLowerCase() === campanhaId;
      })
      .map((s) => s.id);
    if (daCampanha.length) {
      const { data: sts, error: erroSts } = await servico.from("cliente_stories").select("sequencia_id, fundo").eq("client_id", clientId).in("sequencia_id", daCampanha);
      if (erroSts) throw new ErroHttp(503, "stories_indisponiveis", "Não foi possível ler os stories da campanha.");
      for (const st of (sts ?? []) as { sequencia_id: string; fundo: Record<string, unknown> | null }[]) {
        const t = st.fundo && typeof st.fundo.trabalho_id === "string" ? st.fundo.trabalho_id : "";
        if (t) doStory.add(`${st.sequencia_id}:${t}`);
      }
    }
  }
  const trabalhos = (lidos.data ?? []) as { id: string; direcao: Record<string, unknown> | null; cards: unknown; legenda: string | null }[];
  const jaCriativos = (existentes.data ?? []) as { id: string; trabalho_id: string }[];
  const linhas: Record<string, unknown>[] = [];
  const jaExistiam: string[] = [];
  const recusadas: string[] = [];
  for (const p of pecas) {
    const ja = jaCriativos.find((c) => c.trabalho_id === p.trabalho_id);
    if (ja) {
      jaExistiam.push(ja.id);
      continue;
    }
    const t = trabalhos.find((x) => x.id === p.trabalho_id);
    const direcao = t && t.direcao && typeof t.direcao === "object" ? t.direcao : {};
    const arte = direcao.arte_rapida && typeof direcao.arte_rapida === "object" ? (direcao.arte_rapida as Record<string, unknown>) : {};
    const comArte = !!t && Array.isArray(t.cards) && t.cards.some((c) => !!c && typeof (c as { storage_path?: unknown }).storage_path === "string");
    const daCampanha = p.sequencia_id
      ? doStory.has(`${p.sequencia_id}:${p.trabalho_id}`)
      : String(arte.campanha_id ?? "").toLowerCase() === campanhaId && !arte.arquivada_em;
    if (!t || !comArte || !daCampanha) {
      recusadas.push(p.trabalho_id);
      continue;
    }
    const laminas = Array.isArray(direcao.cards) ? direcao.cards.length : 1;
    linhas.push(criativoDaPeca(
      { id: campanha.id, nome: campanha.nome || "Campanha", briefing: campanha.briefing },
      p,
      { legenda: t.legenda, titulo: typeof arte.titulo === "string" ? arte.titulo : null, laminas: p.sequencia_id ? 1 : laminas },
      clientId,
      chamador.userId,
    ));
  }
  let criativos: Record<string, unknown>[] = [];
  if (linhas.length) {
    const { data, error } = await servico.from("ads_criativos").insert(linhas).select("*");
    if (error || !data) throw new ErroHttp(503, "criativos_nao_salvos", "As peças não viraram criativos agora. Tente de novo.");
    criativos = data as Record<string, unknown>[];
  }
  if (!criativos.length && !jaExistiam.length) throw new ErroHttp(409, "pecas_recusadas", "Nenhuma das peças escolhidas é uma arte pronta desta campanha.", { recusadas });
  return json({ criativos, ja_existiam: jaExistiam, recusadas, custo_usd: 0 });
}

const ACOES: Record<string, (s: SupabaseClient, c: Chamador, corpo: Record<string, unknown>) => Promise<Response>> = {
  briefing_sugerir: briefingSugerir,
  briefing_salvar: briefingSalvar,
  referencia_ler: referenciaLer,
  referencias_importar_proprias: referenciasImportarProprias,
  plano_gerar: planoGerar,
  plano_conversar: planoConversar,
  plano_desfazer: planoDesfazer,
  criativos_produzir: criativosProduzir,
  copy_variar: copyVariar,
  resultados_ler: resultadosLer,
  aprendizado_registrar: aprendizadoRegistrar,
  // v2 (docs/mesa-ads/v2/CONTRATO-V2.md)
  oferta_conversar: ofertaConversar,
  oferta_salvar: ofertaSalvar,
  oferta_listar: ofertaListar,
  conta_ao_vivo: contaAoVivo,
  conta_sincronizar: contaSincronizar,
  conta_analisar: contaAnalisar,
  referencia_abrir: referenciaAbrir,
  referencia_importar_url: referenciaImportarUrl,
  biblioteca_do_nicho: bibliotecaDoNicho,
  copy_pacote: copyPacote,
  pacote_enviar: pacoteEnviar,
  // v3 (pedido do dono em 25/09/2026)
  oferta_do_contexto: ofertaDoContexto,
  referencia_para_estudio: referenciaParaEstudio,
  // v4, frente E (contas de anúncio, métricas e evolução; docs/mesa-ads/v4)
  desempenho_cliente: desempenhoCliente,
  evolucao,
  // v5 (pedido do dono em 26/09/2026; docs/mesa-ads/v5/CONTRATO-V5.md)
  vinculos_automaticos: vinculosAutomaticos,
  vinculo_confirmar: vinculoConfirmar,
  vinculo_desfazer: vinculoDesfazer,
  conta_conversar: contaConversar,
  conta_conversa_ler: contaConversaLer,
  pacote_otimizacao_dados: pacoteOtimizacaoDados,
  pacote_importar: pacoteImportar,
  // 25/09 à noite: o agente sênior age na conta (com confirmação), plano de teste já preenchido e kit de recepção do ângulo.
  conta_acao_executar: contaAcaoExecutar,
  conta_acao_desfazer: contaAcaoDesfazer,
  plano_do_agente: planoDoAgente,
  // 26/09 (rodada 2): gestão preparada (conferência guardada) e os números do agente antes da resposta.
  gestao_status: gestaoStatus,
  conta_numeros: contaNumeros,
  kit_recepcao_gerar: kitRecepcaoGerar,
  kit_agenda: kitAgenda,
  // Frente TR (27/09): campanha do plano montada pelo agente (ativar é Confirmar) e a rotina de monitoramento.
  conta_montagem_ativar: contaMontagemAtivar,
  rotina_ler: rotinaLer,
  rotina_salvar: rotinaSalvar,
  rotina_regra: rotinaRegra,
  rotina_rodar: rotinaRodar,
  rotina_desfazer: rotinaDesfazer,
  rotina_proposta_descartar: rotinaPropostaDescartar,
  // Frente AD (28/09): o Gerenciador ao vivo dentro do painel e as ações da equipe por ele.
  gerenciador_ler: gerenciadorLer,
  gerenciador_acao: gerenciadorAcao,
  // Frente AD3 (28/09): o anúncio aberto (criativo, qualidade e aprendizado lidos na Meta) e o relatório do período.
  gerenciador_anuncio: gerenciadorAnuncio,
  relatorio_ads_gerar: relatorioAdsGerar,
  // Frente ADM (01/10): números da Meta por nível, objetivo e período, e por horário (só leitura).
  metricas_meta: metricasMeta,
  metricas_por_hora: metricasPorHora,
  // Frente AG3 (29/09): "Esquecer" e "Guardar como regra" da linha "Aprendi" dos agentes de tráfego.
  esquecer_regra: esquecerRegraDoTrafego,
  guardar_regra: guardarRegraDoTrafego,
  // 02/10 (dono: "o conteúdo está genérico"): "muda todo o conteúdo" no lugar, com Confirmar e Desfazer;
  // texto lido na imagem da referência; logos reais, fontes e pesquisa do mundo real.
  criativos_reescrever: criativosReescrever,
  criativos_reescrever_confirmar: criativosReescreverConfirmar,
  criativos_reescrever_desfazer: criativosReescreverDesfazer,
  criativos_reescrever_descartar: criativosReescreverDescartar,
  referencia_ler_texto: referenciaLerTexto,
  mundo_real_ler: mundoRealLer,
  // 12/10/2026: memória da conta em 8 camadas (skill memoria-de-conta-ads).
  memoria_ler: memoriaLer,
  memoria_salvar: memoriaSalvar,
  // 12/10/2026: alertas da Conta ao vivo e a etapa Auditoria da conta.
  conta_alertas: contaAlertas,
  auditoria_rodar: auditoriaRodar,
  auditoria_ler: auditoriaLer,
  // 22/10/2026: as peças prontas da campanha da Mesa viram criativos (grátis, sem IA, sem copiar arquivo).
  criativos_da_campanha_mesa: criativosDaCampanhaMesa,
};

/**
 * Ações que podem passar de 150 s (IA, rodadas do Jev, downloads): a resposta
 * começa na hora para a plataforma não derrubar com 504 (resposta-com-folego.ts).
 */
const ACOES_LONGAS = new Set([
  "briefing_sugerir", "referencia_ler", "referencias_importar_proprias", "plano_gerar", "plano_conversar",
  "criativos_produzir", "copy_variar", "oferta_conversar", "conta_sincronizar", "conta_analisar",
  "referencia_abrir", "referencia_importar_url", "biblioteca_do_nicho", "copy_pacote", "pacote_enviar",
  "evolucao", "desempenho_cliente",
  "vinculos_automaticos", "conta_conversar", "pacote_otimizacao_dados", "pacote_importar",
  "conta_acao_executar", "conta_acao_desfazer", "kit_recepcao_gerar", "conta_numeros",
  "conta_montagem_ativar", "rotina_regra", "rotina_rodar", "rotina_desfazer",
  // Frente AD (28/09): a ação da equipe relê antes e depois. gerenciador_ler NÃO entra: leva ~4 s (medido
  // na Verzelo, 93 ms de CPU), tem teto de 20 s na Meta e responde com JSON direto, sem streaming.
  "gerenciador_acao",
  // 02/10: a troca de todo o conteúdo, a leitura do texto da referência e o mundo real chamam IA.
  "criativos_reescrever", "referencia_ler_texto", "mundo_real_ler",
  "referencia_para_estudio",
  // 12/10: a auditoria lê a conta de 30 dias e a coleta.
  "auditoria_rodar",
]);

/**
 * boletim_minimo_cron (só com x-cron-secret; 27/10/2026): se nenhum boletim de anúncios do dia foi gravado
 * até 9h15, grava o boletim mínimo (modulos/boletim-minimo.ts: só exceções, regras fixas) pelo mesmo
 * ads_boletim_registrar do MCP, que toca o sino uma vez. { simular: true } devolve sem gravar.
 */
async function boletimMinimoCron(servico: SupabaseClient, simular: boolean): Promise<Response> {
  const { data, error } = await servico.rpc("ads_boletim_minimo_fatos");
  if (error) return json({ error: "banco_indisponivel", mensagem: `Não li os dados dos anúncios: ${error.message}` }, 503);
  const fatos = (data ?? {}) as FatosDoBoletim;
  const b = boletimMinimo({ hoje: String(fatos.hoje ?? ""), boletins_hoje: fatos.boletins_hoje ?? [], campanhas: fatos.campanhas ?? [], contas: fatos.contas ?? [] }, new Date());
  if (b.pular || simular) return json({ simulacao: simular, ...b });
  const { data: gravado, error: erro } = await servico.rpc("ads_boletim_registrar", {
    _periodo: b.periodo,
    _resumo: b.resumo,
    _alertas: b.alertas,
    _por_cliente: b.por_cliente,
    _texto_completo: b.texto_completo,
    _operator_slug: "painel",
    _principal: PRINCIPAL_DO_BOLETIM_MINIMO,
  });
  if (erro) return json({ error: "boletim_nao_gravado", mensagem: erro.message }, 503);
  return json({ simulacao: false, gravado, excecoes: b.excecoes.length });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "metodo_nao_permitido" }, 405);
  const inicioMs = Date.now();
  try {
    const servico = clienteServico();
    // Frente TR: a rotina de monitoramento pelo pg_cron (x-cron-secret), sem usuário; só a ação rotina_cron.
    const segredoDoCron = (Deno.env.get("CRON_SECRET") || "").trim();
    if (segredoDoCron && (req.headers.get("x-cron-secret") || "").trim() === segredoDoCron) {
      let doCron: Record<string, unknown> = {};
      try { doCron = await req.json(); } catch { /* corpo vazio */ }
      const acaoDoCron = String(doCron.acao ?? "");
      // 12/10/2026: o cron também roda a auditoria semanal (código, sem IA e sem custo).
      // 27/10/2026: boletim mínimo de anúncios às 9h15 BRT dos dias úteis, só se o agente não gravou (regras fixas, sem IA).
      if (acaoDoCron === "boletim_minimo_cron") return await boletimMinimoCron(servico, doCron.simular === true);
      if (acaoDoCron !== "rotina_cron" && acaoDoCron !== "auditoria_cron") return json({ error: "acao_desconhecida", mensagem: "O cron só roda a rotina de tráfego, a auditoria semanal e o boletim mínimo." }, 400);
      return respostaComFolego(async () => {
        try {
          return acaoDoCron === "auditoria_cron" ? await auditoriaCron(servico, inicioMs) : await rotinaCron(servico, inicioMs);
        } catch (err) {
          return respostaDeErro(err);
        }
      }, corsHeaders);
    }
    const chamador = await identificar(req, servico, inicioMs);
    let corpo: Record<string, unknown> = {};
    try { corpo = await req.json(); } catch { /* corpo vazio */ }
    const acao = String(corpo.acao ?? corpo.action ?? "");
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
