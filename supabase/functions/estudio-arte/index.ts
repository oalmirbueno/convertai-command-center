/**
 * estudio-arte: diretor de arte e gerador da Mesa do cliente
 * (docs/mesa-do-cliente/SPEC.md, secao 5).
 *
 * No modo de arte por IA, o gerador de imagem desenha a lamina INTEIRA,
 * texto incluido. Esta funcao nunca desenha texto por cima da imagem nem monta
 * a lamina em camadas. Ajuste e edicao dentro do gerador, sobre a versao atual.
 * Profile (21/10): opção separada de template determinístico escolhida pela
 * equipe, com texto e fotos reais; salvar_template acrescenta o PNG final sem IA.
 *
 * Acoes (POST { acao, ... }), so equipe com acesso ao cliente:
 * - preparar { task_id, modelo_imagem_id?, qualidade? }: le o item da agenda,
 *   kit, fontes, referencias, artes anteriores, prompt e memoria do diretor;
 *   escreve a direcao de cada card e cria estudio_trabalhos (status dirigido).
 * - gerar_card { trabalho_id, ordem }: UMA lamina por chamada. Jev escolhe ate 4
 *   referencias; anexa logo (capa e final), amostras das fontes e o card
 *   anterior; gera; salva no bucket mesa; grava a versao com a conferencia
 *   pendente ({ pendente: true }).
 * - conferir_card { trabalho_id, ordem, versao? }: confere uma versao (a atual
 *   quando versao nao vem): ortografia pela leitura do texto no recorte 4:5 e
 *   identidade pelo Jev (Score). A tela chama logo depois de gerar ou ajustar;
 *   separado para cada chamada caber no tempo da funcao. Devolve tambem
 *   `autocorrecao` ({ precisa, motivos, instrucao }, de autocorrecao.ts), que
 *   fica gravada na verificacao da versao.
 * - ajustar_card { trabalho_id, ordem, instrucao }: o diretor transforma o
 *   pedido em instrucao de edicao; o gerador edita a versao atual; nova versao
 *   com conferencia pendente; o pedido vai para a memoria do agente.
 * - corrigir_card { trabalho_id, ordem, pedido_da_equipe? }: autocorrecao antes
 *   de mostrar (docs/mesa-ads/v2/CONTRATO-V2.md). Le a verificacao da versao
 *   atual e decide (decidirAutocorrecao); sem nada a corrigir devolve
 *   { corrigido: false, autocorrecao }; com erro, edita pelo MESMO caminho do
 *   ajuste com a instrucao da decisao (texto exato fixo, sem memoria) e a
 *   versao nova leva autocorrecao { rodada, motivos }. No maximo 2 rodadas
 *   automaticas seguidas por lamina: a terceira volta 409
 *   limite_de_autocorrecao. pedido_da_equipe (botao "Corrigir de novo") nao
 *   conta no limite e recomeca a sequencia.
 * - legenda { trabalho_id }: legenda final a partir do item e da direcao.
 * - entregar { trabalho_id }: cria os arquivos em Arquivos pelo mesmo caminho
 *   da tela de Arquivos (bucket files + RPC create_file_record com o JWT de
 *   quem chamou), pasta materiais, carrossel com pai e filhos "(n/N)", legenda
 *   no pai, ligado ao projeto do item. Nao pede aprovacao (isso e da Entrega).
 * - referencias { subacao: importar_pinterest | sincronizar_workspace | ler }.
 * - importar_arte_final { trabalho_id, ordem, versao_esperada, pedido_id,
 *   imagem_base64 } (12/11/2026): arte final pronta (só PNG, feita
 *   fora) vira a nova versão da lâmina pelo mesmo salvarNaMesa + mutarTrabalho
 *   do gerar_card, sem IA e sem custo. Trabalho entregue ou em aprovação
 *   recusa com 409 (modulos/arte-final-importada.ts).
 * - conversar { trabalho_id, mensagem, ordem? }: conversa com o diretor de
 *   arte dentro do Estúdio (pedido do dono em 24/09). O diretor lê o conteúdo
 *   inteiro do trabalho, a marca, as referências e o acervo, olha a lâmina em
 *   foco e responde com `resposta` e até 6 `mudancas` estruturadas
 *   ({ id, alvo: conjunto | lamina, ordem, titulo, motivo, campos, regerar }).
 *   A conversa fica em agente_conversas (referencia_tipo 'estudio_trabalho').
 *   Nada muda no trabalho; o texto exato só entra com pedido explícito.
 * - aplicar_mudancas { trabalho_id, mudancas, regerar?, mensagem_id? }: grava
 *   as mudanças aprovadas na direção (layout da lâmina, conceito, fio visual,
 *   estilo pedido), sem custo, pelas regras da casa (conversa-do-diretor.ts).
 *   Quem refaz as lâminas é a tela, pelo fluxo normal de gerar e conferir.
 * - logos { trabalho_id } (26/09): as logos do kit da marca do trabalho, para
 *   a tela escolher (configurar conjunto.logo_escolhida ou card.logo). A logo
 *   é SEMPRE desenhada pelo gerador junto com a arte, em todos os modos
 *   (normal, replicar, foto real, foto composta, recorte, contínuo e
 *   anúncio); o código não cola logo. Tamanho mínimo pela forma da logo e
 *   pelo quadro (tamanhoDaLogo), lugar pela composição.
 * - refinar_texto { trabalho_id, alvo: lamina | legenda, ordem?, texto?,
 *   objetivos[], framework?, pedido? } (26/09): 3 opções do texto refinado,
 *   com a técnica usada; nada é gravado (a tela aplica pelo configurar ou na
 *   legenda). Uma chamada de texto, sem laço.
 * - reabrir { trabalho_id, motivo? } (25/09): trabalho entregue ou agendado
 *   volta para edição com as mesmas lâminas e versões; a entrega anterior vai
 *   para direcao.reaberturas e a próxima entrega sobe a rodada (arquivo novo).
 * - rostos_fotos { trabalho_id, parte? } (26/09, frente R2): fotos para o rosto
 *   (as escolhidas, as leituras "tem pessoa" e os clones com as fotos geradas),
 *   sem custo. rostos_marcar { trabalho_id, itens }: leitura por visão barata
 *   "tem pessoa", uma vez por foto, guardada. conferir_rosto { trabalho_id,
 *   ordem, versao? }: só aviso, a pessoa da arte é a das fotos? (uma vez).
 * - texto_da_lamina { trabalho_id, ordem, operacao, confirmado? } (26/09, frente
 *   R5), sem custo: voltar_original (a lâmina enxuta na geração volta ao texto
 *   de antes), dividir (prévia; com confirmado, a lâmina vira duas) e juntar
 *   (o Desfazer da divisão). Na geração, o texto acima do limite do papel é
 *   enxugado (uma chamada, guardada), o miolo leva o texto em partes e a zona
 *   do texto roda na série no modo normal.
 *
 * Pedidos do dono de 25/09 (frente A): formato do post (direcao.formato: 4:5,
 * 3:4, 1:1 ou 9:16, pelo configurar ou pelo preparar), logo sem caixa, série guiada pela capa sem
 * precisar do contínuo (blocoDaSerie), pessoa ou produto sem fundo como
 * elemento integrado (modo recorte) e as regras aprendidas com o cliente no
 * prompt (preferenciasDaArte, pelo cérebro do cliente).
 *
 * Estúdio Ads (docs/mesa-ads/SPEC.md): trabalho com tipo 'ads' é um conjunto
 * de criativos de anúncio, não um carrossel. Cada card tem `formato`
 * (feed_4x5 1088 x 1360, quadrado_1x1 1088 x 1088, stories_9x16 1088 x 1920;
 * sem formato, feed 4:5) e o tamanho vale em todos os modos (normal, foto
 * real, foto composta, ajuste por área e de fundo) e na conferência. O prompt
 * leva as regras do criativo e a zona segura do formato; a peça única leva
 * logo e o carrossel de anúncio (cards feed 4:5) segue como série, mas nunca
 * contínuo (sem panorama nem tela dupla). A conferência
 * acrescenta o risco de política e a clareza da oferta pelo Jev. `preparar`
 * não chama o diretor: a direção já vem pronta da mesa-ads. `entregar` grava
 * cada criativo em Arquivos, pasta criativos, fora da agenda e da aprovação
 * de post (veja entregarAnuncio). Trabalho social (padrão) segue igual.
 *
 * Custos: toda chamada de IA passa pelo motor (_shared/ia-motor.ts), que
 * confere saldo e cota e debita a carteira do cliente.
 */

import { clienteInternoDaAgencia, falaDoQueFoiFeito, fecharNucleo, INSTRUCAO_DO_NUCLEO_DAS_MESAS, prepararNucleo, resumoDoQueFoiFeito } from "../_shared/nucleo-das-mesas.ts";
import { fotosOriginaisDoAjuste, pedidoDiretoNoAjuste } from "./identidade-no-ajuste.ts";
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import {
  chamarImagem,
  chamarTexto,
  carregarModelo,
  cobrarJev,
  IaMotorErro,
  limiteDeReferencias,
  modeloPadrao,
  TAMANHO_2X3,
  TAMANHO_4X5,
  type ImagemEntrada,
  type ModeloIa,
  type Qualidade,
} from "../_shared/ia-motor.ts";
import { JevErro, jevPerguntar, notaScore, type PerguntaJev, probabilidadeNoul } from "../_shared/jev.ts";
// 12/10/2026: hashtags por tamanho (nicho, média, ampla) na mistura da skill ig-hashtag-strategist.
import { CRITERIOS_DO_TAMANHO, misturaDeHashtags, type TamanhoDaHashtag, tamanhoEstimado } from "./modulos/hashtags-por-tamanho.ts";
import { avisosDoCarrossel } from "../_shared/regras-do-carrossel.ts";
import { CONHECIMENTO_DIRETOR, PADRAO_NA_IMAGEM } from "./modulos/conhecimento-design.ts";
import { variarAgoraNoEstudio } from "./modulos/diversidade-do-estudio.ts";
import {
  blocoDaSerie,
  blocoDasPreferencias,
  blocosDoTexto,
  descricaoDaLogo,
  ESQUEMA_MOLDE,
  legendaDaLogo,
  type LeituraDaLogo,
  type MoldeDaReferencia,
  moldeNoQuadro,
  normalizarLeituraDaLogo,
  normalizarMolde,
  promptDoReplicar,
  SISTEMA_MOLDE,
  VERSAO_DO_MOLDE,
  formatoDoPost,
  FORMATOS_DO_POST,
  type FormatoDoPost,
  lugarDoRecorte,
  QUADRO_DO_POST,
  FORMATOS_CRIATIVO,
  type FormatoCriativo,
  QUADRO_FINAL,
  layoutPadrao,
  caixaDaLogo,
  caixaDaZona,
  direcaoDoRoteiro,
  formatoPara2x3,
  normalizarLayout,
  promptDaLamina,
  resumoDaComposicao,
  type BlocoTexto,
  type ZonaTexto,
  type CardDirecao,
  type FotoLivre,
  trechoDaLamina,
  type MarcaParaDirecao,
  anexosDaLamina,
  MAX_ANEXOS_DA_LAMINA,
  type EscolhaDaLogo,
  escolhaDaLogo,
  logoDaLamina,
  type LogoMedida,
  type TipoDoAnexo,
  valorDaCor,
  margensDoQuadro,
} from "../_shared/direcao-arte.ts";
import { direcaoCriativaParaImagem } from "../_shared/motor-criativo-campanha.ts";
import {
  areaDaNavegacao,
  avisoDaNavegacao,
  blocoDaNavegacao,
  navegacaoDaLamina,
  type NavegacaoDaLamina,
  perguntaDaNavegacao,
  semTextoDaNavegacao,
} from "./modulos/navegacao-do-carrossel.ts";
import {
  blocoDaVariedade,
  capasNoHistorico,
  type EscolhaDeVariedade,
  escolherVariedade,
  type FidelidadeDaReferencia,
  fidelidadeDaLamina,
  fidelidadeDaReferencia,
  MAX_REFERENCIAS_DE_ESTILO,
  rotuloDaReferenciaDeEstilo,
  rotuloDaReferenciaNaFidelidade,
  serieNaFidelidade,
  soEstilo,
  soltaAComposicao,
  zonaDaCaixa,
} from "../_shared/fidelidade-da-referencia.ts";
import {
  aplicarCopyLiteral,
  blocoDoPedidoParaOGerador,
  copyDoPedido,
  erroDoTamanhoDoPedido,
  MAX_CHARS_DO_PEDIDO_INTEGRAL,
  lerPedidoConfirmado,
  ordensLiterais,
  pedidoConfirmadoDaLamina,
  pedidoIntegral,
  pedeCaixaNoTexto,
  type PedidoConfirmado,
} from "./modulos/pedido-integral.ts";
import {
  continuidadeDaPrancha,
  ESQUEMA_PRANCHA,
  type LeituraDaPrancha,
  normalizarPrancha,
  notaDoQuadro,
  papeisDaEquipe,
  type PapelDoQuadro,
  pareceArteUnica,
  pranchaComAjustes,
  quadroDaLamina,
  retanguloDoQuadro,
  serieComQuadroDaPrancha,
  SISTEMA_PRANCHA,
  VERSAO_DA_PRANCHA,
} from "../_shared/prancha-de-referencias.ts";
import { caminhoDoArquivo, lerContextoConsolidado, sincronizarAcervo, sincronizarReferencias } from "../_shared/contexto-cliente.ts";
import { contextoCompletoParaPrompt } from "../_shared/contexto-completo-da-marca.ts";
import {
  type AlvoDaMarca,
  colunasComMarca,
  contextoComMarca,
  filtrarReferenciasDaMarca,
  fontesDaMarca,
  fotoDaMarca,
  campanhaDaMarca,
  marcasDoCliente,
  type MarcaLeve,
  kitComMarca,
  type MarcaDoCliente,
  marcaParaGravar,
  resolverMarca,
} from "../_shared/marca.ts";
import { NIVEIS_CLAREZA, NIVEIS_RISCO_POLITICA, POLITICAS_META, TAMANHO_DO_FORMATO } from "../_shared/conhecimento-ads.ts";
import { ANATOMIA_DO_ESTATICO, REGRAS_DE_HONESTIDADE } from "../_shared/conhecimento-ads.ts";
import { respostaComFolego } from "../_shared/resposta-com-folego.ts";
import {
  assentarLotesEncerrados,
  capaLiberouAsOutras,
  type DependenciasDaFila,
  type DependenciasDaVigia,
  type DependenciasDoAssento,
  esperaDoChute,
  type EtapaDaFila,
  type ItemDaFila,
  type ItemPreso,
  LIMITES_DA_FILA,
  linhaFechada,
  ordensDoPedido,
  processarItem,
  type ResultadoDoPasso,
  statusDoTrabalhoEmProducao,
  vigiarFila,
} from "./fila-de-geracao.ts";
import {
  type AcaoEmSegundoPlano,
  concluirPedido,
  corpoComStatus,
  LIMITES_DO_SEGUNDO_PLANO,
  novoPedido,
  pedeSegundoPlano,
  pedidoParaATela,
  type PedidosDoTrabalho,
  pedidosDoTrabalho,
  pulsarPedido,
  registrarPedido,
} from "./segundo-plano.ts";
import { auditLog } from "../_shared/mcp-audit.ts";
import type { LinhaVigiada } from "./fila-de-geracao.ts";
import {
  type AcaoDoAgente,
  type AcaoGuardada,
  acaoGuardadaNaMensagem,
  confirmarAcaoGuardada,
  desfazerAcaoGuardada,
  ErroDaAcao,
  executarDireto,
  type ItemDaAcaoDoAgente,
  podeExecutarDireto,
  type ResultadoDoItem,
  TIPO_DA_ACAO,
  textoDoResultado,
} from "../_shared/acoes-do-agente.ts";
// Frente RO, fase 2: o diretor que executa (entender, fazer o que não custa, plano do que custa) e as imagens no Ajustar.
import {
  type Entendimento,
  expandirParaTodas,
  type LaminaParaEntender,
  lerEntendimento,
  montarPlano,
  type MudancaDoPasso,
  perguntaDeEsclarecimento,
  perguntaSobreImagens,
  perguntasDoEntendimento,
  type PlanoDoDiretor,
  planoComPasso,
  planoDoAnexo,
  precisaPerguntar,
  resumoDoPlano,
  TIPO_DO_PLANO,
} from "./diretor-agentico.ts";
import {
  type AnexoDoAjuste,
  type AnexoPedido,
  colaAFotoExata,
  decidirPapeis,
  legendaParaOGerador,
  legendaParaOLeitor,
  MAX_BYTES_DOS_ANEXOS,
  motivoDoDefeito,
  normalizarAnexos,
  perguntaDoPapelDoAnexo,
  ROTULO_DO_PAPEL_DO_ANEXO,
} from "./anexos-do-ajuste.ts";
import {
  anexoDasRegrasSeguidas,
  aprenderDoPedido,
  type Aprendido,
  CAMPOS_DO_APRENDIZADO,
  type RegraDaMesa,
  regrasDaMesa,
  rotasDoAprendizado,
} from "../_shared/aprendizado-das-mesas.ts";
import {
  arquivarVersoesDaLamina,
  blocoDasAcoesDoDiretor,
  devolverVersoesDaLamina,
  MOTIVO_CONTINUO,
  MOTIVO_ENTREGUE,
  comReservaDeTirarLaminas,
  normalizarAcoesDoDiretor,
  // Frente AG (27/09): o "Ir para" do diretor (o item no Estúdio) e da área que a resposta citou.
  anexosDaRespostaDoDiretor,
  caminhoDoTrabalho,
  comCaminhoDoDiretor,
  ordemInversa,
  ordensParaGerarDeNovo,
  reordenarTrabalho,
  trocarTextoDaLamina,
  type TrabalhoParaAcoes,
  // Frente RO, fase 2.
  devolverLaminaAoTrabalho,
  duplicarLaminaDoTrabalho,
  MOTIVO_CONTINUO_LAMINAS,
  OPERACAO_DA_MUDANCA,
  regrasDoDiretor,
  separarDoPlano,
  tirarCopiaDoTrabalho,
  tirarLaminaDoTrabalho,
  // 02/10: lâmina nova com outro texto e a fidelidade da arte rápida.
  adicionarLaminaNoTrabalho,
} from "./acoes-do-diretor.ts";
// 02/10 (dono: "o conteúdo está genérico", "não lê os cards nem puxa o gancho", "Idêntico, Próximo ou Criativo",
// "pesquisar e usar logos reais", "mudar todo o conteúdo"): leitura dos cards, fidelidade, conteúdo específico,
// mundo real e as operações de conteúdo da conversa.
import { lerCardsDoPost, type LeituraDosCards, leituraGravada, textoDaLeitura, VERSAO_DA_LEITURA_DOS_CARDS, ESQUEMA_LEITURA_DOS_CARDS } from "./modulos/leitura-dos-cards.ts";
// 22/10/2026 (dono: "balões da referência saem vazios ou com o texto dela"): inventário dos elementos com texto
// da referência e o texto novo de cada um, no gerador e na conferência.
import {
  comTextoDosElementos,
  conferirElementos,
  ESQUEMA_INVENTARIO_DA_REFERENCIA,
  ESQUEMA_PREENCHIMENTO_DA_REFERENCIA,
  blocoDoPreenchimento,
  ganchosParaInspiracao,
  type ElementoVazio,
  type InventarioDaReferencia,
  inventarioDasImagens,
  MAX_IMAGENS_DO_INVENTARIO,
  type PreenchimentoDaLamina,
  preenchimentoGravado,
  preencherLamina,
  semLinhaDosVagos,
  type TextoCopiado,
} from "./modulos/inventario-da-referencia.ts";
import { cronometro, emParalelo, falhaDoMoldeGuardada, falhaDoMoldeParaGuardar } from "./velocidade.ts";
import { type AcabamentoDaConferencia, acabamentoDaConferencia, LEITURA_DO_ACABAMENTO, perguntasDeAcabamento, REGRA_TEXTO_INTEIRO } from "./qualidade-da-lamina.ts";
import {
  conferirFidelidade,
  devolverGanchoNaCapa,
  estadoDoGancho,
  type Fidelidade,
  fidelidadeNaMensagem,
  fidelidadePadrao,
  fidelidadeValida,
  ganchoPeloJev,
  instrucoesDaFidelidade,
  laminasPelaFidelidade,
  perguntaDoGancho,
  ROTULO_DA_FIDELIDADE,
} from "./modulos/fidelidade-do-conteudo.ts";
import { ESQUEMA_REVISAO_DO_CONTEUDO, instrucoesDoConteudo, revisarConteudo } from "./modulos/conteudo-especifico.ts";
import {
  AREA_DA_LOGO_REAL,
  arquivoDoCommons,
  CAMPOS_DO_MUNDO_REAL,
  escolherNaBusca,
  hostDoCommonsPermitido,
  INSTRUCOES_DO_MUNDO_REAL,
  LIMIAR_DO_MUNDO_REAL,
  lerInfoDoCommons,
  type LogoDoCommons,
  MAX_BYTES_DA_LOGO_REAL,
  mundoRealPelaRegra,
  normalizarMarcasReais,
  normalizarPessoasReais,
  notaDasFontes,
  slugDoSimpleIcons,
  urlDaBuscaNoCommons,
  urlDaInfoDoCommons,
  urlDoSimpleIcons,
  areaDaPessoaReal,
  arquivoDoVerbete,
  fotosNaBusca,
  LARGURA_MINIMA_DA_FOTO,
  maiorFoto,
  urlDaBuscaDeFotoNoCommons,
  MAX_BYTES_DA_FOTO_REAL,
  perguntasDoMundoRealNoEstudio,
  urlDaImagemDoVerbete,
  urlDaInfoDaFotoNoCommons,
  areaDaPaginaReal,
  FRASE_DOS_ELEMENTOS_REAIS,
  normalizarPaginasReais,
  rotuloDoElementoReal,
} from "./modulos/mundo-real.ts";
import { chave as chaveDoCofre } from "../_shared/chaves.ts";
import { blocoDoTemaDaEpoca, temasDaEpoca } from "./modulos/tema-da-epoca.ts";
import { avisosDeSemelhanca, cinza, dHash } from "./modulos/semelhanca-das-laminas.ts";
import { blocoDosPerfis, lerPerfisParaOPrompt } from "../_shared/perfis-no-prompt.ts";
import {
  acoesSemMudarQuantidade,
  blocoDaReescritaTotal,
  coberturaDaReescrita,
  ESQUEMA_DA_REESCRITA,
  INSTRUCOES_DA_REESCRITA,
  intencaoDeConteudo,
  mudancasDaReescrita,
  pedidoDaReescrita,
  ROTULO_DA_INTENCAO,
} from "./operacoes-de-conteudo.ts";
import { AREAS_DO_AGENTE, contextoParaAgente, lerCerebro, resumoParaPrompt } from "../_shared/cerebro-do-cliente.ts";
import { gravarNoCerebro, resumoDoCerebro } from "../_shared/cerebro-nas-mesas.ts";
// Frente AP (27/09): aprendizado contínuo com as entregas (memória da entrega, números reais, o que funcionou).
import { aprenderComAEntrega, blocoParaODiretor, blocosParaALamina } from "./aprendizado-no-estudio.ts";
// Frente EA (27/09): a entrega entra na Agenda e a data é confirmada na Entrega.
import {
  confirmarDataDaPeca,
  desfazerDataDaPeca,
  ErroDaAgenda,
  sincronizarPecaNaAgenda,
  type ResultadoDaSincronizacao,
} from "./agenda-da-entrega.ts";
import {
  comHistorico,
  FUSO_PADRAO,
  horarioSugerido,
  localParaIso,
  marcarAjustesAtendidos,
  partesNoFuso,
  pedidoDeAjustePendente,
  tipoDoConteudo,
} from "./modulos/entrega-na-agenda.ts";
import { conhecimentoEstudioPara } from "../_shared/conhecimento-dos-agentes.ts";
import { decidirAutocorrecao, type DecisaoDeAutocorrecao, LIMITE_DE_AUTOCORRECAO, rodadasSeguidas } from "./autocorrecao.ts";
import {
  aplicarNaDirecao,
  blocoDoEstiloPedido,
  ESQUEMA_CONVERSA,
  INSTRUCOES_CONVERSA,
  limparTexto,
  type MudancaProposta,
  normalizarMudancas,
  pedidoMexeNoTexto,
  regraProibeCaixa,
  SEM_FOTO,
  antesDaMudanca,
  PREFIXO_FOTO_DO_PEDIDO,
  traduzirApelidosDeFoto,
  usoDaFotoNaLamina,
} from "./conversa-do-diretor.ts";
import {
  avisoDaFidelidade,
  blocosSemNomeDaMarca,
  conferirTextoContraOPedido,
  type DuvidaGuardada,
  duvidaDoAjuste,
  estadoDaFidelidade,
  palavrasDaMarca,
  pedidoConfirmado,
  perguntaDaFidelidade,
  perguntaDoAjusteClaro,
  textoDoAjusteFiel,
} from "./fiel-ao-pedido.ts";
import { blocoDoEstiloParaOGerador, estiloNaGeracao, ROTULO_DA_REFERENCIA_DO_ESTILO, templateNaLamina } from "./estilo-na-geracao.ts";
import {
  adaptacaoDaReferencia,
  type ContextoDaLamina,
  copyDaLamina,
  type DepsDaAdaptacao,
  ESQUEMA_DA_CENA,
  ESQUEMA_LEITURA_DO_CONTEUDO,
  leituraDoConteudo,
  SISTEMA_DA_CENA,
  SISTEMA_LEITURA_DO_CONTEUDO,
  tentaAdaptar,
} from "./referencia-adapta-copy.ts";
import {
  autorizacaoDoCloneValida,
  avisoDaConferencia,
  blocoDoRosto,
  clonesNasTags,
  cloneUsavel,
  type ConferenciaDoRosto,
  ehItemEscolhido,
  ehUuid,
  ESQUEMA_CONFERENCIA_DO_ROSTO,
  ESQUEMA_CONFERENCIA_DO_ROSTO_COM_POSE,
  ESQUEMA_PESSOAS_NAS_FOTOS,
  estadoDaPessoaNaLamina,
  fotoDoAcervoLiberada,
  laminaPedePessoa,
  type LeituraDePessoa,
  leiturasDePessoas,
  lerItemEscolhido,
  lerRostoDoTrabalho,
  MAX_FOTOS_DO_ROSTO,
  MAX_FOTOS_ESCOLHIDAS,
  MAX_FOTOS_POR_LEITURA,
  maxFotosDoRosto,
  normalizarRosto,
  PERGUNTA_OUTRA_PESSOA,
  PERGUNTA_PEDE_PESSOA,
  referenciaCedeAoRosto,
  ROTULO_DA_FOTO_DO_ROSTO,
  type RostoEscolhido,
  SISTEMA_CONFERENCIA_DO_ROSTO,
  SISTEMA_CONFERENCIA_DO_ROSTO_COM_POSE,
  SISTEMA_PESSOAS_NAS_FOTOS,
  vagasDoRosto,
  VERSAO_DA_LEITURA_DE_PESSOAS,
  vistaDoCloneArquivada,
} from "./rosto-na-geracao.ts";
import {
  avisoDaPoseCopiada,
  lerQuemEscolheu,
  lerUso,
  linhasDaIdentidadeDaFoto,
  perguntaDoUso,
  ROTULO_DA_FOTO_DE_IDENTIDADE,
  type UsoDaFoto,
  usoDaFotoLivre,
  mensagemFalaDaFoto,
  usoDoAcervo,
  usoPedidoNaConversa,
} from "./modulos/uso-da-foto.ts";
// FN-01 (30/09): mesmas funções de imagem-local.ts, carregadas só na primeira
// imagem aberta (a partida da função e o OPTIONS não pagam a carga).
import {
  acabamentoDaLamina,
  ampliar,
  recorteNaCaixa,
  valorMedioNaArea,
  telaDoRecorte,
  type Area,
  devolverOriginalAlinhado,
  devolverOriginalForaDasAreas,
  analisarLogo,
  cobrir,
  decodificar,
  dimensoesDoCabecalho,
  colarFotoNaArea,
  uniaoDasAreas,
  estimarAlinhamento,
  fotoNaLamina,
  logoLimpa,
  logoSobreContraste,
  mascara,
  normalizarAreas,
  ALTURA_LAMINA,
  colarMudancasNaBase,
  corrigirEmenda,
  fatiarTrecho,
  LARGURA_LAMINA,
  tamanhoDoTrecho,
  telaDoTrecho,
  recortarNaProporcao,
} from "../_shared/imagem-sob-demanda.ts";
import { caixaDoSelo, seloNaComposicao, textoDoSelo, type CaixaDoSelo } from "../_shared/selo-da-campanha.ts";
import {
  caminhoDaMedia,
  LADO_MEDIA,
  MAX_PIXELS_REDUCAO_NA_FUNCAO,
  pedirCopiaLeve,
  reduzidaSemTransformacao,
  type ResultadoDaReducao,
} from "../_shared/imagem-reduzida.ts";
// Anti-bug AB2 (26/09): cópia leve em vez do original gigante e quantas imagens abrem por chamada.
import {
  abreAqui,
  anexoCruServe,
  caminhoDoRecorteFinal,
  destinoDaReducao,
  laminaJaNoFormato,
  MAX_BYTES_ANEXO_SEM_COPIA,
  MAX_PIXELS_LEITURA_EM_LOTE,
  MAX_PIXELS_REDUZIR_ANEXO,
  MAX_RECORTES_NA_ENTREGA,
  mensagemDaEntregaEmPartes,
  textoDoTamanho,
} from "./imagens-leves.ts";
import { blocoDoMapaDoPainel } from "../_shared/mapa-do-painel.ts";
import {
  geracaoDoPanorama,
  modeloFazPanorama,
  panoramaApagado,
  type PanoramaGravado,
  semATrava,
  travaDoTrecho,
} from "../_shared/carrossel-continuo.ts";
import { aplicarFotosDoPlano, fotoNaoPublicavel, pecasDoPlanoGravado } from "../_shared/fotos-do-plano.ts";
// Frente MF (27/09): post de fotos da Mesa Foto no fluxo das artes (entrega, Agenda, aprovação).
import { ehPostDeFotos } from "../_shared/post-de-fotos.ts";
import { acoesDasFotosNaAgenda, liberarItemParaArte } from "./fotos-na-agenda.ts";
import { acoesDaPublicacaoDaPeca, dataDoConteudo, horaComEspacoNoDia, type TrabalhoDaPublicacao } from "./publicacao-da-peca.ts";
// Frente EN (28/09): entregar com três opções (pronto para agendar, aprovação, só Arquivos).
import { acoesDaEntregaComOpcoes, type TrabalhoDaEntrega } from "./entrega-com-opcoes.ts";
import { acoesDoTemplateProfile, type TemplateProfile } from "./modulos/template-profile.ts";
import { acoesDaArteImportada, gravacaoNaoOcorreuNoMutar } from "./modulos/arte-final-importada.ts";
// 22/10/2026: o padrão visual da campanha (referência da campanha lida uma vez; toda peça e o selo seguem).
import { blocoDoPadrao, normalizarPadrao, referenciasDaPecaComPadrao } from "../_shared/padrao-da-campanha.ts";
import { linhaDoTomParaAPeca, tomDaCampanha } from "../agente-calendario/modulos/tom-da-campanha.ts";
import { acoesDoPadraoDaCampanha } from "./modulos/padrao-da-campanha-acao.ts";
// 21/10: Template com "Gerar" (texto do post e foto sem texto), custo antes por 409 confirmar_custo.
import { acoesDaGeracaoDoTemplate, TAMANHO_DA_FOTO } from "./modulos/template-geracao.ts";
import { acoesDoCarrossel, type PedidoDeRender } from "./modulos/template-carrossel.ts";
import { TIPO_DA_LAMINA_EM_VIDEO } from "./modulos/lamina-em-video.ts";
import { laminaComVideo, type PedidoDaLaminaPronto, type VersaoComVideo, videoProntoDaLamina } from "./modulos/lamina-de-video-na-entrega.ts";
import { estimarComModelo as estimarPeloCatalogo } from "../_shared/ia-motor.ts";
import { acoesDasFontesReais, noticiasDoRss, urlDaBuscaDeNoticias, urlDaFonteReal, type FonteRealDoDiretor } from "./modulos/fontes-reais-do-diretor.ts";
// Frente AE (28/09): arte rápida (pedido avulso, fora do plano do mês), pelo mesmo diretor e o mesmo gerador.
import {
  aplicarArquivosNasLaminas,
  arteRapidaDa,
  pecaDaCampanhaValida,
  type ArteRapida,
  type CampanhaCandidata,
  comTituloDaArte,
  decidirArteRapida,
  decidirMundoReal,
  descricaoDoItemDaArteRapida,
  type DocumentoDaArteRapida,
  ehArteRapida,
  INSTRUCOES_DA_ARTE_RAPIDA,
  linkDoItemNoEstudio,
  MAX_IMAGENS_VISTAS_PELO_DIRETOR,
  normalizarPedidoDaArteRapida,
  pedidoParaODiretor,
  pedidoProntoParaIr,
  perguntasDaArteRapida,
  type RespostaDeEscolha,
  tituloDoPedido,
} from "./modulos/arte-rapida.ts";
// 19/10: Estúdio livre do Laboratório (origem 'laboratorio': fora da Mesa, guardado no Workspace global).
import {
  ACOES_SO_DA_MESA,
  BUCKET_DO_LABORATORIO,
  diaEmSaoPaulo,
  ehDoLaboratorio,
  guardarNoLaboratorio,
  MENSAGEM_SO_DA_MESA,
  type OrigemDoTrabalho,
  origemDoPedido,
  pastaDoCliente,
  type PortaDoLaboratorio,
} from "./modulos/estudio-livre.ts";
// 02/10: post do Instagram no pedido (sem login) e a vitrine de logos dos parceiros (colada pelo código).
import {
  caminhoDaImagemDoPost,
  hostDaImagemPermitido,
  lerPostDoInstagram,
  MAX_BYTES_DA_IMAGEM_DO_POST,
  MAX_BYTES_DA_PAGINA_DO_POST,
  MENSAGEM_DO_POST,
  PostBloqueado,
  UA_DO_INSTAGRAM,
  usaConteudoDoPost,
} from "./modulos/post-do-instagram.ts";
import {
  areaDaVitrine,
  areaLivreParaAVitrine,
  laminasDoCarrosselDaVitrine,
  type LogoDaVitrine,
  notaDaVitrineParaOLeitor,
} from "./modulos/vitrine-de-logos.ts";
import { colarLogosNaGrade } from "./modulos/vitrine-na-arte.ts";
import { criarItemDaArteRapida, dataDaAgendaValida, ErroDoItemDaArte, hojeEmSaoPaulo } from "./arte-rapida-na-agenda.ts";
import {
  criteriosDosPares,
  type FonteDaBiblioteca,
  fontesDoPar,
  fontesGravadasDoLivre,
  paresDaBiblioteca,
  paresParaOPedido,
  PERGUNTA_DAS_FONTES_DO_LIVRE,
} from "./modulos/fontes-do-livre.ts";
import { TONS, tomValido } from "../_shared/conhecimento-ads.ts";
import { hostResolvePublico, imagensDoBehance, lerMetaTags, tipoDoLink, urlPublicaSegura } from "./links.ts";
import { ANTI_GENERICO, CTA_PRINCIPIOS, FORMULAS_DE_TITULO, REVISAO_DE_MARCA, VOZ_DE_MARCA } from "../_shared/conhecimento-marketing.ts";
import { FRAMEWORKS, frameworkPorId } from "../_shared/conhecimento-conteudo.ts";
import { ESQUEMA_REFINO, INSTRUCOES_REFINO, limparOpcoesDoRefino, OBJETIVOS_DO_REFINO, objetivosDoRefino } from "./refinar-texto.ts";
// Frente CPY: o motor de copy da casa (estrutura por objetivo, variações com nota e conferência do Jev).
import { blocoDoMotor, frameworkDaCopy, objetivoDaCopy, ofertaDosFatos, porqueDaEscolha } from "../_shared/motor-de-copy.ts";
import { vozDaMarca } from "../_shared/motor-de-copy-servidor.ts";
// 23/10 (frente COPY-V): skill "copy viral do nicho" (contexto forte, ganchos do banco, guia da casa), Jev viral e modelo da copy.
import { escolherComViralidade, modeloDaCopyEscolhido, modeloDoRefino, nichosEmTexto, prepararCopyViral } from "./modulos/copy-viral-servidor.ts";
// Frente R3 (26/09): jogada do texto, palavra decorativa, cor por papel e miolo enxuto e desenhado.
import { blocoDoMioloDesenhado, enxugarMiolo, ESQUEMA_MIOLO_ENXUTO, passaDoLimite, termoDecorativoDaLamina, textoEsperadoNaConferencia } from "./composicao-dinamica.ts";
import { blocosDeLeitura } from "../_shared/jogada-do-texto.ts";
// Frente R4 (26/09): o que a série herda da capa (identidade x só da capa) e o miolo rico feito pelo gerador.
import {
  blocoDaIdentidadeDaSerie,
  blocoDaSerieDaReferencia,
  herdaReferenciaDaCapa,
  referenciaDaCapaGerada,
  registroDaSerie,
  ROTULO_DA_REFERENCIA_NA_SERIE,
  rotuloDaCapaNaSerie,
  type SeparacaoDaSerie,
  separarIdentidadeDaCapa,
  temAlgoSoDaCapa,
} from "./serie-da-capa.ts";
// 29/10/2026: a referência é o estilo e o tema manda no conteúdo; combinar referências; mundo temático da série.
import { blocoDaCombinacao, blocoDaTrocaPeloTema, LINHA_DO_TRATAMENTO_DA_LETRA, linhaDoMundoTematico, temaDoConteudo } from "./tema-e-referencias.ts";
import { componenteDaLamina, componenteGravado } from "./miolo-rico.ts";
// Frente T2 (26/09): tipografia do cliente (kit da marca do trabalho, amostra com papel, âncora da série, sem inventar).
import {
  ancoraDaSerie,
  anexosDaTipografia,
  blocoDaTipografia,
  CAPA_PENDENTE,
  chaveDaTipografia,
  esperaACapa,
  palavraEmCaixaAlta,
  registroDaLamina,
  SEM_TIPOGRAFIA,
  tipografiaDoKit,
  tipografiaQueCede,
} from "./tipografia-do-cliente.ts";
// Frente R5 (26/09): texto da lâmina na geração (enxugar, dividir em partes, dividir em 2) e posição que varia na série.
import {
  blocoDoTextoEmPartes,
  dividirLaminaEmDuas,
  enxugarNaGeracao,
  ESQUEMA_TEXTO_NA_GERACAO,
  juntarLaminas,
  precisaEnxugarNaGeracao,
  registroDasPartes,
  registroDoTexto,
  sugestaoDeDividirEmDuas,
} from "./texto-da-lamina.ts";
import { aplicarPosicao, blocoDoArranjoDividido, planoDePosicoes, posicaoGravada, zonaExtraDoTexto } from "./posicao-na-serie.ts";
import { MAX_GIFS_POR_TRABALHO, MODELO_DO_GIF, promptDoGif, quadrosDoGif, tamanhoDoGif, type GifDaLamina } from "./gif-da-arte.ts";
// Frente FS (29/09): nenhuma falha termina em silêncio (log com motivo; saldo, cota e chave sobem; aviso onde muda o resultado).
import { erroQueSobe, nuloComLog, registrarFalha } from "../_shared/falha-registrada.ts";
// Frente SPP (30/09): o método da casa (superpoderes) na direção e na conversa do diretor. Nunca no gerador nem na legenda.
import { comMetodosUsados, fecharComMetodo, superpoderesPara } from "../_shared/superpoderes.ts";
import { defeitoDaImagem } from "../_shared/defeito-da-imagem.ts";
import { abrirImagemDaPrancha, camposDaFalhaDaPrancha, type FalhaDaPrancha, lerPranchaComMotivo, MOTIVOS_DO_ARQUIVO } from "./leitura-da-prancha.ts";
import { PREFLIGHT_CACHE } from "../_shared/cors.ts";
import { baseDoAgente } from "../_shared/base-do-agente.ts";
import { blocoDasReferenciasDeEstilo, CANDIDATAS_DO_PEDIDO, referenciasDoPedido, referenciasNoTeto } from "./modulos/referencias-do-pedido.ts";
import { autorizarChamadaInterna } from "../agente-calendario/modulos/refazer-interno.ts";
import { type EscolhaDaFotoReal, escolherFotoReal } from "../agente-calendario/modulos/midia-da-peca-regras.ts";
import { lerSaldo } from "../_shared/ia-motor.ts";
import { escolherCapa, ESQUEMA_CAPAS } from "./modulos/escolha-da-capa.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  ...PREFLIGHT_CACHE,
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

/** Toda resposta de erro sai por aqui: nunca 200, sempre com mensagem em portugues. */
const erro = (status: number, codigo: string, mensagem: string, detalhes: Record<string, unknown> = {}) =>
  json({ error: codigo, mensagem, ...detalhes }, status);

class ErroEstudio extends Error {
  status: number;
  codigo: string;
  detalhes: Record<string, unknown>;
  constructor(status: number, codigo: string, mensagem: string, detalhes: Record<string, unknown> = {}) {
    super(mensagem);
    this.status = status;
    this.codigo = codigo;
    this.detalhes = detalhes;
  }
}

// Erros do motor que a tela precisa tratar, com o status que a SPEC fixou.
const STATUS_MOTOR: Record<string, number> = {
  saldo_insuficiente: 402,
  cota_da_chave_esgotada: 402,
  cliente_sem_chave: 403,
  provedor_sem_chave: 503,
};
const MENSAGEM_MOTOR: Record<string, string> = {
  saldo_insuficiente: "Saldo insuficiente na carteira de IA do cliente. Recarregue antes de gerar.",
  cota_da_chave_esgotada: "A cota do mês da chave de IA do cliente acabou.",
  cliente_sem_chave: "O cliente não tem chave de IA própria e não está autorizado a usar a da agência.",
  provedor_sem_chave: "O provedor de IA escolhido ainda não tem chave configurada.",
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const QUALIDADES: Qualidade[] = ["baixa", "media", "alta"];
// Média: US$ 0,01 por lâmina contra US$ 0,04 da alta, com texto nítido no
// recorte final. A alta fica para quando a equipe pedir (seletor na tela).
const QUALIDADE_PADRAO: Qualidade = "media";
// Formato de geração: 4:5 direto (2:3 de reserva no motor). Direções antigas, sem layout, seguem em 2:3.
const TAMANHO_GERADOR = TAMANHO_4X5;
const LARGURA_FINAL = 1080;
const ALTURA_FINAL = 1350;
const MAX_CARDS = 20;
// Uma referência de identidade (arte da própria marca) e uma de técnica: cada
// imagem anexada custa tokens de entrada no gerador.
// 04/12/2026: até 3 (tela, configurar, compositor e anexos alinhados); a 4ª nunca sai calada.
const MAX_REFERENCIAS = MAX_REFERENCIAS_DE_ESTILO;
// 17/10: 40 (era 16), para a pasta inteira de referências do Workspace ter chance em cada lâmina.
const MAX_CANDIDATAS_JEV = 40;
const MAX_BYTES_IMAGEM = 20 * 1024 * 1024;
const TIMEOUT_PINTEREST_MS = 20_000;
const FORMATOS_FORA_DO_ESTUDIO = new Set(["reel", "video", "short", "story", "article"]);
const FORMATOS_POST_UNICO = new Set(["static", "design", "google_post"]);

// ------------------------------------------------------------------ banco

let servicoCache: SupabaseClient | null = null;
function servico(): SupabaseClient {
  if (!servicoCache) {
    servicoCache = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return servicoCache;
}

/** Cliente do banco com o JWT de quem chamou: RLS e regras das RPCs valem. */
function clienteDoChamador(token: string): SupabaseClient {
  return createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

type Chamador = { userId: string; token: string; doChamador: SupabaseClient };

async function identificar(req: Request): Promise<Chamador | null> {
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!token) return null;
  const { data: user } = await servico().auth.getUser(token);
  const userId = user?.user?.id;
  if (!userId) return null;
  const { data: staff } = await servico().rpc("is_staff", { _user_id: userId });
  if (staff !== true) return null;
  return { userId, token, doChamador: clienteDoChamador(token) };
}

/** can_access_client le auth.uid(): precisa rodar com o JWT de quem chamou. */
async function garantirAcesso(ch: Chamador, clientId: string) {
  if (!UUID.test(clientId)) throw new ErroEstudio(400, "cliente_invalido", "Cliente inválido.");
  const { data, error } = await ch.doChamador.rpc("can_access_client", { _client_id: clientId });
  if (error) throw new ErroEstudio(503, "acesso_indisponivel", "Não foi possível conferir o acesso ao cliente.");
  if (data !== true) throw new ErroEstudio(403, "sem_acesso_ao_cliente", "Você não tem acesso a este cliente.");
}

// ------------------------------------------------------------- utilidades

const texto = (v: unknown, max = 4000) => (v == null ? "" : String(v)).slice(0, max).trim();
const arred = (v: number) => Math.round(v * 1_000_000) / 1_000_000;
const num = (v: unknown) => {
  const n = typeof v === "string" ? Number(v) : (v as number);
  return typeof n === "number" && Number.isFinite(n) ? n : 0;
};

function mimeDe(b: Uint8Array): string | null {
  if (b.length < 12) return null;
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) {
    return "image/webp";
  }
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return "image/gif";
  return null;
}

/** Largura e altura de um PNG pelo cabecalho IHDR, sem decodificar a imagem. */
function dimensoesPng(b: Uint8Array): { largura: number; altura: number } | null {
  if (mimeDe(b) !== "image/png" || b.length < 24) return null;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  return { largura: v.getUint32(16), altura: v.getUint32(20) };
}

const extensaoDe = (mime: string) => ({ "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif" } as Record<string, string>)[mime] ?? "bin";

function nomeSeguro(nome: string): string {
  return nome
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60) || "arte";
}

/**
 * Normaliza para comparar ortografia: mantem letras (com acento) e numeros,
 * ignora caixa, pontuacao e espacos. Acento errado continua sendo erro.
 */
function palavras(s: string): string[] {
  return s
    .normalize("NFC")
    .toLocaleLowerCase("pt-BR")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .split(" ")
    .filter(Boolean);
}

/** Compara como multiconjunto de palavras: a ordem de leitura de um layout varia. */
function compararTexto(esperado: string, lido: string) {
  const faltando: string[] = [];
  const restantes = palavras(lido);
  for (const p of palavras(esperado)) {
    const i = restantes.indexOf(p);
    if (i >= 0) restantes.splice(i, 1);
    else faltando.push(p);
  }
  return { ortografia_ok: faltando.length === 0 && restantes.length === 0, faltando, sobrando: restantes };
}

async function baixar(bucket: string, caminho: string): Promise<Uint8Array> {
  const { data, error } = await servico().storage.from(bucket).download(caminho);
  if (error || !data) throw new ErroEstudio(502, "arquivo_indisponivel", `Não foi possível ler o arquivo ${caminho}.`);
  const bytes = new Uint8Array(await data.arrayBuffer());
  if (bytes.byteLength > MAX_BYTES_IMAGEM) throw new ErroEstudio(413, "arquivo_grande_demais", "Imagem grande demais para enviar ao gerador.");
  return bytes;
}

async function baixarImagem(bucket: string, caminho: string, nome: string): Promise<ImagemEntrada> {
  const bytes = await baixar(bucket, caminho);
  const mime = mimeDe(bytes);
  if (!mime) throw new ErroEstudio(415, "imagem_invalida", `O arquivo ${nome} não é uma imagem reconhecida.`);
  return { bytes, mime, nome: `${nomeSeguro(nome)}.${extensaoDe(mime)}` };
}

/**
 * Cópia média (lado maior até 2048 px) gravada ao lado do original, pelo
 * painel ou pela copias-leves (anti-bug AB2, 26/09). `soPng`: só a cópia em
 * PNG serve (recorte sem fundo: a de JPEG perderia a transparência). Null
 * quando não existe ou não serve.
 */
async function copiaMediaGravada(bucket: string, caminho: string, soPng = false): Promise<ImagemEntrada | null> {
  try {
    const { data, error } = await servico().storage.from(bucket).download(caminhoDaMedia(caminho));
    if (error || !data) return null;
    const bytes = new Uint8Array(await data.arrayBuffer());
    const mime = mimeDe(bytes);
    const d = dimensoesDoCabecalho(bytes);
    if (!mime || !d || (soPng && mime !== "image/png") || Math.max(d.largura, d.altura) > LADO_MEDIA) return null;
    return { bytes, mime, nome: `copia.${extensaoDe(mime)}` };
  } catch {
    return null;
  }
}

/** A cópia média gravada ou, sem ela, pedida agora à copias-leves (outra chamada, com o próprio limite de CPU). */
async function copiaMedia(bucket: string, caminho: string, soPng = false): Promise<ImagemEntrada | null> {
  return (await copiaMediaGravada(bucket, caminho, soPng)) ??
    ((await pedirCopiaLeve(bucket, caminho)) ? await copiaMediaGravada(bucket, caminho, soPng) : null);
}

/**
 * A redução de sempre e, quando ela devolve o original caro de abrir aqui (sem
 * a cópia leve ao lado), a cópia pedida à copias-leves e a mesma redução de
 * novo, agora achando a cópia, como se o painel já a tivesse gravado (anti-bug
 * AB2, 26/09). `comACopia`: a redução da segunda vez, quando a regra muda
 * (logo). Nunca lança por causa da cópia: sem ela, volta o primeiro resultado
 * (cabe: false, com o original), e quem chama decide sem abrir o que passa do teto.
 */
async function comCopiaLeve(
  bucket: string,
  caminho: string,
  reduzir: () => Promise<ResultadoDaReducao | null>,
  comACopia: () => Promise<ResultadoDaReducao | null> = reduzir,
): Promise<ResultadoDaReducao | null> {
  const r = await reduzir();
  if (r && r.cabe) return r;
  // Sem cópia ao lado: original caro de abrir aqui (cabe: false) ou acima de 20 MB (null, a copias-leves aceita até 30 MB).
  if (!(await pedirCopiaLeve(bucket, caminho))) return r;
  const deNovo = await comACopia().catch(nuloComLog("estudio-arte: cópia leve não abriu", { bucket, caminho }));
  return deNovo && deNovo.cabe ? deNovo : r;
}

/**
 * Anexo que vai ao gerador (ou ao leitor) como está, sem abrir aqui (anti-bug
 * AB2, 26/09). Antes ia o arquivo cru inteiro (até 20 MB e 25 MP): passava do
 * teto de 24 MB de imagens por pedido e o motor cortava os anexos do fim. O
 * cru leve (até 6 MB e 6 MP, o caso de sempre) segue igual; o pesado vira a
 * cópia média de 2048 px (a gravada ou pedida à copias-leves). Sem cópia, o
 * cru até 12 MB; acima, erro claro (quem chama deixa o anexo de fora).
 */
async function anexoLeve(bucket: string, caminho: string, nome: string, soPng = false): Promise<ImagemEntrada> {
  let cru: Uint8Array | null = null;
  try {
    cru = await baixar(bucket, caminho);
  } catch (e) {
    // Acima de 20 MB o cru não serve, mas a cópia ainda pode servir.
    if (!(e instanceof ErroEstudio) || e.status !== 413) throw e;
  }
  const mime = cru ? mimeDe(cru) : null;
  if (cru && !mime) throw new ErroEstudio(415, "imagem_invalida", `O arquivo ${nome} não é uma imagem reconhecida.`);
  const comNome = (bytes: Uint8Array, m: string): ImagemEntrada => ({ bytes, mime: m, nome: `${nomeSeguro(nome)}.${extensaoDe(m)}` });
  const d = cru ? dimensoesDoCabecalho(cru) : null;
  if (cru && mime && anexoCruServe(cru.byteLength, d, MAX_PIXELS_REDUCAO_NA_FUNCAO)) return comNome(cru, mime);
  const copia = await copiaMedia(bucket, caminho, soPng);
  if (copia) return comNome(copia.bytes, copia.mime);
  if (cru && mime && cru.byteLength <= MAX_BYTES_ANEXO_SEM_COPIA) return comNome(cru, mime);
  throw new ErroEstudio(413, "imagem_grande_demais", `Uma imagem desta lâmina (${textoDoTamanho(d)}) é grande demais para enviar ao gerador. Use uma versão menor, com até 4000 px de lado e 12 MB.`);
}

/** Uma entrada de erro do motor vira resposta com o status certo. */
function respostaDoMotor(e: IaMotorErro): Response {
  const status = STATUS_MOTOR[e.codigo] ?? e.status;
  const corpo = e.paraJson() as Record<string, unknown>;
  return json({ ...corpo, mensagem: MENSAGEM_MOTOR[e.codigo] ?? e.message }, status);
}

function codigoMotor(e: unknown): string {
  if (e instanceof IaMotorErro) return e.codigo;
  if (e instanceof JevErro) return e.codigo;
  if (e instanceof ErroEstudio) return e.codigo;
  return "erro_desconhecido";
}

// ------------------------------------------------------- tipos do trabalho

type Direcao = {
  /** 26/10: foto real do acervo pré-selecionada pela nota do Jev, ou a linha "vai gerar com IA". */
  foto_real?: (EscolhaDaFotoReal & { lamina: number | null }) | null;
  conceito: string;
  carrossel_infinito: boolean;
  cards: CardDirecao[];
  origem?: "diretor" | "roteiro";
  /** Referências escolhidas na tela para o conjunto (ids de cliente_referencias; prefixo g: = banco global). */
  referencias_ids?: string[];
  /** Pedido usado para preparar a direção, antes de eventuais mudanças confirmadas. */
  pedido?: string | null;
  pedido_confirmado?: PedidoConfirmado;
  /** Protagonista, cenário, luz e tratamento que se repetem em todas as lâminas (a série). */
  fio_visual?: string | null;
  /** Estilo pedido pela equipe na conversa com o diretor (vale em todas as lâminas; entra no prompt). */
  estilo_pedido?: string | null;
  /** Campanha (mesa_campanhas) do conteúdo: identidade do tema e selo entram em cada lâmina. */
  campanha_id?: string | null;
  /**
   * Carrossel contínuo: fundo panorâmico fatiado por lâmina (ordem -> caminho
   * no bucket mesa), a geração do fundo e as travas dos trechos em andamento
   * (_shared/carrossel-continuo.ts).
   */
  panorama?: PanoramaGravado | null;
  /** Tom do criativo de anúncio (sobrio, direto, agressivo), enviado pela Mesa Ads. */
  tom?: string | null;
  /** Entrega do criativo de anúncio (tipo 'ads'): fora de file_ids, que guiam a aprovação e a agenda do post. */
  entrega_ads?: EntregaAnuncio | null;
  /**
   * Formato do post orgânico (pedido do dono em 25/09): 4:5 (padrão), 3:4,
   * 1:1 ou 9:16, o mesmo para todas as lâminas. Só no trabalho social; o
   * anúncio segue o formato de cada card.
   */
  formato?: FormatoDoPost | null;
  /** Histórico de "Reabrir para corrigir": cada reabertura guarda o que tinha sido entregue. */
  reaberturas?: Reabertura[] | null;
  /** Logo do kit escolhida para o conjunto (26/09); a da lâmina (card.logo) vale no lugar dela. Sem ela: a que contrasta. */
  logo_escolhida?: EscolhaDaLogo | null;
  /**
   * Frente E (25/09 à noite): padrão do trabalho para a fidelidade à
   * referência (identica, proxima, inspirada, criativa); a da lâmina
   * (card.fidelidade_referencia) vale no lugar dele. Sem ele: Idêntica.
   */
  fidelidade_referencia?: FidelidadeDaReferencia | null;
  /** Papéis dos quadros das referências prancha marcados pela equipe (capa, sequencia, fora), por referência. */
  pranchas?: Record<string, { papeis: PapelDoQuadro[] }> | null;
  /**
   * Frente R (26/09): "Adaptar conteúdo à copy" no modo replicar referência.
   * Ausente = ligado (estética da referência, conteúdo da copy); false = o de hoje.
   */
  adaptar_conteudo_a_copy?: boolean;
  /** Frente R (26/09): rosto escolhido para a pessoa da referência (rosto-na-geracao.ts). Ausente = nenhum. */
  rosto?: RostoEscolhido | null;
  /** Frente AE (28/09): arte rápida, fora do plano do mês (_shared/arte-rapida.ts). Sem item até ir para a Agenda. */
  arte_rapida?: (ArteRapida & { textos?: DocumentoDaArteRapida[] }) | null;
  /** Marca escolhida na tela (Acerbi ou CME) para o trabalho sem item (marca.ts lê direcao.marca_id). */
  marca_id?: string | null;
  /**
   * Frente AG (28/09): conferência do texto da direção contra o pedido (código
   * e nota do Jev) e o que o diretor avisou. Só aviso: nada é gerado de novo.
   */
  conferencia_do_pedido?: { avisos: string[]; nota: number | null; confianca: number | null; em: string } | null;
  /** 02/10: de onde veio a informação (pesquisa da web, logos reais com licença, SVG oficial). */
  fontes_da_pesquisa?: Array<{ titulo: string; url: string; tipo: string; licenca?: string | null }> | null;
  /** 02/10: a direção contra a referência (Idêntico, Próximo ou Criativo): lâminas e gancho. */
  conferencia_da_fidelidade?: Record<string, unknown> | null;
  /** 02/10: as lâminas genéricas reescritas pelo redator (uma chamada) e as que ficaram. */
  conteudo_revisado?: { genericas: number[]; reescritas: number[]; em: string } | null;
  /** Frente AG: pergunta pendente de um ajuste (a resposta "sim" retoma o pedido). */
  duvida_do_ajuste?: DuvidaGuardada | null;
  /** 05/11/2026: os GIFs feitos a partir das lâminas (peças a mais; a lâmina não muda). */
  gifs?: GifDaLamina[];
  /** 14/11/2026: ajuste, conferência e correção pedidos pela tela em segundo plano (segundo-plano.ts), um por lâmina. */
  em_segundo_plano?: PedidosDoTrabalho | null;
};

type Reabertura = {
  em: string;
  por: string;
  motivo: string | null;
  rodada_anterior: number;
  file_ids: string[];
  entrega_status: string | null;
  versoes: { ordem: number; versao: number }[];
};

type EntregaAnuncio = {
  file_ids: string[];
  arquivos: { ordem: number; versao: number; file_id: string; storage_path: string | null; formato: string; largura: number | null; altura: number | null }[];
  project_id: string | null;
  entregue_em: string;
};

type CampanhaDaLamina = {
  id: string;
  nome: string;
  conceito: string | null;
  identidade: { tema_visual?: string; paleta_apoio?: { nome?: string; hex?: string }[]; tipografia?: string; elementos?: string; tom?: string; selo?: { texto?: string; descricao?: string } } | null;
  referencias_ids: string[] | null;
  selo_path: string | null;
  /** Frente SEL (30/09): a versão escolhida do selo (mesa_campanha_selos); ausente antes do SQL. */
  selo_id?: string | null;
  /**
   * Colunas de 25/09 (docs/mesa/migrations/20260925120000_mesa_campanhas_completas.sql):
   * ausentes antes do SQL, por isso o select("*") e tudo opcional.
   */
  briefing?: Record<string, unknown> | null;
  imagens?: unknown;
  plano_imagens?: Record<string, unknown> | null;
};

/**
 * Selo da campanha na lâmina (dono, 02/10: "nada colado por cima; o que é da
 * campanha o gerador trabalha na arte"). O selo vai ANEXADO ao gerador, que o
 * desenha junto com a arte, grande e fiel (seloNaComposicao). A versão guarda
 * qual selo foi (caminho e selo_id), o número da imagem, a área reservada
 * (só onde a máscara limita o desenho) e `aplicado`: true quando o gerador
 * recebeu a imagem do selo; false quando o selo foi composto pelo texto (o
 * modelo não recebeu a imagem) ou o arquivo não abriu.
 */
type SeloDaCampanhaNaLamina = {
  caminho: string;
  selo_id: string | null;
  modo: "gerador";
  indice: number | null;
  caixa: CaixaDoSelo | null;
  aplicado: boolean;
};

/** O selo gravado numa versão (qualquer modo, inclusive o antigo, colado pelo código). */
function seloGravado(v: unknown): { caminho: string; selo_id: string | null; aplicado: boolean } | null {
  const s = v && typeof v === "object" ? (v as Record<string, unknown>).selo_da_campanha : null;
  if (!s || typeof s !== "object") return null;
  const o = s as Record<string, unknown>;
  if (typeof o.caminho !== "string" || !o.caminho) return null;
  return { caminho: o.caminho, selo_id: typeof o.selo_id === "string" ? o.selo_id : null, aplicado: o.aplicado === true };
}

/** O selo que está de fato na arte da versão (para o ajuste anexar o mesmo selo ao gerador). */
function seloDaVersao(v: unknown): { caminho: string; selo_id: string | null } | null {
  const s = seloGravado(v);
  return s && s.aplicado ? { caminho: s.caminho, selo_id: s.selo_id } : null;
}

/** 02/10: a vitrine de logos de uma lâmina (área no quadro final, as logos e a proporção do quadro). */
type VitrineNaLamina = { area: Area; logos: LogoDaVitrine[]; proporcao: number; aplicado?: boolean; coladas?: number; tipo?: "marca_real" | "pessoa_real" | "pagina_real" | "pagina_real_celular" };

/** Lê a vitrine gravada numa versão (para o ajuste colar de novo as mesmas logos, na mesma grade). */
function vitrineDaVersao(v: unknown): VitrineNaLamina | null {
  const s = v && typeof v === "object" ? (v as Record<string, unknown>).vitrine_de_logos : null;
  if (!s || typeof s !== "object") return null;
  const o = s as VitrineNaLamina;
  if (o.aplicado !== true || !o.area || !Array.isArray(o.logos) || !o.logos.length) return null;
  return { area: o.area, logos: o.logos, proporcao: Number(o.proporcao) > 0 ? Number(o.proporcao) : 0.8, ...(o.tipo === "marca_real" || o.tipo === "pessoa_real" || o.tipo === "pagina_real" || o.tipo === "pagina_real_celular" ? { tipo: o.tipo } : {}) };
}

/**
 * Cola as logos dos parceiros na grade da área (02/10), pelo código (modulos/vitrine-na-arte.ts): cada logo
 * inteira, sem ser redesenhada. Só logos da pasta deste cliente; a que não abre fica de fora, com o nome.
 */
async function colarVitrineNaArte(png: Uint8Array, v: VitrineNaLamina, clientId: string): Promise<{ png: Uint8Array; coladas: number; falharam: string[] }> {
  const daPasta = (l: LogoDaVitrine) => !!l && typeof l.caminho === "string" && l.caminho.indexOf(`${clientId}/`) === 0 && l.caminho.indexOf("..") < 0;
  // 17/10: a foto da pessoa pública preenche o quadro inteiro (recorte de capa), sem cartão branco.
  return await colarLogosNaGrade(
    png,
    // O print começa do topo da página (o recorte corta embaixo, não o cabeçalho do site).
    { ...v, modo: v.tipo === "pessoa_real" || v.tipo === "pagina_real" || v.tipo === "pagina_real_celular" ? "foto" : "logo", ancora: v.tipo === "pessoa_real" ? "rosto" : "topo" },
    async (l) => {
      if (!daPasta(l)) throw new Error("logo_fora_da_pasta_do_cliente");
      return (await anexoLeve("mesa", l.caminho, "logo-da-vitrine", true)).bytes;
    },
    (l, e) => registrarFalha("estudio-arte: logo da vitrine não colada", e, { caminho: l.caminho }),
  );
}

async function lerCampanha(clientId: string, id: unknown): Promise<CampanhaDaLamina | null> {
  const cid = typeof id === "string" ? id : "";
  if (!UUID.test(cid)) return null;
  // select("*"): traz briefing, imagens e plano_imagens quando o SQL de 25/09 já rodou, sem quebrar antes dele.
  const { data } = await servico()
    .from("mesa_campanhas")
    .select("*")
    .eq("id", cid)
    .eq("client_id", clientId)
    .maybeSingle();
  return (data as CampanhaDaLamina | null) ?? null;
}

/** Briefing da campanha lido com cuidado (JSON do banco): produto em foco, oferta e mensagem central. */
function briefingDaCampanha(c: Pick<CampanhaDaLamina, "briefing">): { produtos: { nome: string; por_que: string }[]; oferta: string; mensagem_central: string } {
  const b = (c.briefing && typeof c.briefing === "object" ? c.briefing : {}) as Record<string, unknown>;
  const produtos = (Array.isArray(b.produtos) ? b.produtos : [])
    .map((p) => {
      const x = (p && typeof p === "object" ? p : { nome: p }) as Record<string, unknown>;
      return { nome: texto(x.nome, 120), por_que: texto(x.por_que, 300) };
    })
    .filter((p) => p.nome)
    .slice(0, 5);
  return { produtos, oferta: texto(b.oferta, 600), mensagem_central: texto(b.mensagem_central, 400) };
}

/** Imagens escolhidas para a campanha (id do acervo, papel e nota da equipe), até 12. */
function imagensDaCampanha(c: Pick<CampanhaDaLamina, "imagens">): { imagem_id: string; papel: string; nota: string }[] {
  const saida: { imagem_id: string; papel: string; nota: string }[] = [];
  for (const x of Array.isArray(c.imagens) ? c.imagens : []) {
    const o = (x && typeof x === "object" ? x : { imagem_id: x }) as Record<string, unknown>;
    const id = String(o.imagem_id ?? o.id ?? "").trim().toLowerCase();
    if (!UUID.test(id) || saida.some((s) => s.imagem_id === id)) continue;
    const papel = o.papel === "heroi" || o.papel === "ambiente" ? String(o.papel) : "apoio";
    saida.push({ imagem_id: id, papel, nota: texto(o.nota, 400) });
    if (saida.length >= 12) break;
  }
  return saida;
}

const ROTULO_DO_PAPEL_NA_CAMPANHA: Record<string, string> = { heroi: "produto herói", apoio: "apoio", ambiente: "ambiente" };

/** Bloco do prompt da lâmina com a identidade do tema da campanha (dentro da marca) e o que ela vende. */
function blocoDaCampanha(c: CampanhaDaLamina): string {
  const i = c.identidade ?? {};
  const apoio = (i.paleta_apoio ?? []).filter((p) => p.hex).map((p) => `${p.nome || "apoio"} ${p.hex}`).join(", ");
  const b = briefingDaCampanha(c);
  return [
    `CAMPANHA "${c.nome}" (identidade do tema, sempre dentro da marca)`,
    i.tema_visual ? `- Tema visual: ${i.tema_visual}` : "",
    apoio ? `- Cores de apoio da campanha (só como acento, a paleta da marca continua dominante): ${apoio}` : "",
    i.tipografia ? `- Título da campanha: ${i.tipografia}` : "",
    i.elementos ? `- Elementos gráficos: ${i.elementos}` : "",
    b.produtos.length
      ? `- Produto em foco (o que a imagem mostra quando a lâmina fala dele): ${b.produtos.map((p) => (p.por_que ? `${p.nome} (${p.por_que})` : p.nome)).join("; ")}`
      : "",
    b.oferta ? `- Oferta da campanha (contexto; na arte vai só o texto exato da lâmina): ${b.oferta}` : "",
    b.mensagem_central ? `- Mensagem central (o clima e a imagem reforçam esta ideia): ${b.mensagem_central}` : "",
    // 22/10/2026: o padrão visual da campanha (a referência lida uma vez) vale para toda peça.
    blocoDoPadrao(normalizarPadrao(c.briefing && typeof c.briefing === "object" ? (c.briefing as Record<string, unknown>).padrao : null)),
    // 22/10/2026: o tom da campanha (comercial direto por padrão): a peça vende, com oferta e CTA de ação.
    `- ${linhaDoTomParaAPeca(tomDaCampanha(c.briefing && typeof c.briefing === "object" ? (c.briefing as Record<string, unknown>).tom_da_campanha : null))}`,
  ].filter(Boolean).join("\n");
}

/**
 * Peças do plano de imagens da campanha para ESTE conteúdo (tema_id do item
 * da proposta) e as fotos delas no acervo do cliente (ativas e publicáveis).
 */
async function planoDaCampanhaNoItem(clientId: string, c: CampanhaDaLamina | null, temaId: unknown) {
  const tema = typeof temaId === "string" ? temaId.trim() : "";
  const pecas = c && tema ? pecasDoPlanoGravado(c.plano_imagens).filter((p) => p.tema_id === tema) : [];
  const ids = [...new Set([...pecas.map((p) => p.imagem_id), ...(c ? imagensDaCampanha(c).map((i) => i.imagem_id) : [])])].slice(0, 30);
  const { data } = ids.length
    ? await servico().from("cliente_imagens").select(`${CAMPOS_ACERVO}, ativa`).eq("client_id", clientId).eq("ativa", true).in("id", ids)
    : { data: [] };
  const fotos = new Map(((data as ImagemAcervo[] | null) ?? []).filter((f) => !fotoNaoPublicavel(f)).map((f) => [f.id, f]));
  return { tema, pecas: pecas.filter((p) => fotos.has(p.imagem_id)), fotos };
}

/** Conferencia ainda nao feita: gerar_card e ajustar_card gravam so isto. */
type VerificacaoPendente = { pendente: true };

type Verificacao = {
  pendente?: false;
  texto_lido: string | null;
  ortografia_ok: boolean | null;
  faltando?: string[];
  sobrando?: string[];
  descricao_visual?: string | null;
  logo_presente?: boolean | null;
  logo_ok?: boolean | null;
  /** Se a leitura foi feita sobre o recorte 4:5 central (senao, sobre a tela inteira ignorando as faixas). */
  leitura_no_recorte?: boolean;
  identidade: NotaJev | null;
  /** Só no criativo de anúncio: risco de política da Meta (0 viola, 4 sem risco aparente). */
  politica?: NotaJev | null;
  /** Só no criativo de anúncio: clareza da oferta (0 confusa, 4 imediata). */
  clareza?: NotaJev | null;
  /**
   * Só no criativo de anúncio, como AVISO (a autocorreção não lê; sem laço):
   * a IMAGEM é genérica (Noul do Jev, probabilidade de sim) e quanto ela
   * cumpre o tom pedido pela Mesa Ads (direcao.tom: sobrio, direto, agressivo).
   */
  generico?: { probabilidade: number | null; generico: boolean | null } | { erro: string } | null;
  tom?: (NotaJev & { tom: string }) | { erro: string; tom: string } | null;
  erro?: string;
  conferido_em?: string;
  uso_ids?: string[];
  custo_usd?: number;
  /** Decisão da autocorreção sobre esta conferência (autocorrecao.ts). */
  autocorrecao?: DecisaoDeAutocorrecao;
  /** 22/10/2026: elementos da referência sem o texto do mapa e textos da referência na arte (inventario-da-referencia.ts). */
  elementos_vazios?: ElementoVazio[];
  textos_copiados?: TextoCopiado[];
  /**
   * Frente AG (28/09), só AVISO (a autocorreção não lê; sem laço): no carrossel,
   * se o indicador de arrastar (capa e meio) ou os ícones (última) vieram (Noul do Jev).
   */
  navegacao?: { esperado: NavegacaoDaLamina; probabilidade: number | null; veio: boolean | null; aviso: string | null } | { esperado: NavegacaoDaLamina; erro: string } | null;
  /**
   * 23/10 (qualidade, fase 2), só AVISO (a autocorreção não lê; sem laço): texto difícil de ler no celular,
   * rosto ou mão deformados e logo deformada, pelo Noul do Jev sobre a descrição do leitor (qualidade-da-lamina.ts).
   */
  acabamento?: AcabamentoDaConferencia | { erro: string } | null;
};

/** Marca da versão que nasceu da autocorreção (corrigir_card). */
type MarcaDeAutocorrecao = { rodada: number; motivos: string[]; pedido_da_equipe?: boolean; areas?: Area[]; conversa?: boolean };

type NotaJev = { nota: number | null; escala_max: number; nivel: string | null; confianca: number | null } | { erro: string };

type VersaoCard = {
  ordem: number;
  versao: number;
  storage_path: string;
  origem: "gerar" | "ajuste";
  instrucao?: string | null;
  referencias?: string[];
  verificacao: Verificacao | VerificacaoPendente;
  /** Só nas versões feitas por corrigir_card. */
  autocorrecao?: MarcaDeAutocorrecao | null;
  custo_usd: number;
  uso_ids: string[];
  criado_em: string;
  criado_por: string;
  /** Profile: nova versão composta pela equipe, sem geração de imagem. */
  modo?: string;
  template_profile?: TemplateProfile;
  pedido_id?: string;
  template_hash?: string;
};

type Trabalho = {
  id: string;
  client_id: string;
  task_id: string | null;
  /** 19/10: 'mesa' (padrão) ou 'laboratorio' (Estúdio livre: fora da Mesa, guardado no Workspace global). */
  origem?: string | null;
  /** 'social' (padrão: post e carrossel da agenda) ou 'ads' (criativos da Mesa Ads). */
  tipo?: string | null;
  status: string;
  direcao: Direcao;
  modelo_imagem_id: string | null;
  qualidade: string | null;
  cards: VersaoCard[];
  legenda: string | null;
  hashtags?: string[] | null;
  file_ids: string[];
  custo_usd: number;
  /** Sobe a cada reprovação do cliente: a nova entrega vira arquivo novo. */
  entrega_rodada?: number | null;
  /** Estado da aprovação (docs/mesa-do-cliente/SPEC.md): agendado também trava a edição até reabrir. */
  entrega_status?: string | null;
  entrega_aviso?: string | null;
  /** Frente EA: post da Agenda da peça, data proposta/confirmada e histórico (SQL EA-01). */
  post_id?: string | null;
  publicar_em?: string | null;
  publicar_em_confirmado_em?: string | null;
  publicar_ao_aprovar?: boolean | null;
  agendado_para?: string | null;
  agenda_sincronizada_em?: string | null;
  agenda_historico?: unknown;
  /** Frente EA: pedidos de ajuste do cliente (gatilho do banco), marcados atendidos na reentrega. */
  ajustes_do_cliente?: unknown;
  atualizado_em: string;
};

async function lerTrabalho(id: string): Promise<Trabalho> {
  if (!UUID.test(id)) throw new ErroEstudio(400, "trabalho_invalido", "Trabalho inválido.");
  const { data, error } = await servico().from("estudio_trabalhos").select("*").eq("id", id).maybeSingle();
  if (error) throw new ErroEstudio(503, "trabalho_indisponivel", "Não foi possível ler o trabalho do estúdio.");
  if (!data) throw new ErroEstudio(404, "trabalho_inexistente", "Trabalho do estúdio não encontrado.");
  const t = data as Trabalho;
  t.cards = Array.isArray(t.cards) ? t.cards : [];
  t.direcao = (t.direcao && Array.isArray((t.direcao as Direcao).cards)) ? t.direcao : { conceito: "", carrossel_infinito: false, cards: [] };
  return t;
}

async function trabalhoComAcesso(ch: Chamador, id: string): Promise<Trabalho> {
  const t = await lerTrabalho(id);
  await garantirAcesso(ch, t.client_id);
  return t;
}

/**
 * Grava no trabalho com trava otimista por atualizado_em (o gatilho do banco
 * renova a coluna em todo update). Duas laminas geradas ao mesmo tempo nao
 * apagam a versao uma da outra: quem perde a corrida rele e tenta de novo.
 */
async function mutarTrabalho(id: string, mudar: (t: Trabalho) => Record<string, unknown>): Promise<Trabalho> {
  for (let tentativa = 0; tentativa < 6; tentativa++) {
    const atual = await lerTrabalho(id);
    const patch = mudar(atual);
    const { data, error } = await servico()
      .from("estudio_trabalhos")
      .update(patch)
      .eq("id", id)
      .eq("atualizado_em", atual.atualizado_em)
      .select("*")
      .maybeSingle();
    if (error) throw new ErroEstudio(503, "gravacao_falhou", "Não foi possível gravar o trabalho do estúdio.");
    if (data) return data as Trabalho;
  }
  throw new ErroEstudio(409, "conflito_de_gravacao", "O trabalho mudou várias vezes ao mesmo tempo. Tente de novo.");
}

function versaoAtual(t: Trabalho, ordem: number): VersaoCard | null {
  const versoes = t.cards.filter((c) => c.ordem === ordem);
  if (!versoes.length) return null;
  return versoes.reduce((a, b) => (b.versao > a.versao ? b : a));
}

/**
 * Frente T2: a capa deste trabalho está na fila para gerar (ainda sem versão)?
 * A lâmina 2+ pedida junto espera por ela (âncora tipográfica). Sem a tabela
 * da fila ou com erro: false (segue como antes).
 */
async function capaNaFila(t: Trabalho): Promise<boolean> {
  try {
    const { data, error } = await servico()
      .from("estudio_fila")
      .select("id")
      .eq("trabalho_id", t.id)
      .eq("client_id", t.client_id)
      .eq("ordem", 1)
      .in("status", ["fila", "rodando"])
      .in("etapa", ["fundo", "gerar"])
      .limit(1);
    if (error) registrarFalha("estudio-arte: fila da capa não lida", error, { trabalho_id: t.id });
    return !error && Array.isArray(data) && data.length > 0;
  } catch (e) {
    registrarFalha("estudio-arte: fila da capa não lida", e, { trabalho_id: t.id });
    return false;
  }
}

function cardDaDirecao(t: Trabalho, ordem: number): CardDirecao {
  const card = t.direcao.cards.find((c) => c.ordem === ordem);
  if (!card) throw new ErroEstudio(404, "card_inexistente", `A direção não tem o card ${ordem}.`);
  return comLayout(card, t.direcao.cards.length);
}

/**
 * Direção antiga (de antes do layout por lâmina) não tinha layout: o gerador
 * usava o prompt_imagem gravado na época, sem paleta, regras nem estilo da
 * marca, e cada "refazer" mandava o mesmo pedido (dono, 23/09: "as 4 versões
 * só mudam a fonte e não têm nada a ver com a identidade"). Agora a lâmina sem
 * layout ganha na hora o layout padrão da função dela, com a cena do roteiro,
 * e passa pelo prompt da marca como as outras.
 */
function comLayout(card: CardDirecao, total: number): CardDirecao {
  if (card.layout) return card;
  const padrao = layoutPadrao(card.funcao, card.ordem, total);
  const cena = texto(card.ilustracao || card.composicao, 500);
  return {
    ...card,
    layout: { ...padrao, imagem: cena || padrao.imagem },
    blocos: card.blocos?.length ? card.blocos : blocosDoTexto(card.texto_exato, card.funcao),
  };
}

const totalCards = (t: Trabalho) => t.direcao.cards.length;

/**
 * Refazer não pode devolver a mesma arte (dono, 24/09): o pedido era idêntico
 * a cada vez. Da segunda versão em diante, o prompt pede outra composição e
 * gira uma direção concreta por versão. Com foto real ou fundo contínuo a
 * cena fica; muda a composição do texto.
 */
// Pedido do dono em 25/09 ("mais técnica, variar os prompts, sem perder a
// essência"): as técnicas da base de conhecimento entram na roda de variações.
const VARIACOES_DE_CENA = [
  "enquadramento mais aberto, mostrando mais do ambiente, com o assunto menor e deslocado para um lado",
  "plano mais fechado e próximo do assunto, com detalhe e textura em primeiro plano",
  "câmera em outro ângulo (mais baixa ou mais alta) e o assunto do lado oposto ao da versão anterior",
  "outra pose e outro gesto da pessoa (ou outra posição do objeto), com o olhar ou a ação apontando para o texto",
  "outra hora do dia e outra luz no mesmo cenário, mantendo a paleta da marca",
  "escala dramática: o assunto grande, sangrando pela borda, e muito espaço calmo do outro lado para o texto",
  "cor seletiva: a cena mais neutra e só o elemento principal (ou um bloco atrás dele) na cor de destaque da marca",
  // 04/12/2026: sem painel por padrão (caixa só a pedido): a mesma vaga na roda vira respiro com contraste por cor e peso.
  "um terço da lâmina como respiro limpo da cena, com o texto ali em contraste pela cor e pelo peso das letras e o assunto fora dele",
  "silhueta do assunto sobre cor chapada da paleta, com sombra de contato suave, sem caixa em volta",
];
const VARIACOES_DE_TEXTO = [
  "texto em outra posição da lâmina (se estava embaixo, vai para cima ou para a lateral)",
  "hierarquia diferente: a palavra-chave bem maior e o resto menor, em outra disposição de linhas",
  "outro arranjo do bloco de texto (alinhamento, largura e quebra de linhas diferentes)",
  "tipografia como imagem: a headline em escala máxima ocupando a largura útil, o apoio pequeno e colado",
];
/**
 * `ordem` gira o ponto de partida por lâmina: duas lâminas refeitas ao mesmo
 * tempo não caem na mesma variação. `serie`: da lâmina 2 em diante a variação
 * fica dentro do sistema visual da capa.
 */
export function blocoDeVariacao(versoesAntes: number, cenaFixa: boolean, replicar = false, ordem = 1, serie = false): string {
  if (versoesAntes < 1) return "";
  const i = versoesAntes - 1 + Math.max(0, ordem - 1);
  // Replicando a referência escolhida, refazer não pode fugir dela: a estrutura fica e muda só o acabamento.
  if (replicar) {
    return [
      `NOVA VERSÃO (${versoesAntes + 1}ª) DESTA LÂMINA: continue seguindo a referência escolhida de perto, com a mesma estrutura de layout.`,
      "Mude só detalhes de execução: o recorte e a posição do assunto dentro do mesmo espaço da referência, a textura e a luz.",
      "Continuam iguais: o texto exato, a mensagem, a marca (cores, fontes, logo) e a pessoa ou o produto da foto do cliente.",
    ].join(" ");
  }
  return [
    `NOVA VERSÃO (${versoesAntes + 1}ª) DESTA LÂMINA: a equipe pediu para refazer, então NÃO repita a composição da versão anterior.`,
    cenaFixa
      ? `A cena de fundo fica; mude a composição gráfica: ${VARIACOES_DE_TEXTO[i % VARIACOES_DE_TEXTO.length]}.`
      : `Mude de verdade a composição: ${VARIACOES_DE_CENA[i % VARIACOES_DE_CENA.length]}; e ${VARIACOES_DE_TEXTO[i % VARIACOES_DE_TEXTO.length]}.`,
    serie ? "A mudança fica dentro do sistema visual da capa (mesmo grid, linhas, formas, tipografia e paleta): muda a composição, não o estilo." : "",
    "Continuam iguais: o texto exato, a mensagem, a marca (cores, fontes, logo) e a qualidade.",
  ].filter(Boolean).join(" ");
}
/**
 * Trabalho da Mesa Ads: criativo de anúncio. Um card é a peça única (1:1, 4:5
 * ou 9:16); vários cards são um carrossel de anúncio (feed 4:5).
 */
const ehAds = (t: Pick<Trabalho, "tipo">) => t.tipo === "ads";
// Logo na capa e no final (a peça única do anúncio é as duas coisas).
const levaLogo = (t: Trabalho, ordem: number) => ordem === 1 || ordem === totalCards(t);

type QuadroDoCard = {
  /** Formato do criativo (só no trabalho de anúncio). */
  formato: FormatoCriativo | null;
  /** Formato do post orgânico (só no trabalho social; 4:5 quando o trabalho não escolheu). */
  post: FormatoDoPost | null;
  largura: number;
  altura: number;
  /** Tamanho pedido ao gerador, "LxA". */
  tamanho: string;
  /** Quadro final publicado. */
  final: { largura: number; altura: number };
  proporcao: string;
  /** Tamanho diferente de 4:5: sem a reserva em 2:3 do motor (o recorte cortaria texto). */
  fixo: boolean;
};

const PROPORCAO_DO_FORMATO: Record<FormatoCriativo, string> = { feed_4x5: "4:5", quadrado_1x1: "1:1", stories_9x16: "9:16" };

/**
 * Tamanho da lâmina: o post (social) é sempre 4:5 (1088 x 1360, final
 * 1080 x 1350), como sempre foi; o criativo de anúncio segue o formato do card
 * (feed 4:5 quando o card não traz formato).
 */
function quadroDoCard(t: Pick<Trabalho, "tipo"> & { direcao?: Pick<Direcao, "formato"> | null }, card: Pick<CardDirecao, "formato">): QuadroDoCard {
  if (!ehAds(t)) {
    // Post orgânico: o formato do conjunto (pedido do dono em 25/09); sem ele, 4:5 como sempre.
    const post = formatoDoPost(t.direcao?.formato);
    if (post !== "feed_4x5") {
      const q = QUADRO_DO_POST[post];
      return {
        formato: null,
        post,
        largura: q.gerador.largura,
        altura: q.gerador.altura,
        tamanho: `${q.gerador.largura}x${q.gerador.altura}`,
        final: q.final,
        proporcao: q.proporcao,
        fixo: true,
      };
    }
    return {
      formato: null,
      post,
      largura: LARGURA_LAMINA,
      altura: ALTURA_LAMINA,
      tamanho: TAMANHO_GERADOR,
      final: { largura: LARGURA_FINAL, altura: ALTURA_FINAL },
      proporcao: "4:5",
      fixo: false,
    };
  }
  const formato: FormatoCriativo = FORMATOS_CRIATIVO.includes(card.formato as FormatoCriativo) ? card.formato as FormatoCriativo : "feed_4x5";
  const g = TAMANHO_DO_FORMATO[formato];
  const tamanho = `${g.largura}x${g.altura}`;
  return {
    formato,
    post: null,
    largura: g.largura,
    altura: g.altura,
    tamanho,
    final: QUADRO_FINAL[formato],
    proporcao: PROPORCAO_DO_FORMATO[formato],
    fixo: tamanho !== TAMANHO_GERADOR,
  };
}

/**
 * Status do trabalho depois de gravar versões. 14/11/2026: "gerando" só enquanto outra lâmina do trabalho ainda
 * gera na fila; sem isso, o trabalho com lâmina faltando volta para "dirigido" (a tela mostra "5 de 7 com arte")
 * em vez de ficar "gerando" para sempre.
 */
function statusDepoisDeGerar(t: Trabalho, novas: VersaoCard[], geracaoAtiva = false): string {
  const todas = [...t.cards, ...novas];
  return statusDoTrabalhoEmProducao({
    ordensDaDirecao: t.direcao.cards.map((c) => c.ordem),
    ordensComArte: todas.map((v) => v.ordem),
    geracaoAtiva,
  });
}

/** Outra lâmina deste trabalho ainda vai gerar (fila ou rodando, no fundo ou no gerar)? Sem a tabela ou com erro: não. */
async function outraLaminaGerando(trabalhoId: string, ordem: number): Promise<boolean> {
  try {
    const { data, error } = await servico()
      .from("estudio_fila")
      .select("id")
      .eq("trabalho_id", trabalhoId)
      .neq("ordem", ordem)
      .in("status", ["fila", "rodando"])
      .in("etapa", ["fundo", "gerar"])
      .limit(1);
    return !error && Array.isArray(data) && data.length > 0;
  } catch (e) {
    registrarFalha("estudio-arte: fila do trabalho não lida", e, { trabalho_id: trabalhoId });
    return false;
  }
}

// ------------------------------------------------------ contexto do cliente

type Kit = {
  paleta: unknown;
  logo_file_id: string | null;
  /** Logo escolhida de qualquer pasta (copiada para o bucket mesa); tem prioridade sobre logo_file_id. */
  logo_path?: string | null;
  logo_alt_path?: string | null;
  /** Versão alternativa da logo (clara ou escura) em Arquivos; o código usa a que contrasta. */
  logo_alt_file_id?: string | null;
  estilo: string | null;
  regras: string | null;
} | null;

/**
 * Marca do trabalho (_shared/marca.ts): pelo projeto do item, pela
 * direcao.marca_id (Estúdio Ads) ou pelo marca_id da tela. Sem alvo, ou
 * cliente sem marca cadastrada: null, e tudo segue como antes.
 */
function marcaDe(clientId: string, alvo?: AlvoDaMarca): Promise<MarcaDoCliente | null> {
  return alvo === undefined ? Promise.resolve(null) : resolverMarca(servico(), clientId, alvo);
}

/** 19/10: trabalho do Estúdio livre sem cliente (arte_rapida.sem_marca): nenhuma marca entra, nem na geração. */
function alvoSemMarca(alvo?: AlvoDaMarca): boolean {
  const d = alvo && (alvo as { direcao?: unknown }).direcao;
  const rapida = d && typeof d === "object" ? (d as { arte_rapida?: { sem_marca?: boolean } }).arte_rapida : null;
  return !!(rapida && rapida.sem_marca === true);
}

async function lerKit(clientId: string, alvo?: AlvoDaMarca): Promise<Kit> {
  if (alvoSemMarca(alvo)) return null;
  const [{ data }, marca] = await Promise.all([
    servico()
      .from("cliente_kit_marca")
      .select("paleta, logo_file_id, logo_path, logo_alt_path, logo_alt_file_id, estilo, regras")
      .eq("client_id", clientId)
      .maybeSingle(),
    marcaDe(clientId, alvo),
  ]);
  return kitComMarca((data as Kit) ?? null, marca);
}

type Fonte = { id: string; nome: string; papel: string; amostra_path: string | null };

async function lerFontes(clientId: string, alvo?: AlvoDaMarca): Promise<Fonte[]> {
  // 20/10: a arte livre usa o par escolhido da biblioteca da agência (gravado no trabalho), nunca o kit do cliente.
  if (alvoSemMarca(alvo)) {
    const id = alvo && (alvo as { id?: unknown }).id;
    if (typeof id !== "string" || !UUID.test(id)) return [];
    const { data } = await servico().from("estudio_livre_trabalhos").select("fontes").eq("trabalho_id", id).maybeSingle();
    return fontesGravadasDoLivre((data as { fontes?: unknown } | null)?.fontes);
  }
  const marca = await marcaDe(clientId, alvo);
  const { data } = await servico()
    .from("cliente_fontes")
    .select(colunasComMarca("id, nome, papel, amostra_path", marca))
    .eq("client_id", clientId)
    .order("criado_em", { ascending: true });
  return fontesDaMarca(((data as unknown) as (Fonte & { marca_id?: string | null })[] | null) ?? [], marca);
}

/**
 * 20/10 (dono: "ele é avulso, tem que ser mais inteligente e não dar esse erro"): arte livre sem fonte gravada
 * ganha um par da biblioteca da agência, escolhido pelo pedido (modulos/fontes-do-livre.ts), e o par fica
 * gravado no trabalho para a série inteira. Biblioteca vazia: vazio (a geração avisa como antes).
 */
async function escolherFontesDoLivre(t: Trabalho, criadoPor: string): Promise<Fonte[]> {
  const db = servico();
  const { data } = await db
    .from("fontes_biblioteca")
    .select("id, familia, categoria, personalidade, usos, nichos, pareamentos, amostra_path")
    .eq("ativa", true)
    .eq("suporta_portugues", true)
    .limit(400);
  const rapida = arteRapidaDa(t.direcao);
  const pedido = [rapida ? rapida.pedido : "", t.direcao.conceito, t.direcao.fio_visual].filter(Boolean).join(" / ");
  const candidatos = paresParaOPedido(paresDaBiblioteca((data as FonteDaBiblioteca[] | null) ?? []), pedido);
  if (!candidatos.length) return [];
  let par = candidatos[0];
  if (candidatos.length > 1) {
    try {
      const res = await jevPerguntar({
        state: { arte: { pedido: texto(pedido, 3000) } },
        questions: { par: { type: "choice", instructions: PERGUNTA_DAS_FONTES_DO_LIVRE, criteria: criteriosDosPares(candidatos) } as unknown as PerguntaJev },
      });
      await cobrarJev(res, { clientId: t.client_id, tarefa: "estudio", referencia: { tipo: "estudio_trabalho", id: t.id }, criadoPor }).catch(() => null);
      const i = Number(String(res.answers.par?.choice ?? "").replace("par_", ""));
      if (Number.isInteger(i) && candidatos[i]) par = candidatos[i];
    } catch (e) {
      registrarFalha("estudio-arte: jev das fontes do livre falhou (segue o par mais ligado ao pedido)", e, { trabalho_id: t.id });
    }
  }
  const fontes = fontesDoPar(par);
  const { error } = await db.from("estudio_livre_trabalhos").update({ fontes }).eq("trabalho_id", t.id);
  if (error) registrarFalha("estudio-arte: fontes do livre não gravadas", error, { trabalho_id: t.id });
  return fontes;
}

// Frente T2: as amostras da tipografia (título e texto, com papel nomeado) saem de
// anexosDaTipografia (tipografia-do-cliente.ts), só do kit da marca do trabalho.

/**
 * Logo oficial: a escolhida de qualquer pasta (kit.logo_path, no bucket mesa,
 * sempre sob a pasta do cliente) e, sem ela, o arquivo do kit.
 */
async function baixarLogo(clientId: string, kit: Kit, alternativa = false): Promise<ImagemEntrada | null> {
  const bruta = await baixarLogoBruta(clientId, kit, alternativa);
  if (!bruta) return null;
  // Anti-bug AB2: logo sem cópia e acima do teto não abre aqui (estourava a CPU); vai como veio, como já ia a de 7.800 px.
  if (!abreAqui(dimensoesDoCabecalho(bruta.bytes), MAX_PIXELS_REDUCAO_NA_FUNCAO)) return bruta;
  // Sem o fundo falso (xadrez de transparência, branco ou creme): o gerador copiava como uma caixa.
  // Aparada (26/09): sem a margem vazia em volta, a logo anexada é a logo inteira e o gerador não a faz minúscula.
  try {
    const limpa = await logoLimpa(bruta.bytes, { aparar: true });
    return limpa === bruta.bytes ? bruta : { bytes: limpa, mime: "image/png", nome: alternativa ? "logo-alternativa.png" : "logo-oficial.png" };
  } catch (e) {
    registrarFalha("estudio-arte: logo não limpa (vai a original)", e, { client_id: clientId });
    return bruta;
  }
}

/**
 * Logo reduzida (até 1024 px, sem cortar): arquivo de logo de 7.800 px levava
 * mais de 1 s de CPU só para abrir. Desde 26/09 sem a transformação do
 * Storage (cota estourada): a cópia média em PNG gravada pelo painel ou o
 * original reduzido aqui (imagem-reduzida.ts); grande demais para abrir, o
 * original, como antes.
 *
 * Anti-bug AB2 (26/09): sem a cópia em PNG e com o original caro de abrir
 * aqui, a cópia é pedida à copias-leves (grava PNG quando a logo tem
 * transparência, como o painel) e a cópia é reduzida, aceita em PNG ou, na
 * logo sem transparência, em JPEG. Sem cópia possível, o original vai como
 * veio e baixarLogo e logosDoKit não o abrem acima do teto.
 */
async function baixarLogoReduzida(bucket: string, caminho: string, nome: string): Promise<ImagemEntrada> {
  const r = await comCopiaLeve(
    bucket,
    caminho,
    async () => await reduzidaSemTransformacao(servico(), bucket, caminho, 1024, 1024, { copiaSoEmPng: true, maxBytes: MAX_BYTES_IMAGEM }),
    async () => await reduzidaSemTransformacao(servico(), bucket, caminho, 1024, 1024, { maxBytes: MAX_BYTES_IMAGEM }),
  );
  if (r) return { bytes: r.bytes, mime: r.mime, nome: `${nomeSeguro(nome)}.${extensaoDe(r.mime)}` };
  return await baixarImagem(bucket, caminho, nome);
}

/** Onde mora o arquivo da logo do kit (bucket e caminho): a escolhida de qualquer pasta (bucket mesa) ou o arquivo do kit. */
async function ondeEstaALogo(clientId: string, kit: Kit, alternativa = false): Promise<{ bucket: string; caminho: string } | null> {
  const caminhoNoMesa = alternativa ? kit?.logo_alt_path : kit?.logo_path;
  const arquivo = alternativa ? kit?.logo_alt_file_id : kit?.logo_file_id;
  if (caminhoNoMesa && caminhoNoMesa.startsWith(`${clientId}/`) && caminhoNoMesa.indexOf("..") < 0) return { bucket: "mesa", caminho: caminhoNoMesa };
  if (!arquivo) return null;
  const { data } = await servico()
    .from("files")
    .select("id, client_id, file_name, file_url, storage_bucket, storage_path")
    .eq("id", arquivo)
    .maybeSingle();
  const f = data as { client_id: string; file_name: string; file_url: string; storage_bucket: string | null; storage_path: string | null } | null;
  if (!f || f.client_id !== clientId) return null;
  let bucket = f.storage_bucket;
  let caminho = f.storage_path;
  if (!caminho && f.file_url?.startsWith("files://")) {
    bucket = "files";
    caminho = f.file_url.slice("files://".length);
  }
  return bucket && caminho ? { bucket, caminho } : null;
}

async function baixarLogoBruta(clientId: string, kit: Kit, alternativa = false): Promise<ImagemEntrada | null> {
  const nome = alternativa ? "logo-alternativa" : "logo-oficial";
  const onde = await ondeEstaALogo(clientId, kit, alternativa);
  if (!onde) return null;
  try {
    return await baixarLogoReduzida(onde.bucket, onde.caminho, nome);
  } catch (e) {
    registrarFalha("estudio-arte: logo escolhida não abriu", e, { client_id: clientId, caminho: onde.caminho });
    // Logo escolhida no bucket mesa sumiu: tenta o arquivo do kit.
    if (onde.bucket === "mesa" && (alternativa ? kit?.logo_alt_file_id : kit?.logo_file_id)) {
      const semMesa = { ...(kit as NonNullable<Kit>), [alternativa ? "logo_alt_path" : "logo_path"]: null } as Kit;
      const outro = await ondeEstaALogo(clientId, semMesa, alternativa);
      if (outro) return await baixarLogoReduzida(outro.bucket, outro.caminho, nome).catch(nuloComLog("estudio-arte: logo do kit não abriu", { client_id: clientId, caminho: outro.caminho }));
    }
    return null;
  }
}

/**
 * logos { trabalho_id }: as logos do kit da marca do trabalho, para a tela
 * escolher qual a lâmina usa (dono, 26/09). Sem custo, sem abrir a imagem:
 * só o endereço assinado de cada uma e a escolha gravada. Na marca por
 * projeto (Acerbi e CME) o kit é o da marca aberta.
 */
async function logosDoTrabalho(ch: Chamador, corpo: Record<string, unknown>) {
  const t = await trabalhoComAcesso(ch, texto(corpo.trabalho_id, 64));
  const kit = await lerKit(t.client_id, t);
  const saida: { id: "principal" | "alternativa"; rotulo: string; url: string | null }[] = [];
  for (const [id, alternativa] of [["principal", false], ["alternativa", true]] as const) {
    const onde = await ondeEstaALogo(t.client_id, kit, alternativa);
    if (!onde) continue;
    const { data } = await servico().storage.from(onde.bucket).createSignedUrl(onde.caminho, 3600);
    saida.push({ id, rotulo: alternativa ? "Alternativa" : "Principal", url: data?.signedUrl ?? null });
  }
  return json({
    trabalho_id: t.id,
    logos: saida,
    escolha_do_conjunto: escolhaDaLogo(t.direcao.logo_escolhida) ?? "auto",
    escolhas_das_laminas: Object.fromEntries(t.direcao.cards.filter((c) => escolhaDaLogo(c.logo)).map((c) => [String(c.ordem), c.logo])),
    custo_usd: 0,
  });
}

/** Uma logo do kit, limpa (sem fundo falso) e medida: o anexo que o gerador copia. */
type LogoDoKit = { id: "principal" | "alternativa"; imagem: ImagemEntrada; medida: LogoMedida | null };

/**
 * Logos do kit da marca do trabalho (dono, 26/09: "escolher no kit de marca
 * qual logo eu quero"; a logo é gerada junto com a arte, nunca colada pelo
 * código): a principal e, quando existe, a alternativa, cada uma limpa e
 * medida (tom, claridade e proporção). Na marca por projeto o kit já é o da
 * marca aberta (lerKit com o trabalho).
 */
async function logosDoKit(clientId: string, kit: Kit, pedida: EscolhaDaLogo = "auto", avisos?: string[]): Promise<LogoDoKit[]> {
  // Frente FS: a logo do kit que não abre fica no log e vira aviso (a lâmina sairia sem ela, em silêncio).
  const falhaDaLogo = (e: unknown, qual: string): null => {
    const motivo = registrarFalha("estudio-arte: logo do kit não abriu", e, { client_id: clientId, logo: qual });
    avisos?.push(`A logo ${qual} do kit não abriu (${motivo}); a lâmina seguiu sem ela. Confira o arquivo no kit da marca.`);
    return null;
  };
  // Escolha explícita: só a pedida é baixada e medida (limite de CPU). "auto" baixa as duas para achar a que contrasta.
  const temAlternativa = !!(kit?.logo_alt_path || kit?.logo_alt_file_id);
  const querPrincipal = pedida !== "alternativa" || !temAlternativa;
  const querAlternativa = temAlternativa && pedida !== "principal";
  const [principal, alternativa] = await Promise.all([
    querPrincipal ? baixarLogo(clientId, kit).catch((e) => falhaDaLogo(e, "principal")) : Promise.resolve(null),
    querAlternativa ? baixarLogo(clientId, kit, true).catch((e) => falhaDaLogo(e, "alternativa")) : Promise.resolve(null),
  ]);
  const saida: LogoDoKit[] = [];
  for (const [id, imagem] of [["principal", principal], ["alternativa", alternativa]] as const) {
    if (!imagem) continue;
    // Anti-bug AB2: acima do teto (logo sem cópia possível) não abre aqui; sem medida, vai a transparente, como antes.
    const medida = abreAqui(dimensoesDoCabecalho(imagem.bytes), MAX_PIXELS_REDUCAO_NA_FUNCAO) ? await analisarLogo(imagem.bytes).catch(nuloComLog("estudio-arte: logo não medida (vai transparente)", { client_id: clientId, logo: id })) : null;
    saida.push({ id, imagem, medida });
  }
  // A pedida não abriu: fica a principal (melhor uma logo certa que nenhuma).
  if (!saida.length && pedida === "alternativa") return await logosDoKit(clientId, kit, "principal");
  return saida;
}

/** A escolha que vale para a lâmina: a dela, senão a do conjunto, senão automática. */
const escolhaDaLamina = (t: Pick<Trabalho, "direcao">, card: Pick<CardDirecao, "logo">, daVersao: EscolhaDaLogo | null = null): EscolhaDaLogo =>
  escolhaDaLogo(card.logo) || daVersao || escolhaDaLogo(t.direcao.logo_escolhida) || "auto";

/**
 * A logo desta lâmina: a escolhida (lâmina, senão conjunto) ou a que
 * contrasta com o fundo (logoDaLamina). `valorDoFundo`: claridade de 0 a 255
 * do fundo onde a logo vai (null quando não se sabe: fica a principal).
 */
function escolherLogoDoKit(logos: LogoDoKit[], t: Pick<Trabalho, "direcao">, card: Pick<CardDirecao, "logo">, valorDoFundo: number | null): LogoDoKit | null {
  const id = logoDaLamina(
    logos.map((l) => ({ id: l.id, clara: l.medida ? l.medida.clara : null })),
    { lamina: card.logo, conjunto: t.direcao.logo_escolhida },
    valorDoFundo,
  );
  return id ? logos.find((l) => l.id === id) || null : null;
}

// ------------------------------------ leituras por visão guardadas (logo e molde)
//
// Feitas uma vez pelo modelo de leitura do catálogo (o mesmo da conferência,
// barato) e guardadas como JSON no bucket mesa, na pasta do cliente: não se
// paga de novo e não precisa de coluna nova no banco. Sem o arquivo (ou com
// versão antiga), lê de novo; se a leitura falhar, a lâmina segue sem ela.

const pastaDasLeituras = (clientId: string) => `${clientId}/estudio/leituras`;

async function leituraGuardada(caminho: string): Promise<Record<string, unknown> | null> {
  try {
    const bytes = await baixar("mesa", caminho);
    const v = JSON.parse(new TextDecoder().decode(bytes));
    return v && typeof v === "object" ? v as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

async function guardarLeitura(caminho: string, valor: unknown): Promise<void> {
  try {
    const { error } = await servico().storage.from("mesa").upload(caminho, new Blob([JSON.stringify(valor)], { type: "application/json" }), {
      contentType: "application/json",
      upsert: true,
    });
    if (error) throw error;
  } catch (e) {
    // Sem o cache, a próxima geração lê de novo (e paga de novo): fica no log.
    registrarFalha("estudio-arte: leitura não guardada", e, { caminho });
  }
}

const ESQUEMA_LOGO = {
  nome: "leitura_da_logo",
  schema: {
    type: "object",
    additionalProperties: false,
    required: ["texto_da_logo", "partes", "simbolo", "confianca"],
    properties: {
      texto_da_logo: { type: "string" },
      partes: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["texto", "cor_nome", "cor_hex"],
          properties: { texto: { type: "string" }, cor_nome: { type: "string" }, cor_hex: { type: "string" } },
        },
      },
      simbolo: { type: "string" },
      confianca: { type: "string", enum: ["alta", "media", "baixa"] },
    },
  },
};

const SISTEMA_LOGO = `Você lê a logo de uma marca. A imagem mostra a logo sobre um fundo liso de contraste; esse fundo NÃO faz parte da logo. Devolva:
- texto_da_logo: as letras da logo exatamente como estão desenhadas, com as maiúsculas e minúsculas que aparecem e sem espaço onde não há; vazio se a logo é só símbolo.
- partes: cada trecho do texto que tem uma cor diferente, na ordem de leitura, com cor_nome (branco, verde, preto...) e cor_hex aproximado. Juntas, as partes formam o texto_da_logo.
- simbolo: descrição curta do símbolo (forma e cores) e onde ele fica em relação às letras; vazio se não há símbolo.
- confianca: alta, media ou baixa (baixa se alguma letra não dá para ler).
Não invente letras que não estão na imagem. Escreva sem travessão.`;

/**
 * Leitura por visão do arquivo da logo (texto exato, cor de cada parte e
 * símbolo), guardada pelo hash da logo: logo trocada no kit é lida de novo.
 * Recebe a logo já achatada no fundo de contraste (o branco aparece).
 */
async function leituraDaLogo(t: Trabalho, logo: { imagem: ImagemEntrada; achatada: Uint8Array | null }, nomeDaMarca: string, criadoPor: string, avisos?: string[]): Promise<LeituraDaLogo | null> {
  const hash = (await sha256Hex(logo.imagem.bytes)).slice(0, 24);
  const caminho = `${pastaDasLeituras(t.client_id)}/logo-${hash}.json`;
  const guardada = await leituraGuardada(caminho);
  if (guardada && guardada.versao === 1) return normalizarLeituraDaLogo(guardada.leitura);
  try {
    const leitor = await modeloDoPapel("leitura");
    const r = await chamarTexto({
      clientId: t.client_id,
      tarefa: "leitura_referencia",
      agente: "leitor",
      modeloId: leitor.id,
      sistema: SISTEMA_LOGO,
      mensagens: [{
        papel: "usuario",
        conteudo: `Leia esta logo. O nome cadastrado da marca é "${nomeDaMarca}" (a grafia da logo pode ser diferente: transcreva a logo, não o nome).`,
        imagens: [logo.achatada ? { bytes: logo.achatada, mime: "image/png", nome: "logo.png" } : logo.imagem],
      }],
      esquemaJson: ESQUEMA_LOGO,
      maxTokensSaida: 1_500,
      referencia: { tipo: "estudio_trabalho", id: t.id },
      criadoPor,
    });
    const l = (r.json ?? {}) as Record<string, unknown>;
    await guardarLeitura(caminho, { versao: 1, lido_em: new Date().toISOString(), leitura: l });
    return normalizarLeituraDaLogo(l);
  } catch (e) {
    // Frente FS: saldo, cota e chave sobem (o gerador cairia no mesmo erro); o resto fica no log e vira aviso.
    if (erroQueSobe(e)) throw e;
    const motivo = registrarFalha("estudio-arte: leitura da logo falhou", e, { trabalho_id: t.id });
    avisos?.push(`A logo não pôde ser lida (${motivo}): a arte saiu sem o texto exato da logo na legenda. Confira a logo.`);
    return null;
  }
}

/**
 * Molde da referência (a leitura por visão como especificação de layout,
 * ESQUEMA_MOLDE em direcao-arte.ts), guardado por referência. O banco global
 * (prefixo g:) é guardado na pasta do cliente que usou.
 */
async function moldeDaReferencia(t: Trabalho, ref: Referencia, imagem: ImagemEntrada, criadoPor: string, avisos?: string[]): Promise<MoldeDaReferencia | null> {
  const caminho = `${pastaDasLeituras(t.client_id)}/molde-${ref.id.replace(/[^0-9a-z-]/gi, "-")}.json`;
  const guardado = await leituraGuardada(caminho);
  if (guardado && guardado.versao === VERSAO_DO_MOLDE && guardado.falhou !== true) return normalizarMolde(guardado.molde);
  // 23/10 (velocidade): a referência cujo molde falhou com este leitor (JSON que não fecha, sem resposta) segue sem
  // o molde na hora, com o mesmo aviso, em vez de esperar ~95 s pela mesma falha a cada lâmina (velocidade.ts).
  let modeloDoLeitor = "";
  try {
    const leitor = await modeloDoPapel("leitura");
    modeloDoLeitor = leitor.id;
    const falhaGuardada = falhaDoMoldeGuardada(guardado, { versao: VERSAO_DO_MOLDE, modeloId: leitor.id, agora: new Date() });
    if (falhaGuardada) {
      avisos?.push(`O layout da referência não foi medido (${falhaGuardada}, já visto antes nesta referência): a arte seguiu a imagem da referência, sem as medidas do molde.`);
      return null;
    }
    const r = await chamarTexto({
      clientId: t.client_id,
      tarefa: "leitura_referencia",
      agente: "leitor",
      modeloId: leitor.id,
      sistema: SISTEMA_MOLDE,
      mensagens: [{ papel: "usuario", conteudo: "Meça o layout desta referência.", imagens: [imagem] }],
      esquemaJson: ESQUEMA_MOLDE,
      maxTokensSaida: 6_000,
      referencia: { tipo: "estudio_trabalho", id: t.id },
      criadoPor,
    });
    const molde = normalizarMolde(r.json);
    if (molde) await guardarLeitura(caminho, { versao: VERSAO_DO_MOLDE, referencia_id: ref.id, lido_em: new Date().toISOString(), molde });
    return molde;
  } catch (e) {
    // Frente FS: saldo, cota e chave sobem; o resto fica no log e vira aviso (a arte segue a imagem, sem as medidas).
    if (erroQueSobe(e)) throw e;
    const motivo = registrarFalha("estudio-arte: molde da referência falhou", e, { trabalho_id: t.id, referencia_id: ref.id });
    const falha = falhaDoMoldeParaGuardar({ versao: VERSAO_DO_MOLDE, refId: ref.id, modeloId: modeloDoLeitor, codigo: codigoMotor(e), agora: new Date() });
    if (falha) await guardarLeitura(caminho, falha);
    avisos?.push(`O layout da referência não foi medido (${motivo}): a arte seguiu a imagem da referência, sem as medidas do molde.`);
    return null;
  }
}

// ------------------------------------ o que a série herda da capa (frente R4)
//
// serie-da-capa.ts: o molde (já guardado pela capa) separado em identidade da
// série e só da capa; o ambíguo vai a um Choice do Jev por elemento, numa
// chamada guardada por referência (serie-<ref>.json). Sem laço, sem custo por lâmina.

type SerieDaReferencia = { ref: Referencia; imagem: ImagemEntrada; molde: MoldeDaReferencia; separacao: SeparacaoDaSerie };

/**
 * Caso A: a referência do conjunto (a da capa) numa lâmina 2 em diante. Com
 * algo só da capa, devolve a referência (imagem, molde e separação) para ela
 * virar o guia da identidade desta lâmina; sem nada só da capa ou com falha,
 * null (a lâmina replica como hoje).
 */
async function serieDaReferenciaDaCapa(t: Trabalho, ref: Referencia, criadoPor: string, avisos?: string[]): Promise<SerieDaReferencia | null> {
  try {
    const imagem = await imagemDaReferencia(ref);
    const molde = await moldeDaReferencia(t, ref, imagem, criadoPor, avisos);
    if (!molde) return null;
    const separacao = await separarIdentidadeDaCapa({ refId: ref.id, molde }, depsDaAdaptacao(t, null, criadoPor));
    return separacao && temAlgoSoDaCapa(separacao) ? { ref, imagem, molde, separacao } : null;
  } catch (e) {
    // Frente FS: saldo, cota e chave sobem; o resto fica no log e vira aviso (a lâmina replica a referência como antes).
    if (erroQueSobe(e)) throw e;
    const motivo = registrarFalha("estudio-arte: série da referência da capa falhou", e, { trabalho_id: t.id, referencia_id: ref.id });
    avisos?.push(`A separação do que é só da capa não saiu (${motivo}): esta lâmina seguiu a referência do conjunto inteira.`);
    return null;
  }
}

/**
 * Caso B: a capa gerada veio de uma referência (modo replicar) e o molde dela
 * está guardado: a separação dessa referência (guardada ou uma chamada do Jev).
 * Sem molde guardado, a capa sem referência ou falha: null (vale o bloco geral).
 */
async function separacaoDaCapaGerada(t: Trabalho, capa: VersaoCard, criadoPor: string, avisos?: string[]): Promise<{ refId: string; molde: MoldeDaReferencia; separacao: SeparacaoDaSerie } | null> {
  try {
    const daCapa = referenciaDaCapaGerada(capa);
    if (!daCapa) return null;
    const guardado = await leituraGuardada(`${pastaDasLeituras(t.client_id)}/molde-${daCapa.moldeId.replace(/[^0-9a-z-]/gi, "-")}.json`);
    const molde = guardado && guardado.versao === VERSAO_DO_MOLDE ? normalizarMolde(guardado.molde) : null;
    if (!molde) return null;
    const separacao = await separarIdentidadeDaCapa({ refId: daCapa.moldeId, molde }, depsDaAdaptacao(t, null, criadoPor));
    return separacao ? { refId: daCapa.moldeId, molde, separacao } : null;
  } catch (e) {
    // Frente FS: saldo, cota e chave sobem; o resto fica no log e vira aviso (vale o bloco geral da série).
    if (erroQueSobe(e)) throw e;
    const motivo = registrarFalha("estudio-arte: separação da capa gerada falhou", e, { trabalho_id: t.id });
    avisos?.push(`A separação do que é só da capa não saiu (${motivo}): esta lâmina seguiu a capa pela regra geral da série.`);
    return null;
  }
}

// ------------------------------------ estética da referência, conteúdo da copy (frente R)
//
// referencia-adapta-copy.ts: uma leitura por visão por referência (guardada),
// um julgamento do Jev e uma cena do diretor por lâmina e texto (guardados).
// Custos pelo motor (leitura e cena) e por cobrarJev, na carteira do cliente.

function depsDaAdaptacao(t: Trabalho, imagem: ImagemEntrada | null, criadoPor: string): DepsDaAdaptacao {
  return {
    pasta: pastaDasLeituras(t.client_id),
    lerGuardado: leituraGuardada,
    guardar: guardarLeitura,
    lerPorVisao: async () => {
      if (!imagem) return null;
      const leitor = await modeloDoPapel("leitura");
      const r = await chamarTexto({
        clientId: t.client_id,
        tarefa: "leitura_referencia",
        agente: "leitor",
        modeloId: leitor.id,
        sistema: SISTEMA_LEITURA_DO_CONTEUDO,
        mensagens: [{ papel: "usuario", conteudo: "Separe a estética e o conteúdo desta referência.", imagens: [imagem] }],
        esquemaJson: ESQUEMA_LEITURA_DO_CONTEUDO,
        maxTokensSaida: 2_500,
        referencia: { tipo: "estudio_trabalho", id: t.id },
        criadoPor,
      });
      return r.json;
    },
    perguntarJev: (state, questions) => jevPerguntar({ state, questions }),
    cobrarJev: (res) => cobrarJev(res, { clientId: t.client_id, tarefa: "estudio", referencia: { tipo: "estudio_trabalho", id: t.id }, criadoPor }),
    escreverCena: async (pedido) => {
      const diretor = await modeloDoPapel("diretor_arte");
      const r = await chamarTexto({
        clientId: t.client_id,
        tarefa: "estudio",
        agente: "diretor_arte",
        modeloId: diretor.id,
        raciocinio: raciocinioPara(diretor, ["low", "medium"]),
        sistema: SISTEMA_DA_CENA,
        mensagens: [{ papel: "usuario", conteudo: pedido }],
        esquemaJson: ESQUEMA_DA_CENA,
        maxTokensSaida: 2_000,
        timeoutMs: 90_000,
        referencia: { tipo: "estudio_trabalho", id: t.id },
        criadoPor,
      });
      return r.json;
    },
  };
}

/** Contexto da lâmina para o julgamento e a cena: copy, roteiro do item, ideia do diretor e o negócio do cliente. */
async function contextoDaAdaptacao(t: Trabalho, card: CardDirecao, total: number, nomeCliente: string): Promise<ContextoDaLamina> {
  // Frente MC: com a CME (marca que não é a principal) aberta, o negócio, o público e a oferta são os dela, nunca os da Acerbi.
  const [ctx, tarefa] = await Promise.all([
    Promise.all([lerContextoConsolidado(servico(), t.client_id), marcaDe(t.client_id, t)])
      .then(([base, marca]) => contextoComMarca(base, marca))
      .catch((e) => (registrarFalha("estudio-arte: contexto do cliente não lido (adaptação)", e, { trabalho_id: t.id }), {} as Awaited<ReturnType<typeof lerContextoConsolidado>>)),
    t.task_id && UUID.test(t.task_id)
      ? servico().from("tasks").select("title, description").eq("id", t.task_id).maybeSingle().then((r) => r.data as { title: string | null; description: string | null } | null, () => null)
      : Promise.resolve(null),
  ]);
  return {
    copy: copyDaLamina(card),
    funcao: texto(card.funcao, 60),
    ordem: card.ordem,
    total,
    conceito: texto(t.direcao.conceito, 600),
    roteiro: texto([tarefa?.title, tarefa?.description].filter(Boolean).join("\n"), 1500),
    ideia_da_imagem: texto(card.layout?.imagem || card.ilustracao, 400),
    cliente: { nome: nomeCliente, negocio: texto(ctx.negocio, 400), publico: texto(ctx.publico, 300), oferta: texto(ctx.oferta, 300) },
  };
}

// ------------------------------------ rosto escolhido (frente R, acréscimo do dono)

type FotoDoRosto = { bucket: string; caminho: string; nome: string };

/** Clientes internos (a casa: profiles.services_config.internal_company): de onde vêm os rostos do dono e da equipe. */
async function clientesDaCasa(): Promise<string[]> {
  const { data } = await servico().from("profiles").select("id, services_config").is("deleted_at", null).limit(2000);
  return ((data as { id: string; services_config: Record<string, unknown> | null }[] | null) ?? [])
    .filter((p) => !!p.services_config && p.services_config.internal_company === true)
    .map((p) => p.id);
}

/** Rostos autorizados (contexto) e clones com autorização válida dos clientes dados, para a tela escolher. */
async function rostosDosClientes(clientIds: string[]): Promise<{ id: string; nome: string; bucket: string; caminho: string }[]> {
  if (!clientIds.length) return [];
  const db = servico();
  const [rostos, clones] = await Promise.all([
    db.from("cliente_rostos").select("id, pessoa, storage_path, ativa").in("client_id", clientIds).eq("ativa", true).order("criado_em", { ascending: false }).limit(40)
      .then((r) => (r.data as { id: string; pessoa: string; storage_path: string }[] | null) ?? [], () => []),
    db.from("foto_modelos").select("id, nome, status, autorizacao, identidade_real").in("client_id", clientIds).eq("origem", "clone_de_foto_real").neq("status", "arquivada").limit(40)
      .then((r) => (r.data as { id: string; nome: string; autorizacao: unknown; identidade_real: { imagem_id: string; principal?: boolean }[] | null }[] | null) ?? [], () => []),
  ]);
  const validos = clones.filter((c) => autorizacaoDoCloneValida(c.autorizacao) && Array.isArray(c.identidade_real) && c.identidade_real.length > 0);
  const principais = validos.map((c) => (c.identidade_real!.find((r) => r.principal) ?? c.identidade_real![0]).imagem_id).filter(ehUuid);
  const { data: imgs } = principais.length
    ? await db.from("cliente_imagens").select("id, storage_bucket, storage_path").in("id", principais)
    : { data: [] };
  const porId = new Map(((imgs as { id: string; storage_bucket: string; storage_path: string }[] | null) ?? []).map((i) => [i.id, i]));
  return [
    ...rostos.map((r) => ({ id: `r:${r.id}`, nome: texto(r.pessoa, 80) || "Rosto", bucket: "mesa", caminho: r.storage_path })),
    ...validos.flatMap((c) => {
      const i = porId.get((c.identidade_real!.find((r) => r.principal) ?? c.identidade_real![0]).imagem_id);
      return i ? [{ id: `c:${c.id}`, nome: texto(c.nome, 80) || "Clone", bucket: i.storage_bucket, caminho: i.storage_path }] : [];
    }),
  ];
}

/**
 * As fotos do rosto escolhido (até 2), conferidas de novo na geração: rosto do
 * contexto ativo, clone com autorização válida (as fotos reais, a principal
 * primeiro) ou fotos na hora na pasta do cliente. Nada achado: lista vazia.
 */
async function fotosDoRostoEscolhido(t: Trabalho, rosto: RostoEscolhido): Promise<FotoDoRosto[]> {
  // Frente R2: fotos de qualquer pasta ou de um clone, cada uma conferida agora (a que não vale fica de fora).
  if (rosto.fonte === "escolhidas") {
    const casa = casaUmaVez();
    const locais = await Promise.all((rosto.itens ?? []).slice(0, MAX_FOTOS_ESCOLHIDAS).map((i) => localDoItemEscolhido(t, i, casa).catch(nuloComLog("estudio-arte: foto escolhida do rosto não conferida", { trabalho_id: t.id }))));
    return locais.filter((l): l is FotoDoRosto => !!l).map((l, i) => ({ bucket: l.bucket, caminho: l.caminho, nome: `rosto-${i + 1}` }));
  }
  if (rosto.fonte === "fotos") return (rosto.fotos ?? []).slice(0, MAX_FOTOS_DO_ROSTO).map((c, i) => ({ bucket: "mesa", caminho: c, nome: `rosto-${i + 1}` }));
  const donos = rosto.fonte === "cliente" ? [t.client_id] : await clientesDaCasa();
  if (!donos.length || !rosto.id) return [];
  const id = rosto.id.slice(2);
  const db = servico();
  if (rosto.id.startsWith("r:")) {
    const { data } = await db.from("cliente_rostos").select("id, storage_path, ativa").eq("id", id).in("client_id", donos).maybeSingle();
    const r = data as { storage_path: string; ativa: boolean } | null;
    return r && r.ativa ? [{ bucket: "mesa", caminho: r.storage_path, nome: "rosto-1" }] : [];
  }
  const { data } = await db.from("foto_modelos").select("id, status, autorizacao, identidade_real, origem").eq("id", id).in("client_id", donos).maybeSingle();
  const c = data as { status: string; autorizacao: unknown; identidade_real: { imagem_id: string; principal?: boolean }[] | null; origem: string } | null;
  if (!c || c.origem !== "clone_de_foto_real" || c.status === "arquivada" || !autorizacaoDoCloneValida(c.autorizacao)) return [];
  const ids = (Array.isArray(c.identidade_real) ? c.identidade_real : []).slice().sort((a, b) => Number(!!b.principal) - Number(!!a.principal)).map((r) => r.imagem_id).filter(ehUuid).slice(0, MAX_FOTOS_DO_ROSTO);
  if (!ids.length) return [];
  const { data: imgs } = await db.from("cliente_imagens").select("id, storage_bucket, storage_path").in("id", ids);
  const lidas = (imgs as { id: string; storage_bucket: string; storage_path: string }[] | null) ?? [];
  return ids.flatMap((x, i) => {
    const l = lidas.find((y) => y.id === x);
    return l ? [{ bucket: l.storage_bucket, caminho: l.storage_path, nome: `rosto-${i + 1}` }] : [];
  });
}

/** rostos { trabalho_id }: os rostos que a tela pode escolher (do cliente e da casa), sem custo. */
async function rostosDisponiveis(ch: Chamador, corpo: Record<string, unknown>) {
  const t = await trabalhoComAcesso(ch, texto(corpo.trabalho_id, 64));
  const casa = await clientesDaCasa().catch((e) => (registrarFalha("estudio-arte: clientes da casa não lidos", e), [] as string[]));
  const [doCliente, daCasa] = await Promise.all([
    rostosDosClientes([t.client_id]).catch((e) => (registrarFalha("estudio-arte: rostos do cliente não lidos", e, { trabalho_id: t.id }), [])),
    rostosDosClientes(casa.filter((id) => id !== t.client_id)).catch((e) => (registrarFalha("estudio-arte: rostos da casa não lidos", e, { trabalho_id: t.id }), [])),
  ]);
  // Miniatura própria (<caminho>.mini.jpg) quando existe, senão o original; nunca a transformação do Storage.
  const comUrl = async (l: { id: string; nome: string; bucket: string; caminho: string }[]) =>
    await Promise.all(l.map(async (r) => {
      try {
        const { data } = await servico().storage.from(r.bucket).createSignedUrls([`${r.caminho}.mini.jpg`, r.caminho], 3600);
        const linhas = (data ?? []) as { path: string | null; signedUrl?: string | null; error?: string | null }[];
        const achar = (p: string) => linhas.find((x) => x.path === p && !!x.signedUrl && !x.error)?.signedUrl ?? null;
        return { id: r.id, nome: r.nome, url: achar(`${r.caminho}.mini.jpg`) || achar(r.caminho) };
      } catch {
        return { id: r.id, nome: r.nome, url: null };
      }
    }));
  return json({ cliente: await comUrl(doCliente), equipe: await comUrl(daCasa), escolhido: lerRostoDoTrabalho(t.direcao, t.client_id), custo_usd: 0 });
}

// --------------------- rosto escolhido, frente R2 (pastas, clones gerados, pose, conferência)

/** Os clientes da casa lidos uma vez só por chamada. */
function casaUmaVez(): () => Promise<string[]> {
  let p: Promise<string[]> | null = null;
  return () => (p = p || clientesDaCasa().catch((e) => (registrarFalha("estudio-arte: clientes da casa não lidos", e), [] as string[])));
}

type CloneDoRosto = {
  id: string;
  client_id: string;
  nome: string;
  origem: string;
  status: string;
  autorizacao: unknown;
  identidade_real: { imagem_id: string; principal?: boolean }[] | null;
};

/**
 * Clones ligados a uma foto do acervo (pela tag clone:<id> ou como foto de
 * origem). Null quando não deu para conferir: a foto não entra.
 */
async function clonesLigadosAFoto(clientId: string, imagemId: string, dasTags: string[]): Promise<CloneDoRosto[] | null> {
  const db = servico();
  const campos = "id, client_id, nome, origem, status, autorizacao, identidade_real";
  const [porTag, porOrigem] = await Promise.all([
    dasTags.length ? db.from("foto_modelos").select(campos).in("id", dasTags) : Promise.resolve({ data: [] as unknown[], error: null }),
    db.from("foto_modelos").select(campos).eq("client_id", clientId).eq("origem", "clone_de_foto_real").contains("identidade_real", JSON.stringify([{ imagem_id: imagemId }])),
  ]);
  if (porTag.error || porOrigem.error) return null;
  const todos = [...((porTag.data as CloneDoRosto[] | null) ?? []), ...((porOrigem.data as CloneDoRosto[] | null) ?? [])];
  return todos.filter((c, i) => todos.findIndex((x) => x.id === c.id) === i);
}

/**
 * Onde está a foto de um item escolhido, conferida agora: do cliente (acervo,
 * Workspace, Arquivos) ou de um clone do cliente ou da casa com autorização
 * válida (foto de origem, variação gerada ou vista da folha). Null: fora.
 */
async function localDoItemEscolhido(t: Trabalho, item: string, casa: () => Promise<string[]>): Promise<FotoDoRosto | null> {
  const x = lerItemEscolhido(item);
  if (!x) return null;
  const db = servico();
  if (x.tipo === "acervo") {
    const { data } = await db.from("cliente_imagens").select("id, storage_bucket, storage_path, nome, tags, ativa").eq("id", x.id).eq("client_id", t.client_id).maybeSingle();
    const i = data as { id: string; storage_bucket: string; storage_path: string; nome: string; tags: string[] | null; ativa: boolean } | null;
    if (!i || i.ativa === false || !i.storage_path) return null;
    const ligados = await clonesLigadosAFoto(t.client_id, i.id, clonesNasTags(i.tags));
    if (!ligados || !fotoDoAcervoLiberada(ligados)) return null;
    return { bucket: i.storage_bucket || "mesa", caminho: i.storage_path, nome: texto(i.nome, 60) || "rosto" };
  }
  if (x.tipo === "workspace") {
    const { data } = await db.from("workspace_nodes").select("id, name, kind, storage_path").eq("id", x.id).eq("client_id", t.client_id).maybeSingle();
    const n = data as { name: string; kind: string; storage_path: string | null } | null;
    return n && n.kind === "file" && n.storage_path ? { bucket: "workspace", caminho: n.storage_path, nome: texto(n.name, 60) || "rosto" } : null;
  }
  if (x.tipo === "arquivo") {
    const { data } = await db.from("files").select("id, file_name, storage_bucket, storage_path, archived_at").eq("id", x.id).eq("client_id", t.client_id).maybeSingle();
    const f = data as { file_name: string; storage_bucket: string | null; storage_path: string | null; archived_at: string | null } | null;
    return f && !f.archived_at && f.storage_bucket && f.storage_path ? { bucket: f.storage_bucket, caminho: f.storage_path, nome: texto(f.file_name, 60) || "rosto" } : null;
  }
  // Clone: do cliente ou da casa, usável (não arquivado, autorização válida).
  const donos = [t.client_id].concat(await casa());
  const { data: cl } = await db.from("foto_modelos").select("id, client_id, nome, origem, status, autorizacao, identidade_real").eq("id", x.clone!).in("client_id", donos).maybeSingle();
  const c = cl as CloneDoRosto | null;
  if (!c || !cloneUsavel(c)) return null;
  const daOrigem = (Array.isArray(c.identidade_real) ? c.identidade_real : []).some((r) => String(r.imagem_id).toLowerCase() === x.id);
  const { data: img } = await db.from("cliente_imagens").select("id, storage_bucket, storage_path, tags, ativa").eq("id", x.id).eq("client_id", c.client_id).maybeSingle();
  const a = img as { storage_bucket: string; storage_path: string; tags: string[] | null; ativa: boolean } | null;
  if (a && a.storage_path && (daOrigem || (a.ativa !== false && clonesNasTags(a.tags).indexOf(c.id.toLowerCase()) >= 0))) {
    return { bucket: a.storage_bucket || "mesa", caminho: a.storage_path, nome: texto(c.nome, 60) || "clone" };
  }
  const { data: v } = await db.from("foto_modelo_imagens").select("*").eq("id", x.id).eq("modelo_id", c.id).maybeSingle();
  const vista = v as { storage_bucket: string; storage_path: string; arquivada_em?: string | null; avisos?: string[] | null } | null;
  return vista && vista.storage_path && !vistaDoCloneArquivada(vista) ? { bucket: vista.storage_bucket || "mesa", caminho: vista.storage_path, nome: texto(c.nome, 60) || "clone" } : null;
}

/** URLs assinadas da miniatura própria (<caminho>.mini.jpg) ou do original, em lote por bucket; nunca a transformação do Storage. */
async function urlsDasMiniaturas(lista: { bucket: string; caminho: string }[]): Promise<(string | null)[]> {
  const saida: (string | null)[] = lista.map(() => null);
  const porBucket = new Map<string, number[]>();
  lista.forEach((l, i) => porBucket.set(l.bucket, (porBucket.get(l.bucket) ?? []).concat([i])));
  for (const [bucket, indices] of porBucket) {
    try {
      const caminhos = indices.flatMap((i) => [`${lista[i].caminho}.mini.jpg`, lista[i].caminho]);
      const { data } = await servico().storage.from(bucket).createSignedUrls(caminhos, 3600);
      const linhas = (data ?? []) as { path: string | null; signedUrl?: string | null; error?: string | null }[];
      const achar = (p: string) => linhas.find((x) => x.path === p && !!x.signedUrl && !x.error)?.signedUrl ?? null;
      for (const i of indices) saida[i] = achar(`${lista[i].caminho}.mini.jpg`) || achar(lista[i].caminho);
    } catch {
      // Sem URL: a tela mostra o espaço vazio.
    }
  }
  return saida;
}

const caminhoDasPessoas = (clientId: string) => `${pastaDasLeituras(clientId)}/pessoas.json`;

/** Leituras "tem pessoa" já guardadas (por item escolhido: i:, w:, a:). */
async function leiturasDePessoasGuardadas(clientId: string): Promise<Record<string, LeituraDePessoa>> {
  const g = await leituraGuardada(caminhoDasPessoas(clientId));
  const fotos = g && g.versao === VERSAO_DA_LEITURA_DE_PESSOAS && g.fotos && typeof g.fotos === "object" ? g.fotos as Record<string, LeituraDePessoa> : {};
  const saida: Record<string, LeituraDePessoa> = {};
  for (const [id, l] of Object.entries(fotos)) if (ehItemEscolhido(id) && l && typeof l === "object") saida[id] = { pessoa: l.pessoa === true, rosto: l.rosto === true, lido_em: l.lido_em };
  return saida;
}

type FotoDeClone = { id: string; nome: string; papel: "origem" | "gerada" | "vista"; url: string | null };

/** Clones usáveis do cliente e da casa, com as fotos de origem, as variações geradas e as vistas aprovadas da folha. */
async function clonesParaORosto(t: Trabalho, casa: string[]) {
  const db = servico();
  const donos = [t.client_id].concat(casa.filter((id) => id !== t.client_id));
  const { data } = await db.from("foto_modelos").select("id, client_id, nome, origem, status, autorizacao, identidade_real")
    .in("client_id", donos).eq("origem", "clone_de_foto_real").neq("status", "arquivada").order("atualizado_em", { ascending: false }).limit(60);
  const clones = ((data as CloneDoRosto[] | null) ?? []).filter((c) => cloneUsavel(c));
  if (!clones.length) return [];
  const origemIds = clones.flatMap((c) => (Array.isArray(c.identidade_real) ? c.identidade_real : []).map((r) => r.imagem_id)).filter(ehUuid);
  const [origens, geradas, vistas] = await Promise.all([
    origemIds.length
      ? db.from("cliente_imagens").select("id, client_id, storage_bucket, storage_path, nome").in("id", origemIds).then((r) => (r.data as { id: string; client_id: string; storage_bucket: string; storage_path: string; nome: string }[] | null) ?? [], () => [])
      : Promise.resolve([]),
    db.from("cliente_imagens").select("id, client_id, storage_bucket, storage_path, nome, tags").in("client_id", donos).overlaps("tags", clones.map((c) => `clone:${c.id}`)).eq("ativa", true).order("criado_em", { ascending: false }).limit(300)
      .then((r) => (r.data as { id: string; client_id: string; storage_bucket: string; storage_path: string; nome: string; tags: string[] | null }[] | null) ?? [], () => []),
    db.from("foto_modelo_imagens").select("*").in("modelo_id", clones.map((c) => c.id)).eq("papel", "vista").eq("aprovada", true).limit(200)
      .then((r) => (r.data as { id: string; modelo_id: string; storage_bucket: string; storage_path: string; vista: string | null; arquivada_em?: string | null; avisos?: string[] | null }[] | null) ?? [], () => []),
  ]);
  const montados = clones.map((c) => {
    const fotos: { id: string; nome: string; papel: FotoDeClone["papel"]; bucket: string; caminho: string }[] = [];
    for (const r of Array.isArray(c.identidade_real) ? c.identidade_real : []) {
      const o = origens.find((x) => x.id === r.imagem_id && x.client_id === c.client_id);
      if (o) fotos.push({ id: `k:${c.id}:${o.id}`, nome: texto(o.nome, 80) || "Foto de origem", papel: "origem", bucket: o.storage_bucket || "mesa", caminho: o.storage_path });
    }
    geradas.filter((g) => g.client_id === c.client_id && clonesNasTags(g.tags).indexOf(c.id.toLowerCase()) >= 0).slice(0, 16)
      .forEach((g) => fotos.push({ id: `k:${c.id}:${g.id}`, nome: texto(g.nome, 80) || "Gerada", papel: "gerada", bucket: g.storage_bucket || "mesa", caminho: g.storage_path }));
    vistas.filter((v) => v.modelo_id === c.id && !vistaDoCloneArquivada(v)).slice(0, 8)
      .forEach((v) => fotos.push({ id: `k:${c.id}:${v.id}`, nome: v.vista ? `Vista: ${v.vista.replace(/_/g, " ")}` : "Vista", papel: "vista", bucket: v.storage_bucket || "mesa", caminho: v.storage_path }));
    return { c, fotos };
  });
  const todas = montados.flatMap((m) => m.fotos);
  const urls = await urlsDasMiniaturas(todas);
  let k = 0;
  return montados.map((m) => ({
    id: m.c.id,
    nome: texto(m.c.nome, 80) || "Clone",
    grupo: m.c.client_id === t.client_id ? "cliente" : "equipe",
    fotos: m.fotos.map((f) => ({ id: f.id, nome: f.nome, papel: f.papel, url: urls[k++] })) as FotoDeClone[],
  })).filter((m) => m.fotos.length > 0);
}

/**
 * rostos_fotos { trabalho_id, parte? }: o que o navegador de fotos do rosto
 * precisa, sem custo. parte "escolhidas": só as escolhidas agora, com
 * miniatura e se ainda valem. Sem parte: também as leituras "tem pessoa" e os
 * clones (fotos de origem, geradas e vistas aprovadas).
 */
async function fotosParaORosto(ch: Chamador, corpo: Record<string, unknown>) {
  const t = await trabalhoComAcesso(ch, texto(corpo.trabalho_id, 64));
  const r = lerRostoDoTrabalho(t.direcao, t.client_id);
  const casa = casaUmaVez();
  const itens = r && r.fonte === "escolhidas" ? r.itens ?? [] : [];
  const locais = await Promise.all(itens.map((i) => localDoItemEscolhido(t, i, casa).catch(nuloComLog("estudio-arte: foto escolhida do rosto não conferida", { trabalho_id: t.id }))));
  const urls = await urlsDasMiniaturas(locais.filter((l): l is FotoDoRosto => !!l));
  let k = 0;
  const escolhidas = itens.map((id, i) => ({ id, disponivel: !!locais[i], nome: locais[i] ? locais[i]!.nome : null, url: locais[i] ? urls[k++] : null }));
  if (corpo.parte === "escolhidas") return json({ escolhidas, custo_usd: 0 });
  const [leituras, clones] = await Promise.all([
    leiturasDePessoasGuardadas(t.client_id),
    casa().then((c) => clonesParaORosto(t, c)).catch((e) => (registrarFalha("estudio-arte: clones para o rosto não lidos", e, { trabalho_id: t.id }), [])),
  ]);
  return json({ escolhidas, leituras, clones, custo_usd: 0 });
}

/**
 * rostos_marcar { trabalho_id, itens }: leitura por visão barata (modelo de
 * leitura do catálogo), uma vez por foto e guardada, que marca se a foto tem
 * pessoa e rosto visível. Até 12 fotos por chamada, numa chamada só; as já
 * lidas não pagam de novo. Clones não precisam (são pessoas).
 */
async function marcarPessoasNasFotos(ch: Chamador, corpo: Record<string, unknown>) {
  const t = await trabalhoComAcesso(ch, texto(corpo.trabalho_id, 64));
  const pedidos = (Array.isArray(corpo.itens) ? corpo.itens : [])
    .filter(ehItemEscolhido)
    .map((x) => x.toLowerCase())
    .filter((x, i, l) => x.indexOf("k:") !== 0 && l.indexOf(x) === i)
    .slice(0, MAX_FOTOS_POR_LEITURA);
  if (!pedidos.length) throw new ErroEstudio(400, "itens_invalidos", "Escolha as fotos para marcar.");
  const guardadas = await leiturasDePessoasGuardadas(t.client_id);
  const faltam = pedidos.filter((id) => !guardadas[id]);
  if (!faltam.length) return json({ leituras: guardadas, lidas: 0, custo_usd: 0 });
  const casa = casaUmaVez();
  const locais = await Promise.all(faltam.map((id) => localDoItemEscolhido(t, id, casa).catch(nuloComLog("estudio-arte: foto escolhida do rosto não conferida", { trabalho_id: t.id }))));
  const imagens = await Promise.all(locais.map(async (l, i) => {
    if (!l) return null;
    try {
      // Anti-bug AB2: até 12 fotos por chamada. Só reduz aqui o que é barato (0,7 MP); acima, a miniatura
      // (640 px) que a copias-leves grava. Nunca o original grande: a foto que não coube fica sem leitura.
      const red = await reduzidaSemTransformacao(servico(), l.bucket, l.caminho, 768, 768, { folga: 1.1, maxBytes: MAX_BYTES_IMAGEM, pedirCopia: true, maxPixels: MAX_PIXELS_LEITURA_EM_LOTE });
      return red && red.cabe ? { bytes: red.bytes, mime: red.mime, nome: `foto-${i + 1}.${extensaoDe(red.mime)}` } as ImagemEntrada : null;
    } catch (e) {
      registrarFalha("estudio-arte: foto do rosto não reduzida para a leitura", e, { trabalho_id: t.id, caminho: l.caminho });
      return null;
    }
  }));
  const ids = faltam.filter((_, i) => !!imagens[i]);
  const enviadas = imagens.filter((x): x is ImagemEntrada => !!x);
  if (!enviadas.length) return json({ leituras: guardadas, lidas: 0, custo_usd: 0 });
  const leitor = await modeloDoPapel("leitura");
  const lido = await chamarTexto({
    clientId: t.client_id,
    tarefa: "leitura_referencia",
    agente: "leitor",
    modeloId: leitor.id,
    sistema: SISTEMA_PESSOAS_NAS_FOTOS,
    mensagens: [{ papel: "usuario", conteudo: `São ${enviadas.length} fotos, numeradas de 1 a ${enviadas.length} na ordem.`, imagens: enviadas }],
    esquemaJson: ESQUEMA_PESSOAS_NAS_FOTOS,
    maxTokensSaida: 1_500,
    referencia: { tipo: "estudio_trabalho", id: t.id },
    criadoPor: ch.userId,
  });
  const novas = leiturasDePessoas(lido.json, ids, new Date().toISOString());
  // Relê antes de gravar (outra leitura pode ter acabado agora) e guarda no máximo 4000 fotos.
  const tudo = { ...(await leiturasDePessoasGuardadas(t.client_id)), ...novas };
  const chaves = Object.keys(tudo).slice(-4000);
  await guardarLeitura(caminhoDasPessoas(t.client_id), { versao: VERSAO_DA_LEITURA_DE_PESSOAS, fotos: Object.fromEntries(chaves.map((c) => [c, tudo[c]])) });
  return json({ leituras: tudo, lidas: Object.keys(novas).length, custo_usd: arred(lido.custoUsd), saldo_usd: lido.saldoUsd });
}

/**
 * conferir_rosto { trabalho_id, ordem, versao? }: SÓ AVISO, depois de gerar
 * com rosto escolhido (sem laço de regerar). Leitura por visão dos traços na
 * arte e nas fotos usadas, e o Jev (Noul) diz se parece outra pessoa. Fica na
 * versão (conferencia_rosto): chamar de novo não paga.
 */
async function conferirRosto(ch: Chamador, corpo: Record<string, unknown>) {
  const t = await trabalhoComAcesso(ch, texto(corpo.trabalho_id, 64));
  const ordem = lerOrdem(corpo);
  const versaoPedida = corpo.versao == null || corpo.versao === "" ? null : Number(corpo.versao);
  const alvo = versaoPedida == null ? versaoAtual(t, ordem) : t.cards.find((c) => c.ordem === ordem && c.versao === versaoPedida) ?? null;
  if (!alvo) throw new ErroEstudio(404, "versao_inexistente", "Esta versão da lâmina não existe.");
  const extra = alvo as unknown as Record<string, unknown>;
  const ja = extra.conferencia_rosto;
  if (ja && typeof ja === "object") return json({ trabalho_id: t.id, ordem, versao: alvo.versao, conferencia: ja, custo_usd: 0 });
  const rosto = extra.rosto && typeof extra.rosto === "object" ? extra.rosto as Record<string, unknown> : null;
  const usadas = (rosto && Array.isArray(rosto.fotos_usadas) ? rosto.fotos_usadas : [])
    .filter((f): f is { bucket: string; caminho: string } => !!f && typeof f === "object" && typeof (f as Record<string, unknown>).bucket === "string" && typeof (f as Record<string, unknown>).caminho === "string")
    .slice(0, MAX_FOTOS_ESCOLHIDAS);
  if (!usadas.length) throw new ErroEstudio(409, "sem_rosto", "Esta versão não usou rosto escolhido.");
  // Frente RO: no modo "Usar o rosto" (foto da lâmina) a conferência também vê se a pose ficou a da foto (colada).
  const daFoto = !!rosto && rosto.origem === "foto_da_lamina";
  const usos: { usoId: string; custoUsd: number }[] = [];
  let conferencia: ConferenciaDoRosto;
  try {
    // Anti-bug AB2: foto sem cópia e cara de abrir aqui pede a cópia à copias-leves; o original grande
    // (cabe: false) nunca vai ao leitor: a foto fica de fora e, sem nenhuma, a conferência não roda.
    const [arteReduzida, ...fotos] = await Promise.all([
      reduzidaSemTransformacao(servico(), "mesa", alvo.storage_path, 1280, 1600, { folga: 1.1, maxBytes: MAX_BYTES_IMAGEM }),
      ...usadas.slice(0, 2).map((f) =>
        comCopiaLeve(f.bucket, f.caminho, async () => await reduzidaSemTransformacao(servico(), f.bucket, f.caminho, 1024, 1024, { folga: 1.1, maxBytes: MAX_BYTES_IMAGEM })).catch(nuloComLog("estudio-arte: foto real da conferência do rosto não abriu", { trabalho_id: t.id, caminho: f.caminho }))
      ),
    ]);
    const arte = arteReduzida && arteReduzida.cabe ? arteReduzida : null;
    const reais = fotos.filter((f): f is ResultadoDaReducao => !!f && f.cabe);
    if (!arte || !reais.length) throw new Error("imagens_indisponiveis");
    const leitor = await modeloDoPapel("leitura");
    const lido = await chamarTexto({
      clientId: t.client_id,
      tarefa: "verificacao",
      agente: "leitor",
      modeloId: leitor.id,
      sistema: daFoto ? SISTEMA_CONFERENCIA_DO_ROSTO_COM_POSE : SISTEMA_CONFERENCIA_DO_ROSTO,
      mensagens: [{
        papel: "usuario",
        conteudo: `Imagem 1 = arte gerada. Imagens 2 a ${reais.length + 1} = fotos reais da pessoa.`,
        imagens: [{ bytes: arte.bytes, mime: arte.mime, nome: "arte.png" }, ...reais.map((f, i) => ({ bytes: f.bytes, mime: f.mime, nome: `real-${i + 1}.${extensaoDe(f.mime)}` }))],
      }],
      esquemaJson: daFoto ? ESQUEMA_CONFERENCIA_DO_ROSTO_COM_POSE : ESQUEMA_CONFERENCIA_DO_ROSTO,
      maxTokensSaida: 1_500,
      referencia: { tipo: "estudio_trabalho", id: t.id },
      criadoPor: ch.userId,
    });
    usos.push({ usoId: lido.usoId, custoUsd: lido.custoUsd });
    const l = (lido.json ?? {}) as Record<string, unknown>;
    const pessoaNaArte = typeof l.pessoa_na_arte === "boolean" ? l.pessoa_na_arte : null;
    let outra: number | null = null;
    let erroJev: string | null = null;
    if (pessoaNaArte !== false) {
      try {
        const res = await jevPerguntar({
          state: { conferencia: { nas_fotos: texto(l.nas_fotos, 1200), na_arte: texto(l.na_arte, 1200), impressao_geral: texto(l.impressao_geral, 600) } },
          questions: { outra_pessoa: PERGUNTA_OUTRA_PESSOA },
        });
        const cobrado = await cobrarJev(res, { clientId: t.client_id, tarefa: "verificacao", referencia: { tipo: "estudio_trabalho", id: t.id }, criadoPor: ch.userId });
        if (cobrado) usos.push(cobrado);
        outra = probabilidadeNoul(res.answers.outra_pessoa);
      } catch (e) {
        erroJev = e instanceof JevErro ? e.codigo : "jev_indisponivel";
        registrarFalha("estudio-arte: jev (conferência do rosto) falhou", e, { trabalho_id: t.id, ordem });
      }
    }
    const a = avisoDaConferencia({ pessoaNaArte, outraPessoa: outra });
    // Frente RO: pose igual à da foto (leitura) ou pixels que batem depois de alinhados (código, sem custo). Só aviso.
    const erroDaPose = daFoto && pessoaNaArte !== false ? await erroDaPoseColada(arte.bytes, reais[0].bytes).catch(nuloComLog("estudio-arte: pose da conferência do rosto não medida", { trabalho_id: t.id, ordem })) : null;
    const pose = daFoto ? avisoDaPoseCopiada({ poseIgualNaLeitura: typeof l.pose_igual_a_foto === "boolean" ? l.pose_igual_a_foto : null, erroDoAlinhamento: erroDaPose }) : { aviso: false, texto: null };
    conferencia = {
      outra_pessoa: outra == null ? null : Math.round(outra * 100) / 100,
      aviso: a.aviso || pose.aviso,
      ...(pessoaNaArte === false ? { sem_pessoa: true } : {}),
      ...(daFoto ? { pose_copiada: pose.aviso, erro_da_pose: erroDaPose == null ? null : Math.round(erroDaPose * 10) / 10 } : {}),
      resumo: pose.aviso && pose.texto ? (a.aviso ? `${a.texto} ${pose.texto}` : pose.texto) : a.texto,
      conferida_em: new Date().toISOString(),
      custo_usd: arred(usos.reduce((s, u) => s + u.custoUsd, 0)),
      erro: erroJev,
    };
  } catch (e) {
    // Saldo, cota e chave voltam como erro da chamada; o resto vira "indisponível" (só aviso).
    if (e instanceof IaMotorErro && STATUS_MOTOR[e.codigo]) throw e;
    registrarFalha("estudio-arte: conferência do rosto falhou", e, { trabalho_id: t.id, ordem });
    conferencia = { outra_pessoa: null, aviso: false, resumo: avisoDaConferencia({ pessoaNaArte: null, outraPessoa: null }).texto, conferida_em: new Date().toISOString(), custo_usd: 0, erro: codigoMotor(e) };
  }
  const custo = conferencia.custo_usd;
  const caminhoAlvo = alvo.storage_path;
  await mutarTrabalho(t.id, (atual) => ({
    cards: atual.cards.map((c) =>
      c.ordem === ordem && c.storage_path === caminhoAlvo
        ? { ...c, conferencia_rosto: conferencia, custo_usd: arred(num(c.custo_usd) + custo), uso_ids: [...(c.uso_ids ?? []), ...usos.map((u) => u.usoId)] }
        : c
    ),
    custo_usd: arred(num(atual.custo_usd) + custo),
  }));
  return json({ trabalho_id: t.id, ordem, versao: alvo.versao, conferencia, custo_usd: custo });
}

/**
 * Frente RO: erro do alinhamento entre a arte e a foto do rosto (a foto coberta
 * no quadro da arte). Baixo = a foto foi colada (mesma pose e recorte). Só
 * código, sem custo; as duas imagens já vêm reduzidas (até 1280 px).
 */
async function erroDaPoseColada(arte: Uint8Array, foto: Uint8Array): Promise<number | null> {
  const a = await decodificar(arte);
  const f = cobrir(await decodificar(foto), a.width, a.height);
  const est = estimarAlinhamento(f, a, []);
  const erro = Number.isFinite(est.erro) && est.erro < est.erroSemAlinhar ? est.erro : est.erroSemAlinhar;
  return Number.isFinite(erro) ? erro : null;
}

/** O que a versão guarda do rosto (frente R2): pose pedida, itens escolhidos e as fotos usadas (para a conferência). */
function registroDoRosto(r: RostoEscolhido, usadas: { bucket: string; caminho: string }[]): Record<string, unknown> {
  return {
    ...(r.como ? { como: r.como } : {}),
    ...(r.itens && r.itens.length ? { itens: r.itens } : {}),
    ...(usadas.length ? { fotos_usadas: usadas.slice(0, MAX_FOTOS_ESCOLHIDAS) } : {}),
  };
}

/**
 * Lâmina normal (frente R2): a direção pede uma pessoa? Noul do Jev sobre a
 * direção da lâmina. Falha: null (a lâmina segue como hoje, sem rosto).
 */
async function direcaoPedePessoa(t: Trabalho, card: CardDirecao, rosto: RostoEscolhido, criadoPor: string, avisos?: string[]): Promise<number | null> {
  try {
    const layout = (card.layout ?? {}) as Record<string, unknown>;
    const res = await jevPerguntar({
      state: estadoDaPessoaNaLamina({
        funcao: card.funcao,
        texto_exato: card.texto_exato,
        composicao: card.composicao,
        imagem: typeof layout.imagem === "string" ? layout.imagem : null,
        ilustracao: card.ilustracao,
        ponto_focal: typeof layout.ponto_focal === "string" ? layout.ponto_focal : null,
        conceito: t.direcao.conceito,
        destacar: rosto.destacar,
        como: rosto.como,
      }),
      questions: { pede_pessoa: PERGUNTA_PEDE_PESSOA },
    });
    await cobrarJev(res, { clientId: t.client_id, tarefa: "estudio", referencia: { tipo: "estudio_trabalho", id: t.id }, criadoPor }).catch(() => null);
    return probabilidadeNoul(res.answers.pede_pessoa);
  } catch (e) {
    // Frente FS: o Jev fora do ar tira o rosto escolhido desta lâmina; fica no log e vira aviso.
    const motivo = registrarFalha("estudio-arte: jev (pede pessoa) falhou", e, { trabalho_id: t.id, ordem: card.ordem });
    avisos?.push(`O Jev não respondeu se esta lâmina pede pessoa (${motivo}): a arte saiu sem o rosto escolhido.`);
    return null;
  }
}

// ------------------------------------------------ prancha de referências (frente E)
//
// Dono, 25/09 à noite: "às vezes eu coloco várias artes dentro de uma imagem:
// um print de um perfil do Instagram com várias capas, ou a sequência de um
// carrossel num print". A leitura da prancha (_shared/prancha-de-referencias.ts)
// fica num arquivo próprio (prancha-<ref>.json): as leituras de molde que já
// existem não mudam nem são lidas de novo. Só a ação "prancha" (a tela, ao
// escolher a referência) faz a leitura por visão; a geração só usa a guardada,
// então a referência simples (sem leitura de prancha) segue exatamente igual.

const caminhoDaPrancha = (clientId: string, refId: string) => `${pastaDasLeituras(clientId)}/prancha-${refId.replace(/[^0-9a-z-]/gi, "-")}.json`;

/** Leitura da prancha já guardada (sem IA). Null quando ainda não foi lida. */
async function pranchaGuardada(clientId: string, refId: string): Promise<LeituraDaPrancha | null> {
  const g = await leituraGuardada(caminhoDaPrancha(clientId, refId));
  if (!g || g.versao !== VERSAO_DA_PRANCHA) return null;
  return normalizarPrancha(g.leitura);
}

/**
 * Lê por visão se a referência é uma prancha (uma vez, guardada). Frente FS: não engole mais nada; quem
 * chama passa por lerPranchaComMotivo (saldo, cota e chave sobem; o resto volta com motivo e aviso).
 */
async function lerPrancha(t: Trabalho, ref: Referencia, imagem: ImagemEntrada, criadoPor: string): Promise<LeituraDaPrancha> {
  const leitor = await modeloDoPapel("leitura");
  const r = await chamarTexto({
    clientId: t.client_id,
    tarefa: "leitura_referencia",
    agente: "leitor",
    modeloId: leitor.id,
    sistema: SISTEMA_PRANCHA,
    mensagens: [{ papel: "usuario", conteudo: "Esta imagem é uma arte só ou uma prancha com várias artes? Se for prancha, marque cada quadro.", imagens: [imagem] }],
    esquemaJson: ESQUEMA_PRANCHA,
    maxTokensSaida: 3_000,
    referencia: { tipo: "estudio_trabalho", id: t.id },
    criadoPor,
  });
  const bruto = (r.json ?? {}) as Record<string, unknown>;
  await guardarLeitura(caminhoDaPrancha(t.client_id, ref.id), { versao: VERSAO_DA_PRANCHA, referencia_id: ref.id, lido_em: new Date().toISOString(), leitura: bruto });
  return normalizarPrancha(bruto);
}

/** Os ajustes de prancha do trabalho com o de uma referência trocado (null tira), no máximo 12 referências. */
function pranchasComAjuste(atual: Direcao["pranchas"], refId: string, papeis: PapelDoQuadro[] | null): Record<string, { papeis: PapelDoQuadro[] }> {
  const saida: Record<string, { papeis: PapelDoQuadro[] }> = {};
  for (const [id, v] of Object.entries(atual && typeof atual === "object" ? atual : {})) {
    const p = v ? papeisDaEquipe(v.papeis) : null;
    if (p && id !== refId) saida[id] = { papeis: p };
  }
  if (papeis) saida[refId] = { papeis };
  return Object.fromEntries(Object.entries(saida).slice(-12));
}

/** Papéis dos quadros marcados pela equipe neste trabalho (direcao.pranchas). */
const papeisDoTrabalho = (t: Trabalho, refId: string): PapelDoQuadro[] | null => {
  const p = t.direcao.pranchas && typeof t.direcao.pranchas === "object" ? t.direcao.pranchas[refId] : null;
  return p ? papeisDaEquipe(p.papeis) : null;
};

type QuadroNaLamina = { leitura: LeituraDaPrancha; quadro: ReturnType<typeof quadroDaLamina> };

/** As referências prancha (já lidas) e o quadro de cada uma para esta lâmina; as simples não entram no mapa. */
async function quadrosDasPranchas(t: Trabalho, refs: Referencia[], ordem: number, versoesAntes: number, avisos?: string[]): Promise<Map<string, QuadroNaLamina>> {
  const mapa = new Map<string, QuadroNaLamina>();
  // Frente FS: a leitura guardada que não abre fica no log e vira aviso (a lâmina usa a imagem inteira).
  const lidas = await Promise.all(refs.map((r) =>
    pranchaGuardada(t.client_id, r.id).catch((e) => {
      const motivo = registrarFalha("estudio-arte: prancha guardada não abriu", e, { trabalho_id: t.id, referencia_id: r.id });
      avisos?.push(`A leitura da prancha não abriu (${motivo}): a lâmina usou a imagem inteira da referência.`);
      return null;
    })
  ));
  refs.forEach((r, i) => {
    const l = lidas[i];
    if (!l || !l.prancha) return;
    const leitura = pranchaComAjustes(l, papeisDoTrabalho(t, r.id));
    mapa.set(r.id, { leitura, quadro: quadroDaLamina(leitura, ordem, versoesAntes) });
  });
  return mapa;
}

/** O quadro recortado da imagem da prancha (imagem-local, com o teto de pixels). Falha: null. */
async function recortarQuadro(imagem: ImagemEntrada, q: { x0: number; y0: number; x1: number; y1: number }, nome: string): Promise<ImagemEntrada | null> {
  // Anti-bug AB2: a imagem da referência já vem leve (imagemDaReferencia: a cópia de 2048 px quando o
  // arquivo é pesado); acima do teto de pixels nada abre aqui e fica a imagem inteira, como na falha.
  if (!abreAqui(dimensoesDoCabecalho(imagem.bytes), MAX_PIXELS_REDUCAO_NA_FUNCAO)) return null;
  try {
    const img = await decodificar(imagem.bytes);
    const r = retanguloDoQuadro(q, img.width, img.height);
    if (!r) return null;
    return { bytes: await img.crop(r.x, r.y, r.largura, r.altura).encode(1), mime: "image/png", nome: `${nomeSeguro(nome)}.png` };
  } catch (e) {
    registrarFalha("estudio-arte: quadro da prancha não recortado", e, { nome });
    return null;
  }
}

/**
 * Capa feita de uma prancha (a versão guarda prancha): o quadro de sequência
 * dela para a lâmina `ordem`, recortado, para as lâminas que não replicam.
 */
async function sequenciaDaCapa(t: Trabalho, capa: VersaoCard, ordem: number): Promise<{ imagem: ImagemEntrada; nota: string } | null> {
  const marcas = (capa as unknown as { prancha?: { referencia_id?: string }[] }).prancha;
  const refId = Array.isArray(marcas) && marcas.length && typeof marcas[0].referencia_id === "string" ? marcas[0].referencia_id : null;
  if (!refId) return null;
  const [ref] = await referenciasPorId(t.client_id, [refId]);
  if (!ref) return null;
  const q = (await quadrosDasPranchas(t, [ref], ordem, 0)).get(ref.id);
  if (!q || !q.quadro || q.quadro.papel !== "sequencia") return null;
  const inteira = await imagemDaReferencia(ref).catch(nuloComLog("estudio-arte: referência da sequência não abriu", { trabalho_id: t.id, referencia_id: ref.id }));
  const recorte = inteira ? await recortarQuadro(inteira, q.leitura.quadros[q.quadro.indice], `sequencia-${ordem}`) : null;
  return recorte ? { imagem: recorte, nota: notaDoQuadro(q.quadro, q.leitura.tipo) } : null;
}

/**
 * prancha { trabalho_id, referencia_id, forcar? } (frente E): a leitura da
 * prancha da referência, com os papéis marcados neste trabalho. Lê por visão
 * só quando ainda não leu e a imagem não tem cara de arte única (print de
 * celular, carrossel lado a lado); `forcar` lê mesmo assim. Sem custo quando
 * já está guardada.
 */
async function pranchaDaReferencia(ch: Chamador, corpo: Record<string, unknown>) {
  const t = await trabalhoComAcesso(ch, texto(corpo.trabalho_id, 64));
  const refId = texto(corpo.referencia_id, 80);
  const [ref] = refId ? await referenciasPorId(t.client_id, [refId]) : [];
  if (!ref) throw new ErroEstudio(404, "referencia_inexistente", "Referência não encontrada para este cliente.");
  let leitura = await pranchaGuardada(t.client_id, ref.id);
  let dimensoes: { largura: number; altura: number } | null = null;
  let url: string | null = null;
  let leuAgora = false;
  const forcar = corpo.forcar === true;
  // Frente FS (29/09): antes a imagem que não abria e a leitura que falhava viravam "arte só" em silêncio,
  // até com saldo ou cota no fim. Agora saldo, cota e chave sobem como erro; arquivo quebrado é pulado
  // antes de gastar; a falha do provedor volta como aviso com o motivo (falhou, motivo, aviso_da_acao).
  let falha: FalhaDaPrancha | null = null;
  const log = { trabalho_id: t.id, referencia_id: ref.id };
  if (!leitura || leitura.prancha || forcar) {
    // Leitura já guardada e o arquivo quebrado depois: não lê, mas avisa igual (a arte também não abre o arquivo).
    const aberta = await abrirImagemDaPrancha(() => imagemDaReferenciaCrua(ref), log);
    const imagem = aberta.imagem;
    if (aberta.falha) falha = aberta.falha;
    dimensoes = imagem ? dimensoesDoCabecalho(imagem.bytes) : null;
    // Sem leitura: lê quando não tem cara de arte única. Com `forcar`, lê de novo (a equipe pediu).
    if (imagem && (forcar || (!leitura && !pareceArteUnica(dimensoes)))) {
      const lida = await lerPranchaComMotivo(() => lerPrancha(t, ref, imagem, ch.userId), log);
      leuAgora = !!lida.leitura;
      if (lida.leitura) leitura = lida.leitura;
      if (lida.falha) falha = lida.falha;
    }
  }
  if (leitura && leitura.prancha && ref.storage_path) url = await urlAssinada(ref.storage_path).catch(nuloComLog("estudio-arte: url da prancha não assinada", log));
  const papeis = papeisDoTrabalho(t, ref.id);
  return json({
    referencia_id: ref.id,
    lida: !!leitura,
    leu_agora: leuAgora,
    prancha: leitura && leitura.prancha ? pranchaComAjustes(leitura, papeis) : null,
    papeis_da_equipe: papeis,
    parece_arte_unica: dimensoes ? pareceArteUnica(dimensoes) : null,
    dimensoes,
    url,
    ...camposDaFalhaDaPrancha(falha),
  });
}

/**
 * Variedade com memória (frente E; fidelidade-da-referencia.ts): as últimas
 * capas do cliente (as versões gravadas: referencias, molde_lido, modo,
 * fidelidade_referencia e variedade), principalmente as da mesma referência,
 * e o que variar agora, escolhido em código (sem IA). Sem o histórico (falha
 * de leitura), o bloco sai do mesmo jeito, sem o que já foi feito.
 */
async function variedadeDaCapa(
  t: Trabalho,
  fidelidade: FidelidadeDaReferencia,
  refId: string,
  molde: MoldeDaReferencia | null,
  paleta: MarcaParaDirecao["paleta"],
  temFoto: boolean,
): Promise<{ bloco: string; escolha: EscolhaDeVariedade; historico: { capas: number; mesma_referencia: number } }> {
  let trabalhos: { cards?: unknown }[] = [];
  try {
    const { data } = await servico()
      .from("estudio_trabalhos")
      .select("cards")
      .eq("client_id", t.client_id)
      .order("atualizado_em", { ascending: false })
      .limit(15);
    trabalhos = (data as { cards?: unknown }[] | null) ?? [];
  } catch (e) {
    registrarFalha("estudio-arte: histórico das capas não lido (variedade sem histórico)", e, { trabalho_id: t.id });
    trabalhos = [];
  }
  const historico = capasNoHistorico(trabalhos, refId);
  // Frente R3: o texto decorativo de fundo não é o título da referência.
  const titulo = blocosDeLeitura(molde).sort((a, b) => b.altura_da_letra - a.altura_da_letra)[0] ?? null;
  const escolha = escolherVariedade({
    fidelidade,
    historico,
    paleta,
    temPessoa: temFoto || !!(molde && molde.assunto && molde.assunto.tipo === "pessoa"),
    temFoto,
    soTipografia: !!molde && !molde.assunto && !temFoto,
    tituloDaReferencia: titulo,
  });
  const zt = zonaDaCaixa(titulo);
  const za = molde && molde.assunto ? zonaDaCaixa(molde.assunto) : null;
  const layout = [
    zt ? `título ${zt.texto}` : "",
    molde && molde.assunto ? `${molde.assunto.descricao || molde.assunto.tipo}${za ? ` ${za.texto}` : ""}${molde.assunto.enquadramento ? `, ${molde.assunto.enquadramento}` : ""}` : "",
  ].filter(Boolean).join("; ");
  return {
    bloco: blocoDaVariedade({ fidelidade, historico, escolha, layoutDaReferencia: layout || null }),
    escolha,
    historico: { capas: historico.length, mesma_referencia: historico.filter((h) => h.mesmaReferencia).length },
  };
}

/**
 * Anexo da logo para o gerador (dono, 26/09): a logo ACHATADA sobre um fundo
 * liso de contraste (a parte branca aparece) e a legenda com o texto exato
 * dela. Sem medida (a logo não abriu na análise), vai a transparente.
 */
async function anexoDaLogo(t: Trabalho, logo: LogoDoKit, nomeDaMarca: string, criadoPor: string, avisos?: string[]): Promise<{ imagem: ImagemEntrada; legenda: string; descricao: string | null; leitura: LeituraDaLogo | null }> {
  const clara = logo.medida ? logo.medida.clara : null;
  const achatada = clara === null ? null : await logoSobreContraste(logo.imagem.bytes, clara).catch(nuloComLog("estudio-arte: logo não achatada no fundo de contraste", { trabalho_id: t.id }));
  const leitura = await leituraDaLogo(t, { imagem: logo.imagem, achatada }, nomeDaMarca, criadoPor, avisos);
  return {
    imagem: achatada ? { bytes: achatada, mime: "image/png", nome: "logo-oficial.png" } : logo.imagem,
    legenda: legendaDaLogo({ clara, texto: leitura?.texto || null, comFundo: !!achatada }),
    descricao: descricaoDaLogo({ nome: nomeDaMarca, leitura, medida: logo.medida }),
    leitura,
  };
}

/** Transparência (27/09): o prompt enviado e as legendas dos anexos ficam na versão, para diagnóstico. */
const MAX_PROMPT_GRAVADO = 20_000;
function transparencia(prompt: string, legendas: string[], extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    prompt_enviado: prompt.length > MAX_PROMPT_GRAVADO ? `${prompt.slice(0, MAX_PROMPT_GRAVADO)} [cortado]` : prompt,
    prompt_caracteres: prompt.length,
    anexos_legendas: legendas.map((l) => texto(l, 600)),
    ...extra,
  };
}

type Referencia = {
  id: string;
  client_id: string;
  origem: string;
  workspace_node_id: string | null;
  url_origem: string | null;
  storage_path: string | null;
  leitura: string | null;
  tags: string[] | null;
  file_id?: string | null;
  /** identidade: arte da própria marca; tecnica: peça que ensina composição; global: banco da agência. */
  papel?: string | null;
};

/**
 * Bytes da referencia: copia no bucket mesa ou o proprio arquivo do workspace.
 * Anti-bug AB2 (26/09): pelo anexoLeve, o arquivo leve segue igual e o pesado
 * vira a cópia de 2048 px (anexo, molde e quadro da prancha abrem a cópia).
 */
async function imagemDaReferencia(ref: Referencia): Promise<ImagemEntrada> {
  // Frente FS (29/09): arquivo quebrado (PNG ou JPEG cortado, vazio) é pego antes de ir ao gerador ou ao
  // leitor: o provedor recusava o pedido INTEIRO. Erro com motivo; quem usa a referência como opcional avisa.
  const imagem = await imagemDaReferenciaCrua(ref);
  const defeito = defeitoDaImagem(imagem.bytes);
  if (defeito) {
    console.error("estudio-arte: referência com arquivo quebrado", { referencia_id: ref.id, defeito, bytes: imagem.bytes.byteLength });
    throw new ErroEstudio(422, "referencia_quebrada", `A imagem desta referência está com defeito: ${MOTIVOS_DO_ARQUIVO[defeito] ?? defeito}. Troque o arquivo da referência.`, { referencia_id: ref.id, defeito });
  }
  return imagem;
}

/** Bytes da referência sem conferir o arquivo (a prancha confere com o motivo dela). */
async function imagemDaReferenciaCrua(ref: Referencia): Promise<ImagemEntrada> {
  if (ref.storage_path) return await anexoLeve("mesa", ref.storage_path, `referencia-${ref.id.slice(0, 8)}`);
  if (ref.workspace_node_id) {
    const { data } = await servico()
      .from("workspace_nodes")
      .select("id, client_id, name, storage_path, mime")
      .eq("id", ref.workspace_node_id)
      .maybeSingle();
    const no = data as { client_id: string | null; name: string; storage_path: string | null } | null;
    if (!no || no.client_id !== ref.client_id || !no.storage_path) {
      throw new ErroEstudio(404, "referencia_sem_arquivo", "A imagem desta referência não está mais no workspace.");
    }
    return await anexoLeve("workspace", no.storage_path, `referencia-${ref.id.slice(0, 8)}`);
  }
  if (ref.file_id) {
    const { data } = await servico()
      .from("files")
      .select("client_id, storage_bucket, storage_path, file_url")
      .eq("id", ref.file_id)
      .maybeSingle();
    const f = data as { client_id: string; storage_bucket: string | null; storage_path: string | null; file_url: string | null } | null;
    const c = f && f.client_id === ref.client_id ? caminhoDoArquivo(f) : null;
    if (!c) throw new ErroEstudio(404, "referencia_sem_arquivo", "A arte desta referência não está mais em Arquivos.");
    return await anexoLeve(c.bucket, c.caminho, `arte-da-marca-${ref.id.slice(0, 8)}`);
  }
  throw new ErroEstudio(404, "referencia_sem_arquivo", "Esta referência não tem imagem guardada.");
}

/** Prompt efetivo do diretor: global ativo + complemento ativo do cliente. */
/**
 * 17/10: a base do diretor de arte e a do gerador de imagem (base-dos-agentes). A do gerador entra
 * para o diretor porque é ele quem escreve o pedido de imagem de cada lâmina (layout.imagem); o
 * texto que vai ao gerador continua só o promptDaLamina. Sem fichas, volta vazio.
 */
async function basesDoEstudio(clientId: string, pedido: string, referencia: { tipo: string; id: string }, criadoPor: string | null): Promise<string> {
  const [diretor, imagem] = await Promise.all([
    baseDoAgente(servico(), { agente: "estudio.diretor", clientId, pedido, teto: 5_000, tarefa: "estudio", referencia, criadoPor }),
    baseDoAgente(servico(), { agente: "estudio.imagem", clientId, pedido, teto: 3_000, tarefa: "estudio", referencia, criadoPor }),
  ]);
  return [
    diretor.bloco,
    imagem.bloco ? `PARA O PEDIDO DE IMAGEM DE CADA LÂMINA (layout.imagem), o que o gerador de imagem aprendeu:\n${imagem.bloco}` : "",
  ].filter(Boolean).join("\n\n");
}

async function promptDoDiretor(clientId: string): Promise<string> {
  const { data, error } = await servico()
    .from("agente_prompts")
    .select("client_id, conteudo, versao")
    .eq("agente", "diretor_arte")
    .eq("ativo", true)
    .or(`client_id.is.null,client_id.eq.${clientId}`);
  if (error) throw new ErroEstudio(503, "prompt_indisponivel", "Não foi possível ler o prompt do diretor de arte.");
  const linhas = (data as { client_id: string | null; conteudo: string }[] | null) ?? [];
  const global = linhas.find((l) => l.client_id === null)?.conteudo?.trim();
  if (!global) throw new ErroEstudio(409, "prompt_global_ausente", "O prompt global do diretor de arte não está ativo.");
  const complemento = linhas.find((l) => l.client_id === clientId)?.conteudo?.trim();
  return complemento ? `${global}\n\nCOMPLEMENTO DESTE CLIENTE\n\n${complemento}` : global;
}

async function memoriaDoDiretor(clientId: string): Promise<{ tipo: string; texto: string; origem: string }[]> {
  const { data } = await servico()
    .from("agente_memoria")
    .select("tipo, texto, origem")
    .eq("client_id", clientId)
    .eq("agente", "diretor_arte")
    .eq("ativa", true)
    .order("criado_em", { ascending: false })
    .limit(30);
  return ((data as { tipo: string; texto: string; origem: string }[] | null) ?? []).map((m) => ({ ...m, texto: texto(m.texto, 400) }));
}

/**
 * Regras da marca aprendidas com este cliente, em texto para o prompt (pedido
 * do dono em 25/09: "aprender com os ajustes que eu peço, memória por
 * cliente"). Vem do cérebro do cliente (_shared/cerebro-do-cliente.ts: junta
 * a memória do diretor, as reprovações com o comentário e o resto, sem
 * repetir, com teto de tamanho), nas áreas do diretor de arte. Se o cérebro
 * não responder, a memória do diretor (agente_memoria) direto, mais recente
 * primeiro. Vazio quando o cliente ainda não ensinou nada.
 */
async function preferenciasDaArte(clientId: string, memoria?: { tipo: string; texto: string; origem: string }[]): Promise<string> {
  try {
    const leitura = await lerCerebro(servico(), clientId);
    const r = resumoParaPrompt(leitura.fatos, {
      areas: AREAS_DO_AGENTE.diretor_arte,
      limite: 1600,
      titulo: "REGRAS DA MARCA APRENDIDAS COM ESTE CLIENTE (pedidos de ajuste da equipe e reprovações do cliente; valem como regra da marca, acima do padrão de design e abaixo do texto exato, da paleta e da logo)",
    });
    if (r.texto) return r.texto;
  } catch (e) {
    registrarFalha("estudio-arte: cérebro do cliente não lido (vale a memória do diretor)", e, { client_id: clientId });
    // cérebro fora do ar: a memória do diretor abaixo
  }
  return blocoDasPreferencias(memoria ?? await memoriaDoDiretor(clientId));
}

/** Mesmo cabeçalho das regras aprendidas (preferenciasDaArte), para o bloco do diretor. */
const TITULO_DAS_REGRAS_APRENDIDAS = "REGRAS DA MARCA APRENDIDAS COM ESTE CLIENTE (pedidos de ajuste da equipe e reprovações do cliente; valem como regra da marca, acima do padrão de design e abaixo do texto exato, da paleta e da logo)";

/**
 * Frente H (25/09): o diretor de arte lê o cérebro E o dossiê atual do
 * cliente (docs/cerebro/AGENTES.md, ponto 3.1), numa leitura só
 * (contextoParaAgente, área arte com foto). Sem cérebro, as regras vêm da
 * memória do diretor como antes; sem dossiê, só as regras. `usouCerebro` diz
 * se o resumo do cérebro entrou (aí a lista crua da memória pode sair do JSON).
 */
async function cerebroEDossieDoDiretor(
  clientId: string,
  memoria?: { tipo: string; texto: string; origem: string }[],
  tipo?: string | null,
): Promise<{ texto: string; usouCerebro: boolean }> {
  // Frente AP (27/09): o que funcionou nas entregas deste cliente, no fim (vazio sem entrega).
  const entregasP = blocoParaODiretor(clientId, tipo).catch((e) => (registrarFalha("estudio-arte: padrões das entregas não lidos", e, { client_id: clientId }), ""));
  const comEntregas = async (texto: string) => [texto, await entregasP].filter(Boolean).join("\n\n");
  try {
    const r = await contextoParaAgente(servico(), clientId, "arte", {
      areas: AREAS_DO_AGENTE.diretor_arte,
      limiteCerebro: 1600,
      limiteDossie: 3000,
      tituloCerebro: TITULO_DAS_REGRAS_APRENDIDAS,
    });
    if (r.cerebro) return { texto: await comEntregas(r.texto), usouCerebro: true };
    const regras = blocoDasPreferencias(memoria ?? await memoriaDoDiretor(clientId));
    const dossie = r.dossie ? `DOSSIÊ ATUAL DO CLIENTE (fatos do painel; vazio não quer dizer que não existe)\n${r.dossie}` : "";
    return { texto: await comEntregas([regras, dossie].filter(Boolean).join("\n\n")), usouCerebro: false };
  } catch (e) {
    registrarFalha("estudio-arte: cérebro e dossiê não lidos (vale a memória do diretor)", e, { client_id: clientId });
    return { texto: await comEntregas(await preferenciasDaArte(clientId, memoria).catch((e2) => (registrarFalha("estudio-arte: regras do cliente não lidas", e2, { client_id: clientId }), ""))), usouCerebro: false };
  }
}

/** Base de marketing do diretor (anti-genérico, voz, revisão de marca, CTA), com teto; vai logo depois de CONHECIMENTO_DIRETOR. */
const CONHECIMENTO_DA_DIRECAO = conhecimentoEstudioPara("direcao").texto;
/** Títulos, CTA e anti-genérico para a legenda final, com teto. */
const CONHECIMENTO_DA_LEGENDA = conhecimentoEstudioPara("legenda").texto;

/** Marca pronta para o compositor: kit, fontes, contexto consolidado e nome. */
/** A marca do Estúdio livre sem cliente: nenhuma (sem logo, paleta, fontes nem tom de cliente). */
const MARCA_LIVRE: MarcaParaDirecao = { nomeCliente: "Arte livre (sem marca)", paleta: [], estilo: null, regras: null, fontes: [], tipografiaCitada: null, tomDeVoz: null, temLogo: false };

async function marcaDoCliente(clientId: string, kit?: Kit, fontes?: Fonte[], alvo?: AlvoDaMarca): Promise<MarcaParaDirecao> {
  if (alvoSemMarca(alvo)) return MARCA_LIVRE;
  const [k, f, contextoDoCliente, perfil, daMarca] = await Promise.all([
    kit === undefined ? lerKit(clientId, alvo) : Promise.resolve(kit),
    fontes === undefined ? lerFontes(clientId, alvo) : Promise.resolve(fontes),
    lerContextoConsolidado(servico(), clientId),
    servico().from("profiles").select("company_name, full_name").eq("id", clientId).maybeSingle(),
    marcaDe(clientId, alvo),
  ]);
  // Marca por projeto (Acerbi e CME): tom e contexto da marca por cima; o nome é o da marca que não é a principal.
  const contexto = contextoComMarca(contextoDoCliente, daMarca);
  const p = perfil.data as { company_name: string | null; full_name: string | null } | null;
  return {
    nomeCliente: daMarca && !daMarca.principal ? texto(daMarca.nome, 120) : texto(p?.company_name || p?.full_name || "cliente", 120),
    paleta: Array.isArray(k?.paleta) ? k!.paleta as MarcaParaDirecao["paleta"] : [],
    estilo: k?.estilo ?? null,
    regras: k?.regras ?? null,
    fontes: f.map((x) => ({ nome: x.nome, papel: x.papel })),
    tipografiaCitada: contexto.tipografia ?? null,
    tomDeVoz: contexto.tom_de_voz ?? null,
    temLogo: !!(k?.logo_path || k?.logo_file_id),
  };
}

// ------------------------------------------------ acervo de imagens reais

type ImagemAcervo = {
  id: string;
  client_id: string;
  storage_bucket: string;
  storage_path: string;
  nome: string;
  pasta: string | null;
  categoria: string | null;
  tags: string[] | null;
  descricao: string | null;
  /** Gerada por IA (Mesa Foto): nunca conta como foto real na escolha automática. */
  gerada?: boolean | null;
};

const CAMPOS_ACERVO = "id, client_id, storage_bucket, storage_path, nome, pasta, categoria, tags, descricao, gerada";

/**
 * Acervo ativo do cliente para o diretor escolher a foto de cada lâmina (sem
 * custo). Frente AE (28/09): com marca (Acerbi e CME), só as fotos dela
 * (etiqueta marca:<id>; sem etiqueta, só na principal), para o diretor não
 * pôr a foto de uma marca na arte da outra.
 */
async function lerAcervo(clientId: string, limite = 60, marca: MarcaLeve | null = null): Promise<ImagemAcervo[]> {
  const { data } = await servico()
    .from("cliente_imagens")
    .select(CAMPOS_ACERVO)
    .eq("client_id", clientId)
    .eq("ativa", true)
    // neq sozinho descartava as fotos ainda sem categoria (NULL); arte pronta e logo não servem de base.
    .or("categoria.is.null,categoria.not.in.(logo,arte)")
    .order("atualizado_em", { ascending: false })
    .limit(marca ? limite * 2 : limite);
  return ((data as ImagemAcervo[] | null) ?? []).filter((f) => fotoDaMarca(f.tags, marca)).slice(0, limite);
}

async function imagensDoAcervo(clientId: string, ids: string[]): Promise<ImagemAcervo[]> {
  const validos = ids.filter((i) => UUID.test(i)).slice(0, 8);
  if (!validos.length) return [];
  const { data } = await servico().from("cliente_imagens").select(CAMPOS_ACERVO).eq("client_id", clientId).in("id", validos);
  const achadas = (data as ImagemAcervo[] | null) ?? [];
  return validos.map((i) => achadas.find((a) => a.id === i)).filter(Boolean) as ImagemAcervo[];
}

const resumoDaFoto = (a: ImagemAcervo) =>
  texto([a.descricao, a.categoria ? `categoria ${a.categoria}` : "", a.pasta ? `pasta ${a.pasta}` : ""].filter(Boolean).join("; ") || a.nome, 400);

/**
 * Foto real já no formato da lâmina (1088 x 1360 por padrão; o criativo de
 * anúncio passa o tamanho do formato), recortada pelo foco da foto. A foto
 * chega reduzida inteira (contain, sem cortar: o "cover" pelo centro
 * decapitava quem estava no alto de uma foto de Reels) e o recorte com foco é
 * feito aqui.
 */
async function fotoRealNaLamina(a: ImagemAcervo, largura = LARGURA_LAMINA, altura = ALTURA_LAMINA): Promise<Uint8Array> {
  return await fotoDoBucketNaLamina(a.storage_bucket, a.storage_path, largura, altura);
}

/**
 * Foto reduzida inteira (contain em 2000 x 2500, sem cortar). As fotos da
 * Mesa Foto chegam a 4K: decodificar o original aqui estourava o limite de
 * CPU da função. Desde 26/09 sem a transformação do Storage (cota estourada):
 * vem a cópia média de 2048 px gravada pelo painel ao lado do original
 * (aceita até 5% acima da caixa, sem abrir de novo) ou o original reduzido
 * aqui quando é pequeno o bastante (imagem-reduzida.ts). "cabe: false" traz o
 * original sem reduzir, o mesmo caminho de quando a transformação falhava.
 * Null: nada legível (quem chama baixa o original e responde o erro certo).
 *
 * Anti-bug AB2 (26/09): sem a cópia ao lado e com o original caro de abrir
 * aqui (acima de 6 MP), a cópia é pedida à copias-leves e a mesma redução
 * roda de novo, achando a cópia. "cabe: false" só sobra quando nem a cópia
 * deu (acima de 16 MP ou falha); aí fotoDoBucketNaLamina não abre o original.
 */
async function baixarReduzida(bucket: string, caminho: string): Promise<ResultadoDaReducao | null> {
  return await comCopiaLeve(bucket, caminho, async () => await reduzidaSemTransformacao(servico(), bucket, caminho, 2000, 2500, { folga: 1.05, maxBytes: MAX_BYTES_IMAGEM }));
}

/** Foto (do acervo ou trazida pela equipe) no formato da lâmina, recortada pelo foco. */
async function fotoDoBucketNaLamina(bucket: string, caminho: string, largura = LARGURA_LAMINA, altura = ALTURA_LAMINA): Promise<Uint8Array> {
  const reduzida = await baixarReduzida(bucket, caminho);
  // Anti-bug AB2: sem cópia, o original só abre aqui até o teto de pixels (25 MP estourava a CPU); acima, erro claro.
  if (reduzida && destinoDaReducao(reduzida, MAX_PIXELS_REDUCAO_NA_FUNCAO) === "grande_demais") {
    throw new ErroEstudio(413, "foto_grande_demais", `A foto desta lâmina tem ${textoDoTamanho(reduzida)} e não pôde ser reduzida agora. Tente de novo em instantes; se continuar, use uma versão menor da foto (até 4000 x 4000 px).`);
  }
  return await fotoNaLamina(reduzida ? reduzida.bytes : await baixar(bucket, caminho), largura, altura);
}

/**
 * Foto de pessoa ou objeto anexada ao gerador como é (reduzida quando dá, sem
 * decodificar aqui). Anti-bug AB2 (26/09): várias por lâmina (fotos do rosto,
 * elementos no replicar), então só reduz aqui o que é barato (1,5 MP); acima,
 * a cópia leve (a gravada ou pedida à copias-leves). Sem cópia, o original até
 * 12 MB vai como está; acima, erro claro (quem chama deixa a foto de fora).
 */
async function imagemReduzida(bucket: string, caminho: string, nome: string): Promise<ImagemEntrada> {
  const reduzida = await comCopiaLeve(bucket, caminho, async () => await reduzidaSemTransformacao(servico(), bucket, caminho, 2000, 2500, { folga: 1.05, maxBytes: MAX_BYTES_IMAGEM, maxPixels: MAX_PIXELS_REDUZIR_ANEXO }));
  if (reduzida && !reduzida.cabe && reduzida.bytes.byteLength > MAX_BYTES_ANEXO_SEM_COPIA) {
    throw new ErroEstudio(413, "imagem_grande_demais", `A foto ${nome} (${textoDoTamanho(reduzida)}) é grande demais para enviar ao gerador. Use uma versão menor, com até 4000 px de lado.`);
  }
  if (reduzida) return { bytes: reduzida.bytes, mime: reduzida.mime, nome: `${nomeSeguro(nome)}.${extensaoDe(reduzida.mime)}` };
  return await baixarImagem(bucket, caminho, nome);
}

/**
 * Bytes do recorte (PNG sem fundo) que recorteNaCaixa abre aqui (anti-bug AB2,
 * 26/09). O recorte tem o tamanho da foto de onde saiu (até 25 MP) e abrir o
 * arquivo cru estourava a CPU. Vai a cópia média em PNG (2048 px, a gravada ou
 * pedida à copias-leves; a de JPEG perderia o recorte); sem ela, o arquivo cru
 * até 2048 px, como antes, ou até o teto de pixels. Acima, erro claro.
 */
async function bytesDoRecorte(caminho: string): Promise<Uint8Array> {
  const pronta = await copiaMediaGravada("mesa", caminho, true);
  if (pronta) return pronta.bytes;
  let cru: Uint8Array | null = null;
  try {
    cru = await baixar("mesa", caminho);
  } catch (e) {
    if (!(e instanceof ErroEstudio) || e.status !== 413) throw e;
  }
  const d = cru ? dimensoesDoCabecalho(cru) : null;
  if (cru && d && Math.max(d.largura, d.altura) <= LADO_MEDIA) return cru;
  const nova = (await pedirCopiaLeve("mesa", caminho)) ? await copiaMediaGravada("mesa", caminho, true) : null;
  if (nova) return nova.bytes;
  if (cru && abreAqui(d, MAX_PIXELS_REDUCAO_NA_FUNCAO)) return cru;
  throw new ErroEstudio(413, "recorte_grande_demais", `A foto sem fundo desta lâmina (${textoDoTamanho(d)}) é grande demais para usar agora. Tente de novo em instantes; se continuar, tire o fundo de uma versão menor da foto (até 4000 x 4000 px).`);
}

async function modeloDoPapel(papel: "diretor_arte" | "leitura" | "imagem"): Promise<ModeloIa> {
  const m = await modeloPadrao(papel);
  if (!m) throw new ErroEstudio(503, "modelo_padrao_ausente", `O catálogo não tem modelo padrão ativo para ${papel}.`);
  return m;
}

/** Primeiro nivel de raciocinio aceito pelo modelo, na ordem de preferencia. */
function raciocinioPara(m: ModeloIa, preferidos: string[]): string | undefined {
  const aceitos = m.raciocinio ?? [];
  return preferidos.find((r) => aceitos.includes(r));
}

// ------------------------------------------------------- item da agenda

type Tarefa = {
  id: string;
  project_id: string;
  title: string;
  description: string | null;
  delivery_type: string;
  due_date: string | null;
  deleted_at: string | null;
};

type ItemDaAgenda = {
  tarefa: Tarefa;
  clientId: string;
  projeto: { id: string; name: string };
  post: { id: string; title: string; objective: string | null; default_caption: string | null; content_type: string } | null;
  itemProposta: Record<string, unknown> | null;
};

async function lerItemDaAgenda(taskId: string): Promise<ItemDaAgenda> {
  if (!UUID.test(taskId)) throw new ErroEstudio(400, "item_invalido", "Item da agenda inválido.");
  const db = servico();
  const { data: t } = await db
    .from("tasks")
    .select("id, project_id, title, description, delivery_type, due_date, deleted_at")
    .eq("id", taskId)
    .maybeSingle();
  const tarefa = t as Tarefa | null;
  if (!tarefa || tarefa.deleted_at) throw new ErroEstudio(404, "item_inexistente", "Item da agenda não encontrado.");
  const { data: p } = await db.from("projects").select("id, name, client_id, deleted_at").eq("id", tarefa.project_id).maybeSingle();
  const projeto = p as { id: string; name: string; client_id: string; deleted_at: string | null } | null;
  if (!projeto || projeto.deleted_at) throw new ErroEstudio(404, "projeto_inexistente", "O projeto deste item não foi encontrado.");

  // Post editorial atual do item, pela mesma regra de
  // editorial_current_post_id_for_task (a funcao nao e exposta a RPC):
  // ligado pela tarefa, nao arquivado, em producao e sem revisao mais nova.
  let post: ItemDaAgenda["post"] = null;
  const { data: ligacoes } = await db
    .from("editorial_post_internal")
    .select("post_id, revision_of_post_id")
    .eq("task_id", taskId);
  const links = (ligacoes as { post_id: string; revision_of_post_id: string | null }[] | null) ?? [];
  if (links.length) {
    const revisados = new Set(links.map((l) => l.revision_of_post_id).filter(Boolean));
    const { data: posts } = await db
      .from("editorial_posts")
      .select("id, title, objective, default_caption, content_type, created_at")
      .in("id", links.map((l) => l.post_id))
      .is("archived_at", null)
      .in("production_status", ["draft", "production", "ready"])
      .order("created_at", { ascending: false });
    const candidato = ((posts as ItemDaAgenda["post"][] | null) ?? []).find((x) => x && !revisados.has(x.id));
    post = candidato ?? null;
  }

  // Item detalhado pelo estrategista (roteiro de cada card), quando o item
  // nasceu de uma proposta gravada. O agente do calendario grava o task_id em
  // cada item ao gravar na agenda; a busca e so por ele, nunca por posicao.
  let itemProposta: Record<string, unknown> | null = null;
  const { data: propostas } = await db
    .from("calendario_propostas")
    .select("itens")
    .eq("client_id", projeto.client_id)
    .contains("task_ids", [taskId])
    .eq("status", "gravada")
    .order("criado_em", { ascending: false })
    .limit(1);
  const proposta = ((propostas as { itens: unknown }[] | null) ?? [])[0];
  if (proposta && Array.isArray(proposta.itens)) {
    const itens = proposta.itens as Record<string, unknown>[];
    itemProposta = itens.find((i) => i && typeof i === "object" && i.task_id === taskId) ?? null;
  }

  return { tarefa, clientId: projeto.client_id, projeto: { id: projeto.id, name: projeto.name }, post, itemProposta };
}

// ------------------------------------------------------------- preparar

const ZONAS_TEXTO = ["topo-esquerda", "topo-centro", "centro-esquerda", "centro", "base-esquerda", "base-centro", "base-direita", "coluna-esquerda", "coluna-direita"];

const ESQUEMA_DIRECAO = {
  nome: "direcao_de_arte",
  schema: {
    type: "object",
    additionalProperties: false,
    required: ["conceito", "fio_visual", "carrossel_infinito", "cards", "avisos_para_a_equipe", "marcas_reais", "pessoas_reais", "paginas_reais", "fontes_da_pesquisa"],
    properties: {
      // 02/10: marcas de outras empresas na peça (logo colada pelo código) e as fontes da pesquisa (vazios fora do mundo real).
      ...CAMPOS_DO_MUNDO_REAL,
      conceito: { type: "string" },
      fio_visual: { type: "string" },
      carrossel_infinito: { type: "boolean" },
      // Frente AG: o que faltou no pedido, o que conflita com a marca ou a campanha e o que não deu para fazer.
      avisos_para_a_equipe: { type: "array", items: { type: "string" } },
      cards: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["ordem", "funcao", "blocos", "layout", "evitar", "imagem_acervo"],
          properties: {
            ordem: { type: "integer" },
            imagem_acervo: { type: "string" },
            funcao: { type: "string", enum: ["capa", "conteudo", "cta"] },
            blocos: {
              type: "array",
              items: {
                type: "object",
                additionalProperties: false,
                required: ["papel", "texto"],
                properties: {
                  papel: { type: "string", enum: ["headline", "subtitulo", "apoio", "numero", "cta", "selo"] },
                  texto: { type: "string" },
                },
              },
            },
            layout: {
              type: "object",
              additionalProperties: false,
              required: ["zona_texto", "alinhamento", "imagem", "ponto_focal", "fundo", "tratamento", "cor_fundo", "cor_texto", "cor_destaque"],
              properties: {
                zona_texto: { type: "string", enum: ZONAS_TEXTO },
                alinhamento: { type: "string", enum: ["esquerda", "centro", "direita"] },
                imagem: { type: "string" },
                ponto_focal: { type: "string" },
                fundo: { type: "string" },
                tratamento: { type: "string" },
                cor_fundo: { type: "string" },
                cor_texto: { type: "string" },
                cor_destaque: { type: "string" },
              },
            },
            evitar: { type: "string" },
          },
        },
      },
    },
  },
};

const INSTRUCOES_DIRECAO = `COMO ENTREGAR A DIREÇÃO (regras técnicas do estúdio)

Um gerador de imagem desenha cada lâmina INTEIRA numa imagem só, texto incluído. O estúdio monta o prompt final em código a partir do que você devolver, já com a área útil, as margens do grid, os tamanhos de letra, a paleta e as fontes da marca. Por isso você decide só o essencial, com precisão:

- conceito: a ideia visual do conjunto em até 3 frases.
- fio_visual: a IDENTIDADE que se repete em TODAS as lâminas para o carrossel ser uma série só, em 2 a 5 frases concretas: a paleta e a função de cada cor, o tratamento de foto e a luz (hora, temperatura, grão), o tema visual quando houver (data, campanha, hype) e o SISTEMA GRÁFICO da capa que as outras lâminas repetem (linhas e fios, formas, cantos, textura, caixa e peso da headline, onde fica o destaque). O fio NÃO é a mesma pessoa nem o mesmo cenário: a cena muda a cada lâmina. Se as artes já publicadas da marca têm uma protagonista real (a dona, a equipe), ela pode aparecer; cenário, roupa, luz e enquadramento mudam em relação aos posts anteriores (veja \`variar_agora\`).
- carrossel_infinito: siga \`item.carrossel_infinito_pedido\` quando vier (a equipe decidiu no começo). Verdadeiro: o conjunto é UMA cena panorâmica que atravessa as lâminas (o fundo de uma continua na outra); escreva cada layout.imagem como o trecho seguinte da mesma cena, da esquerda para a direita.
- cards: uma entrada por lâmina, na ordem do roteiro. Post único tem um card só. Quantidade pelo conteúdo: o mínimo que conta a história inteira, em geral 4 a 6 lâminas; 7 ou mais só quando o conteúdo pede (lista longa, passo a passo). Menos lâminas custa menos. Se \`item.quantidade_de_laminas_pedida\` vier, use exatamente essa quantidade.
  - funcao: capa, conteudo ou cta (o último card de carrossel é cta).
  - blocos: o texto da lâmina dividido por papel, na ordem de leitura: headline (a frase dominante, curta, quebrada por sentido com \\n), subtitulo, apoio, numero (quando um número é o protagonista), cta, selo. No máximo 3 níveis de hierarquia. Texto exatamente como vai aparecer, com acentos, sem travessão.
  - layout.zona_texto: onde fica o bloco de texto (topo-esquerda, topo-centro, centro-esquerda, centro, base-esquerda, base-centro, base-direita, coluna-esquerda, coluna-direita). Varie entre as lâminas do miolo: lâminas seguidas não repetem a zona nem o lado (esquerda, direita, topo, base, centro); a continuidade vem da tipografia e da identidade da série, não da posição.
  - layout.alinhamento: esquerda na maioria dos casos; centro só em peça curta e simétrica de propósito.
  - layout.imagem: a imagem concreta DESTA lâmina, a que mostra o que o texto dela diz (o objeto, o detalhe, a tela real da ferramenta, o número em gráfico, o produto, a situação, o antes e depois, a logo da marca citada), com enquadramento e luz. Nunca a mesma imagem, pessoa, objeto ou cenário de outra lâmina, e nunca a da capa.
  - layout.ponto_focal: o que domina a lâmina e onde fica.
  - layout.fundo: o que ocupa o fundo e como o texto ganha área calma.
  - layout.tratamento: técnica de composição da base de conhecimento aplicada nesta lâmina (planos, recorte, escala, espaço negativo).
  - layout.cor_fundo, cor_texto, cor_destaque: hex da paleta da marca (string vazia se não houver paleta). cor_fundo da cor principal só quando o fundo é painel ou cor lisa; com foto ou cena real, um neutro da paleta. Siga \`variar_agora\` (o que as últimas peças deste cliente já usaram).
  - evitar: o que não pode acontecer nesta lâmina (repetição de lâmina anterior, elemento genérico, cor fora da paleta).
  - imagem_acervo: o id de uma foto REAL do cliente em \`acervo\` que serve de base para esta lâmina (ambiente, antes e depois, equipe, produto), ou string vazia. A foto é usada como está, sem ser refeita: escolha só quando ela combina com o texto e tem área calma para o texto na zona escolhida. Nunca a mesma foto em duas lâminas. Prefira foto real a imagem inventada sempre que houver uma boa.

NARRATIVA E CONTINUIDADE (obrigatório)
- Carrossel é uma história só, nunca frases picotadas: a capa abre uma tensão, cada lâmina avança um passo e prepara a seguinte (conectivos, continuidade de sentido), o final resolve e chama para a ação.
- Série com identidade, cenas que avançam: repete-se o SISTEMA (fio_visual); a IMAGEM de cada lâmina é nova e complementa a anterior. Alterne o tipo: pessoa em ação, detalhe em close, tela real, número ou gráfico, produto, cena ampla, lâmina tipográfica. Nunca duas lâminas seguidas com o mesmo sujeito ou tipo de imagem; pessoa protagonista em no máximo 2 lâminas, em situações diferentes; nada da capa (foto, pessoa, objeto, cenário) volta com outro ângulo.
- A capa (de carrossel ou de post estático) existe para PARAR A ROLAGEM: gancho de até 7 palavras que gera curiosidade ou identificação, a maior headline do conjunto em peso black com a palavra-chave na cor de destaque, e um elemento visual forte e inesperado (escala, recorte ousado, rosto ou olhar, gesto em ação, objeto real do tema), sempre na paleta e no tratamento da série. Nunca escureça a imagem para criar destaque, e nunca ponha fundo da mesma cor da logo. Zona da capa pela foto: esquerda quando o sujeito está à direita; topo-centro ou centro quando o sujeito está no centro ou embaixo.
- Nunca escreva o nome da marca no texto das lâminas; a marca aparece pela logo oficial, que o gerador DESENHA junto com a arte na capa e no fechamento (vale sobre qualquer regra anterior de logo aplicada por código): pense o lugar dela na composição (junto do bloco de texto, no mesmo eixo, ou onde o ponto focal pedir), num tamanho que se lê de longe, e nunca peça caixa, cartão ou fundo branco para ela.
- Formato: \`item.formato_da_arte\` diz o quadro (4:5, 3:4, 1:1 ou 9:16); pense a composição nele (no 9:16 o texto fica longe dos 14% de cima e dos 20% de baixo; no 1:1 a capa perde as laterais na grade do perfil).
- As regras da marca aprendidas com este cliente (no fim do sistema, quando houver) valem acima da sua preferência: aplique sem que peçam de novo.
- Se \`pedido_da_equipe\` vier preenchido, refaça a direção atendendo o pedido e mantenha o que ele não manda mudar da \`direcao_atual\`.
- O PEDIDO DA EQUIPE É A FONTE DA VERDADE (\`pedido_da_equipe\`, \`item.pedido_avulso\`): o que ele pede entra, mesmo contra a campanha; nunca o oposto. Nada de preço, prazo, loja ou promessa inventados.
- avisos_para_a_equipe: 0 a 4 frases curtas (dado que faltou, conflito, dúvida).
- Se \`item.campanha\` vier, o conteúdo é de uma campanha: siga o tema visual, as cores de apoio, os elementos e o tom da campanha, sempre dentro da marca; o fio_visual inclui o tema da campanha. O briefing (produto em foco, oferta, mensagem central) guia a escolha das imagens; as fotos em \`item.campanha.imagens_da_campanha\` também estão no \`acervo\`.
- Se o plano indicar foto para a lâmina (\`item.campanha.pecas_do_plano\`, pela ordem da lâmina), use imagem_acervo = esse id nessa lâmina (com uso "elemento", descreva em layout.imagem o produto da foto na cena). No carrossel contínuo deixe imagem_acervo vazio: a cena é o panorama.

Seja específico e curto: cada campo em uma ou duas frases.`;

/**
 * 17/10: as últimas peças do Estúdio que o cliente aprovou (entrega aprovada ou agendada), em texto curto: a régua
 * de qualidade e de gosto do cliente para o diretor. Sem marca no filtro: a direção já é da marca do item.
 */
async function carrosseisAprovados(clientId: string, exceto: string | null): Promise<Array<Record<string, unknown>>> {
  const { data, error } = await servico()
    .from("estudio_trabalhos")
    .select("id, direcao, atualizado_em")
    .eq("client_id", clientId)
    .in("entrega_status", ["aprovado", "agendado"])
    .order("atualizado_em", { ascending: false })
    .limit(8);
  if (error) throw error;
  return ((data ?? []) as Array<{ id: string; direcao: Direcao | null }>)
    .filter((t) => t.id !== exceto && t.direcao && Array.isArray(t.direcao.cards) && t.direcao.cards.length)
    .slice(0, 5)
    .map((t) => ({
      conceito: texto(t.direcao!.conceito, 300) || null,
      identidade: texto(t.direcao!.fio_visual, 300) || null,
      laminas: t.direcao!.cards.slice(0, 7).map((c) => ({ funcao: c.funcao, texto: texto(c.texto_exato, 90), imagem: texto(c.layout?.imagem ?? c.ilustracao, 160) || null })),
    }));
}

/** 17/10 (dono: "nada colado por cima"): a foto exata do Ajustar é reproduzida pelo gerador, não colada. */
const COLAR_FOTO_EXATA_NO_AJUSTE = false;

/** 17/10: vai na mensagem (não no sistema): o sistema do diretor tem teto e fica no cache do provedor. */
const REPERTORIO_E_MISTURA = `REPERTÓRIO E MISTURA (17/10, dono: "não repetir igual o arsenal, mas juntar detalhes que foram usados em um estilo com outro, para diversificar sem sair do gosto e das referências")
- A base de conhecimento, as referências de técnica, os perfis do Instagram, as artes já publicadas da marca, os \`carrosseis_aprovados_pelo_cliente\` (a régua de qualidade e gosto dele) e o acervo são REPERTÓRIO, não molde: em cada peça combine detalhes de duas ou mais fontes (o recorte de uma, o grid de outra, a escala de título de uma terceira) dentro do kit da marca.
- Nunca reproduza igual uma arte anterior, um post de referência ou um modelo da base; o resultado tem que parecer da marca e ser novo.
- (29/10) Referência é ESTILO: os objetos, cenários, produtos e pessoas de cada lâmina saem do TEMA deste conteúdo e do nicho do cliente, com elementos reais e reconhecíveis (produtos, ambientes, interfaces e componentes de verdade). Com duas ou mais referências, combine o melhor de cada uma. No carrossel, a capa abre um mundo temático e cada lâmina seguinte continua nele com um elemento novo até o fim (nada genérico, nada repetido).`;

type ModoDirecao = "diretor" | "roteiro";

function cardsDoDiretor(
  bruto: unknown,
  postUnico: boolean,
  marca: MarcaParaDirecao,
  conceito: string,
  infinito: boolean,
  levaLogoFn: (ordem: number, total: number) => boolean,
  acervoValido: Set<string> = new Set(),
  fioVisual: string | null = null,
): CardDirecao[] {
  const lista = (Array.isArray(bruto) ? bruto : []) as Record<string, any>[];
  const base = lista
    .filter((c) => c && Array.isArray(c.blocos) && c.blocos.some((b: any) => texto(b?.texto)))
    .sort((a, b) => num(a.ordem) - num(b.ordem))
    .slice(0, postUnico ? 1 : MAX_CARDS);
  const total = base.length;
  const fotosUsadas = new Set<string>();
  const cards = base.map((c, i) => {
    const ordem = i + 1;
    const funcao = ordem === 1 ? "capa" : ordem === total && total > 1 ? "cta" : (c.funcao === "cta" ? "cta" : "conteudo");
    // Frente AG: bloco que é só o nome da marca sai (a marca aparece pela logo; em 28/09 "STOP" e "INFORMÁTICA" viraram texto).
    const blocos = blocosSemNomeDaMarca(
      (c.blocos as any[])
        .map((b) => ({ papel: b?.papel, texto: texto(b?.texto, 600) }))
        .filter((b) => b.texto) as BlocoTexto[],
      palavrasDaMarca([marca.nomeCliente]),
    ).blocos;
    const layout = normalizarLayout(c.layout, funcao, ordem, total);
    const card: CardDirecao = {
      ordem,
      funcao,
      texto_exato: blocos.map((b) => b.texto).join("\n"),
      blocos,
      layout,
      evitar: texto(c.evitar, 600),
      composicao: resumoDaComposicao(layout),
      ilustracao: layout.imagem,
      prompt_imagem: "",
    };
    // Foto real do acervo: só id conhecido e nunca a mesma foto em duas lâminas.
    const foto = texto(c.imagem_acervo, 64);
    if (foto && acervoValido.has(foto) && !fotosUsadas.has(foto)) {
      fotosUsadas.add(foto);
      card.imagens_ids = [foto];
    }
    return card;
  });
  for (const card of cards) {
    card.prompt_imagem = promptDaLamina(card, marca, {
      total,
      carrosselInfinito: infinito && total > 1,
      levaLogo: levaLogoFn(card.ordem, total),
      conceito,
      anteriores: imagensAnteriores(cards, card.ordem),
      fioVisual,
    });
  }
  return cards;
}

/** O que as lâminas anteriores já mostram, para a lâmina atual não repetir. */
function imagensAnteriores(cards: CardDirecao[], ordem: number): string[] {
  return cards
    .filter((c) => c.ordem < ordem)
    .map((c) => texto(c.layout?.imagem || c.ilustracao, 160))
    .filter(Boolean)
    .slice(-4);
}

/**
 * Criativo de anúncio: a direção já vem pronta da mesa-ads (diretor com o
 * conhecimento de ads), então preparar não chama o diretor nem lê a agenda
 * (o trabalho 'ads' em geral não tem task_id). Devolve o trabalho como está.
 */
async function prepararAnuncio(ch: Chamador, t: Trabalho, corpo: Record<string, unknown>) {
  await garantirAcesso(ch, t.client_id);
  if (!t.direcao.cards.length) {
    throw new ErroEstudio(409, "anuncio_sem_direcao", "Este criativo ainda não tem direção. Produza os criativos pela Mesa Ads.");
  }
  return json({
    trabalho: t,
    custo_usd: 0,
    saldo_usd: null,
    reserva_usada: null,
    modo: "existente",
    aviso: texto(corpo.instrucao, 2000)
      ? "A direção do criativo de anúncio vem da Mesa Ads e não foi refeita. Para mudar a peça, use o ajuste do card."
      : null,
  });
}

async function preparar(ch: Chamador, corpo: Record<string, unknown>) {
  // Trabalho de anúncio: usa a direção existente (não quebra o fluxo do post abaixo).
  if (corpo.trabalho_id) {
    const alvo = await lerTrabalho(texto(corpo.trabalho_id, 64));
    if (ehAds(alvo)) return await prepararAnuncio(ch, alvo, corpo);
    // Frente AE: arte rápida ainda sem item da Agenda refaz a direção pelo mesmo diretor (o task_id da tela é ignorado).
    if (!alvo.task_id && ehArteRapida(alvo.direcao)) return await rapidaPreparar(ch, { ...corpo, client_id: alvo.client_id }, alvo);
  }
  const item = await lerItemDaAgenda(texto(corpo.task_id, 64));
  return await prepararItem(ch, corpo, item, null);
}

/**
 * Frente AE: o que a arte rápida leva para o preparo do item (o pedido já
 * decidido, os textos dos arquivos, as fotos do acervo e as imagens que o
 * diretor olha). Com ela, o item é sintético (sem task_id).
 */
type PreparoRapido = {
  existente: Trabalho | null;
  trabalhoId: string;
  campanhaId: string | null;
  gravada: ArteRapida;
  documentos: DocumentoDaArteRapida[];
  fotosDoAcervo: ImagemAcervo[];
  imagens: ImagemEntrada[];
  avisos: string[];
  custoJev: number;
  /** 19/10: 'laboratorio' grava estudio_trabalhos.origem (a Mesa do cliente não lista). */
  origem?: OrigemDoTrabalho;
};

/** A direção do item (da Agenda ou, com `rapida`, da arte rápida). */
async function prepararItem(ch: Chamador, corpo: Record<string, unknown>, item: ItemDaAgenda, rapida: PreparoRapido | null) {
  await garantirAcesso(ch, item.clientId);
  const clientId = item.clientId;
  if (FORMATOS_FORA_DO_ESTUDIO.has(item.tarefa.delivery_type)) {
    throw new ErroEstudio(400, "formato_fora_do_estudio", "O estúdio faz carrossel e post estático. Este item é de outro formato.", {
      formato: item.tarefa.delivery_type,
    });
  }

  const qualidade = QUALIDADES.includes(corpo.qualidade as Qualidade) ? corpo.qualidade as Qualidade : QUALIDADE_PADRAO;
  const modeloImagem = corpo.modelo_imagem_id
    ? await carregarModelo(texto(corpo.modelo_imagem_id, 120), "imagem")
    : await modeloDoPapel("imagem");

  const db = servico();
  // Conversa com o diretor: com instrução e trabalho, a direção do mesmo
  // trabalho é refeita a partir do pedido (as versões geradas ficam).
  // 04/12/2026: a instrução inteira, com as quebras de linha (era cortada calada em 2.000); acima do teto, erro claro.
  const instrucao = pedidoIntegral(corpo.instrucao);
  const erroDaInstrucao = erroDoTamanhoDoPedido(instrucao, MAX_CHARS_DO_PEDIDO_INTEGRAL, "O pedido ao diretor");
  if (erroDaInstrucao) throw new ErroEstudio(400, "pedido_longo_demais", erroDaInstrucao, { caracteres: instrucao.length, limite: MAX_CHARS_DO_PEDIDO_INTEGRAL });
  // 04/12/2026: a copy escrita pela equipe (na última ordem; senão no pedido da arte rápida), em bloco separado.
  const copyPedida = (instrucao ? copyDoPedido(instrucao).copy : null) || (rapida ? rapida.gravada.copy ?? null : null);
  let existente: Trabalho | null = null;
  if (rapida) {
    existente = rapida.existente;
  } else if (corpo.trabalho_id) {
    existente = await lerTrabalho(texto(corpo.trabalho_id, 64));
    if (existente.client_id !== clientId || existente.task_id !== item.tarefa.id) {
      throw new ErroEstudio(409, "trabalho_de_outro_item", "Este trabalho não é deste item da agenda.");
    }
    if (estaEntregue(existente)) {
      throw erroTrabalhoEntregue();
    }
    if (ehPostDeFotos(existente.direcao)) throw new ErroEstudio(409, "post_de_fotos", "Este post é de fotos da Mesa Foto: a direção de arte não entra nele. Troque as fotos na Mesa Foto.");
  }
  // Frente MF: item que já é post de fotos (com fotos) não recebe direção de arte por cima; o
  // reservado pelo plano, ainda sem fotos, sai do item antes de gastar com a direção.
  if (!rapida && !existente && (await liberarItemParaArte(db, clientId, item.tarefa.id)).bloqueado) {
    throw new ErroEstudio(409, "item_e_post_de_fotos", "Este item é um post de fotos da Mesa Foto e já tem fotos. Abra na Mesa Foto ou crie outro item para a arte.");
  }

  // O que o cliente já tem entra sozinho (pastas de referência, artes aprovadas
  // e fotos reais para o acervo), em paralelo com a leitura do kit.
  // Marca do item (ex.: Acerbi ou CME) pelo projeto da tarefa; cliente sem marca segue igual.
  // Arte rápida: sem item, a marca vem da tela ou da direção gravada (direcao.marca_id).
  const alvoDaMarca: AlvoDaMarca = rapida ? { marca_id: corpo.marca_id, direcao: existente?.direcao } : { task_id: item.tarefa.id, marca_id: corpo.marca_id };
  // 19/10: arte livre do Laboratório (sem cliente): nada da marca, do acervo nem do contexto de cliente entra.
  const semMarca = !!rapida?.gravada.sem_marca;
  const [, , kit, fontes, marcaDoItem] = semMarca ? [null, null, null as Kit, [] as Fonte[], null] : await Promise.all([
    sincronizarReferencias(db, clientId).catch(nuloComLog("estudio-arte: referências não sincronizadas", { client_id: clientId })),
    sincronizarAcervo(db, clientId).catch(nuloComLog("estudio-arte: acervo não sincronizado", { client_id: clientId })),
    lerKit(clientId, alvoDaMarca),
    lerFontes(clientId, alvoDaMarca),
    marcaDe(clientId, alvoDaMarca),
  ]);
  const marca: MarcaParaDirecao = semMarca ? MARCA_LIVRE : await marcaDoCliente(clientId, kit, fontes, alvoDaMarca);

  const postUnico = FORMATOS_POST_UNICO.has(item.tarefa.delivery_type);
  // Contínuo decidido no começo: o pedido da tela vale; senão o que o trabalho já tinha; senão o do estrategista.
  const pedidoInfinito = typeof corpo.carrossel_infinito === "boolean"
    ? corpo.carrossel_infinito
    : existente
      ? existente.direcao.carrossel_infinito === true
      : item.itemProposta && typeof item.itemProposta.carrossel_infinito === "boolean"
        ? item.itemProposta.carrossel_infinito as boolean
        : null;
  const levaLogoFn = (ordem: number, total: number) => !semMarca && (ordem === 1 || ordem === total);
  const campanha = await lerCampanha(clientId, item.itemProposta?.campanha_id);
  // Plano de imagens da campanha para este conteúdo (pelo tema_id do item) e as fotos dela no acervo.
  const plano = await planoDaCampanhaNoItem(clientId, campanha, item.itemProposta?.tema_id);
  // Formato do post (4:5, 3:4, 1:1 ou 9:16): o pedido da tela; senão o que o trabalho já tinha; senão 4:5.
  const formatoPedido = FORMATOS_DO_POST.indexOf(corpo.formato as FormatoDoPost) >= 0 ? corpo.formato as FormatoDoPost : null;
  const formato: FormatoDoPost = formatoPedido ?? formatoDoPost(existente?.direcao.formato);
  const laminasPedidas = Number.isInteger(Number(corpo.laminas)) && Number(corpo.laminas) >= 1 && Number(corpo.laminas) <= 10
    ? Number(corpo.laminas)
    : null;
  // Modo roteiro: o roteiro do calendário vira direção sem IA (custo zero).
  const roteiro = Array.isArray(item.itemProposta?.cards) ? item.itemProposta!.cards as Record<string, unknown>[] : [];
  const modoPedido: ModoDirecao = corpo.modo === "roteiro" && !instrucao ? "roteiro" : "diretor";
  // Montar do roteiro é grátis: sem roteiro, avisa em vez de chamar o diretor (pago) calado.
  if (modoPedido === "roteiro" && !roteiro.length) {
    throw new ErroEstudio(409, "sem_roteiro", "Este item não tem roteiro do estrategista. Use o diretor de arte para montar a direção.");
  }
  const trabalhoId = existente?.id ?? rapida?.trabalhoId ?? crypto.randomUUID();
  let direcao: Direcao;
  let custo = 0;
  let usoId: string | null = null;
  let saldo: number | null = null;
  let reserva: string | null = null;
  // Frente AG: o que o diretor avisou (dado que faltou, conflito resolvido a favor do pedido).
  let avisosDoDiretor: string[] = [];
  // 02/10: mundo real (pesquisa e logos reais) e o que o diretor devolveu para ele.
  let mundoReal = false;
  let marcasCitadas: string[] = [];
  let regraDoTutorial = false;
  let brutoDoDiretor: Record<string, any> | null = null;
  let fontesDaWeb: Array<{ url: string; titulo?: string; title?: string }> = [];

  if (modoPedido === "roteiro" && roteiro.length) {
    direcao = direcaoDoRoteiro(roteiro as any, marca, {
      postUnico,
      carrosselInfinito: pedidoInfinito ?? false,
      conceito: texto(item.itemProposta?.resumo ?? item.itemProposta?.tema, 600) || null,
      levaLogo: levaLogoFn,
    });
    // Mesma regra do gravar (agente-calendario): a foto do plano de imagens vai para a lâmina.
    if (campanha && plano.pecas.length) aplicarFotosDoPlano(direcao, plano.tema, plano.pecas, plano.fotos);
  } else {
    // 02/10 (dono: "não repetir, não tudo roxo"): o que as últimas peças deste cliente já usaram (nunca lança).
    const variarAgoraP = variarAgoraNoEstudio(db, clientId, { excluirId: existente?.id ?? null, marca: marcaDoItem, paleta: marca.paleta, pedido: [instrucao, item.tarefa.title, item.tarefa.description].filter(Boolean).join(" ") });
    // 23/10 (dono: "o seletor tem que ser no gerar a copy do conteúdo"): quem escreve a direção (texto exato e blocos)
    // é o modelo da copy do conteúdo SÓ com escolha explícita (da tela ou lembrada do cliente); sem escolha e na arte
    // livre, o diretor de arte de hoje (o dono aprovou a parte visual: ela não muda sozinha).
    const modeloDiretor = (semMarca ? null : await modeloDaCopyEscolhido(db as never, clientId, corpo.modelo_copy_id).catch(nuloComLog("estudio-arte: modelo da copy do conteúdo não lido", { client_id: clientId }))) ?? await modeloDoPapel("diretor_arte");
    const [prompt, memoria, acervo, refsRes, artesRes, preferencias] = await Promise.all([
      promptDoDiretor(clientId),
      semMarca ? Promise.resolve([]) : memoriaDoDiretor(clientId),
      (semMarca ? Promise.resolve([] as ImagemAcervo[]) : lerAcervo(clientId, 40, marcaDoItem)).then((lista) => {
        // As fotos da campanha entram no acervo que o diretor vê: senão a
        // checagem de fotos conhecidas recusava o id que o plano indicou.
        const junto = lista.slice();
        for (const f of plano.fotos.values()) if (!junto.some((a) => a.id === f.id)) junto.push(f);
        // Frente AE: as fotos do acervo que vieram no pedido (ex.: da Mesa Foto) também.
        for (const f of rapida?.fotosDoAcervo ?? []) if (!junto.some((a) => a.id === f.id)) junto.push(f);
        return junto;
      }),
      semMarca ? Promise.resolve({ data: [], error: null }) : filtrarReferenciasDaMarca(
        db.from("cliente_referencias")
          .select("id, origem, papel, leitura, tags")
          .eq("client_id", clientId)
          .eq("ativa", true)
          .not("leitura", "is", null),
        marcaDoItem,
      )
        .order("criado_em", { ascending: false })
        // 17/10: até 40 candidatas; o Jev escolhe as que servem ao pedido (referencias-do-pedido.ts).
        .limit(CANDIDATAS_DO_PEDIDO),
      semMarca ? Promise.resolve({ data: [], error: null }) : db.from("files")
        .select("file_name, file_type, description, caption, created_at")
        .eq("client_id", clientId)
        .eq("folder", "materiais")
        .is("parent_file_id", null)
        .is("archived_at", null)
        .order("created_at", { ascending: false })
        .limit(15),
      // Frente H: regras aprendidas (cérebro) e dossiê atual do cliente, numa leitura só.
      semMarca ? Promise.resolve({ texto: "", usouCerebro: false }) : cerebroEDossieDoDiretor(clientId).catch((e) => (registrarFalha("estudio-arte: cérebro do diretor não lido", e, { client_id: clientId }), { texto: "", usouCerebro: false })),
    ]);
    // 17/10 (dono: "use a base de documentação que já foi enviada para a inteligência; está muito genérico"): o diretor
    // de arte recebe o mesmo contexto completo da marca que a conversa já recebia (negócio, público, oferta, diferenciais,
    // estratégia aprovada com tom e tagline, briefing, decisões e Instagram). Antes ia só tom e tipografia.
    const negocioP = semMarca ? Promise.resolve(null) : contextoCompletoParaPrompt(db as never, clientId, marcaDoItem, { area: "arte", partes: ["contexto", "estrategia", "briefing", "decisoes", "instagram"], teto: 4000 })
      .then((c) => c.bloco || null, (e) => (registrarFalha("estudio-arte: contexto completo da marca não lido (direção)", e, { client_id: clientId }), null));
    // 17/10: os perfis de referência e concorrentes do Instagram (padrão visual e os posts que funcionaram, com a leitura da imagem).
    const perfisP = semMarca ? Promise.resolve(null) : lerPerfisParaOPrompt(db as never, clientId, marcaDoItem ? { id: marcaDoItem.id, principal: marcaDoItem.principal } : null);
    // 23/10 (COPY-V): a skill "copy viral do nicho" para o TEXTO das lâminas (gancho da capa, clareza, nicho). Na
    // mensagem (o sistema segue no cache); imagem, composição e carrossel não mudam. Arte livre (sem cliente) fica de fora.
    const copyViralP = semMarca ? Promise.resolve(null) : prepararCopyViral(db as never, { clientId, formato: "lamina_capa", n: 10, semente: trabalhoId }).catch(nuloComLog("estudio-arte: copy viral da direção não lida", { trabalho_id: trabalhoId }));
    // 17/10 (padrão de qualidade): os carrosséis que o cliente APROVOU viram a régua do que ele gosta (só o texto da
    // direção: conceito, identidade e o que cada lâmina mostrou). Repertório, nunca molde.
    const aprovadosP = semMarca ? Promise.resolve([]) : carrosseisAprovados(clientId, existente?.id ?? null).catch((e) => (registrarFalha("estudio-arte: aprovados do cliente não lidos", e, { client_id: clientId }), []));
    // 02/10: mundo real (produto, app, marca ou tela de outra empresa): a pesquisa liga e as logos vêm do Commons.
    const leituraDaRapida = rapida ? rapida.gravada.leitura_dos_cards ?? null : null;
    const fidelidadeDaRapida = rapida ? rapida.gravada.fidelidade ?? null : null;
    const regraDoMundo = mundoRealPelaRegra([instrucao, rapida ? rapida.gravada.pedido : item.tarefa.title, rapida ? "" : item.tarefa.description, textoDaLeitura(leituraDaRapida), rapida && rapida.gravada.post ? rapida.gravada.post.legenda : ""]);
    mundoReal = !!(rapida && rapida.gravada.mundo_real) || regraDoMundo.real;
    regraDoTutorial = regraDoMundo.tutorial || !!(rapida && rapida.gravada.mundo_real && rapida.gravada.mundo_real.tutorial);
    marcasCitadas = Array.from(new Set([...(rapida && rapida.gravada.mundo_real ? rapida.gravada.mundo_real.marcas : []), ...regraDoMundo.marcas]));
    // 17/10: item da agenda (a arte rápida já pergunta antes): marca, ferramenta, tela ou pessoa pública que a
    // peça precisa mostrar de verdade. O Jev (Noul, centavos) decide o que as palavras não decidiram; falha = como antes.
    let pessoaPublica = false;
    let custoDoMundo = 0;
    const textoDoItem = [instrucao, rapida ? rapida.gravada.pedido : item.tarefa.title, rapida ? "" : texto(item.tarefa.description, 3000), rapida ? "" : texto(item.post?.default_caption, 1200)].filter(Boolean).join("\n");
    // Arte rápida: o mundo real já veio decidido; aqui ela ganha a pergunta da pessoa pública (a outra é barata).
    if (textoDoItem.trim().length >= 12) {
      try {
        const res = await jevPerguntar({ state: { pedido: textoDoItem }, questions: perguntasDoMundoRealNoEstudio() as unknown as Record<string, PerguntaJev> });
        const cobrado = await cobrarJev(res, { clientId, tarefa: "estudio", referencia: { tipo: "estudio_trabalho", id: trabalhoId }, criadoPor: ch.userId }).catch(() => null);
        if (cobrado) custoDoMundo = cobrado.custoUsd;
        pessoaPublica = (probabilidadeNoul(res.answers.pessoa_publica) ?? 0) >= LIMIAR_DO_MUNDO_REAL;
        if (!mundoReal) mundoReal = pessoaPublica || (probabilidadeNoul(res.answers.mundo_real) ?? 0) >= LIMIAR_DO_MUNDO_REAL;
      } catch (e) {
        registrarFalha("estudio-arte: jev do mundo real falhou (segue pela regra)", e, { trabalho_id: trabalhoId });
      }
    }
    // 17/10 (dono: "cada um tendo uma base de aprendizado"): o que o dono ensinou ao diretor e ao gerador de
    // imagem (e o que a pesquisa semanal trouxe). Vai na mensagem: o sistema tem teto e segue no cache do provedor.
    const basesP = basesDoEstudio(clientId, textoDoItem || item.tarefa.title, { tipo: "estudio_trabalho", id: trabalhoId }, ch.userId);
    // 17/10 (dono: "tudo que entrar na pasta de referências já entra como aprendizado e ele usa sem eu pedir"):
    // das referências lidas do cliente, as que servem a ESTE pedido (até 10; com mais, o Jev escolhe).
    const refsDoPedidoP = referenciasDoPedido(
      (refsRes.data as { id: string; papel: string; leitura: string; tags: string[] }[] | null) ?? [],
      textoDoItem || item.tarefa.title,
      async (state, questions) => {
        const rj = await jevPerguntar({ state, questions });
        const cobrado = await cobrarJev(rj, { clientId, tarefa: "estudio", referencia: { tipo: "estudio_trabalho", id: trabalhoId }, criadoPor: ch.userId }).catch(() => null);
        if (cobrado) custoDoMundo += cobrado.custoUsd;
        return rj.answers;
      },
    );
    // 26/10 (dono: "ler as fotos e achar interessante colocar de forma inteligente imagens reais quando tem"):
    // a foto REAL do acervo que combina com o pedido, pela nota do Jev (centavos). Acima do corte, ela vai para a
    // capa (o diretor recebe a sugestão; se não usar, o código põe); sem nenhuma, a direção diz "vai gerar com IA".
    // Fica de fora quando a peça já tem fotos escolhidas (arte rápida, plano da campanha) e no carrossel contínuo.
    const comFotoEscolhida = semMarca || (!!rapida && rapida.fotosDoAcervo.length > 0) || plano.pecas.length > 0 || pedidoInfinito === true;
    const fotoRealP: Promise<EscolhaDaFotoReal | null> = comFotoEscolhida
      ? Promise.resolve(null)
      : escolherFotoReal(acervo, textoDoItem || item.tarefa.title, async (state, questions) => {
        const rj = await jevPerguntar({ state, questions: questions as Record<string, PerguntaJev> });
        const cobrado = await cobrarJev(rj, { clientId, tarefa: "estudio", referencia: { tipo: "estudio_trabalho", id: trabalhoId }, criadoPor: ch.userId }).catch(() => null);
        if (cobrado) custoDoMundo += cobrado.custoUsd;
        return rj.answers;
      }, { uso: "foto real de base da arte (capa do post)", peca: { tema: item.tarefa.title, pedido: instrucao || null } })
        .catch((e) => (registrarFalha("estudio-arte: foto real do acervo não escolhida (segue como antes)", e, { trabalho_id: trabalhoId }), null));
    // 17/10: data comemorativa pelo texto (obrigatória) ou pela data de publicação (convite).
    const temasDoItem = temasDaEpoca({ data: item.tarefa.due_date, textos: [textoDoItem, rapida ? rapida.gravada.pedido : ""] });
    const contexto = {
      item: {
        titulo: item.tarefa.title,
        formato: item.tarefa.delivery_type,
        post_unico: postUnico,
        data: item.tarefa.due_date,
        roteiro_e_contexto: texto(item.tarefa.description, 4000),
        objetivo_do_post: item.post?.objective ?? null,
        legenda_prevista: texto(item.post?.default_caption, 1500) || null,
        detalhe_do_estrategista: rapida ? null : item.itemProposta ?? null,
        // Frente AE: o pedido avulso (texto, imagens por código e textos dos arquivos).
        pedido_avulso: rapida ? pedidoParaODiretor(rapida.gravada, rapida.documentos, laminasPedidas) : undefined,
        carrossel_infinito_pedido: pedidoInfinito,
        formato_da_arte: QUADRO_DO_POST[formato].rotulo,
        // Escolhida na tela antes da direção; nula = o diretor decide pelo conteúdo.
        quantidade_de_laminas_pedida: laminasPedidas,
        tema_da_epoca: temasDoItem.length ? temasDoItem.map((t) => ({ data: t.nome, dia: t.data, origem: t.origem === "pedido" ? "o texto fala da data" : "a publicação cai perto da data" })) : undefined,
        campanha: campanha
          ? {
            nome: campanha.nome,
            conceito: campanha.conceito,
            identidade: campanha.identidade,
            briefing: campanha.briefing && Object.keys(campanha.briefing).length ? campanha.briefing : null,
            imagens_da_campanha: imagensDaCampanha(campanha)
              .filter((i) => plano.fotos.has(i.imagem_id))
              .map((i) => ({ id: i.imagem_id, nome: texto(plano.fotos.get(i.imagem_id)!.nome, 120), papel: ROTULO_DO_PAPEL_NA_CAMPANHA[i.papel] ?? i.papel, nota: i.nota || null })),
            // Fotos que o plano de imagens da campanha indicou para as lâminas deste conteúdo.
            pecas_do_plano: plano.pecas.map((p) => ({ ordem: p.ordem, imagem_acervo: p.imagem_id, uso: p.uso, por_que: p.por_que || null })),
          }
          : null,
      },
      marca: {
        nome: marca.nomeCliente,
        paleta: marca.paleta,
        estilo: marca.estilo,
        regras: marca.regras,
        fontes: marca.fontes,
        tipografia_citada: marca.tipografiaCitada,
        tom_de_voz: marca.tomDeVoz,
        tem_logo_oficial: marca.temLogo,
        // 17/10: quem é o cliente (negócio, público, oferta, diferenciais, estratégia, briefing): a imagem nasce do nicho dele.
        contexto_do_negocio: (await negocioP) || null,
        ...(semMarca ? { arte_livre: "Arte livre, sem marca de cliente: sem logo e sem identidade de nenhuma empresa. Antes de dirigir, pesquise na web (a pesquisa está ligada) como peças deste tema são feitas hoje por bons designers: estilo, paleta, clima, composição e tipografia. Escolha você a paleta e o clima que servem ao tema e ao público do pedido (não deixe sem cor nem genérico) e siga o pedido e as imagens anexadas. Cite as páginas que usou em fontes_da_pesquisa." } : {}),
      },
      referencias: (await refsDoPedidoP)
        .map((r) => ({ papel: r.papel === "identidade" ? "arte publicada da marca" : "técnica", tecnica: texto(r.leitura, 600), tags: r.tags })),
      artes_anteriores: ((artesRes.data as Record<string, unknown>[] | null) ?? []).map((a) => ({
        nome: texto(a.file_name, 120),
        descricao: texto(a.description, 200) || null,
      })),
      // Com o cérebro no sistema, a lista crua da memória não se repete aqui.
      memoria_do_diretor: preferencias.usouCerebro ? undefined : memoria,
      // Fotos reais do cliente: o diretor escolhe por id (imagem_acervo) e a foto entra como está.
      acervo: acervo.map((a) => ({ id: a.id, nome: texto(a.nome, 80), pasta: a.pasta, categoria: a.categoria, descricao: texto(a.descricao, 240) || null })),
      pedido_da_equipe: instrucao || null,
      // 04/12/2026: só quando a equipe escreveu a copy (sem ela, o contexto é o de sempre).
      copy_da_equipe: copyPedida
        ? { texto: copyPedida.texto, literal: copyPedida.literal, regra: copyPedida.literal ? "Literal: é o texto_exato (e os blocos), palavra por palavra; distribua pelas lâminas só pelas marcas que vierem (\"Lâmina 2:\"). Não resuma, não reescreva, não encurte." : "Base do texto da arte: mantenha o sentido e os dados." }
        : undefined,
      foto_real_sugerida: ((f) => (f && f.modo === "real" ? { imagem_acervo: f.fotos[0].id, nota_de_0_a_3: f.fotos[0].nota, regra: "Foto REAL do cliente que combina com esta peça: use na capa (imagem_acervo da lâmina 1), salvo se o pedido da equipe disser outra coisa." } : null))(await fotoRealP),
      direcao_atual: existente
        ? {
          conceito: existente.direcao.conceito,
          cards: existente.direcao.cards.map((c) => ({ ordem: c.ordem, funcao: c.funcao, texto_exato: c.texto_exato, imagem: c.layout?.imagem ?? c.ilustracao })),
        }
        : null,
      variar_agora: await variarAgoraP,
      carrosseis_aprovados_pelo_cliente: await aprovadosP,
    };
    const textoDasBases = await basesP;
    const r = await chamarTexto({
      clientId,
      tarefa: "estudio",
      agente: "diretor_arte",
      modeloId: modeloDiretor.id,
      raciocinio: raciocinioPara(modeloDiretor, ["low", "medium"]),
      // Base de conhecimento primeiro: prefixo fixo, reaproveitado pelo cache do provedor.
      // As regras aprendidas com o cliente vêm por último: o prefixo fixo continua no cache do provedor.
      // Frente H: base de marketing do diretor (com teto) logo depois da base de design; cérebro e dossiê no fim.
      // 02/10: as regras de conteúdo (específico, do nicho, sem clichê) com o motor de copy da casa, em todo o Estúdio.
      sistema: [CONHECIMENTO_DIRETOR, CONHECIMENTO_DA_DIRECAO, prompt, INSTRUCOES_DIRECAO, instrucoesDoConteudo(objetivoDaCopy(item.post?.objective ?? (rapida ? rapida.gravada.pedido : item.tarefa.title))), preferencias.texto].filter(Boolean).join("\n\n"),
      // Frente AE: as regras da arte rápida vão na mensagem (o sistema fica igual e segue no cache do provedor).
      mensagens: [{
        papel: "usuario",
        conteudo: `${rapida ? `${INSTRUCOES_DA_ARTE_RAPIDA}\n\n` : ""}${rapida && fidelidadeDaRapida ? `${instrucoesDaFidelidade(fidelidadeDaRapida, leituraDaRapida)}\n\n` : ""}${mundoReal ? `${INSTRUCOES_DO_MUNDO_REAL}${marcasCitadas.length ? `\nMarcas citadas: ${marcasCitadas.join(", ")}.` : ""}${pessoaPublica ? "\nO conteúdo fala de uma pessoa pública: preencha pessoas_reais." : ""}\n\n` : ""}${temasDoItem.length ? `${blocoDoTemaDaEpoca(temasDoItem)}\n\n` : ""}${((b) => (b ? `${b}\n\n` : ""))(blocoDosPerfis(await perfisP, "arte"))}${textoDasBases ? `${textoDasBases}\n\n` : ""}${((cv) => (cv ? `${cv.bloco}\nEsta skill vale só para o TEXTO das lâminas (texto_exato e blocos): a imagem, a composição e o carrossel seguem as regras acima.\n\n` : ""))(await copyViralP)}${REPERTORIO_E_MISTURA}\n\nEscreva a direção de arte deste item. Use \`marca.contexto_do_negocio\` para a imagem ser do nicho, do público e da oferta DESTE cliente (o lugar, o produto, a situação e a pessoa certos), nunca uma cena genérica que serviria a qualquer marca. Contexto em JSON:\n${JSON.stringify(contexto)}${rapida && rapida.imagens.length ? `\n\nAs imagens anexadas são as do pedido, nomeadas pelo código (${rapida.imagens.map((i) => (i.nome || "").split(".")[0]).join(", ")}).` : ""}`,
        imagens: rapida && rapida.imagens.length ? rapida.imagens : undefined,
      }],
      esquemaJson: ESQUEMA_DIRECAO,
      maxTokensSaida: 12_000,
      metodo: await superpoderesPara(servico(), { agente: "estudio.direcao", momento: existente ? "ajustar" : "gerar" }),
      // 02/10: tutorial, configuração ou marca real: o diretor pesquisa na web (as fontes voltam na resposta).
      // 20/10 (dono: "ele já tem que entender, pesquisar e buscar referências online"): na arte livre sempre.
      pesquisaWeb: mundoReal || semMarca || undefined,
      // Chamada longa (diretor com a base de conhecimento inteira): 5 min antes de desistir.
      timeoutMs: 300_000,
      referencia: { tipo: "estudio_trabalho", id: trabalhoId },
      criadoPor: ch.userId,
    });
    const bruto = (r.json ?? {}) as Record<string, any>;
    const conceito = texto(bruto.conceito, 1200);
    const fioVisual = texto(bruto.fio_visual, 800) || null;
    const infinito = pedidoInfinito ?? !!bruto.carrossel_infinito;
    let cards = cardsDoDiretor(bruto.cards, postUnico, marca, conceito, infinito, levaLogoFn, new Set(acervo.map((a) => a.id)), fioVisual);
    // Frente AE: as fotos do pedido (F1, F2...) que o diretor pôs em cada lâmina, as que sobraram e as logos.
    if (rapida && cards.length) cards = aplicarArquivosNasLaminas(cards, codigosDasFotosDoDiretor(bruto.cards, postUnico), rapida.gravada.arquivos, rapida.gravada.peca, rapida.gravada.vitrine ?? null);
    if (!cards.length) {
      throw new ErroEstudio(502, "direcao_vazia", "O diretor de arte não devolveu nenhum card utilizável. Tente de novo.", { uso_id: r.usoId });
    }
    // 26/10: foto real primeiro. O diretor não pôs foto do acervo em nenhuma lâmina: a sugerida vai para a capa.
    const fotoReal = await fotoRealP;
    let laminaDaFoto: number | null = null;
    let linhaDaFoto = fotoReal ? fotoReal.linha : "";
    if (fotoReal && fotoReal.modo === "real" && !(infinito && cards.length > 1)) {
      const sugerida = fotoReal.fotos[0].id;
      const comFoto = cards.filter((c) => (c.imagens_ids || []).length > 0);
      if (!comFoto.length && cards[0]) {
        cards[0] = { ...cards[0], imagens_ids: [sugerida] };
        laminaDaFoto = cards[0].ordem;
      } else {
        // O diretor já pôs foto do acervo: a escolha dele vale.
        laminaDaFoto = comFoto.find((c) => (c.imagens_ids || []).indexOf(sugerida) >= 0)?.ordem ?? null;
        if (laminaDaFoto === null) linhaDaFoto = "O diretor escolheu outra foto do acervo; dá para trocar na lâmina.";
      }
    } else if (fotoReal && fotoReal.modo === "real") linhaDaFoto = "Carrossel contínuo: a cena é o panorama, sem foto real nas lâminas.";
    direcao = { conceito, fio_visual: fioVisual, carrossel_infinito: cards.length > 1 && infinito, cards, origem: "diretor" };
    direcao.foto_real = fotoReal ? { ...fotoReal, linha: linhaDaFoto, lamina: laminaDaFoto } : null;
    // 17/10: as referências que o diretor usou neste pedido; na lâmina, o gerador dá preferência a elas (mesma linha).
    (direcao as unknown as Record<string, unknown>).referencias_do_pedido = (await refsDoPedidoP).map((x) => x.id);
    avisosDoDiretor = (Array.isArray(bruto.avisos_para_a_equipe) ? bruto.avisos_para_a_equipe : []).map((a: unknown) => texto(a, 300)).filter(Boolean).slice(0, 4);
    custo = arred(r.custoUsd + custoDoMundo);
    usoId = r.usoId;
    saldo = r.saldoUsd;
    reserva = r.reservaUsada ?? null;
    brutoDoDiretor = bruto;
    fontesDaWeb = r.fontes ?? [];

    // 02/10 (dono: "não puxa o gancho"): a direção contra a referência. Idêntico: o gancho volta à capa em
    // código; Próximo: a capa entra na revisão; zona cinzenta: o Jev (Noul) decide se manteve.
    const refazerPrompts = (ordens: number[]) => {
      const n = direcao.cards.length;
      direcao.cards = direcao.cards.map((c) =>
        ordens.indexOf(c.ordem) < 0
          ? c
          : { ...c, prompt_imagem: promptDaLamina(c, marca, { total: n, carrosselInfinito: direcao.carrossel_infinito, levaLogo: levaLogoFn(c.ordem, n), conceito: direcao.conceito, fioVisual: direcao.fio_visual ?? null }) }
      );
    };
    // 04/12/2026: copy literal da equipe: vira o texto exato das lâminas (o diretor não reescreve nem encurta).
    if (copyPedida && copyPedida.literal) {
      const lit = aplicarCopyLiteral(direcao.cards, copyPedida, blocosDoTexto);
      if (lit.literais.length) {
        direcao.cards = lit.cards;
        refazerPrompts(lit.literais);
      }
      if (lit.aviso) avisosDoDiretor = [...avisosDoDiretor, lit.aviso];
    }
    let capaParaRevisar: string | null = null;
    if (rapida && fidelidadeDaRapida && leituraDaRapida) {
      const pedidasPelaEquipe = laminasPedidas && laminasPedidas !== leituraDaRapida.cards.length ? laminasPedidas : null;
      const conf = conferirFidelidade(direcao.cards, leituraDaRapida, fidelidadeDaRapida, pedidasPelaEquipe);
      if (conf.pergunta_ao_jev) {
        try {
          const rj = await jevPerguntar({ state: estadoDoGancho(leituraDaRapida, direcao.cards), questions: { gancho: perguntaDoGancho() as PerguntaJev } });
          const cobrado = await cobrarJev(rj, { clientId, tarefa: "estudio", referencia: { tipo: "estudio_trabalho", id: trabalhoId }, criadoPor: ch.userId }).catch(() => null);
          custo = arred(custo + (cobrado?.custoUsd ?? 0));
          conf.gancho_mantido = ganchoPeloJev(rj.answers.gancho ? rj.answers.gancho.noul : null);
        } catch (err) {
          if (!(err instanceof JevErro)) throw err;
        }
      }
      if (conf.gancho_mantido === false && fidelidadeDaRapida === "identico" && !direcao.cards[0]?.texto_literal) {
        const volta = devolverGanchoNaCapa(direcao.cards, leituraDaRapida.gancho);
        if (volta.mudou) {
          direcao.cards = volta.cards;
          refazerPrompts([direcao.cards[0].ordem]);
          conf.avisos.push("O gancho original voltou para a capa (Idêntico).");
          conf.gancho_mantido = true;
        }
      } else if (conf.gancho_mantido === false && fidelidadeDaRapida === "proximo" && !direcao.cards[0]?.texto_literal) {
        capaParaRevisar = `perdeu o gancho do original ("${leituraDaRapida.gancho}"): reescreva a capa com o mesmo gancho, adaptado à voz do cliente`;
      }
      avisosDoDiretor = [...avisosDoDiretor, ...conf.avisos];
      direcao.conferencia_da_fidelidade = { ...conf, em: new Date().toISOString() } as unknown as Record<string, unknown>;
    }

    // 02/10 (dono: "o conteúdo está genérico"): as lâminas genéricas (clichê, frase vazia, nada concreto) numa
    // chamada só ao redator; Idêntico não muda o texto da referência; fora do Criativo a capa (o gancho) fica.
    if (fidelidadeDaRapida !== "identico" && corpo.revisar_conteudo !== false) {
      const fatos = [
        rapida ? rapida.gravada.pedido : "",
        instrucao,
        textoDaLeitura(leituraDaRapida),
        rapida && rapida.gravada.post ? rapida.gravada.post.legenda : "",
        ...fontesConfirmadas(campanha, rapida ? rapida.documentos : [], marca.nomeCliente, rapida ? null : item),
      ].filter(Boolean);
      const capa = direcao.cards.length ? direcao.cards[0].ordem : 1;
      // 04/12/2026: a copy literal da equipe não passa pela revisão.
      const literais = ordensLiterais(direcao.cards);
      const revisao = await revisarConteudo(direcao.cards, {
        conceito: direcao.conceito,
        fatos,
        marca: marca.nomeCliente,
        pular: (fidelidadeDaRapida && fidelidadeDaRapida !== "criativo" && !capaParaRevisar ? [capa] : []).concat(literais),
        forcar: capaParaRevisar ? [{ ordem: capa, motivos: [capaParaRevisar] }] : [],
      }, async (sistema, pedido) => {
        const redator = await modeloDoPapel("diretor_arte");
        const rr = await chamarTexto({
          clientId,
          tarefa: "estudio",
          agente: "diretor_arte",
          modeloId: redator.id,
          raciocinio: raciocinioPara(redator, ["low", "medium"]),
          sistema,
          mensagens: [{ papel: "usuario", conteudo: pedido }],
          esquemaJson: ESQUEMA_REVISAO_DO_CONTEUDO,
          maxTokensSaida: 3_000,
          timeoutMs: 90_000,
          referencia: { tipo: "estudio_trabalho", id: trabalhoId },
          criadoPor: ch.userId,
        });
        if (typeof rr.saldoUsd === "number") saldo = rr.saldoUsd;
        if (rr.reservaUsada) reserva = rr.reservaUsada;
        return { json: rr.json, custoUsd: rr.custoUsd };
      }, erroQueSobe);
      custo = arred(custo + revisao.custoUsd);
      if (revisao.genericas.length) {
        direcao.cards = revisao.cards;
        refazerPrompts(revisao.mudou);
        const ficaram = revisao.genericas.map((g) => g.ordem).filter((o) => revisao.mudou.indexOf(o) < 0);
        if (ficaram.length) avisosDoDiretor = [...avisosDoDiretor, `Texto ainda genérico ${ficaram.length === 1 ? "na lâmina" : "nas lâminas"} ${ficaram.join(", ")}${revisao.erro ? ` (${revisao.erro})` : ""}: mande um detalhe do negócio (número, exemplo, caso) ou peça ao diretor.`];
        direcao.conteudo_revisado = { genericas: revisao.genericas.map((g) => g.ordem), reescritas: revisao.mudou, em: new Date().toISOString() };
      }
      if (capaParaRevisar && leituraDaRapida && direcao.conferencia_da_fidelidade) {
        const de_novo = conferirFidelidade(direcao.cards, leituraDaRapida, "proximo");
        (direcao.conferencia_da_fidelidade as Record<string, unknown>).gancho_depois_da_revisao = de_novo.semelhanca_do_gancho;
        if (de_novo.gancho_mantido === false) avisosDoDiretor = [...avisosDoDiretor, `A capa ainda não traz o gancho do original ("${leituraDaRapida.gancho}"). Peça ao diretor: "mantém o gancho".`];
      }
    }
  }

  // Frente R3 (dono, 26/09: "o texto tem que chegar ENXUTO sempre"): as lâminas 2 em diante acima do
  // limite (_shared/limite-do-miolo.ts) são enxutas numa chamada só ao redator, no diretor e no roteiro;
  // a capa não muda; sem laço. Nenhuma acima do limite: nada é chamado (o roteiro continua grátis).
  // A tela mostra o custo antes (mesma regra) e, depois, quantas foram enxutas (miolo_enxuto de miolo_longo).
  let mioloEnxuto: number[] = [];
  let mioloLongo: number[] = [];
  if (!postUnico && direcao.cards.length > 1 && corpo.enxugar_miolo !== false) {
    const enxuto = await enxugarMiolo(direcao.cards, direcao.conceito, async (sistema, pedido) => {
      const redator = await modeloDoPapel("diretor_arte");
      const r = await chamarTexto({
        clientId,
        tarefa: "estudio",
        agente: "diretor_arte",
        modeloId: redator.id,
        raciocinio: raciocinioPara(redator, ["low", "medium"]),
        sistema,
        mensagens: [{ papel: "usuario", conteudo: pedido }],
        esquemaJson: ESQUEMA_MIOLO_ENXUTO,
        maxTokensSaida: 3_000,
        timeoutMs: 90_000,
        referencia: { tipo: "estudio_trabalho", id: trabalhoId },
        criadoPor: ch.userId,
      });
      if (typeof r.saldoUsd === "number") saldo = r.saldoUsd;
      if (r.reservaUsada) reserva = r.reservaUsada;
      return { json: r.json, custoUsd: r.custoUsd };
    });
    mioloLongo = enxuto.longas;
    mioloEnxuto = enxuto.mudou;
    // Frente FS: o redator que falhou deixa o miolo longo; a equipe vê o aviso com o motivo (antes: só "0 enxutas").
    if (enxuto.erro) avisosDoDiretor = [...avisosDoDiretor, `O texto das lâminas longas não foi enxuto agora (${enxuto.erro}): confira o tamanho antes de gerar.`];
    if (enxuto.mudou.length) {
      const n = enxuto.cards.length;
      direcao.cards = enxuto.cards.map((c) =>
        enxuto.mudou.indexOf(c.ordem) < 0
          ? c
          : { ...c, prompt_imagem: promptDaLamina(c, marca, { total: n, carrosselInfinito: direcao.carrossel_infinito, levaLogo: levaLogoFn(c.ordem, n), conceito: direcao.conceito, fioVisual: direcao.fio_visual ?? null }) }
      );
    }
    custo = arred(custo + enxuto.custoUsd);
  } else if (!postUnico) {
    mioloLongo = direcao.cards.filter((c) => passaDoLimite(c, direcao.cards.length)).map((c) => c.ordem);
  }
  // 17/10 (dono: "nota de 'isto vende?' antes de te mostrar"): a capa sai da melhor entre a do diretor e 3
  // alternativas, pelas notas do Jev (gancho, clareza do ganho, leitura no celular), antes de qualquer imagem.
  // Fica de fora quando a equipe pediu o texto (instrução ao diretor, fidelidade Idêntico ou Próximo).
  const fidelidadePedida = rapida ? rapida.gravada.fidelidade ?? null : null;
  if (direcao.origem === "diretor" && direcao.cards.length && !instrucao && fidelidadePedida !== "identico" && fidelidadePedida !== "proximo" && corpo.escolher_capa !== false && !direcao.cards[0].texto_literal) {
    try {
      const capa = direcao.cards[0];
      const assunto = rapida ? rapida.gravada.pedido : item.tarefa.title;
      const escolha = await escolherCapa({
        capa,
        assunto,
        conceito: direcao.conceito || "",
        outras: direcao.cards.slice(1, 4).map((c) => c.texto_exato),
        fatos: fontesConfirmadas(campanha, rapida ? rapida.documentos : [], marca.nomeCliente, rapida ? null : item),
      }, async (sistema, pedido) => {
        const redator = await modeloDoPapel("diretor_arte");
        const rc = await chamarTexto({
          clientId,
          tarefa: "estudio",
          agente: "diretor_arte",
          modeloId: redator.id,
          raciocinio: raciocinioPara(redator, ["low"]),
          sistema,
          mensagens: [{ papel: "usuario", conteudo: pedido }],
          esquemaJson: ESQUEMA_CAPAS,
          maxTokensSaida: 600,
          timeoutMs: 60_000,
          referencia: { tipo: "estudio_trabalho", id: trabalhoId },
          criadoPor: ch.userId,
        });
        if (typeof rc.saldoUsd === "number") saldo = rc.saldoUsd;
        return { json: rc.json, custoUsd: rc.custoUsd };
      }, async (state, questions) => {
        const rj = await jevPerguntar({ state, questions });
        const cobrado = await cobrarJev(rj, { clientId, tarefa: "estudio", referencia: { tipo: "estudio_trabalho", id: trabalhoId }, criadoPor: ch.userId }).catch(() => null);
        return { answers: rj.answers, custoUsd: cobrado?.custoUsd ?? 0 };
      });
      custo = arred(custo + escolha.custoUsd);
      if (escolha.card) {
        const n = direcao.cards.length;
        direcao.cards[0] = { ...escolha.card, prompt_imagem: promptDaLamina(escolha.card, marca, { total: n, carrosselInfinito: direcao.carrossel_infinito, levaLogo: levaLogoFn(escolha.card.ordem, n), conceito: direcao.conceito, fioVisual: direcao.fio_visual ?? null }) };
      }
      if (escolha.notas.length) (direcao as unknown as Record<string, unknown>).escolha_da_capa = { notas: escolha.notas, escolhida: escolha.escolhida, em: new Date().toISOString() };
    } catch (err) {
      registrarFalha("estudio-arte: escolha da capa falhou (fica a do diretor)", err, { trabalho_id: trabalhoId });
    }
  }

  // Frente R5: a lâmina que ainda passa do limite e tem mais de uma ideia recebe a sugestão "dividir em 2 lâminas"
  // (a tela mostra; só a confirmação da equipe divide, pela ação texto_da_lamina).
  const dividirEmDuas = mioloLongo.filter((o) => mioloEnxuto.indexOf(o) < 0).filter((o) => {
    const c = direcao.cards.find((x) => x.ordem === o);
    return !!c && !!sugestaoDeDividirEmDuas(c, direcao.cards.length);
  });

  // 12/10/2026: regras do carrossel (skill ig-carousel-planner): loop aberto na 1ª lâmina, um pedido só
  // (salvar, seguir ou mandar) na última, de 3 a 10 lâminas. Aviso, nunca reescrita.
  if (!postUnico && direcao.cards.length > 1) avisosDoDiretor = [...avisosDoDiretor, ...avisosDoCarrossel(direcao.cards.map((c) => ({ texto: c.texto_exato })))];

  // Frente AG (28/09): o texto da direção conferido contra o pedido (código e nota do Jev), só como aviso.
  // Na arte rápida o pedido é a fonte inteira; no item do plano, só quando a equipe pediu algo ao diretor.
  const pedidoParaConferir = [rapida ? rapida.gravada.pedido : "", instrucao].filter(Boolean).join("\n");
  let conferenciaDoPedido: { avisos: string[]; nota: number | null; confianca: number | null; custo: number } | null = null;
  if (modoPedido === "diretor" && pedidoParaConferir && direcao.cards.length) {
    conferenciaDoPedido = await conferirTextoDoPedido(ch, clientId, trabalhoId, {
      pedido: pedidoParaConferir,
      confirmados: fontesConfirmadas(campanha, rapida ? rapida.documentos : [], marca.nomeCliente, rapida ? null : item),
      cards: direcao.cards,
      comJev: !!rapida,
    });
    custo = arred(custo + conferenciaDoPedido.custo);
  }
  const avisosDoPedido = [...new Set([...avisosDoDiretor, ...(conferenciaDoPedido ? conferenciaDoPedido.avisos : [])])].slice(0, 8);
  direcao.conferencia_do_pedido = avisosDoPedido.length || conferenciaDoPedido
    ? { avisos: avisosDoPedido, nota: conferenciaDoPedido?.nota ?? null, confianca: conferenciaDoPedido?.confianca ?? null, em: new Date().toISOString() }
    : null;
  if (rapida && avisosDoPedido.length) rapida.avisos.push(...avisosDoPedido);

  // 02/10 (dono: "logos reais, pesquisar na internet"): as logos das marcas citadas vêm do Wikimedia Commons (PNG
  // com licença) e entram coladas pelo código num canto (vitrine-na-arte); as fontes ficam na direção.
  if (modoPedido === "diretor" && mundoReal) {
    const ordens = direcao.cards.map((c) => c.ordem);
    let marcas = normalizarMarcasReais(brutoDoDiretor ? brutoDoDiretor.marcas_reais : null, ordens);
    // Sem a lista do diretor: só as marcas de um tutorial citado (marca sozinha é CTA, não logo).
    if (!marcas.length && marcasCitadas.length && regraDoTutorial) marcas = normalizarMarcasReais(marcasCitadas.map((nome) => ({ nome, arquivo_wikimedia: "", laminas: [] })), ordens);
    const logos: LogoDoCommons[] = [];
    const icones: Array<{ nome: string; url: string }> = [];
    for (const m of marcas) {
      icones.push({ nome: m.nome, url: urlDoSimpleIcons(slugDoSimpleIcons(m.nome)) });
      const achada = await logoRealDoCommons(clientId, m.nome, m.arquivo).catch((e) => (registrarFalha("estudio-arte: logo real não veio", e, { marca: m.nome }), null));
      if (!achada) {
        avisosDoDiretor = [...avisosDoDiretor, `A logo oficial de ${m.nome} não foi achada com licença: a arte sai sem ela. Envie a logo como Logo se precisar.`];
        continue;
      }
      logos.push(achada.logo);
      direcao.cards = direcao.cards.map((c) => {
        const x = c as CardDirecao & { vitrine_de_logos?: LogoDaVitrine[]; vitrine_area?: unknown; vitrine_tipo?: string };
        if (m.laminas.indexOf(c.ordem) < 0) return c;
        // A vitrine de parceiros da lâmina tem a vez; no canto cabem até 2 marcas.
        if (x.vitrine_de_logos && x.vitrine_de_logos.length && x.vitrine_tipo !== "marca_real") return c;
        const atuais = x.vitrine_tipo === "marca_real" ? x.vitrine_de_logos ?? [] : [];
        if (atuais.length >= 2 || atuais.some((l) => l.caminho === achada.caminho)) return c;
        return { ...c, vitrine_de_logos: atuais.concat([{ caminho: achada.caminho, nome: m.nome }]), vitrine_area: AREA_DA_LOGO_REAL, vitrine_tipo: "marca_real" } as CardDirecao;
      });
    }
    // 17/10: a foto real da pessoa pública (Wikimedia Commons, pela imagem do verbete ou o arquivo do diretor),
    // colada pelo código num quadro do lado oposto ao texto; o gerador nunca desenha o rosto dela.
    const fotos: Array<LogoDoCommons & { pessoa: string }> = [];
    for (const p of normalizarPessoasReais(brutoDoDiretor ? brutoDoDiretor.pessoas_reais : null, ordens)) {
      const achada = await fotoRealDoCommons(clientId, p.nome, p.arquivo).catch((e) => (registrarFalha("estudio-arte: foto real não veio", e, { pessoa: p.nome }), null));
      if (!achada) {
        avisosDoDiretor = [...avisosDoDiretor, `A foto de ${p.nome} não foi achada com licença livre: a lâmina sai com o quadro da foto liso. Envie uma foto autorizada se precisar.`];
        continue;
      }
      fotos.push({ ...achada.foto, pessoa: p.nome });
      direcao.cards = direcao.cards.map((c) => {
        const x = c as CardDirecao & { vitrine_de_logos?: LogoDaVitrine[]; vitrine_area?: unknown; vitrine_tipo?: string };
        if (p.laminas.indexOf(c.ordem) < 0) return c;
        // Vitrine de parceiros tem a vez; a foto da pessoa toma o lugar da logo de canto (a marca vai em outra lâmina).
        if (x.vitrine_de_logos && x.vitrine_de_logos.length && x.vitrine_tipo !== "marca_real") return c;
        // 17/10 (teste real: o gerador desenhou a pessoa pelo nome na cena): o nome sai da descrição da imagem.
        const semONome = (v: unknown) => typeof v === "string" ? v.split(p.nome).join("a pessoa da foto real") : v;
        const layout = c.layout ? { ...c.layout, imagem: semONome(c.layout.imagem) as string, ponto_focal: semONome(c.layout.ponto_focal) as string } : c.layout;
        return { ...c, layout, ilustracao: semONome(c.ilustracao) as string, vitrine_de_logos: [{ caminho: achada.caminho, nome: p.nome }], vitrine_area: areaDaPessoaReal(c.layout?.zona_texto ?? ""), vitrine_tipo: "pessoa_real" } as CardDirecao;
      });
    }
    if (fotos.length) avisosDoDiretor = [...avisosDoDiretor, "Foto de pessoa pública com licença livre, para conteúdo informativo. Em anúncio ou como se ela endossasse a marca, precisa da autorização dela."];
    // 17/10 (dono: "fazer o print real também"): página pública vira print de verdade (navegador remoto, sessão própria
    // e curta), colado pelo código num quadro da lâmina. Sem o navegador ligado ou com erro: aviso, a lâmina segue.
    for (const pg of normalizarPaginasReais(brutoDoDiretor ? brutoDoDiretor.paginas_reais : null, ordens)) {
      const print = await printDaPagina(clientId, pg.url, pg.celular).catch((e) => ({ erro: registrarFalha("estudio-arte: print real não veio", e, { url: pg.url }) }));
      if ("erro" in print) {
        avisosDoDiretor = [...avisosDoDiretor, `O print real de ${pg.url} não veio (${print.erro}): a lâmina sai com o quadro liso. Envie o print como foto se precisar.`];
        continue;
      }
      direcao.cards = direcao.cards.map((c) => {
        const x = c as CardDirecao & { vitrine_de_logos?: LogoDaVitrine[]; vitrine_tipo?: string };
        if (pg.laminas.indexOf(c.ordem) < 0) return c;
        // Vitrine de parceiros e foto de pessoa têm a vez; o print toma o lugar da logo de canto.
        if (x.vitrine_de_logos && x.vitrine_de_logos.length && x.vitrine_tipo !== "marca_real") return c;
        return { ...c, vitrine_de_logos: [{ caminho: print.caminho, nome: pg.url }], vitrine_area: areaDaPaginaReal(c.layout?.zona_texto ?? "", pg.celular), vitrine_tipo: pg.celular ? "pagina_real_celular" : "pagina_real" } as CardDirecao;
      });
      fontesDaWeb = [...fontesDaWeb, { url: print.url, titulo: `Print real: ${print.titulo || pg.url}` }];
    }
    const fontes = notaDasFontes({ daWeb: fontesDaWeb, doDiretor: brutoDoDiretor ? brutoDoDiretor.fontes_da_pesquisa : null, logos, icones, fotos });
    direcao.fontes_da_pesquisa = fontes.length ? fontes : null;
    if (!fontes.some((f) => f.tipo === "pesquisa")) avisosDoDiretor = [...avisosDoDiretor, "O diretor não trouxe fonte da pesquisa: confira menus, botões e passos antes de publicar."];
  }

  // Formato escolhido na tela (o 4:5 fica sem o campo, como sempre foi).
  if (formato !== "feed_4x5") direcao.formato = formato;
  if (campanha) {
    direcao.campanha_id = campanha.id;
    // 22/10/2026: com padrão visual, as referências dele vão sempre na frente (todas as peças com o mesmo
    // guia) e a fidelidade é "inspirada" (mesmo sistema gráfico, composição nova, nada editado da referência).
    const padraoDaCampanha = normalizarPadrao(campanha.briefing && typeof campanha.briefing === "object" ? (campanha.briefing as Record<string, unknown>).padrao : null);
    if (padraoDaCampanha) {
      const comPadrao = referenciasDaPecaComPadrao(padraoDaCampanha, direcao.referencias_ids, direcao.fidelidade_referencia);
      direcao.referencias_ids = comPadrao.referencias_ids;
      direcao.fidelidade_referencia = comPadrao.fidelidade_referencia as typeof direcao.fidelidade_referencia;
    } else if (!direcao.referencias_ids?.length && campanha.referencias_ids?.length) direcao.referencias_ids = campanha.referencias_ids.slice(0, MAX_REFERENCIAS);
  }
  if (rapida) {
    // Os avisos da conferência ficam na arte (o histórico mostra); os de uma direção anterior saem.
    const antigos = existente?.direcao.conferencia_do_pedido?.avisos ?? [];
    const daDecisao = rapida.gravada.avisos.filter((a) => antigos.indexOf(a) < 0);
    direcao.arte_rapida = {
      ...rapida.gravada,
      avisos: [...new Set([...daDecisao, ...avisosDoPedido])].slice(0, 6),
      campanha_id: campanha ? campanha.id : null,
      textos: rapida.documentos,
    };
    // 02/10 (dono): o nome da arte é o título que o diretor escreveu na capa, não o pedido (vale no histórico,
    // no item da Agenda e no nome do arquivo entregue). O do pedido fica só se a capa não tiver texto.
    direcao = comTituloDaArte(direcao);
    const marcaPedida = texto(corpo.marca_id, 64);
    const marcaAntes = existente?.direcao.marca_id ?? null;
    if (UUID.test(marcaPedida)) direcao.marca_id = marcaPedida;
    else if (marcaAntes) direcao.marca_id = marcaAntes;
    custo = arred(custo + rapida.custoJev);
  }
  // A resposta da arte rápida leva o que foi decidido (sem os textos longos) e os avisos.
  const extraDaRapida = rapida && direcao.arte_rapida ? { arte_rapida: { ...direcao.arte_rapida, textos: undefined }, avisos: rapida.avisos } : {};
  // 02/10: de onde veio a informação, a conferência da fidelidade e o conteúdo revisado (a tela mostra).
  const extraDoConteudo = { fontes: direcao.fontes_da_pesquisa ?? [], conferencia_da_fidelidade: direcao.conferencia_da_fidelidade ?? null, conteudo_revisado: direcao.conteudo_revisado ?? null };

  if (existente) {
    // Mantém o que a equipe escolheu na tela (referências do conjunto e de cada
    // lâmina, fotos do acervo) quando a direção nova não troca.
    const anterior = existente.direcao;
    const cardsMesclados = direcao.cards.map((c) => {
      const velho = anterior.cards.find((v) => v.ordem === c.ordem);
      return {
        ...c,
        imagens_ids: c.imagens_ids?.length ? c.imagens_ids : velho?.imagens_ids,
        referencias_ids: velho?.referencias_ids,
        fotos_livres: velho?.fotos_livres,
        // Frente E: a fidelidade escolhida na lâmina também fica.
        ...(velho && velho.fidelidade_referencia ? { fidelidade_referencia: velho.fidelidade_referencia } : {}),
      };
    });
    // Frente AE: na arte rápida, as fotos e as logos do pedido voltam para as lâminas novas.
    const cardsFinais = rapida
      ? cardsMesclados.map((c) => {
        const novo = direcao.cards.find((x) => x.ordem === c.ordem);
        return novo && novo.fotos_livres?.length ? { ...c, fotos_livres: novo.fotos_livres } : c;
      })
      : cardsMesclados;
    const atualizado = await mutarTrabalho(existente.id, (x) => ({
      direcao: {
        ...direcao,
        cards: cardsFinais,
        referencias_ids: anterior.referencias_ids,
        // Frente E: a fidelidade do trabalho e os papéis dos quadros das pranchas ficam.
        ...(anterior.fidelidade_referencia ? { fidelidade_referencia: anterior.fidelidade_referencia } : {}),
        ...(anterior.pranchas ? { pranchas: anterior.pranchas } : {}),
        pedido: instrucao || null,
        // Direção nova, cena nova: o fundo contínuo nasce de novo (e um trecho atrasado não volta).
        panorama: panoramaApagado(anterior.panorama),
      },
      custo_usd: arred(num(x.custo_usd) + custo),
    }));
    return json({ trabalho: atualizado, custo_usd: custo, saldo_usd: saldo, reserva_usada: reserva, modo: direcao.origem ?? modoPedido, miolo_enxuto: mioloEnxuto, miolo_longo: mioloLongo, dividir_em_duas: dividirEmDuas, avisos_do_pedido: avisosDoPedido, ...extraDaRapida, ...extraDoConteudo });
  }

  // 04/12/2026: a ordem que criou esta direção fica no trabalho (a geração leva ao gerador; a próxima direção sem ordem apaga).
  if (instrucao) direcao.pedido = instrucao;
  const { data: criado, error } = await db
    .from("estudio_trabalhos")
    .insert({
      id: trabalhoId,
      client_id: clientId,
      task_id: item.tarefa.id || null,
      // 19/10: a arte do Estúdio livre nasce marcada; a da Mesa fica no padrão do banco ('mesa').
      ...(rapida && rapida.origem === "laboratorio" ? { origem: "laboratorio" } : {}),
      status: "dirigido",
      direcao,
      modelo_imagem_id: modeloImagem.id,
      qualidade,
      cards: [],
      custo_usd: arred(custo),
      criado_por: ch.userId,
    })
    .select("*")
    .single();
  if (error) throw new ErroEstudio(503, "gravacao_falhou", "A direção foi escrita, mas o trabalho não foi gravado.", { uso_id: usoId });

  return json({ trabalho: criado, custo_usd: custo, saldo_usd: saldo, reserva_usada: reserva, modo: direcao.origem ?? modoPedido, miolo_enxuto: mioloEnxuto, miolo_longo: mioloLongo, dividir_em_duas: dividirEmDuas, avisos_do_pedido: avisosDoPedido, ...extraDaRapida, ...extraDoConteudo });
}

// ------------------------------------------------------ mundo real (02/10)

/** Busca JSON do Commons (só a API do Commons, com tempo e teto). */
async function jsonDoCommons(url: string): Promise<unknown> {
  const res = await fetch(url, { headers: { "User-Agent": "AceleriqEstudio/1.0 (https://aceleriq.com.br)", Accept: "application/json" }, signal: AbortSignal.timeout(12_000), redirect: "error" });
  if (!res.ok) {
    await res.body?.cancel().catch(() => {});
    throw new Error(`commons_${res.status}`);
  }
  const bytes = await lerComTeto(res, 1024 * 1024, false);
  if (!bytes) throw new Error("commons_grande");
  return JSON.parse(new TextDecoder().decode(bytes));
}

/**
 * A logo oficial da marca no Wikimedia Commons: o arquivo que o diretor achou na pesquisa ou, sem ele, o da busca
 * do Commons escolhido em código (nome da marca e "logo" no título); a miniatura PNG que o Commons gera, baixada
 * só de upload.wikimedia.org (até 3 MB) e guardada na pasta do cliente. Null sem uma que sirva.
 */
async function logoRealDoCommons(clientId: string, nome: string, arquivoDoDiretor: string | null): Promise<{ caminho: string; logo: LogoDoCommons } | null> {
  const slug = slugDoSimpleIcons(nome) || "marca";
  let arquivo = arquivoDoDiretor ? arquivoDoCommons(arquivoDoDiretor) : null;
  let info = arquivo ? lerInfoDoCommons(await jsonDoCommons(urlDaInfoDoCommons(arquivo)), arquivo) : null;
  if (!info) {
    arquivo = escolherNaBusca(await jsonDoCommons(urlDaBuscaNoCommons(nome)), nome);
    info = arquivo ? lerInfoDoCommons(await jsonDoCommons(urlDaInfoDoCommons(arquivo)), arquivo) : null;
  }
  if (!info || !hostDoCommonsPermitido(info.url)) return null;
  const res = await fetch(info.url, { headers: { "User-Agent": "AceleriqEstudio/1.0 (https://aceleriq.com.br)", Accept: "image/png,image/*;q=0.8" }, signal: AbortSignal.timeout(15_000), redirect: "error" });
  const tipo = (res.headers.get("content-type") || "").toLowerCase();
  if (!res.ok || tipo.indexOf("image/") !== 0) {
    await res.body?.cancel().catch(() => {});
    return null;
  }
  const bytes = await lerComTeto(res, MAX_BYTES_DA_LOGO_REAL, false);
  const mime = bytes ? mimeDe(bytes) : null;
  if (!bytes || !mime || mime === "image/gif") return null;
  const caminho = `${clientId}/pedidos/marcas/${slug}-${(await sha256Hex(new TextEncoder().encode(info.url))).slice(0, 10)}.${extensaoDe(mime)}`;
  const { error } = await servico().storage.from("mesa").upload(caminho, new Blob([new Uint8Array(bytes)], { type: mime }), { contentType: mime, upsert: true });
  if (error) throw error;
  return { caminho, logo: info };
}

/**
 * 17/10: a foto real de uma pessoa pública no Wikimedia Commons: o arquivo que o diretor achou ou a imagem principal
 * do verbete da Wikipédia em português; baixada só de upload.wikimedia.org (até 6 MB), JPG ou PNG, e guardada na
 * pasta do cliente. Null sem uma que sirva (não chuta outra pessoa).
 */
async function fotoRealDoCommons(clientId: string, nome: string, arquivoDoDiretor: string | null): Promise<{ caminho: string; foto: LogoDoCommons } | null> {
  let arquivo = arquivoDoDiretor ? arquivoDoCommons(arquivoDoDiretor) : null;
  let info = arquivo ? lerInfoDoCommons(await jsonDoCommons(urlDaInfoDaFotoNoCommons(arquivo)), arquivo) : null;
  if (info && (info.largura ?? 0) < LARGURA_MINIMA_DA_FOTO) info = null;
  if (!info) {
    arquivo = arquivoDoVerbete(await jsonDoCommons(urlDaImagemDoVerbete(nome)));
    info = arquivo ? lerInfoDoCommons(await jsonDoCommons(urlDaInfoDaFotoNoCommons(arquivo)), arquivo) : null;
    if (info && (info.largura ?? 0) < LARGURA_MINIMA_DA_FOTO) info = null;
  }
  // 17/10: o verbete trouxe foto pequena (quadro de vídeo)? Busca outras fotos dela no Commons e fica com a maior.
  if (!info) {
    const candidatos = fotosNaBusca(await jsonDoCommons(urlDaBuscaDeFotoNoCommons(nome)), nome);
    info = maiorFoto(await Promise.all(candidatos.map((c) => jsonDoCommons(urlDaInfoDaFotoNoCommons(c)).then((j) => lerInfoDoCommons(j, c)).catch(() => null))));
  }
  if (!info || !hostDoCommonsPermitido(info.url)) return null;
  const res = await fetch(info.url, { headers: { "User-Agent": "AceleriqEstudio/1.0 (https://aceleriq.com.br)", Accept: "image/jpeg,image/png;q=0.9" }, signal: AbortSignal.timeout(15_000), redirect: "error" });
  const tipo = (res.headers.get("content-type") || "").toLowerCase();
  if (!res.ok || tipo.indexOf("image/") !== 0) {
    await res.body?.cancel().catch(() => {});
    return null;
  }
  const bytes = await lerComTeto(res, MAX_BYTES_DA_FOTO_REAL, false);
  const mime = bytes ? mimeDe(bytes) : null;
  if (!bytes || !mime || mime === "image/gif") return null;
  const slug = slugDoSimpleIcons(nome) || "pessoa";
  const caminho = `${clientId}/pedidos/pessoas/${slug}-${(await sha256Hex(new TextEncoder().encode(info.url))).slice(0, 10)}.${extensaoDe(mime)}`;
  const { error } = await servico().storage.from("mesa").upload(caminho, new Blob([new Uint8Array(bytes)], { type: mime }), { contentType: mime, upsert: true });
  if (error) throw error;
  return { caminho, foto: info };
}

/**
 * 17/10: o print de uma página pública pelo navegador remoto (ação interna print_publico: sessão própria e curta,
 * nunca a do cliente). Volta o caminho do PNG na pasta do cliente.
 */
async function printDaPagina(clientId: string, url: string, celular: boolean): Promise<{ caminho: string; url: string; titulo: string }> {
  const segredo = await chaveDoCofre("CRON_SECRET").catch(() => "");
  const chaveDeServico = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  if (!segredo || !chaveDeServico) throw new Error("navegador sem a chave interna");
  const r = await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/navegador-remoto`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${chaveDeServico}`, "x-cron-secret": segredo },
    body: JSON.stringify({ acao: "interno", interno_acao: "print_publico", cliente_id: clientId, url, celular }),
    signal: AbortSignal.timeout(90_000),
  });
  const j = await r.json().catch(() => null) as { print?: { caminho?: string; url?: string; titulo?: string }; mensagem?: string } | null;
  const caminho = j && j.print && typeof j.print.caminho === "string" ? j.print.caminho : "";
  if (!r.ok || !caminho || caminho.indexOf(`${clientId}/`) !== 0) throw new Error((j && j.mensagem) || `navegador respondeu ${r.status}`);
  return { caminho, url: String(j!.print!.url || url), titulo: String(j!.print!.titulo || "") };
}

// ------------------------------------------------------ fiel ao pedido (frente AG)

/** O que vale como contexto confirmado na conferência: campanha escolhida, textos dos arquivos, marca e o roteiro do item. */
function fontesConfirmadas(campanha: CampanhaDaLamina | null, documentos: DocumentoDaArteRapida[], nomeDaMarca: string, item: ItemDaAgenda | null): string[] {
  const saida: string[] = [];
  if (campanha) {
    const b = briefingDaCampanha(campanha);
    saida.push([campanha.nome, b.oferta, b.mensagem_central, b.produtos.map((p) => p.nome).join(", "), campanha.identidade?.selo?.texto ?? "", texto((campanha.briefing ?? {} as Record<string, unknown>).cta, 300)].filter(Boolean).join(". "));
  }
  for (const d of documentos) saida.push(d.texto.slice(0, 4000));
  if (nomeDaMarca) saida.push(nomeDaMarca);
  if (item) saida.push([item.tarefa.title, texto(item.tarefa.description, 4000), texto(item.post?.default_caption, 1500)].filter(Boolean).join("\n"));
  return saida.filter(Boolean);
}

/**
 * Conferência do texto da direção contra o pedido: em código (fato inventado,
 * fato do pedido que faltou) e, na arte rápida, a nota do Jev (Score). Só
 * aviso para a equipe; nunca gera de novo (sem laço de correção).
 */
async function conferirTextoDoPedido(
  ch: Chamador,
  clientId: string,
  trabalhoId: string,
  e: { pedido: string; confirmados: string[]; cards: CardDirecao[]; comJev: boolean },
): Promise<{ avisos: string[]; nota: number | null; confianca: number | null; custo: number }> {
  const textos = e.cards.map((c) => ({ ordem: c.ordem, texto: c.texto_exato || "" }));
  const doCodigo = conferirTextoContraOPedido(textos, { pedido: e.pedido, confirmados: e.confirmados });
  const avisos = doCodigo.avisos.slice();
  let nota: number | null = null;
  let confianca: number | null = null;
  let custo = 0;
  if (e.comJev) {
    try {
      const r = await jevPerguntar({ state: estadoDaFidelidade(e.pedido, e.confirmados, textos), questions: { fiel: perguntaDaFidelidade() as PerguntaJev } });
      const cobrado = await cobrarJev(r, { clientId, tarefa: "estudio", referencia: { tipo: "estudio_trabalho", id: trabalhoId }, criadoPor: ch.userId }).catch(() => null);
      custo = cobrado?.custoUsd ?? 0;
      const f = r.answers.fiel;
      nota = notaScore(f);
      confianca = typeof f?.confidence === "number" ? f.confidence : null;
      const aviso = avisoDaFidelidade(f);
      if (aviso) avisos.push(aviso);
    } catch (err) {
      if (!(err instanceof JevErro)) throw err;
      // Sem o Jev fica a conferência em código.
    }
  }
  return { avisos, nota, confianca, custo };
}

// ------------------------------------------------------ arte rápida (frente AE)

/** O código de foto do pedido (F1, F2...) que o diretor pôs em cada lâmina, pela mesma ordem de cardsDoDiretor. */
function codigosDasFotosDoDiretor(bruto: unknown, postUnico: boolean): Record<number, string> {
  const lista = (Array.isArray(bruto) ? bruto : []) as Record<string, any>[];
  const validos = lista
    .filter((c) => c && Array.isArray(c.blocos) && c.blocos.some((b: any) => texto(b?.texto)))
    .sort((a, b) => num(a.ordem) - num(b.ordem))
    .slice(0, postUnico ? 1 : MAX_CARDS);
  const codigos: Record<number, string> = {};
  validos.forEach((c, i) => {
    codigos[i + 1] = texto(c.imagem_acervo, 8).toUpperCase();
  });
  return codigos;
}

/** Item sintético da arte rápida (sem task_id): o preparo e a legenda leem o pedido como se fosse a pauta. */
function itemSinteticoDaArteRapida(clientId: string, a: ArteRapida, campanhaId: string | null): ItemDaAgenda {
  return {
    tarefa: {
      id: "",
      project_id: "",
      title: a.titulo,
      description: descricaoDoItemDaArteRapida(a),
      delivery_type: a.peca === "carrossel" ? "carousel" : "static",
      due_date: null,
      deleted_at: null,
    },
    clientId,
    projeto: { id: "", name: "" },
    post: null,
    // Contínuo desligado por padrão (custa mais); a campanha entra pelo mesmo caminho do item do plano.
    itemProposta: { carrossel_infinito: false, campanha_id: campanhaId },
  };
}

/** O item da arte rápida para a legenda (trabalho sem task_id). Outro trabalho sem item: erro de sempre. */
function itemDaArteRapida(t: Trabalho): ItemDaAgenda {
  const a = arteRapidaDa(t.direcao);
  if (!a) throw new ErroEstudio(409, "trabalho_sem_item", "Este trabalho não está ligado a um item da agenda.");
  return itemSinteticoDaArteRapida(t.client_id, a, t.direcao.campanha_id ?? null);
}

/** Campanhas do cliente (da marca pedida) que o Jev pode reconhecer no pedido (as que não acabaram, mais novas primeiro). */
async function campanhasParaAArteRapida(clientId: string, marca: MarcaLeve | null): Promise<CampanhaCandidata[]> {
  const { data } = await servico()
    .from("mesa_campanhas")
    .select("*")
    .eq("client_id", clientId)
    .neq("status", "encerrada")
    .order("criado_em", { ascending: false })
    .limit(40);
  return ((data as Record<string, unknown>[] | null) ?? []).filter((c) => campanhaDaMarca(c.identidade, marca)).slice(0, 20).map((c) => ({
    id: String(c.id),
    nome: texto(c.nome, 120),
    objetivo: texto(c.objetivo, 300) || null,
    identidade: c.identidade ?? null,
    briefing: c.briefing ?? null,
    periodo_inicio: typeof c.periodo_inicio === "string" ? c.periodo_inicio : null,
    periodo_fim: typeof c.periodo_fim === "string" ? c.periodo_fim : null,
  }));
}

/**
 * Até 8 imagens do pedido à vista do diretor (02/10: eram 4), na ordem do que mais pesa: Fazer igual, fotos
 * de compor e rostos, referências (as do post do Instagram por último). As logos só entram na geração; as que
 * passam do teto o diretor conhece pelo código, nome e papel. Cada uma vai na cópia leve (nunca o arquivo cru).
 */
async function imagensDoPedidoParaODiretor(a: ArteRapida, fotos: ImagemAcervo[]): Promise<{ imagens: ImagemEntrada[]; avisos: string[] }> {
  const ordem: Record<string, number> = { arte_para_melhorar: 0, foto: 1, rosto: 1, referencia: 2 };
  const doPost = (x: { caminho: string | null }) => (x.caminho && x.caminho.indexOf("/pedidos/instagram/") >= 0 ? 1 : 0);
  const alvos = a.arquivos
    .filter((x) => x.papel !== "logo")
    .sort((x, y) => ordem[x.papel] - ordem[y.papel] || doPost(x) - doPost(y))
    .slice(0, MAX_IMAGENS_VISTAS_PELO_DIRETOR);
  const imagens: ImagemEntrada[] = [];
  const avisos: string[] = [];
  for (const arq of alvos) {
    try {
      if (arq.imagem_id) {
        const f = fotos.find((x) => x.id === arq.imagem_id);
        if (f) imagens.push(await anexoLeve(f.storage_bucket || "mesa", f.storage_path, arq.codigo));
      } else if (arq.caminho) {
        imagens.push(await anexoLeve("mesa", arq.caminho, arq.codigo));
      }
    } catch (e) {
      registrarFalha("estudio-arte: arquivo do pedido não abriu para o diretor", e, { nome: arq.nome });
      avisos.push(`O diretor não conseguiu abrir ${arq.nome}: ele seguiu pelo texto.`);
    }
  }
  return { imagens, avisos };
}

/**
 * 02/10: a fidelidade do pedido. Só existe com conteúdo de referência (post com conteúdo, "Fazer igual" ou
 * referência). A da tela vale; senão o padrão pelo pedido (Fazer igual = Idêntico; "outra ideia" = Criativo;
 * o resto, Próximo). `comLeitura`: os cards foram lidos (vale mesmo sem post nem Fazer igual).
 */
function fidelidadeDoPedido(
  daTela: Fidelidade | null,
  pedido: string,
  arquivos: ArteRapida["arquivos"],
  post: ArteRapida["post"] | null,
  comLeitura = false,
): Pick<ArteRapida, "fidelidade" | "fidelidade_por"> {
  const temFazerIgual = arquivos.some((a) => a.papel === "arte_para_melhorar");
  const temReferencia = comLeitura || temFazerIgual || arquivos.some((a) => a.papel === "referencia") || !!(post && usaConteudoDoPost(post.modo));
  if (!temReferencia) return { fidelidade: null, fidelidade_por: null };
  if (daTela) return { fidelidade: daTela, fidelidade_por: "equipe" };
  const padrao = fidelidadePadrao({ temFazerIgual, pedido });
  // 04/12/2026: Referência solta é só estilo (não tem conteúdo a seguir): sem fidelidade de conteúdo, a não ser
  // que o pedido mande fazer igual. Antes virava Próximo pela regra e puxava o gancho e a estrutura dela.
  const soConteudoDeEstilo = !comLeitura && !temFazerIgual && !(post && usaConteudoDoPost(post.modo));
  if (soConteudoDeEstilo && padrao !== "identico") return { fidelidade: null, fidelidade_por: null };
  return { fidelidade: padrao, fidelidade_por: "regra" };
}

/**
 * 02/10: lê o texto dos cards da referência (as imagens do post, em qualquer modo que usa o conteúdo, e as de
 * "Fazer igual"), pelo modelo de leitura (visão, barato), numa chamada; guardado pelos caminhos (ler de novo
 * não paga). Falha: segue sem a leitura, com aviso. Saldo, cota e chave sobem.
 */
async function lerCardsDaReferencia(clientId: string, trabalhoId: string, a: ArteRapida, fotos: ImagemAcervo[], userId: string | null): Promise<{ leitura: LeituraDosCards | null; custo: number; aviso?: string }> {
  const alvos: { bucket: string; caminho: string; nome: string }[] = [];
  const post = a.post ?? null;
  if (post && usaConteudoDoPost(post.modo)) {
    const doPost = (post.imagens && post.imagens.length ? post.imagens : a.arquivos.filter((x) => x.caminho && x.caminho.indexOf(`/pedidos/instagram/${post.codigo}/`) >= 0).map((x) => x.caminho as string))
      .filter((c) => c.indexOf(`${clientId}/`) === 0 && c.indexOf("..") < 0);
    doPost.forEach((c, i) => alvos.push({ bucket: "mesa", caminho: c, nome: `card-${i + 1}` }));
  }
  for (const arq of a.arquivos.filter((x) => x.papel === "arte_para_melhorar")) {
    const f = arq.imagem_id ? fotos.find((x) => x.id === arq.imagem_id) : null;
    if (f) alvos.push({ bucket: f.storage_bucket || "mesa", caminho: f.storage_path, nome: arq.codigo });
    else if (arq.caminho) alvos.push({ bucket: "mesa", caminho: arq.caminho, nome: arq.codigo });
  }
  const lista = alvos.slice(0, 10);
  if (!lista.length) return { leitura: null, custo: 0 };
  const chave = (await sha256Hex(new TextEncoder().encode(lista.map((x) => `${x.bucket}:${x.caminho}`).join("|")))).slice(0, 24);
  const caminho = `${pastaDasLeituras(clientId)}/cards-${chave}.json`;
  const guardada = await leituraGuardada(caminho);
  if (guardada && guardada.versao === VERSAO_DA_LEITURA_DOS_CARDS) {
    const l = leituraGravada(guardada.leitura);
    if (l) return { leitura: l, custo: 0 };
  }
  const imagens: ImagemEntrada[] = [];
  for (const x of lista) {
    try {
      imagens.push(await anexoLeve(x.bucket, x.caminho, x.nome));
    } catch (e) {
      registrarFalha("estudio-arte: card da referência não abriu para a leitura", e, { caminho: x.caminho });
    }
  }
  if (!imagens.length) return { leitura: null, custo: 0, aviso: "As imagens do post não abriram para ler o texto dos cards: a arte seguiu pela legenda." };
  const leitor = await modeloDoPapel("leitura");
  const r = await lerCardsDoPost(imagens, post ? post.legenda : null, async (sistema, pedido, imgs) => {
    const x = await chamarTexto({
      clientId,
      tarefa: "leitura_referencia",
      agente: "leitor",
      modeloId: leitor.id,
      sistema,
      mensagens: [{ papel: "usuario", conteudo: pedido, imagens: imgs }],
      esquemaJson: ESQUEMA_LEITURA_DOS_CARDS,
      maxTokensSaida: 4_000,
      timeoutMs: 120_000,
      referencia: { tipo: "estudio_trabalho", id: trabalhoId },
      criadoPor: userId,
    });
    return { json: x.json, custoUsd: x.custoUsd };
  }, erroQueSobe);
  if (r.leitura) await guardarLeitura(caminho, { versao: VERSAO_DA_LEITURA_DOS_CARDS, lido_em: new Date().toISOString(), leitura: r.leitura });
  else if (r.erro) registrarFalha("estudio-arte: leitura dos cards falhou", new Error(r.erro), { trabalho_id: trabalhoId });
  return { leitura: r.leitura, custo: r.custoUsd, aviso: r.leitura ? undefined : "Não deu para ler o texto dos cards agora: a arte seguiu pela legenda e pelas imagens." };
}

// ------------------------------------ inventário da referência e preenchimento completo (22/10/2026)
//
// modulos/inventario-da-referencia.ts: cada elemento com texto da referência (balão, caixa, selo, lista,
// seta com rótulo, tabela, preço) lido uma vez por visão e guardado; na geração, o texto NOVO de cada um
// (uma chamada ao redator por lâmina, guardada). Nada fica vazio e nada leva o texto da referência.

/** A visão do inventário (modelo de leitura, barato), numa chamada. */
async function lerInventarioPorVisao(clientId: string, trabalhoId: string, userId: string | null, sistema: string, pedido: string, imagens: ImagemEntrada[]) {
  const leitor = await modeloDoPapel("leitura");
  const r = await chamarTexto({
    clientId,
    tarefa: "leitura_referencia",
    agente: "leitor",
    modeloId: leitor.id,
    sistema,
    mensagens: [{ papel: "usuario", conteudo: pedido, imagens }],
    esquemaJson: ESQUEMA_INVENTARIO_DA_REFERENCIA,
    maxTokensSaida: 4_000,
    timeoutMs: 120_000,
    referencia: { tipo: "estudio_trabalho", id: trabalhoId },
    criadoPor: userId,
  });
  return { json: r.json, custoUsd: r.custoUsd };
}

/** O redator dos textos dos elementos (o mesmo do texto enxuto na geração), numa chamada curta. */
async function escreverPreenchimento(clientId: string, trabalhoId: string, userId: string | null, sistema: string, pedido: string) {
  const redator = await modeloDoPapel("diretor_arte");
  const r = await chamarTexto({
    clientId,
    tarefa: "estudio",
    agente: "diretor_arte",
    modeloId: redator.id,
    raciocinio: raciocinioPara(redator, ["low", "medium"]),
    sistema,
    mensagens: [{ papel: "usuario", conteudo: pedido }],
    esquemaJson: ESQUEMA_PREENCHIMENTO_DA_REFERENCIA,
    maxTokensSaida: 2_000,
    timeoutMs: 90_000,
    referencia: { tipo: "estudio_trabalho", id: trabalhoId },
    criadoPor: userId,
  });
  return { json: r.json, custoUsd: r.custoUsd };
}

/**
 * Arte rápida: inventário das imagens de referência do pedido (Referência, Fazer igual e as do post), uma
 * chamada de visão guardada pelos caminhos. Falha: segue sem o inventário (como antes), com aviso.
 */
function pedeFazerIgualNaArteRapida(arte: ArteRapida): boolean {
  return arte.arquivos.some((a) => a.papel === "arte_para_melhorar") ||
    fidelidadePadrao({ temFazerIgual: false, pedido: arte.pedido }) === "identico";
}

async function inventarioDaArteRapida(clientId: string, trabalhoId: string, a: ArteRapida, fotos: ImagemAcervo[], userId: string | null): Promise<{ inventario: InventarioDaReferencia | null; custo: number; aviso?: string }> {
  const alvos: { bucket: string; caminho: string; nome: string }[] = [];
  // 04/12/2026: Referência é só estilo; o inventário (balões, caixas, selos a reproduzir) é de Fazer igual, ou da
  // Referência quando o pedido manda fazer igual (Idêntico).
  for (const arq of a.arquivos.filter((x) => x.papel === "arte_para_melhorar" || (x.papel === "referencia" && pedeFazerIgualNaArteRapida(a)))) {
    const f = arq.imagem_id ? fotos.find((x) => x.id === arq.imagem_id) : null;
    if (f) alvos.push({ bucket: f.storage_bucket || "mesa", caminho: f.storage_path, nome: arq.codigo });
    else if (arq.caminho && arq.caminho.indexOf(`${clientId}/`) === 0 && arq.caminho.indexOf("..") < 0) alvos.push({ bucket: "mesa", caminho: arq.caminho, nome: arq.codigo });
  }
  const lista = alvos.slice(0, MAX_IMAGENS_DO_INVENTARIO);
  if (!lista.length) return { inventario: null, custo: 0 };
  const imagens: ImagemEntrada[] = [];
  const r = await inventarioDasImagens(lista.map((x) => `${x.bucket}:${x.caminho}`).join("|"), imagens, {
    pasta: pastaDasLeituras(clientId),
    lerGuardado: leituraGuardada,
    guardar: guardarLeitura,
    sobe: erroQueSobe,
    ler: (sistema, pedido, imgs) => lerInventarioPorVisao(clientId, trabalhoId, userId, sistema, pedido, imgs),
  }, async () => {
    for (const x of lista) {
      try {
        imagens.push(await anexoLeve(x.bucket, x.caminho, x.nome));
      } catch (e) {
        registrarFalha("estudio-arte: imagem da referência não abriu para o inventário", e, { caminho: x.caminho });
      }
    }
    return imagens;
  });
  if (r.erro) registrarFalha("estudio-arte: inventário da referência falhou", new Error(r.erro), { trabalho_id: trabalhoId });
  return { inventario: r.inventario, custo: r.custoUsd, aviso: r.erro ? "Os balões e caixas das referências não foram lidos agora: a arte seguiu sem o mapa dos elementos." : undefined };
}

/** Ganchos da tabela ganchos_vencedores (outra frente), só como inspiração; sem a tabela ou com erro, nenhum. */
async function ganchosVencedores(clientId: string): Promise<string[]> {
  try {
    const db = servico();
    let r = await db.from("ganchos_vencedores").select("*").eq("client_id", clientId).limit(12);
    // Tabela sem client_id (ganchos da casa): os gerais.
    if (r.error) r = await db.from("ganchos_vencedores").select("*").limit(12);
    return r.error ? [] : ganchosParaInspiracao(r.data);
  } catch {
    return [];
  }
}

/**
 * O mapa "elemento -> texto" desta lâmina na geração. Replicar: inventário da referência 1 (guardado por
 * referência). Arte rápida: o inventário do pedido. Fora do anúncio e dos níveis Criativa/Criativo (a
 * composição é nova). Sem elemento: null, e a geração segue como antes.
 */
async function preenchimentoNaGeracao(
  t: Trabalho,
  card: CardDirecao,
  e: { ordem: number; total: number; ads: boolean; replicar: boolean; fidelidade: FidelidadeDaReferencia; refId: string | null; refImagem: ImagemEntrada | null; userId: string; avisos: string[] },
): Promise<{ preenchimento: PreenchimentoDaLamina | null; custo: number }> {
  // 04/12/2026: a copy literal da equipe não ganha texto de elementos da referência.
  if (e.ads || card.texto_literal) return { preenchimento: null, custo: 0 };
  const rapida = arteRapidaDa(t.direcao);
  let inventario: InventarioDaReferencia | null = null;
  let custo = 0;
  const deps = { pasta: pastaDasLeituras(t.client_id), lerGuardado: leituraGuardada, guardar: guardarLeitura, sobe: erroQueSobe };
  if (e.replicar) {
    if (soltaAComposicao(e.fidelidade) || !e.refId || !e.refImagem) return { preenchimento: null, custo: 0 };
    const img = e.refImagem;
    const r = await inventarioDasImagens(`ref:${e.refId}`, [img], { ...deps, ler: (sistema, pedido, imgs) => lerInventarioPorVisao(t.client_id, t.id, e.userId, sistema, pedido, imgs) });
    if (r.erro) registrarFalha("estudio-arte: inventário da referência falhou", new Error(r.erro), { trabalho_id: t.id, referencia_id: e.refId });
    inventario = r.inventario;
    custo += r.custoUsd;
  } else if (rapida?.inventario_da_referencia && rapida.fidelidade !== "criativo" && pedeFazerIgualNaArteRapida(rapida)) {
    inventario = rapida.inventario_da_referencia;
  }
  if (!inventario) return { preenchimento: null, custo };
  const laminas = t.direcao.cards.map((c) => `${c.ordem}. ${String(c.texto_exato || "").replace(/\s+/g, " ")}`).join("\n");
  const pauta = [rapida ? `Pedido: ${rapida.pedido}` : "", t.direcao.conceito ? `Conceito: ${t.direcao.conceito}` : "", `Lâminas da série:\n${laminas}`].filter(Boolean).join("\n");
  const fonte = [pauta, rapida ? textoDaLeitura(rapida.leitura_dos_cards) : ""].join("\n");
  const ganchos = await ganchosVencedores(t.client_id);
  const r = await preencherLamina(
    { inventario, ordem: e.ordem, total: e.total, textoDaLamina: card.texto_exato, pauta, fonte, ganchos },
    { ...deps, escrever: (sistema, pedido) => escreverPreenchimento(t.client_id, t.id, e.userId, sistema, pedido) },
  );
  if (r.aviso) e.avisos.push(r.aviso);
  return { preenchimento: r.preenchimento, custo: custo + r.custoUsd };
}

/**
 * rapida_preparar { client_id, pedido, peca?, campanha_id?, arquivos?, documentos?, formato?, laminas?, marca_id?, modelo_imagem_id?, qualidade? }
 *   -> o mesmo retorno do preparar ({ trabalho, custo_usd, ... }) mais { arte_rapida, avisos }.
 * A arte avulsa, fora do plano do mês: o Jev decide o que ficou em
 * "Automático" (arte única ou carrossel, a campanha citada, o papel de cada
 * imagem), e o MESMO diretor escreve a direção com a marca. Sem item da
 * Agenda até a equipe levar (rapida_para_agenda). Com `existente` (o
 * preparar de um trabalho que já é arte rápida), refaz a direção com o mesmo
 * pedido, o pedido novo da equipe (instrucao) e, se veio, a campanha nova.
 */
async function rapidaPreparar(ch: Chamador, corpo: Record<string, unknown>, existente: Trabalho | null) {
  // 19/10: o Estúdio livre do Laboratório (origem 'laboratorio'); sem cliente, o cliente interno da agência (carteira dela).
  const origem: OrigemDoTrabalho = existente ? (ehDoLaboratorio(existente) ? "laboratorio" : "mesa") : origemDoPedido(corpo.origem);
  // 19/10 (dono: "no Estúdio livre começa livre, sem logo, identidade nem nada de cliente"): arte sem marca.
  const semMarca = existente
    ? !!arteRapidaDa(existente.direcao)?.sem_marca
    : origem === "laboratorio" && (corpo.sem_marca === true || !texto(corpo.client_id, 64));
  let clientId = existente ? existente.client_id : texto(corpo.client_id, 64);
  // 19/10 (dono: "carteira separada só para o Estúdio livre, sem precisar criar cliente"): a arte livre
  // fica guardada sob o cliente interno da agência (só arquivos e acesso), sem marca, e é cobrada da
  // carteira própria do Estúdio livre (estudio_livre_trabalhos, registrado antes da primeira cobrança).
  if (!existente && semMarca) {
    clientId = (await clienteInternoDaAgencia(servico())) || "";
    if (!clientId) throw new ErroEstudio(409, "sem_cliente_interno", "O cliente interno da agência não foi encontrado.");
  }
  await garantirAcesso(ch, clientId);
  if (existente && estaEntregue(existente)) throw erroTrabalhoEntregue();
  // Cliente com duas marcas (Acerbi e CME): a arte nova nunca nasce sem marca (pergunta antes, na tela).
  if (!semMarca && !existente && !UUID.test(texto(corpo.marca_id, 64)) && (await marcasDoCliente(servico(), clientId)).length >= 2) {
    throw new ErroEstudio(400, "escolha_a_marca", "Este cliente tem mais de uma marca. Escolha a marca no topo da Mesa antes de criar a arte.");
  }
  const marcaDoPedido = semMarca ? null : await marcaDe(clientId, existente ? { marca_id: corpo.marca_id, direcao: existente.direcao } : { marca_id: corpo.marca_id }).catch(nuloComLog("estudio-arte: marca do pedido não lida", { client_id: clientId }));
  const trabalhoId = existente?.id ?? crypto.randomUUID();
  if (semMarca) {
    const { error: erroDoLivre } = await servico().from("estudio_livre_trabalhos").upsert({ trabalho_id: trabalhoId }, { onConflict: "trabalho_id", ignoreDuplicates: true });
    if (erroDoLivre) throw new ErroEstudio(503, "carteira_do_estudio_livre", "A carteira do Estúdio livre não respondeu. Tente de novo em instantes.");
  }
  const avisos: string[] = [];
  let custoJev = 0;
  let gravada: ArteRapida;
  let documentos: DocumentoDaArteRapida[];
  let campanhaId: string | null;

  if (existente) {
    const antes = arteRapidaDa(existente.direcao);
    if (!antes) throw new ErroEstudio(409, "nao_e_arte_rapida", "Este trabalho não é uma arte rápida.");
    gravada = antes;
    documentos = (existente.direcao.arte_rapida?.textos ?? []).filter((d) => d && d.texto).slice(0, 4);
    campanhaId = existente.direcao.campanha_id ?? antes.campanha_id ?? null;
    // Trocar de campanha ao refazer: id da campanha, ou null para seguir só a marca.
    if (corpo.campanha_id !== undefined) {
      const pedida = typeof corpo.campanha_id === "string" && UUID.test(corpo.campanha_id) ? corpo.campanha_id : null;
      campanhaId = pedida && (await lerCampanha(clientId, pedida)) ? pedida : null;
      gravada = { ...gravada, campanha_id: campanhaId, campanha_por: campanhaId ? "equipe" : null };
    }
    // 02/10: refazer com outra fidelidade (Idêntico, Próximo ou Criativo).
    const fidelidadeNova = fidelidadeValida(corpo.fidelidade);
    if (fidelidadeNova) gravada = { ...gravada, fidelidade: fidelidadeNova, fidelidade_por: "equipe" };
  } else {
    // 04/12/2026: o pedido inteiro (multilinha); acima do teto, erro claro em vez de corte calado.
    const erroDoPedido = erroDoTamanhoDoPedido(pedidoIntegral(corpo.pedido));
    if (erroDoPedido) throw new ErroEstudio(400, "pedido_longo_demais", erroDoPedido, { caracteres: pedidoIntegral(corpo.pedido).length, limite: MAX_CHARS_DO_PEDIDO_INTEGRAL });
    const pedido = normalizarPedidoDaArteRapida(corpo, clientId);
    if (!pedidoProntoParaIr(pedido.pedido, pedido.arquivos.length, pedido.documentos.length, !!(pedido.post && pedido.post.legenda))) {
      throw new ErroEstudio(400, "pedido_vazio", "Escreva o que precisa ou envie uma imagem ou um arquivo.");
    }
    // Fotos do acervo: só as deste cliente, ativas e publicáveis.
    const ids = pedido.arquivos.map((a) => a.imagem_id).filter((x): x is string => !!x);
    const achadas = ids.length ? (await imagensDoAcervo(clientId, ids)).filter((f) => !fotoNaoPublicavel(f)) : [];
    const antesDoFiltro = pedido.arquivos.length;
    pedido.arquivos = pedido.arquivos.filter((a) => !a.imagem_id || achadas.some((f) => f.id === a.imagem_id));
    if (pedido.arquivos.length < antesDoFiltro) avisos.push("Uma foto do acervo não está disponível para peça publicada e ficou de fora.");
    // Campanha escolhida na tela: tem que ser deste cliente e desta marca.
    if (pedido.campanha && pedido.campanha !== "auto") {
      const escolhida = await lerCampanha(clientId, pedido.campanha);
      if (!escolhida || !campanhaDaMarca(escolhida.identidade, marcaDoPedido)) {
        pedido.campanha = null;
        avisos.push("A campanha escolhida não é desta marca ou não foi encontrada: a arte seguiu só a marca.");
      }
    }
    const candidatas = pedido.campanha === "auto" ? await campanhasParaAArteRapida(clientId, marcaDoPedido) : [];
    const perguntas = perguntasDaArteRapida(pedido, candidatas);
    let respostas: Record<string, RespostaDeEscolha> | null = null;
    if (Object.keys(perguntas.questions).length) {
      try {
        const r = await jevPerguntar({ state: perguntas.state, questions: perguntas.questions as Record<string, PerguntaJev> });
        const cobrado = await cobrarJev(r, { clientId, tarefa: "estudio", referencia: { tipo: "estudio_trabalho", id: trabalhoId }, criadoPor: ch.userId }).catch(() => null);
        custoJev = cobrado?.custoUsd ?? 0;
        respostas = r.answers as Record<string, RespostaDeEscolha>;
      } catch (e) {
        if (!(e instanceof JevErro)) throw e;
        avisos.push("O Jev não respondeu agora: a peça e o papel das imagens seguiram regras simples. Confira antes de gerar.");
      }
    }
    const d = decidirArteRapida(pedido, perguntas, respostas);
    avisos.push(...d.avisos);
    campanhaId = d.campanha_id;
    documentos = pedido.documentos;
    const primeiroNome = d.arquivos.length ? d.arquivos[0].nome.replace(/\.[a-z0-9]+$/i, "") : "";
    gravada = {
      pedido: pedido.pedido,
      titulo: pedido.pedido ? tituloDoPedido(pedido.pedido) : primeiroNome ? `Arte com ${primeiroNome}`.slice(0, 80) : "Arte rápida",
      peca: d.peca,
      peca_por: d.peca_por,
      peca_confianca: d.peca_confianca,
      campanha_id: campanhaId,
      campanha_por: d.campanha_por,
      arquivos: d.arquivos,
      documentos: pedido.documentos.map((x) => ({ nome: x.nome, caracteres: x.texto.length })),
      criada_em: new Date().toISOString(),
      criada_por: ch.userId,
      avisos: d.avisos,
      // 02/10: o post do Instagram colado e a vitrine de logos (parceiros).
      post: pedido.post,
      vitrine: d.vitrine,
      // 02/10: a fidelidade ao conteúdo de referência (a da tela; senão pelo pedido) e o mundo real (regra ou Jev).
      ...fidelidadeDoPedido(pedido.fidelidade, pedido.pedido, d.arquivos, pedido.post),
      mundo_real: decidirMundoReal(pedido, respostas ? (respostas as Record<string, { noul?: number }>).mundo_real : null, LIMIAR_DO_MUNDO_REAL),
    };
    // 04/12/2026: a copy que a equipe escreveu no pedido, separada das instruções (literal quando pedida).
    const copyDoPedidoDaEquipe = copyDoPedido(pedido.pedido).copy;
    if (copyDoPedidoDaEquipe) gravada = { ...gravada, copy: copyDoPedidoDaEquipe };
    // 21/10/2026: peça da série de uma campanha (Campanhas › Gerar campanha completa): guarda o conteúdo de
    // origem para a campanha achar a peça e continuar de onde parou. Só vale para a campanha desta arte.
    const pecaDaCampanha = pecaDaCampanhaValida(corpo.peca_da_campanha);
    if (pecaDaCampanha && campanhaId && pecaDaCampanha.campanha_id === campanhaId.toLowerCase()) gravada = { ...gravada, peca_da_campanha: pecaDaCampanha };
    // Carrossel com a quantidade da tela; arte única nunca leva "laminas".
    if (gravada.peca === "unica") delete corpo.laminas;
    // Vitrine em carrossel sem quantidade da equipe: a capa e as lâminas de logos (até 9 cada).
    else if (d.vitrine && !pedido.laminas) corpo.laminas = laminasDoCarrosselDaVitrine(d.arquivos.filter((a) => a.papel === "logo").length);
  }

  const idsDasFotos = gravada.arquivos.map((a) => a.imagem_id).filter((x): x is string => !!x);
  const fotosDoAcervo = idsDasFotos.length ? await imagensDoAcervo(clientId, idsDasFotos) : [];
  // 02/10 (dono: "não está lendo o conteúdo dos cards nem puxando o gancho"): o texto de cada lâmina do post e da
  // arte em "Fazer igual", lido por visão (modelo de leitura, barato, guardado), vira o conteúdo da peça.
  if (!gravada.leitura_dos_cards) {
    const lida = await lerCardsDaReferencia(clientId, trabalhoId, gravada, fotosDoAcervo, ch.userId);
    custoJev = arred(custoJev + lida.custo);
    if (lida.aviso) avisos.push(lida.aviso);
    if (lida.leitura) {
      gravada = { ...gravada, leitura_dos_cards: lida.leitura };
      if (!gravada.fidelidade) gravada = { ...gravada, ...fidelidadeDoPedido(null, gravada.pedido, gravada.arquivos, gravada.post ?? null, true) };
    }
  }
  // 22/10/2026 (dono: "balões da referência saem vazios ou com o texto dela"): os elementos com texto das imagens de
  // referência, lidos uma vez e guardados; a cena prevê cada um e a geração escreve o texto novo deles.
  const vaiReplicarNaRapida = pedeFazerIgualNaArteRapida(gravada);
  if (!vaiReplicarNaRapida && gravada.inventario_da_referencia) delete gravada.inventario_da_referencia;
  if (vaiReplicarNaRapida && !gravada.inventario_da_referencia) {
    const inv = await inventarioDaArteRapida(clientId, trabalhoId, gravada, fotosDoAcervo, ch.userId);
    custoJev = arred(custoJev + inv.custo);
    if (inv.aviso) avisos.push(inv.aviso);
    if (inv.inventario) gravada = { ...gravada, inventario_da_referencia: inv.inventario };
  }
  // Idêntico e Próximo seguem a estrutura da referência: carrossel com as mesmas lâminas (a equipe decide antes, se quiser).
  const leituraAqui = gravada.leitura_dos_cards ?? null;
  if (leituraAqui && gravada.fidelidade && gravada.fidelidade !== "criativo" && leituraAqui.cards.length > 1) {
    if (gravada.peca !== "carrossel" && gravada.peca_por !== "equipe") gravada = { ...gravada, peca: "carrossel", peca_por: "regra" };
    const pedidas = Number.isInteger(Number(corpo.laminas)) && Number(corpo.laminas) >= 2 ? Number(corpo.laminas) : null;
    if (gravada.peca === "carrossel" && !pedidas) corpo.laminas = laminasPelaFidelidade(gravada.fidelidade as Fidelidade, leituraAqui, null) ?? undefined;
  }
  if (semMarca) {
    gravada = { ...gravada, sem_marca: true, campanha_id: null, campanha_por: null };
    campanhaId = null;
  }
  const vistas = await imagensDoPedidoParaODiretor(gravada, fotosDoAcervo);
  avisos.push(...vistas.avisos);
  const item = itemSinteticoDaArteRapida(clientId, gravada, campanhaId);
  return await prepararItem(ch, { ...corpo, modo: "diretor" }, item, {
    existente,
    trabalhoId,
    campanhaId,
    gravada,
    documentos,
    fotosDoAcervo,
    imagens: vistas.imagens,
    avisos,
    custoJev,
    origem,
  });
}

/**
 * rapida_para_agenda { trabalho_id, data (AAAA-MM-DD), titulo?, pedido_id }
 *   -> { trabalho, task: { id, title, due_date }, item_criado, caminho }
 * A arte rápida vira um item da Agenda na data escolhida (pergunta e
 * confirmação na tela) pelo escritor editorial, e o trabalho ganha o task_id.
 * Daí valem a entrega em Arquivos, a Agenda, a data confirmada e a aprovação
 * do cliente, pelo fluxo de sempre (a tela chama em seguida). Sem custo.
 */
async function rapidaParaAgenda(ch: Chamador, corpo: Record<string, unknown>) {
  const t = await trabalhoComAcesso(ch, texto(corpo.trabalho_id, 64));
  const a = arteRapidaDa(t.direcao);
  if (!a) throw new ErroEstudio(409, "nao_e_arte_rapida", "Este trabalho não é uma arte rápida.");
  const caminhoDoItem = (taskId: string, data: string | null) => ({ rotulo: "Abrir o item no Estúdio", destino: linkDoItemNoEstudio(t.client_id, taskId, data) });
  if (t.task_id) {
    // Já foi (outra aba ou clique repetido): devolve o item de agora, sem criar outro.
    return json({ trabalho: t, task: { id: t.task_id, title: a.titulo, due_date: a.data ?? null }, item_criado: false, ja_levada: true, caminho: caminhoDoItem(t.task_id, a.data ?? null) });
  }
  if (!t.direcao.cards.length) throw new ErroEstudio(409, "sem_direcao", "Crie a arte antes de levar para a Agenda.");
  const data = texto(corpo.data, 10);
  if (!dataDaAgendaValida(data, hojeEmSaoPaulo())) throw new ErroEstudio(400, "data_invalida", "Escolha uma data de hoje em diante.");
  const pedidoId = texto(corpo.pedido_id, 80) || `${t.id}:${data}`;
  const marca = await marcaDe(t.client_id, t).catch(nuloComLog("estudio-arte: marca do trabalho não lida", { trabalho_id: t.id }));
  let criado;
  try {
    criado = await criarItemDaArteRapida(servico(), {
      clientId: t.client_id,
      userId: ch.userId,
      titulo: texto(corpo.titulo, 200) || a.titulo,
      data,
      carrossel: t.direcao.cards.length > 1,
      pedidoId,
      descricao: descricaoDoItemDaArteRapida(a),
      // O projeto da marca do trabalho (Acerbi ou CME); sem marca, o editorial mais recente.
      projetoId: marca ? marca.project_id : null,
    });
  } catch (e) {
    if (e instanceof ErroDoItemDaArte) throw new ErroEstudio(e.status, e.codigo, e.message);
    throw e;
  }
  const agora = new Date().toISOString();
  const atualizado = await mutarTrabalho(t.id, (x) => ({
    task_id: x.task_id || criado.task_id,
    direcao: { ...x.direcao, arte_rapida: { ...(x.direcao.arte_rapida ?? a), levada_em: agora, task_id: criado.task_id, data } },
  }));
  return json({
    trabalho: atualizado,
    task: { id: criado.task_id, title: criado.title, due_date: criado.due_date },
    item_criado: !criado.replayed,
    caminho: caminhoDoItem(criado.task_id, data),
    custo_usd: 0,
  });
}

/** rapida_arquivar { trabalho_id, desfazer? }: tira do histórico (deletar = arquivar; nada é apagado). */
async function rapidaArquivar(ch: Chamador, corpo: Record<string, unknown>) {
  const t = await trabalhoComAcesso(ch, texto(corpo.trabalho_id, 64));
  if (!ehArteRapida(t.direcao)) throw new ErroEstudio(409, "nao_e_arte_rapida", "Este trabalho não é uma arte rápida.");
  const desfazer = corpo.desfazer === true;
  const atualizado = await mutarTrabalho(t.id, (x) => ({
    direcao: { ...x.direcao, arte_rapida: { ...(x.direcao.arte_rapida as ArteRapida), arquivada_em: desfazer ? null : new Date().toISOString() } },
  }));
  return json({ trabalho: atualizado, arquivada: !desfazer, custo_usd: 0 });
}

/** Lê um texto (HTML) do Instagram com o robô de prévia de links, sem seguir para o login, com tempo e teto. */
async function textoDoInstagram(url: string): Promise<string | null> {
  let res: Response;
  try {
    res = await fetch(url, {
      redirect: "manual",
      headers: { "User-Agent": UA_DO_INSTAGRAM, "Accept-Language": "pt-BR,pt;q=0.9,en;q=0.8", Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5" },
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    return null;
  }
  // Redirecionamento (para o login) ou erro: bloqueado.
  if (!res.ok || !res.body) {
    await res.body?.cancel().catch(() => {});
    return null;
  }
  const bytes = await lerComTeto(res, MAX_BYTES_DA_PAGINA_DO_POST, true);
  return bytes ? new TextDecoder().decode(bytes) : null;
}

/** Corpo da resposta até `max` bytes (cortar = devolve o começo; senão, null acima do teto). */
async function lerComTeto(res: Response, max: number, cortar: boolean): Promise<Uint8Array | null> {
  if (!res.body) return null;
  const partes: Uint8Array[] = [];
  let total = 0;
  const leitor = res.body.getReader();
  try {
    for (;;) {
      const { done, value } = await leitor.read();
      if (done) break;
      if (total + value.byteLength > max) {
        await leitor.cancel().catch(() => {});
        if (!cortar) return null;
        partes.push(value.slice(0, max - total));
        total = max;
        break;
      }
      partes.push(value);
      total += value.byteLength;
    }
  } catch {
    return null;
  }
  const saida = new Uint8Array(total);
  let pos = 0;
  for (const p of partes) {
    saida.set(p, pos);
    pos += p.byteLength;
  }
  return saida;
}

/** Baixa uma imagem do post: só do CDN do Instagram ou do Facebook (conferido a cada salto), image/*, até 8 MB. */
async function imagemDoInstagram(inicial: string): Promise<{ bytes: Uint8Array; mime: string } | null> {
  let url = inicial;
  for (let salto = 0; salto < 4; salto++) {
    if (!hostDaImagemPermitido(url)) return null;
    let res: Response;
    try {
      res = await fetch(url, { redirect: "manual", headers: { "User-Agent": UA_DO_INSTAGRAM, Accept: "image/webp,image/jpeg,image/png;q=0.9,image/*;q=0.5" }, signal: AbortSignal.timeout(20_000) });
    } catch {
      return null;
    }
    if (res.status >= 300 && res.status < 400) {
      const destino = res.headers.get("location");
      await res.body?.cancel().catch(() => {});
      if (!destino) return null;
      try {
        url = new URL(destino, url).toString();
      } catch {
        return null;
      }
      continue;
    }
    const tipo = (res.headers.get("content-type") || "").toLowerCase();
    if (!res.ok || tipo.indexOf("image/") !== 0) {
      await res.body?.cancel().catch(() => {});
      return null;
    }
    const tamanho = Number(res.headers.get("content-length") || 0);
    if (tamanho > MAX_BYTES_DA_IMAGEM_DO_POST) {
      await res.body?.cancel().catch(() => {});
      return null;
    }
    const bytes = await lerComTeto(res, MAX_BYTES_DA_IMAGEM_DO_POST, false);
    const mime = bytes ? mimeDe(bytes) : null;
    if (!bytes || !mime || mime === "image/gif") return null;
    return { bytes, mime };
  }
  return null;
}

/**
 * rapida_instagram { client_id, url } -> { post: { url, codigo, autor, legenda }, imagens: [{ caminho, nome }], avisos }
 * (02/10, dono: "colar o link de um post do Instagram"). Sem login: a página e o embed do post pelo robô de
 * prévia de links; as imagens (até 10, do carrossel) vão para mesa/<cliente>/pedidos/instagram/<código>/ e
 * entram no pedido como Referência; a legenda vira o conteúdo do post. Instagram bloqueou: 422 com a mensagem
 * para mandar um print. Sem custo de IA.
 */
async function rapidaInstagram(ch: Chamador, corpo: Record<string, unknown>) {
  const clientId = texto(corpo.client_id, 64);
  await garantirAcesso(ch, clientId);
  let post;
  try {
    post = await lerPostDoInstagram(texto(corpo.url, 600), textoDoInstagram);
  } catch (e) {
    if (e instanceof PostBloqueado) throw new ErroEstudio(e.motivo === "link_invalido" ? 400 : 422, `instagram_${e.motivo}`, MENSAGEM_DO_POST[e.motivo]);
    throw e;
  }
  const avisos: string[] = [];
  const baixadas = await Promise.all(post.imagens.map((u) => imagemDoInstagram(u).catch(() => null)));
  const imagens: { caminho: string; nome: string }[] = [];
  for (let i = 0; i < baixadas.length; i++) {
    const b = baixadas[i];
    if (!b) continue;
    const caminho = caminhoDaImagemDoPost(clientId, post.codigo, i + 1, extensaoDe(b.mime));
    const { error } = await servico().storage.from("mesa").upload(caminho, new Blob([new Uint8Array(b.bytes)], { type: b.mime }), { contentType: b.mime, upsert: true });
    if (error) {
      registrarFalha("estudio-arte: imagem do post do Instagram não gravada", error, { client_id: clientId, codigo: post.codigo });
      continue;
    }
    imagens.push({ caminho, nome: `instagram-${post.codigo}-${i + 1}.${extensaoDe(b.mime)}` });
  }
  const faltaram = post.imagens.length - imagens.length;
  if (faltaram > 0) avisos.push(imagens.length ? `${faltaram} ${faltaram === 1 ? "imagem do post não veio" : "imagens do post não vieram"}. Mande um print se precisar delas.` : "As imagens do post não vieram. Mande um print do post se precisar do visual.");
  if (!imagens.length && !post.legenda) throw new ErroEstudio(422, "instagram_sem_imagem", MENSAGEM_DO_POST.sem_imagem);
  if (!post.legenda) avisos.push("O post não tem legenda: só o visual pode ser usado.");
  return json({ post: { url: post.url, codigo: post.codigo, autor: post.autor, legenda: post.legenda }, imagens, avisos, custo_usd: 0 });
}

// ------------------------------------------------------ referencias (Jev)

const NIVEIS_REFERENCIA = [
  "Não serve: a técnica da referência (composição, hierarquia, clima) é de outro tipo de peça e não ajuda esta lâmina.",
  "Serve pouco: só um detalhe isolado da referência (uma cor, uma textura, um estilo de letra) ajuda esta lâmina.",
  "Serve em parte: a composição ou a hierarquia da referência ajuda a resolver esta lâmina, com adaptação.",
  "Serve muito: composição, hierarquia e tratamento visual da referência resolvem diretamente o que esta lâmina pede.",
];
const NOTA_MINIMA_REFERENCIA = 1.5;

/**
 * Ate 4 referencias mais proximas da lamina. Um Score por referencia, todas na
 * mesma chamada ao Jev (rodam em paralelo); o codigo ordena e corta.
 */
type LinhaGlobal = { id: string; storage_path: string; url_origem: string | null; leitura: string; tags: string[] };
const CAMPOS_REF_CLIENTE = "id, client_id, origem, papel, workspace_node_id, url_origem, storage_path, file_id, leitura, tags";
const CAMPOS_REF_GLOBAL = "id, origem, storage_path, url_origem, leitura, tags";

const globalComoReferencia = (g: LinhaGlobal, clientId: string): Referencia => ({
  id: `g:${g.id}`,
  client_id: clientId,
  origem: "global",
  papel: "global",
  workspace_node_id: null,
  url_origem: g.url_origem,
  storage_path: g.storage_path,
  file_id: null,
  leitura: g.leitura,
  tags: g.tags,
});

/** Referências escolhidas na tela: ids do cliente e do banco global (prefixo g:). */
async function referenciasPorId(clientId: string, ids: string[]): Promise<Referencia[]> {
  const doCliente = ids.filter((i) => UUID.test(i));
  const globais = ids.filter((i) => i.startsWith("g:")).map((i) => i.slice(2)).filter((i) => UUID.test(i));
  const [c, g] = await Promise.all([
    doCliente.length
      ? servico().from("cliente_referencias").select(CAMPOS_REF_CLIENTE).eq("client_id", clientId).in("id", doCliente)
      : Promise.resolve({ data: [] }),
    globais.length ? servico().from("referencias_globais").select(CAMPOS_REF_GLOBAL).in("id", globais) : Promise.resolve({ data: [] }),
  ]);
  const todas = [
    ...((c.data as Referencia[] | null) ?? []),
    ...((g.data as LinhaGlobal[] | null) ?? []).map((x) => globalComoReferencia(x, clientId)),
  ];
  // Na ordem em que a equipe escolheu.
  return ids.map((i) => todas.find((r) => r.id === i || r.id === `g:${i}`)).filter(Boolean) as Referencia[];
}

const PALAVRAS_VAZIAS = new Set(["para", "como", "sobre", "entre", "mesma", "mesmo", "cada", "texto", "lamina", "lâmina", "imagem", "fundo", "com", "sem", "uma", "que", "dos", "das", "nos", "nas", "pela", "pelo"]);

/**
 * Pré-filtro do banco global (mais de 1.300 leituras) pela busca de texto do
 * Postgres: palavras da composição da lâmina, ligadas por "or". Sem acerto,
 * as mais recentes.
 */
async function globaisParaALamina(card: CardDirecao, limite = 20): Promise<LinhaGlobal[]> {
  const fonte = [card.layout?.tratamento, card.layout?.fundo, card.composicao, card.funcao === "capa" ? "capa tipografia-grande contraste" : ""].join(" ");
  const termos = [...new Set(
    fonte.toLowerCase().normalize("NFC").split(/[^a-zà-ÿ0-9-]+/).filter((p) => p.length >= 5 && !PALAVRAS_VAZIAS.has(p)),
  )].slice(0, 12);
  const base = () =>
    servico().from("referencias_globais").select(CAMPOS_REF_GLOBAL).eq("ativa", true).not("leitura", "is", null).not("storage_path", "is", null);
  if (termos.length) {
    const { data } = await base().textSearch("leitura", termos.join(" or "), { type: "websearch", config: "portuguese" }).limit(limite);
    const achadas = (data as LinhaGlobal[] | null) ?? [];
    if (achadas.length >= 4) return achadas;
  }
  const { data } = await base().order("criado_em", { ascending: false }).limit(limite);
  return (data as LinhaGlobal[] | null) ?? [];
}

/**
 * Referências escolhidas pela equipe na tela (as da lâmina valem no lugar das
 * do conjunto), na ordem da escolha, no máximo 2: a 1ª dá a estrutura e a 2ª
 * o tratamento (modo replicar referência). Vazio quando ninguém escolheu.
 */
async function referenciasDaEquipe(t: Trabalho, card: CardDirecao): Promise<Referencia[]> {
  const ids = (card.referencias_ids?.length ? card.referencias_ids : t.direcao.referencias_ids) ?? [];
  if (!ids.length) return [];
  return (await referenciasPorId(t.client_id, ids)).slice(0, MAX_REFERENCIAS);
}

async function escolherReferencias(
  t: Trabalho,
  card: CardDirecao,
  kit: Kit,
  criadoPor: string,
): Promise<{ refs: Referencia[]; jev: string }> {
  // Escolha da equipe na tela (da lâmina ou do conjunto) vale sem passar pelo Jev.
  const daEquipe = await referenciasDaEquipe(t, card);
  if (daEquipe.length) return { refs: daEquipe, jev: "escolha_da_equipe" };
  // 20/10: a arte livre não tem marca: nada das referências nem das artes publicadas do cliente interno, só as
  // de técnica do banco da agência que servem a esta lâmina.
  const livre = alvoSemMarca(t);
  // Só as referências da marca do item (Acerbi ou CME); cliente sem marca vê todas.
  const marcaDoTrabalho = await marcaDe(t.client_id, t);
  // Em destaque (marcadas pela equipe): entram sempre, antes das outras.
  const { data: emDestaque } = livre ? { data: [] as Referencia[] } : await filtrarReferenciasDaMarca(
    servico()
      .from("cliente_referencias")
      .select(CAMPOS_REF_CLIENTE)
      .eq("client_id", t.client_id)
      .eq("ativa", true)
      .eq("destaque", true),
    marcaDoTrabalho,
  )
    .order("criado_em", { ascending: false })
    .limit(MAX_REFERENCIAS);
  const destaques = (emDestaque as Referencia[] | null) ?? [];
  if (destaques.length >= MAX_REFERENCIAS) return { refs: destaques.slice(0, MAX_REFERENCIAS), jev: "destaque" };
  const comDestaque = (r: { refs: Referencia[]; jev: string }) => {
    if (!destaques.length) return r;
    const resto = r.refs.filter((x) => !destaques.some((d) => d.id === x.id));
    return { refs: [...destaques, ...resto].slice(0, MAX_REFERENCIAS), jev: r.jev === "ok" ? "destaque_e_jev" : r.jev };
  };
  const [doCliente, globais] = await Promise.all([
    livre ? Promise.resolve({ data: [] as Referencia[] }) : filtrarReferenciasDaMarca(
      servico()
        .from("cliente_referencias")
        .select(CAMPOS_REF_CLIENTE)
        .eq("client_id", t.client_id)
        .eq("ativa", true)
        .not("leitura", "is", null),
      marcaDoTrabalho,
    )
      .order("criado_em", { ascending: false })
      .limit(MAX_CANDIDATAS_JEV),
    globaisParaALamina(card),
  ]);
  const candidatas: Referencia[] = [
    ...((doCliente.data as Referencia[] | null) ?? []),
    ...globais.map((g) => globalComoReferencia(g, t.client_id)),
  ];
  if (!candidatas.length) {
    const identidade = livre ? null : await artePublicadaMaisRecente(t.client_id, marcaDoTrabalho);
    return comDestaque({ refs: identidade ? [identidade] : [], jev: "sem_referencias_lidas" });
  }

  const referencias: Record<string, { tipo: string; tecnica: string; tags: string[] }> = {};
  const questions: Record<string, PerguntaJev> = {};
  candidatas.forEach((r, i) => {
    referencias[`r${i}`] = {
      tipo: r.papel === "identidade" ? "arte já publicada pela própria marca" : "referência de técnica",
      tecnica: texto(r.leitura, 700),
      tags: r.tags ?? [],
    };
    questions[`r${i}`] = {
      type: "score",
      instructions: r.papel === "identidade"
        ? `Quão bem a arte descrita em \`referencias.r${i}\` mostra a identidade visual que a lâmina em \`lamina\` precisa seguir (paleta, tipografia, tratamento de foto e clima da marca em \`marca\`)?`
        : `Quão útil é a técnica descrita em \`referencias.r${i}.tecnica\` como referência de composição para executar a lâmina descrita em \`lamina\`? Julgue composição, hierarquia, tipografia e integração entre imagem e texto, não o assunto da foto.`,
      criteria: NIVEIS_REFERENCIA,
    };
  });
  const state = {
    marca: { estilo: kit?.estilo ?? null, regras: kit?.regras ?? null },
    conceito: t.direcao.conceito,
    lamina: { funcao: card.funcao, composicao: card.composicao, ilustracao: card.ilustracao, texto_exato: card.texto_exato },
    referencias,
  };
  try {
    const res = await jevPerguntar({ state, questions });
    await cobrarJev(res, {
      clientId: t.client_id,
      tarefa: "estudio",
      referencia: { tipo: "estudio_trabalho", id: t.id },
      criadoPor,
    });
    const doDiretor = new Set(((t.direcao as unknown as { referencias_do_pedido?: string[] }).referencias_do_pedido) ?? []);
    const notas = candidatas
      .map((r, i) => {
        const n = notaScore(res.answers[`r${i}`]);
        // A referência que o diretor usou no texto deste pedido ganha meio ponto (texto e imagem na mesma linha).
        return { r, nota: n == null ? n : n + (doDiretor.has(r.id) ? 0.5 : 0) };
      })
      .filter((x) => x.nota != null && x.nota >= NOTA_MINIMA_REFERENCIA)
      .sort((a, b) => (b.nota as number) - (a.nota as number));
    // Uma da identidade da marca e uma de técnica (do cliente ou do banco da agência).
    const identidade = notas.find((x) => x.r.papel === "identidade")?.r ?? (livre ? null : await artePublicadaMaisRecente(t.client_id, marcaDoTrabalho));
    const tecnica = notas.find((x) => x.r.papel !== "identidade")?.r;
    const escolhidas = [identidade, tecnica].filter(Boolean).slice(0, MAX_REFERENCIAS) as Referencia[];
    return comDestaque({ refs: escolhidas, jev: "ok" });
  } catch (e) {
    // Sem Jev, ao menos a arte publicada mais recente da marca vai junto.
    registrarFalha("estudio-arte: escolha das referências pelo jev falhou", e, { trabalho_id: t.id });
    const identidade = livre ? null : await artePublicadaMaisRecente(t.client_id, marcaDoTrabalho);
    return comDestaque({ refs: identidade ? [identidade] : [], jev: codigoMotor(e) });
  }
}

/**
 * Arte já publicada mais recente da marca (referência de identidade), mesmo
 * ainda sem leitura: a série nova precisa continuar o estilo do que foi ao ar.
 */
async function artePublicadaMaisRecente(clientId: string, marca: MarcaDoCliente | null = null): Promise<Referencia | null> {
  const { data } = await filtrarReferenciasDaMarca(
    servico()
      .from("cliente_referencias")
      .select(CAMPOS_REF_CLIENTE)
      .eq("client_id", clientId)
      .eq("ativa", true)
      .eq("papel", "identidade"),
    marca,
  )
    .order("criado_em", { ascending: false })
    .limit(1);
  return ((data as Referencia[] | null) ?? [])[0] ?? null;
}

// ---------------------------------------------------------- conferencia

const ESQUEMA_LEITURA = {
  nome: "leitura_da_arte",
  schema: {
    type: "object",
    additionalProperties: false,
    required: ["texto_lido", "descricao_visual", "logo_presente"],
    properties: {
      texto_lido: { type: "string" },
      descricao_visual: { type: "string" },
      logo_presente: { type: "boolean" },
    },
  },
};

const SISTEMA_LEITURA = `Você é o leitor de artes do estúdio. Olhe a imagem e devolva:
- texto_lido: TODO o texto visível, exatamente como está desenhado, na ordem de leitura, com a grafia, os acentos e a pontuação que aparecem, inclusive erros e letras deformadas. Não corrija nada. Não transcreva o texto que faz parte da logo da marca.
- descricao_visual: em até 6 frases, a paleta observada (cores com hex aproximado), a tipografia (estilo, peso, caixa), a composição, o estilo da imagem e qualquer defeito (letra quebrada, objeto deformado, texto cortado). Diga também se aparece perto da base um indicador de arrastar (texto ou seta para a direita) ou uma fileira de ícones de curtir, comentar, enviar e salvar.
- logo_presente: se aparece uma logo de marca na imagem.
Escreva sem travessão.`;

const NIVEIS_IDENTIDADE = [
  "Fora da marca: paleta, tipografia e clima não têm relação com o kit da marca.",
  "Pouco da marca: algum elemento lembra o kit, mas o conjunto parece de outra marca.",
  "Parcial: paleta ou tipografia seguem o kit, mas há desvio visível (cor fora da paleta, estilo diferente ou regra da marca quebrada).",
  "Da marca: paleta, tipografia e estilo seguem o kit, com desvio pequeno.",
  "Totalmente da marca: paleta, tipografia, estilo e regras do kit respeitados, e a lâmina cumpre a direção.",
];

/**
 * Conferencia de uma versao: o leitor transcreve o texto da imagem (modelo de
 * visao do catalogo, papel leitura) e o codigo compara com o texto_exato; o
 * Jev da a nota de identidade a partir da descricao visual. A leitura e feita
 * sobre o recorte 4:5 central (o que vai ao ar); sem a transformacao do
 * Storage, sobre a tela inteira, pedindo ao leitor que ignore as faixas.
 */
async function verificar(ch: Chamador, t: Trabalho, card: CardDirecao, caminho: string, kit: Kit, fontes: Fonte[]) {
  const usos: { usoId: string; custoUsd: number }[] = [];
  const v: Verificacao = { pendente: false, texto_lido: null, ortografia_ok: null, identidade: null };
  const quadro = quadroDoCard(t, card);
  const ads = ehAds(t);
  // Tom do criativo enviado pela Mesa Ads (sobrio, direto, agressivo); inválido ou ausente: sem a pergunta do tom.
  const tomPedido = ads ? tomValido(t.direcao.tom) : null;
  // Frente AG: no carrossel orgânico, o indicador de arrastar ou os ícones que o gerador tinha de desenhar.
  const navegacaoDaConferencia = navegacaoDaLamina({ ordem: card.ordem, total: totalCards(t), anuncio: ads, post: quadro.post });
  // 23/10 (velocidade): a logo do kit e as regras EVITAR não dependem da leitura: começam junto com ela.
  const logoDaConferenciaP = levaLogo(t, card.ordem)
    ? baixarLogoBruta(t.client_id, kit).catch(nuloComLog("estudio-arte: logo da conferência não abriu", { trabalho_id: t.id }))
    : Promise.resolve(null);
  const regrasDaConferenciaP = ads ? Promise.resolve([] as Awaited<ReturnType<typeof regrasDoEstudio>>) : regrasDoEstudio(t);
  regrasDaConferenciaP.catch(() => null);
  try {
    const recorte = await laminaFinal(caminho, quadro.final);
    v.leitura_no_recorte = recorte.redimensionada;
    const jaNoFormato = !!recorte.largura && !!recorte.altura &&
      Math.abs(recorte.largura / recorte.altura - quadro.final.largura / quadro.final.altura) < 0.01;
    const pedido = recorte.redimensionada
      ? `Leia esta arte (já no recorte final ${quadro.proporcao}).`
      : jaNoFormato
        ? `Leia esta arte (já no formato final ${quadro.proporcao}).`
        : quadro.proporcao === "4:5"
          ? `Leia esta arte. A tela tem ${recorte.largura ?? 1024} x ${recorte.altura ?? 1536} px e será cortada em 4:5 pelo centro: ignore tudo o que estiver nas faixas de 128 px do topo e da base, e leia só a área central.`
          : `Leia esta arte. A tela tem ${recorte.largura ?? "?"} x ${recorte.altura ?? "?"} px e será cortada em ${quadro.proporcao} pelo centro: leia só o que fica dentro desse recorte central.`;
    const leitor = await modeloDoPapel("leitura");
    // O selo da campanha desenhado na arte não é texto da lâmina (senão vira "sobrando").
    const semOSelo = seloGravado(t.cards.find((c) => c.storage_path === caminho))
      ? " A arte tem o selo da campanha (um emblema com o nome ou o tema da campanha): não transcreva o texto dele."
      : "";
    // 02/10: as logos dos parceiros coladas pelo código também não são texto da lâmina.
    const vitrineColada = vitrineDaVersao(t.cards.find((c) => c.storage_path === caminho));
    const semAVitrine = vitrineColada ? notaDaVitrineParaOLeitor(vitrineColada.area) : "";
    const lido = await chamarTexto({
      clientId: t.client_id,
      tarefa: "verificacao",
      agente: "leitor",
      modeloId: leitor.id,
      // 23/10 (qualidade): o leitor também aponta texto difícil de ler e rosto, mão ou logo deformados.
      sistema: `${SISTEMA_LEITURA}${LEITURA_DO_ACABAMENTO}`,
      mensagens: [{ papel: "usuario", conteudo: pedido + semOSelo + semAVitrine, imagens: [{ bytes: recorte.bytes, mime: "image/png", nome: `card-${card.ordem}.png` }] }],
      esquemaJson: ESQUEMA_LEITURA,
      maxTokensSaida: 6_000,
      referencia: { tipo: "estudio_trabalho", id: t.id },
      criadoPor: ch.userId,
    });
    usos.push({ usoId: lido.usoId, custoUsd: lido.custoUsd });
    const l = (lido.json ?? {}) as { texto_lido?: string; descricao_visual?: string; logo_presente?: boolean };
    v.texto_lido = texto(l.texto_lido, 2000);
    v.descricao_visual = texto(l.descricao_visual, 2000) || null;
    v.logo_presente = typeof l.logo_presente === "boolean" ? l.logo_presente : null;
    // Logo só é esperada quando a lâmina leva logo E o cliente tem o arquivo:
    // sem logo cadastrada, "logo faltando" era alarme falso (Mirante Luz, 23/09).
    const esperaLogo = levaLogo(t, card.ordem) && !!(await logoDaConferenciaP);
    v.logo_ok = v.logo_presente == null ? null : !esperaLogo && !v.logo_presente ? null : v.logo_presente === esperaLogo;
    const cmp = compararTexto(card.texto_exato, v.texto_lido);
    v.ortografia_ok = cmp.ortografia_ok;
    v.faltando = cmp.faltando;
    v.sobrando = cmp.sobrando;
    if (navegacaoDaConferencia) {
      // Frente AG: o indicador "Arraste para o lado" do carrossel não conta como texto sobrando.
      const semNavegacao = compararTexto(card.texto_exato, semTextoDaNavegacao(v.texto_lido));
      v.ortografia_ok = semNavegacao.ortografia_ok;
      v.faltando = semNavegacao.faltando;
      v.sobrando = semNavegacao.sobrando;
    }
  } catch (e) {
    // Saldo, cota e chave voltam como erro da chamada (402/403/503); o resto fica na verificacao.
    if (e instanceof IaMotorErro && STATUS_MOTOR[e.codigo]) throw e;
    registrarFalha("estudio-arte: leitura da conferência falhou", e, { trabalho_id: t.id });
    v.erro = `leitura: ${codigoMotor(e)}`;
    return { verificacao: v, usos };
  }

  // Frente RO, fase 2 (dono: "tem coisas que ele não pode mais fazer quando eu peço"): a conferência também
  // pergunta ao Jev, na mesma chamada, se a arte faz o que uma regra EVITAR proíbe (até 3). Só aviso, sem laço.
  const regrasEvitar = (await regrasDaConferenciaP).filter((r) => r.tipo === "evitar").slice(0, 3);
  try {
    const questions: Record<string, PerguntaJev> = {
      identidade: {
        type: "score",
        instructions: "Quanto a arte descrita em `arte_gerada` segue a identidade da marca em `kit` e a direção da lâmina em `lamina`?",
        criteria: NIVEIS_IDENTIDADE,
      },
    };
    regrasEvitar.forEach((r, k) => {
      questions[`evitar_${k + 1}`] = {
        type: "noul",
        instructions: `A arte descrita em \`arte_gerada\` (a descrição da imagem e o texto lido nela) faz o que a regra \`regras_evitar[${k}]\` manda EVITAR?`,
        criteria: {
          true: "Sim: a arte faz exatamente o que a regra proíbe.",
          false: "Não: a arte respeita a regra, ou a regra não tem a ver com esta lâmina.",
        },
      } as PerguntaJev;
    });
    // Criativo de anúncio: o Jev também julga o risco de política da Meta e a
    // clareza da oferta, com a descrição lida da arte e o texto exato da peça.
    if (ads) {
      questions.politica = {
        type: "score",
        instructions: "Qual o risco de o anúncio descrito em `anuncio` (imagem em `anuncio.descricao_visual`, texto exato em `anuncio.texto_exato` e texto lido na arte em `anuncio.texto_lido`) ser reprovado pelas políticas de anúncio da Meta resumidas em `politicas_meta`? Julgue atributo pessoal, promessa de resultado, antes e depois, elemento que imita a interface, sensacionalismo e discriminação.",
        criteria: NIVEIS_RISCO_POLITICA,
      };
      questions.clareza = {
        type: "score",
        instructions: "Quão clara é a oferta do anúncio descrito em `anuncio` para quem vê a peça por 1 segundo no celular: o que é oferecido, para quem e qual o próximo passo?",
        criteria: NIVEIS_CLAREZA,
      };
      // Pedido da Mesa Ads (25/09, "os criativos estão muito genéricos"): a IMAGEM genérica, como aviso.
      questions.generico = {
        type: "noul",
        instructions: "A IMAGEM do anúncio descrita em `anuncio.descricao_visual` é genérica, do tipo que serviria para qualquer concorrente da categoria em `anuncio.categoria`?",
        criteria: {
          true: "Imagem genérica: cena de banco de imagem ou clichê da categoria (pessoa sorrindo sem contexto, aperto de mão, fachada comum, objeto solto sem uso), sem o produto, o serviço em ação, o lugar, a pessoa ou um detalhe real deste cliente, e sem nada que chame atenção no feed.",
          false: "Imagem específica: mostra o produto, o serviço em ação, o lugar, a pessoa ou um detalhe real deste cliente, ou uma composição que foge do padrão visual da categoria.",
        },
      };
      if (tomPedido) {
        questions.tom = {
          type: "score",
          instructions: "Quanto a peça descrita em `anuncio` (imagem em `anuncio.descricao_visual` e texto lido em `anuncio.texto_lido`) cumpre o tom pedido em `tom_pedido`, pelas regras da arte em `tom_pedido.arte` (contraste, escala da headline, cor de destaque, energia da composição, CTA)?",
          criteria: TONS[tomPedido].niveis_jev,
        };
      }
    }
    // Frente AG: o indicador ou os ícones do carrossel, na mesma chamada (só aviso).
    if (navegacaoDaConferencia) questions.navegacao = perguntaDaNavegacao(navegacaoDaConferencia) as PerguntaJev;
    // 23/10 (qualidade): o acabamento (texto legível, pessoas e logo sem deformação), na mesma chamada (só aviso).
    const perguntasDoAcabamento = perguntasDeAcabamento({ esperaLogo: levaLogo(t, card.ordem) && !!(await logoDaConferenciaP), logoPresente: v.logo_presente });
    for (const [k, q] of Object.entries(perguntasDoAcabamento)) questions[k] = q as PerguntaJev;
    const res = await jevPerguntar({
      state: {
        kit: {
          paleta: kit?.paleta ?? [],
          estilo: kit?.estilo ?? null,
          regras: kit?.regras ?? null,
          fontes: fontes.map((f) => ({ nome: f.nome, papel: f.papel })),
        },
        conceito: t.direcao.conceito,
        lamina: { funcao: card.funcao, composicao: card.composicao, texto_exato: card.texto_exato },
        arte_gerada: { descricao_visual: v.descricao_visual, texto_lido: v.texto_lido, logo_presente: v.logo_presente },
        ...(regrasEvitar.length ? { regras_evitar: regrasEvitar.map((r) => r.texto) } : {}),
        ...(ads
          ? {
            anuncio: {
              formato: quadro.formato,
              descricao_visual: v.descricao_visual,
              texto_exato: card.texto_exato,
              texto_lido: v.texto_lido,
              categoria: texto(t.direcao.conceito, 400) || null,
            },
            politicas_meta: POLITICAS_META,
            ...(tomPedido ? { tom_pedido: { nome: TONS[tomPedido].nome, resumo: TONS[tomPedido].resumo, arte: TONS[tomPedido].arte } } : {}),
          }
          : {}),
      },
      questions,
    });
    const cobrado = await cobrarJev(res, {
      clientId: t.client_id,
      tarefa: "verificacao",
      referencia: { tipo: "estudio_trabalho", id: t.id },
      criadoPor: ch.userId,
    });
    if (cobrado) usos.push(cobrado);
    v.identidade = notaDoJev(res.answers.identidade, NIVEIS_IDENTIDADE);
    v.acabamento = acabamentoDaConferencia(res.answers as Record<string, unknown>, (r) => probabilidadeNoul(r as Parameters<typeof probabilidadeNoul>[0]), perguntasDoAcabamento);
    if (regrasEvitar.length) {
      (v as Verificacao & { regras_evitar?: unknown }).regras_evitar = regrasEvitar.map((r, k) => {
        const p = probabilidadeNoul(res.answers[`evitar_${k + 1}`]);
        return { id: r.id, texto: r.texto, probabilidade: p == null ? null : Math.round(p * 100) / 100, violada: p != null && p >= 0.6 };
      });
    }
    if (navegacaoDaConferencia) {
      const p = probabilidadeNoul(res.answers.navegacao);
      v.navegacao = {
        esperado: navegacaoDaConferencia,
        probabilidade: p == null ? null : Math.round(p * 100) / 100,
        veio: p == null ? null : p >= 0.5,
        aviso: avisoDaNavegacao(navegacaoDaConferencia, p),
      };
    }
    if (ads) {
      v.politica = notaDoJev(res.answers.politica, NIVEIS_RISCO_POLITICA);
      v.clareza = notaDoJev(res.answers.clareza, NIVEIS_CLAREZA);
      const p = probabilidadeNoul(res.answers.generico);
      v.generico = { probabilidade: p == null ? null : Math.round(p * 100) / 100, generico: p == null ? null : p >= 0.5 };
      if (tomPedido) v.tom = { ...notaDoJev(res.answers.tom, TONS[tomPedido].niveis_jev), tom: tomPedido } as Verificacao["tom"];
    }
  } catch (e) {
    registrarFalha("estudio-arte: jev da conferência falhou", e, { trabalho_id: t.id });
    v.identidade = { erro: codigoMotor(e) };
    v.acabamento = { erro: codigoMotor(e) };
    if (navegacaoDaConferencia) v.navegacao = { esperado: navegacaoDaConferencia, erro: codigoMotor(e) };
    if (ads) {
      v.politica = { erro: codigoMotor(e) };
      v.clareza = { erro: codigoMotor(e) };
      v.generico = { erro: codigoMotor(e) };
      if (tomPedido) v.tom = { erro: codigoMotor(e), tom: tomPedido };
    }
  }
  return { verificacao: v, usos };
}

/** Frente RO, fase 2: as regras do Estúdio que a equipe ensinou (marca do trabalho; nunca lança). */
async function regrasDoEstudio(t: Trabalho): Promise<RegraDaMesa[]> {
  const marca = await marcaDe(t.client_id, t).catch(() => null);
  const r = await regrasDaMesa(servico() as never, { clientId: t.client_id, mesa: "estudio", marcaId: marca ? marca.id : null });
  return r.regras;
}

/** Frente RO, fase 2: o bloco do prompt de imagem com o que NUNCA fazer (vazio sem regra EVITAR). */
function blocoDoEvitarNaGeracao(regras: RegraDaMesa[]): string {
  const evitar = regras.filter((r) => r.tipo === "evitar").slice(0, 8);
  if (!evitar.length) return "";
  return ["NUNCA FAÇA NESTA ARTE (a equipe pediu e vale acima do estilo e da referência):", ...evitar.map((r) => `- ${r.texto}`)].join("\n");
}

/** Nota do Score do Jev com o nível correspondente da escala. */
function notaDoJev(resposta: Parameters<typeof notaScore>[0], niveis: string[]): NotaJev {
  const nota = notaScore(resposta);
  return {
    nota,
    escala_max: niveis.length - 1,
    nivel: nota == null ? null : niveis[Math.max(0, Math.min(niveis.length - 1, Math.round(nota)))],
    confianca: typeof resposta?.confidence === "number" ? resposta.confidence : null,
  };
}

/**
 * conferir_card { trabalho_id, ordem, versao? }: acao propria, chamada pela
 * tela logo depois de gerar ou ajustar, para cada chamada caber no tempo da
 * funcao. Sem versao, confere a atual. Grava a verificacao naquela versao.
 */
async function conferirCard(ch: Chamador, corpo: Record<string, unknown>) {
  const t = await trabalhoComAcesso(ch, texto(corpo.trabalho_id, 64));
  const ordem = lerOrdem(corpo);
  const card = cardDaDirecao(t, ordem);
  let alvo: VersaoCard | null;
  if (corpo.versao == null || corpo.versao === "") {
    alvo = versaoAtual(t, ordem);
  } else {
    const versao = Number(corpo.versao);
    if (!Number.isInteger(versao) || versao < 1) throw new ErroEstudio(400, "versao_invalida", "Versão do card inválida.");
    alvo = t.cards.find((c) => c.ordem === ordem && c.versao === versao) ?? null;
  }
  if (!alvo) throw new ErroEstudio(404, "versao_inexistente", "Esta versão do card não existe. Gere o card antes de conferir.");
  const [kit, fontes] = await Promise.all([lerKit(t.client_id, t), lerFontes(t.client_id, t)]);
  // Frente R3: o termo decorativo que a versão escreveu na arte entra no texto esperado (não é palavra sobrando).
  // 22/10/2026: os textos dos elementos da referência (balões, caixas, listas) também são texto esperado.
  const preenchimentoDaVersao = preenchimentoGravado((alvo as { preenchimento_da_referencia?: unknown }).preenchimento_da_referencia);
  const esperadoNaArte = comTextoDosElementos(card.texto_exato, preenchimentoDaVersao);
  const conf = await verificar(ch, t, { ...card, texto_exato: comTextoDosElementos(textoEsperadoNaConferencia(card.texto_exato, alvo as { termo_decorativo?: unknown }), preenchimentoDaVersao) }, alvo.storage_path, kit, fontes);
  const custo = arred(conf.usos.reduce((s, u) => s + u.custoUsd, 0));
  const verificacao: Verificacao = {
    ...conf.verificacao,
    conferido_em: new Date().toISOString(),
    uso_ids: conf.usos.map((u) => u.usoId),
    custo_usd: custo,
  };
  // 22/10/2026: elemento da referência sem o texto do mapa ("elemento vazio") e texto da referência na arte ("copiado").
  if (preenchimentoDaVersao && !verificacao.erro) {
    const dosElementos = conferirElementos(preenchimentoDaVersao, verificacao.texto_lido, card.texto_exato);
    if (dosElementos.vazios.length) verificacao.elementos_vazios = dosElementos.vazios;
    if (dosElementos.copiados.length) verificacao.textos_copiados = dosElementos.copiados;
  }
  // A conferência já diz o que corrigir antes de mostrar (corrigir_card usa a mesma decisão).
  const autocorrecao = decidirAutocorrecao(verificacao, { ads: ehAds(t), textoExato: esperadoNaArte });
  verificacao.autocorrecao = autocorrecao;
  const caminhoAlvo = alvo.storage_path;
  await mutarTrabalho(t.id, (atual) => ({
    cards: atual.cards.map((c) =>
      c.ordem === ordem && c.storage_path === caminhoAlvo
        ? { ...c, verificacao, custo_usd: arred(num(c.custo_usd) + custo), uso_ids: [...(c.uso_ids ?? []), ...(verificacao.uso_ids ?? [])] }
        : c
    ),
    custo_usd: arred(num(atual.custo_usd) + custo),
  }));
  return json({ trabalho_id: t.id, ordem, versao: alvo.versao, verificacao, autocorrecao, custo_usd: custo });
}

// ------------------------------------------------------------- gerar card

const REGRA_TEXTO_NA_ARTE =
  "Arte final completa numa imagem só. Todo o texto é desenhado pela própria arte, integrado à composição, nunca uma caixa de texto solta por cima da imagem.";

/**
 * Regras fixas do render. `comLogo`: "fixa" quando a logo já está na imagem
 * editada e fica como está (ajuste de lâmina contínua). `cenaPronta`: a base é
 * a fatia do panorama; a regra "continue na lâmina vizinha" sai (contradizia
 * a cena fixa).
 */
function regrasDeRender(
  t: Trabalho,
  card: CardDirecao,
  anexos: string[],
  logo: "gerar" | "manter" | false,
  replicar = false,
  cenaPronta = false,
): string {
  // Direção com layout é composta para 4:5; a antiga, sem layout, segue o recorte de 2:3.
  const formatoAntigo = !card.layout;
  // Na geração com layout, o prompt da lâmina já traz as proibições (anatomia, moldura, travessão);
  // aqui elas entram só na direção antiga e na edição (ajuste e correção), que não levam aquele prompt.
  const completo = formatoAntigo || logo === "manter";
  return [
    "REGRAS FINAIS (valem sobre tudo acima)",
    `- ${REGRA_TEXTO_NA_ARTE}`,
    `- Escreva exatamente este texto, com a mesma grafia e acentuação, e nenhum outro texto: "${card.texto_exato}"`,
    // 23/10 (qualidade, fase 2): só acrescenta; as regras de antes seguem iguais (qualidade-da-lamina.ts).
    REGRA_TEXTO_INTEIRO,
    formatoAntigo ? "- Tela 1024 x 1536. A peça final é vertical 4:5 (1080 x 1350), cortada pelo centro." : "",
    formatoAntigo
      ? "- ÁREA ÚTIL: todo o texto, a logo e os elementos importantes ficam DENTRO da área central de 1024 x 1280 (de y = 128 a y = 1408), com margem de respiro de pelo menos 48 px até o limite dela. Nenhuma letra pode encostar ou entrar nas faixas de 128 px do topo e da base."
      : "",
    formatoAntigo ? "- As faixas de 128 px no topo e na base recebem só continuação do fundo: serão cortadas." : "",
    logo === "manter"
      ? "- Logo: a que já está na imagem 1 fica exatamente como está, no mesmo lugar e no mesmo tamanho. Só se o pedido mexer nela, ou se ela estiver faltando, desenhe a logo oficial anexada, idêntica ao anexo e grande o bastante para ser lida de longe."
      : logo === "gerar"
      ? "- Logo: a oficial anexada, idêntica ao anexo, no tamanho do bloco LOGO (nunca pequenininha), sem caixa atrás. Uma logo só."
      : "- Sem logo nesta lâmina: não desenhe logo, símbolo nem marca.",
    t.direcao.carrossel_infinito && !ehAds(t) && !cenaPronta
      ? "- Carrossel infinito: o que chega à borda continua na lâmina vizinha com a mesma posição, escala, perspectiva e luz."
      : "",
    anexos.length
      ? `- Imagens anexadas, na ordem (use cada uma só para o que a legenda dela diz; nada delas entra na arte além disso): ${anexos.join("; ")}.`
      : "",
    completo
      ? "- Nenhum texto, pessoa, objeto, logo ou marca além do pedido. Pessoas com anatomia correta e natural: cabeça alinhada ao corpo e virada para o mesmo lado do tronco, pescoço natural, mãos com cinco dedos e segurando os objetos de um jeito possível, braços e pernas inteiros e na proporção certa."
      : "",
    completo
      ? replicar
        ? "- Sem moldura, borda, contorno ou cantos arredondados em volta da arte; o fundo vai até a borda da tela. Faixas e formas gráficas como as da referência, nas cores da marca."
        : "- Sem moldura, borda, contorno ou cantos arredondados em volta da arte; o fundo vai até a borda da tela. Faixas e formas gráficas só as do layout da marca."
      : "",
    completo ? "- Sem travessão no texto." : "",
  ].filter(Boolean).join("\n");
}

/**
 * Guarda a versao sem sobrescrever nada: se outra chamada ja usou o numero,
 * sobe para o proximo. O numero do caminho e o numero gravado no card.
 */
async function salvarNaMesa(t: Trabalho, ordem: number, versaoInicial: number, png: Uint8Array, mime: string) {
  for (let versao = versaoInicial; versao < versaoInicial + 5; versao++) {
    const caminho = `${t.client_id}/estudio/${t.id}/card-${ordem}-v${versao}.png`;
    const { error } = await servico().storage.from("mesa").upload(caminho, new Blob([new Uint8Array(png)], { type: mime }), {
      contentType: mime,
      upsert: false,
    });
    if (!error) return { caminho, versao };
    const status = String((error as { statusCode?: string | number }).statusCode ?? "");
    if (status !== "409" && !/exist|duplicate/i.test(error.message)) break;
  }
  throw new ErroEstudio(503, "armazenamento_falhou", "A lâmina foi gerada, mas não foi possível guardá-la.");
}

async function urlAssinada(caminho: string): Promise<string | null> {
  const { data } = await servico().storage.from("mesa").createSignedUrl(caminho, 3600);
  return data?.signedUrl ?? null;
}

function lerOrdem(corpo: Record<string, unknown>): number {
  // Uma lamina por chamada: lista de ordens e recusada.
  if (Array.isArray(corpo.ordem)) throw new ErroEstudio(400, "uma_lamina_por_chamada", "Gere uma lâmina por chamada.");
  const ordem = Number(corpo.ordem);
  if (!Number.isInteger(ordem) || ordem < 1) throw new ErroEstudio(400, "ordem_invalida", "Ordem do card inválida.");
  return ordem;
}

/**
 * Trabalho entregue não muda (as artes já estão em Arquivos). Antes a
 * mensagem mandava "preparar um novo" e a tela engolia o erro: fotos e
 * pastas não abriam e as referências não salvavam, sem dizer por quê (dono,
 * 25/09). Agora o erro diz o caminho: Reabrir para corrigir (ação reabrir).
 */
function erroTrabalhoEntregue(): ErroEstudio {
  return new ErroEstudio(
    409,
    "trabalho_entregue",
    "Este trabalho já foi entregue. Use \"Reabrir para corrigir\": as lâminas voltam para edição, a entrega anterior fica no histórico e a próxima entrega vira arquivo novo.",
    { pode_reabrir: true },
  );
}

/** Entregue (em Arquivos) ou já agendado na Agenda: só muda depois de reabrir. */
const estaEntregue = (t: Pick<Trabalho, "status"> & { entrega_status?: string | null }) =>
  t.status === "entregue" || t.entrega_status === "agendado";

function garantirEditavel(t: Trabalho) {
  // Frente MF: post de fotos não gera, não ajusta e não corrige lâmina (a foto real fica como está).
  if (ehPostDeFotos(t.direcao)) throw new ErroEstudio(409, "post_de_fotos", "Este post é de fotos da Mesa Foto: aqui nada é gerado. Troque as fotos na Mesa Foto.");
  if (estaEntregue(t)) {
    throw erroTrabalhoEntregue();
  }
  if (!t.modelo_imagem_id) throw new ErroEstudio(409, "trabalho_sem_modelo", "O trabalho não tem modelo de imagem definido.");
}

/**
 * Área do texto e da logo da lâmina, em fração do quadro (máscara da foto
 * real). No criativo de anúncio, as caixas seguem o formato e a zona segura
 * dele (a mesma conta do prompt).
 */
function areasDeDesenho(card: CardDirecao, total: number, comLogo: boolean, quadro?: Pick<QuadroDoCard, "formato"> & { post?: FormatoDoPost | null }, aspecto: number | null = null): Area[] {
  const formato = quadro?.formato ?? null;
  const post = quadro?.post ?? null;
  const capa = card.funcao === "capa" || card.ordem === 1;
  const zona = card.layout?.zona_texto ?? "base-esquerda";
  const pct = (c: { x0: number; x1: number; y0: number; y1: number }): Area => ({ x0: c.x0 / 100, y0: c.y0 / 100, x1: c.x1 / 100, y1: c.y1 / 100 });
  const areas = [ampliar(pct(caixaDaZona(zona, capa, total > 1, formato, post)), 0.04)];
  // Frente R5: no arranjo dividido o apoio desce para a faixa de baixo, que também é área do texto.
  const extra = zonaExtraDoTexto(card as CardDirecao & { posicao_na_serie?: unknown });
  if (extra) areas.push(ampliar(pct(caixaDaZona(extra, capa, total > 1, formato, post)), 0.04));
  if (comLogo) areas.push(ampliar(pct(caixaDaLogo(zona, capa, formato, post, aspecto)), 0.02));
  return areas;
}

/**
 * Área reservada para a logo (fração do quadro) quando a máscara limita o que
 * o gerador desenha (foto real fixa e contínuo): a logo é desenhada pelo
 * gerador dentro dela, no tamanho da logo escolhida (tamanhoDaLogo).
 */
function caixaDaLogoNoQuadro(zona: ZonaTexto, capa: boolean, quadro: Pick<QuadroDoCard, "formato" | "post">, aspecto: number | null = null): Area {
  const c = caixaDaLogo(zona, capa, quadro.formato, quadro.post, aspecto);
  return { x0: c.x0 / 100, y0: c.y0 / 100, x1: c.x1 / 100, y1: c.y1 / 100 };
}

/** Cor dominante do fundo pelo kit (papel fundo ou primária; senão a primeira da paleta), para escolher a logo que contrasta. */
function corDoFundoDoKit(kit: Kit): string | null {
  const p = (kit as { paleta?: unknown } | null)?.paleta;
  const lista = Array.isArray(p) ? (p as { hex?: string; papel?: string }[]) : [];
  const papel = (x: { papel?: string }) => String(x?.papel || "").toLowerCase();
  const achada = lista.find((x) => /fundo|prim[aá]ria|principal/.test(papel(x)) && /^#[0-9a-f]{6}$/i.test(String(x?.hex || "").trim()));
  if (achada) return String(achada.hex).trim();
  const primeira = hexDaPaleta(kit)[0];
  return primeira || null;
}

/** No contínuo, tudo menos 7% de cada lateral (cerca de 76 px): as bordas ficam iguais ao panorama. */
const INTERIOR_DA_LAMINA: Area = { x0: 0.07, y0: 0, x1: 0.93, y1: 1 };

/** Texto sobre foto real ou sobre o panorama: integrado à cena, nunca numa caixa. */
const SEM_CAIXA_ATRAS_DO_TEXTO =
  "Escreva o texto e a logo DIRETAMENTE sobre a imagem, integrados à cena: sem caixa, cartão, painel, faixa, retângulo, moldura, véu, desfoque ou área de cor atrás das letras. Ignore qualquer indicação de fundo liso ou de área de cor para o texto: aqui o fundo é a própria foto. O contraste vem da cor e do peso das letras (escolha na paleta a cor que mais contrasta com aquela parte da foto) e, se preciso, de uma sombra suave nas próprias letras. Não escureça a foto.";

/** O gerador aproximava e deslocava a foto; o código alinha, mas o certo é não mexer. */
const NAO_REENQUADRAR =
  "Não reenquadre a imagem 1: mesmo corte, mesmo zoom, mesma posição e tamanho de cada pessoa e objeto, nada aproximado, afastado, girado ou espelhado. A saída tem exatamente o mesmo enquadramento da imagem 1.";

const descreverArea = (a: Area) =>
  `de ${Math.round(a.x0 * 100)}% a ${Math.round(a.x1 * 100)}% da largura e de ${Math.round(a.y0 * 100)}% a ${Math.round(a.y1 * 100)}% da altura`;

// ---------------------------------------------- fundo do carrossel contínuo

/**
 * A lâmina usa o fundo panorâmico: contínuo ligado, mais de uma lâmina,
 * modelo que faz o panorama (GPT Image direto ou pelo OpenRouter: até 24/09
 * a regra exigia provedor openai e o padrão pelo OpenRouter desligava o
 * contínuo sem aviso) e layout definido. Nunca no criativo de anúncio.
 */
function usaPanorama(t: Trabalho, card: CardDirecao, modelo: Pick<ModeloIa, "provedor" | "modelo_api">): boolean {
  if (ehAds(t)) return false;
  // O panorama é fatiado em lâminas 4:5 (1088 x 1360): nos outros formatos as lâminas saem uma a uma, em série.
  if (formatoDoPost(t.direcao.formato) !== "feed_4x5") return false;
  return !!t.direcao.carrossel_infinito && totalCards(t) > 1 && modeloFazPanorama(modelo) && !!card.layout;
}

/** Sinal interno: outra chamada terminou o trecho enquanto esta ia travar. */
class TrechoJaPronto extends Error {}

/** Solta a trava do trecho (só a desta chamada) e soma o que já foi cobrado. */
async function soltarTrava(id: string, inicio: number, token: string, custo: number) {
  try {
    await mutarTrabalho(id, (x) => {
      const p = x.direcao.panorama;
      return {
        ...(p ? { direcao: { ...x.direcao, panorama: { ...p, em_andamento: semATrava(p.em_andamento, inicio, token) } } } : {}),
        custo_usd: arred(num(x.custo_usd) + custo),
      };
    });
  } catch (e) {
    // A trava vence sozinha em ESPERA_DO_FUNDO_MS.
    registrarFalha("estudio-arte: trava do fundo não solta", e, { trabalho_id: id, custo });
  }
}

/**
 * Garante o fundo contínuo da lâmina: gera o trecho do panorama que falta (só
 * a cena, sem texto) e guarda as fatias em direcao.panorama.fundos. Um trecho
 * por chamada: faltando o trecho anterior (a lâmina de ligação), ele é feito
 * primeiro e a resposta sai pendente (a tela chama de novo). Regras de 25/09:
 * - trava por trecho (em_andamento, 6 min): outro pedido do mesmo trecho
 *   recebe 409 fundo_em_andamento em vez de pagar de novo;
 * - a geração do fundo é lida no começo: se o fundo foi apagado ou refeito
 *   enquanto o trecho era gerado, o trecho é descartado (não ressuscita);
 * - só o mesmo modelo atende (mesmoModelo) e a proporção do que voltou é
 *   conferida antes de fatiar: nada de corte com zoom;
 * - com lâmina de ligação, o trecho novo é alinhado a ela antes de fatiar e
 *   recusado quando a cena mudou.
 */
async function garantirFundoContinuo(
  ch: Chamador,
  t: Trabalho,
  ordem: number,
  kit: Kit,
): Promise<{ t: Trabalho; caminho: string; custo: number; pendente?: boolean }> {
  const pronto = t.direcao.panorama?.fundos?.[String(ordem)];
  if (pronto) return { t, caminho: pronto, custo: 0 };
  const total = totalCards(t);
  const { inicio, fim } = trechoDaLamina(ordem, total);
  // O trecho seguinte precisa do fundo da lâmina de ligação (do trecho anterior).
  // Um panorama por chamada (cada um leva até ~2 min): o anterior sai primeiro e
  // a tela chama de novo (preparar_fundo devolve pendente).
  if (inicio > 1 && !t.direcao.panorama?.fundos?.[String(inicio)]) {
    const antes = await garantirFundoContinuo(ch, t, inicio, kit);
    return { ...antes, caminho: "", pendente: true };
  }

  // Trava do trecho, na geração atual do fundo.
  const geracao = geracaoDoPanorama(t.direcao.panorama);
  const token = crypto.randomUUID();
  let atual: Trabalho;
  try {
    atual = await mutarTrabalho(t.id, (x) => {
      const p = x.direcao.panorama ?? null;
      if (!x.direcao.carrossel_infinito || geracaoDoPanorama(p) !== geracao) {
        throw new ErroEstudio(409, "fundo_mudou", "O fundo contínuo foi refeito ou desligado agora há pouco. Gere de novo.");
      }
      if (p?.fundos?.[String(ordem)]) throw new TrechoJaPronto();
      const trava = travaDoTrecho(p, inicio);
      if (trava) {
        throw new ErroEstudio(409, "fundo_em_andamento", "O fundo contínuo deste trecho já está sendo feito por outra geração. Espere terminar: ele não é cobrado duas vezes.", {
          desde: trava.desde,
        });
      }
      return {
        direcao: {
          ...x.direcao,
          panorama: {
            fundos: p?.fundos ?? {},
            geracao,
            em_andamento: { ...(p?.em_andamento ?? {}), [String(inicio)]: { token, desde: new Date().toISOString() } },
          },
        },
      };
    });
  } catch (e) {
    if (!(e instanceof TrechoJaPronto)) throw e;
    const relido = await lerTrabalho(t.id);
    return { t: relido, caminho: relido.direcao.panorama?.fundos?.[String(ordem)] ?? "", custo: 0 };
  }

  let custo = 0;
  try {
    const ligacao = inicio > 1 ? atual.direcao.panorama?.fundos?.[String(inicio)] ?? null : null;
    const k = fim - inicio + 1;
    const cards = atual.direcao.cards.filter((c) => c.ordem >= inicio && c.ordem <= fim).sort((a, b) => a.ordem - b.ordem);
    const cores = (kit as { paleta?: unknown } | null)?.paleta;
    const paleta = (Array.isArray(cores) ? (cores as { nome?: string; hex?: string }[]) : [])
      .filter((p) => p && p.hex).map((p) => `${p.nome || "cor"} ${p.hex}`).join(", ");
    const quadros = cards.map((c, i) => {
      const zona = c.layout?.zona_texto ?? "base-esquerda";
      const cena = texto(c.layout?.imagem || c.ilustracao || c.composicao, 500);
      return `- trecho ${i + 1} de ${k} (da esquerda para a direita): o que aparece nesta parte da MESMA cena: ${cena}. Deixe calma e uniforme a zona "${zona}" desta parte (ali entra o texto depois).`;
    }).join("\n");
    const divisas: number[] = [];
    for (let i = 1; i < k; i++) divisas.push(LARGURA_LAMINA * i);
    const prompt = [
      `UMA ÚNICA FOTOGRAFIA PANORÂMICA de ${LARGURA_LAMINA * k} x ${ALTURA_LAMINA} px: um só lugar, visto por uma só câmera, na mesma altura e no mesmo ângulo, com o mesmo chão, a mesma parede, o mesmo horizonte e a mesma luz de ponta a ponta. NÃO é um tríptico nem uma colagem: nada de quadros separados, cenas diferentes, mudança de ângulo (por exemplo, de frente para vista de cima), bordas ou divisões. Depois ela será cortada em ${k} partes verticais 4:5 de ${LARGURA_LAMINA} px (cortes em x = ${divisas.join(" e ")} px) para um carrossel do Instagram, então a cena atravessa esses cortes sem emenda: móveis, objetos e o chão continuam de uma parte para a outra; nenhum rosto fica cortado num corte. É só o fundo: nenhum texto, letra, número ou logo.`,
      ligacao
        ? `A imagem 1 já traz o PRIMEIRO quadro pronto (os ${LARGURA_LAMINA} px da esquerda): repita esse quadro exatamente como está, no mesmo lugar, mesma escala e mesmo enquadramento, e continue a cena a partir da borda direita dele.`
        : "",
      atual.direcao.fio_visual ? `Fio visual da série (igual em todos os quadros): ${texto(atual.direcao.fio_visual, 800)}` : "",
      atual.direcao.estilo_pedido ? `Estilo pedido pela equipe: ${texto(atual.direcao.estilo_pedido, 600)}. Sem escurecer a cena.` : "",
      `Conceito: ${texto(atual.direcao.conceito, 600)}`,
      `O que aparece ao longo da cena, da esquerda para a direita (tudo no mesmo ambiente; adapte o que for de outro ambiente para caber neste mesmo lugar):\n${quadros}`,
      paleta ? `Paleta da marca para luz, objetos e ambiente: ${paleta}.` : "",
      "Fotografia realista de campanha, luz natural coerente, alta qualidade.",
    ].filter(Boolean).join("\n\n");

    const qualidade = (QUALIDADES.includes(atual.qualidade as Qualidade) ? atual.qualidade : QUALIDADE_PADRAO) as Qualidade;
    const bytesDaLigacao = ligacao ? await baixar("mesa", ligacao) : null;
    const tela = bytesDaLigacao ? await telaDoTrecho(k, bytesDaLigacao) : null;
    const img = await chamarImagem({
      clientId: atual.client_id,
      modeloId: atual.modelo_imagem_id!,
      prompt,
      referencias: [],
      qualidade,
      tamanho: tamanhoDoTrecho(k),
      tamanhoFixo: true,
      // Reserva de rota só no mesmo modelo: outro gerador devolveria outra proporção.
      mesmoModelo: true,
      ...(tela ? { editar: { bytes: tela.tela, mascara: tela.mascara } } : {}),
      referencia: { tipo: "estudio_trabalho", id: atual.id },
      criadoPor: ch.userId,
      tarefa: "estudio",
      agente: "gerador_imagem",
    });
    custo = img.custoUsd;
    // Dimensões reais do que voltou (não o tamanho pedido) e alinhamento à ligação.
    const trecho = await fatiarTrecho(img.png, k, bytesDaLigacao);
    if (!trecho.proporcaoOk) {
      throw new ErroEstudio(502, "panorama_fora_do_formato", `O gerador devolveu o fundo contínuo em ${trecho.largura} x ${trecho.altura}, fora da proporção de ${k} lâminas lado a lado. Nada foi cortado com zoom: gere de novo.`, {
        custo_usd: custo,
      });
    }
    if (trecho.cenaMudada) {
      throw new ErroEstudio(409, "emenda_recusada", `O trecho novo do fundo contínuo não continuou a cena da lâmina ${inicio} e foi recusado para não quebrar a emenda. Gere de novo ou refaça o fundo no Conjunto.`, {
        custo_usd: custo,
        erro_da_emenda: trecho.erro == null ? null : Math.round(trecho.erro * 10) / 10,
      });
    }
    const fatias = trecho.fatias;
    // A lâmina de ligação fica com o fundo que já tinha; a seguinte ganha a correção de tom na emenda.
    if (ligacao && bytesDaLigacao && fatias.length > 1) fatias[1] = await corrigirEmenda(bytesDaLigacao, fatias[1]);
    const novos: Record<string, string> = {};
    const carimbo = Date.now();
    for (let i = 0; i < k; i++) {
      const o = inicio + i;
      if (ligacao && i === 0) continue;
      const caminho = `${atual.client_id}/estudio/${atual.id}/fundo-${o}-${carimbo}.png`;
      const { error } = await servico().storage.from("mesa").upload(caminho, new Blob([new Uint8Array(fatias[i])], { type: "image/png" }), { contentType: "image/png", upsert: false });
      if (error) throw new ErroEstudio(503, "armazenamento_falhou", "O fundo contínuo foi gerado, mas não foi possível guardá-lo.", { custo_usd: custo });
      novos[String(o)] = caminho;
    }
    let descartado = false;
    const gravado = await mutarTrabalho(atual.id, (x) => {
      const p = x.direcao.panorama ?? null;
      // Fundo apagado ou refeito enquanto este trecho era gerado: só o custo entra.
      descartado = !x.direcao.carrossel_infinito || geracaoDoPanorama(p) !== geracao;
      if (descartado) return { custo_usd: arred(num(x.custo_usd) + img.custoUsd) };
      return {
        // Fatia já gravada vence: outra lâmina pode já estar usando.
        direcao: {
          ...x.direcao,
          panorama: { fundos: { ...novos, ...(x.direcao.panorama?.fundos ?? {}) }, geracao, em_andamento: semATrava(p?.em_andamento, inicio, token) },
        },
        custo_usd: arred(num(x.custo_usd) + img.custoUsd),
      };
    });
    custo = 0;
    if (descartado) {
      await servico().storage.from("mesa").remove(Object.values(novos)).catch(() => null);
      throw new ErroEstudio(409, "fundo_descartado", "O fundo contínuo foi refeito ou desligado enquanto este trecho era gerado. O trecho foi descartado para não voltar o fundo antigo.", {
        custo_usd: img.custoUsd,
      });
    }
    const caminho = gravado.direcao.panorama?.fundos?.[String(ordem)];
    if (!caminho) throw new ErroEstudio(500, "fundo_ausente", "O fundo contínuo desta lâmina não foi gerado. Tente de novo.", { custo_usd: img.custoUsd });
    return { t: gravado, caminho, custo: img.custoUsd };
  } catch (e) {
    // Falhou depois de travar: solta a trava (e soma o que já foi cobrado, se foi).
    await soltarTrava(t.id, inicio, token, custo);
    throw e;
  }
}

/**
 * preparar_fundo { trabalho_id, ordem }: gera o trecho do panorama da lâmina
 * antes do gerar_card (que nunca gera panorama: trecho e lâmina na mesma
 * chamada passavam de 400 s). Devolve pendente quando fez o trecho anterior
 * primeiro; a tela repete até não haver pendência. Modelo que não faz o
 * panorama: fundo null e `continuo_indisponivel` (a lâmina sai no modo normal).
 */
async function prepararFundo(ch: Chamador, corpo: Record<string, unknown>) {
  const t = await trabalhoComAcesso(ch, texto(corpo.trabalho_id, 64));
  const ordem = lerOrdem(corpo);
  garantirEditavel(t);
  const card = cardDaDirecao(t, ordem);
  const modelo = await carregarModelo(t.modelo_imagem_id!, "imagem");
  const temFotoPropria = !!card.imagens_ids?.length || !!(card.fotos_livres ?? []).length;
  const continuoPedido = !ehAds(t) && !!t.direcao.carrossel_infinito && totalCards(t) > 1;
  if (!usaPanorama(t, card, modelo) || temFotoPropria) {
    return json({ trabalho: t, custo_usd: 0, fundo: null, pendente: false, continuo_indisponivel: continuoPedido && !modeloFazPanorama(modelo) });
  }
  const r = await garantirFundoContinuo(ch, t, ordem, await lerKit(t.client_id, t));
  return json({ trabalho: r.t, custo_usd: r.custo, fundo: r.pendente ? null : r.caminho, pendente: !!r.pendente });
}

// ------------------------------------------------------------ texto da lâmina e posição na série (frente R5)

type CardDaR5 = CardDirecao & { texto_na_geracao?: unknown; posicao_na_serie?: unknown };

/**
 * Frente R5: enxuga o texto da lâmina na geração quando ele passa do limite do
 * papel (texto-da-lamina.ts): o guardado por texto ou UMA chamada curta ao
 * redator (modelo do diretor de arte). O texto enxuto vai para a direção (a
 * equipe vê na tela), com o registro texto_na_geracao, e o custo entra no
 * trabalho. Capa que já tem versão, anúncio e texto que a equipe mandou
 * manter: nada muda. Sem laço.
 */
async function textoDaLaminaNaGeracao(t: Trabalho, card: CardDirecao, e: { total: number; userId: string; desligado?: boolean }) {
  // 04/12/2026: a copy literal da equipe não é enxugada na geração.
  if (e.desligado || card.texto_literal) return null;
  const capaComVersao = card.ordem === 1 && !!versaoAtual(t, 1);
  if (!precisaEnxugarNaGeracao({ card: card as CardDaR5, total: e.total, capaComVersao, ads: ehAds(t) })) return null;
  const vizinha = (o: number) => {
    const c = t.direcao.cards.find((x) => x.ordem === o);
    return c ? texto(c.texto_exato, 400) || null : null;
  };
  // Saldo, cota ou chave (erro do motor): a geração para com o aviso de sempre, sem cortar o texto da equipe.
  let erroDoMotor: unknown = null;
  const r = await enxugarNaGeracao(
    { card, total: e.total, conceito: t.direcao.conceito, anterior: vizinha(card.ordem - 1), proxima: vizinha(card.ordem + 1) },
    {
      pasta: pastaDasLeituras(t.client_id),
      lerGuardado: leituraGuardada,
      guardar: guardarLeitura,
      escrever: async (sistema, pedido) => {
        const redator = await modeloDoPapel("diretor_arte");
        try {
          const resposta = await chamarTexto({
            clientId: t.client_id,
            tarefa: "estudio",
            agente: "diretor_arte",
            modeloId: redator.id,
            raciocinio: raciocinioPara(redator, ["low", "medium"]),
            sistema,
            mensagens: [{ papel: "usuario", conteudo: pedido }],
            esquemaJson: ESQUEMA_TEXTO_NA_GERACAO,
            maxTokensSaida: 1_500,
            timeoutMs: 90_000,
            referencia: { tipo: "estudio_trabalho", id: t.id },
            criadoPor: e.userId,
          });
          return { json: resposta.json, custoUsd: resposta.custoUsd };
        } catch (falha) {
          if (falha instanceof IaMotorErro) erroDoMotor = falha;
          throw falha;
        }
      },
    },
  );
  if (erroDoMotor) throw erroDoMotor;
  const original = String(card.texto_exato || "");
  if (!r || r.texto.trim() === original.trim()) return null;
  const custo = arred(r.custoUsd);
  const trocar = (c: CardDirecao) => ({ ...c, texto_exato: r.texto, blocos: r.blocos, texto_na_geracao: r.registro }) as CardDirecao;
  // Grava só se o texto ainda é o que foi enxugado (a equipe pode ter mudado no meio).
  await mutarTrabalho(t.id, (x) => ({
    direcao: { ...x.direcao, cards: x.direcao.cards.map((c) => (c.ordem === card.ordem && String(c.texto_exato || "") === original ? trocar(c) : c)) },
    ...(custo ? { custo_usd: arred(num(x.custo_usd) + custo) } : {}),
  }));
  t.direcao.cards = t.direcao.cards.map((c) => (c.ordem === card.ordem ? trocar(c) : c));
  return {
    card: trocar(card),
    custoUsd: custo,
    resumo: { origem: r.guardado ? "guardado" : r.origem, aviso: r.aviso, palavras_antes: r.registro.palavras_antes, palavras_depois: r.registro.palavras_depois },
  };
}

/**
 * Frente R5: a posição do texto desta lâmina no plano da série
 * (posicao-na-serie.ts). Mudou: grava a zona, o alinhamento, a descrição
 * espelhada e o registro na direção (a correção e a tela usam a mesma área).
 */
async function posicaoDaLaminaNaSerie(t: Trabalho, card: CardDirecao) {
  const total = totalCards(t);
  const p = planoDePosicoes(t.direcao.cards, { continuo: !!t.direcao.carrossel_infinito, ads: ehAds(t) }).find((x) => x.ordem === card.ordem);
  if (!p) return null;
  const gravada = posicaoGravada(card as CardDaR5);
  if (!p.mudou) return gravada && gravada.dividido && p.dividido ? { card, dividido: true, registro: gravada } : null;
  const novo = aplicarPosicao(card as CardDaR5, p, total);
  const zonaAntes = card.layout ? card.layout.zona_texto : null;
  const trocar = (c: CardDirecao) => ({ ...c, layout: novo.layout, composicao: novo.composicao, ilustracao: novo.ilustracao ?? c.ilustracao, posicao_na_serie: novo.posicao_na_serie }) as CardDirecao;
  await mutarTrabalho(t.id, (x) => ({
    direcao: {
      ...x.direcao,
      cards: x.direcao.cards.map((c) => (c.ordem === card.ordem && !posicaoGravada(c as CardDaR5) && (c.layout ? c.layout.zona_texto : zonaAntes) === zonaAntes ? trocar(c) : c)),
    },
  }));
  t.direcao.cards = t.direcao.cards.map((c) => (c.ordem === card.ordem ? trocar(c) : c));
  return { card: novo as CardDirecao, dividido: p.dividido, registro: posicaoGravada(novo) };
}

/** Frente R5: alguma lâmina deste trabalho está na fila de geração (dividir e juntar esperam). Sem a fila: false. */
async function filaDoTrabalhoAndando(t: Trabalho): Promise<boolean> {
  try {
    const { data, error } = await servico()
      .from("estudio_fila")
      .select("id")
      .eq("trabalho_id", t.id)
      .eq("client_id", t.client_id)
      .in("status", ["fila", "rodando"])
      .limit(1);
    if (error) registrarFalha("estudio-arte: fila de geração não lida", error);
    return !error && Array.isArray(data) && data.length > 0;
  } catch (e) {
    registrarFalha("estudio-arte: fila de geração não lida", e);
    return false;
  }
}

/**
 * texto_da_lamina { trabalho_id, ordem, operacao, confirmado? } (frente R5), sem custo:
 * - voltar_original: a lâmina enxuta na geração volta ao texto de antes, e a
 *   próxima geração não enxuga esse texto de novo;
 * - dividir: a lâmina que não cabe vira duas (a seguinte nasce com a segunda
 *   parte). Sem `confirmado: true` só devolve a prévia; confirmado, divide (as
 *   lâminas depois dela andam uma posição, com as versões);
 * - juntar: o Desfazer da divisão, enquanto a lâmina nova não tem arte.
 */
async function textoDaLamina(ch: Chamador, corpo: Record<string, unknown>) {
  const t = await trabalhoComAcesso(ch, texto(corpo.trabalho_id, 64));
  const ordem = lerOrdem(corpo);
  const operacao = texto(corpo.operacao, 40);
  if (estaEntregue(t)) throw erroTrabalhoEntregue();
  if (operacao === "voltar_original") {
    let voltou = false;
    const gravado = await mutarTrabalho(t.id, (x) => ({
      direcao: {
        ...x.direcao,
        cards: x.direcao.cards.map((c) => {
          const r = registroDoTexto((c as CardDaR5).texto_na_geracao);
          if (c.ordem !== ordem || !r || r.manter || String(c.texto_exato || "").trim() !== r.texto.trim()) return c;
          voltou = true;
          const blocos = r.blocos_original && r.blocos_original.length ? r.blocos_original : blocosDoTexto(r.original, c.funcao);
          return { ...c, texto_exato: r.original, blocos, texto_na_geracao: { ...r, manter: true } } as CardDirecao;
        }),
      },
    }));
    if (!voltou) throw new ErroEstudio(409, "texto_mudou", "O texto desta lâmina mudou depois de enxugar. Edite pela tela.");
    return json({ trabalho: gravado });
  }
  if (operacao !== "dividir" && operacao !== "juntar") throw new ErroEstudio(400, "operacao_invalida", "Use voltar_original, dividir ou juntar.");
  if (ehAds(t)) throw new ErroEstudio(409, "anuncio_nao_divide", "O criativo de anúncio não divide lâminas por aqui.");
  if (operacao === "dividir" && corpo.confirmado !== true) {
    const s = sugestaoDeDividirEmDuas(cardDaDirecao(t, ordem), totalCards(t));
    if (!s) throw new ErroEstudio(409, "nao_divide", "Esta lâmina não tem como dividir: o texto cabe ou é uma ideia só.");
    return json({ sugestao: s });
  }
  if (await filaDoTrabalhoAndando(t)) throw new ErroEstudio(409, "geracao_em_andamento", "Espere as lâminas terminarem de gerar para dividir ou juntar.");
  const deps = {
    blocosDe: (tx: string, funcao: string) => blocosDoTexto(tx, funcao),
    layoutDe: (funcao: string, ordemNova: number, totalNovo: number, origem: { layout?: unknown }) => {
      const padrao = layoutPadrao(funcao, ordemNova, totalNovo);
      const o = (origem.layout || {}) as Partial<NonNullable<CardDirecao["layout"]>>;
      // A lâmina nova segue o tratamento, o fundo e as cores da lâmina de onde veio; a zona é a do padrão (a série varia).
      const layout = { ...padrao, tratamento: o.tratamento || padrao.tratamento, fundo: o.fundo || padrao.fundo, cor_fundo: o.cor_fundo ?? null, cor_texto: o.cor_texto ?? null, cor_destaque: o.cor_destaque ?? null };
      return { layout, composicao: resumoDaComposicao(layout), ilustracao: layout.imagem };
    },
  };
  const inicio = Date.now();
  let gravado: Trabalho;
  try {
    gravado = await mutarTrabalho(t.id, (x) => {
      if (estaEntregue(x)) throw new Error("O trabalho já foi entregue ou agendado. Reabra antes de mudar.");
      const alvo = x as unknown as Parameters<typeof dividirLaminaEmDuas>[0];
      const r = operacao === "dividir" ? dividirLaminaEmDuas(alvo, ordem, deps) : juntarLaminas(alvo, ordem, deps);
      return r.patch as unknown as Record<string, unknown>;
    });
  } catch (e) {
    if (e instanceof ErroEstudio) throw e;
    throw new ErroEstudio(409, operacao === "dividir" ? "nao_divide" : "nao_junta", e instanceof Error ? e.message : "Não deu para mudar as lâminas.");
  }
  await auditLog({
    correlationId: crypto.randomUUID(), toolName: "estudio_texto_da_lamina", origin: "mesa:estudio-arte",
    keyId: `mesa:estudio-arte:${ch.userId}`, scopes: ["studio:write"],
    input: { client_id: t.client_id, trabalho_id: t.id, ordem, operacao },
    success: true, statusCode: 200, durationMs: Date.now() - inicio, resultRef: t.id,
  });
  return json({ trabalho: gravado, ordem, nova: operacao === "dividir" ? ordem + 1 : null });
}

/**
 * gerar_card { trabalho_id, ordem }: uma lâmina por chamada, em um destes modos:
 * - replicar referência (pedido do dono em 25/09: "escolhi a referência e a
 *   imagem e gerou nada a ver"): a equipe escolheu 1 ou 2 referências (da
 *   lâmina ou do conjunto). O gerador recompõe a lâmina seguindo de perto o
 *   layout da referência (a 1ª dá a estrutura, a 2ª o tratamento), com as
 *   cores e fontes da marca, o texto exato e a foto do cliente (se houver)
 *   como o assunto, idêntico. A foto é recomposta, não devolvida: a versão
 *   grava modo replicar_referencia e foto_recomposta para a tela avisar
 *   "confira o rosto". Não vale no carrossel contínuo (panorama). Desde 27/09
 *   o prompt é próprio (promptDoReplicar, sem a cena do diretor), o layout vem
 *   do molde (leitura por visão da referência, guardada em
 *   <cliente>/estudio/leituras), a referência 1 é a imagem 1 (base a editar;
 *   no OpenRouter é a primeira de input_references) e a qualidade é alta;
 * - foto real: a lâmina tem imagens_ids; a foto do acervo é a base, o gerador
 *   só desenha a área do texto e a da logo, e o código devolve a foto original
 *   em todo o resto (a foto não é refeita);
 * - carrossel contínuo (panorama): a base é a fatia do fundo panorâmico já
 *   pronta (preparar_fundo; gerar_card nunca gera o trecho e devolve 409
 *   fundo_pendente sem ele). O gerador escreve o texto e desenha a logo; o
 *   código cola só o que mudou nas áreas do texto e da logo sobre a fatia
 *   intacta (sem reenquadrar: a emenda fica). A versão grava o fundo usado (fundo, fundo_geracao) para a tela
 *   mostrar "fora do fundo" quando o panorama muda depois. Só no 4:5;
 * - recorte (pedido do dono em 25/09: "tirou o fundo, escolhe a foto, ele já
 *   entra na lâmina real"): a lâmina tem uma pessoa ou um produto sem fundo
 *   (fotos_livres elemento com recortada). O código põe o recorte do lado
 *   oposto ao texto numa tela da cor da marca; o gerador edita a tela e faz o
 *   entorno (cenário, sombra de contato, texto e logo) com o miolo do recorte
 *   protegido; o código cola o recorte original de novo por cima: pessoa e
 *   produto idênticos, sem caixa e sem nada por cima deles;
 * - normal: prompt composto pela direção, com a capa como guia da série.
 *
 * Logo (dono, 26/09: "tem que puxar a logo colocada na arte, não vir fixa em
 * todo canto"; "a logo do cliente não pode ficar pequenininha, mesmo com
 * referência"): em TODOS os modos a logo é desenhada pelo gerador junto com a
 * arte, a partir da logo do kit escolhida (lâmina, conjunto ou a que contrasta
 * com o fundo), limpa do fundo falso e aparada. O tamanho mínimo vem de
 * tamanhoDaLogo (forma da logo e quadro); o lugar vem da composição (layout ou
 * referência). Onde a máscara limita o desenho (foto real fixa e contínuo), a
 * área da logo abre junto com a do texto e nunca é coberta pela devolução da
 * foto nem pela colagem na fatia. O código não cola logo em nenhum modo.
 *
 * Anexos (26/09, "muitas alucinações nas demais lâminas"): candidatos com
 * prioridade e teto por tipo (anexosDaLamina, no máximo 6 imagens com a
 * editada): fotos do cliente, referências da equipe, logo, capa, uma fonte,
 * uma arte da marca (só na capa) e o selo. A lâmina anterior saiu (a capa
 * guia a série) e a referência de técnica automática também.
 *
 * Série (dono, 25/09: "os cards têm que reconhecer como está indo e combinar,
 * sem precisar ativar o infinito"): da lâmina 2 em diante a versão atual da
 * capa vai anexada como guia do sistema visual (grid, linhas, formas,
 * tipografia, paleta, tratamento) e o prompt leva blocoDaSerie; o final fecha
 * voltando à capa. Não vale no modo replicar (lá o layout é da referência).
 * As regras aprendidas com o cliente (cérebro do cliente) entram em todos.
 */
/** Frente FS: nome do anexo no aviso quando ele não abre (a arte sai sem ele). */
const NOME_DO_ANEXO: Partial<Record<TipoDoAnexo, string>> = {
  foto_cliente: "A foto do cliente",
  elemento: "Uma foto trazida pela equipe",
  logo: "A logo",
  capa: "A capa da série",
  sequencia: "O quadro de sequência",
  fonte: "A amostra da fonte do título",
  fonte_texto: "A amostra da fonte do texto",
  identidade: "A referência da marca",
  referencia_equipe: "Uma referência de estilo",
  selo: "O selo da campanha",
};

async function gerarCard(ch: Chamador, corpo: Record<string, unknown>) {
  // 23/10 (velocidade): tempo de cada etapa antes do gerador, no log "estudio-arte: tempos da lâmina".
  const tempos = cronometro();
  const t = await trabalhoComAcesso(ch, texto(corpo.trabalho_id, 64));
  // Frente FS (29/09): cada passo que falha e muda a arte deixa um aviso aqui (vai para a versão e para a resposta).
  const avisosDaGeracao: string[] = [];
  const ordem = lerOrdem(corpo);
  garantirEditavel(t);
  // Frente R5: `let` porque o texto enxuto na geração troca a lâmina logo depois da conferência da tipografia.
  let card = cardDaDirecao(t, ordem);
  const total = totalCards(t);
  // Frente T2: lâmina 2+ pedida junto com a capa espera a capa (a âncora tipográfica da série) na fila.
  if (esperaACapa({ ordem, total, capaTemVersao: !!versaoAtual(t, 1), capaNaFila: ordem > 1 && total > 1 && !versaoAtual(t, 1) ? await capaNaFila(t) : false })) {
    throw new ErroEstudio(CAPA_PENDENTE.status, CAPA_PENDENTE.codigo, CAPA_PENDENTE.mensagem);
  }
  // Tamanho da lâmina: o formato do post (4:5 por padrão); no criativo de anúncio, o do formato do card.
  const quadro = quadroDoCard(t, card);
  const ads = ehAds(t);
  // Carrossel contínuo não existe no anúncio.
  const infinito = !ads && !!t.direcao.carrossel_infinito;
  // Frente AP (27/09): o que funcionou nas entregas deste cliente e, na capa, a variedade das capas entregues (vazios sem entrega).
  const dasEntregasP = blocosParaALamina(t, card.funcao === "capa" || ordem === 1).catch((e) => {
    registrarFalha("estudio-arte: padrões das entregas não lidos", e, { trabalho_id: t.id });
    return { bloco: "", variedade: "" };
  });
  const livre = alvoSemMarca(t);
  const [kit, fontesLidas, modeloImagem, preferencias] = await Promise.all([
    lerKit(t.client_id, t),
    lerFontes(t.client_id, t),
    carregarModelo(t.modelo_imagem_id!, "imagem"),
    // A arte livre não leva as regras aprendidas com o cliente interno (nada da marca da Aceleriq).
    livre ? Promise.resolve("") : preferenciasDaArte(t.client_id).catch((e) => {
      const motivo = registrarFalha("estudio-arte: regras do cliente não lidas", e, { trabalho_id: t.id });
      avisosDaGeracao.push(`As regras aprendidas com o cliente não foram lidas (${motivo}): a arte saiu sem elas.`);
      return "";
    }),
  ]);
  const dasEntregas = livre ? { bloco: "", variedade: "" } : await dasEntregasP;
  // 20/10: arte livre sem fonte escolhe o par da biblioteca pelo pedido (não recusa com "defina a tipografia").
  const fontes = !fontesLidas.length && livre ? await escolherFontesDoLivre(t, ch.userId) : fontesLidas;
  // Frente RO, fase 2: as regras que a equipe ensinou ao Estúdio (EVITAR primeiro). As EVITAR entram no prompt
  // com prioridade e a versão guarda quais seguiu (a tela mostra "Segui: ...", com o Esquecer da regra).
  const regrasDaGeracaoLidas = ads ? [] : await regrasDoEstudio(t);
  const regrasDaGeracao = regrasDaGeracaoLidas.slice(0, 6).map((r) => ({ id: r.id, tipo: r.tipo, texto: r.texto }));
  const blocoDoEvitarAprendido = blocoDoEvitarNaGeracao(regrasDaGeracaoLidas);
  const qualidade = (QUALIDADES.includes(t.qualidade as Qualidade) ? t.qualidade : QUALIDADE_PADRAO) as Qualidade;
  // Marca do trabalho (kit, fontes, nome): o nome vai na leitura e na descrição da logo.
  const marca = await marcaDoCliente(t.client_id, kit, fontes, t);
  // Frente T2 (dono: "não inventar"): sem fonte no kit da marca do trabalho, não gera (nem a letra da
  // referência, nem uma parecida). Com fonte, título e texto sempre do kit no prompt.
  const tipografia = tipografiaDoKit(fontes);
  if (!tipografia) throw new ErroEstudio(SEM_TIPOGRAFIA.status, SEM_TIPOGRAFIA.codigo, SEM_TIPOGRAFIA.mensagem);
  marca.fontes = tipografia.fontes;
  const marcaDaTipografia = await marcaDe(t.client_id, t).catch(nuloComLog("estudio-arte: marca da tipografia não lida", { trabalho_id: t.id }));
  const chaveDaSerie = chaveDaTipografia(t.client_id, marcaDaTipografia ? marcaDaTipografia.id : null, tipografia);
  // Frente R5 (dono: "quando gerar a arte, ele já refinar e encurtar o conteúdo, senão fica textão"): acima do
  // limite do papel, uma chamada curta ao redator (guardada por texto); o texto enxuto vai para a direção e segue.
  const textoNaGeracao = ads ? null : await textoDaLaminaNaGeracao(t, card, { total, userId: ch.userId, desligado: corpo.enxugar === false });
  if (textoNaGeracao) card = textoNaGeracao.card;
  tempos.marcar("preparo_e_texto_enxuto");

  // Foto real escolhida para a lâmina (pelo diretor ou pela equipe), do acervo
  // ou trazida pela equipe (colada ou solta) como fundo.
  const [fotoDoAcervo] = card.imagens_ids?.length ? await imagensDoAcervo(t.client_id, card.imagens_ids) : [];
  // Frente RO (29/09, dono: "ele faz exatamente aquela foto, em vez de aproveitar as características do rosto"):
  // a foto marcada "Usar o rosto" não é base nem elemento. Vira só a IDENTIDADE da pessoa (como o rosto escolhido)
  // e o gerador cria a cena nova pela direção. Sem a marca (o padrão), a foto é exata como sempre.
  const acervoComoRosto = !!fotoDoAcervo && usoDoAcervo(card) === "rosto";
  const foto = acervoComoRosto ? undefined : fotoDoAcervo;
  const livresDaLamina = card.fotos_livres ?? [];
  const livresComoRosto = livresDaLamina.filter((f) => usoDaFotoLivre(f) === "rosto" && !f.recortada);
  const livres = livresDaLamina.filter((f) => livresComoRosto.indexOf(f) < 0);
  const fotosDeIdentidade: FotoDoRosto[] = [
    ...(acervoComoRosto && fotoDoAcervo ? [{ bucket: fotoDoAcervo.storage_bucket || "mesa", caminho: fotoDoAcervo.storage_path, nome: "rosto-da-lamina" }] : []),
    ...livresComoRosto.map((f, i) => ({ bucket: "mesa", caminho: f.caminho, nome: `rosto-da-lamina-${i + 1}` })),
  ].slice(0, MAX_FOTOS_ESCOLHIDAS);
  const rostoDaFoto: RostoEscolhido | null = fotosDeIdentidade.length ? { fonte: "fotos", fotos: fotosDeIdentidade.map((f) => f.caminho) } : null;
  const fundoLivre = foto ? undefined : livres.find((f) => f.papel === "fundo");
  const elementos = livres.filter((f) => f.papel === "elemento").slice(0, 2);
  // Referências escolhidas pela equipe: com elas a lâmina replica o layout da referência (fora do contínuo).
  // 04/12/2026: só num nível escolhido (Idêntica, Próxima, Inspirada, Criativa); no Estilo (o padrão) elas só guiam o estilo.
  const refsDaEquipe = await referenciasDaEquipe(t, card);
  // 04/12/2026: a 4ª referência em diante (gravada antes do teto de 3) não entra e vira aviso, nunca corte calado.
  const aviso4a = referenciasNoTeto((card.referencias_ids?.length ? card.referencias_ids : t.direcao.referencias_ids) ?? [], MAX_REFERENCIAS).aviso;
  if (aviso4a) avisosDaGeracao.push(aviso4a);
  // 29/10/2026 (dono: "gerei a capa, mas a segunda lâmina não seguiu a continuidade"): referência marcada só na
  // CAPA, sem referência do conjunto nem desta lâmina, vale para a série como a do conjunto (caso A da série da
  // capa: guia da identidade, com o que é só da capa fora). Antes a lâmina 2 só via a imagem da capa, e o layout
  // dela (fundo liso, por exemplo) puxava a série para fora.
  if (!refsDaEquipe.length && ordem > 1 && total > 1 && !ads && !(card.referencias_ids || []).length && !(t.direcao.referencias_ids || []).length) {
    const idsDaCapa = (t.direcao.cards.find((c) => c.ordem === 1)?.referencias_ids) || [];
    if (idsDaCapa.length) refsDaEquipe.push(...(await referenciasPorId(t.client_id, idsDaCapa)).slice(0, MAX_REFERENCIAS));
  }
  // Frente E (25/09 à noite): fidelidade à referência e referência prancha (print com várias artes: vira o
  // quadro desta lâmina; a simples segue igual).
  const fidelidade = fidelidadeDaLamina(card, t.direcao);
  // 04/12/2026: Estilo (o padrão): as escolhidas saem do replicar (sem molde, prancha, série da capa nem base) e
  // vão para a lista de estilo, anexadas só como guia de atmosfera, paleta, material e linguagem.
  const estiloSo = soEstilo(fidelidade);
  const refsDeEstiloDaEquipe = estiloSo ? refsDaEquipe.splice(0, refsDaEquipe.length) : [];
  const versoesDaLamina = t.cards.filter((c) => c.ordem === ordem).length;
  const quadrosDaPrancha = refsDaEquipe.length ? await quadrosDasPranchas(t, refsDaEquipe, ordem, versoesDaLamina, avisosDaGeracao) : new Map<string, QuadroNaLamina>();
  // Prancha sem quadro para esta lâmina (perfil só com capas, da lâmina 2 em diante): sai desta lâmina, que segue a capa.
  for (let i = refsDaEquipe.length - 1; i >= 0; i--) {
    const q = quadrosDaPrancha.get(refsDaEquipe[i].id);
    if (q && !q.quadro) refsDaEquipe.splice(i, 1);
  }
  const notaDaPrancha = (r: Referencia) => {
    const q = quadrosDaPrancha.get(r.id);
    return q && q.quadro ? `. Esta imagem é o ${notaDoQuadro(q.quadro, q.leitura.tipo)} da referência escolhida` : "";
  };
  let baseFoto: Uint8Array | null = foto ? await fotoRealNaLamina(foto, quadro.largura, quadro.altura) : null;
  if (!baseFoto && fundoLivre) {
    try {
      // Reduzida pelo Storage antes do recorte: foto da Mesa Foto pode ser 4K (limite de CPU).
      baseFoto = await fotoDoBucketNaLamina("mesa", fundoLivre.caminho, quadro.largura, quadro.altura);
    } catch (e) {
      // Anti-bug AB2: foto grande demais para abrir aqui tem o seu próprio aviso (não é foto sumida).
      if (e instanceof ErroEstudio && e.status === 413) throw e;
      throw new ErroEstudio(409, "foto_sumiu", "A foto de fundo desta lâmina não foi encontrada. Escolha outra na ferramenta Fotos.");
    }
  }
  let resumoDoFundo = foto ? resumoDaFoto(foto) : fundoLivre ? texto(fundoLivre.nota || "foto real trazida pela equipe", 300) : null;
  // Carrossel contínuo: o fundo é a fatia do panorama; o gerador desenha o texto e a logo por cima.
  // gerar_card nunca gera o trecho (passava de 400 s junto com a lâmina): sem fatia, 409 e a tela prepara o fundo.
  const panorama = !baseFoto && !elementos.length && usaPanorama(t, card, modeloImagem);
  let fundoUsado: string | null = null;
  if (panorama) {
    const f = t.direcao.panorama?.fundos?.[String(ordem)];
    if (!f) {
      throw new ErroEstudio(409, "fundo_pendente", "O fundo contínuo desta lâmina ainda não foi feito. Prepare o fundo e gere de novo (a tela faz isso sozinha).");
    }
    fundoUsado = f;
    baseFoto = await baixar("mesa", f);
    resumoDoFundo = "fundo panorâmico contínuo do carrossel, já pronto: o texto entra por cima, sem mudar a cena";
  }

  // Frente R4 (26/09, dono: "na referência da capa ele puxa tudo para a segunda lâmina"): lâmina 2
  // em diante que herdaria a referência do CONJUNTO (a da capa), sem referência própria, foto,
  // elemento nem quadro de prancha, fora do contínuo e do anúncio. Com algo só da capa (título
  // gigante, selo, foto herói...), a referência sai do replicar desta lâmina e vira o guia da
  // identidade da série; sem nada só da capa, replica como hoje. A lâmina com referência própria não muda.
  const q0 = refsDaEquipe.length ? quadrosDaPrancha.get(refsDaEquipe[0].id) : undefined;
  const serieDaCapa = herdaReferenciaDaCapa({
    ordem,
    total,
    ads,
    refsDaLamina: (card.referencias_ids || []).length,
    refs: refsDaEquipe.length,
    quadroDaPrancha: !!(q0 && q0.quadro),
    panorama,
    foto: !!baseFoto,
    elementos: elementos.length,
  })
    ? await serieDaReferenciaDaCapa(t, refsDaEquipe[0], ch.userId, avisosDaGeracao)
    : null;
  if (serieDaCapa) refsDaEquipe.splice(0, refsDaEquipe.length);

  // Replicar a referência escolhida: só fora do contínuo (o panorama manda na cena).
  const replicar = refsDaEquipe.length > 0 && !panorama;
  // Foto real fixa (sem panorama, sem elementos soltos e sem referência a
  // replicar): a foto não é refeita, o gerador só escreve o texto e a logo.
  const fotoFixa = !!baseFoto && !panorama && !elementos.length && !replicar;
  // Pessoa ou produto sem fundo: posto pelo código (modo recorte), fora do replicar e sem foto de fundo.
  const recortado = !baseFoto && !panorama && !replicar ? elementos.find((e) => e.recortada) ?? null : null;
  const elementosSoltos = recortado ? elementos.filter((e) => e !== recortado) : elementos;
  // A cena já está decidida (foto fixa ou fatia do panorama): só o texto e a logo mudam.
  const cenaFixa = panorama || fotoFixa;
  // Máscara com a área da logo (foto fixa e contínuo): a logo é desenhada pelo gerador DENTRO dela.
  const mascaraComLogo = cenaFixa;

  // Modo recorte: o recorte vai do lado oposto ao texto (a zona do texto acompanha).
  type RecorteNaLamina = Awaited<ReturnType<typeof recorteNaCaixa>> & { caixa: Area };
  let recorteNaLamina: RecorteNaLamina | null = null;
  let cardDoPrompt: CardDirecao = card;
  if (recortado) {
    const layoutAtual = normalizarLayout(card.layout, card.funcao, card.ordem, total);
    const lugar = lugarDoRecorte(layoutAtual.zona_texto);
    try {
      // Anti-bug AB2: abre a cópia leve do recorte (bytesDoRecorte), nunca o arquivo cru gigante.
      const r = await recorteNaCaixa(await bytesDoRecorte(recortado.caminho), quadro.largura, quadro.altura, lugar.caixa);
      recorteNaLamina = { ...r, caixa: lugar.caixa };
    } catch (e) {
      if (e instanceof ErroEstudio && e.status === 413) throw e;
      throw new ErroEstudio(409, "recorte_sumiu", "A foto sem fundo desta lâmina não foi encontrada ou não abriu. Tire o fundo de novo na ferramenta Fotos.");
    }
    const como = recortado.nota ? texto(recortado.nota, 200) : "pessoa ou produto do cliente";
    cardDoPrompt = {
      ...card,
      layout: {
        ...layoutAtual,
        zona_texto: lugar.zona,
        imagem: `o recorte REAL (${como}) já posto na imagem 1, ${descreverArea(recorteNaLamina.posicao)}, com cenário simples em volta, na paleta da marca`,
        ponto_focal: "a pessoa ou o produto recortado, com a headline no espaço livre ao lado ou acima",
      },
    };
  }
  // Frente R5 (dono: "pra não ficar sempre fixo de um lado"): no modo normal a zona do texto roda na série, sem
  // repetir a zona nem o eixo da vizinha e respeitando o lado do assunto. Referência, foto, recorte, contínuo e anúncio: como estão.
  const posicaoDaSerie = !replicar && !ads && !baseFoto && !recorteNaLamina && !elementos.length && !panorama ? await posicaoDaLaminaNaSerie(t, cardDoPrompt) : null;
  if (posicaoDaSerie) cardDoPrompt = posicaoDaSerie.card;

  // Logo: SEMPRE desenhada pelo gerador junto com a arte (dono, 26/09), a
  // escolhida no kit ou a que contrasta com o fundo. O código não cola logo.
  const leva = levaLogo(t, ordem);
  const zonaDoTexto = normalizarLayout(cardDoPrompt.layout, card.funcao, card.ordem, total).zona_texto;
  const capaDaSerie = card.funcao === "capa" || ordem === 1;
  const logosKit = leva ? await logosDoKit(t.client_id, kit, escolhaDaLamina(t, card), avisosDaGeracao) : [];
  let valorDoFundo: number | null = null;
  if (logosKit.length > 1) {
    if (baseFoto && mascaraComLogo) {
      // Foto ou fatia: a claridade de verdade da área onde a logo vai.
      const aprox = caixaDaLogo(zonaDoTexto, capaDaSerie, quadro.formato, quadro.post, null);
      valorDoFundo = await valorMedioNaArea(baseFoto, { x0: aprox.x0 / 100, y0: aprox.y0 / 100, x1: aprox.x1 / 100, y1: aprox.y1 / 100 }).catch(nuloComLog("estudio-arte: claridade da área da logo não medida", { trabalho_id: t.id, ordem }));
    } else {
      const layoutAgora = normalizarLayout(cardDoPrompt.layout, card.funcao, card.ordem, total);
      valorDoFundo = valorDaCor(layoutAgora.cor_fundo || corDoFundoDoKit(kit));
    }
  }
  const logo = escolherLogoDoKit(logosKit, t, card, valorDoFundo);
  const comLogo = !!logo;
  const aspectoDaLogo = logo && logo.medida ? logo.medida.aspecto ?? null : null;
  // Área da logo (fração do quadro) quando a máscara limita o desenho.
  const caixaDaLogoAqui = mascaraComLogo && comLogo ? caixaDaLogoNoQuadro(zonaDoTexto, capaDaSerie, quadro, aspectoDaLogo) : null;

  // Anexos (26/09): cada tipo com teto e no máximo MAX_ANEXOS_DA_LAMINA
  // imagens por chamada, contando a imagem editada. Da lâmina 2 em diante a
  // CAPA é o guia da série (a lâmina anterior saiu: puxava pose e cena de
  // novo); referência automática só na capa e só uma.
  type Candidato = { tipo: TipoDoAnexo; rotulo: string; carregar: () => Promise<ImagemEntrada>; ref?: Referencia; fotoReplicar?: { descricao: string; papel: "fundo" | "elemento" }; obrigatorio?: boolean };
  const candidatos: Candidato[] = [];
  if (replicar && baseFoto !== null) {
    const b = baseFoto;
    candidatos.push({
      tipo: "foto_cliente",
      rotulo: "FOTO REAL do cliente: o assunto desta lâmina (pessoa ou produto idêntico)",
      carregar: async () => ({ bytes: b, mime: "image/png", nome: "foto-do-cliente.png" }),
      fotoReplicar: { descricao: resumoDoFundo || "foto real do cliente", papel: "fundo" },
    });
  }
  for (const el of replicar ? elementos : elementosSoltos) {
    const como = el.nota ? texto(el.nota, 200) : "pessoa ou objeto real";
    candidatos.push({
      tipo: "elemento",
      rotulo: replicar
        ? `${el.recortada ? "RECORTE sem fundo" : "FOTO REAL"} trazido pela equipe (${como}): entra idêntico${el.recortada ? ", integrado à cena com a mesma luz e sombra de contato, sem caixa, contorno ou halo em volta" : ""}`
        : el.recortada
        ? `RECORTE sem fundo trazido pela equipe (${como}): coloque esta pessoa ou objeto na lâmina exatamente como é, integrado à cena com a mesma luz e uma sombra de contato suave, sem caixa, moldura, contorno branco ou halo, e sem texto por cima dele`
        : `foto REAL trazida pela equipe (${como}): coloque esta pessoa ou objeto na lâmina exatamente como é, mesmo rosto, feições, cabelo, roupa e proporções, integrado à luz da cena; não redesenhe nem troque por outra pessoa`,
      // Anti-bug AB2: fora do replicar ia o arquivo cru (até 20 MB); agora o leve segue igual e o pesado vai
      // na cópia de 2048 px (em PNG no recorte, para não perder a transparência).
      carregar: () => (replicar ? imagemReduzida("mesa", el.caminho, "elemento-real") : anexoLeve("mesa", el.caminho, "elemento-real", !!el.recortada)),
      fotoReplicar: replicar ? { descricao: como, papel: "elemento" } : undefined,
    });
  }
  if (replicar) {
    refsDaEquipe.forEach((ref, i) => {
      candidatos.push({
        tipo: "referencia_equipe",
        rotulo: (rotuloDaReferenciaNaFidelidade(fidelidade, i) || (i === 0
          ? "REFERÊNCIA 1 escolhida pela equipe: o molde desta lâmina (layout, grade, escala e posição de cada bloco)"
          : `REFERÊNCIA ${i + 1} escolhida pela equipe: só o acabamento (luz, textura, tratamento de cor e elementos gráficos)`)) + notaDaPrancha(ref),
        // 04/12/2026: a referência 1 é a base pedida pela equipe (molde): entra antes das outras quando o teto do modelo aperta.
        obrigatorio: i === 0,
        carregar: async () => {
          const img = imagensDasRefs[i];
          if (!img) throw new Error("referencia_sem_arquivo");
          return img;
        },
        ref,
      });
    });
  }
  // A foto ou fatia continua sendo a base, quando houver. As referências
  // guiam o acabamento na área que o gerador pode desenhar.
  const refsDeEstilo = refsDeEstiloDaEquipe;
  const arteRapidaDaLamina = arteRapidaDa(t.direcao);
  const refsRapidasPedidas = estiloSo && arteRapidaDaLamina
    ? arteRapidaDaLamina.arquivos.filter((a) => a.papel === "referencia" && (a.imagem_id || a.caminho))
    : [];
  const refsRapidas = refsRapidasPedidas.slice(0, Math.max(0, MAX_REFERENCIAS - refsDeEstilo.length));
  if (refsRapidas.length < refsRapidasPedidas.length) {
    avisosDaGeracao.push("Algumas referências da Arte rápida ficaram de fora. O limite da lâmina é de três referências de estilo, incluindo as escolhidas no painel.");
  }
  refsDeEstilo.forEach((ref, i) => {
    candidatos.push({ tipo: "referencia_equipe", rotulo: rotuloDaReferenciaDeEstilo(i), carregar: () => imagemDaReferencia(ref), ref });
  });
  refsRapidas.forEach((arq, i) => {
    candidatos.push({
      tipo: "referencia_equipe",
      rotulo: rotuloDaReferenciaDeEstilo(refsDeEstilo.length + i),
      carregar: async () => {
        const [foto] = arq.imagem_id ? await imagensDoAcervo(t.client_id, [arq.imagem_id]) : [];
        if (foto) return await anexoLeve(foto.storage_bucket || "mesa", foto.storage_path, "referencia-de-estilo");
        if (!arq.imagem_id && arq.caminho && arq.caminho.startsWith(`${t.client_id}/`) && !arq.caminho.includes("..")) {
          return await anexoLeve("mesa", arq.caminho, "referencia-de-estilo");
        }
        throw new Error("referencia_sem_arquivo");
      },
    });
  });
  // Replicar (27/09): cada referência é aberta uma vez (anexo e molde) e o molde
  // (layout medido por visão, guardado) é lido junto com a logo, em paralelo.
  // Frente FS: a referência que não abre (arquivo sumido ou quebrado) fica no log e vira aviso; sem nenhuma, o 409 leva o motivo.
  const motivosDasRefs: string[] = [];
  const imagensDasRefs = replicar
    ? await Promise.all(refsDaEquipe.map((r, i) =>
      imagemDaReferencia(r).catch((e) => {
        if (erroQueSobe(e)) throw e;
        const motivo = registrarFalha("estudio-arte: referência da equipe não abriu", e, { trabalho_id: t.id, referencia_id: r.id });
        motivosDasRefs.push(motivo);
        avisosDaGeracao.push(`A referência ${i + 1} não abriu (${motivo}): a lâmina saiu sem ela.`);
        return null;
      })
    ))
    : [];
  // Prancha (frente E): a imagem da referência vira o quadro desta lâmina, recortado; o molde é lido e guardado por quadro.
  for (let i = 0; i < imagensDasRefs.length; i++) {
    const q = quadrosDaPrancha.get(refsDaEquipe[i].id);
    const img = imagensDasRefs[i];
    if (!q || !q.quadro || !img) continue;
    const recorte = await recortarQuadro(img, q.leitura.quadros[q.quadro.indice], `quadro-${q.quadro.indice + 1}`);
    if (recorte) {
      imagensDasRefs[i] = recorte;
      continue;
    }
    // Sem o recorte, a imagem inteira, como antes (e a legenda sem a nota do quadro). Frente FS: com aviso.
    avisosDaGeracao.push(`O quadro da prancha não pôde ser recortado: a lâmina usou a imagem inteira da referência ${i + 1}.`);
    const nota = notaDaPrancha(refsDaEquipe[i]);
    quadrosDaPrancha.delete(refsDaEquipe[i].id);
    for (const c of candidatos) if (c.ref === refsDaEquipe[i] && nota) c.rotulo = c.rotulo.split(nota).join("");
  }
  const refDoMolde = (r: Referencia): Referencia => {
    const q = quadrosDaPrancha.get(r.id);
    return q && q.quadro ? { ...r, id: `${r.id}-q${q.quadro.indice + 1}` } : r;
  };
  // Frente R (26/09): estética da referência, conteúdo da copy. Só no replicar,
  // com o interruptor ligado (padrão), com copy e sem foto do cliente na lâmina.
  // A leitura (uma vez por referência, guardada) começa já, junto com o molde;
  // o julgamento e a cena vêm depois do promptDoReplicar. Fora disso: nada muda.
  // Criativo de anúncio (Mesa Ads) fica como está: a tela de lá não tem o interruptor.
  const querAdaptar = tentaAdaptar({
    replicar: replicar && !ads && !soltaAComposicao(fidelidade),
    direcao: t.direcao,
    copy: copyDaLamina(card),
    fotosDoCliente: candidatos.filter((c) => !!c.fotoReplicar).length,
    temImagemDaReferencia: !!imagensDasRefs[0],
  });
  const refDaAdaptacao = querAdaptar ? refDoMolde(refsDaEquipe[0]) : null;
  const depsDaCopia = querAdaptar ? depsDaAdaptacao(t, imagensDasRefs[0], ch.userId) : null;
  const leituraDoConteudoP = refDaAdaptacao && depsDaCopia ? leituraDoConteudo(refDaAdaptacao.id, depsDaCopia) : Promise.resolve(null);
  // 22/10/2026: o mapa "elemento -> texto" desta lâmina (balões, caixas, selos e listas da referência): cada um com o
  // texto novo ou fora inteiro, nunca vazio nem com o texto da referência. Sem elemento: nada muda.
  // 23/10 (velocidade): o inventário e o preenchimento não dependem do molde nem da logo: rodam JUNTO com eles
  // (antes esperavam o molde, ~30 a 50 s a mais na lâmina que replica). Os avisos dele entram depois dos do molde, como antes.
  const avisosDoPreenchimento: string[] = [];
  const [[anexoLogo, moldes], doPreenchimento] = await emParalelo(
    Promise.all([
      logo ? anexoDaLogo(t, logo, marca.nomeCliente, ch.userId, avisosDaGeracao) : Promise.resolve(null),
      Promise.all(imagensDasRefs.map((img, i) => (img ? moldeDaReferencia(t, refDoMolde(refsDaEquipe[i]), img, ch.userId, avisosDaGeracao) : Promise.resolve(null)))),
    ]),
    preenchimentoNaGeracao(t, card, {
      ordem,
      total,
      ads,
      replicar,
      fidelidade,
      refId: replicar && refsDaEquipe[0] && imagensDasRefs[0] ? refDoMolde(refsDaEquipe[0]).id : null,
      refImagem: replicar ? imagensDasRefs[0] ?? null : null,
      userId: ch.userId,
      avisos: avisosDoPreenchimento,
    }),
  );
  avisosDaGeracao.push(...avisosDoPreenchimento);
  tempos.marcar("referencia_molde_e_preenchimento");
  if (replicar) console.info("estudio-arte: tempos da lâmina", { trabalho_id: t.id, ordem, ...tempos.tempos() });
  const preenchimentoDaReferencia = doPreenchimento.preenchimento;
  const blocoDoPreenchimentoAqui = blocoDoPreenchimento(preenchimentoDaReferencia);
  const cardComElementos = (c: CardDirecao): CardDirecao => (preenchimentoDaReferencia ? { ...c, texto_exato: comTextoDosElementos(c.texto_exato, preenchimentoDaReferencia) } : c);
  // Logo achatada no fundo de contraste, com o texto dela na legenda (dono, 26/09: "a logo não tem nada a ver").
  if (logo && anexoLogo) candidatos.push({ tipo: "logo", rotulo: anexoLogo.legenda, carregar: async () => anexoLogo.imagem });
  // Conteúdo de campanha: selo do tema na capa e no fechamento, e a identidade da campanha no prompt.
  const campanha = t.direcao.campanha_id ? await lerCampanha(t.client_id, t.direcao.campanha_id) : null;
  // Selo da campanha (dono, 02/10): ANEXADO ao gerador, que o desenha junto com a arte, grande e fiel (nada
  // colado por cima). Mesma regra de antes: só nas lâminas com logo (capa e fechamento).
  const caminhoDoSelo = campanha?.selo_path && leva ? campanha.selo_path : null;
  if (caminhoDoSelo) {
    candidatos.push({
      tipo: "selo",
      rotulo: `SELO DA CAMPANHA "${campanha!.nome}": desenhe integrado à arte, grande e idêntico a este anexo (mesmas letras, forma e cores)`,
      carregar: () => anexoLeve("mesa", caminhoDoSelo, "selo-da-campanha", true),
    });
  }
  const capa = ordem > 1 && total > 1 ? versaoAtual(t, 1) : null;
  // Replicando, a capa não vai anexada (27/09): o layout é o da referência e a capa puxava a cena dela de volta.
  if (capa && !replicar) {
    candidatos.push({
      tipo: "capa",
      rotulo: cenaFixa
        ? "CAPA desta série (lâmina 1), guia do sistema do texto: siga só a tipografia, as cores do texto e os elementos gráficos do texto dela; NÃO copie a cena nem a foto dela, a cena desta lâmina é a imagem 1"
        : !ads
        // Frente R4: no post, a capa guia só a identidade da série; o que é só dela (título gigante, selo, foto herói) não repete.
        ? rotuloDaCapaNaSerie(ordem === total)
        : `CAPA desta série (lâmina 1), já aprovada: é o guia do sistema visual; repita o grid, as margens, as linhas, formas e elementos gráficos (mesmo traço, espessura e cor), a tipografia, a paleta e o tratamento; a cena desta lâmina é OUTRA (a do texto): não reaproveite a foto, a pessoa, o objeto nem o cenário da capa; não copie o texto nem a composição exata dela${ordem === total ? "; o final fecha voltando a ela pela identidade" : ""}`,
      carregar: async () => ({ bytes: await baixar("mesa", capa.storage_path), mime: "image/png", nome: "card-1-capa.png" }),
    });
  }
  // Frente R4 (caso B): a capa gerada veio de uma referência com o molde guardado; a lista da série é a dela.
  const separacaoDaSerie: { refId: string; molde: MoldeDaReferencia; separacao: SeparacaoDaSerie; origem: "referencia_do_conjunto" | "capa_gerada" } | null = serieDaCapa
    ? { refId: serieDaCapa.ref.id, molde: serieDaCapa.molde, separacao: serieDaCapa.separacao, origem: "referencia_do_conjunto" }
    : capa && !replicar && !ads
    ? await separacaoDaCapaGerada(t, capa, ch.userId, avisosDaGeracao).then((s) => (s ? { ...s, origem: "capa_gerada" as const } : null))
    : null;
  // Frente E: replicando um quadro de sequência da prancha, ou em Inspirada e
  // Criativa (composição nova), a capa gerada vai junto para a série parecer uma
  // só. Em Idêntica e Próxima com referência simples nada muda (sem capa).
  const quadroDeSequencia = replicar && capa
    ? Array.from(quadrosDaPrancha.values()).find((q) => !!q.quadro && q.quadro.papel === "sequencia") ?? null
    : null;
  if (capa && replicar && (quadroDeSequencia || soltaAComposicao(fidelidade))) {
    candidatos.push({
      tipo: "capa",
      rotulo: "CAPA desta série (lâmina 1), já gerada: mantenha dela a marca aplicada (cores, fontes, tratamento); a cena desta lâmina é outra (não repita a foto, a pessoa nem o cenário dela, a não ser que o texto desta lâmina peça); o layout desta lâmina não é o da capa; não copie o texto dela",
      carregar: async () => ({ bytes: await baixar("mesa", capa.storage_path), mime: "image/png", nome: "card-1-capa.png" }),
    });
  }
  // Frente E (d): capa feita de uma prancha; nas lâminas 2..N que não replicam, o quadro de sequência dela vai como guia.
  const sequencia = capa && !replicar && !cenaFixa
    ? await sequenciaDaCapa(t, capa, ordem).catch((e) => {
      const motivo = registrarFalha("estudio-arte: sequência da capa falhou", e, { trabalho_id: t.id, ordem });
      avisosDaGeracao.push(`O quadro de sequência da prancha da capa não entrou (${motivo}): a lâmina seguiu só a capa.`);
      return null;
    })
    : null;
  if (sequencia) {
    candidatos.push({
      tipo: "sequencia",
      rotulo: `${sequencia.nota}: guia de como este carrossel continua depois da capa; siga a divisão, o ritmo e o lugar do texto e da imagem dele, com o sistema visual da capa; não copie o texto nem a marca dele`,
      carregar: async () => sequencia.imagem,
    });
  }
  // Frente T2: amostras da tipografia do kit (título e, com família diferente, texto), com papel nomeado.
  // Só da pasta do cliente ou da biblioteca; baixadas só se entrarem (arquivo sumido fica de fora).
  candidatos.push(...anexosDaTipografia(tipografia, t.client_id).map((a) => ({ tipo: a.tipo, rotulo: a.rotulo, carregar: () => baixarImagem("mesa", a.caminho, a.nome) })));
  // Sem escolha da equipe e sem foto: só a capa busca UMA arte de referência da marca (Jev); o miolo segue a capa.
  const escolhida = replicar
    ? { refs: refsDaEquipe, jev: "escolha_da_equipe" }
    : serieDaCapa
    ? { refs: [serieDaCapa.ref], jev: "serie_da_referencia_da_capa" }
    : refsDeEstilo.length || refsRapidas.length
    ? { refs: [] as Referencia[], jev: "estilo_da_equipe" }
    : baseFoto
    ? { refs: [] as Referencia[], jev: "foto_real" }
    : ordem > 1 && capa
    ? { refs: [] as Referencia[], jev: "serie_pela_capa" }
    : await escolherReferencias(t, card, kit, ch.userId);
  // Frente R4 (caso A): a referência da capa, já aberta, vai como guia da identidade (não é o layout desta lâmina).
  const imagemDaSerie = serieDaCapa ? serieDaCapa.imagem : null;
  if (!replicar) {
    for (const ref of escolhida.refs.slice(0, 1)) {
      candidatos.push({
        tipo: "identidade",
        rotulo: imagemDaSerie
          ? ROTULO_DA_REFERENCIA_NA_SERIE
          : ref.papel === "identidade"
          ? "arte já publicada da própria marca: siga a mesma identidade (cores, tipografia, tratamento de foto); não copie o layout, o texto nem as pessoas dela"
          : "referência de composição: absorva só a hierarquia e o equilíbrio; não copie o texto, as pessoas, os objetos nem a marca dela",
        carregar: imagemDaSerie ? async () => imagemDaSerie : () => imagemDaReferencia(ref),
        ref,
      });
    }
  }
  // 17/10 (dono: "não pode ser nada colado; o colado fica desproporcional e feio; tem que ser gerado junto, copiar
  // exatamente"): a logo real da marca citada, a foto da pessoa pública, o print da página e as logos dos parceiros
  // vão ANEXADOS ao gerador (como o selo da campanha), que desenha cada um fiel e integrado à cena. Nada é colado
  // depois da geração (a colagem antiga, de 02/10, só vale para as versões que já a tinham).
  const cardDaVitrine = card as CardDirecao & { vitrine_de_logos?: LogoDaVitrine[]; vitrine_tipo?: string };
  const logosDaVitrine = ads ? [] : (cardDaVitrine.vitrine_de_logos ?? [])
    .filter((l) => l && typeof l.caminho === "string" && l.caminho.indexOf(`${t.client_id}/`) === 0)
    .slice(0, 12);
  const tipoDoReal = cardDaVitrine.vitrine_tipo || "parceiros";
  const fotoReal = tipoDoReal === "pessoa_real" || tipoDoReal === "pagina_real" || tipoDoReal === "pagina_real_celular";
  const elementosReais = logosDaVitrine.slice(0, fotoReal ? 1 : 4);
  elementosReais.forEach((l, i) => {
    candidatos.push({
      tipo: "real",
      rotulo: rotuloDoElementoReal(tipoDoReal, String(l.nome || ""), i, elementosReais.length),
      carregar: () => (fotoReal ? baixarImagem("mesa", l.caminho, `real-${i + 1}`) : anexoLeve("mesa", l.caminho, `logo-real-${i + 1}`, true)),
    });
  });
  if (logosDaVitrine.length > elementosReais.length && !fotoReal) {
    avisosDaGeracao.push(`Esta lâmina tinha ${logosDaVitrine.length} logos; o gerador desenha até ${elementosReais.length} por lâmina com fidelidade. Divida as outras em mais uma lâmina.`);
  }

  // Imagem editada (foto, fatia ou tela do recorte) é a imagem 1 e empurra os anexos.
  const temBase = (!!baseFoto && !replicar) || !!recorteNaLamina;
  const deslocamento = temBase ? 1 : 0;
  // 04/12/2026: o teto efetivo da chamada é o menor entre o do estúdio e o do modelo (a base conta); sem vaga,
  // foto, elementos, logo, selo e a base pedida ficam e a referência sai, com aviso (antes o motor cortava o fim calado).
  const tetoDeAnexos = Math.min(MAX_ANEXOS_DA_LAMINA, limiteDeReferencias(modeloImagem));
  // Frente R2 (26/09): lâmina normal (sem referência, foto, recorte nem elementos) com rosto
  // escolhido, só quando a direção pede pessoa (Noul do Jev; falha = sem rosto). Sem rosto:
  // nada é lido e nada muda. A referência automática da marca cede a vaga às fotos do rosto.
  // Frente RO: a foto da lâmina no modo "Usar o rosto" vale como o rosto desta lâmina (sem perguntar ao Jev se
  // pede pessoa: a equipe pôs a pessoa). Com foto exata de fundo a cena é a da foto e o rosto não entra (aviso).
  const rostoDaFotoNaNormal = rostoDaFoto && !replicar && !baseFoto && !recorteNaLamina ? rostoDaFoto : null;
  if (rostoDaFoto && baseFoto && !panorama) {
    avisosDaGeracao.push("Esta lâmina tem uma foto exata de fundo: o rosto (Usar o rosto) não entrou, porque a cena da foto fica como está. Tire a foto de fundo ou troque ela também para Usar o rosto.");
  }
  const rostoNaNormal = rostoDaFotoNaNormal || (!replicar && !ads && !baseFoto && !recorteNaLamina && elementos.length === 0 ? lerRostoDoTrabalho(t.direcao, t.client_id) : null);
  const pedePessoa = rostoNaNormal && !rostoDaFotoNaNormal ? await direcaoPedePessoa(t, cardDoPrompt, rostoNaNormal, ch.userId, avisosDaGeracao) : null;
  const rostoDaNormal = rostoDaFotoNaNormal || (rostoNaNormal && laminaPedePessoa(pedePessoa) ? rostoNaNormal : null);
  const fotosDaNormal = rostoDaFotoNaNormal
    ? fotosDeIdentidade
    : rostoDaNormal
    ? await fotosDoRostoEscolhido(t, rostoDaNormal).catch((e) => (registrarFalha("estudio-arte: fotos do rosto não lidas", e, { trabalho_id: t.id }), [] as FotoDoRosto[]))
    : [];
  if (rostoDaNormal && !fotosDaNormal.length) {
    throw new ErroEstudio(409, "rosto_indisponivel", "O rosto escolhido não está disponível (foto apagada ou autorização vencida). Escolha outro rosto ou Nenhum.");
  }
  if (rostoDaNormal && referenciaCedeAoRosto({
    anexos: anexosDaLamina(candidatos, { base: temBase }).length + deslocamento,
    limiteDoModelo: limiteDeReferencias(modeloImagem),
    pedidas: Math.min(fotosDaNormal.length, maxFotosDoRosto(rostoDaNormal)),
  })) {
    for (let i = candidatos.length - 1; i >= 0; i--) if (candidatos[i].tipo === "identidade") candidatos.splice(i, 1);
  }
  // Frente T2: lâmina > rosto > TIPOGRAFIA. Sem vaga para o rosto depois de a referência ceder, a amostra do
  // texto e depois a do título cedem (no replicar, pelo teto de fotos do rosto escolhido).
  const rostoPrevisto = rostoDaNormal || (replicar && !candidatos.some((c) => !!c.fotoReplicar) ? rostoDaFoto || lerRostoDoTrabalho(t.direcao, t.client_id) : null);
  if (rostoPrevisto) {
    const queEntram = anexosDaLamina(candidatos, { base: temBase });
    const cedem = tipografiaQueCede({
      anexos: queEntram.length + deslocamento,
      limiteDoModelo: limiteDeReferencias(modeloImagem),
      pedidas: rostoDaNormal ? Math.min(fotosDaNormal.length, maxFotosDoRosto(rostoDaNormal)) : maxFotosDoRosto(rostoPrevisto),
      tipos: queEntram.map((c) => c.tipo),
    });
    if (cedem.length) candidatos.splice(0, candidatos.length, ...candidatos.filter((c) => cedem.indexOf(c.tipo as "fonte" | "fonte_texto") < 0));
  }
  const fotosUsadasDoRosto: { bucket: string; caminho: string }[] = [];
  const imagens: ImagemEntrada[] = [];
  const rotulos: string[] = [];
  const idsReferencias: string[] = [];
  const fotosReplicar: { indice: number; descricao: string; papel: "fundo" | "elemento" }[] = [];
  const refsNoPrompt: { indice: number; molde: MoldeDaReferencia | null; id: string }[] = [];
  let indiceDaLogo: number | null = null;
  let indiceDaCapa: number | null = null;
  let indiceDaSequencia: number | null = null;
  let indiceDoSelo: number | null = null;
  let aspectoDoSelo: number | null = null;
  // Frente T2: números das imagens das amostras da tipografia (título e texto).
  const indicesDaTipografia: { titulo: number | null; texto: number | null } = { titulo: null, texto: null };
  // Frente R4 (caso A): índice da referência da capa anexada como guia da identidade.
  let indiceDaReferenciaDaSerie: number | null = null;
  const cabemNoModelo = anexosDaLamina(candidatos, { base: temBase, max: tetoDeAnexos });
  if (replicar && fidelidade === "identica" && candidatos.some((c) =>
    (c.obrigatorio || c.tipo === "foto_cliente" || c.tipo === "elemento" || c.tipo === "logo") && !cabemNoModelo.includes(c)
  )) {
    throw new ErroEstudio(409, "modelo_sem_vaga_para_replicar", "O modelo escolhido não comporta a referência de Fazer igual e a foto ou a logo da lâmina. Escolha um modelo que aceite mais imagens.");
  }
  const refsQueNaoCouberam = candidatos.filter((c) => c.tipo === "referencia_equipe" && cabemNoModelo.indexOf(c) < 0);
  if (refsQueNaoCouberam.length) {
    avisosDaGeracao.push(`${refsQueNaoCouberam.length === 1 ? "Uma referência não coube" : `${refsQueNaoCouberam.length} referências não couberam`} nesta lâmina: o modelo recebe até ${limiteDeReferencias(modeloImagem)} imagens e a foto, a logo e a base pedida vêm antes. Tire uma referência ou gere com um modelo que aceite mais imagens.`);
  }
  if (tetoDeAnexos < MAX_ANEXOS_DA_LAMINA) candidatos.splice(0, candidatos.length, ...cabemNoModelo);
  const escolhidosDaLamina = anexosDaLamina(candidatos, { base: temBase });
  // Índices das referências de estilo anexadas (bloco próprio no prompt normal).
  const indicesDeEstilo: number[] = [];
  // Replicar (26/09, "tem que ser quase idêntico à referência"): a referência 1
  // vira a IMAGEM 1, a que o gerador EDITA; assim o layout dela fica e só trocam
  // texto, logo, cores e assunto. Os outros anexos vêm depois, na mesma numeração.
  if (replicar) {
    const i1 = escolhidosDaLamina.findIndex((c) => c.tipo === "referencia_equipe");
    if (i1 > 0) escolhidosDaLamina.unshift(escolhidosDaLamina.splice(i1, 1)[0]);
  }
  for (const c of escolhidosDaLamina) {
    try {
      imagens.push(await c.carregar());
    } catch (e) {
      // Arquivo sumido fica de fora (a referência da equipe sem arquivo é tratada abaixo). Frente FS: com log e
      // aviso, porque muda a arte (logo, capa ou referência que não entra).
      if (erroQueSobe(e)) throw e;
      const motivo = registrarFalha("estudio-arte: anexo da lâmina não abriu", e, { trabalho_id: t.id, ordem, tipo: c.tipo });
      if (c.tipo !== "referencia_equipe" || estiloSo) avisosDaGeracao.push(`${NOME_DO_ANEXO[c.tipo] ?? "Um anexo"} não abriu (${motivo}) e ficou de fora desta lâmina.`);
      continue;
    }
    rotulos.push(c.rotulo);
    const indice = imagens.length + deslocamento;
    if (c.tipo === "logo") indiceDaLogo = indice;
    if (c.tipo === "capa") indiceDaCapa = indice;
    if (c.tipo === "sequencia") indiceDaSequencia = indice;
    if (c.tipo === "selo") {
      indiceDoSelo = indice;
      const d = dimensoesDoCabecalho(imagens[imagens.length - 1].bytes);
      aspectoDoSelo = d && d.altura > 0 ? d.largura / d.altura : null;
    }
    if (c.tipo === "fonte") indicesDaTipografia.titulo = indice;
    if (c.tipo === "fonte_texto") indicesDaTipografia.texto = indice;
    if (c.tipo === "identidade" && imagemDaSerie) indiceDaReferenciaDaSerie = indice;
    if (c.ref) idsReferencias.push(c.ref.id);
    if (c.fotoReplicar) fotosReplicar.push({ indice, ...c.fotoReplicar });
    if (c.tipo === "referencia_equipe" && estiloSo) indicesDeEstilo.push(indice);
    else if (c.tipo === "referencia_equipe" && c.ref) {
      const k = refsDaEquipe.indexOf(c.ref);
      refsNoPrompt.push({ indice, molde: k >= 0 ? moldes[k] ?? null : null, id: c.ref.id });
    }
  }
  // Selo da campanha: o modelo recebe no máximo limiteDeReferencias imagens (a base conta); o selo além do
  // limite, cortado pelo teto de anexos ou que não abriu vai pelo texto da campanha, no mesmo tamanho grande.
  const seloVisto = indiceDoSelo !== null && indiceDoSelo <= limiteDeReferencias(modeloImagem) ? indiceDoSelo : null;
  const seloAqui: SeloDaCampanhaNaLamina | null = caminhoDoSelo
    ? {
      caminho: caminhoDoSelo,
      selo_id: campanha!.selo_id ?? null,
      modo: "gerador",
      indice: seloVisto,
      // Só onde a máscara limita o desenho (foto fixa e contínuo) o selo tem área reservada; senão a composição decide.
      caixa: cenaFixa ? caixaDoSelo({ zona: zonaDoTexto, serie: total > 1, largura: quadro.final.largura, altura: quadro.final.altura, aspecto: aspectoDoSelo }) : null,
      aplicado: seloVisto !== null,
    }
    : null;
  if (seloAqui && seloVisto === null && indiceDoSelo !== null) {
    avisosDaGeracao.push("O modelo escolhido não recebe tantas imagens: o selo da campanha foi composto pelo texto da campanha, sem o desenho exato. Para o selo fiel, gere com um modelo que aceite mais imagens.");
  } else if (seloAqui && indiceDoSelo === null && escolhidosDaLamina.every((c) => c.tipo !== "selo")) {
    avisosDaGeracao.push("O selo da campanha não coube entre as imagens desta lâmina: foi composto pelo texto da campanha. Tire uma referência ou foto para o selo entrar fiel.");
  }
  const blocoDoSelo = seloAqui && campanha
    ? seloNaComposicao({
      indice: seloAqui.indice,
      quadro: quadro.final,
      aspecto: aspectoDoSelo,
      caixa: seloAqui.caixa,
      texto: textoDoSelo(campanha),
      descricao: campanha.identidade?.selo?.descricao ?? null,
      campanha: campanha.nome,
    })
    : "";
  // Frente R (26/09, acréscimo do dono): rosto escolhido para a pessoa da referência.
  // Sem rosto (o padrão) nada é lido e nada entra. Com rosto: até 2 fotos depois
  // dos anexos da lâmina (antes das do estilo), no limite de imagens do modelo.
  // Frente RO: a foto da lâmina em "Usar o rosto" vale sobre o rosto do trabalho.
  const rostoDaFotoNoReplicar = replicar && fotosReplicar.length === 0 && rostoDaFoto ? rostoDaFoto : null;
  const rostoEscolhido = replicar && fotosReplicar.length === 0 ? rostoDaFotoNoReplicar || lerRostoDoTrabalho(t.direcao, t.client_id) : null;
  const indicesDoRosto: number[] = [];
  // Frente RO: o rosto desta versão veio da foto da lâmina (a conferência também olha a pose).
  const rostoVeioDaFoto = !!rostoDaFotoNoReplicar || !!rostoDaFotoNaNormal;
  const rotuloDoRosto = rostoVeioDaFoto ? ROTULO_DA_FOTO_DE_IDENTIDADE : ROTULO_DA_FOTO_DO_ROSTO;
  if (rostoEscolhido) {
    const fotosDoRosto = rostoDaFotoNoReplicar
      ? fotosDeIdentidade
      : await fotosDoRostoEscolhido(t, rostoEscolhido).catch((e) => (registrarFalha("estudio-arte: fotos do rosto não lidas", e, { trabalho_id: t.id }), [] as FotoDoRosto[]));
    if (!fotosDoRosto.length) {
      throw new ErroEstudio(409, "rosto_indisponivel", "O rosto escolhido não está disponível (foto apagada ou autorização vencida). Escolha outro rosto ou Nenhum.");
    }
    const vagas = vagasDoRosto({ usadas: imagens.length + deslocamento, limiteDoModelo: limiteDeReferencias(modeloImagem), pedidas: fotosDoRosto.length, max: maxFotosDoRosto(rostoEscolhido) });
    // Baixadas juntas; a que não abre fica de fora (a numeração segue contínua).
    const baixadas = await Promise.all(fotosDoRosto.slice(0, vagas).map((f) => imagemReduzida(f.bucket, f.caminho, f.nome).catch(nuloComLog("estudio-arte: foto do rosto não abriu", { trabalho_id: t.id, caminho: f.caminho }))));
    baixadas.forEach((img, i) => {
      if (!img) return;
      imagens.push(img);
      rotulos.push(rotuloDoRosto);
      indicesDoRosto.push(imagens.length + deslocamento);
      fotosUsadasDoRosto.push({ bucket: fotosDoRosto[i].bucket, caminho: fotosDoRosto[i].caminho });
    });
  }
  // Frente R2: na lâmina normal as fotos do rosto entram no mesmo lugar (depois dos anexos da lâmina, antes do estilo).
  if (rostoDaNormal) {
    const vagas = vagasDoRosto({ usadas: imagens.length + deslocamento, limiteDoModelo: limiteDeReferencias(modeloImagem), pedidas: fotosDaNormal.length, max: maxFotosDoRosto(rostoDaNormal) });
    const baixadas = await Promise.all(fotosDaNormal.slice(0, vagas).map((f) => imagemReduzida(f.bucket, f.caminho, f.nome).catch(nuloComLog("estudio-arte: foto do rosto não abriu", { trabalho_id: t.id, caminho: f.caminho }))));
    baixadas.forEach((img, i) => {
      if (!img) return;
      imagens.push(img);
      rotulos.push(rotuloDoRosto);
      indicesDoRosto.push(imagens.length + deslocamento);
      fotosUsadasDoRosto.push({ bucket: fotosDaNormal[i].bucket, caminho: fotosDaNormal[i].caminho });
    });
  }
  const blocoDoRostoNaNormal = rostoDaNormal && indicesDoRosto.length
    ? blocoDoRosto({ indices: indicesDoRosto, destacar: !!rostoDaNormal.destacar, pessoaNaReferencia: false, como: rostoDaNormal.como, modo: "lamina", daFoto: rostoVeioDaFoto })
    : "";
  // Frente S2 (26/09): estilo do cliente, só com o interruptor do trabalho ligado e o estilo ativo.
  // Desligado (o padrão): null sem ler o banco, e nada abaixo muda. Ligado: as referências do
  // estilo entram DEPOIS das da lâmina e o bloco curto vai no fim do texto, antes das regras de render.
  const estiloDoCliente = await estiloNaGeracao(t, {
    db: servico() as never,
    marca: () => marcaDe(t.client_id, t),
    // Anti-bug AB2: referência do estilo pesada vai na cópia de 2048 px (a leve segue igual).
    baixar: anexoLeve,
    anexosDaLamina: imagens.length + deslocamento,
  });
  const indicesDoEstilo: number[] = [];
  (estiloDoCliente ? estiloDoCliente.imagens : []).forEach((img) => {
    imagens.push(img);
    rotulos.push(ROTULO_DA_REFERENCIA_DO_ESTILO);
    indicesDoEstilo.push(imagens.length + deslocamento);
  });
  const blocoDoEstilo = estiloDoCliente ? blocoDoEstiloParaOGerador(estiloDoCliente.guia, { ordem, total, indices: indicesDoEstilo }) : "";
  // Frente T (26/09): template de design escolhido no trabalho. "Nenhum" (o padrão) devolve ""
  // sem ler o banco e sem mexer nas listas; escolhido, as âncoras entram depois das do estilo.
  const blocoDoTemplate = await templateNaLamina(t, { ordem, total, imagens, rotulos, deslocamento }, {
    db: servico() as never,
    baixar: anexoLeve,
    modelo: modeloImagem,
    panorama,
    marca: { fontes: marca.fontes, paleta: marca.paleta },
  });
  const legendas = rotulos.map((r, i) => `imagem ${i + 1 + deslocamento}: ${r}`);
  if (replicar && !refsNoPrompt.length) {
    // Frente FS: o motivo real (arquivo sumido, quebrado) vai junto.
    const motivo = motivosDasRefs[0] ?? null;
    throw new ErroEstudio(409, "referencia_sem_imagem", `A imagem da referência escolhida não foi encontrada${motivo ? ` (${motivo})` : ""}. Escolha outra referência para esta lâmina.`, motivo ? { motivo } : {});
  }
  // Pedir "a logo anexada" sem o anexo faz o gerador inventar uma: sem a imagem, a lâmina vai sem logo.
  const logoNaChamada = indiceDaLogo !== null;

  // 04/12/2026: o pedido da equipe (o que criou a peça, sem a copy, que é o texto exato) e a última ordem ao
  // diretor chegam ao gerador como instrução, nas duas rotas (normal e replicar). Só deste trabalho: a ordem de
  // outro pedido ou o ajuste de outra lâmina não entram, e uma direção refeita sem ordem apaga a anterior.
  const pedidoDaPeca = copyDoPedido(arteRapidaDaLamina?.pedido ?? t.direcao.pedido ?? "").instrucoes;
  const revisaoDoPedido = arteRapidaDaLamina ? copyDoPedido(t.direcao.pedido ?? "").instrucoes : "";
  const confirmada = pedidoConfirmadoDaLamina(card.pedido_confirmado, t.direcao.pedido_confirmado);
  const ultimaOrdem = copyDoPedido(confirmada?.texto || "").instrucoes;
  const blocoDoPedidoAqui = blocoDoPedidoParaOGerador({ pedido: pedidoDaPeca, revisao: revisaoDoPedido, ultimaOrdem, copyLiteral: !!card.texto_literal });
  // Caixa, painel, faixa ou tarja atrás do texto só quando o pedido, a última ordem ou o kit pedem (sem isso, respiro).
  const caixaPedida = pedeCaixaNoTexto(ultimaOrdem, revisaoDoPedido, pedidoDaPeca, marca.regras);

  // Direção com layout: o prompt é recomposto agora, com o kit atual da marca.
  marca.temLogo = logoNaChamada;
  const base = card.layout
    ? promptDaLamina(cardDoPrompt, marca, {
      total,
      // No panorama a cena é a fatia pronta: "continue na vizinha" e "conecte com a capa" contradiziam a base fixa.
      carrosselInfinito: infinito && !panorama,
      levaLogo: leva,
      conceito: t.direcao.conceito,
      // Replicando, este prompt não é usado (o replicar tem prompt próprio, promptDoReplicar).
      fotoReal: replicar ? null : resumoDoFundo,
      fioVisual: t.direcao.fio_visual ?? null,
      logo: logo ? logo.medida : null,
      logoDescricao: anexoLogo ? anexoLogo.descricao : null,
      areaDaLogo: caixaDaLogoAqui ? { x0: caixaDaLogoAqui.x0 * 100, y0: caixaDaLogoAqui.y0 * 100, x1: caixaDaLogoAqui.x1 * 100, y1: caixaDaLogoAqui.y1 * 100 } : null,
      // Criativo de anúncio: quadro, zona segura e regras do formato (conhecimento-ads.ts).
      anuncio: quadro.formato ? { formato: quadro.formato, tom: t.direcao.tom } : null,
      // Post orgânico em 3:4, 1:1 ou 9:16: quadro e margens do formato.
      post: quadro.post,
      caixaPedida,
    })
    : [card.prompt_imagem, quadro.formato ? direcaoCriativaParaImagem({ formato: quadro.formato, sobrio: t.direcao.tom === "sobrio", fotoFixa: !!resumoDoFundo }) : ""].filter(Boolean).join("\n\n");
  // Estilo pedido na conversa com o diretor: entra em todas as lâminas, depois da campanha.
  // Refazer: a lâmina já tem versão, então a nova precisa ser outra composição.
  const versoesAntes = t.cards.filter((c) => c.ordem === ordem).length;
  // Frente R4: o componente do miolo desta lâmina, pelo plano da série inteira (tipo do conteúdo e
  // rotação, em código e sem custo); refazendo, outro componente, sem cair no das vizinhas.
  const componenteDoMiolo = replicar || ads
    ? null
    : componenteDaLamina({ cards: t.direcao.cards, ordem, anterioresDestaLamina: t.cards.filter((c) => c.ordem === ordem).map((c) => componenteGravado(c)) });
  // Frente T2: âncora tipográfica da série (a capa ou a primeira lâmina gerada, com a mesma chave de cliente,
  // marca e fontes) e o bloco com família, peso e caixa fixos por papel, igual em todas as lâminas.
  const ancoraTipografica = ancoraDaSerie(t.cards as unknown as { ordem: number; versao: number; tipografia?: unknown }[], ordem, chaveDaSerie);
  const tituloDoMoldeDaLamina = replicar && refsNoPrompt.length && refsNoPrompt[0].molde ? refsNoPrompt[0].molde.blocos.find((b) => b.papel === "titulo") ?? null : null;
  const registroDaTipografia = registroDaLamina({
    tip: tipografia,
    chave: chaveDaSerie,
    ancora: ancoraTipografica,
    tituloDoMolde: tituloDoMoldeDaLamina,
    amostras: (indicesDaTipografia.titulo ? 1 : 0) + (indicesDaTipografia.texto ? 1 : 0),
  });
  // Destaque de caixa (dono, 26/09): de vez em quando uma palavra do título em caixa alta nas lâminas do meio.
  const headlineDaLamina = Array.isArray(card.blocos) ? card.blocos.find((b) => b.papel === "headline")?.texto ?? null : null;
  const destaqueDeCaixa = ads ? null : palavraEmCaixaAlta({ headline: headlineDaLamina, ordem, total, caixaTitulo: registroDaTipografia.caixa_titulo });
  const blocoDaTipografiaAqui = blocoDaTipografia({ registro: registroDaTipografia, indices: indicesDaTipografia, indiceDaCapa, ordem, total, destaqueDeCaixa });
  // Frente R5: os blocos desta lâmina (já enxutos) para a divisão em partes; o que a versão guarda dela.
  const blocosDaLaminaR5 = cardDoPrompt.blocos && cardDoPrompt.blocos.length ? cardDoPrompt.blocos : blocosDoTexto(cardDoPrompt.texto_exato, cardDoPrompt.funcao);
  const partesDaLamina = replicar || ads || !(total >= 3 && ordem >= 2 && ordem < total) ? null : registroDasPartes(blocosDaLaminaR5);
  // Frente AG (28/09): navegação do carrossel desenhada pelo próprio gerador ("não quero nada por cima, e sim
  // pelo gerador"): indicador de arrastar na capa e no meio, ícones do Instagram na última. Mesmo texto em todas
  // as lâminas do mesmo tipo (posição, tamanho, cor e fonte da marca). Nada em arte única, 9:16 nem anúncio.
  const navegacaoDaGeracao = navegacaoDaLamina({ ordem, total, anuncio: ads, post: quadro.post });
  const margensDaNavegacao = margensDoQuadro(quadro.formato, quadro.post);
  const corDaNavegacao = (papel: string) => (marca.paleta.find((p) => String(p.papel || "").toLowerCase().indexOf(papel) >= 0) || { hex: null }).hex || null;
  const blocoDaNavegacaoAqui = blocoDaNavegacao(navegacaoDaGeracao, {
    quadro: quadro.final,
    margemBasePct: margensDaNavegacao.base,
    margemLateralPct: margensDaNavegacao.x,
    cor: corDaNavegacao("texto") || corDaNavegacao("prim") || corDaNavegacao("destaque"),
    corSobreEscuro: corDaNavegacao("fundo"),
    fonte: marca.fontes.find((f) => f.papel === "texto")?.nome || marca.fontes.find((f) => f.papel === "titulo")?.nome || null,
  });
  const baseComCampanha = [
    base,
    // Frente R2: rosto escolhido na lâmina normal que pede pessoa (vazio sem rosto: o de hoje).
    blocoDoRostoNaNormal,
    campanha ? blocoDaCampanha(campanha) : "",
    // Frente T2: tipografia do cliente (amostras, família, peso e caixa por papel, âncora da série).
    blocoDaTipografiaAqui,
    // Selo da campanha desenhado pelo gerador junto com a arte, grande e fiel ao anexo.
    blocoDoSelo,
    elementosReais.length ? FRASE_DOS_ELEMENTOS_REAIS : "",
    // Frente RO, fase 2: o que a equipe mandou NUNCA fazer (aprendido na conversa e nos ajustes).
    blocoDoEvitarAprendido,
    blocoDoEstiloPedido(t.direcao.estilo_pedido),
    // 04/12/2026: as referências de estilo da equipe (só estilo, nunca layout) e o pedido integral, só como instrução.
    blocoDasReferenciasDeEstilo(indicesDeEstilo),
    blocoDoPedidoAqui,
    preferencias,
    // Frente AP: o que funcionou nas entregas deste cliente e, na capa, não repetir a composição das últimas capas entregues.
    dasEntregas.bloco,
    dasEntregas.variedade,
    // Frente AG: navegação do carrossel (indicador de arrastar ou ícones), pelo próprio gerador.
    blocoDaNavegacaoAqui,
    // Frente R4: no post, a série herda da capa só a identidade (o anúncio segue com o bloco de sempre).
    replicar ? "" : ads ? blocoDaSerie({ ordem, total, capa: indiceDaCapa, cenaFixa }) : blocoDaIdentidadeDaSerie({ ordem, total, capa: indiceDaCapa, cenaFixa }),
    replicar || ads || !separacaoDaSerie ? "" : blocoDaSerieDaReferencia({
      ordem,
      total,
      molde: separacaoDaSerie.molde,
      separacao: separacaoDaSerie.separacao,
      paleta: marca.paleta,
      kit: { fontes: marca.fontes, paleta: marca.paleta },
      indiceDaReferencia: indiceDaReferenciaDaSerie,
      levaLogo: leva,
      cenaFixa,
    }),
    replicar ? "" : serieComQuadroDaPrancha({ ordem, total, sequencia: indiceDaSequencia }),
    // 29/10/2026: o mundo temático aberto pela capa continua até o fim, com elementos novos.
    replicar || ads || cenaFixa ? "" : linhaDoMundoTematico({ ordem, total, tema: temaDoConteudo(t.direcao) }),
    // 29/10/2026: com a referência do conjunto como guia, o que é do assunto dela troca pelo tema.
    replicar || ads || indiceDaReferenciaDaSerie == null ? "" : blocoDaTrocaPeloTema({ tema: temaDoConteudo(t.direcao), cliente: marca.nomeCliente, temCopy: !!copyDaLamina(card) }),
    // Frente R3 e R4: lâmina de conteúdo desenhada pelo gerador (componente de lâmina). Capa, fechamento, replicar e anúncio: vazio.
    replicar || ads ? "" : blocoDoMioloDesenhado({ ordem, total, blocos: cardDoPrompt.blocos && cardDoPrompt.blocos.length ? cardDoPrompt.blocos : [{ papel: "apoio", texto: cardDoPrompt.texto_exato }], cenaFixa, componente: componenteDoMiolo, zona: zonaDoTexto }),
    // Frente R5: arranjo dividido da série (título no alto, apoio na base) e o texto em partes curtas em lugares diferentes.
    posicaoDaSerie && posicaoDaSerie.dividido ? blocoDoArranjoDividido({ ordem, total, formato: quadro.formato, post: quadro.post }) : "",
    partesDaLamina ? blocoDoTextoEmPartes({ ordem, total, blocos: blocosDaLaminaR5, componente: componenteDoMiolo ? componenteDoMiolo.componente : null, zona: zonaDoTexto, dividido: !!(posicaoDaSerie && posicaoDaSerie.dividido), cenaFixa }) : "",
    // 22/10/2026: os elementos da referência com o texto desta lâmina (o replicar leva o bloco no prompt próprio).
    replicar ? "" : blocoDoPreenchimentoAqui,
    blocoDeVariacao(versoesAntes, !!baseFoto || !!recorteNaLamina, replicar, ordem, total > 1 && ordem > 1),
    blocoDoEstilo,
    blocoDoTemplate,
  ].filter(Boolean).join("\n\n");
  const comum = {
    clientId: t.client_id,
    modeloId: t.modelo_imagem_id!,
    referencias: imagens,
    // Frente R4 (caso A): a lâmina que antes replicava a referência da capa segue na qualidade alta (mesmo custo de antes).
    qualidade: serieDaCapa ? "alta" as Qualidade : qualidade,
    referencia: { tipo: "estudio_trabalho", id: t.id },
    criadoPor: ch.userId,
    tarefa: "estudio" as const,
    agente: "gerador_imagem" as const,
  };
  const regraDaLogo: "gerar" | false = leva && logoNaChamada ? "gerar" : false;

  // O que a versão guarda da logo: gerada pelo gerador (nunca colada), qual do kit e a área aberta na máscara.
  const marcaDaLogo = {
    // Frente T2: a tipografia desta versão (âncora das próximas lâminas da série).
    tipografia: registroDaTipografia,
    // 22/10/2026: o mapa dos elementos da referência (a conferência e o ajuste leem daqui).
    ...(preenchimentoDaReferencia ? { preenchimento_da_referencia: preenchimentoDaReferencia } : {}),
    logo_gerada: leva ? logoNaChamada : null,
    logo_escolhida: logoNaChamada && logo ? logo.id : null,
    ...(caixaDaLogoAqui ? { logo_area: caixaDaLogoAqui } : {}),
    // Formato em que a versão nasceu: a entrega recusa lâmina em formato diferente do conjunto.
    formato_post: quadro.post,
    anexos: imagens.length + deslocamento,
    ...(estiloDoCliente ? { estilo_do_cliente: { versao: estiloDoCliente.versao, referencias: indicesDoEstilo.length } } : {}),
    // Frente R4: o componente do miolo (memória da série para refazer) e o que a série herdou da capa.
    ...(componenteDoMiolo ? { miolo_desenhado: { tipo: componenteDoMiolo.tipo, componente: componenteDoMiolo.componente } } : {}),
    ...(separacaoDaSerie && !replicar ? { serie_da_capa: registroDaSerie(separacaoDaSerie.separacao, separacaoDaSerie.origem, separacaoDaSerie.refId) } : {}),
    // Frente R5: o texto enxuto na geração, a posição na série e a divisão em partes.
    ...(textoNaGeracao ? { texto_na_geracao: textoNaGeracao.resumo } : {}),
    ...(posicaoDaSerie ? { posicao_na_serie: posicaoDaSerie.registro } : {}),
    ...(partesDaLamina ? { texto_em_partes: partesDaLamina } : {}),
    // O selo da campanha que foi ao gerador (o ajuste anexa o mesmo de novo; a troca de selo conta por ele).
    ...(seloAqui ? { selo_da_campanha: seloAqui } : {}),
    // 17/10: os elementos reais que foram ao gerador (nada é colado; o ajuste parte da imagem que já os tem).
    ...(elementosReais.length ? { elementos_reais: { tipo: tipoDoReal, nomes: elementosReais.map((l) => l.nome || "") } } : {}),
    // 04/12/2026: referências só de estilo (nível Estilo, sem replicar) e o pedido da equipe que foi ao gerador.
    ...(indicesDeEstilo.length ? { fidelidade_referencia: "estilo", referencias_de_estilo: indicesDeEstilo.length } : {}),
    ...(blocoDoPedidoAqui ? { pedido_no_gerador: true } : {}),
    ...(card.texto_literal ? { texto_literal: true } : {}),
  };

  // 0) Replicar a referência escolhida pela equipe (27/09): prompt PRÓPRIO, sem
  // a cena do diretor (promptDoReplicar); o layout vem do molde medido por visão
  // e a referência 1 é a imagem 1, a base editada. Qualidade alta: o molde tem
  // tipografia grande e detalhe que a média borrava. A foto é recomposta, nunca escurecida.
  if (replicar) {
    // A referência 1 (imagem 1) é o molde editado, no quadro da lâmina; o resto segue como referência.
    // Frente E: só Idêntica edita a referência; nos outros níveis ela vai como anexo (imagem 1) e o layout fica mais livre.
    const editando = refsNoPrompt[0].indice === 1 && imagens.length > 0 && fidelidade === "identica";
    let molde: Uint8Array | null = null;
    let origemDoMolde: { largura: number; altura: number } | null = null;
    if (editando) {
      origemDoMolde = dimensoesDoCabecalho(imagens[0].bytes);
      try {
        molde = await (cobrir(await decodificar(imagens[0].bytes), quadro.largura, quadro.altura)).encode(1);
      } catch (e) {
        registrarFalha("estudio-arte: referência não abriu para editar (vai como anexo)", e, { trabalho_id: t.id, ordem });
        molde = null; // imagem que não abre (grande demais, formato): volta a ser só referência
      }
    }
    // Frente R3: texto decorativo de fundo da referência (palavra gigante, marca d'água) vira um termo
    // da copy desta lâmina (Choice do Jev entre candidatos, guardado). Sem decorativo no molde: null.
    const termoDaLamina = await termoDecorativoDaLamina(
      { molde: card.texto_literal ? null : refsNoPrompt[0].molde, card, total, conceito: t.direcao.conceito, criativa: fidelidade === "criativa" },
      depsDaAdaptacao(t, null, ch.userId),
    );
    const replica = promptDoReplicar({
      card,
      marca,
      total,
      referencias: refsNoPrompt.map((r, i) => ({
        indice: r.indice,
        // Posições do molde convertidas para o quadro da lâmina (a imagem 1 é a referência recortada em cover).
        molde: r.molde ? (i === 0 ? moldeNoQuadro(r.molde, origemDoMolde, quadro) : r.molde) : null,
      })),
      editando: !!molde,
      fotos: fotosReplicar,
      logo: { leva, indice: indiceDaLogo, medida: logo ? logo.medida : null, descricao: anexoLogo ? anexoLogo.descricao : null },
      quadro: quadro.final,
      anuncio: quadro.formato ? { formato: quadro.formato, tom: t.direcao.tom } : null,
      post: quadro.post,
      termoDecorativo: termoDaLamina ? termoDaLamina.termo : null,
      fidelidade,
    });
    // 22/10/2026: com o mapa dos elementos, nenhum bloco da referência fica "sem texto nenhum": o bloco dos elementos
    // entra no prompt próprio e os textos deles no texto exato das regras finais.
    if (preenchimentoDaReferencia) {
      replica.prompt = [semLinhaDosVagos(replica.prompt, preenchimentoDaReferencia), blocoDoPreenchimentoAqui].filter(Boolean).join("\n\n");
      replica.textoExato = comTextoDosElementos(replica.textoExato, preenchimentoDaReferencia);
    }
    // Frente E: variedade com memória (só na capa, fora de Idêntica) e a continuidade da série (prancha ou composição nova).
    const variedade = fidelidade !== "identica" && capaDaSerie
      ? await variedadeDaCapa(t, fidelidade, refsNoPrompt[0].id, refsNoPrompt[0].molde, marca.paleta, fotosReplicar.length > 0)
      : null;
    const continuidade = quadroDeSequencia && quadroDeSequencia.quadro
      ? continuidadeDaPrancha({ ordem, total, capa: indiceDaCapa, quadro: quadroDeSequencia.quadro })
      : serieNaFidelidade({ fidelidade, ordem, total, capa: indiceDaCapa });
    // Frente R: um julgamento (Jev) e, se o assunto da referência não serve à copy, uma cena
    // do diretor; bloco curto logo depois do promptDoReplicar. Serve ou falha: bloco vazio (o de hoje).
    const adaptacao = querAdaptar && refDaAdaptacao && depsDaCopia && fotosReplicar.length === 0
      ? await adaptacaoDaReferencia({
        refId: refDaAdaptacao.id,
        fidelidade,
        indice: refsNoPrompt[0].indice,
        ctx: await contextoDaAdaptacao(t, card, total, marca.nomeCliente),
        molde: refsNoPrompt[0].molde,
        leitura: await leituraDoConteudoP,
        // Trava da marca (regra dura do dono): a cena só pode citar a letra e as cores do kit.
        kit: { fontes: marca.fontes, paleta: marca.paleta },
      }, depsDaCopia)
      : null;
    const blocoDoRostoAqui = indicesDoRosto.length
      ? blocoDoRosto({ indices: indicesDoRosto, destacar: !!(rostoEscolhido && rostoEscolhido.destacar), pessoaNaReferencia: !!(refsNoPrompt[0].molde && refsNoPrompt[0].molde.assunto && refsNoPrompt[0].molde.assunto.tipo === "pessoa"), como: rostoEscolhido ? rostoEscolhido.como : undefined, daFoto: rostoVeioDaFoto })
      : "";
    const prompt = [
      replica.prompt,
      adaptacao ? adaptacao.bloco : "",
      blocoDoRostoAqui,
      preferencias ? (soltaAComposicao(fidelidade) ? preferencias : `As regras abaixo, aprendidas com o cliente, valem desde que não mudem o layout da referência.\n${preferencias}`) : "",
      // 04/12/2026: o pedido integral e a última ordem também no replicar (só instrução; o layout segue o nível escolhido).
      blocoDoPedidoAqui,
      // 29/10/2026: a referência é o estilo; cada elemento do assunto dela troca pelo tema e pelo nicho. Com duas
      // ou mais, combina o melhor de cada uma (a grade continua a da primeira). Anúncio fica como está.
      ads || soltaAComposicao(fidelidade) ? "" : blocoDaTrocaPeloTema({ tema: temaDoConteudo(t.direcao), cliente: marca.nomeCliente, temCopy: !!copyDaLamina(card) }),
      ads || soltaAComposicao(fidelidade) ? "" : blocoDaCombinacao({ indices: refsNoPrompt.map((r) => r.indice) }),
      // Frente AP: padrões das entregas, sem mexer no layout da referência (sem a linha da variedade: aqui manda a referência).
      dasEntregas.bloco ? (soltaAComposicao(fidelidade) ? dasEntregas.bloco : `Os padrões abaixo, das entregas deste cliente, valem desde que não mudem o layout da referência.\n${dasEntregas.bloco}`) : "",
      variedade ? variedade.bloco : "",
      // Frente AG: a navegação do carrossel também no modo replicar (a referência não traz a nossa).
      blocoDaNavegacaoAqui,
      continuidade,
      ads ? "" : linhaDoMundoTematico({ ordem, total, tema: temaDoConteudo(t.direcao) }),
      // Frente T2: tipografia do cliente (vale sobre o desenho da letra da referência).
      blocoDaTipografiaAqui,
      ads ? "" : LINHA_DO_TRATAMENTO_DA_LETRA,
      // Também no replicar o selo é desenhado pelo gerador, integrado ao layout da referência.
      blocoDoSelo,
      elementosReais.length ? FRASE_DOS_ELEMENTOS_REAIS : "",
      soltaAComposicao(fidelidade) ? blocoDeVariacao(versoesAntes, false, false, ordem, false) : blocoDeVariacao(versoesAntes, false, true, ordem, false),
      blocoDoEstilo,
      blocoDoTemplate,
      regrasDeRender(t, { ...card, texto_exato: replica.textoExato }, legendas, regraDaLogo, true),
    ].filter(Boolean).join("\n\n");
    const qualidadeDoReplicar: Qualidade = "alta";
    const img = await chamarImagem({
      ...comum,
      qualidade: qualidadeDoReplicar,
      ...(molde ? { editar: { bytes: molde }, referencias: imagens.slice(1) } : {}),
      prompt,
      promptSe2x3: card.layout && !quadro.fixo ? formatoPara2x3(prompt) : undefined,
      tamanho: card.layout ? quadro.tamanho : TAMANHO_2X3,
      tamanhoFixo: !!card.layout && quadro.fixo,
    });
    return await gravarVersao(ch, t, card, { ...img, png: img.png, mime: "image/png" }, {
      origem: "gerar",
      avisos: avisosDaGeracao, regras: regrasDaGeracao,
      referencias: idsReferencias,
      // Frente R5: a chamada curta do redator (texto enxuto na geração) entra no custo desta versão.
      custoExtraUsd: textoNaGeracao ? textoNaGeracao.custoUsd : 0,
      extra: {
        referencias_jev: escolhida.jev,
        tamanho: img.tamanho,
        modo: "replicar_referencia",
        // Frente E: o nível de fidelidade (Idêntica é o de sempre), a variedade escolhida e o quadro da prancha.
        fidelidade_referencia: fidelidade,
        ...(variedade ? { variedade: variedade.escolha, variedade_historico: variedade.historico } : {}),
        ...(quadrosDaPrancha.size
          ? {
            prancha: Array.from(quadrosDaPrancha.entries()).filter(([, q]) => !!q.quadro).map(([id, q]) => ({
              referencia_id: id,
              tipo: q.leitura.tipo,
              quadro: q.quadro!.indice + 1,
              papel: q.quadro!.papel,
            })),
          }
          : {}),
        // Frente R: o que o julgamento decidiu (serve, adaptou, a cena) e o rosto usado (só com rosto escolhido).
        ...(adaptacao ? { adaptacao_da_copy: adaptacao.registro } : {}),
        ...(rostoEscolhido ? { rosto: { fonte: rostoEscolhido.fonte, id: rostoEscolhido.id ?? null, fotos: indicesDoRosto.length, destacar: !!rostoEscolhido.destacar, ...(rostoVeioDaFoto ? { origem: "foto_da_lamina" } : {}), ...registroDoRosto(rostoEscolhido, fotosUsadasDoRosto) } } : {}),
        // Frente R3: o termo que trocou o texto decorativo da referência (a conferência espera ele na arte).
        ...(termoDaLamina ? { termo_decorativo: termoDaLamina.termo, termo_decorativo_origem: termoDaLamina.origem } : {}),
        molde_editado: !!molde,
        // Molde medido por visão (layout da referência como especificação): quais referências tinham.
        molde_lido: refsNoPrompt.map((r) => ({ referencia_id: r.id, lido: !!r.molde })),
        qualidade_usada: qualidadeDoReplicar,
        // A foto do cliente foi recomposta pelo gerador (não é o original): a tela pede para conferir o rosto.
        foto_recomposta: fotosReplicar.length > 0,
        imagem_id: foto?.id ?? null,
        foto_livre: fundoLivre ? fundoLivre.caminho : null,
        fotos_livres: livres.length,
        ...marcaDaLogo,
        ...transparencia(prompt, legendas, { logo_texto: anexoLogo?.leitura?.texto ?? null }),
      },
    });
  }

  // 1a) Foto de fundo com pessoas ou objetos reais: edição sem máscara, a foto
  // continua o fundo e os elementos entram por cima, integrados.
  if (baseFoto && elementos.length) {
    const prompt = [
      `EDITE a imagem 1: ela é a foto REAL de fundo desta lâmina e fica como está (mesmo lugar, luz, cores e enquadramento). Componha por cima dela a pessoa ou o objeto real das fotos anexadas indicadas abaixo, sem mudar o rosto nem as feições, e depois o texto nas áreas livres${regraDaLogo ? " e a logo" : ""}.`,
      baseComCampanha,
      regrasDeRender(t, cardComElementos(card), legendas, regraDaLogo),
    ].join("\n\n");
    const img = await chamarImagem({ ...comum, prompt, editar: { bytes: baseFoto }, tamanho: quadro.tamanho, tamanhoFixo: quadro.fixo });
    return await gravarVersao(ch, t, card, { ...img, png: img.png, mime: "image/png" }, {
      origem: "gerar",
      avisos: avisosDaGeracao, regras: regrasDaGeracao,
      referencias: idsReferencias,
      // Frente R5: a chamada curta do redator (texto enxuto na geração) entra no custo desta versão.
      custoExtraUsd: textoNaGeracao ? textoNaGeracao.custoUsd : 0,
      extra: { referencias_jev: escolhida.jev, tamanho: img.tamanho, modo: "foto_composta", imagem_id: foto?.id ?? null, fotos_livres: livres.length, ...marcaDaLogo, ...transparencia(prompt, legendas, { logo_texto: anexoLogo?.leitura?.texto ?? null }) },
    });
  }

  // 1b) Foto real ou fundo contínuo como base: só o texto e a logo mudam.
  if (baseFoto) {
    // Contínuo: a máscara abre o interior (texto integrado à cena, sem caixa;
    // Para Si Ótica, 23/09), mas o que volta é a fatia INTACTA com só as letras
    // e a logo coladas por cima (colarMudancasNaBase): a fatia nunca é
    // reenquadrada e a emenda com as vizinhas fica exata.
    // Frente AG: no carrossel, a faixa da base também abre para o gerador desenhar o indicador ou os ícones
    // (sem ela, os pixels originais da foto voltavam por cima e apagavam o que ele desenhou).
    const navegacaoAqui = navegacaoDaLamina({ ordem, total, anuncio: ads, post: quadro.post });
    const margensAqui = margensDoQuadro(quadro.formato, quadro.post);
    const areasDoTexto = areasDeDesenho(card, total, false, quadro).concat(navegacaoAqui ? [areaDaNavegacao(margensAqui.base, margensAqui.x)] : []);
    const areasComLogo = areasDoTexto
      .concat(caixaDaLogoAqui ? [ampliar(caixaDaLogoAqui, 0.02)] : [])
      .concat(seloAqui && seloAqui.caixa ? [ampliar(seloAqui.caixa, 0.02)] : []);
    const areas = panorama ? [INTERIOR_DA_LAMINA] : areasComLogo;
    const prompt = [
      panorama
        ? `EDITE a imagem 1: ela é a cena desta lâmina, parte de um panorama que atravessa o carrossel, e já está pronta. Escreva só o texto${regraDaLogo ? " e a logo" : ""} por cima, nas áreas indicadas. Mantenha a mesma cena, luz, pessoas e objetos, na mesma posição e escala. Não mude nada nas faixas das bordas esquerda e direita (${Math.round(INTERIOR_DA_LAMINA.x0 * 100)}% de cada lado): elas emendam com as lâminas vizinhas.`
        : `EDITE a imagem 1 (foto real do cliente). Desenhe SÓ dentro destas áreas: ${areas.map(descreverArea).join("; ")}. Fora delas a foto fica exatamente como está.`,
      NAO_REENQUADRAR,
      caixaPedida ? "Use a caixa ou faixa pedida somente na área editável do texto. Preserve a cena e as emendas fora dela." : SEM_CAIXA_ATRAS_DO_TEXTO,
      baseComCampanha,
      regrasDeRender(t, cardComElementos(card), legendas, regraDaLogo, false, panorama),
    ].join("\n\n");
    const img = await chamarImagem({
      ...comum,
      prompt,
      editar: { bytes: baseFoto, mascara: await mascara(quadro.largura, quadro.altura, areas) },
      tamanho: quadro.tamanho,
      tamanhoFixo: quadro.fixo,
    });
    let final = img.png;
    let medida: Record<string, unknown> | null = null;
    let cenaMudada = false;
    if (panorama) {
      // Só as letras e a logo, dentro das áreas delas (com folga): o resto é a fatia intacta.
      const colado = await colarMudancasNaBase(baseFoto, img.png, areasComLogo.map((a) => ampliar(a, 0.03)));
      cenaMudada = colado.cenaMudada || !colado.png;
      // Cena mudada: fica a imagem inteira do gerador (coerente), marcada fora da emenda.
      if (colado.png) final = colado.png;
      medida = { ...colado.alinhamento, alinhou: colado.alinhou, erro: Math.round(colado.erro * 10) / 10, recorte_texto: !!colado.png, cena_mudada: cenaMudada };
    }
    // Foto real (27/10/2026, dono: "não quero que nada gere por cima; só olhar a foto e gerar com a foto, sem
    // colar nada por cima"): a arte é a imagem que o gerador fez a partir da foto, inteira. O original não é
    // mais colado de volta (a colagem com o gerador reenquadrado virava "foto sobre foto").
    return await gravarVersao(ch, t, card, { ...img, png: final, mime: "image/png" }, {
      origem: "gerar",
      avisos: avisosDaGeracao, regras: regrasDaGeracao,
      referencias: idsReferencias,
      // Frente R5: a chamada curta do redator (texto enxuto na geração) entra no custo desta versão.
      custoExtraUsd: textoNaGeracao ? textoNaGeracao.custoUsd : 0,
      extra: {
        referencias_jev: escolhida.jev,
        tamanho: img.tamanho,
        modo: panorama ? "panorama" : "foto_real",
        imagem_id: foto?.id ?? null,
        foto_livre: fundoLivre ? fundoLivre.caminho : null,
        alinhamento: medida,
        ...marcaDaLogo,
        ...transparencia(prompt, legendas, { logo_texto: anexoLogo?.leitura?.texto ?? null }),
        // Contínuo: o fundo usado e a geração dele (a tela compara com o panorama atual: "fora do fundo").
        ...(panorama ? { fundo: fundoUsado, fundo_geracao: geracaoDoPanorama(t.direcao.panorama), fora_da_emenda: cenaMudada } : {}),
      },
    });
  }

  // 2) Recorte: tela da cor da marca com o recorte no lugar, miolo protegido na
  // máscara; o gerador faz o entorno, o texto e a logo, e o código cola o recorte original de novo.
  if (recorteNaLamina && recortado) {
    const cores = hexDaPaleta(kit);
    const layoutDoRecorte = normalizarLayout(cardDoPrompt.layout, card.funcao, card.ordem, total);
    const tela = await telaDoRecorte(recorteNaLamina.recorte, recorteNaLamina.posicao, quadro.largura, quadro.altura, layoutDoRecorte.cor_fundo || cores[0] || null);
    const prompt = [
      `EDITE a imagem 1: ela já tem a pessoa ou o produto REAL recortado, no lugar certo (${descreverArea(recorteNaLamina.posicao)}). Ele fica exatamente como está: mesmo rosto, feições, corpo, roupa, cores, tamanho e posição; não redesenhe, não mova, não corte e não cubra. Crie em volta dele a lâmina inteira pela direção abaixo: o fundo ou um cenário simples na paleta da marca, luz coerente com a do recorte, uma sombra de contato suave onde ele pousa, os elementos gráficos, o texto na área indicada${regraDaLogo ? " e a logo" : ""}.`,
      "Sem caixa, moldura, borda, contorno branco, halo ou brilho em volta do recorte; nenhum texto, logo, forma ou elemento por cima dele. A cor lisa da imagem 1 é só o ponto de partida: troque pelo fundo da direção.",
      baseComCampanha,
      regrasDeRender(t, cardComElementos(cardDoPrompt), legendas, regraDaLogo),
    ].join("\n\n");
    const img = await chamarImagem({
      ...comum,
      prompt,
      editar: { bytes: tela.tela, mascara: tela.mascara },
      tamanho: quadro.tamanho,
      // A tela já está no tamanho do quadro: sem a reserva em 2:3.
      tamanhoFixo: true,
    });
    // Só o recorte volta por cima (a pessoa e o produto nunca redesenhados); a logo é a que o gerador desenhou.
    let fim: { png: Uint8Array; recorte: boolean } = { png: img.png, recorte: false };
    try {
      fim = await acabamentoDaLamina(img.png, {
        recorte: { imagem: recorteNaLamina.recorte, posicao: recorteNaLamina.posicao, larguraDaTela: quadro.largura },
        proporcaoDoQuadro: quadro.final.largura / quadro.final.altura,
      });
    } catch (e) {
      // Falhou: fica o que o gerador fez. Frente FS: com log e aviso (o recorte original não foi colado de novo).
      const motivo = registrarFalha("estudio-arte: acabamento do recorte falhou", e, { trabalho_id: t.id, ordem });
      avisosDaGeracao.push(`O acabamento não foi aplicado (${motivo}): ficou o que o gerador fez, sem colar o recorte original. Confira.`);
    }
    return await gravarVersao(ch, t, card, { ...img, png: fim.png, mime: "image/png" }, {
      origem: "gerar",
      avisos: avisosDaGeracao, regras: regrasDaGeracao,
      referencias: idsReferencias,
      // Frente R5: a chamada curta do redator (texto enxuto na geração) entra no custo desta versão.
      custoExtraUsd: textoNaGeracao ? textoNaGeracao.custoUsd : 0,
      extra: {
        referencias_jev: escolhida.jev,
        tamanho: img.tamanho,
        modo: "recorte",
        // Para o ajuste colar o mesmo recorte de novo (pessoa e produto nunca redesenhados).
        recorte: { caminho: recortado.caminho, caixa: recorteNaLamina.caixa, colado: fim.recorte },
        zona_do_texto: layoutDoRecorte.zona_texto,
        fotos_livres: livres.length,
        ...marcaDaLogo,
        ...transparencia(prompt, legendas, { logo_texto: anexoLogo?.leitura?.texto ?? null }),
      },
    });
  }

  // 3) Normal.
  const prompt = `${baseComCampanha}\n\n${regrasDeRender(t, cardComElementos(card), legendas, regraDaLogo)}`;
  const img = await chamarImagem({
    ...comum,
    prompt,
    // A reserva em 2:3 só serve ao quadro 4:5 (recorte central); 1:1, 3:4 e 9:16 saem no tamanho pedido ou falham.
    promptSe2x3: card.layout && !quadro.fixo ? formatoPara2x3(prompt) : undefined,
    tamanho: card.layout ? quadro.tamanho : TAMANHO_2X3,
    tamanhoFixo: !!card.layout && quadro.fixo,
  });

  return await gravarVersao(ch, t, card, { ...img, png: img.png, mime: "image/png" }, {
    origem: "gerar",
    avisos: avisosDaGeracao, regras: regrasDaGeracao,
    referencias: idsReferencias,
    // Frente R5: a chamada curta do redator (texto enxuto na geração) entra no custo desta versão.
    custoExtraUsd: textoNaGeracao ? textoNaGeracao.custoUsd : 0,
    extra: {
      referencias_jev: escolhida.jev,
      tamanho: img.tamanho,
      modo: "normal",
      // Frente R2: só com rosto escolhido (aplicado ou não, pela direção da lâmina).
      ...(rostoNaNormal
        ? { rosto: { fonte: rostoNaNormal.fonte, id: rostoNaNormal.id ?? null, fotos: indicesDoRosto.length, destacar: !!rostoNaNormal.destacar, aplicado: !!rostoDaNormal, pede_pessoa: pedePessoa, ...(rostoVeioDaFoto ? { origem: "foto_da_lamina" } : {}), ...registroDoRosto(rostoNaNormal, fotosUsadasDoRosto) } }
        : {}),
      ...marcaDaLogo,
      ...transparencia(prompt, legendas, { logo_texto: anexoLogo?.leitura?.texto ?? null }),
    },
  });
}

/**
 * Grava a versao nova com a conferencia pendente. A leitura do texto e o Jev
 * ficam em conferir_card, que a tela chama logo depois: assim gerar e ajustar
 * cabem no tempo da funcao.
 */
const hexDaAssinatura = (bits: boolean[]) => bits.map((b) => (b ? "1" : "0")).join("");
const bitsDaAssinatura = (v: unknown): boolean[] | null => (typeof v === "string" && /^[01]{64}$/.test(v) ? v.split("").map((c) => c === "1") : null);

/** dHash da imagem (reduzida a 9x8 em cinza). */
async function assinaturaDaImagem(bytes: Uint8Array): Promise<boolean[]> {
  const img = await decodificar(bytes);
  img.resize(9, 8);
  const tons: number[] = [];
  for (let y = 1; y <= 8; y++) for (let x = 1; x <= 9; x++) tons.push(cinza(img.getPixelAt(x, y)));
  return dHash(tons);
}

/**
 * 17/10: a lâmina nova contra a capa e a anterior (modulos/semelhanca-das-laminas.ts). A assinatura de cada versão
 * fica gravada; versão antiga sem assinatura: a capa é aberta uma vez, a anterior fica de fora. No contínuo, nada.
 */
async function semelhancaNaSerie(t: Trabalho, ordem: number, png: Uint8Array): Promise<{ assinatura: string | null; avisos: string[] }> {
  const esta = await assinaturaDaImagem(png);
  const assinatura = hexDaAssinatura(esta);
  if (ordem < 2 || t.direcao.carrossel_infinito) return { assinatura, avisos: [] };
  const capa = versaoAtual(t, 1);
  const anterior = ordem > 2 ? versaoAtual(t, ordem - 1) : null;
  const hashCapa = capa ? bitsDaAssinatura((capa as unknown as Record<string, unknown>).assinatura) ?? await assinaturaDaImagem(await baixar("mesa", capa.storage_path)) : null;
  const hashAnterior = anterior ? bitsDaAssinatura((anterior as unknown as Record<string, unknown>).assinatura) : null;
  return { assinatura, avisos: avisosDeSemelhanca({ ordem, esta, capa: hashCapa, anterior: hashAnterior ? { ordem: ordem - 1, hash: hashAnterior } : null }) };
}

async function gravarVersao(
  ch: Chamador,
  t: Trabalho,
  card: CardDirecao,
  img: { png: Uint8Array; mime: string; usoId: string; custoUsd: number; saldoUsd: number; reservaUsada?: string | null },
  meta: { origem: "gerar" | "ajuste"; instrucao?: string; referencias?: string[]; custoExtraUsd?: number; extra?: Record<string, unknown>; avisos?: string[]; regras?: { id: string; tipo: string; texto: string }[] },
) {
  // O selo da campanha já vem na arte, desenhado pelo gerador (dono, 02/10): nada é colado aqui.
  const avisosDoSelo: string[] = [];
  let pngFinal = img.png;
  // 02/10: a vitrine de logos dos parceiros entra aqui, pelo código, intacta (o gerador só deixou o painel liso).
  const vitrinePedida = meta.extra ? (meta.extra.vitrine_de_logos as VitrineNaLamina | undefined) : undefined;
  let vitrineGravada: VitrineNaLamina | null = null;
  if (vitrinePedida && vitrinePedida.area && Array.isArray(vitrinePedida.logos) && vitrinePedida.logos.length) {
    try {
      const r = await colarVitrineNaArte(pngFinal, vitrinePedida, t.client_id);
      pngFinal = r.png;
      vitrineGravada = { ...vitrinePedida, aplicado: r.coladas > 0, coladas: r.coladas };
      if (r.falharam.length) avisosDoSelo.push(`${r.falharam.length === 1 ? "Uma logo ficou" : `${r.falharam.length} logos ficaram`} de fora da grade (não abriram): ${r.falharam.slice(0, 4).join(", ")}. Envie de novo em PNG ou JPG.`);
    } catch (e) {
      const motivo = registrarFalha("estudio-arte: vitrine de logos não colada", e, { trabalho_id: t.id, ordem: card.ordem });
      avisosDoSelo.push(`As logos dos parceiros não entraram nesta lâmina (${motivo}). Gere de novo.`);
      vitrineGravada = { ...vitrinePedida, aplicado: false };
    }
  }
  // Frente FS (29/09): o que falhou no caminho e mudou a arte (logo não lida, referência que não abriu,
  // molde não medido...) fica na versão (a tela mostra na lâmina) e volta em aviso_da_acao.
  // 17/10 (dono: "repete a mesma imagem da capa"): a assinatura desta lâmina fica na versão; quase igual à capa
  // ou à anterior vira aviso, nunca nova geração. Só esta imagem é aberta (a capa e a anterior já têm a assinatura).
  const semelhanca = await semelhancaNaSerie(t, card.ordem, pngFinal).catch((e) => {
    registrarFalha("estudio-arte: assinatura da lâmina falhou", e, { trabalho_id: t.id, ordem: card.ordem });
    return { assinatura: null as string | null, avisos: [] as string[] };
  });
  const avisos = [...new Set((meta.avisos ?? []).concat(avisosDoSelo, semelhanca.avisos).filter(Boolean))].slice(0, 6);
  const proxima = Math.max(0, ...t.cards.filter((c) => c.ordem === card.ordem).map((c) => c.versao)) + 1;
  const colouPeloCodigo = !!(vitrineGravada && vitrineGravada.aplicado);
  const { caminho, versao } = await salvarNaMesa(t, card.ordem, proxima, pngFinal, colouPeloCodigo ? "image/png" : img.mime);
  const custo = arred(img.custoUsd);
  const nova: VersaoCard = {
    ordem: card.ordem,
    versao,
    storage_path: caminho,
    origem: meta.origem,
    instrucao: meta.instrucao ?? null,
    referencias: meta.referencias ?? [],
    verificacao: { pendente: true },
    custo_usd: arred(custo + num(meta.custoExtraUsd)),
    uso_ids: [img.usoId],
    criado_em: new Date().toISOString(),
    criado_por: ch.userId,
    ...(meta.extra ?? {}),
    ...(vitrineGravada ? { vitrine_de_logos: vitrineGravada } : {}),
    ...(avisos.length ? { avisos_da_geracao: avisos } : {}),
    ...(semelhanca.assinatura ? { assinatura: semelhanca.assinatura } : {}),
    // Frente RO, fase 2: as regras ensinadas que esta geração seguiu ("Segui: ...").
    ...(meta.regras && meta.regras.length ? { regras_seguidas: meta.regras } : {}),
  };
  // Acrescenta a versao (nunca substitui): o caminho no bucket ja e unico.
  const geracaoAtiva = await outraLaminaGerando(t.id, card.ordem);
  const gravado = await mutarTrabalho(t.id, (atual) => ({
    cards: [...atual.cards, nova],
    custo_usd: arred(num(atual.custo_usd) + custo),
    status: statusDepoisDeGerar(atual, [nova], geracaoAtiva),
  }));
  return json({
    trabalho_id: t.id,
    ordem: card.ordem,
    versao,
    storage_path: caminho,
    url: await urlAssinada(caminho),
    verificacao: nova.verificacao,
    proximo_passo: "conferir_card",
    custo_usd: arred(custo + num(meta.custoExtraUsd)),
    saldo_usd: img.saldoUsd,
    // Qual rota atendeu (ex.: conta direta sem crédito e a chamada foi pelo OpenRouter): a tela avisa.
    reserva_usada: img.reservaUsada ?? null,
    status: gravado.status,
    ...(avisos.length ? { avisos_da_geracao: avisos, aviso_da_acao: avisos.join(" ") } : {}),
  });
}

// ------------------------------------------------------------ ajustar card

const ESQUEMA_AJUSTE = {
  nome: "instrucao_de_edicao",
  schema: {
    type: "object",
    additionalProperties: false,
    required: ["instrucao_edicao", "texto_exato", "memoria", "entendi", "pergunta", "proposta"],
    properties: {
      instrucao_edicao: { type: "string" },
      texto_exato: { type: "string" },
      memoria: { type: "string" },
      entendi: { type: "string" },
      pergunta: { type: "string" },
      proposta: { type: "string" },
    },
  },
};

const INSTRUCOES_AJUSTE = `AJUSTE DE UMA LÂMINA

A imagem anexada é a versão atual da lâmina. A pessoa da equipe pediu um ajuste. Transforme o pedido numa instrução de edição precisa para o gerador de imagem, que vai editar ESTA imagem (não criar outra):
- instrucao_edicao: o que muda, onde fica, com que tamanho, cor (hex), peso e posição; e o que deve ficar exatamente igual (todo o resto da lâmina). Se o texto muda, escreva o texto novo entre aspas duplas, com acentos.
- texto_exato: o texto completo que deve aparecer escrito na lâmina depois do ajuste (igual ao atual se o pedido não mexe no texto).
- memoria: uma frase curta, reutilizável em outros trabalhos deste cliente, com o que o pedido ensina sobre o gosto da marca (ou vazio se for só correção pontual).
- Se vier \`areas\` (frações da lâmina, de 0 a 1), o ajuste acontece SÓ dentro delas: descreva a mudança para aquele ponto e diga que o resto fica idêntico.
- Se \`tipo\` for "fundo", troque SÓ o fundo: texto, logo, pessoas e objetos em primeiro plano ficam idênticos, na mesma posição. Com \`nova_foto_de_fundo\`, o fundo novo é essa foto real do cliente (anexada depois da lâmina).
- Com \`recorte_da_area\`, a imagem 2 é o recorte ampliado da área marcada: "isso", "esse", "aqui" e "ali" são o que está nela. Diga em instrucao_edicao exatamente o que está no recorte e o que muda.
- entendi: uma frase curta com o que você vai fazer (ex.: "tirar a linha 'ou compre agora pelo Lazada' e manter o resto").
- proposta (frente RO, 29/09): quando o pedido é VAGO ("deixa mais bonito aqui", "arruma isso", "melhore", "não gostei"), olhe a lâmina inteira e, com área, o recorte ampliado, e escreva UMA proposta concreta do que mudar: o quê, onde e como (ex.: "aumentar o título em 20% e alinhar à esquerda com a foto; tirar a sombra atrás do preço"). A equipe vê a proposta antes de gastar. Pedido claro: proposta vazia.
- Com \`imagens_anexadas\`, cada imagem depois da lâmina (e do recorte) tem o papel dito na legenda: referência de estilo, elemento para inserir, foto exata, rosto (identidade), logo ou print do erro. Use cada uma pelo papel; o print do erro só mostra o que corrigir.

PENSE COMO DIRETOR DE ARTE (17/10, dono: "o ajuste tem que responder melhor e mais inteligente")
- Entenda a INTENÇÃO por trás do pedido: o que a pessoa quer que a peça comunique (\`direcao.conceito\`, o texto das lâminas vizinhas em \`serie\` e o negócio em \`negocio\`), e escreva a edição que entrega isso, não só a tradução literal das palavras.
- Pedido de estilo ou qualidade ("mais dinâmico", "mais profissional", "menos genérico", "mais carrossel", "mais chamativo"): traduza em 2 a 4 mudanças concretas (escala, recorte, ângulo, objeto real do assunto, contraste, respiro, hierarquia) e faça; não pergunte.
- Mundo real: logo de marca de verdade (quando vier anexada como logo, idêntica), a tela real de uma ferramenta (ex.: o Gerenciador de Anúncios do Meta com os nomes reais das colunas), o tema de uma data ("pegada de Halloween": abóboras, teias, luz baixa, laranja e roxo como acento da paleta) entram com elementos reconhecíveis e certos, nunca genéricos. Nunca desenhe o rosto de uma pessoa pública real: sem foto dela anexada como foto exata, diga em entendi que a foto precisa ser enviada ou marcada a área.
- Repetição: se o pedido é para a lâmina não repetir a capa ou outra lâmina, troque a cena de verdade (outro sujeito, objeto ou tipo de imagem), mantendo a identidade da série.
- entendi: 1 a 2 frases, em português simples, com o que vai mudar e por quê (a equipe vê que você entendeu).

O PEDIDO É A FONTE DA VERDADE (frente AG, 28/09)
- Faça só o que foi pedido; o resto da lâmina fica igual.
- texto_exato é o texto que a EQUIPE quer escrito: o texto atual da lâmina (\`lamina.texto_exato\`) com só as mudanças pedidas. Nunca ponha nele as letras da logo, o nome da marca nem letras impressas no produto da foto (modelo, fabricante), mesmo que apareçam na imagem.
- Nunca acrescente preço, desconto, prazo, loja, site, marketplace, produto ou promessa que o pedido não mandou escrever com clareza.
- O pedido muitas vezes vem do ditado por voz, com palavras trocadas pelo som ("select" ou "seleo" = selo; "shop" = a loja da marca). Entenda pelo contexto da lâmina e da marca. Se mesmo assim uma palavra não fizer sentido, ou o pedido mandar escrever um nome de loja, site, marketplace ou marca que não aparece na lâmina nem na marca, NÃO chute: escreva em pergunta UMA pergunta curta (ex.: "Lazada é isso mesmo? Não vi essa loja na marca da Stop."). Pedido claro: pergunta vazia.
Escreva sem travessão.`;

/**
 * ajustar_card e o caminho único de edição: a ação da tela chama sem `auto`;
 * corrigir_card chama com `auto` (a instrução da decisão da autocorreção).
 * Com `auto`, o texto exato não muda (a correção reescreve o combinado), o
 * pedido não vai para a memória do diretor e a versão nova leva a marca
 * autocorrecao { rodada, motivos }.
 */
/** gif_card { trabalho_id, ordem, movimento? }: GIF novo com o texto e a direção da lâmina (sem a arte como base: gif-da-arte.ts). */
async function gifDaLamina(ch: Chamador, corpo: Record<string, unknown>) {
  const t = await trabalhoComAcesso(ch, texto(corpo.trabalho_id, 64));
  const ordem = lerOrdem(corpo);
  const card = cardDaDirecao(t, ordem);
  const base = versaoAtual(t, ordem);
  const movimento = texto(corpo.movimento, 300) || null;
  const kit = await lerKit(t.client_id, t);
  const img = await chamarImagem({
    clientId: t.client_id,
    modeloId: MODELO_DO_GIF,
    prompt: promptDoGif({
      texto: card.texto_exato,
      cena: card.ilustracao,
      composicao: card.composicao,
      conceito: t.direcao.conceito,
      cores: Array.isArray(kit?.paleta) ? (kit.paleta as { nome?: string; hex?: string }[]).filter((c) => c?.hex).map((c) => `${c.nome || "cor"} ${c.hex}`).join(", ") : null,
      movimento,
    }),
    referencias: [],
    qualidade: "baixa",
    tamanho: tamanhoDoGif(quadroDoCard(t, card).tamanho),
    tamanhoFixo: true,
    mesmoModelo: true,
    formatoSaida: "gif",
    referencia: { tipo: "estudio_trabalho", id: t.id },
    criadoPor: ch.userId,
    tarefa: "estudio",
    agente: "gerador_imagem",
  });
  const quadros = quadrosDoGif(img.png);
  if (!quadros) {
    await mutarTrabalho(t.id, (x) => ({ custo_usd: arred(num(x.custo_usd) + img.custoUsd) }));
    throw new ErroEstudio(502, "gif_nao_veio", "O gerador não devolveu um GIF. A arte não mudou; a chamada foi cobrada.");
  }
  const caminho = `${t.client_id}/estudio/${t.id}/card-${ordem}-gif-${crypto.randomUUID().slice(0, 8)}.gif`;
  const { error } = await servico().storage.from("mesa").upload(caminho, new Blob([new Uint8Array(img.png)], { type: "image/gif" }), { contentType: "image/gif", upsert: false });
  if (error) {
    await mutarTrabalho(t.id, (x) => ({ custo_usd: arred(num(x.custo_usd) + img.custoUsd) }));
    throw new ErroEstudio(503, "armazenamento_falhou", "O GIF foi gerado, mas não foi possível guardá-lo.");
  }
  const gif: GifDaLamina = { ordem, versao: base?.versao ?? null, storage_path: caminho, quadros, movimento, custo_usd: img.custoUsd, criado_em: new Date().toISOString() };
  const trabalho = await mutarTrabalho(t.id, (x) => ({
    direcao: { ...x.direcao, gifs: [...(x.direcao.gifs ?? []), gif].slice(-MAX_GIFS_POR_TRABALHO) },
    custo_usd: arred(num(x.custo_usd) + img.custoUsd),
  }));
  return json({ trabalho, gif, url: await urlAssinada(caminho), custo_usd: img.custoUsd, saldo_usd: img.saldoUsd });
}

async function ajustarCard(ch: Chamador, corpo: Record<string, unknown>, auto: MarcaDeAutocorrecao | null = null) {
  const t = await trabalhoComAcesso(ch, texto(corpo.trabalho_id, 64));
  // Frente FS (29/09): o que falhou no ajuste e muda a arte vai para a versão e para a resposta.
  const avisosDoAjuste: string[] = [];
  const ordem = lerOrdem(corpo);
  const tipo: "livre" | "fundo" = !auto && corpo.tipo === "fundo" ? "fundo" : "livre";
  // Ajuste pontual: só as áreas marcadas na tela mudam (máscara + devolução dos pixels originais).
  // Correção automática: só as áreas de texto e logo da lâmina (o resto volta do original).
  const areas = tipo === "fundo" ? [] : auto ? (auto.areas ?? []) : normalizarAreas(corpo.areas);
  const pedidoBruto = texto(corpo.instrucao, auto ? 4000 : 2000) || (tipo === "fundo" ? "Troque só o fundo, mantendo texto, logo e primeiro plano." : "");
  // Frente RO, fase 2: imagens anexadas no Ajustar (colar, arrastar, acervo, câmera), cada uma com o papel.
  const anexosPedidos: AnexoPedido[] = auto ? [] : normalizarAnexos(corpo.anexos, t.client_id);
  if (!pedidoBruto) throw new ErroEstudio(400, "instrucao_vazia", "Descreva o ajuste que você quer.");
  garantirEditavel(t);
  // Frente AG: "sim" (ou o mesmo pedido de novo) responde a pergunta pendente desta lâmina e retoma o pedido.
  const retomado = auto ? { pedido: pedidoBruto, confirmado: true } : pedidoConfirmado(pedidoBruto, ordem, t.direcao.duvida_do_ajuste ?? null);
  const pedido = retomado.pedido;
  const confirmado = retomado.confirmado || corpo.confirmado === true;
  const card = cardDaDirecao(t, ordem);
  const atualVersao = versaoAtual(t, ordem);
  if (!atualVersao) throw new ErroEstudio(409, "card_sem_versao", "Gere este card antes de pedir ajuste.");
  // Lâmina do carrossel contínuo (feita sobre a fatia do panorama): o fundo é o
  // panorama, então "trocar o fundo" quebraria a emenda com as vizinhas.
  const marcaDaVersao = atualVersao as VersaoCard & {
    modo?: string;
    fundo?: string | null;
    fundo_geracao?: number | null;
    fora_da_emenda?: boolean;
    /** Versões até 25/09: a logo foi colada pelo código (fica protegida no contínuo). */
    logo_no_codigo?: boolean | null;
    logo_caixa?: Area | null;
    logo_escolhida?: string | null;
    logo_area?: Area | null;
    alinhamento?: { cena_mudada?: boolean } | null;
    recorte?: { caminho: string; caixa: Area; colado?: boolean } | null;
  };
  const naEmenda = !ehAds(t) && !!t.direcao.carrossel_infinito && marcaDaVersao.modo === "panorama";
  if (naEmenda && tipo === "fundo") {
    throw new ErroEstudio(409, "fundo_no_continuo", "No carrossel contínuo o fundo é o panorama: para mudar a cena, use Refazer o fundo no Conjunto (todas as lâminas mudam juntas).");
  }
  const [atual, fotoFundo] = await Promise.all([
    baixar("mesa", atualVersao.storage_path),
    corpo.imagem_id ? imagensDoAcervo(t.client_id, [texto(corpo.imagem_id, 64)]).then((l) => l[0] ?? null) : Promise.resolve(null),
  ]);
  if (corpo.imagem_id && !fotoFundo) throw new ErroEstudio(404, "imagem_inexistente", "Esta foto não está no acervo do cliente.");

  // O ajuste é uma tradução do pedido em instrução de edição: o modelo de
  // leitura (com visão) resolve bem e custa uma fração do diretor.
  const [kit, leitor, preferencias, campanhaDoAjuste, negocioDoAjuste] = await Promise.all([
    lerKit(t.client_id, t),
    // 17/10 (dono: "responder melhor e mais inteligente"): o ajuste pedido pela equipe usa o modelo do diretor de
    // arte (a autocorreção, que só conserta texto e logo, segue no de leitura, mais barato).
    modeloDoPapel(auto ? "leitura" : "diretor_arte"),
    // A autocorreção só conserta texto e logo: as regras do cliente ficam para o ajuste pedido.
    auto ? Promise.resolve("") : preferenciasDaArte(t.client_id).catch((e) => {
      const motivo = registrarFalha("estudio-arte: regras do cliente não lidas (ajuste)", e, { trabalho_id: t.id });
      avisosDoAjuste.push(`As regras aprendidas com o cliente não foram lidas (${motivo}): o ajuste seguiu sem elas.`);
      return "";
    }),
    !auto && t.direcao.campanha_id ? lerCampanha(t.client_id, t.direcao.campanha_id).catch(nuloComLog("estudio-arte: campanha do ajuste não lida", { trabalho_id: t.id })) : Promise.resolve(null),
    // 17/10: quem é o cliente (negócio, público, oferta), curto: o ajuste entende o porquê da peça.
    auto
      ? Promise.resolve(null)
      : marcaDe(t.client_id, t)
        .then((m) => contextoCompletoParaPrompt(servico() as never, t.client_id, m, { area: "arte", partes: ["contexto", "estrategia"], teto: 1500 }))
        .then((c) => c.bloco || null, (e) => (registrarFalha("estudio-arte: contexto da marca não lido (ajuste)", e, { trabalho_id: t.id }), null)),
  ]);
  const nomeDaMarca = (await marcaDoCliente(t.client_id, kit, undefined, t).catch(nuloComLog("estudio-arte: nome da marca não lido", { trabalho_id: t.id })))?.nomeCliente || "";
  // Frente RO, fase 2: os anexos abertos e conferidos ANTES de gastar (arquivo quebrado volta com o motivo);
  // o papel em Automático vem do Jev pelo texto do pedido (Choice, confiança mínima), senão da regra.
  const imagensDosAnexos = anexosPedidos.length ? await abrirAnexos(t, anexosPedidos) : [];
  let custoDosPapeis = 0;
  let respostasDosPapeis: Record<string, RespostaDeEscolha> | null = null;
  if (anexosPedidos.some((x) => x.papel === "auto")) {
    try {
      const questions: Record<string, PerguntaJev> = {};
      anexosPedidos.forEach((x, i) => {
        if (x.papel === "auto") questions[`papel_${i + 1}`] = perguntaDoPapelDoAnexo(i, x.nome || "imagem") as PerguntaJev;
      });
      const res = await jevPerguntar({ state: { pedido, imagens: anexosPedidos.map((x, i) => ({ posicao: i + 1, nome: x.nome, papel_escolhido: x.papel === "auto" ? null : x.papel })) }, questions });
      const cobrado = await cobrarJev(res, { clientId: t.client_id, tarefa: "estudio", referencia: { tipo: "estudio_trabalho", id: t.id }, criadoPor: ch.userId }).catch(() => null);
      custoDosPapeis = cobrado?.custoUsd ?? 0;
      respostasDosPapeis = res.answers as Record<string, RespostaDeEscolha>;
    } catch (e) {
      registrarFalha("estudio-arte: jev (papel dos anexos do ajuste) falhou", e, { trabalho_id: t.id, ordem });
      avisosDoAjuste.push("O Jev não respondeu o papel das imagens anexadas: valeu a regra do pedido. Confira.");
    }
  }
  const anexosDoAjuste: AnexoDoAjuste[] = decidirPapeis(anexosPedidos, respostasDosPapeis, pedido);
  // 17/10 (dono: "se falei de uma marca, a logo realista correta"): "põe a logo da Nike" sem logo anexada busca a
  // logo oficial no Commons e anexa como logo (o gerador aplica idêntica). Até 2 marcas; falha vira aviso.
  if (!auto && !anexosDoAjuste.some((x) => x.papel === "logo") && /\blogo|\blogotipo|\bmarca d[aoe]\b|\bsimbolo d[aoe]\b|\bicone d[aoe]\b/i.test(pedido)) {
    for (const nome of mundoRealPelaRegra([pedido]).marcas.slice(0, 2)) {
      const achada = await logoRealDoCommons(t.client_id, nome, null).catch((e) => (registrarFalha("estudio-arte: logo real do ajuste não veio", e, { marca: nome }), null));
      if (!achada) {
        avisosDoAjuste.push(`A logo oficial de ${nome} não foi achada com licença: anexe a logo no ajuste se precisar.`);
        continue;
      }
      const img = await anexoLeve("mesa", achada.caminho, `logo-${slugDoSimpleIcons(nome) || "marca"}`, true).catch(nuloComLog("estudio-arte: logo real do ajuste não abriu", { marca: nome }));
      if (!img) continue;
      anexosDoAjuste.push({ caminho: achada.caminho, imagem_id: null, nome: `Logo oficial de ${nome} (Wikimedia Commons, ${achada.logo.licenca})`, papel: "logo", papel_por: "regra" });
      imagensDosAnexos.push(img);
    }
  }
  // Frente AG: com área marcada, o leitor vê de perto o que está nela (em 28/09 "apague isso" apagou a linha errada).
  const recorteDaArea = !auto && areas.length ? await recorteDasAreas(atual, areas) : null;
  // 17/10: o ajuste também segue o que o dono ensinou ao diretor e ao gerador de imagem (a correção automática não).
  const basesDoAjusteP = auto ? Promise.resolve("") : basesDoEstudio(t.client_id, [pedido, card.texto_exato || ""].join(" "), { tipo: "estudio_trabalho", id: t.id }, ch.userId);
  // Frente AG: o Jev diz, junto com o leitor, se o pedido é claro (ruído do ditado, nome fora do contexto, vago).
  const jevDoAjuste: Promise<{ resposta: { choice?: string; confidence?: number } | undefined; custo: number } | null> = !auto && !confirmado
    ? jevPerguntar({
      state: {
        pedido,
        texto_atual: card.texto_exato,
        marca: { nome: nomeDaMarca || null },
        campanha: campanhaDoAjuste ? { nome: campanhaDoAjuste.nome, oferta: briefingDaCampanha(campanhaDoAjuste).oferta || null } : null,
      },
      questions: { claro: perguntaDoAjusteClaro() as PerguntaJev },
    })
      .then(async (r) => {
        const cobrado = await cobrarJev(r, { clientId: t.client_id, tarefa: "estudio", referencia: { tipo: "estudio_trabalho", id: t.id }, criadoPor: ch.userId }).catch(() => null);
        return { resposta: r.answers.claro, custo: cobrado?.custoUsd ?? 0 };
      })
      // Frente FS: o Jev fora do ar não para o ajuste (o leitor segue), mas fica no log.
      .catch(nuloComLog("estudio-arte: jev (pedido claro) falhou", { trabalho_id: t.id, ordem }))
    : Promise.resolve(null);
  const basesDoAjuste = await basesDoAjusteP;
  const dir = await chamarTexto({
    clientId: t.client_id,
    tarefa: "estudio",
    agente: "diretor_arte",
    modeloId: leitor.id,
    raciocinio: raciocinioPara(leitor, ["low", "medium"]),
    // Regras aprendidas com o cliente entram no ajuste: o que ele já pediu não precisa ser pedido de novo.
    sistema: [INSTRUCOES_AJUSTE, PADRAO_NA_IMAGEM, preferencias].filter(Boolean).join("\n\n"),
    mensagens: [{
      papel: "usuario",
      conteudo: JSON.stringify({
        pedido,
        tipo,
        // Correção automática: o texto exato é o combinado e não muda.
        autocorrecao: auto ? { motivos: auto.motivos, texto_exato_fixo: true } : null,
        areas: areas.length ? areas : null,
        recorte_da_area: recorteDaArea ? "a imagem 2 é o recorte ampliado da área marcada" : null,
        imagens_anexadas: anexosDoAjuste.length ? anexosDoAjuste.map((x, i) => legendaParaOLeitor(x, i + (recorteDaArea ? 3 : 2))) : null,
        nova_foto_de_fundo: fotoFundo ? resumoDaFoto(fotoFundo) : null,
        lamina: { ordem, funcao: card.funcao, texto_exato: card.texto_exato, composicao: card.composicao, imagem: card.layout?.imagem ?? card.ilustracao ?? null, leva_logo: levaLogo(t, ordem) },
        // 17/10: o conjunto, para o ajuste entender a peça (conceito, identidade e o que as vizinhas mostram).
        direcao: auto ? null : { conceito: t.direcao.conceito || null, fio_visual: t.direcao.fio_visual || null },
        // 17/10: a base do diretor e do gerador de imagem (some quando não há ficha).
        base_do_agente: basesDoAjuste || undefined,
        serie: auto ? null : t.direcao.cards
          .filter((c) => c.ordem !== ordem && Math.abs(c.ordem - ordem) <= 2)
          .map((c) => ({ ordem: c.ordem, funcao: c.funcao, texto: texto(c.texto_exato, 200), imagem: texto(c.layout?.imagem ?? c.ilustracao, 200) || null })),
        negocio: negocioDoAjuste,
        verificacao_atual: atualVersao.verificacao,
        marca: { nome: nomeDaMarca || null, paleta: kit?.paleta ?? [], estilo: kit?.estilo ?? null, regras: kit?.regras ?? null },
        campanha: campanhaDoAjuste ? { nome: campanhaDoAjuste.nome, oferta: briefingDaCampanha(campanhaDoAjuste).oferta || null } : null,
      }),
      imagens: ([{ bytes: atual, mime: "image/png", nome: `card-${ordem}-v${atualVersao.versao}.png` }] as ImagemEntrada[]).concat(recorteDaArea ? [recorteDaArea] : []).concat(imagensDosAnexos),
    }],
    esquemaJson: ESQUEMA_AJUSTE,
    maxTokensSaida: auto ? 3_000 : 6_000,
    referencia: { tipo: "estudio_trabalho", id: t.id },
    criadoPor: ch.userId,
  });
  const a = (dir.json ?? {}) as { instrucao_edicao?: string; texto_exato?: string; memoria?: string; entendi?: string; pergunta?: string; proposta?: string };
  const jev = await jevDoAjuste;
  const custoDaLeitura = arred(dir.custoUsd + (jev ? jev.custo : 0) + custoDosPapeis);
  // Frente AG: na dúvida, UMA pergunta curta e nenhuma imagem gerada (só a leitura foi paga).
  const duvida = auto || confirmado ? null : duvidaDoAjuste(jev ? jev.resposta : null, { pergunta: a.pergunta, entendi: a.entendi });
  if (duvida) {
    // Frente RO, fase 2 (dono: "o de ajuste mais inteligente"): pedido vago com proposta concreta do leitor vira a
    // PROPOSTA mostrada antes de gastar ("Aplicar a proposta" ou escrever de outro jeito). A proposta fica guardada
    // como o pedido: aplicar é mandar o mesmo texto confirmado.
    const proposta = texto(a.proposta, 600);
    const vago = duvida.motivo === "vago" || !!(jev && jev.resposta && jev.resposta.choice === "vago");
    const comProposta = vago && proposta.length >= 8;
    const pergunta = comProposta ? `Proponho: ${proposta.replace(/[.\s]+$/, "")}. Aplico assim?` : duvida.pergunta;
    const guardada: DuvidaGuardada = { ordem, pedido: comProposta ? proposta : pedido, pergunta, em: new Date().toISOString() };
    await mutarTrabalho(t.id, (x) => ({ direcao: { ...x.direcao, duvida_do_ajuste: guardada }, custo_usd: arred(num(x.custo_usd) + custoDaLeitura) }));
    throw new ErroEstudio(
      409,
      comProposta ? "ajuste_proposta" : "ajuste_com_duvida",
      comProposta
        ? `${pergunta} Nenhuma imagem foi gerada: aplique a proposta ou escreva o pedido de outro jeito.`
        : `${duvida.pergunta} Para seguir assim, responda "sim" no ajuste desta lâmina; ou escreva o pedido de outro jeito. Nenhuma imagem foi gerada.`,
      { pergunta, proposta: comProposta ? proposta : null, entendi: texto(a.entendi, 300) || null, motivo: comProposta ? "vago" : duvida.motivo, custo_usd: custoDaLeitura },
    );
  }
  const instrucaoEdicao = texto(a.instrucao_edicao, 4000);
  if (!instrucaoEdicao) throw new ErroEstudio(502, "ajuste_vazio", "O diretor não devolveu a instrução de edição. Tente de novo.");
  // Frente AG: o texto combinado não ganha letras da logo, nome da marca, letras do produto nem fato inventado.
  const fiel = auto
    ? null
    : textoDoAjusteFiel(card.texto_exato, texto(a.texto_exato, 1200) || card.texto_exato, pedido, palavrasDaMarca([nomeDaMarca]), campanhaDoAjuste ? fontesConfirmadas(campanhaDoAjuste, [], "", null) : []);
  const novoTexto = auto ? card.texto_exato : (fiel && fiel.texto) || card.texto_exato;
  const cardAjustado: CardDirecao = { ...card, texto_exato: novoTexto };

  // O texto novo passa a valer na direcao, para a conferencia comparar certo. A pergunta pendente (se havia) foi respondida.
  let base = t;
  if (novoTexto !== card.texto_exato) {
    base = await mutarTrabalho(t.id, (x) => ({
      direcao: comTituloDaArte({ ...x.direcao, duvida_do_ajuste: null, cards: x.direcao.cards.map((c) => (c.ordem === ordem ? { ...c, texto_exato: novoTexto } : c)) }),
      custo_usd: arred(num(x.custo_usd) + custoDaLeitura),
    }));
  } else {
    base = await mutarTrabalho(t.id, (x) => ({
      ...(x.direcao.duvida_do_ajuste ? { direcao: { ...x.direcao, duvida_do_ajuste: null } } : {}),
      custo_usd: arred(num(x.custo_usd) + custoDaLeitura),
    }));
  }

  // Edicao DENTRO do gerador sobre a versao atual (primeira imagem). A logo
  // já está na arte (desenhada pelo gerador) e fica; a oficial vai junto na
  // capa e no final, a mesma da versão, para o gerador copiar se precisar.
  const referencias: ImagemEntrada[] = [];
  const legendas = ["imagem 1: versão atual da lâmina, que deve ser editada"];
  if (levaLogo(base, ordem)) {
    const daVersao = escolhaDaLogo(marcaDaVersao.logo_escolhida);
    const logo = escolherLogoDoKit(await logosDoKit(base.client_id, kit, escolhaDaLamina(base, card, daVersao)), base, { logo: card.logo ?? daVersao ?? undefined }, null);
    if (logo) {
      // A mesma logo achatada no fundo de contraste e com o texto dela na legenda (gerar_card).
      const nome = (await marcaDoCliente(base.client_id, kit, undefined, base).catch(nuloComLog("estudio-arte: nome da marca não lido", { trabalho_id: base.id })))?.nomeCliente || "";
      const anexo = await anexoDaLogo(base, logo, nome, ch.userId, avisosDoAjuste);
      referencias.push(anexo.imagem);
      legendas.push(`imagem ${referencias.length + 1}: ${anexo.legenda}${anexo.descricao ? ` ${anexo.descricao}` : ""}`);
    }
  }
  // O selo da campanha já está na arte (desenhado pelo gerador): o mesmo arquivo vai junto para a edição
  // manter o selo fiel, no mesmo lugar e tamanho (nada é colado por cima depois).
  const seloDoAjuste = seloDaVersao(atualVersao);
  if (seloDoAjuste) {
    try {
      referencias.push(await anexoLeve("mesa", seloDoAjuste.caminho, "selo-da-campanha", true));
      legendas.push(`imagem ${referencias.length + 1}: selo da campanha que já está na arte: mantenha como está, no mesmo lugar e tamanho, com as mesmas letras, forma e cores; se a edição mexer nele, redesenhe idêntico a este anexo; nunca o reduza nem o mova para um canto`);
    } catch (e) {
      if (erroQueSobe(e)) throw e;
      const motivo = registrarFalha("estudio-arte: selo do ajuste não abriu", e, { trabalho_id: base.id, selo: seloDoAjuste.caminho });
      avisosDoAjuste.push(`O selo da campanha não abriu (${motivo}): o ajuste seguiu sem o anexo dele.`);
    }
  }
  // Referências escolhidas pela equipe (da lâmina ou do conjunto), como no
  // gerar_card: o ajuste segue o layout delas (pedido da Mesa Ads, 25/09).
  // Fora do contínuo (lá a cena é o panorama) e fora da autocorreção (só texto).
  const idsReferencias: string[] = [];
  if (!auto && !naEmenda) {
    for (const ref of await referenciasDaEquipe(base, card)) {
      try {
        referencias.push(await imagemDaReferencia(ref));
        idsReferencias.push(ref.id);
        legendas.push(`imagem ${referencias.length + 1}: referência ESCOLHIDA PELA EQUIPE: use somente para a mudança solicitada. Preserve composição, pessoa, texto e elementos não mencionados no pedido; não copie rosto, texto ou marca desta referência`);
      } catch (e) {
        // Referência sem arquivo fica de fora do ajuste. Frente FS: com log e aviso (o ajuste não segue ela).
        if (erroQueSobe(e)) throw e;
        const motivo = registrarFalha("estudio-arte: referência do ajuste não abriu", e, { trabalho_id: base.id, referencia_id: ref.id });
        avisosDoAjuste.push(`Uma referência escolhida não abriu (${motivo}): o ajuste seguiu sem ela.`);
      }
    }
  }
  const quadro = quadroDoCard(base, card);
  if (fotoFundo) {
    referencias.push({ bytes: await fotoRealNaLamina(fotoFundo, quadro.largura, quadro.altura), mime: "image/png", nome: "novo-fundo.png" });
    legendas.push(`imagem ${referencias.length + 1}: foto real do cliente que vira o novo fundo (use como está, sem redesenhar)`);
  }
  // Frente RO, fase 2: as imagens anexadas vão ao gerador pelo papel (o print do erro fica só com o leitor).
  let comRostoAnexado = false;
  anexosDoAjuste.forEach((x, i) => {
    const legenda = legendaParaOGerador(x);
    if (!legenda || !imagensDosAnexos[i]) return;
    referencias.push(imagensDosAnexos[i]);
    legendas.push(`imagem ${referencias.length + 1}: ${legenda}`);
    if (x.papel === "rosto") comRostoAnexado = true;
  });
  // O ajuste precisa da identidade original; editar apenas uma imagem gerada acumula desvio do rosto.
  const rostoAnterior = (atualVersao as unknown as { rosto?: Record<string, unknown> }).rosto;
  let fontesDoRosto = comRostoAnexado ? [] : fotosOriginaisDoAjuste(rostoAnterior);
  if (!auto && !comRostoAnexado && !fontesDoRosto.length) {
    const livres = (card.fotos_livres || []).filter(f => usoDaFotoLivre(f) === "rosto" && !f.recortada);
    fontesDoRosto = livres.map((f, i) => ({ bucket: "mesa", caminho: f.caminho, nome: `identidade-da-lamina-${i + 1}` }));
    if (usoDoAcervo(card) === "rosto" && card.imagens_ids?.length) {
      const fotos = await imagensDoAcervo(t.client_id, card.imagens_ids);
      fontesDoRosto.unshift(...fotos.slice(0, 1).map(f => ({ bucket: f.storage_bucket || "mesa", caminho: f.storage_path, nome: "identidade-do-acervo" })));
    }
  }
  fontesDoRosto = fontesDoRosto.slice(0, 3);
  const originaisDoRosto = await Promise.all(fontesDoRosto.map(f => imagemReduzida(f.bucket, f.caminho, f.nome)));
  // Antes das referências de estilo: a identidade não pode perder a vaga para decoração.
  referencias.unshift(...originaisDoRosto);
  if (originaisDoRosto.length) {
    for (let i = 1; i < legendas.length; i++) legendas[i] = legendas[i].replace(/^imagem (\d+):/, (_, n) => `imagem ${Number(n) + originaisDoRosto.length}:`);
    legendas.splice(1, 0, ...originaisDoRosto.map((_, i) => `imagem ${i + 2}: rosto ORIGINAL da pessoa. Preserve identidade, idade, traços e proporções; a arte anterior não substitui estas fotos.`));
  }
  if (comRostoAnexado) {
    const rostosNovos = anexosDoAjuste.filter(x => x.papel === "rosto");
    const idsNovos = rostosNovos.flatMap(x => x.imagem_id ? [x.imagem_id] : []);
    const acervoNovo = idsNovos.length ? await imagensDoAcervo(t.client_id, idsNovos) : [];
    fontesDoRosto = rostosNovos.flatMap(x => {
      const f = acervoNovo.find(f => f.id === x.imagem_id);
      return f ? [{ bucket: f.storage_bucket || "mesa", caminho: f.storage_path, nome: x.nome }] : x.caminho ? [{ bucket: "mesa", caminho: x.caminho, nome: x.nome }] : [];
    }).slice(0, 3);
  }
  const temIdentidadeNoAjuste = comRostoAnexado || originaisDoRosto.length > 0;
  // A edição mantém o formato da versão editada.
  const tamanhoAtual = String((atualVersao as { tamanho?: string }).tamanho || (card.layout ? quadro.tamanho : TAMANHO_2X3));
  const dims = dimensoesPng(atual);
  const abertas = areas.map((a) => ampliar(a, 0.02));
  const comMascara = abertas.length > 0 && !!dims;
  const abertura = comMascara
    ? `Mude SÓ dentro destas áreas: ${abertas.map(descreverArea).join("; ")}. Fora delas, nenhum pixel muda.`
    : tipo === "fundo"
      ? "Troque SÓ o fundo. Texto, logo, pessoas e objetos em primeiro plano ficam idênticos, na mesma posição, tamanho e cor."
      : "Mantenha exatamente igual tudo o que a instrução não manda mudar: composição, fundo, cores, tipografia, texto e posição dos elementos.";
  const promptEdicao = [
    `EDITE a imagem 1. ${abertura}`,
    naEmenda
      ? `${NAO_REENQUADRAR} As faixas das bordas esquerda e direita (${Math.round(INTERIOR_DA_LAMINA.x0 * 100)}% de cada lado) emendam com as lâminas vizinhas: não mude nada nelas. A cena é o fundo contínuo e não muda; o texto continua na mesma área da lâmina.`
      : "",
    pedidoDiretoNoAjuste(pedido, instrucaoEdicao, auto ? "" : preferencias),
    // Frente RO, fase 2: rosto anexado no Ajustar = só a identidade (a frase do dono).
    temIdentidadeNoAjuste ? linhasDaIdentidadeDaFoto().join("\n") : "",
    // 22/10/2026: os balões e caixas da referência continuam com o texto do mapa (o ajuste não os apaga).
    regrasDeRender(base, { ...cardAjustado, texto_exato: comTextoDosElementos(cardAjustado.texto_exato, preenchimentoGravado((atualVersao as { preenchimento_da_referencia?: unknown }).preenchimento_da_referencia)) }, legendas, levaLogo(base, ordem) ? "manter" : false, false, naEmenda),
    marcaDaVersao.recorte ? "A pessoa ou o produto recortado desta lâmina fica exatamente como está, no mesmo lugar e tamanho; nada por cima dele." : "",
  ].filter(Boolean).join("\n\n");
  const gerado = await chamarImagem({
    clientId: base.client_id,
    modeloId: base.modelo_imagem_id!,
    prompt: promptEdicao,
    referencias,
    editar: { bytes: atual, mascara: comMascara ? await mascara(dims!.largura, dims!.altura, abertas) : undefined },
    qualidade: (QUALIDADES.includes(base.qualidade as Qualidade) ? base.qualidade : QUALIDADE_PADRAO) as Qualidade,
    tamanho: tamanhoAtual,
    // Criativo 1:1 ou 9:16: a edição fica no tamanho da peça (sem reserva em 2:3).
    tamanhoFixo: quadro.fixo && tamanhoAtual === quadro.tamanho,
    referencia: { tipo: "estudio_trabalho", id: base.id },
    criadoPor: ch.userId,
    tarefa: "estudio",
    agente: "gerador_imagem",
  });
  // 27/10/2026 (dono: "sem colar nada por cima"): o ajuste é a imagem que o gerador fez, inteira. A volta dos
  // pixels da versão anterior fora das áreas marcadas ficou desligada (com o gerador reenquadrando, virava mosaico).
  let img = gerado;
  // Frente RO, fase 2: "usa esta foto aqui, igual" com área marcada. 17/10 (dono: "nada colado"): a foto vai ao
  // gerador como referência para reproduzir idêntica e integrada; a colagem pelo código ficou desligada.
  if (COLAR_FOTO_EXATA_NO_AJUSTE && !naEmenda && colaAFotoExata(anexosDoAjuste, comMascara)) {
    const k = anexosDoAjuste.findIndex((x) => x.papel === "exata");
    const area = uniaoDasAreas(areas);
    if (k >= 0 && imagensDosAnexos[k] && area) {
      try {
        img = { ...img, png: await colarFotoNaArea(img.png, imagensDosAnexos[k].bytes, area), mime: "image/png" };
      } catch (e) {
        const motivo = registrarFalha("estudio-arte: foto exata do ajuste não foi colada", e, { trabalho_id: base.id, ordem });
        avisosDoAjuste.push(`A foto exata não foi colada na área (${motivo}): ficou o que o gerador fez com ela. Confira.`);
      }
    }
  }
  // Lâmina contínua: nada é reenquadrado. Só o que mudou (nas áreas marcadas
  // ou no interior) é colado sobre a versão atual, o canto da logo fica e as
  // bordas voltam exatas do fundo gravado: a emenda com as vizinhas não quebra.
  let emenda: Record<string, unknown> | null = null;
  if (naEmenda) {
    const q = quadroDoCard(base, card);
    const zona = normalizarLayout(card.layout, card.funcao, card.ordem, totalCards(base)).zona_texto;
    // Versão antiga (até 25/09) com a logo colada pelo código: a caixa gravada dela continua protegida.
    const c = marcaDaVersao.logo_caixa ?? caixaDaLogoNoQuadro(zona, card.funcao === "capa" || card.ordem === 1, q);
    const protegidas: Area[] = marcaDaVersao.logo_no_codigo ? [c] : [];
    // Bordas do fundo gravado só quando a versão atual está no enquadramento dele.
    const comBordas = !!marcaDaVersao.fundo && !marcaDaVersao.fora_da_emenda && !marcaDaVersao.alinhamento?.cena_mudada;
    // Fundo sumido (refeito): ficam as bordas da versão atual, que já eram as dele.
    const fundoGravado = comBordas ? await baixar("mesa", marcaDaVersao.fundo!).catch(nuloComLog("estudio-arte: fundo gravado do contínuo não abriu", { trabalho_id: base.id, ordem })) : null;
    // Sem área marcada, o ajuste livre muda o texto: vale a área do texto da
    // lâmina (com folga). A cena é o panorama e não muda por ajuste.
    // A área da logo gerada também abre (o ajuste pode mexer nela) e a colagem nunca a apaga.
    const areaDaLogo = !marcaDaVersao.logo_no_codigo && levaLogo(base, ordem) && marcaDaVersao.logo_area ? [marcaDaVersao.logo_area] : [];
    const areasDoAjuste = abertas.length ? abertas : areasDeDesenho(card, totalCards(base), false, q).concat(areaDaLogo).map((a) => ampliar(a, 0.03));
    const colado = await colarMudancasNaBase(atual, gerado.png, areasDoAjuste, {
      protegidas,
      bordasDe: fundoGravado,
      fracaoDasBordas: INTERIOR_DA_LAMINA.x0,
    });
    const png = colado.png;
    img = png ? { ...gerado, png, mime: "image/png" } : gerado;
    emenda = {
      modo: "panorama",
      fundo: marcaDaVersao.fundo ?? null,
      fundo_geracao: marcaDaVersao.fundo_geracao ?? null,
      // Cena mudada no ajuste: fica a imagem inteira do gerador, marcada fora da emenda.
      fora_da_emenda: !png || !!marcaDaVersao.fora_da_emenda,
      alinhamento: { ...colado.alinhamento, alinhou: colado.alinhou, erro: Math.round(colado.erro * 10) / 10, cena_mudada: colado.cenaMudada },
      bordas_do_fundo: colado.bordas,
      logo_no_codigo: marcaDaVersao.logo_no_codigo ?? null,
      ...(marcaDaVersao.logo_area ? { logo_area: marcaDaVersao.logo_area } : {}),
    };
  }

  // Fora do contínuo: o recorte da pessoa ou do produto é colado de novo,
  // idêntico, a não ser que a área marcada no ajuste passe por cima dele. A
  // logo não é colada: é a que o gerador desenhou e manteve.
  let acabamentoDoAjuste: Record<string, unknown> = {};
  const r = marcaDaVersao.recorte;
  if (!naEmenda && r && r.caminho && r.caixa) {
    const q = quadroDoCard(base, card);
    const cruza = (a: Area, b: Area) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
    let recorteDeNovo: { imagem: Awaited<ReturnType<typeof recorteNaCaixa>>["recorte"]; posicao: Area; larguraDaTela: number } | null = null;
    try {
      // Anti-bug AB2: a cópia leve do recorte (bytesDoRecorte); grande demais cai aqui e fica o que o gerador manteve.
      const pos = await recorteNaCaixa(await bytesDoRecorte(r.caminho), q.largura, q.altura, r.caixa);
      if (!abertas.some((a) => cruza(a, pos.posicao))) recorteDeNovo = { imagem: pos.recorte, posicao: pos.posicao, larguraDaTela: q.largura };
    } catch (e) {
      // Recorte sumido: fica o que o gerador manteve. Frente FS: com log e aviso (a pessoa ou o produto pode ter mudado).
      const motivo = registrarFalha("estudio-arte: recorte do ajuste não abriu", e, { trabalho_id: base.id, ordem });
      avisosDoAjuste.push(`O recorte original não abriu (${motivo}): a pessoa ou o produto ficou como o gerador manteve. Confira.`);
    }
    try {
      const fim = await acabamentoDaLamina(img.png, { recorte: recorteDeNovo, proporcaoDoQuadro: q.final.largura / q.final.altura });
      img = { ...img, png: fim.png, mime: "image/png" };
      acabamentoDoAjuste = { modo: "recorte", recorte: { ...r, colado: fim.recorte }, formato_post: q.post };
    } catch (e) {
      // Acabamento falhou: fica a edição do gerador. Frente FS: com log e aviso.
      const motivo = registrarFalha("estudio-arte: acabamento do ajuste falhou", e, { trabalho_id: base.id, ordem });
      avisosDoAjuste.push(`O acabamento não foi aplicado (${motivo}): ficou a edição do gerador, sem colar o recorte original. Confira.`);
    }
  }
  // A logo da versão ajustada é a que o gerador desenhou (a da versão anterior, mantida).
  const logoDoAjuste = levaLogo(base, ordem)
    ? { logo_escolhida: marcaDaVersao.logo_escolhida ?? null, ...(marcaDaVersao.logo_no_codigo ? {} : { logo_gerada: true }) }
    : {};

  // O que foi pedido vai para a memoria do diretor (origem ajuste). A
  // autocorreção não é gosto da marca: fica fora da memória.
  // Frente H: grava pelo cérebro do cliente (área arte, categoria ajuste): o
  // mesmo pedido de novo vira reforço, o que contradiz um antigo o aposenta.
  // O card e o pedido literal vão no motivo, para o texto repetir e reforçar.
  const aprendizado = texto(a.memoria, 400);
  // Frente RO, fase 2 (dono: "tem que aprender com cada ajuste"): o pedido ensina? Duradoura vira regra (evitar ou
  // preferência) no cérebro, com reforço; a versão leva o "Aprendi" com o Esquecer.
  const aprendido: Aprendido | null = auto ? null : await aprenderDoPedido(servico() as never, {
    clientId: base.client_id,
    mesa: "estudio",
    pedido,
    regraSugerida: aprendizado || null,
    marcaId: (await marcaDe(base.client_id, base).catch(() => null))?.id ?? null,
    userId: ch.userId,
  });
  if (!auto) await gravarNoCerebro(servico(), {
    client_id: base.client_id,
    area: "arte",
    categoria: "ajuste",
    texto: aprendizado || `Ajuste pedido (${card.funcao}): ${texto(pedido, 500)}`,
    motivo: `pedido no card ${ordem}: ${texto(pedido, 300)}`,
    fonte: "estudio",
    criado_por: ch.userId,
    referencia_id: base.id,
  });

  return await gravarVersao(ch, base, cardAjustado, img, {
    origem: "ajuste",
    avisos: avisosDoAjuste,
    instrucao: auto ? (auto.conversa ? auto.motivos.join("; ") : `Correção automática ${auto.rodada}: ${auto.motivos.join("; ")}`) : pedido,
    custoExtraUsd: custoDaLeitura,
    referencias: idsReferencias,
    extra: {
      ...logoDoAjuste,
      ...(emenda ?? {}),
      ...acabamentoDoAjuste,
      ...(fontesDoRosto.length ? { rosto: { ...rostoAnterior, aplicado: true, fotos_usadas: fontesDoRosto.map(({ bucket, caminho }) => ({ bucket, caminho })), fotos: fontesDoRosto.length } } : {}),
      ...(auto ? { autocorrecao: auto } : {}),
      instrucao_edicao: instrucaoEdicao,
      // Frente AG: o que o leitor entendeu e o que saiu do texto combinado (letras da logo, do produto, fato novo).
      ...(a.entendi ? { entendi: texto(a.entendi, 300) } : {}),
      ...(fiel && fiel.removidas.length ? { texto_removido: fiel.removidas } : {}),
      versao_editada: atualVersao.versao,
      // 22/10/2026: o mapa dos elementos da referência segue para a próxima conferência.
      ...((atualVersao as { preenchimento_da_referencia?: unknown }).preenchimento_da_referencia ? { preenchimento_da_referencia: (atualVersao as { preenchimento_da_referencia?: unknown }).preenchimento_da_referencia } : {}),
      // O selo da versão editada segue na arte (anexado de novo à edição; nada colado por cima).
      ...(seloDoAjuste ? { selo_da_campanha: { ...seloDoAjuste, modo: "gerador", indice: null, caixa: null, aplicado: true } } : {}),
      // 02/10: a versão editada tinha a vitrine de logos colada pelo código: cola de novo as mesmas logos, na mesma grade.
      ...(vitrineDaVersao(atualVersao) ? { vitrine_de_logos: vitrineDaVersao(atualVersao) } : {}),
      // Frente RO, fase 2: o que o ajuste aprendeu (Aprendi, com Esquecer) e as imagens anexadas com o papel.
      ...(aprendido ? { aprendido } : {}),
      ...(anexosDoAjuste.length ? { anexos_do_ajuste: anexosDoAjuste.map((x) => ({ nome: x.nome, papel: x.papel, papel_por: x.papel_por })) } : {}),
      // Frente RO (29/09): o ajuste mantém o formato da versão editada (sem ele, a entrega do 3:4 parava).
      formato_post: formatoDaVersao(atualVersao as VersaoCard & { formato_post?: string | null; tamanho?: string | null }),
      uso_diretor: dir.usoId,
      tamanho: img.tamanho,
      tipo_ajuste: comMascara ? "area" : tipo,
      areas: comMascara ? areas : undefined,
      imagem_id: fotoFundo?.id,
    },
  });
}

/** Recorte ampliado da área marcada no ajuste (união das áreas, com folga), para o leitor ver o que está nela. */
async function recorteDasAreas(png: Uint8Array, areas: Area[]): Promise<ImagemEntrada | null> {
  if (!areas.length) return null;
  const u = ampliar({
    x0: Math.min(...areas.map((a) => a.x0)),
    y0: Math.min(...areas.map((a) => a.y0)),
    x1: Math.max(...areas.map((a) => a.x1)),
    y1: Math.max(...areas.map((a) => a.y1)),
  }, 0.03);
  return await recortarQuadro({ bytes: png, mime: "image/png", nome: "area" }, { x0: u.x0 * 100, y0: u.y0 * 100, x1: u.x1 * 100, y1: u.y1 * 100 }, "area-marcada");
}

/**
 * ajustar_texto { trabalho_id, ordem } (frente AG, 28/09): a mudança de texto
 * ou de cor que a equipe aplicou na conversa com o diretor aparece na arte
 * sem refazer a lâmina. Não existe camada de texto editável (o gerador desenha
 * a lâmina inteira): a edição mais próxima é a da autocorreção, com máscara só
 * na área do texto, e os pixels de fora (foto, fundo, logo) voltam do original.
 * Uma edição de imagem, sem laço; a conferência vem depois, pela tela.
 */
async function ajustarTextoDaLamina(ch: Chamador, corpo: Record<string, unknown>) {
  const t = await trabalhoComAcesso(ch, texto(corpo.trabalho_id, 64));
  const ordem = lerOrdem(corpo);
  garantirEditavel(t);
  const card = cardDaDirecao(t, ordem);
  if (!versaoAtual(t, ordem)) throw new ErroEstudio(409, "card_sem_versao", "Gere esta lâmina antes de ajustar o texto.");
  if (!card.layout) throw new ErroEstudio(409, "lamina_sem_layout", "Esta lâmina é antiga e não tem a área do texto marcada: use Refazer a lâmina.");
  const l = card.layout;
  const instrucao = [
    `Reescreva o texto da arte EXATAMENTE assim, com a mesma grafia, os mesmos acentos e as mesmas quebras de linha, e nenhum outro texto: "${card.texto_exato}".`,
    l.cor_texto ? `Cor do texto (título e apoio): ${l.cor_texto}.` : "",
    l.cor_destaque ? `Cor de destaque (palavra-chave, número, preço, CTA): ${l.cor_destaque}.` : "",
    "Mantenha a mesma fonte, o mesmo peso, o mesmo tamanho e a mesma posição do texto; só as letras e as cores mudam. Todo o resto fica igual: foto, fundo, logo, objetos e composição. Nunca escureça a foto nem ponha véu, sombra ou caixa atrás do texto. Sem travessão.",
  ].filter(Boolean).join("\n");
  const areas = areasDeDesenho(card, totalCards(t), false, quadroDoCard(t, card));
  return await ajustarCard(ch, { trabalho_id: t.id, ordem, instrucao }, {
    rodada: 1,
    motivos: ["Ajuste de texto e cor pedido na conversa com o diretor"],
    areas,
    pedido_da_equipe: true,
    conversa: true,
  });
}

// ------------------------------------------------------------ corrigir card

/**
 * corrigir_card { trabalho_id, ordem, pedido_da_equipe? }: autocorreção antes
 * de mostrar. Lê a versão atual e a verificação dela, decide
 * (decidirAutocorrecao) e, se houver erro, edita pelo mesmo caminho do ajuste
 * (ajustarCard com `auto`). No máximo LIMITE_DE_AUTOCORRECAO rodadas
 * automáticas seguidas por lâmina; o pedido da equipe ("Corrigir de novo")
 * não conta no limite e recomeça a sequência.
 */
async function corrigirCard(ch: Chamador, corpo: Record<string, unknown>) {
  const t = await trabalhoComAcesso(ch, texto(corpo.trabalho_id, 64));
  const ordem = lerOrdem(corpo);
  garantirEditavel(t);
  const card = cardDaDirecao(t, ordem);
  const atual = versaoAtual(t, ordem);
  if (!atual) throw new ErroEstudio(409, "card_sem_versao", "Gere este card antes de corrigir.");
  const autocorrecao = decidirAutocorrecao(atual.verificacao as Verificacao | VerificacaoPendente, {
    ads: ehAds(t),
    // 22/10/2026: com os textos dos elementos da referência (o "nenhum outro texto" não apaga os balões).
    textoExato: comTextoDosElementos(card.texto_exato, preenchimentoGravado((atual as { preenchimento_da_referencia?: unknown }).preenchimento_da_referencia)),
  });
  if (!autocorrecao.precisa || !autocorrecao.instrucao) {
    return json({ trabalho_id: t.id, ordem, versao: atual.versao, corrigido: false, autocorrecao, custo_usd: 0 });
  }
  const pedidoDaEquipe = corpo.pedido_da_equipe === true;
  const seguidas = rodadasSeguidas(t.cards.filter((c) => c.ordem === ordem));
  if (!pedidoDaEquipe && seguidas >= LIMITE_DE_AUTOCORRECAO) {
    throw new ErroEstudio(
      409,
      "limite_de_autocorrecao",
      `A lâmina ${ordem} já passou por ${LIMITE_DE_AUTOCORRECAO} correções automáticas seguidas. Veja os motivos e corrija de novo ou ajuste à mão.`,
      { codigo: "limite_de_autocorrecao", rodadas: seguidas, autocorrecao },
    );
  }
  const rodada = pedidoDaEquipe ? 1 : seguidas + 1;
  // Só a área do texto e da logo abre para o gerador: pessoa, cenário e
  // composição ficam idênticos (antes a imagem inteira era refeita e o gerador
  // inventava defeitos). Lâmina antiga sem layout não tem área conhecida: não
  // corrige sozinha.
  // A logo é gerada junto com a arte: a área dela abre junto com a do texto
  // (a gravada na versão quando a máscara a fixou; senão a área padrão da logo).
  const logoArea = (atual as VersaoCard & { logo_area?: Area | null }).logo_area ?? null;
  const areasDaCorrecao = card.layout
    ? areasDeDesenho(card, totalCards(t), levaLogo(t, ordem) && !logoArea, quadroDoCard(t, card)).concat(logoArea && levaLogo(t, ordem) ? [ampliar(logoArea, 0.02)] : [])
    : [];
  if (!areasDaCorrecao.length) {
    return json({
      trabalho_id: t.id,
      ordem,
      versao: atual.versao,
      corrigido: false,
      autocorrecao: { ...autocorrecao, precisa: false, motivos: [...autocorrecao.motivos, "Lâmina sem layout: marque a área do texto e use Ajustar."] },
      custo_usd: 0,
    });
  }
  const marca: MarcaDeAutocorrecao = { rodada, motivos: autocorrecao.motivos, areas: areasDaCorrecao, ...(pedidoDaEquipe ? { pedido_da_equipe: true } : {}) };
  const resposta = await ajustarCard(ch, { trabalho_id: t.id, ordem, instrucao: autocorrecao.instrucao }, marca);
  const dados = await resposta.json();
  return json({ ...dados, corrigido: true, rodada, autocorrecao }, resposta.status);
}

// ---------------------------------------------------------------- legenda

const ESQUEMA_LEGENDA = {
  nome: "legenda",
  schema: {
    type: "object",
    additionalProperties: false,
    required: ["variacoes", "hashtags_candidatas"],
    properties: {
      // Frente CPY: 3 variações, cada uma numa estrutura do motor de copy; o código confere e fica com a melhor.
      variacoes: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["framework", "legenda"],
          properties: { framework: { type: "string" }, legenda: { type: "string" } },
        },
      },
      hashtags_candidatas: { type: "array", items: { type: "string" } },
    },
  },
};

/** Variações de legenda que o Estúdio pede (gerar a mais e escolher, sem laço). */
// 12/10/2026: 4 variações (gerar a mais e escolher; a conferência ganhou as marcas de texto de IA).
// 23/10 (dono: "deixe mais rápido"): 3 variações (eram 4) e o Jev só com a conferência da casa (sem as notas virais).
const VARIACOES_DA_LEGENDA = 3;

const INSTRUCOES_LEGENDA = `LEGENDA FINAL DO POST

Escreva ${VARIACOES_DA_LEGENDA} variações da legenda do Instagram deste post a partir do item da agenda, da direção de arte e do contexto da marca, cada uma na estrutura que \`motor_de_copy\` indica (o código confere e fica com a melhor). A legenda completa a arte: conta o que a arte não cabe, com a voz da marca, sem repetir lâmina por lâmina.
- Primeira linha forte (gancho que funciona antes do "mais"), ligada à capa.
- Corpo em 2 a 4 parágrafos curtos: contexto, o porquê, um detalhe concreto do negócio (bairro, serviço, prova, bastidor) tirado do contexto; linguagem do público da marca, português do Brasil, emoji só se a marca usa.
- Termine com a chamada para ação do item (um verbo claro: salvar, comentar, chamar no WhatsApp, agendar).
- Não repita frases das legendas recentes em \`legendas_recentes\`.
- NÃO coloque hashtags na legenda. Em hashtags_candidatas, sugira de 10 a 14 hashtags em minúsculas, sem acento, com #: misture nicho, serviço, cidade ou bairro, e o tema do post; nada genérico demais (#love, #instagood) e nada que o público não busque.
- Se o item já traz uma legenda prevista: a variação 1 parte dela e melhora sem mudar o sentido, na estrutura da variação 1; as outras contam a mesma ideia do post (mesmo tema, mesma oferta, mesmo CTA) nas estruturas delas, com outro gancho, nunca paráfrase da prevista. Sem legenda prevista, as ${VARIACOES_DA_LEGENDA} são ideias diferentes, como pede o motor_de_copy.
- Sem travessão. Sem inventar preço, dado ou promessa que não estão no item ou no contexto.`;

const NIVEIS_HASHTAG = [
  "Não serve: genérica demais, fora do tema ou do público, ou de outro nicho.",
  "Serve pouco: ligada ao tema, mas ampla demais ou com público pouco provável de virar cliente.",
  "Serve: do nicho ou do serviço, com público que busca este assunto.",
  "Serve muito: específica do nicho, do serviço ou da região da marca e do tema deste post; atrai exatamente o público que vira cliente.",
];
const MAX_HASHTAGS = 5;

function limparHashtag(h: unknown): string | null {
  const s = semAcento(texto(h, 60)).replace(/^#+/, "").replace(/[^a-z0-9_]/g, "");
  return s.length >= 3 && s.length <= 40 ? `#${s}` : null;
}

/**
 * De 3 a 5 hashtags na mistura por tamanho (12/10/2026, skill ig-hashtag-strategist): na mesma chamada,
 * o Jev dá a nota de relevância (Score) e o tamanho estimado (Choice: nicho, média ou ampla) de cada
 * candidata; o código monta 2 a 3 de nicho, 1 a 2 médias e no máximo 1 ampla (misturaDeHashtags).
 */
async function escolherHashtags(t: Pick<PecaDaLegenda, "client_id" | "id" | "referencia">, candidatas: string[], contexto: Record<string, unknown>, criadoPor: string): Promise<string[]> {
  if (candidatas.length <= 3) return candidatas;
  try {
    const questions: Record<string, PerguntaJev> = {};
    candidatas.forEach((h, i) => {
      questions[`h${i}`] = {
        type: "score",
        instructions: `Quão boa é a hashtag \`hashtags.h${i}\` para este post chegar ao público que vira cliente da marca em \`marca\`, dado o tema em \`post\`?`,
        criteria: NIVEIS_HASHTAG,
      };
      questions[`t${i}`] = {
        type: "choice",
        instructions: `Pelo quanto é específica, qual o tamanho provável da hashtag \`hashtags.h${i}\` no Instagram brasileiro?`,
        criteria: CRITERIOS_DO_TAMANHO,
      };
    });
    const res = await jevPerguntar({
      state: { ...contexto, hashtags: Object.fromEntries(candidatas.map((h, i) => [`h${i}`, h])) },
      questions,
    });
    await cobrarJev(res, { clientId: t.client_id, tarefa: "estudio", referencia: t.referencia, criadoPor });
    const tamanho = (i: number): TamanhoDaHashtag => {
      const r = res.answers[`t${i}`] as { choice?: string } | undefined;
      return r && (r.choice === "nicho" || r.choice === "media" || r.choice === "ampla") ? r.choice : tamanhoEstimado(candidatas[i]);
    };
    return misturaDeHashtags(candidatas.map((h, i) => ({ hashtag: h, nota: notaScore(res.answers[`h${i}`]) ?? -1, tamanho: tamanho(i) })), MAX_HASHTAGS);
  } catch (e) {
    // Sem Jev: a mistura com o tamanho estimado em código, na ordem que o diretor sugeriu. Frente FS: com log.
    registrarFalha("estudio-arte: jev das hashtags falhou (vai a mistura estimada em código)", e, { trabalho_id: t.id });
    return misturaDeHashtags(candidatas.map((h, i) => ({ hashtag: h, nota: candidatas.length - i, tamanho: tamanhoEstimado(h) })), MAX_HASHTAGS);
  }
}

/**
 * A peça que a legenda descreve. No Estúdio é o trabalho (direção e cards); no vídeo da pauta (24/10/2026) é o
 * roteiro do vídeo pronto (conceito e falas), sem trabalho: a mesma legenda da casa, cobrada na tarefa.
 */
type PecaDaLegenda = {
  id: string;
  client_id: string;
  direcao: { conceito: string; cards: { ordem: number; funcao?: string; texto_exato?: string }[] };
  referencia: { tipo: string; id: string };
  alvoDaMarca: AlvoDaMarca;
};

async function legenda(ch: Chamador, corpo: Record<string, unknown>) {
  const t = await trabalhoComAcesso(ch, texto(corpo.trabalho_id, 64));
  if (ehAds(t)) {
    throw new ErroEstudio(409, "anuncio_sem_legenda", "Criativo de anúncio não tem legenda de post: o texto do anúncio fica na copy da Mesa Ads.");
  }
  // Frente AE: a arte rápida ainda sem item escreve a legenda pelo pedido (item sintético).
  const item = t.task_id ? await lerItemDaAgenda(t.task_id) : itemDaArteRapida(t);
  const e = await escreverLegendaDoPost(ch, { id: t.id, client_id: t.client_id, direcao: t.direcao, referencia: { tipo: "estudio_trabalho", id: t.id }, alvoDaMarca: t }, item);
  const gravado = await mutarTrabalho(t.id, (x) => ({ legenda: e.legenda, hashtags: e.hashtags, custo_usd: arred(num(x.custo_usd) + e.custo_usd) }));
  return json({
    trabalho_id: t.id,
    ...e,
    legenda: gravado.legenda,
    hashtags: (gravado as Trabalho & { hashtags?: string[] }).hashtags ?? e.hashtags,
  });
}

/**
 * legenda_do_video { client_id, task_id } (24/10/2026, dono: "quando eu gravar o vídeo e estiver pronto, já
 * subir, já gerar legenda e já agendar para publicar"): a legenda do post de Reels da peça de vídeo do Mês pelo
 * MESMO motor da legenda do Estúdio (diretor, motor de copy, conferência do Jev e hashtags), com o roteiro da
 * tarefa como base (tabela roteiros, versão atual). Não grava nada: a tela leva a legenda ao post da Agenda.
 */
async function legendaDoVideo(ch: Chamador, corpo: Record<string, unknown>) {
  const clientId = texto(corpo.client_id, 64);
  await garantirAcesso(ch, clientId);
  const taskId = texto(corpo.task_id, 64);
  const item = await lerItemDaAgenda(taskId);
  if (item.clientId !== clientId) throw new ErroEstudio(409, "item_de_outro_cliente", "O item da agenda não pertence a este cliente.");
  const { data: linhas } = await servico()
    .from("roteiros")
    .select("titulo, versao_atual, versoes, arquivado_em, atualizado_em")
    .eq("client_id", clientId)
    .eq("task_id", taskId)
    .order("atualizado_em", { ascending: false })
    .limit(5);
  const roteiro = roteiroParaALegenda(((linhas as Record<string, unknown>[] | null) ?? []).find((l) => !l.arquivado_em) ?? null);
  // 29/10/2026 (dono: "tem vídeo que vou subir que não está no roteiro; ele tem que assistir o vídeo e entender
  // para gerar a legenda com base no vídeo"): com os quadros e a fala do vídeo (a tela tira e transcreve), o
  // leitor assiste e o que o vídeo mostra e diz manda na legenda; o roteiro vira só a intenção da pauta.
  const assistido = await assistirOVideo(ch, clientId, taskId, corpo.video);
  const conceito = assistido
    ? conceitoDoVideoAssistido(assistido, roteiro ? roteiro.conceito : texto(item.tarefa.title, 300))
    : roteiro ? roteiro.conceito : texto(item.tarefa.title, 300);
  const cards = assistido ? cardsDoVideoAssistido(assistido) : roteiro ? roteiro.cards : [];
  const e = await escreverLegendaDoPost(
    ch,
    { id: taskId, client_id: clientId, direcao: { conceito, cards }, referencia: { tipo: "tarefa", id: taskId }, alvoDaMarca: { task_id: taskId } },
    item,
  );
  return json({
    task_id: taskId,
    com_roteiro: !!roteiro,
    pelo_video: !!assistido,
    ...(assistido ? { o_que_o_video_mostra: assistido.resumo } : {}),
    ...e,
    custo_usd: arred(num(e.custo_usd) + (assistido ? assistido.custo_usd : 0)),
  });
}

type VideoAssistido = { resumo: string; cenas: string[]; acoes: string; produto: string; texto_na_tela: string; clima: string; fala: string; custo_usd: number };

const ESQUEMA_DO_VIDEO_ASSISTIDO = {
  type: "object",
  additionalProperties: false,
  required: ["resumo", "cenas", "acoes", "produto", "texto_na_tela", "clima"],
  properties: {
    resumo: { type: "string", description: "Em 1 a 3 frases: o que o vídeo mostra e qual a mensagem dele." },
    cenas: { type: "array", maxItems: 8, items: { type: "string" }, description: "O que aparece em cada quadro, em ordem, frase curta." },
    acoes: { type: "string", description: "O que acontece (movimento, antes e depois, montagem, demonstração)." },
    produto: { type: "string", description: "Produto, serviço ou resultado mostrado; vazio se não der para saber." },
    texto_na_tela: { type: "string", description: "Textos escritos no vídeo, como estão; vazio se não houver." },
    clima: { type: "string", description: "Tom e sensação do vídeo." },
  },
};

const SISTEMA_DO_VIDEO_ASSISTIDO = `Você assiste um vídeo curto de Reels pelos quadros (em ordem de tempo) e pela fala transcrita.
Descreva só o que se vê e se ouve: nada de inventar preço, prazo, resultado, marca ou nome que não apareça.
Português do Brasil, frases curtas.`;

/**
 * Assiste o vídeo da peça: até 6 quadros (tirados pela tela, na pasta de quadros do cliente) e a fala transcrita.
 * Sem quadros: null (a legenda segue pelo roteiro, como antes). Falha na leitura: null com o log (não derruba).
 */
async function assistirOVideo(ch: Chamador, clientId: string, taskId: string, bruto: unknown): Promise<VideoAssistido | null> {
  const v = bruto && typeof bruto === "object" ? (bruto as Record<string, unknown>) : null;
  if (!v) return null;
  const pasta = `${clientId}/video/quadros/`;
  const quadros = (Array.isArray(v.quadros) ? v.quadros : [])
    .map((q) => texto(q, 400))
    .filter((q) => q.indexOf(pasta) === 0 && q.indexOf("..") < 0)
    .slice(0, 6);
  const fala = texto(v.fala, 4000);
  if (!quadros.length) return null;
  try {
    const imagens = await Promise.all(quadros.map((q, i) => baixarImagem("mesa", q, `quadro-${i + 1}.png`)));
    const leitor = await modeloDoPapel("leitura");
    const r = await chamarTexto({
      clientId,
      tarefa: "leitura_referencia",
      agente: "leitor",
      modeloId: leitor.id,
      sistema: SISTEMA_DO_VIDEO_ASSISTIDO,
      mensagens: [{
        papel: "usuario",
        conteudo: `Quadros do vídeo em ordem (${imagens.length}).${fala ? `\nFala transcrita do vídeo: ${fala}` : "\nO vídeo não tem fala transcrita."}`,
        imagens,
      }],
      esquemaJson: ESQUEMA_DO_VIDEO_ASSISTIDO,
      maxTokensSaida: 1_500,
      referencia: { tipo: "tarefa", id: taskId },
      criadoPor: ch.userId,
    });
    const j = (r.json || {}) as Record<string, unknown>;
    const resumo = texto(j.resumo, 600);
    if (!resumo) return null;
    return {
      resumo,
      cenas: (Array.isArray(j.cenas) ? j.cenas : []).map((c) => texto(c, 200)).filter(Boolean).slice(0, 8),
      acoes: texto(j.acoes, 400),
      produto: texto(j.produto, 200),
      texto_na_tela: texto(j.texto_na_tela, 300),
      clima: texto(j.clima, 160),
      fala,
      custo_usd: num(r.custoUsd),
    };
  } catch (e) {
    if (erroQueSobe(e)) throw e;
    registrarFalha("estudio-arte: assistir o vídeo para a legenda falhou", e, { client_id: clientId, task_id: taskId });
    return null;
  }
}

/** O conceito da legenda quando o vídeo foi assistido: o vídeo manda, a pauta é só a intenção. */
function conceitoDoVideoAssistido(a: VideoAssistido, pauta: string): string {
  return [
    "Post de Reels do VÍDEO ENVIADO: a legenda fala do que este vídeo mostra e diz, não de outro assunto.",
    `O que o vídeo mostra: ${a.resumo}`,
    a.acoes ? `O que acontece: ${a.acoes}` : "",
    a.produto ? `Produto ou serviço: ${a.produto}` : "",
    a.texto_na_tela ? `Texto no vídeo: ${a.texto_na_tela}` : "",
    a.clima ? `Clima: ${a.clima}` : "",
    pauta ? `Pauta (intenção; use só o que combinar com o vídeo): ${texto(pauta, 400)}` : "",
  ].filter(Boolean).join(" | ");
}

/** As "lâminas" da legenda quando o vídeo foi assistido: as falas em frases e o que aparece em cada quadro. */
function cardsDoVideoAssistido(a: VideoAssistido): { ordem: number; funcao: string; texto_exato: string }[] {
  const falas = a.fala
    .replace(/([.!?])\s+/g, "$1\n")
    .split("\n")
    .map((f) => f.trim())
    .filter((f) => f.length > 2)
    .slice(0, 16)
    .map((f) => ({ funcao: "Fala do vídeo", texto_exato: texto(f, 600) }));
  const cenas = a.cenas.map((c) => ({ funcao: "Cena do vídeo", texto_exato: c }));
  return [...falas, ...cenas].slice(0, 24).map((c, i) => ({ ordem: i + 1, ...c }));
}

/** O roteiro da tarefa na forma que a legenda lê: o conceito (título, gancho e CTA) e as falas como cards. */
function roteiroParaALegenda(linha: Record<string, unknown> | null): { conceito: string; cards: { ordem: number; funcao: string; texto_exato: string }[] } | null {
  if (!linha || !Array.isArray(linha.versoes)) return null;
  const versoes = linha.versoes as { numero?: unknown; conteudo?: Record<string, unknown> }[];
  const atual = versoes.find((v) => Number(v && v.numero) === Number(linha.versao_atual)) ?? versoes[versoes.length - 1];
  const c = atual && atual.conteudo && typeof atual.conteudo === "object" ? atual.conteudo : null;
  if (!c) return null;
  const ganchos = Array.isArray(c.ganchos) ? (c.ganchos as { texto?: unknown }[]) : [];
  const gancho = ganchos[Number(c.gancho_escolhido) || 0] ?? ganchos[0];
  const blocos = Array.isArray(c.blocos) ? (c.blocos as Record<string, unknown>[]) : [];
  const cards = blocos
    .map((b, i) => ({ ordem: i + 1, funcao: texto(b && b.funcao, 80) || "Bloco", texto_exato: texto(b && (b.fala || b.texto_na_tela), 600) }))
    .filter((x) => x.texto_exato)
    .slice(0, 24);
  const conceito = [
    texto(c.titulo || linha.titulo, 200),
    gancho && gancho.texto ? `Gancho: ${texto(gancho.texto, 300)}` : "",
    c.cta ? `CTA: ${texto(c.cta, 300)}` : "",
    "Post de Reels: a legenda acompanha o vídeo gravado com este roteiro.",
  ].filter(Boolean).join(" | ");
  return { conceito, cards };
}

/** A legenda da casa para uma peça (o corpo do antigo `legenda`, sem gravar): devolve o que a tela mostra. */
async function escreverLegendaDoPost(ch: Chamador, t: PecaDaLegenda, item: ItemDaAgenda) {
  const [prompt, diretor, contexto, recentes, perfil, marcaDaLegenda] = await Promise.all([
    promptDoDiretor(t.client_id),
    modeloDoPapel("diretor_arte"),
    lerContextoConsolidado(servico(), t.client_id),
    servico()
      .from("files")
      .select("caption")
      .eq("client_id", t.client_id)
      .eq("folder", "materiais")
      .is("parent_file_id", null)
      .not("caption", "is", null)
      .order("created_at", { ascending: false })
      .limit(5),
    servico().from("profiles").select("company_name, full_name").eq("id", t.client_id).maybeSingle(),
    marcaDe(t.client_id, t.alvoDaMarca),
  ]);
  // 23/10 (dono): a legenda fica no modelo do diretor (GPT-6 Luna), sem o seletor da copy; o modelo da copy é do conteúdo.
  const escritorDaLegenda = diretor;
  const p = perfil.data as { company_name: string | null; full_name: string | null } | null;
  // Marca por projeto (Acerbi e CME): nome e tom da marca do item; cliente sem marca segue igual.
  const marca = {
    nome: marcaDaLegenda && !marcaDaLegenda.principal ? texto(marcaDaLegenda.nome, 120) : texto(p?.company_name || p?.full_name, 120) || null,
    contexto: contexto ? contextoComMarca(contexto, marcaDaLegenda) : null,
  };
  // Frente CPY: voz pelo contexto completo da marca (estratégia, briefing, cérebro, decisões) e a estrutura pelo objetivo do post.
  // 23/10 (COPY-V): junto da voz, a skill "copy viral do nicho" (contexto forte, ganchos do banco e o guia da casa).
  const [voz, copyViral] = await Promise.all([
    vozDaMarca(servico(), t.client_id, marcaDaLegenda ?? null),
    prepararCopyViral(servico(), {
      clientId: t.client_id,
      formato: "legenda_primeira_linha",
      versoes: VARIACOES_DA_LEGENDA,
      // Mais rápida (23/10): menos exemplos no pedido.
      n: 8,
      semente: t.id,
      contexto: { oferta: item.itemProposta ? texto(item.itemProposta.cta, 300) || null : null },
    }),
  ]);
  const objetivoDoPost = objetivoDaCopy(item.post?.objective ?? item.itemProposta?.objetivo ?? "");
  // Com legenda prevista (do post ou do item do Mês), a variação 1 parte dela e as outras contam a mesma ideia em outras estruturas.
  const temLegendaPrevista = !!(texto(item.post?.default_caption, 2200) || texto(item.itemProposta ? item.itemProposta.copy : null, 2200));
  const r = await chamarTexto({
    clientId: t.client_id,
    tarefa: "estudio",
    agente: "diretor_arte",
    modeloId: escritorDaLegenda.id,
    raciocinio: raciocinioPara(escritorDaLegenda, ["low", "medium"]),
    // Frente H: títulos, CTA e anti-genérico (com teto) antes do prompt do diretor.
    sistema: `${CONHECIMENTO_DA_LEGENDA}\n\n${prompt}\n\n${INSTRUCOES_LEGENDA}`,
    mensagens: [{
      papel: "usuario",
      conteudo: JSON.stringify({
        item: {
          titulo: item.tarefa.title,
          formato: item.tarefa.delivery_type,
          roteiro_e_contexto: texto(item.tarefa.description, 4000),
          objetivo: item.post?.objective ?? null,
          legenda_prevista: texto(item.post?.default_caption, 2200) || null,
          detalhe_do_estrategista: item.itemProposta ?? null,
        },
        direcao: {
          conceito: t.direcao.conceito,
          cards: t.direcao.cards.map((c) => ({ ordem: c.ordem, funcao: c.funcao, texto_exato: c.texto_exato })),
        },
        marca,
        contexto_completo_da_marca: voz.bloco || null,
        motor_de_copy: blocoDoMotor({ canal: "legenda", objetivo: objetivoDoPost, variacoes: VARIACOES_DA_LEGENDA, partirDoPrevisto: temLegendaPrevista, regras: voz.regras }),
        copy_viral_do_nicho: copyViral.bloco,
        legendas_recentes: ((recentes.data as { caption: string }[] | null) ?? []).map((x) => texto(x.caption, 400)),
      }),
    }],
    esquemaJson: ESQUEMA_LEGENDA,
    maxTokensSaida: 10_000,
    // Chamada longa (diretor com a base de conhecimento inteira): 5 min antes de desistir.
    timeoutMs: 300_000,
    referencia: t.referencia,
    criadoPor: ch.userId,
  });
  const bruto = (r.json ?? {}) as { legenda?: string; variacoes?: Array<{ framework?: unknown; legenda?: unknown }>; hashtags_candidatas?: unknown[] };
  // Hashtag que escapou para dentro do texto sai dali: elas vivem em campo próprio.
  const semHashtagNoFim = (v: unknown) => texto(v, 2200).replace(/(\s*#[\p{L}\p{N}_]+)+\s*$/u, "").trim();
  const escritas = (Array.isArray(bruto.variacoes) ? bruto.variacoes : [])
    .map((v) => ({ framework: frameworkDaCopy(v && v.framework), legenda: semHashtagNoFim(v && v.legenda) }))
    .filter((v) => v.legenda)
    .slice(0, VARIACOES_DA_LEGENDA);
  // Modelo que ainda devolve o formato antigo (uma legenda só) continua servindo.
  if (!escritas.length && bruto.legenda) escritas.push({ framework: null, legenda: semHashtagNoFim(bruto.legenda) });
  if (!escritas.length) throw new ErroEstudio(502, "legenda_vazia", "O diretor não devolveu a legenda. Tente de novo.");
  // Conferência como aviso (sem laço): limpeza, régua do canal e Jev (voz, força, fato inventado, promessa, clichê).
  // 23/10 (COPY-V): na mesma chamada ao Jev, as 5 notas virais (gancho, clareza, nicho, utilidade, compartilhar);
  // a escolhida e as outras saem com o humanizer e sem número, depoimento ou prova que não tem fonte.
  const fatosDoItem = ofertaDosFatos([
    ["Tarefa", texto(item.tarefa.description, 1200)],
    ["Item do plano", item.itemProposta ? { tema: item.itemProposta.tema, gancho: item.itemProposta.gancho, resumo: item.itemProposta.resumo, cta: item.itemProposta.cta, legenda_prevista: item.itemProposta.copy } : null],
    ["Legenda prevista do post", texto(item.post?.default_caption, 1200)],
  ]);
  const conf = await escolherComViralidade({
    textos: escritas.map((v) => v.legenda),
    canal: "legenda",
    objetivo: objetivoDoPost,
    voz,
    // Os fatos do item (tarefa e o que o Mês planejou), para o Jev não marcar como inventado o que já estava previsto.
    oferta: fatosDoItem || null,
    semHashtags: true,
    nicho: nichosEmTexto(copyViral.nichos),
    publico: copyViral.contexto.publico ?? null,
    fontes: [fatosDoItem, voz.bloco, marca.contexto, t.direcao.cards.map((c) => c.texto_exato).join(" ")],
    // Legenda mais rápida (23/10): o Jev só com a conferência da casa; humanizer e corte do que não tem fonte continuam.
    semViral: true,
    cobranca: { clientId: t.client_id, tarefa: "estudio", referencia: t.referencia, criadoPor: ch.userId },
  });
  const opcoes = conf.ordem.map((i) => ({
    legenda: conf.finais[i] || conf.textos[i],
    framework: escritas[i].framework,
    nota: conf.combinadas[i] ?? conf.conferencias[i].nota,
    alerta: conf.conferencias[i].alerta,
    avisos: conf.conferencias[i].avisos.concat(conf.cortes[i].map((c) => `Saiu por não ter fonte (${c}).`)),
    viral: conf.virais[i],
  })).filter((o) => o.legenda);
  const final = opcoes.length ? opcoes[0].legenda : "";
  if (!final) throw new ErroEstudio(502, "legenda_vazia", "O diretor não devolveu a legenda. Tente de novo.");
  const candidatas = [...new Set((bruto.hashtags_candidatas ?? []).map(limparHashtag).filter(Boolean) as string[])].slice(0, 16);
  const hashtags = await escolherHashtags(
    t,
    candidatas,
    { marca: { nome: marca.nome, contexto: marca.contexto }, post: { titulo: item.tarefa.title, conceito: t.direcao.conceito, legenda: final.slice(0, 600) } },
    ch.userId,
  );
  const custoTotal = arred(r.custoUsd + conf.custo_usd);
  return {
    legenda: final,
    hashtags,
    // Frente CPY: as outras variações (a tela oferece trocar) e o porquê da escolhida.
    opcoes,
    porque: [porqueDaEscolha(conf.conferencias[conf.ordem[0]], escritas.length), conf.porque_viral].filter(Boolean).join(" "),
    usando: voz.usando || null,
    jev_erro: conf.jev_erro,
    // 23/10 (COPY-V): quem escreveu e os ganchos do banco que inspiraram.
    modelo_copy: escritorDaLegenda.id,
    ganchos_usados: copyViral.ganchos.map((g) => g.id),
    custo_usd: custoTotal,
    saldo_usd: r.saldoUsd,
    reserva_usada: r.reservaUsada ?? null,
  };
}

/** Legenda que vai ao ar: o texto e, numa linha própria no fim, as hashtags. */
function legendaComHashtags(legendaTexto: string | null, hashtags: string[] | null | undefined): string | null {
  const base = legendaTexto?.trim() || "";
  const tags = (hashtags ?? []).filter((h) => !base.includes(h));
  if (!base && !tags.length) return null;
  return tags.length ? `${base}${base ? "\n\n" : ""}${tags.join(" ")}` : base;
}

// --------------------------------------------------------------- entregar

/**
 * Lamina no formato final: 4:5 (1080 x 1350) por padrao; o criativo de
 * anuncio passa o quadro do formato (1080 x 1080 ou 1080 x 1920).
 *
 * 26/09: sem a transformacao de imagem do Storage (cota estourada). A lamina
 * ja nasce no quadro do formato (1088 x 1360, 1088 x 1088, 1088 x 1920): na
 * proporcao do alvo, vai como foi gerada, sem abrir, sem reamostrar e sem
 * gastar CPU (o entregar passa por ate 10 laminas numa chamada so). Fora da
 * proporcao, o recorte pelo centro e feito aqui (imagem-local.ts). Se nem
 * isso der, entra a lamina como foi gerada e a resposta avisa.
 *
 * Anti-bug AB2 (26/09): recortar abre a lamina (cerca de 0,4 s de CPU cada) e
 * a entrega de um carrossel antigo em 2:3 abria ate 10 numa chamada. O
 * recorte agora fica guardado ao lado da lamina (caminhoDoRecorteFinal), feito
 * uma vez, na conferencia (que ja recortava) ou na entrega; depois so e
 * baixado, com os mesmos bytes. `abriu` diz se esta chamada abriu a lamina
 * (a entrega limita quantas abre por chamada).
 */
async function laminaFinal(
  caminho: string,
  alvo: { largura: number; altura: number } = { largura: LARGURA_FINAL, altura: ALTURA_FINAL },
): Promise<{ bytes: Uint8Array; largura: number | null; altura: number | null; redimensionada: boolean; abriu: boolean }> {
  const original = await baixar("mesa", caminho);
  const d = dimensoesDoCabecalho(original);
  // Aceita qualquer tamanho na proporcao do alvo (ate 1,5 vez o alvo; acima disso reduz).
  if (d && Math.abs(d.largura / d.altura - alvo.largura / alvo.altura) < 0.01 && d.largura <= alvo.largura * 1.5) {
    return { bytes: original, largura: d.largura, altura: d.altura, redimensionada: true, abriu: false };
  }
  // Recorte ja guardado desta lamina neste formato: so baixa, sem abrir.
  const guardado = caminhoDoRecorteFinal(caminho, alvo);
  const pronto = await baixar("mesa", guardado).catch(() => null);
  const dp = pronto ? dimensoesDoCabecalho(pronto) : null;
  if (pronto && dp && mimeDe(pronto) === "image/png" && Math.abs(dp.largura / dp.altura - alvo.largura / alvo.altura) < 0.01) {
    return { bytes: pronto, largura: dp.largura, altura: dp.altura, redimensionada: true, abriu: false };
  }
  const recorte = await recortarNaProporcao(original, alvo.largura, alvo.altura, { folga: 1.5 });
  if (recorte) {
    if (recorte.reduziu) {
      await servico().storage.from("mesa")
        .upload(guardado, new Blob([new Uint8Array(recorte.bytes)], { type: "image/png" }), { contentType: "image/png", upsert: true })
        .catch(() => null);
    }
    return { bytes: recorte.bytes, largura: recorte.largura, altura: recorte.altura, redimensionada: true, abriu: recorte.reduziu };
  }
  return { bytes: original, largura: d?.largura ?? null, altura: d?.altura ?? null, redimensionada: false, abriu: true };
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const resumo = new Uint8Array(await crypto.subtle.digest("SHA-256", new Uint8Array(bytes)));
  return Array.from(resumo, (b) => b.toString(16).padStart(2, "0")).join("");
}

async function entregar(ch: Chamador, corpo: Record<string, unknown>) {
  const t = await trabalhoComAcesso(ch, texto(corpo.trabalho_id, 64));
  // 19/10: a arte do Laboratório vai para o Workspace global (nunca Arquivos do cliente, Agenda nem aprovação).
  if (ehDoLaboratorio(t)) return await guardarArteDoLaboratorio(ch, t);
  // Criativo de anúncio: entrega própria, fora da agenda e da aprovação de post.
  if (ehAds(t)) return await entregarAnuncio(ch, t, corpo);
  // Frente EN: "Só Arquivos" (sem_agenda) entrega sem criar post na Agenda.
  const semAgenda = corpo.sem_agenda === true;
  if (t.status === "entregue" && t.file_ids.length) {
    // Entregar de novo o que já está em Arquivos só confere a Agenda (idempotente).
    const agenda = semAgenda ? null : await levarParaAgenda(ch, t);
    return json({ trabalho_id: t.id, file_ids: t.file_ids, root_file_id: t.file_ids[0], ja_entregue: true, agenda });
  }
  if (!t.task_id) throw new ErroEstudio(409, "trabalho_sem_item", "Este trabalho não está ligado a um item da agenda.");
  const ultimas = t.direcao.cards.map((c) => ({ card: c, versao: versaoAtual(t, c.ordem) }));
  const semArte = ultimas.filter((u) => !u.versao).map((u) => u.card.ordem);
  if (!ultimas.length || semArte.length) {
    throw new ErroEstudio(409, "cards_sem_arte", "Gere todos os cards antes de entregar.", { cards_sem_arte: semArte });
  }
  // Formato do conjunto: toda lâmina tem que ter nascido nele (o corte final de uma
  // lâmina 4:5 em 1:1 cortaria o texto). Versão antiga, sem a marca, é 4:5.
  const formatoDoConjunto = formatoDoPost(t.direcao.formato);
  // Frente RO (29/09, arte rápida da Acerbi que não chegou ao cliente): o ajuste não gravava o formato e a
  // versão ajustada de um post 3:4 caía como 4:5 aqui, e a entrega parava calada. Sem a marca, vale o tamanho.
  const foraDoFormato = ultimas
    .filter((u) => formatoDaVersao(u.versao as VersaoCard & { formato_post?: string | null; tamanho?: string | null }) !== formatoDoConjunto)
    .map((u) => u.card.ordem);
  if (foraDoFormato.length) {
    throw new ErroEstudio(409, "laminas_em_outro_formato", `O formato do post é ${QUADRO_DO_POST[formatoDoConjunto].rotulo}, mas ${foraDoFormato.length === 1 ? `a lâmina ${foraDoFormato[0]} foi gerada` : `as lâminas ${foraDoFormato.join(", ")} foram geradas`} em outro formato. Gere de novo antes de entregar.`, {
      laminas: foraDoFormato,
    });
  }
  const quadroFinal = QUADRO_DO_POST[formatoDoConjunto].final;

  const item = await lerItemDaAgenda(t.task_id);
  if (item.clientId !== t.client_id) throw new ErroEstudio(409, "item_de_outro_cliente", "O item da agenda não pertence a este cliente.");
  const projetoId = item.projeto.id;
  const total = ultimas.length;
  const ehCarrossel = total > 1;
  const tipo = ehCarrossel ? "carrossel" : "post";
  const nomeBase = texto(item.tarefa.title, 160) || "Arte do estúdio";
  const legendaTexto = t.legenda?.trim() || item.post?.default_caption?.trim() || null;
  // Vai ao ar com as 4 a 5 hashtags escolhidas no fim; no trabalho, legenda e hashtags seguem separadas.
  const legendaFinal = legendaComHashtags(legendaTexto, t.hashtags);
  const descricao = texto(`Arte do Estúdio (Mesa do cliente). ${t.direcao.conceito}`, 1000);

  const fileIds: string[] = [];
  const formatos: { ordem: number; largura: number | null; altura: number | null; redimensionada: boolean }[] = [];
  let paiId: string | null = null;
  // Anti-bug AB2: lâminas abertas nesta chamada para o recorte final (limite de CPU).
  let aberturas = 0;
  // 23/10: carrossel estilo X com lâmina de vídeo: o MP4 pronto da versão atual entra no lugar do PNG.
  const pedidosDeVideo = ultimas.some((u) => laminaComVideo(u.versao as unknown as VersaoComVideo)) ? await pedidosProntosDaLamina(t.id) : [];
  const laminasEmVideo: number[] = [];
  const videosQueFicaramEmPng: number[] = [];

  for (let i = 0; i < total; i++) {
    const { card, versao } = ultimas[i];
    // Idempotente: uma nova tentativa reaproveita o que ja foi registrado.
    // Depois de uma reprovacao a rodada sobe e a entrega vira arquivo novo
    // (a rodada 1 mantem a chave antiga, das entregas ja feitas).
    const rodada = Math.max(1, Number(t.entrega_rodada) || 1);
    const chave = rodada > 1 ? `estudio-arte:${t.id}:r${rodada}:${i}` : `estudio-arte:${t.id}:${i}`;
    const { data: existente } = await servico().from("files").select("id, client_id").eq("idempotency_key", chave).maybeSingle();
    const ja = existente as { id: string; client_id: string } | null;
    if (ja) {
      if (ja.client_id !== t.client_id) throw new ErroEstudio(409, "chave_de_arquivo_em_uso", "O registro deste envio pertence a outro cliente.");
      fileIds.push(ja.id);
      if (i === 0) paiId = ja.id;
      continue;
    }

    const videoDaLamina = videoProntoDaLamina(versao as unknown as VersaoComVideo, pedidosDeVideo, t.client_id);
    if (videoDaLamina) {
      const noFormato = laminaJaNoFormato((versao as unknown as { tamanho?: unknown }).tamanho, quadroFinal);
      const idDoVideo: string | null = noFormato
        ? await entregarLaminaEmVideo(ch, t, { origem: videoDaLamina, chave, paiId, indice: i, total, nomeBase, projetoId, legendaFinal, descricao })
        : null;
      if (idDoVideo) {
        fileIds.push(idDoVideo);
        if (i === 0) paiId = idDoVideo;
        laminasEmVideo.push(card.ordem);
        continue;
      }
      videosQueFicaramEmPng.push(card.ordem);
    }

    // Anti-bug AB2: fora da proporção e sem o recorte guardado, a lâmina abre aqui (cerca de 0,4 s de CPU).
    // Passou do limite desta chamada: para com aviso claro; Entregar de novo continua (idempotente).
    if (aberturas >= MAX_RECORTES_NA_ENTREGA && !laminaJaNoFormato((versao as unknown as { tamanho?: unknown }).tamanho, quadroFinal)) {
      throw new ErroEstudio(409, "entrega_em_partes", mensagemDaEntregaEmPartes(fileIds.length, total), { entregues: fileIds.length, total });
    }
    const lamina = await laminaFinal(versao!.storage_path, quadroFinal);
    if (lamina.abriu) aberturas++;
    formatos.push({ ordem: card.ordem, largura: lamina.largura, altura: lamina.altura, redimensionada: lamina.redimensionada });

    // Mesmo caminho da tela de Arquivos: <cliente>/<grupo>/v1/<n>-<nome>.png
    // no bucket files, enviado com o JWT de quem chamou.
    const fileId = crypto.randomUUID();
    const grupo: string = paiId ?? fileId;
    // Frente MF: a lâmina do post de fotos pode ser a foto JPEG como veio (a arte é sempre PNG):
    // o arquivo leva o tipo de verdade dos bytes.
    const tipoDaLamina = mimeDe(lamina.bytes) === "image/jpeg" ? { mime: "image/jpeg", ext: "jpg" } : { mime: "image/png", ext: "png" };
    const caminho: string = `${t.client_id}/${grupo}/v1/${i + 1}-${nomeSeguro(nomeBase)}.${tipoDaLamina.ext}`;
    const { error: erroUpload } = await ch.doChamador.storage
      .from("files")
      .upload(caminho, new Blob([new Uint8Array(lamina.bytes)], { type: tipoDaLamina.mime }), { contentType: tipoDaLamina.mime, upsert: false });
    if (erroUpload) {
      throw new ErroEstudio(503, "envio_de_arquivo_falhou", "Não foi possível enviar a arte para Arquivos. Tente entregar de novo.", {
        card: card.ordem,
        detalhe: erroUpload.message,
      });
    }

    const nome = i === 0 ? nomeBase : (ehCarrossel ? `${nomeBase} (${i + 1}/${total})` : nomeBase);
    // create_file_record le auth.uid(): roda com o JWT de quem chamou, como na tela.
    const { data: registro, error: erroRegistro } = await ch.doChamador.rpc("create_file_record", {
      p_file: {
        id: fileId,
        client_id: t.client_id,
        file_name: nome,
        file_url: `files://${caminho}`,
        file_type: ehCarrossel ? "carrossel" : "post",
        mime_type: tipoDaLamina.mime,
        extension: tipoDaLamina.ext,
        storage_bucket: "files",
        storage_path: caminho,
        size_bytes: lamina.bytes.byteLength,
        // A publicacao automatica na Meta exige o sha256 de cada lamina.
        sha256: await sha256Hex(lamina.bytes),
        folder: "materiais",
        project_id: projetoId,
        status: "ready",
        version: 1,
        caption: i === 0 ? legendaFinal : null,
        description: i === 0 ? descricao : null,
        parent_file_id: ehCarrossel && i > 0 ? paiId : null,
        idempotency_key: chave,
      },
    });
    if (erroRegistro || !registro) {
      await ch.doChamador.storage.from("files").remove([caminho]).catch(() => {});
      throw new ErroEstudio(503, "registro_de_arquivo_falhou", "A arte subiu, mas o registro em Arquivos falhou. Tente entregar de novo.", {
        card: card.ordem,
        detalhe: erroRegistro?.message ?? null,
      });
    }
    const id: string = (registro as { id: string }).id;
    fileIds.push(id);
    if (i === 0) paiId = id;
  }

  const gravado = await mutarTrabalho(t.id, () => ({ file_ids: fileIds, status: "entregue", legenda: legendaTexto }));
  // Frente AP: cada entrega ensina (memória da entrega uma vez e os números das antigas), em segundo plano.
  aprenderComAEntrega(gravado, ch.userId, nomeBase);
  // Frente EA: a peça já entra (ou se atualiza) na Agenda, sem data; a data
  // proposta fica no trabalho até o dono confirmar. Falha aqui não desfaz a
  // entrega: vira aviso na Entrega com "Levar para a Agenda".
  const agenda = semAgenda ? null : await levarParaAgenda(ch, gravado);
  return json({
    trabalho_id: t.id,
    status: gravado.status,
    tipo,
    project_id: projetoId,
    root_file_id: fileIds[0],
    file_ids: fileIds,
    agenda,
    formatos,
    laminas_em_video: laminasEmVideo,
    aviso: [
      formatos.some((f) => !f.redimensionada) ? "Parte das artes não pôde ser recortada no formato final e foi entregue no tamanho em que foi gerada." : "",
      videosQueFicaramEmPng.length ? `${videosQueFicaramEmPng.length === 1 ? `A lâmina ${videosQueFicaramEmPng[0]} foi` : `As lâminas ${videosQueFicaramEmPng.join(", ")} foram`} em imagem: o vídeo não pôde ser levado para Arquivos.` : "",
    ].filter(Boolean).join(" ") || null,
  });
}

/** 23/10: os MP4 prontos das lâminas de vídeo deste trabalho (falha de leitura: nenhum, a entrega segue em PNG). */
async function pedidosProntosDaLamina(trabalhoId: string): Promise<PedidoDaLaminaPronto[]> {
  const { data, error } = await servico()
    .from("render_pedidos")
    .select("estado, saida_path, entrada, criado_em")
    .eq("estudio_trabalho_id", trabalhoId)
    .eq("tipo", TIPO_DA_LAMINA_EM_VIDEO)
    .eq("estado", "pronto")
    .order("criado_em", { ascending: false })
    .limit(50);
  if (error) return [];
  return (data || []) as unknown as PedidoDaLaminaPronto[];
}

/**
 * 23/10: a lâmina de vídeo em Arquivos, pelo mesmo caminho da lâmina em PNG (bucket files, create_file_record
 * com o JWT de quem chamou, sha256 para a publicação automática), em video/mp4. Qualquer falha devolve null e
 * a lâmina segue em PNG (o que subiu e não foi registrado é apagado).
 */
async function entregarLaminaEmVideo(
  ch: Chamador,
  t: Trabalho,
  p: { origem: string; chave: string; paiId: string | null; indice: number; total: number; nomeBase: string; projetoId: string; legendaFinal: string | null; descricao: string },
): Promise<string | null> {
  const baixado = await servico().storage.from("mesa").download(p.origem);
  if (baixado.error || !baixado.data) return null;
  const bytes = new Uint8Array(await baixado.data.arrayBuffer());
  if (!bytes.byteLength) return null;
  const fileId = crypto.randomUUID();
  const ehCarrossel = p.total > 1;
  const caminho = `${t.client_id}/${p.paiId ?? fileId}/v1/${p.indice + 1}-${nomeSeguro(p.nomeBase)}.mp4`;
  const { error: erroUpload } = await ch.doChamador.storage.from("files").upload(caminho, new Blob([bytes], { type: "video/mp4" }), { contentType: "video/mp4", upsert: false });
  if (erroUpload) return null;
  const { data: registro, error: erroRegistro } = await ch.doChamador.rpc("create_file_record", {
    p_file: {
      id: fileId,
      client_id: t.client_id,
      file_name: p.indice === 0 ? p.nomeBase : (ehCarrossel ? `${p.nomeBase} (${p.indice + 1}/${p.total})` : p.nomeBase),
      file_url: `files://${caminho}`,
      file_type: ehCarrossel ? "carrossel" : "post",
      mime_type: "video/mp4",
      extension: "mp4",
      storage_bucket: "files",
      storage_path: caminho,
      size_bytes: bytes.byteLength,
      sha256: await sha256Hex(bytes),
      folder: "materiais",
      project_id: p.projetoId,
      status: "ready",
      version: 1,
      caption: p.indice === 0 ? p.legendaFinal : null,
      description: p.indice === 0 ? p.descricao : null,
      parent_file_id: ehCarrossel && p.indice > 0 ? p.paiId : null,
      idempotency_key: p.chave,
    },
  });
  if (erroRegistro || !registro) {
    await ch.doChamador.storage.from("files").remove([caminho]).catch(() => {});
    return null;
  }
  return (registro as { id: string }).id;
}

/** 19/10: o Workspace global de verdade (servidor, depois da conferência de acesso ao trabalho). */
function portaDoLaboratorio(): PortaDoLaboratorio {
  const db = servico();
  return {
    async pastasFilhas(parentId) {
      let q = db.from("workspace_nodes").select("id, parent_id, name, kind").eq("scope", "global").is("client_id", null).eq("kind", "folder");
      q = parentId ? q.eq("parent_id", parentId) : q.is("parent_id", null);
      const { data, error } = await q.limit(500);
      if (error) throw new ErroEstudio(503, "workspace_indisponivel", "Não foi possível ler as pastas do Laboratório.");
      return (data ?? []) as { id: string; parent_id: string | null; name: string; kind: string }[];
    },
    async criarPasta(parentId, nome, criadoPor) {
      const { data, error } = await db
        .from("workspace_nodes")
        .insert({ scope: "global", client_id: null, kind: "folder", name: nome, parent_id: parentId, created_by: criadoPor })
        .select("id")
        .single();
      if (error || !data) throw new ErroEstudio(503, "pasta_nao_criada", "Não foi possível criar a pasta no Laboratório.");
      return String((data as { id: string }).id);
    },
    async noComPrefixo(prefixo) {
      const { data } = await db.from("workspace_nodes").select("id").eq("scope", "global").eq("kind", "file").like("storage_path", `${prefixo}.%`).limit(1);
      const achado = ((data ?? []) as { id: string }[])[0];
      return achado ? { id: String(achado.id) } : null;
    },
    async subir(caminho, bytes, mime) {
      const { error } = await db.storage.from(BUCKET_DO_LABORATORIO).upload(caminho, new Blob([new Uint8Array(bytes)], { type: mime }), { contentType: mime, upsert: true });
      if (error) throw new ErroEstudio(503, "envio_de_arquivo_falhou", "Não foi possível guardar a arte no Laboratório. Tente de novo.", { detalhe: error.message });
    },
    async criarNo(linha) {
      const { data, error } = await db.from("workspace_nodes").insert(linha).select("id").single();
      if (error || !data) throw new ErroEstudio(503, "registro_de_arquivo_falhou", "A arte subiu, mas o registro no Laboratório falhou. Tente guardar de novo.", { detalhe: error?.message ?? null });
      return String((data as { id: string }).id);
    },
  };
}

/**
 * 19/10: "Guardar" da arte do Estúdio livre (o entregar de um trabalho com origem 'laboratorio'). Cada lâmina,
 * no formato final, vai para Laboratório / <Livres | Nome do cliente> / Estúdio livre / <dia> no Workspace
 * global. Não cria arquivo do cliente, item da Agenda, post nem pedido de aprovação; o trabalho segue aberto
 * para ajustes (guardar de novo só sobe a versão nova da lâmina). Sem custo de IA.
 */
async function guardarArteDoLaboratorio(ch: Chamador, t: Trabalho) {
  const ultimas = t.direcao.cards.map((c) => ({ card: c, versao: versaoAtual(t, c.ordem) }));
  const semArte = ultimas.filter((u) => !u.versao).map((u) => u.card.ordem);
  if (!ultimas.length || semArte.length) {
    throw new ErroEstudio(409, "cards_sem_arte", "Gere todas as lâminas antes de guardar.", { cards_sem_arte: semArte });
  }
  const formatoDoConjunto = formatoDoPost(t.direcao.formato);
  const foraDoFormato = ultimas
    .filter((u) => formatoDaVersao(u.versao as VersaoCard & { formato_post?: string | null; tamanho?: string | null }) !== formatoDoConjunto)
    .map((u) => u.card.ordem);
  if (foraDoFormato.length) {
    throw new ErroEstudio(409, "laminas_em_outro_formato", `O formato é ${QUADRO_DO_POST[formatoDoConjunto].rotulo}, mas ${foraDoFormato.length === 1 ? `a lâmina ${foraDoFormato[0]} foi gerada` : `as lâminas ${foraDoFormato.join(", ")} foram geradas`} em outro formato. Gere de novo antes de guardar.`, {
      laminas: foraDoFormato,
    });
  }
  const quadroFinal = QUADRO_DO_POST[formatoDoConjunto].final;
  const { data: perfil } = await servico().from("profiles").select("company_name, full_name, services_config").eq("id", t.client_id).maybeSingle();
  const a = arteRapidaDa(t.direcao);
  const titulo = (a && a.titulo) || texto(t.direcao.conceito, 80) || "Arte do estúdio livre";
  // Anti-bug AB2: no máximo MAX_RECORTES_NA_ENTREGA lâminas abertas por chamada; guardar de novo continua (idempotente).
  let aberturas = 0;
  let guardadas = 0;
  const total = ultimas.length;
  const r = await guardarNoLaboratorio(portaDoLaboratorio(), {
    trabalhoId: t.id,
    titulo,
    nomeDoCliente: pastaDoCliente(perfil as Record<string, unknown> | null),
    dia: diaEmSaoPaulo(new Date()),
    criadoPor: ch.userId,
    laminas: ultimas.map((u) => ({
      ordem: u.card.ordem,
      versao: Number((u.versao as VersaoCard).versao) || 1,
      carregar: async () => {
        const versao = u.versao as VersaoCard;
        if (aberturas >= MAX_RECORTES_NA_ENTREGA && !laminaJaNoFormato((versao as unknown as { tamanho?: unknown }).tamanho, quadroFinal)) {
          throw new ErroEstudio(409, "entrega_em_partes", mensagemDaEntregaEmPartes(guardadas, total), { entregues: guardadas, total });
        }
        const lamina = await laminaFinal(versao.storage_path, quadroFinal);
        if (lamina.abriu) aberturas++;
        guardadas++;
        const jpeg = mimeDe(lamina.bytes) === "image/jpeg";
        return { bytes: lamina.bytes, mime: jpeg ? "image/jpeg" : "image/png", extensao: jpeg ? "jpg" : "png" };
      },
    })),
  });
  const guardado = { pasta_id: r.pasta_id, caminho: r.caminho, node_ids: r.node_ids, guardado_em: new Date().toISOString() };
  const gravado = await mutarTrabalho(t.id, (x) => ({ direcao: { ...x.direcao, laboratorio: guardado } as unknown as Direcao }));
  return json({ trabalho: gravado, trabalho_id: t.id, tipo: total > 1 ? "carrossel" : "post", laboratorio: { ...guardado, novos: r.novos }, agenda: null, custo_usd: 0 });
}

/** 19/10: as ações da Agenda, da publicação e da aprovação recusam o trabalho do Laboratório. */
function soDaMesa(f: (ch: Chamador, corpo: Record<string, unknown>) => Promise<Response>) {
  return async (ch: Chamador, corpo: Record<string, unknown>): Promise<Response> => {
    const id = texto(corpo.trabalho_id, 64);
    if (UUID.test(id) && ehDoLaboratorio(await lerTrabalho(id))) throw new ErroEstudio(409, "trabalho_do_laboratorio", MENSAGEM_SO_DA_MESA);
    return await f(ch, corpo);
  };
}

/**
 * Frente RO (29/09): o formato em que a versão nasceu. O gravado (formato_post);
 * sem ele (versões de ajuste até 29/09), o formato cuja proporção bate com o
 * tamanho da imagem (1104x1472 = 3:4); sem nenhum dos dois, 4:5 (as antigas).
 */
function formatoDaVersao(v: { formato_post?: unknown; tamanho?: unknown } | null | undefined): FormatoDoPost {
  if (v && FORMATOS_DO_POST.indexOf(v.formato_post as FormatoDoPost) >= 0) return v.formato_post as FormatoDoPost;
  const m = /^(\d+)x(\d+)$/.exec(typeof v?.tamanho === "string" ? v.tamanho : "");
  if (m && Number(m[2]) > 0) {
    const p = Number(m[1]) / Number(m[2]);
    for (const f of FORMATOS_DO_POST) {
      const g = QUADRO_DO_POST[f].gerador;
      if (Math.abs(g.largura / g.altura - p) < 0.01) return f;
    }
  }
  return formatoDoPost(null);
}

/**
 * entregar de um trabalho 'ads' (caminho escolhido por ser o mais simples e
 * seguro, sem migration e sem mexer na agenda):
 * - cada card vira um arquivo em Arquivos, pelo mesmo caminho da tela (bucket
 *   files + RPC create_file_record com o JWT de quem chamou), na pasta
 *   "criativos" (Criativos de anúncio), no tamanho final do formato, sem
 *   legenda de post (a copy fica na Mesa Ads); o carrossel de anúncio vira pai
 *   e filhos "(n/N)", como o do post; ligado ao projeto só quando o trabalho
 *   tem item da agenda;
 * - os ids vão para direcao.entrega_ads e NÃO para file_ids: a aprovação do
 *   post (mesa_enviar_para_aprovacao), o gatilho que acompanha a aprovação e o
 *   agendamento automático (mesa_agendar_aprovados) se guiam por file_ids,
 *   então o criativo não entra nesse fluxo;
 * - status 'entregue'; idempotente pela idempotency_key de cada card (uma nova
 *   tentativa reaproveita o que já foi registrado).
 */
async function entregarAnuncio(ch: Chamador, t: Trabalho, corpo: Record<string, unknown>) {
  const feita = t.direcao.entrega_ads;
  if (t.status === "entregue" && feita?.file_ids?.length) {
    return json({ trabalho_id: t.id, tipo: "anuncio", file_ids: feita.file_ids, arquivos: feita.arquivos, ja_entregue: true });
  }
  const ultimas = t.direcao.cards.map((c) => ({ card: c, versao: versaoAtual(t, c.ordem) }));
  const semArte = ultimas.filter((u) => !u.versao).map((u) => u.card.ordem);
  if (!ultimas.length || semArte.length) {
    throw new ErroEstudio(409, "cards_sem_arte", "Gere todos os criativos antes de entregar.", { cards_sem_arte: semArte });
  }
  // Projeto só quando o criativo nasceu de um item da agenda (e o item é deste cliente).
  let projetoId: string | null = null;
  if (t.task_id) {
    try {
      const item = await lerItemDaAgenda(t.task_id);
      if (item.clientId === t.client_id) projetoId = item.projeto.id;
    } catch (e) {
      registrarFalha("estudio-arte: item da agenda não lido (criativo sem projeto)", e, { trabalho_id: t.id });
      // Item apagado: o criativo vai para Arquivos sem projeto.
    }
  }
  const nomeBase = texto(corpo.nome, 120) || "Criativo de anúncio";
  const total = ultimas.length;
  const ehCarrossel = total > 1;
  let paiId: string | null = null;
  const rodada = Math.max(1, Number(t.entrega_rodada) || 1);
  const fileIds: string[] = [];
  const arquivos: EntregaAnuncio["arquivos"] = [];
  let semRecorte = false;
  // Anti-bug AB2: lâminas abertas nesta chamada para o recorte final (limite de CPU).
  let aberturas = 0;

  for (let i = 0; i < total; i++) {
    const { card, versao } = ultimas[i];
    const quadro = quadroDoCard(t, card);
    const formato = quadro.formato ?? "feed_4x5";
    const chave = `estudio-arte:${t.id}:ads:r${rodada}:${card.ordem}`;
    const { data: existente } = await servico().from("files").select("id, client_id, storage_path").eq("idempotency_key", chave).maybeSingle();
    const ja = existente as { id: string; client_id: string; storage_path: string | null } | null;
    if (ja) {
      if (ja.client_id !== t.client_id) throw new ErroEstudio(409, "chave_de_arquivo_em_uso", "O registro deste envio pertence a outro cliente.");
      fileIds.push(ja.id);
      if (i === 0) paiId = ja.id;
      arquivos.push({ ordem: card.ordem, versao: versao!.versao, file_id: ja.id, storage_path: ja.storage_path, formato, largura: null, altura: null });
      continue;
    }

    // Anti-bug AB2: no máximo MAX_RECORTES_NA_ENTREGA lâminas abertas por chamada; Entregar de novo continua.
    if (aberturas >= MAX_RECORTES_NA_ENTREGA && !laminaJaNoFormato((versao as unknown as { tamanho?: unknown }).tamanho, quadro.final)) {
      throw new ErroEstudio(409, "entrega_em_partes", mensagemDaEntregaEmPartes(fileIds.length, total), { entregues: fileIds.length, total });
    }
    const lamina = await laminaFinal(versao!.storage_path, quadro.final);
    if (lamina.abriu) aberturas++;
    if (!lamina.redimensionada) semRecorte = true;
    const fileId = crypto.randomUUID();
    const nome = ehCarrossel && i > 0 ? `${nomeBase} ${quadro.proporcao} (${i + 1}/${total})` : `${nomeBase} ${quadro.proporcao}`;
    const grupo: string = paiId ?? fileId;
    const caminho = `${t.client_id}/${grupo}/v1/${i + 1}-${nomeSeguro(nome)}.png`;
    const { error: erroUpload } = await ch.doChamador.storage
      .from("files")
      .upload(caminho, new Blob([new Uint8Array(lamina.bytes)], { type: "image/png" }), { contentType: "image/png", upsert: false });
    if (erroUpload) {
      throw new ErroEstudio(503, "envio_de_arquivo_falhou", "Não foi possível enviar o criativo para Arquivos. Tente entregar de novo.", {
        card: card.ordem,
        detalhe: erroUpload.message,
      });
    }
    const { data: registro, error: erroRegistro } = await ch.doChamador.rpc("create_file_record", {
      p_file: {
        id: fileId,
        client_id: t.client_id,
        file_name: nome,
        file_url: `files://${caminho}`,
        file_type: ehCarrossel ? "carrossel" : formato === "stories_9x16" ? "story" : "post",
        mime_type: "image/png",
        extension: "png",
        storage_bucket: "files",
        storage_path: caminho,
        size_bytes: lamina.bytes.byteLength,
        sha256: await sha256Hex(lamina.bytes),
        folder: "criativos",
        project_id: projetoId,
        status: "ready",
        version: 1,
        description: texto(`Criativo de anúncio do Estúdio Ads (${TAMANHO_DO_FORMATO[formato].rotulo}). ${t.direcao.conceito}`, 1000),
        parent_file_id: ehCarrossel && i > 0 ? paiId : null,
        idempotency_key: chave,
      },
    });
    if (erroRegistro || !registro) {
      await ch.doChamador.storage.from("files").remove([caminho]).catch(() => {});
      throw new ErroEstudio(503, "registro_de_arquivo_falhou", "O criativo subiu, mas o registro em Arquivos falhou. Tente entregar de novo.", {
        card: card.ordem,
        detalhe: erroRegistro?.message ?? null,
      });
    }
    const id: string = (registro as { id: string }).id;
    fileIds.push(id);
    if (i === 0) paiId = id;
    arquivos.push({ ordem: card.ordem, versao: versao!.versao, file_id: id, storage_path: caminho, formato, largura: lamina.largura, altura: lamina.altura });
  }

  const entrega: EntregaAnuncio = { file_ids: fileIds, arquivos, project_id: projetoId, entregue_em: new Date().toISOString() };
  const gravado = await mutarTrabalho(t.id, (x) => ({ status: "entregue", direcao: { ...x.direcao, entrega_ads: entrega } }));
  // Frente AP: o criativo de anúncio entregue também ensina (memória da entrega, tipo ads), em segundo plano.
  aprenderComAEntrega({ ...gravado, file_ids: fileIds }, ch.userId, nomeBase);
  return json({
    trabalho_id: t.id,
    status: gravado.status,
    tipo: "anuncio",
    project_id: projetoId,
    file_ids: fileIds,
    arquivos,
    aviso: semRecorte
      ? "Parte dos criativos não pôde ser recortada no formato final e foi entregue no tamanho gerado."
      : null,
  });
}

// ------------------------------------------------- entrega na Agenda (frente EA)
//
// Pedido do dono (27/09): "sempre quando entregar uma arte, ele já atualiza lá
// na agenda; eu só confirmo a data; depois da aprovação do cliente ele publica
// na data e horário selecionados". A publicação é do ciclo que já existe no
// banco (promotor + motor do Instagram): aqui só se grava o post e a data,
// pelas RPCs da Agenda, com o JWT de quem chamou (auditoria com o autor certo).

type ResumoDaAgenda = { ok: boolean; acao: string | null; post_id: string | null; aviso: string | null; publicar_em: string | null };

const contextoDaAgenda = (ch: Chamador) => ({ db: servico(), doChamador: ch.doChamador, userId: ch.userId });

/** ErroDaAgenda vira o erro padrão da função (status e frase). */
function comoErroDaAgenda(e: unknown): never {
  if (e instanceof ErroDaAgenda) throw new ErroEstudio(e.status, e.codigo, e.message);
  throw e;
}

/**
 * Data e hora propostas para "Publicar em": o dia da peça (o do plano) e o
 * melhor horário real do cliente para o tipo (mesa_melhor_hora: histórico de
 * alcance; sem métrica, o padrão do tipo) quando o horário automático está
 * ligado; senão o horário fixo do cliente.
 */
async function dataProposta(t: Trabalho, agora: Date): Promise<string | null> {
  if (!t.task_id) return null;
  const db = servico();
  const [tarefaRes, cfgRes] = await Promise.all([
    db.from("tasks").select("due_date").eq("id", t.task_id).maybeSingle(),
    db.from("mesa_cliente_config").select("hora_publicacao, fuso, horario_automatico").eq("client_id", t.client_id).maybeSingle(),
  ]);
  const cfg = cfgRes.data as { hora_publicacao: string | null; fuso: string | null; horario_automatico: boolean | null } | null;
  const fuso = cfg?.fuso || FUSO_PADRAO;
  let melhor: string | null = null;
  if (cfg?.horario_automatico !== false) {
    const { data } = await db.rpc("mesa_melhor_hora", { _client_id: t.client_id, _tipo: tipoDoConteudo(t.file_ids || []) });
    melhor = typeof data === "string" ? data.slice(0, 5) : null;
  }
  const agoraLocal = partesNoFuso(agora, fuso);
  const s = horarioSugerido({
    diaDaPeca: (tarefaRes.data as { due_date: string | null } | null)?.due_date ?? null,
    hoje: agoraLocal.dia,
    agoraHHMM: agoraLocal.hora,
    melhorHora: melhor,
    horaFixa: cfg?.hora_publicacao ? String(cfg.hora_publicacao).slice(0, 5) : null,
  });
  // 17/10: longe das outras publicações do cliente no mesmo dia (regra do cliente, padrão 3 horas).
  const hora = await horaComEspacoNoDia(db, { clientId: t.client_id, dia: s.dia, hora: s.hora, fuso, excluirPostId: t.post_id ?? null });
  return localParaIso(s.dia, hora, fuso);
}

/**
 * Leva a entrega para a Agenda e anota no trabalho (post, data proposta,
 * aviso, histórico). Nunca lança: a entrega já está em Arquivos e a falha da
 * Agenda vira aviso com "Levar para a Agenda" na Entrega.
 */
async function levarParaAgenda(ch: Chamador, t: Trabalho): Promise<ResumoDaAgenda> {
  if (ehAds(t) || t.status !== "entregue" || !t.file_ids?.length || !t.task_id) {
    return { ok: false, acao: null, post_id: t.post_id ?? null, aviso: null, publicar_em: t.publicar_em ?? null };
  }
  const agora = new Date();
  let r: ResultadoDaSincronizacao | null = null;
  let aviso: string | null = null;
  try {
    // Frente AP (28/09): a publicação nasce na data do conteúdo (dia da pauta + melhor horário),
    // planejada até a aprovação; a data confirmada pelo dono vale mais. Pauta passada: sem data.
    const naData = t.publicar_em_confirmado_em && t.publicar_em ? t.publicar_em : await dataDoConteudo(servico(), t, agora).catch(nuloComLog("estudio-arte: data do conteúdo não calculada", { trabalho_id: t.id }));
    r = await sincronizarPecaNaAgenda(contextoDaAgenda(ch), t, { quando: naData });
    aviso = r.aviso;
  } catch (e) {
    aviso = e instanceof ErroDaAgenda ? e.message : "A Agenda não respondeu. Use Levar para a Agenda.";
    console.error("estudio-arte: entrega na agenda falhou", { erro: e instanceof ErroDaAgenda ? e.codigo : e instanceof Error ? e.name : "desconhecido" });
  }
  const proposta = t.publicar_em_confirmado_em ? null : await dataProposta(t, agora).catch(nuloComLog("estudio-arte: data proposta não calculada", { trabalho_id: t.id }));
  const feito = r;
  try {
    await mutarTrabalho(t.id, (a) => ({
      // Entrega depois do pedido de ajuste do cliente: o pedido fica atendido (com quem e em que rodada).
      ...(a.entrega_status === "reprovado" && pedidoDeAjustePendente(a.ajustes_do_cliente)
        ? { ajustes_do_cliente: marcarAjustesAtendidos(a.ajustes_do_cliente, { em: agora.toISOString(), por: ch.userId, rodada: Math.max(1, Number(a.entrega_rodada) || 1) }) }
        : {}),
      ...(feito?.post_id ? { post_id: feito.post_id } : {}),
      ...(feito ? { agenda_sincronizada_em: agora.toISOString() } : {}),
      agenda_aviso: aviso,
      ...(!a.publicar_em_confirmado_em && proposta ? { publicar_em: proposta } : {}),
      ...(feito && feito.acao !== "nada"
        ? {
          agenda_historico: comHistorico(a.agenda_historico, {
            em: agora.toISOString(),
            por: ch.userId,
            acao: feito.acao,
            post_id: feito.post_id,
            rodada: Math.max(1, Number(a.entrega_rodada) || 1),
            laminas: (a.file_ids || []).length,
            capa: (a.file_ids || [])[0] || null,
          }),
        }
        : {}),
    }));
  } catch (e) {
    // Colunas da frente EA ainda não publicadas no banco: guarda ao menos o post.
    registrarFalha("estudio-arte: entrega não gravada no trabalho (guarda só o post)", e, { trabalho_id: t.id });
    if (feito?.post_id) await mutarTrabalho(t.id, () => ({ post_id: feito.post_id })).catch(nuloComLog("estudio-arte: post da entrega não gravado no trabalho", { trabalho_id: t.id }));
  }
  return { ok: !!r, acao: r?.acao ?? null, post_id: r?.post_id ?? t.post_id ?? null, aviso, publicar_em: t.publicar_em_confirmado_em ? t.publicar_em ?? null : proposta };
}

/** Publicar é ação externa: só admin ou gestor confirma data, publica ou desfaz. */
async function exigirQuemPublica(ch: Chamador) {
  const [admin, gestor] = await Promise.all([
    servico().rpc("has_role", { _user_id: ch.userId, _role: "admin" }),
    servico().rpc("has_role", { _user_id: ch.userId, _role: "manager" }),
  ]);
  if (admin.data !== true && gestor.data !== true) {
    throw new ErroEstudio(403, "so_gestor_publica", "Só admin ou gestor confirma a data e publica.");
  }
}

async function trabalhoDaAgenda(ch: Chamador, corpo: Record<string, unknown>): Promise<Trabalho> {
  let t = await trabalhoComAcesso(ch, texto(corpo.trabalho_id, 64));
  if (ehAds(t)) throw new ErroEstudio(409, "anuncio_fora_da_agenda", "Criativo de anúncio não vai para a Agenda de posts.");
  if (t.status !== "entregue" || !t.file_ids?.length) throw new ErroEstudio(409, "sem_entrega", "Entregue a arte antes de agendar.");
  // Peça entregue antes desta frente (ou que falhou na Agenda): entra agora.
  if (!t.post_id) {
    await levarParaAgenda(ch, t);
    t = await lerTrabalho(t.id);
  }
  return t;
}

async function auditarPublicacao(ch: Chamador, ferramenta: string, t: Trabalho, entrada: Record<string, unknown>, ok: boolean) {
  await auditLog({
    correlationId: crypto.randomUUID(), toolName: ferramenta, origin: "mesa:estudio-arte",
    keyId: `mesa:estudio-arte:${ch.userId}`, scopes: ["studio:publish"],
    input: { client_id: t.client_id, trabalho_id: t.id, ...entrada },
    success: ok, statusCode: ok ? 200 : 409, durationMs: 0, resultRef: t.id,
  }).catch(() => null);
}

/** agenda_sincronizar { trabalho_id }: leva (ou atualiza) a entrega na Agenda. Idempotente, sem custo. */
async function agendaSincronizar(ch: Chamador, corpo: Record<string, unknown>) {
  const t = await trabalhoComAcesso(ch, texto(corpo.trabalho_id, 64));
  if (ehAds(t)) throw new ErroEstudio(409, "anuncio_fora_da_agenda", "Criativo de anúncio não vai para a Agenda de posts.");
  if (t.status !== "entregue" || !t.file_ids?.length) throw new ErroEstudio(409, "sem_entrega", "Entregue a arte antes de levar para a Agenda.");
  const agenda = await levarParaAgenda(ch, t);
  return json({ trabalho_id: t.id, agenda, trabalho: await lerTrabalho(t.id) });
}

/**
 * publicacao_confirmar { trabalho_id, publicar_em (ISO), publicar_ao_aprovar }:
 * o dono confirma data e hora. Sem aprovação, a publicação fica planejada e o
 * banco agenda quando o cliente aprovar; aprovada, já fica agendada.
 * publicacao_agora { trabalho_id }: publica daqui a 1 minuto, só aprovada.
 */
async function publicacaoConfirmar(ch: Chamador, corpo: Record<string, unknown>, agoraMesmo = false) {
  await exigirQuemPublica(ch);
  const t = await trabalhoDaAgenda(ch, corpo);
  const publicarAoAprovar = corpo.publicar_ao_aprovar === true || (corpo.publicar_ao_aprovar == null && t.publicar_ao_aprovar === true);
  const agora = new Date();
  const ferramenta = agoraMesmo ? "estudio_publicar_agora" : "estudio_confirmar_publicacao";
  let r;
  try {
    // Frente AP: `perfis` (ids das contas) deixa o post com exatamente esses perfis na data.
    const perfis = Array.isArray(corpo.perfis) ? corpo.perfis.map((x) => texto(x, 64)).slice(0, 10) : null;
    r = await confirmarDataDaPeca(contextoDaAgenda(ch), t, { quando: agoraMesmo ? null : texto(corpo.publicar_em, 40) || null, agoraMesmo, mutationId: crypto.randomUUID(), perfis }, agora);
  } catch (e) {
    await auditarPublicacao(ch, ferramenta, t, { publicar_em: texto(corpo.publicar_em, 40) || null, erro: e instanceof Error ? e.message : "erro" }, false);
    comoErroDaAgenda(e);
  }
  await mutarTrabalho(t.id, (a) => ({
    post_id: r.post_id,
    publicar_em: r.quando,
    publicar_em_confirmado_em: agora.toISOString(),
    publicar_em_confirmado_por: ch.userId,
    publicar_em_desfeito_em: null,
    publicar_ao_aprovar: publicarAoAprovar,
    // Frente AP: confirmar a data desfaz o "não vai postar" (coluna do SQL AP-01, quando existe).
    ...("publicacao_dispensada_em" in (a as unknown as Record<string, unknown>) ? { publicacao_dispensada_em: null, publicacao_dispensada_por: null } : {}),
    agendado_para: r.quando,
    entrega_status: a.entrega_status === "aprovado" && r.status === "scheduled" ? "agendado" : a.entrega_status,
    entrega_aviso: a.entrega_status === "aprovado" || a.entrega_status === "agendado" ? null : a.entrega_aviso,
    agenda_aviso: null,
    agenda_historico: comHistorico(a.agenda_historico, {
      em: agora.toISOString(), por: ch.userId, acao: agoraMesmo ? "publicar_agora" : "confirmou", quando: r.quando, publicar_ao_aprovar: publicarAoAprovar,
    }),
  }));
  await auditarPublicacao(ch, ferramenta, t, { post_id: r.post_id, publicacao_id: r.publicacao_id, quando: r.quando, publicar_ao_aprovar: publicarAoAprovar }, true);
  return json({ trabalho_id: t.id, publicacao: r, trabalho: await lerTrabalho(t.id) });
}

/** publicacao_desfazer { trabalho_id }: tira a data (a publicação volta a planejada, sem horário). */
async function publicacaoDesfazer(ch: Chamador, corpo: Record<string, unknown>) {
  await exigirQuemPublica(ch);
  const t = await trabalhoDaAgenda(ch, corpo);
  const agora = new Date();
  // Primeiro a trava: o banco não promove a publicação enquanto a data sai.
  await mutarTrabalho(t.id, () => ({ publicar_em_desfeito_em: agora.toISOString(), publicar_em_confirmado_em: null }));
  let r;
  try {
    r = await desfazerDataDaPeca(contextoDaAgenda(ch), t, crypto.randomUUID());
  } catch (e) {
    await auditarPublicacao(ch, "estudio_desfazer_agendamento", t, { erro: e instanceof Error ? e.message : "erro" }, false);
    comoErroDaAgenda(e);
  }
  await mutarTrabalho(t.id, (a) => ({
    agendado_para: null,
    entrega_status: a.entrega_status === "agendado" ? "aprovado" : a.entrega_status,
    agenda_historico: comHistorico(a.agenda_historico, { em: agora.toISOString(), por: ch.userId, acao: "desfez", quando_antes: t.agendado_para ?? t.publicar_em ?? null }),
  }));
  await auditarPublicacao(ch, "estudio_desfazer_agendamento", t, { post_id: r.post_id, publicacao_id: r.publicacao_id }, true);
  return json({ trabalho_id: t.id, publicacao: r, trabalho: await lerTrabalho(t.id) });
}

// ------------------------------------------------------------ referencias

const HOST_PINTEREST = /(^|\.)pinterest\.[a-z.]{2,8}$/i;
const HOST_IMAGEM_PINTEREST = /(^|\.)pinimg\.com$/i;

function hostPermitido(url: URL, imagem = false): boolean {
  if (url.protocol !== "https:") return false;
  if (imagem) return HOST_IMAGEM_PINTEREST.test(url.hostname);
  return HOST_PINTEREST.test(url.hostname) || url.hostname.toLowerCase() === "pin.it";
}

/** Busca seguindo redirecionamentos na mao, conferindo o host a cada salto. */
async function buscarPinterest(inicial: URL, imagem: boolean): Promise<{ res: Response; url: URL }> {
  let url = inicial;
  for (let salto = 0; salto < 5; salto++) {
    if (!hostPermitido(url, imagem)) throw new ErroEstudio(400, "link_fora_do_pinterest", "O link precisa ser de um pin do Pinterest.");
    let res: Response;
    try {
      res = await fetch(url, {
        redirect: "manual",
        headers: { "User-Agent": "Mozilla/5.0 (compatible; AceleriqEstudio/1.0)", "Accept-Language": "pt-BR,pt;q=0.9" },
        signal: AbortSignal.timeout(TIMEOUT_PINTEREST_MS),
      });
    } catch {
      throw new ErroEstudio(504, "pinterest_indisponivel", "O Pinterest não respondeu a tempo.");
    }
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      await res.body?.cancel().catch(() => {});
      url = new URL(res.headers.get("location")!, url);
      continue;
    }
    if (!res.ok) {
      await res.body?.cancel().catch(() => {});
      throw new ErroEstudio(502, "pinterest_recusou", `O Pinterest respondeu ${res.status}.`);
    }
    return { res, url };
  }
  throw new ErroEstudio(502, "pinterest_redirecionou_demais", "O link do Pinterest redirecionou vezes demais.");
}

function ogImage(html: string): string | null {
  const metas = html.match(/<meta\b[^>]*>/gi) ?? [];
  for (const nome of ["og:image:secure_url", "og:image"]) {
    for (const m of metas) {
      const prop = m.match(/\b(?:property|name)\s*=\s*["']([^"']+)["']/i)?.[1];
      if (prop?.toLowerCase() !== nome) continue;
      const conteudo = m.match(/\bcontent\s*=\s*["']([^"']+)["']/i)?.[1];
      if (conteudo) return conteudo.replace(/&amp;/g, "&");
    }
  }
  return null;
}

const urlCanonica = (u: URL) => `https://${u.hostname.toLowerCase()}${u.pathname.replace(/\/+$/, "")}`;

async function referenciaPorUrl(clientId: string, url: string) {
  const { data } = await servico().from("cliente_referencias").select("*").eq("client_id", clientId).eq("url_origem", url).maybeSingle();
  return data as Referencia | null;
}

async function importarPinterest(ch: Chamador, corpo: Record<string, unknown>) {
  const clientId = texto(corpo.client_id, 64);
  await garantirAcesso(ch, clientId);
  let entrada: URL;
  try {
    entrada = new URL(texto(corpo.url, 1000));
  } catch {
    throw new ErroEstudio(400, "link_invalido", "Cole o link de um pin do Pinterest.");
  }
  if (!hostPermitido(entrada)) throw new ErroEstudio(400, "link_fora_do_pinterest", "O link precisa ser de um pin do Pinterest.");
  const jaTinha = await referenciaPorUrl(clientId, urlCanonica(entrada));
  if (jaTinha) return json({ referencia: jaTinha, ja_existia: true });

  const pagina = await buscarPinterest(entrada, false);
  const html = (await pagina.res.text()).slice(0, 2_000_000);
  const canonica = urlCanonica(pagina.url);
  const jaTinhaFinal = await referenciaPorUrl(clientId, canonica);
  if (jaTinhaFinal) return json({ referencia: jaTinhaFinal, ja_existia: true });

  const og = ogImage(html);
  if (!og) throw new ErroEstudio(422, "pin_sem_imagem", "Não achei a imagem deste pin.");
  let urlImagem: URL;
  try {
    urlImagem = new URL(og, pagina.url);
  } catch {
    throw new ErroEstudio(422, "pin_sem_imagem", "Não achei a imagem deste pin.");
  }
  const imagem = await buscarPinterest(urlImagem, true);
  const bytes = new Uint8Array(await imagem.res.arrayBuffer());
  if (bytes.byteLength > MAX_BYTES_IMAGEM) throw new ErroEstudio(413, "imagem_grande_demais", "A imagem do pin é grande demais.");
  const mime = mimeDe(bytes);
  if (!mime) throw new ErroEstudio(415, "imagem_invalida", "O arquivo do pin não é uma imagem reconhecida.");

  const id = crypto.randomUUID();
  const caminho = `${clientId}/referencias/pinterest-${id}.${extensaoDe(mime)}`;
  const { error: erroUpload } = await servico().storage.from("mesa").upload(caminho, new Blob([new Uint8Array(bytes)], { type: mime }), { contentType: mime });
  if (erroUpload) throw new ErroEstudio(503, "armazenamento_falhou", "Não foi possível guardar a imagem do pin.");

  const { data, error } = await servico()
    .from("cliente_referencias")
    // Com a marca escolhida no topo (ex.: CME), o pin entra como referência dela.
    .insert({ id, client_id: clientId, origem: "pinterest", url_origem: canonica, storage_path: caminho, ativa: true, ...marcaParaGravar(await marcaDe(clientId, { marca_id: corpo.marca_id })) })
    .select("*")
    .single();
  if (error) {
    await servico().storage.from("mesa").remove([caminho]).catch(() => {});
    // Corrida com outra importacao do mesmo pin: devolve a que ficou.
    const outra = await referenciaPorUrl(clientId, canonica);
    if (outra) return json({ referencia: outra, ja_existia: true });
    throw new ErroEstudio(503, "gravacao_falhou", "Não foi possível criar a referência.");
  }
  return json({ referencia: data, ja_existia: false });
}

const semAcento = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

async function sincronizarWorkspace(ch: Chamador, corpo: Record<string, unknown>) {
  const clientId = texto(corpo.client_id, 64);
  await garantirAcesso(ch, clientId);
  return json(await ligarReferenciasDoWorkspace(clientId));
}

/**
 * As imagens das pastas "Refer..." do Workspace (e subpastas) ligadas como referência do cliente. 17/10: a
 * pasta cujo nome cita outra marca do cliente (ex.: "Referências Design CME") liga a imagem àquela marca,
 * e a ligação antiga sem marca é corrigida (marca nunca herda de outra).
 */
async function ligarReferenciasDoWorkspace(clientId: string): Promise<{ pastas: number; imagens: number; novas: number }> {
  const { data, error } = await servico()
    .from("workspace_nodes")
    .select("id, parent_id, kind, name, mime, storage_path")
    .eq("client_id", clientId)
    .limit(5000);
  if (error) throw new ErroEstudio(503, "workspace_indisponivel", "Não foi possível ler o workspace do cliente.");
  const nos = (data as { id: string; parent_id: string | null; kind: string; name: string; mime: string | null; storage_path: string | null }[] | null) ?? [];

  // Pastas cujo nome contem "refer" (sem caixa e sem acento) e tudo abaixo delas.
  const filhos = new Map<string, typeof nos>();
  for (const n of nos) {
    if (!n.parent_id) continue;
    const lista = filhos.get(n.parent_id) ?? [];
    lista.push(n);
    filhos.set(n.parent_id, lista);
  }
  const pastas = nos.filter((n) => n.kind === "folder" && semAcento(n.name).includes("refer"));
  // A marca da pasta: o nome cita outra marca do cliente (não a principal) => as imagens dela são daquela marca.
  const outrasMarcas = (await marcasDoCliente(servico(), clientId).catch(() => [])).filter((m) => !m.principal);
  const marcaDaPasta = (nome: string): string | null => outrasMarcas.find((m) => m.nome && semAcento(nome).includes(semAcento(m.nome)))?.id ?? null;
  const imagens = new Map<string, { no: (typeof nos)[number]; marca: string | null }>();
  const visitadas = new Set<string>();
  const fila = pastas.map((p) => ({ id: p.id, marca: marcaDaPasta(p.name) }));
  while (fila.length) {
    const { id, marca } = fila.shift()!;
    if (visitadas.has(id)) continue;
    visitadas.add(id);
    for (const f of filhos.get(id) ?? []) {
      if (f.kind === "folder") fila.push({ id: f.id, marca: marcaDaPasta(f.name) ?? marca });
      else if (f.storage_path && (f.mime ?? "").startsWith("image/")) imagens.set(f.id, { no: f, marca });
    }
  }
  if (!imagens.size) return { pastas: pastas.length, imagens: 0, novas: 0 };

  // So liga: a imagem continua morando no workspace (storage_path nulo).
  const linhas = [...imagens.values()].map(({ no, marca }) => ({ client_id: clientId, origem: "workspace", workspace_node_id: no.id, ativa: true, ...(marca ? { marca_id: marca } : {}) }));
  const { data: novas, error: erroInsert } = await servico()
    .from("cliente_referencias")
    .upsert(linhas, { onConflict: "client_id,workspace_node_id", ignoreDuplicates: true })
    .select("id");
  if (erroInsert) throw new ErroEstudio(503, "gravacao_falhou", "Não foi possível ligar as referências do workspace.");
  // Ligação antiga sem marca numa pasta de outra marca: corrige (uma atualização por marca).
  const porMarca = new Map<string, string[]>();
  for (const [noId, x] of imagens) if (x.marca) porMarca.set(x.marca, [...(porMarca.get(x.marca) ?? []), noId]);
  for (const [marca, ids] of porMarca) {
    await servico().from("cliente_referencias").update({ marca_id: marca }).eq("client_id", clientId).is("marca_id", null).in("workspace_node_id", ids);
  }
  return { pastas: pastas.length, imagens: imagens.size, novas: (novas as unknown[] | null)?.length ?? 0 };
}

const ESQUEMA_LER = {
  nome: "leitura_de_referencia",
  schema: {
    type: "object",
    additionalProperties: false,
    required: ["leitura", "tags"],
    properties: {
      leitura: { type: "string" },
      tags: { type: "array", items: { type: "string" } },
    },
  },
};

const SISTEMA_LER = `Você é o leitor de referências visuais de um estúdio de direção de arte. Descreva a TÉCNICA da peça, não o assunto, para outro diretor reaproveitar sem copiar:
- leitura: em até 8 frases, composição e grid, hierarquia, tipografia (estilo, peso, caixa, escala), profundidade e planos, enquadramento e recortes, espaçamento e ritmo, luz e cor, integração entre fotografia e elementos gráficos.
- tags: de 3 a 8 palavras curtas em português (ex.: "tipografia gigante", "recorte", "fundo chapado").
Escreva sem travessão.`;

async function lerReferencia(ch: Chamador, corpo: Record<string, unknown>) {
  const id = texto(corpo.referencia_id, 64);
  if (!UUID.test(id)) throw new ErroEstudio(400, "referencia_invalida", "Referência inválida.");
  const { data } = await servico()
    .from("cliente_referencias")
    .select("id, client_id, origem, workspace_node_id, url_origem, storage_path, file_id, papel, leitura, tags")
    .eq("id", id)
    .maybeSingle();
  const ref = data as Referencia | null;
  if (!ref) throw new ErroEstudio(404, "referencia_inexistente", "Referência não encontrada.");
  await garantirAcesso(ch, ref.client_id);
  const r = await lerUmaReferencia(ref, ch.userId);
  return json({ referencia: r.atualizada, custo_usd: r.custoUsd, saldo_usd: r.saldoUsd, reserva_usada: r.reservaUsada });
}

/** Leituras por rodada da rotina (cada uma é uma chamada de visão na carteira do cliente). */
const LEITURAS_POR_RODADA = 12;
/** Abaixo disso a carteira do cliente não paga leitura automática (a tela continua lendo sob pedido). */
const SALDO_MINIMO_PARA_LER = 0.3;

/**
 * 17/10 (dono: "a pasta referências de design no Workspace: tudo que entrar lá já entra como aprendizado
 * para o design e ele já usa sem eu precisar pedir"): a cada rodada do agendamento, liga as imagens novas das
 * pastas "Refer..." de todos os clientes e lê a técnica das que ainda não foram lidas (as mais novas primeiro).
 * A imagem quebrada sai da lista (ativa = false) para não ser tentada de novo.
 */
async function referenciasAutomaticas(): Promise<{ clientes: number; novas: number; lidas: number; puladas: number }> {
  const { data: pastas } = await servico().from("workspace_nodes").select("client_id").eq("kind", "folder").ilike("name", "%refer%").not("client_id", "is", null).limit(1000);
  const clientes = [...new Set(((pastas || []) as { client_id: string }[]).map((p) => p.client_id))];
  let novas = 0;
  for (const c of clientes) {
    try {
      novas += (await ligarReferenciasDoWorkspace(c)).novas;
    } catch (e) {
      registrarFalha("estudio-arte: referências do workspace não ligadas (rotina)", e, { client_id: c });
    }
  }
  const { data: semLeitura } = await servico().from("cliente_referencias")
    .select("id, client_id, origem, workspace_node_id, url_origem, storage_path, file_id, papel, leitura, tags")
    .is("leitura", null).eq("ativa", true).order("criado_em", { ascending: false }).limit(60);
  const saldos = new Map<string, number>();
  let lidas = 0;
  let puladas = 0;
  for (const ref of (semLeitura || []) as Referencia[]) {
    if (lidas >= LEITURAS_POR_RODADA) break;
    if (!saldos.has(ref.client_id)) saldos.set(ref.client_id, await lerSaldo(ref.client_id).catch(() => 0));
    if ((saldos.get(ref.client_id) ?? 0) < SALDO_MINIMO_PARA_LER) {
      puladas += 1;
      continue;
    }
    try {
      const r = await lerUmaReferencia(ref, null);
      saldos.set(ref.client_id, r.saldoUsd);
      lidas += 1;
    } catch (e) {
      if (e instanceof ErroEstudio && (e.codigo === "referencia_quebrada" || e.codigo === "referencia_sem_arquivo" || e.codigo === "imagem_invalida")) {
        await servico().from("cliente_referencias").update({ ativa: false }).eq("id", ref.id);
      } else {
        registrarFalha("estudio-arte: leitura automática de referência falhou", e, { referencia_id: ref.id });
      }
    }
  }
  return { clientes: clientes.length, novas, lidas, puladas };
}

/** A leitura da técnica de uma referência (o leitor vê a imagem), gravada nela. Custo na carteira do cliente. */
async function lerUmaReferencia(ref: Referencia, criadoPor: string | null) {
  const imagem = await imagemDaReferencia(ref);
  if (imagem.mime === "image/gif") throw new ErroEstudio(415, "imagem_invalida", "GIF não pode ser lido. Use PNG, JPG ou WEBP.");
  const leitor = await modeloDoPapel("leitura");
  // Custo na carteira do cliente da referencia.
  const r = await chamarTexto({
    clientId: ref.client_id,
    tarefa: "leitura_referencia",
    agente: "leitor",
    modeloId: leitor.id,
    sistema: SISTEMA_LER,
    mensagens: [{ papel: "usuario", conteudo: "Leia a técnica desta referência.", imagens: [imagem] }],
    esquemaJson: ESQUEMA_LER,
    maxTokensSaida: 6_000,
    referencia: { tipo: "cliente_referencia", id: ref.id },
    criadoPor,
  });
  const l = (r.json ?? {}) as { leitura?: string; tags?: unknown };
  const leitura = texto(l.leitura, 3000);
  if (!leitura) throw new ErroEstudio(502, "leitura_vazia", "O leitor não descreveu a referência. Tente de novo.");
  const tags = Array.isArray(l.tags) ? (l.tags as unknown[]).map((x) => texto(x, 40)).filter(Boolean).slice(0, 8) : [];
  const { data: atualizada, error } = await servico()
    .from("cliente_referencias")
    .update({ leitura, tags })
    .eq("id", ref.id)
    .eq("client_id", ref.client_id)
    .select("*")
    .single();
  if (error) throw new ErroEstudio(503, "gravacao_falhou", "A leitura foi feita, mas não foi gravada.", { uso_id: r.usoId });
  return { atualizada, custoUsd: r.custoUsd, saldoUsd: r.saldoUsd, reservaUsada: r.reservaUsada ?? null };
}

/**
 * referencias { subacao: "importar_link", client_id, url, marca_id? } (dono,
 * 26/09: "subir uma referência na hora: arrastar, subir ou colar, e ele
 * reconhece"): o link colado vira referência de composição do cliente.
 * Pinterest pelo caminho de sempre; Behance pela maior imagem dos módulos do
 * projeto (ou a capa); link direto de imagem e página com og:image pela imagem
 * de capa. Só https público (sem rede interna), com teto de bytes. Sem custo.
 * Grava com origem "upload" (a restrição da tabela aceita workspace,
 * pinterest, upload e arquivo) e o link em url_origem.
 */
async function importarLink(ch: Chamador, corpo: Record<string, unknown>) {
  const clientId = texto(corpo.client_id, 64);
  await garantirAcesso(ch, clientId);
  const u = urlPublicaSegura(texto(corpo.url, 2000));
  if (!u) throw new ErroEstudio(400, "link_invalido", "Cole um link https público (Pinterest, Behance ou endereço de imagem).");
  const tipo = tipoDoLink(u);
  if (tipo === "pinterest") return await importarPinterest(ch, { ...corpo, client_id: clientId, url: u.toString() });
  const canonica = urlCanonica(u);
  const jaTinha = await referenciaPorUrl(clientId, canonica);
  if (jaTinha) return json({ referencia: jaTinha, ja_existia: true, origem: tipo });

  let bytes: Uint8Array | null = null;
  let achada: string | null = null;
  const imagemDe = async (url: string) => {
    const seguro = urlPublicaSegura(url);
    if (!seguro) return null;
    const b = await buscarLinkSeguro(seguro, MAX_BYTES_IMAGEM, "image/webp,image/png,image/jpeg;q=0.9,image/*;q=0.5");
    return b && mimeDe(b.bytes) && mimeDe(b.bytes) !== "image/gif" ? b.bytes : null;
  };
  if (tipo === "imagem") {
    bytes = await imagemDe(u.toString());
    achada = u.toString();
  }
  if (!bytes) {
    // Página (Behance ou site): a imagem vem dos módulos do projeto ou do og:image.
    const pagina = await buscarLinkSeguro(u, 2 * 1024 * 1024, "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5", true);
    if (pagina && mimeDe(pagina.bytes)) {
      bytes = mimeDe(pagina.bytes) === "image/gif" ? null : pagina.bytes;
      achada = pagina.url.toString();
    } else if (pagina) {
      const html = new TextDecoder().decode(pagina.bytes);
      const candidatas = [...(tipo === "behance" ? imagensDoBehance(html, 3) : []), ...lerMetaTags(html, pagina.url.toString()).imagens].slice(0, 4);
      for (const c of candidatas) {
        bytes = await imagemDe(c);
        if (bytes) {
          achada = c;
          break;
        }
      }
    }
  }
  if (!bytes) {
    throw new ErroEstudio(
      422,
      "link_sem_imagem",
      tipo === "behance"
        ? "O Behance não liberou a imagem deste projeto. Abra a imagem, copie o endereço dela (botão direito, Copiar endereço da imagem) e cole aqui, ou arraste a imagem."
        : tipo === "instagram"
        ? "O Instagram não libera a imagem sem login. Tire um print e cole com Ctrl+V ou arraste a imagem."
        : "Não achei uma imagem neste link. Cole o endereço da imagem, arraste o arquivo ou cole um print com Ctrl+V.",
    );
  }
  if (bytes.byteLength > MAX_BYTES_IMAGEM) throw new ErroEstudio(413, "imagem_grande_demais", "A imagem do link é grande demais.");
  const mime = mimeDe(bytes);
  if (!mime) throw new ErroEstudio(415, "imagem_invalida", "O link não trouxe uma imagem reconhecida (use JPG, PNG ou WEBP).");
  const id = crypto.randomUUID();
  const caminho = `${clientId}/referencias/link-${id}.${extensaoDe(mime)}`;
  const { error: erroUpload } = await servico().storage.from("mesa").upload(caminho, new Blob([new Uint8Array(bytes)], { type: mime }), { contentType: mime });
  if (erroUpload) throw new ErroEstudio(503, "armazenamento_falhou", "Não foi possível guardar a imagem do link.");
  const { data, error } = await servico()
    .from("cliente_referencias")
    .insert({ id, client_id: clientId, origem: "upload", url_origem: canonica, storage_path: caminho, papel: "tecnica", ativa: true, ...marcaParaGravar(await marcaDe(clientId, { marca_id: corpo.marca_id })) })
    .select("*")
    .single();
  if (error) {
    await servico().storage.from("mesa").remove([caminho]).catch(() => {});
    const outra = await referenciaPorUrl(clientId, canonica);
    if (outra) return json({ referencia: outra, ja_existia: true, origem: tipo });
    throw new ErroEstudio(503, "gravacao_falhou", "Não foi possível criar a referência.");
  }
  return json({ referencia: data, ja_existia: false, origem: tipo, imagem_de: achada });
}

/** GET de um link público com redirecionamento conferido a cada salto (só https público), tempo e teto de bytes. */
async function buscarLinkSeguro(inicial: URL, maxBytes: number, aceitar: string, cortar = false, permitir?: (url: URL) => boolean): Promise<{ url: URL; bytes: Uint8Array } | null> {
  let url: URL | null = inicial;
  for (let salto = 0; url && salto < 5; salto++) {
    if (permitir && !permitir(url)) return null;
    if (!(await hostResolvePublico(url.hostname))) return null;
    let res: Response;
    try {
      res = await fetch(url, {
        redirect: "manual",
        headers: { "User-Agent": "Mozilla/5.0 (compatible; AceleriqEstudio/1.0)", "Accept-Language": "pt-BR,pt;q=0.9", Accept: aceitar },
        signal: AbortSignal.timeout(TIMEOUT_PINTEREST_MS),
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
    const partes: Uint8Array[] = [];
    let total = 0;
    const leitor = res.body.getReader();
    try {
      for (;;) {
        const { done, value } = await leitor.read();
        if (done) break;
        if (total + value.byteLength > maxBytes) {
          await leitor.cancel().catch(() => {});
          if (!cortar) return null;
          partes.push(value.slice(0, maxBytes - total));
          total = maxBytes;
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
    return { url, bytes };
  }
  return null;
}

async function referencias(ch: Chamador, corpo: Record<string, unknown>) {
  const sub = String(corpo.subacao ?? "");
  if (sub === "importar_pinterest") return await importarPinterest(ch, corpo);
  if (sub === "importar_link") return await importarLink(ch, corpo);
  if (sub === "sincronizar_workspace") return await sincronizarWorkspace(ch, corpo);
  if (sub === "ler") return await lerReferencia(ch, corpo);
  throw new ErroEstudio(400, "subacao_desconhecida", "Subação de referências desconhecida.", {
    aceitas: ["importar_pinterest", "importar_link", "sincronizar_workspace", "ler"],
  });
}

// ------------------------------------------------------------- configurar

const ID_REFERENCIA = /^(g:)?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function idsDeReferencia(v: unknown, avisos?: string[]): string[] | undefined {
  if (v === undefined) return undefined;
  if (!Array.isArray(v)) throw new ErroEstudio(400, "referencias_invalidas", "Referências em formato inválido.");
  // 04/12/2026: até 3 (eram 4 guardadas e 2 usadas, sem aviso); a 4ª em diante fica de fora e a resposta avisa.
  const noTeto = referenciasNoTeto([...new Set(v.map((x) => texto(x, 80)).filter((x) => ID_REFERENCIA.test(x)))], MAX_REFERENCIAS);
  if (noTeto.aviso && avisos) avisos.push(noTeto.aviso);
  return noTeto.entram;
}

/** Fotos trazidas pela equipe: só do bucket mesa deste cliente, 1 fundo e até 2 elementos. */
function lerFotosLivres(v: unknown, clientId: string): FotoLivre[] {
  if (!Array.isArray(v)) throw new ErroEstudio(400, "fotos_invalidas", "Fotos em formato inválido.");
  const saida: FotoLivre[] = [];
  for (const bruto of v.slice(0, 6)) {
    const o = (bruto ?? {}) as Record<string, unknown>;
    const caminho = texto(o.caminho, 300);
    const papel = o.papel === "fundo" ? "fundo" : o.papel === "elemento" ? "elemento" : null;
    if (!papel || !caminho.startsWith(`${clientId}/`) || caminho.indexOf("..") >= 0) {
      throw new ErroEstudio(400, "foto_invalida", "Foto fora da pasta deste cliente ou sem papel (fundo ou elemento).");
    }
    if (papel === "fundo" && saida.some((f) => f.papel === "fundo")) continue;
    if (papel === "elemento" && saida.filter((f) => f.papel === "elemento").length >= 2) continue;
    const nota = texto(o.nota, 200);
    saida.push(nota ? { caminho, papel, nota } : { caminho, papel });
    // Pessoa ou produto sem fundo (Tirar fundo no Estúdio): entra pelo modo recorte.
    if (papel === "elemento" && o.recortada === true) saida[saida.length - 1].recortada = true;
    // Frente RO: "Usar o rosto" (só a identidade, cena nova). Sem o campo: exata. Recorte é sempre exato.
    const uso = lerUso(o.uso);
    if (uso === "rosto" && !saida[saida.length - 1].recortada) {
      saida[saida.length - 1].uso = "rosto";
      saida[saida.length - 1].uso_por = lerQuemEscolheu(o.uso_por) || "equipe";
    } else if (uso === "exata" && lerQuemEscolheu(o.uso_por) && lerQuemEscolheu(o.uso_por) !== "equipe") {
      // Exata escolhida pelo Jev ou pela regra fica marcada (a tela mostra quem decidiu).
      saida[saida.length - 1].uso = "exata";
      saida[saida.length - 1].uso_por = lerQuemEscolheu(o.uso_por) as "jev" | "regra";
    }
  }
  return saida;
}

/**
 * configurar { trabalho_id, conjunto?, card? }: escolhas da tela, sem custo.
 * Conjunto: referências, carrossel contínuo, formato e a logo do kit
 * (logo_escolhida: auto, principal ou alternativa). Lâmina: fotos reais do
 * acervo, referências próprias, a logo (logo; null volta para a do conjunto)
 * e o texto exato (os blocos acompanham o texto).
 */
async function configurar(ch: Chamador, corpo: Record<string, unknown>) {
  const t = await trabalhoComAcesso(ch, texto(corpo.trabalho_id, 64));
  if (estaEntregue(t)) {
    throw erroTrabalhoEntregue();
  }
  const conjunto = (corpo.conjunto && typeof corpo.conjunto === "object" ? corpo.conjunto : null) as Record<string, unknown> | null;
  const cardPedido = (corpo.card && typeof corpo.card === "object" ? corpo.card : null) as Record<string, unknown> | null;
  if (!conjunto && !cardPedido) throw new ErroEstudio(400, "nada_para_configurar", "Nada para mudar.");

  const avisosDasReferencias: string[] = [];
  const refsConjunto = conjunto ? idsDeReferencia(conjunto.referencias_ids, avisosDasReferencias) : undefined;
  // Logo do kit para o conjunto (null ou "auto": a que contrasta com o fundo).
  let logoConjunto: EscolhaDaLogo | undefined;
  if (conjunto && conjunto.logo_escolhida !== undefined) {
    const e = conjunto.logo_escolhida === null ? "auto" : escolhaDaLogo(conjunto.logo_escolhida);
    if (!e) throw new ErroEstudio(400, "logo_invalida", "Logo inválida. Use auto, principal ou alternativa.");
    logoConjunto = e;
  }
  // Frente E: fidelidade à referência do conjunto (null volta para Idêntica) e os papéis dos quadros de uma referência prancha.
  let fidelidadeConjunto: FidelidadeDaReferencia | null | undefined;
  if (conjunto && conjunto.fidelidade_referencia !== undefined) {
    fidelidadeConjunto = conjunto.fidelidade_referencia === null ? null : fidelidadeDaReferencia(conjunto.fidelidade_referencia);
    if (conjunto.fidelidade_referencia !== null && !fidelidadeConjunto) throw new ErroEstudio(400, "fidelidade_invalida", "Fidelidade inválida. Use estilo, identica, proxima, inspirada ou criativa.");
  }
  let pranchaPedida: { refId: string; papeis: PapelDoQuadro[] | null } | undefined;
  if (conjunto && conjunto.prancha && typeof conjunto.prancha === "object") {
    const p = conjunto.prancha as Record<string, unknown>;
    const refId = texto(p.referencia_id, 80);
    if (!refId || !(UUID.test(refId) || (refId.startsWith("g:") && UUID.test(refId.slice(2))))) throw new ErroEstudio(400, "referencia_invalida", "Referência inválida.");
    pranchaPedida = { refId, papeis: p.papeis === null ? null : papeisDaEquipe(p.papeis) };
  }
  // Frente R (26/09): "Adaptar conteúdo à copy" (true volta ao padrão, que é ligado) e o rosto escolhido (null tira).
  const adaptarConteudo = conjunto && typeof conjunto.adaptar_conteudo_a_copy === "boolean" ? conjunto.adaptar_conteudo_a_copy : undefined;
  let rostoPedido: RostoEscolhido | null | undefined;
  if (conjunto && conjunto.rosto !== undefined) {
    rostoPedido = conjunto.rosto === null ? null : normalizarRosto(conjunto.rosto, t.client_id);
    if (conjunto.rosto !== null && !rostoPedido) throw new ErroEstudio(400, "rosto_invalido", "Rosto inválido. Escolha um rosto do cliente, da equipe ou fotos desta pasta.");
    // Frente R2: fotos escolhidas nas pastas ou nos clones são conferidas já ao salvar (clone só com autorização válida).
    if (rostoPedido && rostoPedido.fonte === "escolhidas" && !(await fotosDoRostoEscolhido(t, rostoPedido).catch((e) => (registrarFalha("estudio-arte: fotos do rosto não lidas", e, { trabalho_id: t.id }), [] as FotoDoRosto[]))).length) {
      throw new ErroEstudio(409, "rosto_indisponivel", "Nenhuma das fotos escolhidas está disponível (apagada ou sem autorização válida). Escolha outras.");
    }
  }
  const infinito = conjunto && typeof conjunto.carrossel_infinito === "boolean" ? conjunto.carrossel_infinito : undefined;
  // Formato do post orgânico (4:5, 3:4, 1:1 ou 9:16), para o conjunto inteiro. O anúncio tem formato por card.
  let formatoNovo: FormatoDoPost | undefined;
  if (conjunto && conjunto.formato !== undefined) {
    if (ehAds(t)) throw new ErroEstudio(409, "formato_do_anuncio", "O formato do criativo de anúncio é escolhido na Mesa Ads.");
    if (FORMATOS_DO_POST.indexOf(conjunto.formato as FormatoDoPost) < 0) {
      throw new ErroEstudio(400, "formato_invalido", `Formato inválido. Use: ${FORMATOS_DO_POST.join(", ")}.`);
    }
    formatoNovo = conjunto.formato as FormatoDoPost;
  }

  let ordem: number | null = null;
  let imagens: string[] | undefined;
  let refsCard: string[] | undefined;
  let novoTexto: string | undefined;
  let fotosLivres: FotoLivre[] | undefined;
  // Logo da lâmina: null tira a escolha (a lâmina segue a do conjunto).
  let logoCard: EscolhaDaLogo | null | undefined;
  // Fidelidade da lâmina (frente E): null tira a escolha (a lâmina segue o padrão do trabalho).
  let fidelidadeCard: FidelidadeDaReferencia | null | undefined;
  // Frente RO: uso da foto do acervo desta lâmina ("exata" ou "rosto"; null volta ao padrão, exata).
  let usoAcervoCard: UsoDaFoto | null | undefined;
  if (cardPedido) {
    ordem = lerOrdem(cardPedido);
    cardDaDirecao(t, ordem);
    if (cardPedido.imagens_ids !== undefined) {
      if (!Array.isArray(cardPedido.imagens_ids)) throw new ErroEstudio(400, "imagens_invalidas", "Fotos em formato inválido.");
      // Só fotos do acervo deste cliente.
      imagens = (await imagensDoAcervo(t.client_id, (cardPedido.imagens_ids as unknown[]).map((x) => texto(x, 64)))).map((a) => a.id).slice(0, 1);
    }
    refsCard = idsDeReferencia(cardPedido.referencias_ids, avisosDasReferencias);
    if (cardPedido.fotos_livres !== undefined) fotosLivres = lerFotosLivres(cardPedido.fotos_livres, t.client_id);
    if (cardPedido.logo !== undefined) {
      logoCard = cardPedido.logo === null ? null : escolhaDaLogo(cardPedido.logo);
      if (cardPedido.logo !== null && !logoCard) throw new ErroEstudio(400, "logo_invalida", "Logo inválida. Use auto, principal ou alternativa.");
    }
    if (cardPedido.fidelidade_referencia !== undefined) {
      fidelidadeCard = cardPedido.fidelidade_referencia === null ? null : fidelidadeDaReferencia(cardPedido.fidelidade_referencia);
      if (cardPedido.fidelidade_referencia !== null && !fidelidadeCard) throw new ErroEstudio(400, "fidelidade_invalida", "Fidelidade inválida. Use estilo, identica, proxima, inspirada ou criativa.");
    }
    if (cardPedido.uso_do_acervo !== undefined) {
      usoAcervoCard = cardPedido.uso_do_acervo === null ? null : lerUso(cardPedido.uso_do_acervo);
      if (cardPedido.uso_do_acervo !== null && !usoAcervoCard) throw new ErroEstudio(400, "uso_invalido", "Uso da foto inválido. Use exata ou rosto.");
    }
    if (cardPedido.texto_exato !== undefined) {
      novoTexto = texto(cardPedido.texto_exato, 1200);
      if (!novoTexto) throw new ErroEstudio(400, "texto_vazio", "O texto da lâmina não pode ficar vazio.");
    }
  }

  const gravado = await mutarTrabalho(t.id, (x) => {
    const cards = x.direcao.cards.map((c) => {
      if (c.ordem !== ordem) return c;
      const mudou: CardDirecao = { ...c };
      if (imagens !== undefined) mudou.imagens_ids = imagens;
      if (refsCard !== undefined) mudou.referencias_ids = refsCard;
      if (fotosLivres !== undefined) mudou.fotos_livres = fotosLivres;
      if (fidelidadeCard === null) delete mudou.fidelidade_referencia;
      else if (fidelidadeCard !== undefined) mudou.fidelidade_referencia = fidelidadeCard;
      if (logoCard === null) delete mudou.logo;
      else if (logoCard !== undefined) mudou.logo = logoCard;
      if (usoAcervoCard === null || usoAcervoCard === "exata") {
        delete mudou.uso_do_acervo;
        delete mudou.uso_do_acervo_por;
      } else if (usoAcervoCard === "rosto") {
        mudou.uso_do_acervo = "rosto";
        mudou.uso_do_acervo_por = "equipe";
      }
      if (novoTexto !== undefined && novoTexto !== c.texto_exato) {
        mudou.texto_exato = novoTexto;
        mudou.blocos = blocosDoTexto(novoTexto, c.funcao);
      }
      return mudou;
    });
    // Frente R: ligado é o padrão (sem o campo); rosto null tira a escolha.
    const direcaoAntes: Direcao = { ...x.direcao };
    if (adaptarConteudo === true) delete direcaoAntes.adaptar_conteudo_a_copy;
    if (rostoPedido === null) delete direcaoAntes.rosto;
    return {
      direcao: {
        ...direcaoAntes,
        cards,
        ...(adaptarConteudo === false ? { adaptar_conteudo_a_copy: false } : {}),
        ...(rostoPedido ? { rosto: rostoPedido } : {}),
        ...(refsConjunto !== undefined ? { referencias_ids: refsConjunto } : {}),
        // Ligar, desligar ou pedir para refazer apaga o panorama (e sobe a geração:
        // um trecho que termina depois é descartado): o próximo gerar faz outro.
        ...(infinito !== undefined ? { carrossel_infinito: infinito && cards.length > 1 && !ehAds(x), panorama: panoramaApagado(x.direcao.panorama) } : {}),
        ...(conjunto && conjunto.refazer_fundo === true ? { panorama: panoramaApagado(x.direcao.panorama) } : {}),
        // Formato novo: as lâminas já geradas ficam nas versões; a entrega pede gerar de novo as que não estão nele.
        ...(formatoNovo !== undefined ? { formato: formatoNovo } : {}),
        // Logo do kit escolhida para o conjunto: vale na próxima geração (as versões ficam).
        ...(logoConjunto !== undefined ? { logo_escolhida: logoConjunto } : {}),
        // Frente E: fidelidade padrão do trabalho (null = Idêntica) e papéis dos quadros de uma prancha (null tira o ajuste).
        ...(fidelidadeConjunto !== undefined ? { fidelidade_referencia: fidelidadeConjunto } : {}),
        ...(pranchaPedida !== undefined ? { pranchas: pranchasComAjuste(x.direcao.pranchas, pranchaPedida.refId, pranchaPedida.papeis) } : {}),
      },
    };
  });
  return json({ trabalho: gravado, ...(avisosDasReferencias.length ? { avisos_das_referencias: avisosDasReferencias } : {}) });
}

// ------------------------------------------------------------- reabrir

/**
 * reabrir { trabalho_id, motivo? } (pedido do dono em 25/09: "trabalho já foi
 * entregue, foi reprovado: tem que ter a opção de refazer, corrigir"): o
 * trabalho entregue (ou agendado) volta para edição no mesmo lugar, com as
 * mesmas lâminas e todas as versões; a próxima entrega sobe a rodada e vira
 * arquivo novo em Arquivos (a entrega anterior fica lá e no histórico
 * direcao.reaberturas). Sem custo. Reprovado continua marcado reprovado (o
 * pedido do cliente aparece na tela); aprovado, agendado ou aguardando volta a
 * "sem envio": a arte nova passa de novo pela aprovação. O post já agendado
 * na Agenda continua com a arte anterior até a nova ser aprovada.
 */
async function reabrir(ch: Chamador, corpo: Record<string, unknown>) {
  const t = await trabalhoComAcesso(ch, texto(corpo.trabalho_id, 64));
  if (!estaEntregue(t)) return json({ trabalho: t, ja_aberto: true, custo_usd: 0 });
  const motivo = texto(corpo.motivo, 1000) || null;
  const agendado = t.entrega_status === "agendado" || t.entrega_status === "aprovado";
  const gravado = await mutarTrabalho(t.id, (x) => {
    const rodada = Math.max(1, Number(x.entrega_rodada) || 1);
    const historico: Reabertura = {
      em: new Date().toISOString(),
      por: ch.userId,
      motivo,
      rodada_anterior: rodada,
      file_ids: ehAds(x) ? (x.direcao.entrega_ads?.file_ids ?? []) : x.file_ids ?? [],
      entrega_status: x.entrega_status ?? null,
      versoes: x.direcao.cards.map((c) => ({ ordem: c.ordem, versao: versaoAtual(x, c.ordem)?.versao ?? 0 })),
    };
    const completo = x.direcao.cards.length > 0 && x.direcao.cards.every((c) => x.cards.some((v) => v.ordem === c.ordem));
    return {
      // 14/11/2026: reabrir não gera nada; com lâmina faltando o trabalho fica "dirigido" (não "gerando").
      status: completo ? "pronto" : "dirigido",
      entrega_rodada: rodada + 1,
      entrega_status: x.entrega_status === "reprovado" ? "reprovado" : null,
      ...(motivo ? { entrega_aviso: motivo } : {}),
      direcao: {
        ...x.direcao,
        reaberturas: [...(x.direcao.reaberturas ?? []), historico].slice(-20),
        // O criativo de anúncio entrega de novo com a rodada nova (a chave de idempotência muda).
        ...(ehAds(x) ? { entrega_ads: null } : {}),
      },
    };
  });
  return json({
    trabalho: gravado,
    reaberto: true,
    rodada: Math.max(1, Number(gravado.entrega_rodada) || 1),
    aviso: agendado
      ? "O post já aprovado continua na Agenda com a arte anterior até a nova ser entregue e aprovada."
      : null,
    custo_usd: 0,
  });
}

// ------------------------------------------------ conversa com o diretor

/**
 * Conversa do diretor de arte com a equipe dentro do Estúdio (pedido do dono
 * em 24/09). Uma conversa por trabalho em agente_conversas (agente
 * diretor_arte, referencia_tipo 'estudio_trabalho', referencia_id = id do
 * trabalho), lida direto pela tela. estudio_trabalhos.conversa_id continua
 * vazio de propósito: o CardDoEstudio lê os pedidos de ajuste por ele.
 */
const REFERENCIA_DA_CONVERSA = "estudio_trabalho";
const MAX_HISTORICO_CONVERSA = 12;

function pedidoDoAnexo(anexos: unknown): PedidoConfirmado | null {
  const anexo = Array.isArray(anexos) && anexos.find((a) => a?.tipo === "pedido_para_geracao");
  return anexo ? lerPedidoConfirmado(anexo.pedido) : null;
}

/** A mensagem inteira só pode acompanhar mudanças de um alvo inequívoco. */
function alvoDasMudancas(mudancas: MudancaProposta[]): "conjunto" | number | null {
  const alvos = new Set(mudancas.map((m) => m.alvo === "conjunto" ? "conjunto" as const : m.ordem));
  return alvos.size === 1 ? [...alvos][0] : null;
}

function confirmarPedidoNaDirecao(
  direcao: Direcao,
  pedido: PedidoConfirmado | null,
  alvo: "conjunto" | number[],
): Direcao {
  if (!pedido) return direcao;
  if (alvo === "conjunto") {
    return (direcao.pedido_confirmado?.em ?? 0) > pedido.em ? direcao : { ...direcao, pedido_confirmado: pedido };
  }
  const afetam = direcao.cards.filter((card) => alvo.includes(card.ordem) &&
    (pedidoConfirmadoDaLamina(card.pedido_confirmado, direcao.pedido_confirmado)?.em ?? 0) <= pedido.em);
  const literais = aplicarCopyLiteral(afetam, copyDoPedido(pedido.texto).copy, blocosDoTexto).cards;
  return {
    ...direcao,
    cards: direcao.cards.map((card) => {
      const mudou = literais.find((c) => c.ordem === card.ordem);
      return mudou ? { ...mudou, pedido_confirmado: pedido } : card;
    }),
  };
}

type ResultadoDaAplicacao = { direcao: Direcao; afetadas: number[]; fundoApagado: boolean; textoMudou: number[] };

type LinhaDaMensagem = { id: string; conversa_id: string; client_id: string; papel: string; conteudo: string; anexos: unknown; criado_em: string };

/** Conversa do trabalho (a mais recente); com `criar`, abre uma se não houver. */
async function conversaDoTrabalho(t: Trabalho, criadoPor: string | null, criar: boolean): Promise<string | null> {
  const { data, error } = await servico()
    .from("agente_conversas")
    .select("id")
    .eq("client_id", t.client_id)
    .eq("agente", "diretor_arte")
    .eq("referencia_tipo", REFERENCIA_DA_CONVERSA)
    .eq("referencia_id", t.id)
    .is("arquivada_em", null)
    .order("criado_em", { ascending: false })
    .limit(1);
  if (error) throw new ErroEstudio(503, "conversa_indisponivel", "Não foi possível ler a conversa com o diretor.");
  const achada = ((data as { id: string }[] | null) ?? [])[0];
  if (achada) return achada.id;
  if (!criar) return null;
  const { data: nova, error: erroNova } = await servico()
    .from("agente_conversas")
    .insert({ client_id: t.client_id, agente: "diretor_arte", referencia_tipo: REFERENCIA_DA_CONVERSA, referencia_id: t.id, criado_por: criadoPor })
    .select("id")
    .single();
  if (erroNova || !nova) throw new ErroEstudio(503, "conversa_nao_criada", "Não foi possível abrir a conversa com o diretor.");
  return (nova as { id: string }).id;
}

/** Grava mensagens em ordem (criado_em crescente) e devolve os ids na mesma ordem. */
async function gravarMensagens(
  conversaId: string,
  clientId: string,
  msgs: { papel: "usuario" | "agente" | "sistema"; conteudo: string; anexos?: unknown[]; uso_id?: string | null }[],
): Promise<string[]> {
  const base = Date.now();
  const linhas = msgs.map((m, i) => ({
    conversa_id: conversaId,
    client_id: clientId,
    criado_em: new Date(base + i).toISOString(),
    papel: m.papel,
    conteudo: m.conteudo.slice(0, 20000),
    anexos: m.anexos ?? [],
    uso_id: m.uso_id || null,
  }));
  const { data, error } = await servico().from("agente_mensagens").insert(linhas).select("id, criado_em");
  if (error) {
    // A resposta já foi cobrada: a tela recebe a resposta mesmo sem o histórico gravado.
    console.error("estudio-arte: mensagens nao gravadas", { conversa_id: conversaId, code: error.code });
    return [];
  }
  return ((data as { id: string; criado_em: string }[] | null) ?? [])
    .slice()
    .sort((a, b) => (a.criado_em < b.criado_em ? -1 : 1))
    .map((m) => m.id);
}

/** Resumo curto da última conferência, para o diretor saber o que está errado na arte. */
function resumoDaConferencia(v: VersaoCard | null): Record<string, unknown> | null {
  if (!v) return null;
  const c = v.verificacao as Verificacao | VerificacaoPendente;
  if (!c || (c as VerificacaoPendente).pendente) return { pendente: true };
  const ver = c as Verificacao;
  const nota = (n: NotaJev | null | undefined) => (n && "nota" in n ? n.nivel : null);
  return {
    ortografia_ok: ver.ortografia_ok,
    faltando: ver.faltando?.slice(0, 8) ?? [],
    sobrando: ver.sobrando?.slice(0, 8) ?? [],
    logo_ok: ver.logo_ok ?? null,
    identidade: nota(ver.identidade),
    // Frente AG: o aviso da navegação do carrossel (indicador ou ícones que não vieram).
    navegacao: ver.navegacao && "aviso" in ver.navegacao ? ver.navegacao.aviso : null,
    descricao_visual: texto(ver.descricao_visual, 400) || null,
    motivos_da_autocorrecao: ver.autocorrecao?.precisa ? ver.autocorrecao.motivos : [],
  };
}

/** Lâminas em que o texto vai direto na cena (sem caixa): foto real, contínuo ou regra da marca. */
function laminasSemCaixa(t: Trabalho, kit: Kit): Set<number> {
  const todas = regraProibeCaixa(kit?.regras);
  const continuo = !ehAds(t) && !!t.direcao.carrossel_infinito && totalCards(t) > 1;
  const saida = new Set<number>();
  for (const c of t.direcao.cards) {
    // Frente RO: a foto em "Usar o rosto" não é cena fixa (o gerador cria a cena); só a exata tira a caixa.
    const fotoReal = (!!c.imagens_ids?.length && usoDoAcervo(c) === "exata") || (c.fotos_livres ?? []).some((f) => f.papel === "fundo" && usoDaFotoLivre(f) === "exata");
    if (todas || fotoReal || continuo) saida.add(c.ordem);
  }
  return saida;
}

function hexDaPaleta(kit: Kit): string[] {
  const p = (kit as { paleta?: unknown } | null)?.paleta;
  return (Array.isArray(p) ? (p as { hex?: string }[]) : [])
    .map((x) => String(x?.hex || "").trim().toUpperCase())
    .filter((h) => /^#[0-9A-F]{6}$/.test(h));
}

/**
 * Apelidos das fotos para a conversa com o diretor (frente AG): F1, F2... as
 * fotos do pedido da arte rápida (o mesmo código que a equipe viu), A1, A2...
 * as do acervo. `apelidos` traduz o apelido (maiúsculo) para o valor gravado
 * (id do acervo ou "pedido:<caminho>"); `rotuloDoValor` mostra a foto na tela.
 */
function apelidosDasFotos(arte: ArteRapida | null, acervo: ImagemAcervo[]) {
  const apelidos: Record<string, string> = {};
  const rotuloDoValor: Record<string, string> = {};
  const fotosDoPedido: { apelido: string; nome: string; valor: string }[] = [];
  for (const f of (arte?.arquivos ?? []).filter((a) => a.papel === "foto" || a.papel === "rosto")) {
    const valor = f.imagem_id ? f.imagem_id : f.caminho ? `${PREFIXO_FOTO_DO_PEDIDO}${f.caminho}` : "";
    if (!valor || !f.codigo) continue;
    const apelido = f.codigo.toUpperCase();
    apelidos[apelido] = valor;
    rotuloDoValor[valor] = `${apelido} (${texto(f.nome, 60)})`;
    fotosDoPedido.push({ apelido, nome: texto(f.nome, 80), valor });
  }
  acervo.forEach((a, i) => {
    const apelido = `A${i + 1}`;
    apelidos[apelido] = a.id;
    if (!rotuloDoValor[a.id]) rotuloDoValor[a.id] = `${apelido} (${texto(a.nome, 60)})`;
  });
  return { apelidos, rotuloDoValor, fotosDoPedido };
}

/**
 * conversar { trabalho_id, mensagem, ordem? }: o diretor de arte lê o
 * conteúdo inteiro do trabalho (conceito, fio visual, lâminas com texto
 * exato, layout, fotos reais, referências, conferências), a marca e o acervo,
 * olha a versão atual da lâmina em foco (quando o modelo aceita imagem) e
 * responde conversando, com até 6 `mudancas` estruturadas que a equipe aplica
 * com um clique (aplicar_mudancas). Nada muda no trabalho aqui: só a conversa
 * é gravada. O texto exato só entra nas mudanças quando a mensagem pede.
 */
async function conversar(ch: Chamador, corpo: Record<string, unknown>) {
  const t = await trabalhoComAcesso(ch, texto(corpo.trabalho_id, 64));
  // 04/12/2026: a mensagem inteira, multilinha (era cortada calada em 2.000); acima do teto, erro claro.
  const mensagem = pedidoIntegral(corpo.mensagem);
  const erroDaMensagem = erroDoTamanhoDoPedido(mensagem, MAX_CHARS_DO_PEDIDO_INTEGRAL, "A mensagem");
  if (erroDaMensagem) throw new ErroEstudio(400, "pedido_longo_demais", erroDaMensagem, { limite: MAX_CHARS_DO_PEDIDO_INTEGRAL });
  const pedidoAtual = { texto: mensagem, em: Date.now() };
  // Frente RO, fase 2: imagens anexadas na conversa (colar, arrastar, acervo, câmera), com o papel ou em Automático.
  const anexosDaConversa = normalizarAnexos(corpo.imagens, t.client_id);
  if (!mensagem && !anexosDaConversa.length) throw new ErroEstudio(400, "mensagem_vazia", "Escreva o que você quer mudar ou perguntar ao diretor.");
  if (!t.direcao.cards.length) throw new ErroEstudio(409, "trabalho_sem_direcao", "Este trabalho ainda não tem direção de arte. Prepare a direção antes de conversar.");
  const total = totalCards(t);
  const ordemPedida = Number(corpo.ordem);
  // Frente AG: arte de uma lâmina só está sempre em foco (o diretor olha a imagem dela).
  const emFoco = Number.isInteger(ordemPedida) && t.direcao.cards.some((c) => c.ordem === ordemPedida)
    ? ordemPedida
    : t.direcao.cards.length === 1
      ? t.direcao.cards[0].ordem
      : null;
  const arteRapida = arteRapidaDa(t.direcao);
  // 02/10 (dono: "pedi para mudar TODO o conteúdo e ele só acrescentou um card igual"): a intenção de conteúdo em
  // código (reescrever tudo, uma lâmina, adicionar, tirar, reordenar) e o comando de fidelidade da arte rápida.
  const intencao = intencaoDeConteudo(mensagem);
  const fidelidadePedida = arteRapida ? fidelidadeNaMensagem(mensagem) : null;
  // Núcleo comum (lote B): consultar antes de responder (o Jev escolhe as leituras; o código lê do cliente do trabalho).
  const cobrarDoDiretor = (j: Parameters<typeof cobrarJev>[0]) => cobrarJev(j, { clientId: t.client_id, tarefa: "estudio", referencia: { tipo: REFERENCIA_DA_CONVERSA, id: t.id }, criadoPor: ch.userId });
  const previasP = prepararNucleo(servico(), { clientId: t.client_id, pedido: mensagem, agente: "estúdio (diretor de arte)", ignorar: ["ler_agenda"], cobrar: cobrarDoDiretor });
  const reescreverTudo = intencao === "reescrever_tudo" || !!fidelidadePedida;
  const textoPodeMudar = pedidoMexeNoTexto(mensagem) || reescreverTudo || intencao === "reescrever_lamina" || intencao === "adicionar_lamina";
  // Frente RO, fase 2: imagem sem texto vira uma pergunta curta (sem custo): o que fazer com ela.
  if (!mensagem) {
    const pergunta = perguntaSobreImagens({ quantas: anexosDaConversa.length, emFoco });
    const conversaNova = await conversaDoTrabalho(t, ch.userId, true);
    const imagensDaMensagem = { tipo: "imagens_da_conversa", imagens: anexosDaConversa };
    const [, idDaPergunta] = await gravarMensagens(conversaNova!, t.client_id, [
      { papel: "usuario", conteudo: anexosDaConversa.length === 1 ? "(uma imagem anexada)" : `(${anexosDaConversa.length} imagens anexadas)`, anexos: [{ tipo: "pedido", em_foco: emFoco }, imagensDaMensagem] },
      { papel: "agente", conteudo: pergunta.pergunta, anexos: [pergunta, imagensDaMensagem] },
    ]);
    return json({ trabalho_id: t.id, conversa_id: conversaNova, mensagem_id: idDaPergunta ?? null, resposta: pergunta.pergunta, mudancas: [], avisos: [], acao: null, pergunta, em_foco: emFoco, custo_usd: 0 });
  }
  // Frente RO, fase 2: entender (Jev), as regras que a equipe ensinou e as imagens anexadas, em paralelo com a leitura.
  const laminasParaEntender: LaminaParaEntender[] = t.direcao.cards.map((c) => ({
    ordem: c.ordem,
    funcao: c.funcao,
    texto: c.texto_exato,
    cena: (c.layout && typeof (c.layout as { imagem?: unknown }).imagem === "string" ? (c.layout as { imagem: string }).imagem : null) || c.ilustracao || null,
  }));
  const entendimentoP = entenderOPedido(t, mensagem, laminasParaEntender, emFoco, ch.userId);
  const marcaDoTrabalhoP = marcaDe(t.client_id, t).catch(nuloComLog("estudio-arte: marca do trabalho não lida (conversa)", { trabalho_id: t.id }));
  const regrasP = marcaDoTrabalhoP.then((m) => regrasDaMesa(servico() as never, { clientId: t.client_id, mesa: "estudio", marcaId: m ? m.id : null }));
  // Frente SPP: o Jev escolhe o método da casa do diretor em paralelo com as leituras (nunca lança).
  const spP = superpoderesPara(servico(), { agente: "estudio.conversa", pedido: mensagem });
  const anexosLidosP = anexosDaConversa.length ? abrirAnexos(t, anexosDaConversa) : Promise.resolve([] as ImagemEntrada[]);
  // Recusa (arquivo quebrado) só é lida mais adiante: marcada como tratada para o Deno não derrubar a função antes.
  anexosLidosP.catch(() => undefined);

  const conversaExistente = await conversaDoTrabalho(t, ch.userId, false);
  const idsDasFotos = t.direcao.cards.flatMap((c) => c.imagens_ids ?? []);
  const idsDasReferencias = [...new Set([...(t.direcao.referencias_ids ?? []), ...t.direcao.cards.flatMap((c) => c.referencias_ids ?? [])])].slice(0, 12);
  const [kit, fontes, memoria, acervo, fotosEmUso, prompt, refsEscolhidas, refsDoCliente, campanha, item, historico, modelo] = await Promise.all([
    lerKit(t.client_id, t),
    lerFontes(t.client_id, t),
    memoriaDoDiretor(t.client_id),
    marcaDe(t.client_id, t).then((m) => lerAcervo(t.client_id, 30, m)).catch((e) => (registrarFalha("estudio-arte: marca do acervo não lida (vale o acervo inteiro)", e, { trabalho_id: t.id }), lerAcervo(t.client_id, 30))),
    imagensDoAcervo(t.client_id, idsDasFotos),
    // Sem o prompt global ativo a conversa ainda ajuda: a base de conhecimento vale.
    promptDoDiretor(t.client_id).catch((e) => (registrarFalha("estudio-arte: prompt do diretor não lido (conversa)", e, { trabalho_id: t.id }), "")),
    idsDasReferencias.length ? referenciasPorId(t.client_id, idsDasReferencias) : Promise.resolve([] as Referencia[]),
    // Frente SYNC: só as referências da marca do trabalho (a CME não conversa com as da Acerbi).
    marcaDoTrabalhoP.then((m) =>
      filtrarReferenciasDaMarca(
        servico()
          .from("cliente_referencias")
          .select("id, papel, leitura, tags")
          .eq("client_id", t.client_id)
          .eq("ativa", true)
          .not("leitura", "is", null),
        m,
      )
        .order("criado_em", { ascending: false })
        .limit(8)
    ),
    t.direcao.campanha_id ? lerCampanha(t.client_id, t.direcao.campanha_id) : Promise.resolve(null),
    t.task_id ? lerItemDaAgenda(t.task_id).catch(nuloComLog("estudio-arte: item da agenda não lido (conversa)", { trabalho_id: t.id })) : Promise.resolve(null),
    conversaExistente
      ? servico().from("agente_mensagens").select("papel, conteudo, anexos").eq("conversa_id", conversaExistente).order("criado_em", { ascending: false }).limit(MAX_HISTORICO_CONVERSA)
      : Promise.resolve({ data: [] }),
    modeloDoPapel("diretor_arte"),
  ]);
  const marca = await marcaDoCliente(t.client_id, kit, fontes, t);
  const semCaixa = laminasSemCaixa(t, kit);
  const fotoPorId = new Map<string, ImagemAcervo>();
  for (const a of [...acervo, ...fotosEmUso]) fotoPorId.set(a.id, a);
  // Frente AG: fotos por apelido (F1, F2 do pedido; A1, A2 do acervo). O modelo nunca recebe nem devolve id
  // (agente-uuid-transposto); "troca a foto pela segunda" vira F2 e o servidor traduz.
  const { apelidos, rotuloDoValor, fotosDoPedido } = apelidosDasFotos(arteRapida, [...acervo, ...fotosEmUso.filter((f) => !acervo.some((a) => a.id === f.id))]);
  // Frente RO, fase 2: as imagens anexadas na conversa viram N1, N2... (a foto de uma lâmina pelo apelido).
  anexosDaConversa.forEach((a, i) => {
    const valor = a.imagem_id ? a.imagem_id : `${PREFIXO_FOTO_DO_PEDIDO}${a.caminho}`;
    const apelido = `N${i + 1}`;
    apelidos[apelido] = valor;
    rotuloDoValor[valor] = `${apelido} (${texto(a.nome, 60)})`;
    fotosDoPedido.push({ apelido, nome: texto(a.nome, 80), valor });
  });
  const rotuloDaFoto = (c: CardDirecao) => {
    const id = (c.imagens_ids ?? [])[0];
    if (id) return rotuloDoValor[id] || "foto do acervo";
    const fundo = (c.fotos_livres ?? []).filter((f) => f.papel === "fundo")[0];
    if (fundo) return rotuloDoValor[`${PREFIXO_FOTO_DO_PEDIDO}${fundo.caminho}`] || "foto enviada pela equipe";
    return "cena desenhada, sem foto real";
  };

  const laminas = t.direcao.cards.slice().sort((a, b) => a.ordem - b.ordem).map((bruto) => {
    const c = comLayout(bruto, total);
    const versoes = t.cards.filter((v) => v.ordem === c.ordem);
    const atual = versaoAtual(t, c.ordem);
    const ultimoAjuste = versoes.filter((v) => v.origem === "ajuste" && v.instrucao).sort((a, b) => b.versao - a.versao)[0];
    const foto = (c.imagens_ids ?? []).map((id) => fotoPorId.get(id)).find(Boolean);
    return {
      ordem: c.ordem,
      funcao: c.funcao,
      formato: c.formato ?? null,
      texto_exato: c.texto_exato,
      blocos: c.blocos ?? [],
      layout: c.layout,
      evitar: c.evitar || null,
      foto_real: foto || (c.fotos_livres ?? []).some((f) => f.papel === "fundo") ? { apelido: rotuloDaFoto(c), resumo: foto ? resumoDaFoto(foto) : null, uso: usoDaFotoNaLamina(c) } : null,
      fotos_da_equipe: (c.fotos_livres ?? []).map((f) => ({ papel: f.papel, nota: f.nota ?? null, uso: usoDaFotoLivre(f) })),
      // Biblioteca disponível no Profile; nenhuma destas fontes entra na geração automaticamente.
      fontes_reais: ((c as CardDirecao & { fontes_reais?: FonteRealDoDiretor[] }).fontes_reais || []).map((f) => ({ nome: f.nome, tipo: f.tipo, fonte_url: f.fonte_url, licenca: f.licenca, autor: f.autor })),
      referencias_proprias: (c.referencias_ids ?? []).length,
      leva_logo: levaLogo(t, c.ordem),
      // Frente AG: o que está escrito hoje na arte (lido na conferência), sem as letras da logo.
      texto_lido_na_arte: atual && !(atual.verificacao as VerificacaoPendente)?.pendente ? texto((atual.verificacao as Verificacao).texto_lido, 800) || null : null,
      versoes: versoes.length,
      ultima_conferencia: resumoDaConferencia(atual),
      ultimo_ajuste: ultimoAjuste ? texto(ultimoAjuste.instrucao, 300) : null,
      sem_caixa_atras_do_texto: semCaixa.has(c.ordem),
    };
  });

  // Frente H: o diretor conversa sabendo o que o cliente já ensinou (cérebro) e o dossiê atual.
  const doDiretor = await cerebroEDossieDoDiretor(t.client_id, memoria, t.tipo).catch((e) => (registrarFalha("estudio-arte: cérebro do diretor não lido (conversa)", e, { trabalho_id: t.id }), { texto: "", usouCerebro: false }));
  // Frente SYNC: o que faltava do contexto completo da marca do trabalho (negócio, público e oferta, estratégia aprovada com tom e tagline, briefing, decisões do conselho e Instagram).
  const completoDaMarca = await marcaDoTrabalhoP
    .then((m) => contextoCompletoParaPrompt(servico() as never, t.client_id, m, { area: "arte", partes: ["contexto", "estrategia", "briefing", "decisoes", "instagram"], teto: 4000 }))
    .then((c) => c.bloco, (e) => (registrarFalha("estudio-arte: contexto completo da marca não lido (conversa)", e, { trabalho_id: t.id }), ""));
  const contexto = {
    tipo: ehAds(t) ? "criativo de anúncio (Mesa Ads)" : "post da agenda",
    texto_pode_mudar: textoPodeMudar,
    // 02/10: o que o código leu no pedido e a fidelidade pedida (Idêntico, Próximo ou Criativo).
    operacao_de_conteudo: intencao,
    fidelidade_pedida: fidelidadePedida ? ROTULO_DA_FIDELIDADE[fidelidadePedida] : null,
    lamina_em_foco: emFoco,
    trabalho: {
      status: t.status,
      conceito: t.direcao.conceito,
      fio_visual: t.direcao.fio_visual ?? null,
      estilo_pedido: t.direcao.estilo_pedido ?? null,
      carrossel_continuo: !ehAds(t) && !!t.direcao.carrossel_infinito && total > 1,
      total_de_laminas: total,
      ultimo_pedido_ao_diretor: t.direcao.pedido ?? null,
      // Frente AG: o pedido que deu origem ao trabalho (arte rápida) e o que a conferência avisou.
      pedido_original: arteRapida ? arteRapida.pedido : null,
      // 02/10: o pedido da arte rápida inteiro: o papel de cada imagem, o post do Instagram (modo e conteúdo) e a vitrine de logos.
      arte_rapida: arteRapida ? pedidoParaODiretor(arteRapida, [], total) : null,
      fidelidade: arteRapida && arteRapida.fidelidade ? ROTULO_DA_FIDELIDADE[arteRapida.fidelidade] : null,
      avisos_da_conferencia_do_pedido: t.direcao.conferencia_do_pedido?.avisos ?? [],
      campanha: campanha
        ? { nome: campanha.nome, conceito: campanha.conceito, identidade: campanha.identidade, oferta: briefingDaCampanha(campanha).oferta || null }
        : null,
    },
    item: item
      ? {
        titulo: item.tarefa.title,
        formato: item.tarefa.delivery_type,
        roteiro_e_contexto: texto(item.tarefa.description, 3000),
        objetivo_do_post: item.post?.objective ?? null,
        legenda_prevista: texto(item.post?.default_caption, 1200) || null,
      }
      : null,
    laminas,
    marca: {
      nome: marca.nomeCliente,
      paleta: marca.paleta,
      estilo: marca.estilo,
      regras: marca.regras,
      fontes: marca.fontes,
      tipografia_citada: marca.tipografiaCitada,
      tom_de_voz: marca.tomDeVoz,
      tem_logo_oficial: marca.temLogo,
    },
    referencias_escolhidas: refsEscolhidas.map((r) => ({ id: r.id, papel: r.papel ?? null, tecnica: texto(r.leitura, 500) || null })),
    referencias_do_cliente: (((refsDoCliente as { data: unknown }).data as { papel: string; leitura: string; tags: string[] }[] | null) ?? [])
      .map((r) => ({ papel: r.papel === "identidade" ? "arte publicada da marca" : "técnica", tecnica: texto(r.leitura, 400), tags: r.tags })),
    // Frente AG: fotos pelo apelido (foto_acervo = apelido); as do pedido primeiro, na ordem em que a equipe mandou.
    fotos_do_pedido: fotosDoPedido.map((f) => ({ apelido: f.apelido, nome: f.nome })),
    acervo: acervo.map((a) => ({ apelido: (rotuloDoValor[a.id] || "").split(" ")[0] || null, nome: texto(a.nome, 80), categoria: a.categoria, descricao: texto(a.descricao, 200) || null })),
    // Frente RO, fase 2: imagens anexadas agora (vão depois da lâmina em foco), com o papel escolhido.
    imagens_anexadas: anexosDaConversa.map((a, i) => ({ apelido: `N${i + 1}`, nome: a.nome, papel: a.papel === "auto" ? "a decidir pelo pedido" : ROTULO_DO_PAPEL_DO_ANEXO[a.papel] })),
    // Com o cérebro no sistema, a lista crua da memória não se repete aqui.
    memoria_do_diretor: doDiretor.usouCerebro ? undefined : memoria,
  };

  // A versão atual da lâmina em foco vai junto quando o modelo aceita imagem.
  const aceitaImagem = !modelo.modalidades?.entrada?.length || modelo.modalidades.entrada.indexOf("image") >= 0;
  const versaoEmFoco = emFoco !== null ? versaoAtual(t, emFoco) : null;
  let imagens: ImagemEntrada[] | undefined;
  if (aceitaImagem && versaoEmFoco) {
    try {
      imagens = [await baixarImagem("mesa", versaoEmFoco.storage_path, `lamina-${emFoco}-v${versaoEmFoco.versao}`)];
    } catch (e) {
      registrarFalha("estudio-arte: lâmina em foco não abriu para o diretor", e, { trabalho_id: t.id });
      imagens = undefined;
    }
  }

  // Frente RO, fase 2: as imagens anexadas vão depois da lâmina em foco (quebrada: recusada antes de gastar).
  const anexosLidos = await anexosLidosP;
  if (anexosLidos.length) imagens = (imagens ?? []).concat(anexosLidos);
  const [regras, entendimento] = await Promise.all([regrasP, entendimentoP]);

  const anteriores = (((historico as { data: unknown }).data as { papel: string; conteudo: string; anexos: unknown }[] | null) ?? [])
    .slice()
    .reverse()
    .filter((m) => m.papel === "usuario" || m.papel === "agente")
    .map((m) => {
      const extra = m.papel === "agente" ? resumoDasPropostas(m.anexos) : "";
      return { papel: m.papel as "usuario" | "agente", conteudo: `${texto(m.conteudo, 2500)}${extra ? `\n${extra}` : ""}` };
    });

  const sistema = [
    CONHECIMENTO_DIRETOR,
    CONHECIMENTO_DA_DIRECAO,
    prompt,
    ehAds(t) ? `${ANATOMIA_DO_ESTATICO}\n\n${POLITICAS_META}\n\n${REGRAS_DE_HONESTIDADE}` : "",
    INSTRUCOES_CONVERSA,
    // Frente F (anti-bug AB2): o mapa do painel só na conversa, nunca no prompt de imagem.
    blocoDoMapaDoPainel("estudio"),
    doDiretor.texto,
    completoDaMarca,
    // Frente RO, fase 2: as regras que a equipe ensinou (EVITAR primeiro, com prioridade).
    regras.bloco,
    INSTRUCAO_DO_NUCLEO_DAS_MESAS,
  ].filter(Boolean).join("\n\n");
  const previas = await previasP;
  const pedido = [
    previas.bloco,
    `CONTEÚDO DO TRABALHO (JSON):\n${JSON.stringify(contexto)}`,
    emFoco !== null ? `Lâmina em foco: ${emFoco}${imagens ? " (a imagem anexada é a versão atual dela)" : versaoEmFoco ? "" : " (ainda sem arte gerada)"}.` : "",
    `MENSAGEM DA EQUIPE: ${mensagem}`,
    // 02/10: reescrever tudo (ou mudar a fidelidade): uma mudança de texto por lâmina, sem mudar a quantidade.
    reescreverTudo ? blocoDaReescritaTotal(total, t.direcao.cards.map((c) => c.ordem).sort((a, b) => a - b)) : "",
    fidelidadePedida && arteRapida ? instrucoesDaFidelidade(fidelidadePedida, arteRapida.leitura_dos_cards ?? null) : "",
    anexosLidos.length
      ? `IMAGENS ANEXADAS AGORA (depois da lâmina em foco, na ordem): ${anexosDaConversa.map((a, i) => `N${i + 1} = ${a.nome}${a.papel !== "auto" ? ` (${ROTULO_DO_PAPEL_DO_ANEXO[a.papel]})` : ""}`).join("; ")}. Para usar uma como a foto de uma lâmina, foto_acervo com o apelido (N1); só o rosto da pessoa: também uso_da_foto "rosto". Referência de estilo: descreva em estilo ou tratamento o que levar dela.`
      : "",
    blocoDasAcoesDoDiretor(t as unknown as TrabalhoParaAcoes),
  ].filter(Boolean).join("\n\n");

  const r = await chamarTexto({
    clientId: t.client_id,
    tarefa: "estudio",
    agente: "diretor_arte",
    modeloId: modelo.id,
    raciocinio: raciocinioPara(modelo, ["low", "medium"]),
    sistema,
    mensagens: [...anteriores, { papel: "usuario", conteudo: pedido, imagens }],
    esquemaJson: ESQUEMA_CONVERSA_QUE_APRENDE,
    maxTokensSaida: 6_000,
    metodo: await spP,
    timeoutMs: 300_000,
    referencia: { tipo: REFERENCIA_DA_CONVERSA, id: t.id },
    criadoPor: ch.userId,
  });
  const bruto = (r.json ?? {}) as Record<string, unknown>;
  const textoAtualPorLamina: Record<number, string> = {};
  for (const c of t.direcao.cards) textoAtualPorLamina[c.ordem] = c.texto_exato || "";
  // 02/10: reescrever tudo: nada de duplicar, adicionar ou tirar lâmina; a lâmina que o diretor esqueceu é reescrita
  // numa chamada só ao redator (sem laço). Fidelidade pedida: a ação mudar_fidelidade entra junto, com Desfazer.
  let custoDaReescrita = 0;
  const avisosDaReescrita: string[] = [];
  let mudancasBrutas: unknown = bruto.mudancas;
  let acoesBrutas: unknown = bruto.acoes;
  if (reescreverTudo) {
    const sem = acoesSemMudarQuantidade(acoesBrutas);
    acoesBrutas = sem.acoes;
    if (sem.tiradas.length) avisosDaReescrita.push("Para mudar todo o conteúdo, as lâminas ficam as mesmas: o texto de cada uma foi reescrito (sem lâmina nova nem cópia).");
    const cobertura = coberturaDaReescrita(mudancasBrutas, textoAtualPorLamina);
    if (cobertura.faltam.length) {
      const novos: Record<number, string> = {};
      for (const m of (Array.isArray(mudancasBrutas) ? mudancasBrutas : []) as Array<{ ordem?: unknown; campos?: { texto_exato?: unknown } }>) {
        const o = Number(m && m.ordem);
        if (cobertura.cobertas.indexOf(o) >= 0 && m.campos && typeof m.campos.texto_exato === "string") novos[o] = m.campos.texto_exato;
      }
      try {
        const redator = await modeloDoPapel("diretor_arte");
        const rr = await chamarTexto({
          clientId: t.client_id,
          tarefa: "estudio",
          agente: "diretor_arte",
          modeloId: redator.id,
          raciocinio: raciocinioPara(redator, ["low", "medium"]),
          sistema: [INSTRUCOES_DA_REESCRITA, fidelidadePedida && arteRapida ? instrucoesDaFidelidade(fidelidadePedida, arteRapida.leitura_dos_cards ?? null) : "", instrucoesDoConteudo()].filter(Boolean).join("\n\n"),
          mensagens: [{ papel: "usuario", conteudo: pedidoDaReescrita({ mensagem, cards: t.direcao.cards, novos, faltam: cobertura.faltam, marca: marca.nomeCliente, conceito: t.direcao.conceito }) }],
          esquemaJson: ESQUEMA_DA_REESCRITA,
          maxTokensSaida: 3_000,
          timeoutMs: 90_000,
          referencia: { tipo: REFERENCIA_DA_CONVERSA, id: t.id },
          criadoPor: ch.userId,
        });
        custoDaReescrita = rr.custoUsd;
        mudancasBrutas = ((Array.isArray(mudancasBrutas) ? mudancasBrutas : []) as unknown[]).concat(mudancasDaReescrita(rr.json, cobertura.faltam, textoAtualPorLamina));
      } catch (err) {
        if (erroQueSobe(err)) throw err;
        const motivo = registrarFalha("estudio-arte: reescrita das lâminas que faltaram falhou", err, { trabalho_id: t.id });
        avisosDaReescrita.push(`O texto ${cobertura.faltam.length === 1 ? "da lâmina" : "das lâminas"} ${cobertura.faltam.join(", ")} não foi reescrito agora (${motivo}). Peça de novo só para ${cobertura.faltam.length === 1 ? "ela" : "elas"}.`);
      }
    }
  }
  if (fidelidadePedida && arteRapida) {
    const base = acoesBrutas && typeof acoesBrutas === "object" ? (acoesBrutas as { resumo?: unknown; itens?: unknown }) : { resumo: "", itens: [] };
    const itens = (Array.isArray(base.itens) ? base.itens : []).filter((i) => !(i && (i as { operacao?: string }).operacao === "mudar_fidelidade"));
    acoesBrutas = { resumo: String(base.resumo || `Fidelidade ${ROTULO_DA_FIDELIDADE[fidelidadePedida]} com o texto de todas as lâminas.`), itens: [{ operacao: "mudar_fidelidade", ref: "t1", para: fidelidadePedida }, ...itens] };
  }
  const normalizadas = normalizarMudancas(traduzirApelidosDeFoto(mudancasBrutas, apelidos), {
    ordens: t.direcao.cards.map((c) => c.ordem),
    paleta: hexDaPaleta(kit),
    acervo: new Set(acervo.map((a) => a.id).concat(fotosEmUso.map((a) => a.id)).concat(anexosDaConversa.map((a) => a.imagem_id || "").filter(Boolean))),
    permitirTexto: textoPodeMudar,
    semCaixa,
    continuo: !ehAds(t) && !!t.direcao.carrossel_infinito && total > 1,
    fotosDoPedido: new Set(fotosDoPedido.map((f) => f.valor)),
    // Frente AG: o texto novo só com o que veio da mensagem, do texto atual, do pedido original e da campanha.
    fontesDoTexto: {
      atual: textoAtualPorLamina,
      pedido: mensagem,
      confirmados: [arteRapida ? arteRapida.pedido : "", arteRapida ? textoDaLeitura(arteRapida.leitura_dos_cards) : "", ...fontesConfirmadas(campanha, [], "", item)].filter(Boolean),
      marca: palavrasDaMarca([marca.nomeCliente]),
    },
    // 02/10: reescrita pedida: palavras novas valem (fato novo, não); uma mudança por lâmina, até 10.
    reescrita: reescreverTudo || intencao === "reescrever_lamina",
    maxMudancas: reescreverTudo ? Math.max(6, total + 2) : undefined,
  });
  const avisos = normalizadas.avisos.concat(avisosDaReescrita);
  // Frente RO: "usa só o rosto dele, em outra pose" ou "coloca a foto exatamente como está" que o diretor
  // não virou mudança: o Jev (Choice com "nenhum") e as palavras fortes decidem; vira uma mudança de um clique.
  const mudancaDoUso = await mudancaDeUsoNaConversa(t, mensagem, emFoco, normalizadas.mudancas, ch.userId);
  if (mudancaDoUso) normalizadas.mudancas.push(mudancaDoUso);
  // Frente RO, fase 2: "todas" (o Jev ou as palavras) repete a mudança de uma lâmina em cada lâmina.
  const comTodas = entendimento.alvo === "todas" ? expandirParaTodas(normalizadas.mudancas, t.direcao.cards.map((c) => c.ordem)) : normalizadas.mudancas;
  // Frente AG: cada mudança leva o valor de hoje (a tela mostra antes e depois) e o nome da foto nova.
  const mudancas: MudancaProposta[] = comTodas.map((m) => {
    const foto = m.campos.foto_acervo;
    return {
      ...m,
      antes: antesDaMudanca(t.direcao, m, rotuloDaFoto),
      ...(foto && foto !== SEM_FOTO ? { rotulos: { foto_acervo: rotuloDoValor[foto] || "foto do acervo" } } : {}),
    };
  });
  // Quadros do texto conferidos contra as leituras (o que não bate sai).
  let resposta = (await fecharNucleo(servico(), limparTexto(bruto.resposta, 9000), previas, { clientId: t.client_id, agente: "estúdio (diretor de arte)", pedido: mensagem, userId: ch.userId, cobrar: cobrarDoDiretor })).texto;
  const memoriaNova = limparTexto(bruto.memoria, 400);
  // Organizar e executar (reordenar, formato, trocar texto, arquivar versões, refazer...).
  // Pedido de tirar lâmina (uma ou várias) sem ação aproveitável do modelo: a proposta sai dos números do pedido.
  // Se o modelo trouxe tirar/duplicar/adicionar que a normalização descartou (mistura), a reserva não entra.
  const acaoDoModelo = normalizarAcoesDoDiretor(acoesBrutas, t as unknown as TrabalhoParaAcoes);
  const acaoNormalizada = intencao === "tirar_lamina" && !reescreverTudo ? comReservaDeTirarLaminas(acaoDoModelo, acoesBrutas, mensagem, t as unknown as TrabalhoParaAcoes) : acaoDoModelo;
  const acaoProposta = comCaminhoDoDiretor(acaoNormalizada, t, mensagem);
  // Frente RO, fase 2: na dúvida real (ambíguo, lâmina que o pedido não diz, diretor e Jev discordando), uma pergunta
  // curta com opções clicáveis, e nada muda.
  const duvida = precisaPerguntar(entendimento, { total, emFoco, ordensDasMudancas: mudancas.filter((m) => m.alvo === "lamina" && m.ordem !== null).map((m) => m.ordem as number) });
  const pergunta = duvida.perguntar && duvida.motivo ? perguntaDeEsclarecimento({ mensagem, laminas: laminasParaEntender, motivo: duvida.motivo }) : null;
  if (!resposta && !mudancas.length && !acaoProposta && !pergunta) {
    throw new ErroEstudio(502, "conversa_vazia", "O diretor não respondeu desta vez. Tente de novo ou pergunte de outro jeito.", { uso_id: r.usoId, custo_usd: r.custoUsd });
  }
  // Frente RO, fase 2: numa ordem clara, o que não custa é feito agora (com Desfazer); o que custa vira o plano.
  const execucao = await executarOQueNaoCusta(ch, t, { mudancas, acaoProposta, entendimento, perguntar: !!pergunta, pedido: pedidoAtual });
  // Frente SPP: "pronto" sem nada feito agora ganha o aviso (sem refazer); o método vira a linha "Método:".
  const fechado = await fecharComMetodo(servico(), { usoId: r.usoId, metodo: await spP, resposta, declarados: bruto.metodos_usados, acaoFeita: !!execucao.feitoAgora });
  if (resposta) resposta = fechado.resposta;
  // Lote B: o que foi feito agora não aparece como "pronto para confirmar" (a fala foi escrita antes da execução).
  if (resposta) resposta = falaDoQueFoiFeito(resposta, !!execucao.feitoAgora);
  // Frente RO, fase 2 (aprender): o pedido ensina? Duradoura vira regra no cérebro (reforça se já existe).
  const marcaDoTrabalho = await marcaDoTrabalhoP;
  const aprendido = await aprenderDoPedido(servico() as never, {
    clientId: t.client_id,
    mesa: "estudio",
    pedido: mensagem,
    regraSugerida: bruto.regra_aprendida,
    marcaId: marcaDoTrabalho ? marcaDoTrabalho.id : null,
    userId: ch.userId,
    ultimaResposta: resposta,
  });
  const segui = anexoDasRegrasSeguidas(bruto.regras_seguidas, regras.regras);

  const conversaId = conversaExistente ?? await conversaDoTrabalho(t, ch.userId, true);
  const imagensDaMensagem = anexosDaConversa.length ? [{ tipo: "imagens_da_conversa", imagens: anexosDaConversa }] : [];
  const [, mensagemId] = await gravarMensagens(conversaId!, t.client_id, [
    { papel: "usuario", conteudo: mensagem, anexos: [{ tipo: "pedido", em_foco: emFoco }, ...imagensDaMensagem] },
    {
      papel: "agente",
      conteudo: resposta || (pergunta ? pergunta.pergunta : "Seguem as mudanças que eu sugiro."),
      anexos: anexosDaRespostaDoDiretor([
        { tipo: "mudancas", mudancas, avisos, memoria: memoriaNova || null, em_foco: emFoco, aplicadas: execucao.aplicadas },
        ...(!pergunta && mensagem ? [{ tipo: "pedido_para_geracao", pedido: pedidoAtual }] : []),
        ...(execucao.livre ? [execucao.livre] : []),
        ...(execucao.plano ? [execucao.plano] : []),
        ...(pergunta ? [pergunta] : []),
        ...(aprendido ? [aprendido] : []),
        ...(segui ? [segui] : []),
        ...(fechado.anexo ? [fechado.anexo] : []),
        { tipo: "entendimento", pedido: entendimento.tipo, claro: entendimento.claro, alvo: entendimento.alvo, confianca: entendimento.confianca, por: entendimento.por },
        ...(intencao || fidelidadePedida ? [{ tipo: "operacao_de_conteudo", operacao: intencao, rotulo: intencao ? ROTULO_DA_INTENCAO[intencao] : null, fidelidade: fidelidadePedida }] : []),
        ...imagensDaMensagem,
      ], resposta, t.client_id, mensagem),
      uso_id: r.usoId,
    },
  ]);
  await mutarTrabalho(t.id, (x) => ({ custo_usd: arred(num(x.custo_usd) + r.custoUsd + custoDaReescrita) }));

  return json({
    trabalho_id: t.id,
    conversa_id: conversaId,
    operacao_de_conteudo: intencao,
    fidelidade_pedida: fidelidadePedida,
    mensagem_id: mensagemId ?? null,
    resposta: resposta || (pergunta ? pergunta.pergunta : "Seguem as mudanças que eu sugiro."),
    mudancas,
    avisos,
    acao: execucao.livre,
    plano: execucao.plano,
    pergunta,
    aprendido,
    segui,
    entendimento,
    aplicadas: execucao.aplicadas,
    trabalho: execucao.feitoAgora ? await lerTrabalho(t.id) : undefined,
    em_foco: emFoco,
    texto_pode_mudar: textoPodeMudar,
    custo_usd: arred(r.custoUsd + custoDaReescrita),
    saldo_usd: r.saldoUsd,
    reserva_usada: r.reservaUsada ?? null,
  });
}

/** Frente RO, fase 2: o esquema da conversa com os campos do aprendizado (regra aprendida e regras seguidas). */
const ESQUEMA_CONVERSA_QUE_APRENDE = comMetodosUsados({
  ...ESQUEMA_CONVERSA,
  schema: {
    ...ESQUEMA_CONVERSA.schema,
    required: [...ESQUEMA_CONVERSA.schema.required, "regra_aprendida", "regras_seguidas"],
    properties: { ...ESQUEMA_CONVERSA.schema.properties, ...CAMPOS_DO_APRENDIZADO },
  },
});

/**
 * Frente RO, fase 2: o Jev entende o pedido (ordem clara, opinião ou ambíguo;
 * e a lâmina). Numa chamada, em paralelo com a leitura do trabalho. Falha: a
 * regra de palavras (nunca derruba a conversa).
 */
async function entenderOPedido(t: Trabalho, mensagem: string, laminas: LaminaParaEntender[], emFoco: number | null, criadoPor: string): Promise<Entendimento> {
  const e = { mensagem, laminas, emFoco };
  try {
    const p = perguntasDoEntendimento(e);
    const res = await jevPerguntar({ state: p.state, questions: p.questions as Record<string, PerguntaJev> });
    await cobrarJev(res, { clientId: t.client_id, tarefa: "estudio", referencia: { tipo: "estudio_trabalho", id: t.id }, criadoPor }).catch(() => null);
    return lerEntendimento(res.answers as Record<string, RespostaDeEscolha>, e);
  } catch (err) {
    registrarFalha("estudio-arte: jev (entender o pedido ao diretor) falhou", err, { trabalho_id: t.id });
    return lerEntendimento(null, e);
  }
}

/** Frente RO, fase 2: abre as imagens anexadas (conversa e Ajustar), conferindo o arquivo antes de gastar. */
async function abrirAnexos(t: Trabalho, anexos: Array<Pick<AnexoPedido, "caminho" | "imagem_id" | "nome">>): Promise<ImagemEntrada[]> {
  const doAcervo = anexos.filter((a) => a.imagem_id).map((a) => a.imagem_id as string);
  const fotos = doAcervo.length ? await imagensDoAcervo(t.client_id, doAcervo) : [];
  let soma = 0;
  const saida: ImagemEntrada[] = [];
  for (const a of anexos) {
    const f = a.imagem_id ? fotos.find((x) => x.id === a.imagem_id) : null;
    if (a.imagem_id && !f) throw new ErroEstudio(404, "anexo_inexistente", `A imagem "${a.nome || "do acervo"}" não está no acervo deste cliente.`);
    const bucket = f ? f.storage_bucket || "mesa" : "mesa";
    const caminho = f ? f.storage_path : String(a.caminho);
    // Arquivo quebrado (cortado no envio): recusado antes de gastar, com o motivo.
    let cru: Uint8Array | null = null;
    try {
      cru = await baixar(bucket, caminho);
    } catch (e) {
      if (!(e instanceof ErroEstudio) || e.status !== 413) throw new ErroEstudio(404, "anexo_sumiu", `A imagem "${a.nome || "anexada"}" não foi encontrada. Anexe de novo.`);
    }
    if (cru) {
      const defeito = defeitoDaImagem(cru);
      if (defeito) throw new ErroEstudio(400, "anexo_quebrado", motivoDoDefeito(defeito, a.nome || "anexada"), { defeito });
      soma += cru.byteLength;
    }
    if (soma > MAX_BYTES_DOS_ANEXOS) throw new ErroEstudio(413, "anexos_grandes_demais", "As imagens anexadas passam do tamanho aceito juntas. Anexe menos ou menores.");
    // A cópia leve (2048 px) vai ao modelo: o provedor recusa o pedido inteiro acima de 30 MB.
    saida.push(await anexoLeve(bucket, caminho, a.nome || "anexo"));
  }
  return saida;
}

/** Frente RO, fase 2: cada mudança da conversa vira um item "aplicar" (sem custo, com Desfazer). */
function itensDasMudancas(mudancas: MudancaProposta[], t: Trabalho): ItemDaAcaoDoAgente[] {
  const contagem: Record<string, number> = {};
  return mudancas.map((m) => {
    const base = m.alvo === "lamina" && m.ordem ? `l${m.ordem}` : "t1";
    contagem[base] = (contagem[base] || 0) + 1;
    const antes = m.antes || {};
    const detalhe = (Object.keys(m.campos) as (keyof typeof m.campos)[])
      .map((k) => `${k.replace(/_/g, " ")}: ${texto(antes[k] || "", 50) || "vazio"} → ${texto(m.campos[k], 60)}`)
      .join("; ");
    return {
      ref: contagem[base] > 1 ? `${base}.${contagem[base]}` : base,
      alvo_id: m.alvo === "lamina" && m.ordem ? String(m.ordem) : t.id,
      titulo: texto(m.titulo, 200) || "Mudança",
      detalhe: texto(detalhe, 300) || null,
      operacao: OPERACAO_DA_MUDANCA,
      rotulo: "aplicar",
      para: m.id,
    };
  });
}

/**
 * Frente RO, fase 2 (dono: "eu converso, ele entende, mas não está fazendo"):
 * - ordem clara (Jev) e sem dúvida: as mudanças da conversa e as ações sem
 *   custo são feitas agora (executarDireto do contrato), com Desfazer; o plano
 *   do que custa (ajustar o texto na arte, refazer, variações, entregar,
 *   agendar) vai para a tela, com o custo antes;
 * - senão: as mudanças ficam como cartões de um clique (como antes), as ações
 *   sem custo pedem Confirmar e o que custa espera no plano.
 */
async function executarOQueNaoCusta(
  ch: Chamador,
  t: Trabalho,
  e: { mudancas: MudancaProposta[]; acaoProposta: AcaoDoAgente | null; entendimento: Entendimento; perguntar: boolean; pedido: PedidoConfirmado },
): Promise<{ livre: AcaoDoAgente | null; plano: PlanoDoDiretor | null; aplicadas: string[]; feitoAgora: boolean }> {
  const { livre: doModelo, comCusto } = separarDoPlano(e.acaoProposta);
  const comArte = new Set(t.cards.map((v) => v.ordem));
  const planoId = `plano-${Date.now().toString(36)}`;
  if (e.perguntar) return { livre: doModelo, plano: null, aplicadas: [], feitoAgora: false };
  const direto = e.entendimento.claro && !estaEntregue(t);
  if (direto && (e.mudancas.length || doModelo)) {
    const base: AcaoDoAgente = doModelo || { tipo: TIPO_DA_ACAO, agente: "estudio", id: `estudio-${Date.now().toString(36)}`, resumo: "", itens: [], ignorados: [], recusados: [] };
    const junta: AcaoDoAgente = {
      ...base,
      itens: itensDasMudancas(e.mudancas, t).concat(base.itens),
      resumo: base.resumo || (e.mudancas.length === 1 ? `Vou aplicar: ${e.mudancas[0].titulo}.` : `Vou aplicar ${e.mudancas.length} mudanças.`),
      contexto: {
        ...(base.contexto || {}),
        trabalho_id: t.id,
        mudancas: e.mudancas,
        ...(e.mudancas.length === 1 && !doModelo && !comCusto.length ? { pedido_confirmado: e.pedido } : {}),
      },
    };
    const pode = podeExecutarDireto(junta, regrasDoDiretor(t as unknown as TrabalhoParaAcoes), { pedidoClaro: true, maxItens: 12 });
    if (pode.direto) {
      const executada = await executarDireto(junta, (item, acao) => executarItemDoDiretor(t.id, item, acao), { userId: ch.userId, lote: 1 });
      // O resumo foi escrito antes da execução: feito na hora, não fica "a lista aguarda confirmação" no cartão.
      const feita: AcaoDoAgente = { ...executada, resumo: resumoDoQueFoiFeito(executada.resumo, executada.resultados) };
      const aplicadas = (feita.resultados || []).filter((r) => r.ok && r.operacao === OPERACAO_DA_MUDANCA).map((r) => String(junta.itens.find((i) => i.ref === r.ref && i.operacao === r.operacao)?.para || "")).filter(Boolean);
      const feitas = e.mudancas.filter((m) => aplicadas.indexOf(m.id) >= 0);
      const plano = montarPlano({ id: planoId, itens: comCusto, mudancasFeitas: feitas, comArte, claro: true });
      return { livre: feita, plano, aplicadas, feitoAgora: true };
    }
    registrarFalha("estudio-arte: diretor não fez direto", pode.motivo, { trabalho_id: t.id });
  }
  const plano = montarPlano({ id: planoId, itens: comCusto, mudancasFeitas: [], comArte, claro: false });
  return { livre: doModelo, plano, aplicadas: [], feitoAgora: false };
}

/**
 * Frente RO: a mensagem pede para trocar o uso da foto da lâmina em foco
 * (exata ou só o rosto) e o diretor não propôs? Uma pergunta ao Jev (Choice
 * com "nenhum"), só quando a mensagem fala de foto, rosto ou pose. Falha do
 * Jev: valem as palavras fortes. Nada é gravado: vira mudança de um clique.
 */
async function mudancaDeUsoNaConversa(t: Trabalho, mensagem: string, ordem: number | null, mudancas: MudancaProposta[], criadoPor: string): Promise<MudancaProposta | null> {
  if (ordem == null || !mensagemFalaDaFoto(mensagem)) return null;
  const card = t.direcao.cards.find((c) => c.ordem === ordem);
  const usoAtual = card ? usoDaFotoNaLamina(card) : null;
  if (!usoAtual) return null;
  if (mudancas.some((m) => m.alvo === "lamina" && m.ordem === ordem && !!m.campos.uso_da_foto)) return null;
  let resposta: RespostaDeEscolha | null = null;
  try {
    const res = await jevPerguntar({
      state: { pedido: mensagem, foto_da_lamina: { lamina: ordem, uso_de_hoje: usoAtual === "rosto" ? "só o rosto" : "foto exata" } },
      questions: { uso: perguntaDoUso({ caminhoDaFoto: "foto_da_lamina", nenhum: true }) as PerguntaJev },
    });
    await cobrarJev(res, { clientId: t.client_id, tarefa: "estudio", referencia: { tipo: "estudio_trabalho", id: t.id }, criadoPor }).catch(() => null);
    resposta = res.answers.uso as RespostaDeEscolha;
  } catch (e) {
    registrarFalha("estudio-arte: jev (uso da foto na conversa) falhou", e, { trabalho_id: t.id, ordem });
  }
  const uso = usoPedidoNaConversa({ mensagem, usoAtual, resposta });
  if (!uso) return null;
  return {
    id: `m${mudancas.length + 1}`,
    alvo: "lamina",
    ordem,
    titulo: uso === "rosto" ? "Usar só o rosto da foto" : "Usar a foto exata",
    motivo: uso === "rosto"
      ? "A pessoa continua a mesma, numa cena nova com pose, luz e enquadramento da direção."
      : "A foto entra como está, sem mudar pose nem expressão.",
    campos: { uso_da_foto: uso },
    regerar: [ordem],
  };
}

/** Linha curta com as mudanças propostas numa resposta (para o histórico que volta ao diretor). */
function resumoDasPropostas(anexos: unknown): string {
  const a = (Array.isArray(anexos) ? anexos : []).find((x) => x && typeof x === "object" && (x as { tipo?: string }).tipo === "mudancas") as
    | { mudancas?: MudancaProposta[]; aplicadas?: string[] }
    | undefined;
  if (!a || !Array.isArray(a.mudancas) || !a.mudancas.length) return "";
  const aplicadas = Array.isArray(a.aplicadas) ? a.aplicadas : [];
  return `Mudanças que propus: ${a.mudancas.map((m) => `${m.titulo}${aplicadas.indexOf(m.id) >= 0 ? " (aplicada)" : ""}`).join("; ")}.`;
}

/**
 * aplicar_mudancas { trabalho_id, mudancas, regerar?, mensagem_id? }: grava
 * na direção as mudanças que a equipe aprovou (a tela manda as mesmas que
 * `conversar` devolveu; aqui passam de novo pelas regras da casa). Sem custo.
 * O texto exato só muda quando a mudança traz texto_exato. `regerar` (lista
 * de ordens ou true para todas as afetadas) só volta validado: quem refaz as
 * lâminas é a tela, pelo fluxo normal (gerar_card, conferência e
 * autocorreção). Com `mensagem_id`, a resposta do diretor fica marcada como
 * aplicada e o que ela ensinou vai para a memória do diretor.
 */
async function aplicarMudancas(ch: Chamador, corpo: Record<string, unknown>) {
  const t = await trabalhoComAcesso(ch, texto(corpo.trabalho_id, 64));
  if (estaEntregue(t)) {
    throw erroTrabalhoEntregue();
  }
  if (!t.direcao.cards.length) throw new ErroEstudio(409, "trabalho_sem_direcao", "Este trabalho ainda não tem direção de arte.");
  const brutas = Array.isArray(corpo.mudancas) ? (corpo.mudancas as unknown[]).slice(0, 12) : [];
  if (!brutas.length) throw new ErroEstudio(400, "sem_mudancas", "Escolha pelo menos uma mudança para aplicar.");

  const kit = await lerKit(t.client_id, t);
  const idsDeFoto = brutas
    .map((m) => (m && typeof m === "object" ? ((m as { campos?: Record<string, unknown> }).campos ?? {}).foto_acervo : null))
    .map((v) => texto(v, 64))
    .filter((v) => v && v !== SEM_FOTO && UUID.test(v));
  const fotos = idsDeFoto.length ? await imagensDoAcervo(t.client_id, idsDeFoto) : [];
  const total = totalCards(t);
  const arteRapida = arteRapidaDa(t.direcao);
  const { mudancas, avisos } = normalizarMudancas(brutas, {
    ordens: t.direcao.cards.map((c) => c.ordem),
    paleta: hexDaPaleta(kit),
    acervo: new Set(fotos.map((f) => f.id)),
    // Frente AG: foto do pedido da arte rápida ("troca a foto pela segunda"). Frente RO, fase 2: e a imagem anexada
    // na conversa (N1...), que chega como "pedido:<caminho>" sempre na pasta deste cliente.
    fotosDoPedido: new Set(apelidosDasFotos(arteRapida, []).fotosDoPedido.map((f) => f.valor).concat(
      brutas
        .map((m) => (m && typeof m === "object" ? String(((m as { campos?: Record<string, unknown> }).campos ?? {}).foto_acervo ?? "") : ""))
        .filter((v) => v.indexOf(`${PREFIXO_FOTO_DO_PEDIDO}${t.client_id}/`) === 0 && v.indexOf("..") < 0 && v.length <= 320),
    )),
    // Quem clica em Aplicar viu o texto novo no cartão da mudança.
    permitirTexto: true,
    semCaixa: laminasSemCaixa(t, kit),
    continuo: !ehAds(t) && !!t.direcao.carrossel_infinito && total > 1,
  });
  if (!mudancas.length) {
    throw new ErroEstudio(400, "mudancas_invalidas", avisos[0] || "Nenhuma das mudanças pôde ser aplicada.", { avisos });
  }

  const mensagemId = texto(corpo.mensagem_id, 64);
  const conversaId = UUID.test(mensagemId) ? await conversaDoTrabalho(t, ch.userId, false) : null;
  const { data: respostaDoDiretor } = conversaId
    ? await servico().from("agente_mensagens").select("id, conversa_id, client_id, papel, conteudo, anexos, criado_em")
      .eq("id", mensagemId).eq("conversa_id", conversaId).eq("client_id", t.client_id).eq("papel", "agente").maybeSingle()
    : { data: null };
  const linha = respostaDoDiretor as LinhaDaMensagem | null;
  const proposta = Array.isArray(linha?.anexos) ? linha.anexos.find((a) => a?.tipo === "mudancas") : null;
  const sugeridas: MudancaProposta[] = Array.isArray(proposta?.mudancas) ? proposta.mudancas : [];
  const jaAprovadas: string[] = Array.isArray(proposta?.aplicadas) ? proposta.aplicadas : [];
  const alvoUnico = alvoDasMudancas(sugeridas);
  const todasAprovadas = sugeridas.length > 0 && sugeridas.every((a) => jaAprovadas.includes(a.id) ||
    mudancas.some((m) => m.id === a.id && m.alvo === a.alvo && m.ordem === a.ordem));
  const guardado = pedidoDoAnexo(linha?.anexos);
  const pedido = todasAprovadas && alvoUnico !== null ? guardado : null;
  const alvo = alvoUnico === "conjunto" ? alvoUnico : alvoUnico === null ? [] : [alvoUnico];
  if (guardado && !pedido) {
    avisos.push("Esta conversa reúne mudanças pendentes ou de alvos diferentes. A geração recebe as mudanças confirmadas, e o pedido inteiro fica na conversa.");
  }

  // A mudança aprovada e seu pedido entram juntos, antes de Refazer.
  let r: ResultadoDaAplicacao = { direcao: t.direcao, afetadas: [], fundoApagado: false, textoMudou: [] };
  const gravado = await mutarTrabalho(t.id, (x) => {
    r = aplicarNaDirecao<Direcao>(x.direcao, mudancas);
    return { direcao: comTituloDaArte(confirmarPedidoNaDirecao(r.direcao, pedido, alvo)) };
  });
  const ordensValidas = new Set(gravado.direcao.cards.map((c) => c.ordem));
  const regerar = corpo.regerar === true
    ? r.afetadas
    : Array.isArray(corpo.regerar)
      ? [...new Set((corpo.regerar as unknown[]).map((o) => Number(o)).filter((o) => Number.isInteger(o) && ordensValidas.has(o)))].sort((a, b) => a - b)
      : [];

  // Marca a resposta do diretor como aplicada e leva o que ela ensinou para a memória.
  if (linha && conversaId) {
    const anexos = (Array.isArray(linha.anexos) ? linha.anexos : []) as Record<string, unknown>[];
    let memoria: string | null = null;
    const novos = anexos.map((a) => {
      if (!a || a.tipo !== "mudancas") return a;
      const ja = Array.isArray(a.aplicadas) ? (a.aplicadas as string[]) : [];
      if (!a.memorizada && typeof a.memoria === "string" && a.memoria.trim()) memoria = a.memoria.trim();
      return { ...a, aplicadas: [...new Set([...ja, ...mudancas.map((m) => m.id)])], aplicadas_em: new Date().toISOString(), memorizada: a.memorizada || !!memoria };
    });
    await servico().from("agente_mensagens").update({ anexos: novos }).eq("id", linha.id);
    if (memoria) {
      // Frente H: pelo cérebro do cliente (reforço em vez de duplicar; o contraditório aposenta o antigo).
      await gravarNoCerebro(servico(), {
        client_id: t.client_id,
        area: "arte",
        categoria: "preferencia",
        texto: texto(memoria, 300),
        motivo: "conversa no estúdio, aplicada",
        fonte: "estudio_conversa",
        criado_por: ch.userId,
        referencia_id: t.id,
      });
    }
    await gravarMensagens(conversaId!, t.client_id, [{
      papel: "sistema",
      conteudo: `Aplicado: ${mudancas.map((m) => m.titulo).join("; ")}.${regerar.length ? ` Refazendo ${regerar.length === 1 ? `a lâmina ${regerar[0]}` : `as lâminas ${regerar.join(", ")}`}.` : ""}`,
      anexos: [{ tipo: "aplicadas", mensagem_id: linha.id, ids: mudancas.map((m) => m.id), regerar }],
    }]);
  }

  return json({
    trabalho: gravado,
    aplicadas: mudancas.map((m) => m.id),
    afetadas: r.afetadas,
    regerar,
    fundo_apagado: r.fundoApagado,
    texto_mudou: r.textoMudou,
    avisos,
    custo_usd: 0,
  });
}

// ------------------------------------------------------------ refinar texto

/** Base de copy do refino, cortada em blocos inteiros até o teto (a mais importante primeiro). */
function baseDoRefino(teto = 8_000): string {
  const saida: string[] = [];
  let total = 0;
  for (const bloco of [FORMULAS_DE_TITULO, CTA_PRINCIPIOS, ANTI_GENERICO, REVISAO_DE_MARCA, VOZ_DE_MARCA]) {
    if (total + bloco.length > teto) break;
    saida.push(bloco);
    total += bloco.length + 2;
  }
  return saida.join("\n\n");
}

/**
 * refinar_texto { trabalho_id, alvo: "lamina" | "legenda", ordem?, texto?,
 * objetivos?, framework?, pedido? } (dono, 26/09): 3 opções do texto refinado
 * com a técnica e o porquê. O redator (modelo do diretor de arte) usa a base
 * de copy (títulos, CTA, anti-genérico, revisão e voz de marca), o framework
 * escolhido (conhecimento-conteudo.ts), o contexto da marca do trabalho e o
 * cérebro do cliente. Nada é gravado: a tela aplica a opção escolhida no texto
 * exato (configurar) ou na legenda. Uma chamada, sem laço; o custo volta na resposta.
 */
async function refinarTexto(ch: Chamador, corpo: Record<string, unknown>) {
  const t = await trabalhoComAcesso(ch, texto(corpo.trabalho_id, 64));
  const alvo: "lamina" | "legenda" = corpo.alvo === "legenda" ? "legenda" : "lamina";
  if (alvo === "legenda" && ehAds(t)) {
    throw new ErroEstudio(409, "anuncio_sem_legenda", "Criativo de anúncio não tem legenda de post: o texto do anúncio fica na copy da Mesa Ads.");
  }
  let original = texto(corpo.texto, alvo === "legenda" ? 2200 : 1200);
  let card: CardDirecao | null = null;
  if (alvo === "lamina") {
    card = cardDaDirecao(t, lerOrdem(corpo));
    if (!original) original = card.texto_exato || "";
  } else if (!original) {
    original = t.legenda || "";
  }
  if (!original.trim()) throw new ErroEstudio(400, "texto_vazio", "Não há texto para refinar. Escreva um primeiro.");
  const objetivos = objetivosDoRefino(corpo.objetivos);
  const framework = frameworkPorId(texto(corpo.framework, 40).toLowerCase());
  const pedido = texto(corpo.pedido, 600);
  const [diretor, contexto, cerebro, marcaDoTexto, perfil, spRefino, modeloEscolhidoDoRefino] = await Promise.all([
    modeloDoPapel("diretor_arte"),
    lerContextoConsolidado(servico(), t.client_id).catch(nuloComLog("estudio-arte: contexto do cliente não lido", { trabalho_id: t.id })),
    resumoDoCerebro(servico(), t.client_id, ["copy", "arte", "campanha"], { limite: 14, titulo: "O QUE ESTE CLIENTE JÁ ENSINOU (cérebro do cliente)" }),
    marcaDe(t.client_id, t),
    servico().from("profiles").select("company_name, full_name").eq("id", t.client_id).maybeSingle(),
    // Frente SPP (revisão 30/09): o refino é ajuste pedido pela equipe (receber e prova, escolhidos pelo código). Nunca lança.
    superpoderesPara(servico(), { agente: "estudio.refino", momento: "ajustar" }),
    // 23/10 (dono): o seletor próprio do refinar copy (o pedido, o lembrado do cliente ou o melhor para copy); sem ele, o do diretor.
    modeloDoRefino(servico(), t.client_id, corpo.modelo_refino_id).catch(nuloComLog("estudio-arte: modelo do refino não lido", { trabalho_id: t.id })),
  ]);
  const redator = modeloEscolhidoDoRefino ?? diretor;
  // Frente CPY: a voz da marca para o motor de copy e para a conferência das opções. Nunca lança.
  // 23/10 (COPY-V): com a skill "copy viral do nicho" (contexto forte, ganchos do banco e guia da casa).
  const [voz, copyViral] = await Promise.all([
    vozDaMarca(servico(), t.client_id, marcaDoTexto ?? null),
    prepararCopyViral(servico(), { clientId: t.client_id, formato: alvo === "legenda" ? "legenda_primeira_linha" : "lamina_capa", versoes: 3, semente: `${t.id}:${original.length}`, contexto: { ensinou: cerebro.texto ? texto(cerebro.texto, 900) : null } }),
  ]);
  const canalDoRefino = alvo === "legenda" ? "legenda" as const : "lamina" as const;
  const objetivoDoRefino = objetivoDaCopy(corpo.objetivo_do_post ?? (t.direcao as { objetivo?: unknown }).objetivo ?? "");
  const p = perfil.data as { company_name: string | null; full_name: string | null } | null;
  const r = await chamarTexto({
    clientId: t.client_id,
    tarefa: "estudio",
    agente: "diretor_arte",
    modeloId: redator.id,
    raciocinio: raciocinioPara(redator, ["low", "medium"]),
    sistema: `${INSTRUCOES_REFINO}\n\n${baseDoRefino()}`,
    metodo: spRefino,
    mensagens: [{
      papel: "usuario",
      conteudo: JSON.stringify({
        alvo,
        texto_atual: original,
        objetivos: objetivos.map((id) => OBJETIVOS_DO_REFINO.filter((o) => o.id === id)[0]).filter(Boolean).map((o) => ({ objetivo: o.rotulo, como: o.instrucao })),
        framework: framework ? { nome: framework.nome, quando: framework.quando, passos: framework.passos, estatico: framework.estatico } : null,
        frameworks_disponiveis: framework ? undefined : FRAMEWORKS.map((f) => f.nome),
        pedido_da_equipe: pedido || null,
        lamina: card ? { ordem: card.ordem, de: totalCards(t), funcao: card.funcao, composicao: card.composicao } : null,
        conjunto: { conceito: t.direcao.conceito, textos: t.direcao.cards.map((c) => ({ ordem: c.ordem, funcao: c.funcao, texto_exato: c.texto_exato })) },
        marca: {
          nome: marcaDoTexto && !marcaDoTexto.principal ? texto(marcaDoTexto.nome, 120) : texto(p?.company_name || p?.full_name, 120) || null,
          contexto: contexto ? contextoComMarca(contexto, marcaDoTexto) : null,
        },
        cerebro_do_cliente: cerebro.texto || null,
        motor_de_copy: blocoDoMotor({ canal: canalDoRefino, objetivo: objetivoDoRefino, variacoes: 3, estruturaPedida: framework ? framework.nome : null, regras: voz.regras }),
        copy_viral_do_nicho: copyViral.bloco,
      }),
    }],
    esquemaJson: ESQUEMA_REFINO,
    maxTokensSaida: 4_000,
    // Redator com a base de copy inteira: 5 min antes de desistir (a resposta tem fôlego).
    timeoutMs: 300_000,
    referencia: { tipo: "estudio_trabalho", id: t.id },
    criadoPor: ch.userId,
  });
  const limpas = limparOpcoesDoRefino(r.json, alvo, original);
  if (!limpas.length) {
    await mutarTrabalho(t.id, (x) => ({ custo_usd: arred(num(x.custo_usd) + r.custoUsd) }));
    throw new ErroEstudio(502, "refino_vazio", "O redator não devolveu opções utilizáveis. Tente de novo ou mude os objetivos.", { custo_usd: r.custoUsd, saldo_usd: r.saldoUsd });
  }
  // Frente CPY: as opções vêm na ordem da conferência (código e Jev), cada uma com a nota e os avisos. Sem reescrever.
  // 23/10 (COPY-V): com as 5 notas virais na mesma chamada ao Jev, o humanizer e o corte do que não tem fonte.
  const conf = await escolherComViralidade({
    textos: limpas.map((o) => o.texto),
    canal: canalDoRefino,
    objetivo: objetivoDoRefino,
    voz,
    semHashtags: true,
    cortar: false,
    nicho: nichosEmTexto(copyViral.nichos),
    publico: copyViral.contexto.publico ?? null,
    fontes: [original, pedido, voz.bloco, contexto ? contextoComMarca(contexto, marcaDoTexto) : null, cerebro.texto, t.direcao.cards.map((c) => c.texto_exato).join(" ")],
    cobranca: { clientId: t.client_id, tarefa: "estudio", referencia: { tipo: "estudio_trabalho", id: t.id }, criadoPor: ch.userId },
  });
  await mutarTrabalho(t.id, (x) => ({ custo_usd: arred(num(x.custo_usd) + r.custoUsd + conf.custo_usd) }));
  const opcoes = conf.ordem.map((i) => ({
    ...limpas[i],
    texto: conf.finais[i] || conf.textos[i] || limpas[i].texto,
    nota: conf.combinadas[i] ?? conf.conferencias[i].nota,
    alerta: conf.conferencias[i].alerta,
    avisos: conf.conferencias[i].avisos.concat(conf.cortes[i].map((c) => `Saiu por não ter fonte (${c}).`)),
    viral: conf.virais[i],
  }));
  return json({
    trabalho_id: t.id,
    alvo,
    ordem: card ? card.ordem : null,
    original,
    opcoes,
    objetivos,
    framework: framework ? framework.id : null,
    cerebro_usado: cerebro.usados,
    modelo_copy: redator.id,
    porque_viral: conf.porque_viral || null,
    custo_usd: r.custoUsd,
    saldo_usd: r.saldoUsd,
    reserva_usada: r.reservaUsada ?? null,
  });
}

// ------------------------------------------------------------------ porta

// ------------------------------------------------------------------ ações do diretor (propor e confirmar)

const comoErroDoEstudio = (e: unknown) => (e instanceof ErroDaAcao ? new ErroEstudio(e.status, e.codigo, e.message) : e);

/** O trabalho ainda aceita mudança por aqui (não entregue nem agendado). */
function exigirTrabalhoAberto(x: Trabalho) {
  if (estaEntregue(x)) throw new Error(MOTIVO_ENTREGUE);
}

/** Uma operação do diretor, já confirmada pela equipe. Devolve o que o Desfazer precisa. */
async function executarItemDoDiretor(trabalhoId: string, item: ItemDaAcaoDoAgente, acao?: AcaoDoAgente): Promise<{ desfazer?: Record<string, unknown> | null } | void> {
  const ordem = Number(item.alvo_id);
  switch (item.operacao) {
    // Frente RO, fase 2: a mudança da conversa (texto, cor, cena, foto, uso do rosto), com o antes para o Desfazer.
    case "aplicar_mudanca": {
      const lista = (acao && acao.contexto && Array.isArray((acao.contexto as { mudancas?: unknown }).mudancas) ? (acao.contexto as { mudancas: MudancaProposta[] }).mudancas : []);
      const m = lista.find((x) => x && x.id === item.para);
      if (!m) throw new Error("A mudança não está mais na proposta. Peça de novo ao diretor.");
      const pedido = lerPedidoConfirmado(acao?.contexto?.pedido_confirmado);
      let desfazer: Record<string, unknown> = {};
      await mutarTrabalho(trabalhoId, (x) => {
        exigirTrabalhoAberto(x);
        if (m.alvo === "lamina") {
          const card = x.direcao.cards.find((c) => c.ordem === m.ordem);
          if (!card) throw new Error(`A lâmina ${m.ordem} não existe mais.`);
          desfazer = { alvo: "lamina", ordem: m.ordem, card_antes: card };
        } else {
          desfazer = { alvo: "conjunto", conceito: x.direcao.conceito ?? null, fio_visual: x.direcao.fio_visual ?? null, estilo_pedido: x.direcao.estilo_pedido ?? null, pedido_antes: x.direcao.pedido_confirmado, pedido_depois: pedido?.em };
        }
        const direcao = aplicarNaDirecao<Direcao>(x.direcao, [m]).direcao;
        return { direcao: comTituloDaArte(confirmarPedidoNaDirecao(direcao, pedido, m.alvo === "conjunto" ? "conjunto" : [ordem])) };
      });
      return { desfazer };
    }
    case "mudar_qualidade": {
      let de: string | null = null;
      await mutarTrabalho(trabalhoId, (x) => {
        exigirTrabalhoAberto(x);
        de = x.qualidade ?? null;
        return { qualidade: String(item.para) };
      });
      return { desfazer: { qualidade: de } };
    }
    case "tirar_lamina": {
      let d: Record<string, unknown> = {};
      await mutarTrabalho(trabalhoId, (x) => {
        exigirTrabalhoAberto(x);
        if (!ehAds(x) && x.direcao.carrossel_infinito && x.direcao.cards.length > 1) throw new Error(MOTIVO_CONTINUO_LAMINAS);
        const r = tirarLaminaDoTrabalho(x as unknown as TrabalhoParaAcoes, ordem);
        d = r.desfazer;
        return r.patch as unknown as Record<string, unknown>;
      });
      return { desfazer: d };
    }
    case "duplicar_lamina": {
      let d: Record<string, unknown> = {};
      await mutarTrabalho(trabalhoId, (x) => {
        exigirTrabalhoAberto(x);
        if (!ehAds(x) && x.direcao.carrossel_infinito && x.direcao.cards.length > 1) throw new Error(MOTIVO_CONTINUO_LAMINAS);
        const r = duplicarLaminaDoTrabalho(x as unknown as TrabalhoParaAcoes, ordem);
        d = r.desfazer;
        return r.patch as unknown as Record<string, unknown>;
      });
      return { desfazer: d };
    }
    // 02/10: lâmina NOVA com outro texto (não a cópia); Desfazer tira, como a cópia.
    case "adicionar_lamina": {
      let d: Record<string, unknown> = {};
      await mutarTrabalho(trabalhoId, (x) => {
        exigirTrabalhoAberto(x);
        if (!ehAds(x) && x.direcao.carrossel_infinito && x.direcao.cards.length > 1) throw new Error(MOTIVO_CONTINUO_LAMINAS);
        if (x.direcao.cards.length >= 10) throw new Error("O carrossel já tem 10 lâminas.");
        const r = adicionarLaminaNoTrabalho(x as unknown as TrabalhoParaAcoes, ordem, String(item.para ?? ""));
        d = r.desfazer;
        return r.patch as unknown as Record<string, unknown>;
      });
      return { desfazer: d };
    }
    // 02/10: Idêntico, Próximo ou Criativo na arte rápida (o texto novo vem nas mudanças da mesma resposta).
    case "mudar_fidelidade": {
      let de: string | null = null;
      await mutarTrabalho(trabalhoId, (x) => {
        exigirTrabalhoAberto(x);
        const a = x.direcao.arte_rapida;
        if (!a) throw new Error("A fidelidade vale para a arte rápida.");
        de = fidelidadeValida((a as { fidelidade?: unknown }).fidelidade);
        return { direcao: { ...x.direcao, arte_rapida: { ...a, fidelidade: String(item.para) } } };
      });
      return { desfazer: { fidelidade: de } };
    }
    case "trocar_logo": {
      const escolha = escolhaDaLogo(item.para);
      if (!escolha) throw new Error("Logo inválida. Use principal, alternativa ou auto.");
      const doTrabalho = !/^\d+$/.test(String(item.alvo_id));
      let antes: unknown = null;
      await mutarTrabalho(trabalhoId, (x) => {
        exigirTrabalhoAberto(x);
        if (doTrabalho) {
          antes = x.direcao.logo_escolhida ?? null;
          return { direcao: { ...x.direcao, logo_escolhida: escolha } };
        }
        const card = x.direcao.cards.find((c) => c.ordem === ordem);
        if (!card) throw new Error(`A lâmina ${ordem} não existe mais.`);
        antes = card.logo ?? null;
        return { direcao: { ...x.direcao, cards: x.direcao.cards.map((c) => (c.ordem === ordem ? { ...c, logo: escolha } : c)) } };
      });
      return { desfazer: { ordem: doTrabalho ? null : ordem, logo: antes } };
    }
    case "tirar_referencias": {
      let antes: string[] = [];
      await mutarTrabalho(trabalhoId, (x) => {
        exigirTrabalhoAberto(x);
        const card = x.direcao.cards.find((c) => c.ordem === ordem);
        if (!card) throw new Error(`A lâmina ${ordem} não existe mais.`);
        antes = (card.referencias_ids ?? []).slice();
        return { direcao: { ...x.direcao, cards: x.direcao.cards.map((c) => (c.ordem === ordem ? { ...c, referencias_ids: [] } : c)) } };
      });
      return { desfazer: { ordem, referencias_ids: antes } };
    }
    // Com custo ou para fora: quem faz é a tela, pelo plano (aqui só confere que ainda dá).
    case "ajustar_texto":
    case "variacoes":
    case "entregar":
    case "agendar": {
      const x = await lerTrabalho(trabalhoId);
      if (item.operacao !== "agendar") exigirTrabalhoAberto(x);
      return;
    }
    case "reordenar": {
      const nova = String(item.para ?? "").split(",").map(Number);
      await mutarTrabalho(trabalhoId, (x) => {
        exigirTrabalhoAberto(x);
        if (!ehAds(x) && x.direcao.carrossel_infinito && x.direcao.cards.length > 1) throw new Error(MOTIVO_CONTINUO);
        const ordens = x.direcao.cards.map((c) => c.ordem).sort((a, b) => a - b).join(",");
        if (nova.slice().sort((a, b) => a - b).join(",") !== ordens) throw new Error("As lâminas mudaram desde a proposta. Peça de novo ao diretor.");
        return reordenarTrabalho(x as unknown as TrabalhoParaAcoes, nova) as unknown as Record<string, unknown>;
      });
      return { desfazer: { ordem: ordemInversa(nova) } };
    }
    case "mudar_formato": {
      let de: string | null = null;
      await mutarTrabalho(trabalhoId, (x) => {
        exigirTrabalhoAberto(x);
        if (ehAds(x)) throw new Error("O formato do criativo de anúncio é escolhido na Mesa Ads.");
        de = typeof x.direcao.formato === "string" ? x.direcao.formato : null;
        return { direcao: { ...x.direcao, formato: String(item.para) } };
      });
      return { desfazer: { formato: de } };
    }
    case "trocar_texto": {
      let antes: Record<string, unknown> = {};
      let depois = "";
      await mutarTrabalho(trabalhoId, (x) => {
        exigirTrabalhoAberto(x);
        const r = trocarTextoDaLamina(x as unknown as TrabalhoParaAcoes, ordem, String(item.para ?? ""));
        antes = r.antes;
        const card = (r.patch.direcao.cards as Array<{ ordem: number; texto_exato?: string }>).find((c) => c.ordem === ordem);
        depois = String(card?.texto_exato ?? "");
        return r.patch as unknown as Record<string, unknown>;
      });
      return { desfazer: { ordem, ...antes, texto_depois: depois } };
    }
    case "arquivar_versoes": {
      let versoes: number[] = [];
      await mutarTrabalho(trabalhoId, (x) => {
        exigirTrabalhoAberto(x);
        const r = arquivarVersoesDaLamina(x as unknown as TrabalhoParaAcoes, ordem);
        versoes = r.versoes;
        return r.patch as unknown as Record<string, unknown>;
      });
      return { desfazer: { ordem, versoes } };
    }
    case "refazer": {
      // Quem gera é a tela (gerar_card, com o custo mostrado antes): aqui só confere que ainda dá.
      const x = await lerTrabalho(trabalhoId);
      exigirTrabalhoAberto(x);
      if (!x.direcao.cards.some((c) => c.ordem === ordem)) throw new Error(`A lâmina ${ordem} não existe mais.`);
      return;
    }
    default:
      throw new Error("Operação desconhecida.");
  }
}

/** Desfaz uma operação do diretor com o que ela guardou. */
async function desfazerItemDoDiretor(trabalhoId: string, r: ResultadoDoItem) {
  const d = (r.desfazer ?? {}) as Record<string, unknown>;
  const ordem = Number(d.ordem);
  switch (r.operacao) {
    // Frente RO, fase 2.
    case "aplicar_mudanca": {
      await mutarTrabalho(trabalhoId, (x) => {
        if (d.alvo === "lamina") {
          const antes = d.card_antes as CardDirecao;
          if (!antes || !x.direcao.cards.some((c) => c.ordem === antes.ordem)) throw new Error("A lâmina mudou de lugar depois. Ajuste pela tela.");
          return { direcao: { ...x.direcao, cards: x.direcao.cards.map((c) => (c.ordem === antes.ordem ? antes : c)) } };
        }
        return {
          direcao: {
            ...x.direcao,
            conceito: typeof d.conceito === "string" ? d.conceito : x.direcao.conceito,
            fio_visual: typeof d.fio_visual === "string" ? d.fio_visual : null,
            estilo_pedido: typeof d.estilo_pedido === "string" ? d.estilo_pedido : null,
            ...(d.pedido_depois !== undefined && x.direcao.pedido_confirmado?.em === d.pedido_depois
              ? { pedido_confirmado: lerPedidoConfirmado(d.pedido_antes) ?? undefined }
              : {}),
          },
        };
      });
      return;
    }
    case "mudar_fidelidade": {
      await mutarTrabalho(trabalhoId, (x) => {
        const a = x.direcao.arte_rapida;
        if (!a) return {};
        return { direcao: { ...x.direcao, arte_rapida: { ...a, fidelidade: fidelidadeValida(d.fidelidade) } } };
      });
      return;
    }
    case "mudar_qualidade": {
      await mutarTrabalho(trabalhoId, () => ({ qualidade: typeof d.qualidade === "string" && d.qualidade ? d.qualidade : QUALIDADE_PADRAO }));
      return;
    }
    case "tirar_lamina": {
      await mutarTrabalho(trabalhoId, (x) => devolverLaminaAoTrabalho(x as unknown as TrabalhoParaAcoes, String(d.chave || ""), typeof d.total_depois === "number" ? d.total_depois : undefined) as unknown as Record<string, unknown>);
      return;
    }
    case "adicionar_lamina":
    case "duplicar_lamina": {
      await mutarTrabalho(trabalhoId, (x) => tirarCopiaDoTrabalho(x as unknown as TrabalhoParaAcoes, ordem, typeof d.total_depois === "number" ? d.total_depois : undefined) as unknown as Record<string, unknown>);
      return;
    }
    case "trocar_logo": {
      await mutarTrabalho(trabalhoId, (x) => {
        const volta = escolhaDaLogo(d.logo);
        if (d.ordem == null) {
          const direcao = { ...x.direcao } as Direcao;
          if (volta) direcao.logo_escolhida = volta;
          else delete direcao.logo_escolhida;
          return { direcao };
        }
        return {
          direcao: {
            ...x.direcao,
            cards: x.direcao.cards.map((c) => {
              if (c.ordem !== ordem) return c;
              const semLogo = { ...c };
              delete semLogo.logo;
              return volta ? { ...semLogo, logo: volta } : semLogo;
            }),
          },
        };
      });
      return;
    }
    case "tirar_referencias": {
      const refs = Array.isArray(d.referencias_ids) ? (d.referencias_ids as unknown[]).map(String) : [];
      await mutarTrabalho(trabalhoId, (x) => ({ direcao: { ...x.direcao, cards: x.direcao.cards.map((c) => (c.ordem === ordem ? { ...c, referencias_ids: refs } : c)) } }));
      return;
    }
    case "reordenar": {
      const volta = Array.isArray(d.ordem) ? (d.ordem as unknown[]).map(Number) : [];
      await mutarTrabalho(trabalhoId, (x) => {
        if (volta.length !== x.direcao.cards.length) throw new Error("As lâminas mudaram depois. Mude a ordem pela tela.");
        return reordenarTrabalho(x as unknown as TrabalhoParaAcoes, volta) as unknown as Record<string, unknown>;
      });
      return;
    }
    case "mudar_formato": {
      await mutarTrabalho(trabalhoId, (x) => {
        const direcao = { ...x.direcao } as Record<string, unknown>;
        if (typeof d.formato === "string" && d.formato) direcao.formato = d.formato;
        else delete direcao.formato;
        return { direcao };
      });
      return;
    }
    case "trocar_texto": {
      await mutarTrabalho(trabalhoId, (x) => {
        const cards = x.direcao.cards.map((c) => {
          if (c.ordem !== ordem) return c;
          if (typeof d.texto_depois === "string" && c.texto_exato !== d.texto_depois) throw new Error("O texto da lâmina mudou depois. Ajuste pela tela.");
          const volta = { ...c, texto_exato: String(d.texto_exato ?? c.texto_exato) } as CardDirecao;
          if (Array.isArray(d.blocos)) volta.blocos = d.blocos as CardDirecao["blocos"];
          else volta.blocos = blocosDoTexto(volta.texto_exato, c.funcao);
          return volta;
        });
        return { direcao: { ...x.direcao, cards } };
      });
      return;
    }
    case "arquivar_versoes": {
      const versoes = Array.isArray(d.versoes) ? (d.versoes as unknown[]).map(Number) : [];
      await mutarTrabalho(trabalhoId, (x) => devolverVersoesDaLamina(x as unknown as TrabalhoParaAcoes, ordem, versoes) as unknown as Record<string, unknown>);
      return;
    }
    default:
      return;
  }
}

/** Frente RO, fase 2: tira os ids desfeitos da lista de aplicadas do cartão das mudanças. */
async function tirarDasAplicadas(mensagemId: string, clientId: string, ids: string[]) {
  const { data } = await servico().from("agente_mensagens").select("id, anexos").eq("id", mensagemId).eq("client_id", clientId).maybeSingle();
  const anexos = data && Array.isArray((data as { anexos?: unknown }).anexos) ? ((data as { anexos: Record<string, unknown>[] }).anexos) : null;
  if (!anexos) return;
  const novos = anexos.map((a) => (a && a.tipo === "mudancas" && Array.isArray(a.aplicadas) ? { ...a, aplicadas: (a.aplicadas as string[]).filter((x) => ids.indexOf(x) < 0) } : a));
  await servico().from("agente_mensagens").update({ anexos: novos }).eq("id", mensagemId).eq("client_id", clientId);
}

/**
 * plano_passo { mensagem_id, plano_id?, passo_id?, estado?, motivo?, versao_antes?, versoes_depois?, custo_usd?, plano? }
 * Frente RO, fase 2: a tela executa o plano do diretor passo a passo (gerar e
 * conferir, ajustar o texto, entregar, Agendar do Estúdio) e grava aqui o
 * andamento de cada passo e a prova (as versões de antes e depois). Parar e
 * descartar valem para os passos que não começaram. Sem custo.
 */
async function planoPasso(ch: Chamador, corpo: Record<string, unknown>) {
  const id = texto(corpo.mensagem_id, 64);
  if (!UUID.test(id)) throw new ErroEstudio(400, "mensagem_invalida", "mensagem_id precisa ser um UUID.");
  const { data, error } = await servico().from("agente_mensagens").select("id, client_id, conversa_id, anexos").eq("id", id).maybeSingle();
  if (error) throw new ErroEstudio(503, "mensagem_indisponivel", "Não foi possível ler a mensagem do diretor.");
  const linha = data as { id: string; client_id: string; conversa_id: string | null; anexos: unknown } | null;
  if (!linha) throw new ErroEstudio(404, "mensagem_inexistente", "Mensagem não encontrada.");
  await garantirAcesso(ch, linha.client_id);
  const anexos = Array.isArray(linha.anexos) ? (linha.anexos as Record<string, unknown>[]).slice() : [];
  const planoId = texto(corpo.plano_id, 80);
  const i = anexos.findIndex((a) => a && a.tipo === TIPO_DO_PLANO && (!planoId || a.id === planoId));
  if (i < 0) throw new ErroEstudio(404, "plano_inexistente", "Esta mensagem não tem plano do diretor.");
  const plano = planoDoAnexo(anexos[i]);
  if (!plano) throw new ErroEstudio(404, "plano_inexistente", "Esta mensagem não tem plano do diretor.");
  const estados = ["pendente", "executando", "feito", "falhou", "parado"];
  const m: MudancaDoPasso = {
    ...(corpo.passo_id ? { passo_id: texto(corpo.passo_id, 20) } : {}),
    ...(estados.indexOf(String(corpo.estado)) >= 0 ? { estado: corpo.estado as MudancaDoPasso["estado"] } : {}),
    ...(corpo.motivo !== undefined ? { motivo: corpo.motivo == null ? null : texto(corpo.motivo, 300) } : {}),
    ...(typeof corpo.versao_antes === "number" ? { versao_antes: corpo.versao_antes } : {}),
    ...(Array.isArray(corpo.versoes_depois) ? { versoes_depois: (corpo.versoes_depois as unknown[]).map(Number) } : {}),
    ...(typeof corpo.custo_usd === "number" ? { custo_usd: corpo.custo_usd } : {}),
    ...(["confirmar", "parar", "descartar", "terminar"].indexOf(String(corpo.plano)) >= 0 ? { plano: corpo.plano as MudancaDoPasso["plano"] } : {}),
  };
  let novo: PlanoDoDiretor;
  try {
    novo = planoComPasso(plano, m);
  } catch (e) {
    throw new ErroEstudio(409, "plano_fechado", e instanceof Error ? e.message : "O plano não aceita mais este passo.");
  }
  const passo = m.estado === "executando" && novo.confirmado_em
    ? novo.passos.find((p) => p.id === m.passo_id && p.estado === "executando")
    : null;
  const proposta = anexos.find((a) => a?.tipo === "mudancas");
  const sugeridas: MudancaProposta[] = Array.isArray(proposta?.mudancas) ? proposta.mudancas : [];
  const aplicadas: string[] = Array.isArray(proposta?.aplicadas) ? proposta.aplicadas : [];
  const alvo = alvoDasMudancas(sugeridas);
  const ordensDoPlano = new Set(novo.passos.filter((p) => p.operacao === "refazer" || p.operacao === "variacoes").map((p) => p.ordem));
  const escopoConfirmado = sugeridas.length
    ? sugeridas.every((m) => aplicadas.includes(m.id)) && (alvo === "conjunto" || alvo === passo?.ordem)
    : ordensDoPlano.size === 1;
  const pedido = escopoConfirmado ? pedidoDoAnexo(anexos) : null;
  if (pedido && passo && passo.ordem !== null &&
      (passo.operacao === "refazer" || passo.operacao === "variacoes") && linha.conversa_id) {
    const { data: conversa, error: erroConversa } = await servico().from("agente_conversas").select("referencia_id")
      .eq("id", linha.conversa_id).eq("client_id", linha.client_id).eq("agente", "diretor_arte")
      .eq("referencia_tipo", REFERENCIA_DA_CONVERSA).maybeSingle();
    if (erroConversa || !conversa?.referencia_id) throw new ErroEstudio(409, "trabalho_do_plano_indisponivel", "O trabalho deste plano não está disponível.");
    const trabalho = await trabalhoComAcesso(ch, conversa.referencia_id);
    const ordem = passo.ordem;
    await mutarTrabalho(trabalho.id, (x) => {
      exigirTrabalhoAberto(x);
      return { direcao: comTituloDaArte(confirmarPedidoNaDirecao(x.direcao, pedido, [ordem])) };
    });
  }
  anexos[i] = novo as unknown as Record<string, unknown>;
  const { error: erroGravar } = await servico().from("agente_mensagens").update({ anexos }).eq("id", linha.id).eq("client_id", linha.client_id);
  if (erroGravar) throw new ErroEstudio(503, "plano_nao_gravado", "O passo foi feito, mas o andamento não foi gravado na conversa. Atualize a tela.");
  if (novo.terminado_em && !plano.terminado_em && linha.conversa_id) {
    await gravarMensagens(linha.conversa_id, linha.client_id, [{ papel: "sistema", conteudo: `Diretor: plano ${resumoDoPlano(novo)}.` }]).catch(nuloComLog("estudio-arte: fim do plano não gravado", { mensagem_id: linha.id }));
  }
  return json({ plano: novo, custo_usd: 0 });
}

/**
 * desfazer_versao { trabalho_id, ordem, versao } (frente RO, fase 2): o
 * "Desfazer" do ajuste e dos passos do plano. A versão atual sai da lista e
 * fica guardada em direcao.versoes_arquivadas (nenhum arquivo é apagado); a
 * anterior volta a ser a atual. Só a atual, e só com uma anterior. Sem custo.
 */
async function desfazerVersao(ch: Chamador, corpo: Record<string, unknown>) {
  const t = await trabalhoComAcesso(ch, texto(corpo.trabalho_id, 64));
  garantirEditavel(t);
  const ordem = lerOrdem(corpo);
  const versao = Number(corpo.versao);
  const gravado = await mutarTrabalho(t.id, (x) => {
    const daLamina = x.cards.filter((v) => v.ordem === ordem);
    if (daLamina.length < 2) throw new ErroEstudio(409, "sem_versao_anterior", "Esta lâmina não tem versão anterior para voltar.");
    const atual = daLamina.reduce((a, b) => (b.versao > a.versao ? b : a));
    if (Number.isInteger(versao) && atual.versao !== versao) throw new ErroEstudio(409, "versao_mudou", "A versão atual mudou desde então; nada foi desfeito.");
    const naDirecao = (x.direcao as unknown as { versoes_arquivadas?: unknown }).versoes_arquivadas;
    const guardadas: unknown[] = Array.isArray(naDirecao) ? naDirecao : [];
    return {
      cards: x.cards.filter((v) => v !== atual),
      direcao: { ...x.direcao, versoes_arquivadas: guardadas.concat([{ ...atual, desfeita_em: new Date().toISOString(), desfeita_por: ch.userId }]) },
    };
  });
  const atual = versaoAtual(gravado, ordem);
  return json({ trabalho: gravado, ordem, versao_atual: atual ? atual.versao : null, custo_usd: 0 });
}

/** A proposta guardada na mensagem do diretor, com o trabalho conferido (mesmo cliente, com acesso). */
async function propostaDoDiretor(ch: Chamador, corpo: Record<string, unknown>) {
  let guardada: AcaoGuardada;
  try {
    guardada = await acaoGuardadaNaMensagem(servico(), corpo.mensagem_id, (clientId) => garantirAcesso(ch, clientId), { acaoId: corpo.acao_id, agente: "estudio" });
  } catch (e) {
    throw comoErroDoEstudio(e);
  }
  const trabalhoId = String((guardada.acao.contexto ?? {}).trabalho_id ?? "");
  const t = await trabalhoComAcesso(ch, trabalhoId);
  if (t.client_id !== guardada.mensagem.client_id) throw new ErroEstudio(403, "trabalho_de_outro_cliente", "O trabalho não é deste cliente.");
  return { guardada, t };
}

/**
 * executar_acao_agente { mensagem_id, acao_id?, descartar? }: a equipe
 * confirmou (ou cancelou) o que o diretor propôs na conversa. Executa item a
 * item, na ordem da proposta; o que não pôde volta com o motivo. As lâminas a
 * refazer voltam em gerar_de_novo: a tela gera pelo caminho de sempre.
 */
async function executarAcaoDoDiretor(ch: Chamador, corpo: Record<string, unknown>) {
  const { guardada, t } = await propostaDoDiretor(ch, corpo);
  const inicio = Date.now();
  let r: { anexo: AcaoDoAgente; resultados: ResultadoDoItem[] };
  try {
    // Numa chamada só (sem passos): o "refazer" volta em gerar_de_novo e a tela gera uma vez.
    r = await confirmarAcaoGuardada(guardada, (item, acao) => executarItemDoDiretor(t.id, item, acao), { descartar: corpo.descartar === true, userId: ch.userId, lote: 1, caminho: () => caminhoDoTrabalho(t) });
  } catch (e) {
    throw comoErroDoEstudio(e);
  }
  if (corpo.descartar === true) return json({ anexo: r.anexo });
  const feitos = r.resultados.filter((x) => x.ok).length;
  const falhas = r.resultados.length - feitos;
  if (guardada.mensagem.conversa_id) {
    await gravarMensagens(guardada.mensagem.conversa_id, t.client_id, [{ papel: "sistema", conteudo: `Diretor: ${textoDoResultado(r.resultados)}.` }]).catch(nuloComLog("estudio-arte: mensagem do diretor não gravada", { trabalho_id: t.id }));
  }
  await auditLog({
    correlationId: crypto.randomUUID(), toolName: "estudio_acao_do_diretor", origin: "mesa:estudio-arte",
    keyId: `mesa:estudio-arte:${ch.userId}`, scopes: ["studio:write"],
    input: { client_id: t.client_id, trabalho_id: t.id, mensagem_id: guardada.mensagem.id, operacoes: r.anexo.itens.map((i) => i.operacao) },
    success: falhas === 0, statusCode: 200, durationMs: Date.now() - inicio, resultRef: t.id,
  });
  return json({ anexo: r.anexo, feitos, falhas, gerar_de_novo: ordensParaGerarDeNovo(r.anexo), trabalho: await lerTrabalho(t.id) });
}

/** desfazer_acao_agente { mensagem_id, acao_id? }: volta o que a ação mudou (refazer não tem volta: a versão nova fica, a anterior também). */
async function desfazerAcaoDoDiretor(ch: Chamador, corpo: Record<string, unknown>) {
  const { guardada, t } = await propostaDoDiretor(ch, corpo);
  let r: { anexo: AcaoDoAgente; voltaram: number; falharam: Array<{ ref: string; titulo: string; motivo: string }> };
  try {
    r = await desfazerAcaoGuardada(guardada, (x) => desfazerItemDoDiretor(t.id, x), { userId: ch.userId });
  } catch (e) {
    throw comoErroDoEstudio(e);
  }
  if (guardada.mensagem.conversa_id) {
    await gravarMensagens(guardada.mensagem.conversa_id, t.client_id, [{ papel: "sistema", conteudo: `Diretor: ação desfeita (${r.voltaram} ${r.voltaram === 1 ? "item voltou" : "itens voltaram"}).` }]).catch(nuloComLog("estudio-arte: mensagem do diretor não gravada", { trabalho_id: t.id }));
  }
  // Frente RO, fase 2: as mudanças desfeitas voltam a ser propostas (o cartão deixa de dizer "Aplicada").
  const desfeitas = (guardada.acao.resultados || []).filter((x) => x.ok && x.operacao === OPERACAO_DA_MUDANCA)
    .map((x) => String(guardada.acao.itens.find((i) => i.ref === x.ref && i.operacao === x.operacao)?.para || ""))
    .filter(Boolean);
  if (desfeitas.length) await tirarDasAplicadas(guardada.mensagem.id, t.client_id, desfeitas).catch(nuloComLog("estudio-arte: aplicadas não atualizadas no desfazer", { trabalho_id: t.id }));
  await auditLog({
    correlationId: crypto.randomUUID(), toolName: "estudio_desfazer_acao_do_diretor", origin: "mesa:estudio-arte",
    keyId: `mesa:estudio-arte:${ch.userId}`, scopes: ["studio:write"],
    input: { client_id: t.client_id, trabalho_id: t.id, mensagem_id: guardada.mensagem.id },
    success: r.falharam.length === 0, statusCode: 200, durationMs: 0, resultRef: t.id,
  });
  return json({ anexo: r.anexo, voltaram: r.voltaram, falharam: r.falharam, trabalho: await lerTrabalho(t.id) });
}

// ------------------------------------------------ fila de geração (frente G)
//
// "Gerar" vira trabalho no servidor (public.estudio_fila, SQL G-01): a tela
// pede (enfileirar), a função responde na hora e roda um passo por invocação
// em segundo plano (EdgeRuntime.waitUntil). Ao fim de cada passo, chama o
// próximo com o login de quem pediu: a conferência de acesso ao cliente roda
// em todo passo, igual à chamada direta. Regra dos passos e tetos em
// fila-de-geracao.ts. Sem a tabela, fila_indisponivel e a tela gera como antes.

const TABELA_DA_FILA = "estudio_fila";
const COLUNAS_DA_FILA =
  "id, client_id, trabalho_id, ordem, lote_id, status, etapa, paralelo, corrigir_sozinho, rodadas, tentativas, max_tentativas, passos, versoes_antes, trava_token, custo_usd, pedido_por, marca_id, proxima_em, criado_em, iniciado_em, concluido_em, erro_codigo, erro_mensagem, aviso";

function filaAusente(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  return error.code === "42P01" || error.code === "42883" || error.code === "PGRST202" || error.code === "PGRST205" ||
    /estudio_fila|schema cache|does not exist/i.test(String(error.message || ""));
}

const erroDaFila = (error: { code?: string; message?: string } | null | undefined) =>
  filaAusente(error)
    ? new ErroEstudio(503, "fila_indisponivel", "A fila de geração ainda não foi ativada no banco.")
    : new ErroEstudio(503, "fila_fora_do_ar", "Não foi possível usar a fila de geração agora. Tente de novo.");

/** Trabalho depois da resposta; sem EdgeRuntime (teste local), devolve false e quem chamou espera. */
function emSegundoPlano(p: Promise<unknown>): boolean {
  const er = (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime;
  if (er && typeof er.waitUntil === "function") {
    er.waitUntil(p.catch(() => null));
    return true;
  }
  return false;
}

const esperarMs = (ms: number) => new Promise<void>((ok) => setTimeout(ok, ms));

/** Quanto o chute espera pelo "aceito" (202) da próxima invocação antes de largar a conexão. */
const ESPERA_DO_ACEITE_MS = 45_000;

/**
 * Chama processar_fila de novo com o login de quem pediu (no máximo o teto global de vezes).
 *
 * 14/11/2026: o chute só DISPARA a próxima invocação (ela responde 202 e roda o passo no segundo plano dela).
 * Saiu o AbortSignal.timeout(20 s): abortar o pedido no meio podia derrubar a invocação seguinte antes de ela
 * pegar o passo e quebrava a corrente. Agora o chute espera o aceite por até 45 s e, sem resposta, só larga a
 * conexão (não aborta). Falha de rede ou 5xx: uma nova tentativa depois de 2 s; depois disso a vigia retoma.
 * `esperaMs`: chute com espera (fundo ocupado, nova tentativa), sem gastar CPU enquanto espera.
 */
function chutarFila(token: string, vezes: number, esperaMs = 0) {
  const url = `${Deno.env.get("SUPABASE_URL")}/functions/v1/estudio-arte`;
  const anon = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  const n = Math.max(0, Math.min(vezes, LIMITES_DA_FILA.GLOBAL));
  const disparar = async (): Promise<boolean> => {
    try {
      const pedido = fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, ...(anon ? { apikey: anon } : {}) },
        body: JSON.stringify({ acao: "processar_fila" }),
      }).then(async (r) => {
        await r.body?.cancel().catch(() => null);
        return r.status < 500;
      });
      // Sem aceite no tempo: larga (a invocação seguinte segue viva do lado dela) e conta como disparado.
      return await Promise.race([pedido, esperarMs(ESPERA_DO_ACEITE_MS).then(() => true)]);
    } catch {
      return false;
    }
  };
  for (let i = 0; i < n; i++) {
    const p = (async () => {
      if (esperaMs > 0) await esperarMs(esperaMs);
      if (await disparar()) return;
      await esperarMs(2_000);
      if (!(await disparar())) console.error("estudio-arte: chute da fila falhou duas vezes (a vigia do painel retoma)");
    })();
    emSegundoPlano(p);
  }
}

function itemDaFila(linha: Record<string, unknown>): ItemDaFila {
  const n = (v: unknown, padrao = 0) => {
    if (v === null || v === undefined || v === "") return padrao;
    const x = Number(v);
    return Number.isFinite(x) ? x : padrao;
  };
  return {
    id: String(linha.id),
    client_id: String(linha.client_id),
    trabalho_id: String(linha.trabalho_id),
    ordem: n(linha.ordem),
    lote_id: String(linha.lote_id),
    status: String(linha.status) as ItemDaFila["status"],
    etapa: String(linha.etapa) as EtapaDaFila,
    paralelo: n(linha.paralelo, 1),
    corrigir_sozinho: linha.corrigir_sozinho === true,
    rodadas: n(linha.rodadas),
    tentativas: n(linha.tentativas),
    max_tentativas: n(linha.max_tentativas, LIMITES_DA_FILA.MAX_TENTATIVAS),
    passos: n(linha.passos),
    versoes_antes: linha.versoes_antes === null || linha.versoes_antes === undefined ? null : n(linha.versoes_antes),
    trava_token: typeof linha.trava_token === "string" ? linha.trava_token : null,
    custo_usd: n(linha.custo_usd),
    pedido_por: typeof linha.pedido_por === "string" ? linha.pedido_por : null,
    marca_id: typeof linha.marca_id === "string" ? linha.marca_id : null,
  };
}

const PASSOS_DA_FILA: Record<EtapaDaFila, (ch: Chamador, corpo: Record<string, unknown>) => Promise<Response>> = {
  fundo: prepararFundo,
  gerar: gerarCard,
  conferir: conferirCard,
  corrigir: corrigirCard,
};

/** Roda a mesma ação da chamada direta (gerar_card etc.), com o login de quem pediu. */
async function executarPassoDaFila(ch: Chamador, etapa: EtapaDaFila, item: ItemDaFila): Promise<ResultadoDoPasso> {
  const corpo: Record<string, unknown> = { trabalho_id: item.trabalho_id, ordem: item.ordem };
  if (item.marca_id) corpo.marca_id = item.marca_id;
  try {
    const r = await PASSOS_DA_FILA[etapa](ch, corpo);
    const body = (await r.json().catch(() => ({}))) as Record<string, unknown>;
    if (!r.ok || typeof body.error === "string") {
      return { ok: false, codigo: String(body.error ?? "erro_interno"), mensagem: texto(body.mensagem, 500) || "Falha no estúdio." };
    }
    return { ok: true, corpo: body };
  } catch (e) {
    // Frente FS: a fila já grava o código; o motivo agora também fica no log.
    if (e instanceof ErroEstudio || e instanceof IaMotorErro || e instanceof JevErro) registrarFalha("estudio-arte: passo da fila falhou", e, { etapa });
    if (e instanceof ErroEstudio) return { ok: false, codigo: e.codigo, mensagem: e.message };
    if (e instanceof IaMotorErro) return { ok: false, codigo: e.codigo, mensagem: MENSAGEM_MOTOR[e.codigo] ?? e.message };
    if (e instanceof JevErro) return { ok: false, codigo: "jev_indisponivel", mensagem: "A conferência do Jev não respondeu." };
    console.error("estudio-arte: falha na fila", { etapa, erro: e instanceof Error ? e.name : "desconhecido" });
    return { ok: false, codigo: "erro_interno", mensagem: "Erro inesperado no estúdio." };
  }
}

function dependenciasDaFila(ch: Chamador): DependenciasDaFila {
  const db = servico();
  return {
    pegar: async (token) => {
      const { data, error } = await db.rpc("estudio_fila_pegar", {
        _token: token,
        _pedido_por: ch.userId,
        _global: LIMITES_DA_FILA.GLOBAL,
        _trava_segundos: LIMITES_DA_FILA.TRAVA_SEGUNDOS,
      });
      if (error) throw erroDaFila(error);
      const linha = Array.isArray(data) ? data[0] : data;
      return linha && typeof linha === "object" ? itemDaFila(linha as Record<string, unknown>) : null;
    },
    versoes: async (item) => (await lerTrabalho(item.trabalho_id)).cards.filter((c) => c.ordem === item.ordem).length,
    gravar: async (item, token, campos) => {
      const { data, error } = await db.from(TABELA_DA_FILA).update(campos).eq("id", item.id).eq("trava_token", token).select("id").maybeSingle();
      return !error && !!data;
    },
    executar: (etapa, item) => executarPassoDaFila(ch, etapa, item),
    pararLote: async (item, codigo) => {
      const agora = new Date().toISOString();
      await db.from(TABELA_DA_FILA)
        .update({ status: "cancelado", erro_codigo: codigo, erro_mensagem: MENSAGEM_MOTOR[codigo] ?? "O lote parou.", concluido_em: agora, atualizado_em: agora })
        .eq("lote_id", item.lote_id)
        .eq("status", "fila")
        .in("etapa", ["gerar", "fundo"]);
    },
    agora: () => new Date(),
  };
}

/**
 * enfileirar { trabalho_id, ordens[], corrigir_sozinho? }: as lâminas entram
 * na fila do servidor e a função responde na hora. Lâmina que já está na
 * fila não entra de novo. A geração segue sem a tela aberta.
 */
async function enfileirar(ch: Chamador, corpo: Record<string, unknown>) {
  const t = await trabalhoComAcesso(ch, texto(corpo.trabalho_id, 64));
  garantirEditavel(t);
  const ordens = ordensDoPedido(corpo.ordens, t.direcao.cards.map((c) => c.ordem));
  if (!ordens.length) throw new ErroEstudio(400, "sem_laminas", "Escolha ao menos uma lâmina da direção.");
  const db = servico();
  const { data: ativos, error: erroAtivos } = await db.from(TABELA_DA_FILA).select("ordem").eq("trabalho_id", t.id).in("status", ["fila", "rodando"]);
  if (erroAtivos) throw erroDaFila(erroAtivos);
  const jaNaFila = (ativos ?? []).map((a) => Number((a as { ordem: unknown }).ordem));
  const novas = ordens.filter((o) => jaNaFila.indexOf(o) < 0);
  const paralelo = !ehAds(t) && t.direcao.carrossel_infinito ? LIMITES_DA_FILA.PARALELO_CONTINUO : LIMITES_DA_FILA.PARALELO_NORMAL;
  const marca = texto(corpo.marca_id, 64);
  const agora = Date.now();
  const lote = crypto.randomUUID();
  const linhas = novas.map((ordem, i) => ({
    client_id: t.client_id,
    trabalho_id: t.id,
    ordem,
    lote_id: lote,
    paralelo,
    corrigir_sozinho: corpo.corrigir_sozinho === true,
    max_tentativas: LIMITES_DA_FILA.MAX_TENTATIVAS,
    pedido_por: ch.userId,
    marca_id: UUID.test(marca) ? marca : null,
    // Um milissegundo entre elas: a fila anda na ordem das lâminas (o contínuo depende disso).
    proxima_em: new Date(agora + i).toISOString(),
  }));
  const itens: Record<string, unknown>[] = [];
  if (linhas.length) {
    const { data, error } = await db.from(TABELA_DA_FILA).insert(linhas).select(COLUNAS_DA_FILA);
    if (error && error.code === "23505") {
      // Corrida com outra aba pedindo a mesma lâmina: entra uma a uma, a repetida fica de fora.
      for (const l of linhas) {
        const r = await db.from(TABELA_DA_FILA).insert(l).select(COLUNAS_DA_FILA).maybeSingle();
        if (r.data) itens.push(r.data as Record<string, unknown>);
      }
    } else if (error) {
      throw erroDaFila(error);
    } else {
      itens.push(...((data ?? []) as Record<string, unknown>[]));
    }
  }
  // 14/11/2026: com a capa no lote e ainda sem versão, uma corrente só. As outras lâminas esperam a capa
  // (capa_pendente) e é ela que as solta ao sair do gerar; a segunda corrente só gastaria passos esperando.
  const capaNoLote = novas.length > 1 && novas.indexOf(1) >= 0 && !versaoAtual(t, 1);
  if (itens.length) chutarFila(ch.token, capaNoLote ? 1 : Math.min(itens.length, paralelo));
  return json({ lote_id: lote, itens, ja_na_fila: jaNaFila.filter((o) => ordens.indexOf(o) >= 0) });
}

/**
 * cancelar_fila { trabalho_id, ordens? }: tira da fila o que ainda não
 * começou a gerar. A lâmina que já está gerando termina e é conferida (como o
 * "Parar" de antes).
 */
async function cancelarFila(ch: Chamador, corpo: Record<string, unknown>) {
  const t = await trabalhoComAcesso(ch, texto(corpo.trabalho_id, 64));
  const agora = new Date().toISOString();
  let q = servico().from(TABELA_DA_FILA)
    .update({ status: "cancelado", erro_codigo: "cancelado_pela_equipe", erro_mensagem: "Parado pela equipe.", concluido_em: agora, atualizado_em: agora })
    .eq("trabalho_id", t.id)
    .eq("status", "fila")
    .in("etapa", ["gerar", "fundo"]);
  const ordens = Array.isArray(corpo.ordens) ? ordensDoPedido(corpo.ordens, t.direcao.cards.map((c) => c.ordem)) : [];
  if (ordens.length) q = q.in("ordem", ordens);
  const { data, error } = await q.select("ordem");
  if (error) throw erroDaFila(error);
  // O lote pode ter acabado aqui: o trabalho não fica "gerando" sem nada na fila.
  if ((data ?? []).length) await assentarTrabalho(t.id);
  return json({ canceladas: (data ?? []).map((d) => Number((d as { ordem: unknown }).ordem)) });
}

// ---------------------------------------------- vigia e fim do lote (14/11/2026)

const COLUNAS_DA_VIGIA = `${COLUNAS_DA_FILA}, trava_ate, atualizado_em`;

/**
 * A vigia da fila com a chave de serviço: olha as linhas "rodando" de TODAS as pessoas (a RPC só vê as de quem
 * chamou) e nunca gera nada, só muda a linha (decidirPreso em fila-de-geracao.ts). A arte da lâmina é lida do
 * trabalho só quando a regra precisa (trava vencida ou passo velho), uma leitura por trabalho na volta.
 */
function dependenciasDaVigia(): DependenciasDaVigia {
  const db = servico();
  const cards: Record<string, Promise<VersaoCard[] | null>> = {};
  const cardsDe = (trabalhoId: string) => {
    if (!cards[trabalhoId]) {
      cards[trabalhoId] = (async () => {
        const { data, error } = await db.from("estudio_trabalhos").select("cards").eq("id", trabalhoId).maybeSingle();
        if (error || !data) return null;
        const lista = (data as { cards?: unknown }).cards;
        return Array.isArray(lista) ? (lista as VersaoCard[]) : [];
      })();
    }
    return cards[trabalhoId];
  };
  return {
    presos: async () => {
      const { data, error } = await db.from(TABELA_DA_FILA).select(COLUNAS_DA_VIGIA).eq("status", "rodando").order("atualizado_em", { ascending: true }).limit(60);
      if (error) throw erroDaFila(error);
      return ((data ?? []) as unknown as Record<string, unknown>[]).map((l): ItemPreso => ({
        ...itemDaFila(l),
        trava_ate: typeof l.trava_ate === "string" ? l.trava_ate : null,
        atualizado_em: typeof l.atualizado_em === "string" ? l.atualizado_em : null,
      }));
    },
    arte: async (item) => {
      const lista = await cardsDe(item.trabalho_id);
      if (!lista) return null;
      const daLamina = lista.filter((c) => c && c.ordem === item.ordem);
      const ultima = daLamina.reduce<string | null>((m, c) => {
        const em = typeof c.criado_em === "string" ? c.criado_em : null;
        return em && (!m || em > m) ? em : m;
      }, null);
      return { versoes: daLamina.length, ultima_em: ultima };
    },
    aplicar: async (item, campos) => {
      // Só grava se a linha ainda é a mesma (rodando, mesma trava): passo vivo que terminou no meio vence a vigia.
      let q = db.from(TABELA_DA_FILA).update(campos).eq("id", item.id).eq("status", "rodando");
      q = item.trava_token ? q.eq("trava_token", item.trava_token) : q.is("trava_token", null);
      const { data, error } = await q.select("id").maybeSingle();
      return !error && !!data;
    },
    agora: () => new Date(),
  };
}

/**
 * Fim do lote: sem nada na fila para o trabalho, o status sai de "gerando" ("pronto" com todas as lâminas,
 * "dirigido" com lâmina faltando). Só mexe em trabalho "gerando" e só se ninguém gravou no meio.
 */
async function assentarTrabalho(trabalhoId: string): Promise<void> {
  try {
    const db = servico();
    const { data: ativos, error } = await db.from(TABELA_DA_FILA).select("id").eq("trabalho_id", trabalhoId).in("status", ["fila", "rodando"]).limit(1);
    if (error || (ativos ?? []).length) return;
    const { data } = await db.from("estudio_trabalhos").select("status, atualizado_em, cards, laminas:direcao->cards").eq("id", trabalhoId).maybeSingle();
    const t = data as { status?: string; atualizado_em?: string; cards?: unknown; laminas?: unknown } | null;
    if (!t || t.status !== "gerando" || !t.atualizado_em) return;
    const ordens = (lista: unknown) => (Array.isArray(lista) ? lista : []).map((c) => Number((c as { ordem?: unknown })?.ordem)).filter((n) => Number.isFinite(n));
    const status = statusDoTrabalhoEmProducao({ ordensDaDirecao: ordens(t.laminas), ordensComArte: ordens(t.cards), geracaoAtiva: false });
    await db.from("estudio_trabalhos").update({ status }).eq("id", trabalhoId).eq("status", "gerando").eq("atualizado_em", t.atualizado_em);
  } catch (e) {
    registrarFalha("estudio-arte: status do trabalho não assentou", e, { trabalho_id: trabalhoId });
  }
}

/**
 * Lote encerrado fora do passo (regra em assentarLotesEncerrados): a RPC estudio_fila_pegar fecha linhas sozinha
 * (pedido há mais de 12 h na fila, tentativas no fim) sem devolver os trabalhos. Só lê a fila e o status, e
 * entrega os trabalhos ainda "gerando" ao mesmo assentarTrabalho. Não gera nada e não marca erro.
 */
function dependenciasDoAssento(): DependenciasDoAssento {
  const db = servico();
  return {
    // Uma página por chamada (a regra pagina até achar os pendentes do teto); o id desempata a ordem entre páginas.
    encerrados: async (desde, aPartirDe, quantas) => {
      const { data, error } = await db.from(TABELA_DA_FILA).select("trabalho_id")
        .in("status", ["erro", "cancelado"])
        .gte("concluido_em", desde)
        .order("concluido_em", { ascending: false })
        .order("id", { ascending: false })
        .range(aPartirDe, aPartirDe + quantas - 1);
      // Página pedida depois do fim (total múltiplo exato da página): o PostgREST pode recusar a faixa. Acabou.
      if (error && aPartirDe > 0 && (error as { code?: string }).code === "PGRST103") return [];
      if (error) throw erroDaFila(error);
      return ((data ?? []) as { trabalho_id?: unknown }[]).map((l) => (typeof l.trabalho_id === "string" ? l.trabalho_id : ""));
    },
    gerando: async (trabalhos) => {
      const { data, error } = await db.from("estudio_trabalhos").select("id").in("id", trabalhos).eq("status", "gerando");
      if (error) throw new ErroEstudio(503, "trabalho_indisponivel", "Não foi possível ler o status dos trabalhos.");
      return ((data ?? []) as { id?: unknown }[]).map((t) => String(t.id));
    },
    assentar: assentarTrabalho,
    agora: () => new Date(),
  };
}

/** Sem passo para pegar: confere os lotes que a RPC encerrou sozinha. Nunca derruba o processar_fila. */
async function assentarEncerradosForaDoPasso(): Promise<void> {
  try {
    const trabalhos = await assentarLotesEncerrados(dependenciasDoAssento());
    if (trabalhos.length) console.warn("estudio-arte: lote encerrado fora do passo", { trabalhos });
  } catch (e) {
    registrarFalha("estudio-arte: lotes encerrados fora do passo não foram conferidos", e, {});
  }
}

/** Uma volta da vigia antes de pegar o passo. Nunca derruba o processar_fila: falha fica no log. */
async function vigiarAntesDePegar(): Promise<LinhaVigiada[]> {
  try {
    const feitas = await vigiarFila(dependenciasDaVigia());
    if (!feitas.length) return [];
    console.warn("estudio-arte: vigia da fila", { linhas: feitas.map((f) => ({ item: f.item.id, trabalho_id: f.item.trabalho_id, ordem: f.item.ordem, etapa: f.item.etapa, acao: f.acao })) });
    const fechados = [...new Set(feitas.filter((f) => f.acao === "feito" || f.acao === "erro").map((f) => f.item.trabalho_id))];
    for (const id of fechados) await assentarTrabalho(id);
    return feitas;
  } catch (e) {
    registrarFalha("estudio-arte: vigia da fila falhou", e, {});
    return [];
  }
}

/**
 * Passos e pedidos rodando nesta invocação. A função não consegue impedir o "CPU Time exceeded", mas o runtime
 * avisa antes de derrubar (beforeunload): o log diz o que estava em voo. A recuperação não depende deste log:
 * a linha da fila fica com a vigia (trava e arte gravada) e o pedido em segundo plano, com o pulso.
 */
const EM_VOO = new Map<string, Record<string, unknown>>();
try {
  (globalThis as { addEventListener?: (tipo: string, f: (ev: { detail?: { reason?: unknown } }) => void) => void }).addEventListener?.("beforeunload", (ev) => {
    if (!EM_VOO.size) return;
    console.warn("estudio-arte: a função vai parar com trabalho em voo (a vigia e o pulso recuperam)", { motivo: String(ev?.detail?.reason ?? "desconhecido"), em_voo: [...EM_VOO.values()] });
  });
} catch { /* runtime sem o evento: segue sem o log */ }

/** A capa saiu do gerar: as lâminas do trabalho que esperavam por ela (15 s por volta) andam agora. */
async function soltarQuemEsperavaACapa(item: ItemDaFila): Promise<void> {
  const agora = new Date().toISOString();
  const { error } = await servico().from(TABELA_DA_FILA)
    .update({ proxima_em: agora, aviso: null, atualizado_em: agora })
    .eq("trabalho_id", item.trabalho_id)
    .eq("status", "fila")
    .eq("etapa", "gerar")
    .neq("ordem", 1)
    .gt("proxima_em", agora);
  if (error) registrarFalha("estudio-arte: lâminas à espera da capa não foram soltas", error, { trabalho_id: item.trabalho_id });
}

/**
 * processar_fila {}: pega UM passo de quem chamou (pela trava do banco) e
 * responde na hora; o passo roda em segundo plano e, no fim, chama o próximo.
 * Chamado pela própria função (corrente) e pela vigia do painel.
 *
 * 14/11/2026: antes de pegar, a vigia resolve o que ficou preso em "rodando" de qualquer pessoa (função morta
 * por limite de CPU). Um passo por invocação continua valendo: gerar e conferir nunca rodam na mesma invocação.
 */
async function processarFila(ch: Chamador, _corpo: Record<string, unknown>) {
  const vigiadas = await vigiarAntesDePegar();
  // Linha de quem chamou que voltou para a fila com espera (função morta, tentativa contada): um chute na hora dela.
  for (const v of vigiadas) {
    if (v.acao !== "repetir" || v.item.pedido_por !== ch.userId) continue;
    const esperaS = LIMITES_DA_FILA.ESPERA_DA_REPETICAO_S * (v.item.tentativas + 1);
    if (esperaS <= LIMITES_DA_FILA.ESPERA_MAXIMA_DO_CHUTE_S) chutarFila(ch.token, 1, esperaS * 1000 + 500);
  }
  const deps = dependenciasDaFila(ch);
  const token = crypto.randomUUID();
  const item = await deps.pegar(token);
  if (!item) {
    // Nada para pegar. A RPC pode ter acabado de encerrar linhas sozinha (expiradas, tentativas no fim), e a
    // vigia só olha "rodando": o trabalho cujo lote acabou assim não fica "gerando".
    const assento = assentarEncerradosForaDoPasso();
    if (!emSegundoPlano(assento)) await assento;
    return json({ processando: null });
  }
  EM_VOO.set(item.id, { fila: item.id, trabalho_id: item.trabalho_id, ordem: item.ordem, etapa: item.etapa });
  const passo = processarItem(deps, item, token)
    .then(async (p) => {
      let chutes = 1;
      // A capa saiu do gerar: quem esperava por ela anda agora, com as correntes do paralelo do trabalho.
      if (capaLiberouAsOutras(item, p.etapa, p.mudanca)) {
        await soltarQuemEsperavaACapa(item);
        chutes = Math.max(1, item.paralelo);
      }
      // A linha fechou (feito, erro): se o lote acabou, o trabalho não fica "gerando".
      if (p.gravou && linhaFechada(p.mudanca.status)) await assentarTrabalho(item.trabalho_id);
      chutarFila(ch.token, chutes);
      // Esta linha ficou esperando (fundo ocupado, nova tentativa): um chute na hora em que ela pode andar.
      const espera = p.gravou ? esperaDoChute(p.mudanca, new Date()) : null;
      if (espera !== null) chutarFila(ch.token, 1, espera + 500);
    })
    .catch((e) => {
      console.error("estudio-arte: passo da fila falhou", { erro: e instanceof Error ? e.name : "desconhecido" });
      chutarFila(ch.token, 1);
    })
    .finally(() => EM_VOO.delete(item.id));
  if (!emSegundoPlano(passo)) await passo;
  return json({ processando: item.id, ordem: item.ordem, etapa: item.etapa }, 202);
}

// ------------------------------------- ações da lâmina em segundo plano (14/11/2026)
//
// ajustar_card, ajustar_texto, conferir_card e corrigir_card com `segundo_plano: true` (regra em segundo-plano.ts):
// a função confere o acesso, registra o pedido no trabalho, responde 202 e roda a MESMA ação depois da resposta.
// A tela acompanha pelo banco. Sem o `segundo_plano`, tudo segue como antes (resposta com fôlego).

const temSegundoPlano = () => typeof (globalThis as { EdgeRuntime?: { waitUntil?: unknown } }).EdgeRuntime?.waitUntil === "function";

const ROTULO_DO_PEDIDO: Record<AcaoEmSegundoPlano, string> = {
  ajustar_card: "ajuste",
  ajustar_texto: "ajuste de texto",
  conferir_card: "conferência",
  corrigir_card: "correção",
};

/**
 * Lê e grava os pedidos em segundo plano do trabalho com a trava otimista do trabalho (atualizado_em): não apaga
 * o que outra gravação fez no meio. `mudar` devolve o mapa novo ou null (nada a gravar). Devolve se gravou.
 */
async function gravarPedidos(trabalhoId: string, mudar: (pedidos: PedidosDoTrabalho) => PedidosDoTrabalho | null): Promise<boolean> {
  const db = servico();
  for (let tentativa = 0; tentativa < 5; tentativa++) {
    const { data, error } = await db.from("estudio_trabalhos").select("atualizado_em, direcao").eq("id", trabalhoId).maybeSingle();
    if (error || !data) return false;
    const linha = data as { atualizado_em: string; direcao: Record<string, unknown> | null };
    if (!linha.direcao || typeof linha.direcao !== "object") return false;
    const novo = mudar(pedidosDoTrabalho(linha.direcao.em_segundo_plano));
    if (!novo) return false;
    const r = await db.from("estudio_trabalhos")
      .update({ direcao: { ...linha.direcao, em_segundo_plano: novo } })
      .eq("id", trabalhoId)
      .eq("atualizado_em", linha.atualizado_em)
      .select("id")
      .maybeSingle();
    if (r.error) return false;
    if (r.data) return true;
  }
  return false;
}

/**
 * Aceita a ação em segundo plano: 202 com o pedido. Null quando não deu para registrar o pedido no trabalho
 * (quem chamou segue pelo caminho de antes, com fôlego). Lâmina com pedido vivo: 409 lamina_ocupada.
 */
async function aceitarEmSegundoPlano(ch: Chamador, acao: AcaoEmSegundoPlano, corpo: Record<string, unknown>, rodar: () => Promise<Response>): Promise<Response | null> {
  const t = await trabalhoComAcesso(ch, texto(corpo.trabalho_id, 64));
  const ordem = lerOrdem(corpo);
  const agora = new Date();
  const pedido = novoPedido({ id: crypto.randomUUID(), acao, ordem, por: ch.userId, versoes_antes: t.cards.filter((c) => c.ordem === ordem).length }, agora);
  const registrou = await gravarPedidos(t.id, (pedidos) => {
    const r = registrarPedido(pedidos, pedido, agora);
    if (!r.ok) {
      throw new ErroEstudio(409, "lamina_ocupada", `A lâmina ${ordem} já tem um pedido em andamento (${ROTULO_DO_PEDIDO[r.ocupada.acao]}). Espere terminar.`, { pedido: pedidoParaATela(r.ocupada) });
    }
    return r.pedidos;
  });
  if (!registrou) return null;

  EM_VOO.set(pedido.id, { pedido: pedido.id, acao, trabalho_id: t.id, ordem });
  const trabalho = (async () => {
    // Pulso: a tela sabe que a função segue viva. Um de cada vez; pulso que falha só atrasa o próximo.
    let pulsando = false;
    const relogio = setInterval(() => {
      if (pulsando) return;
      pulsando = true;
      gravarPedidos(t.id, (p) => pulsarPedido(p, ordem, pedido.id, new Date()))
        .catch(() => false)
        .finally(() => { pulsando = false; });
    }, LIMITES_DO_SEGUNDO_PLANO.PULSO_S * 1000);
    let final: Record<string, unknown>;
    try {
      const r = await rodar();
      const lido = (await r.json().catch(() => ({}))) as Record<string, unknown>;
      final = corpoComStatus(lido && typeof lido === "object" ? lido : {}, r.ok, r.status);
    } catch (e) {
      console.error("estudio-arte: ação em segundo plano falhou", { acao, erro: e instanceof Error ? e.name : "desconhecido" });
      final = { error: "erro_interno", mensagem: "Erro inesperado no estúdio. Tente de novo.", status_http: 500 };
    } finally {
      clearInterval(relogio);
    }
    // O resultado precisa chegar ao pedido: tenta de novo com espera curta (outra gravação no trabalho pode ganhar a corrida).
    for (let vez = 0; vez < 4; vez++) {
      let saiu = false;
      const gravou = await gravarPedidos(t.id, (p) => {
        const novo = concluirPedido(p, ordem, pedido.id, final, new Date());
        if (!novo) saiu = true;
        return novo;
      }).catch(() => false);
      if (gravou || saiu) break;
      await esperarMs(400 * (vez + 1));
    }
  })().finally(() => EM_VOO.delete(pedido.id));
  if (!emSegundoPlano(trabalho)) await trabalho;
  return json({ em_segundo_plano: true, pedido: pedidoParaATela(pedido) }, 202);
}

/**
 * O redator do Template (21/10; carrossel estilo X em 22/10): modelo do diretor de arte, a base do refino, a voz,
 * o contexto e o cérebro do cliente e o motor de copy da casa. Um pedido, sem laço de correção.
 */
async function escreverTexto(ch: Chamador, t: Trabalho, e: { sistema: string; pedido: Record<string, unknown>; esquema: Record<string, unknown>; rede: "twitter" | "instagram" | "story" }): Promise<{ json: unknown; custoUsd: number; saldoUsd?: number | null }> {
  const [redator, contexto, cerebro, marcaDoTexto] = await Promise.all([
    modeloDoPapel("diretor_arte"),
    lerContextoConsolidado(servico(), t.client_id).catch(nuloComLog("estudio-arte: contexto do cliente não lido no template", { trabalho_id: t.id })),
    resumoDoCerebro(servico(), t.client_id, ["copy", "arte", "campanha"], { limite: 14, titulo: "O QUE ESTE CLIENTE JÁ ENSINOU (cérebro do cliente)" }),
    marcaDe(t.client_id, t),
  ]);
  const voz = await vozDaMarca(servico(), t.client_id, marcaDoTexto ?? null);
  const r = await chamarTexto({
    clientId: t.client_id,
    tarefa: "estudio",
    agente: "diretor_arte",
    modeloId: redator.id,
    raciocinio: raciocinioPara(redator, ["low", "medium"]),
    sistema: `${e.sistema}\n\n${baseDoRefino()}`,
    mensagens: [{
      papel: "usuario",
      conteudo: JSON.stringify({
        ...e.pedido,
        marca: { nome: marcaDoTexto ? texto(marcaDoTexto.nome, 120) : null, contexto: contexto ? contextoComMarca(contexto, marcaDoTexto) : null },
        cerebro_do_cliente: cerebro.texto || null,
        motor_de_copy: blocoDoMotor({ canal: e.rede === "instagram" ? "legenda" : "lamina", objetivo: objetivoDaCopy((t.direcao as { objetivo?: unknown }).objetivo ?? ""), variacoes: 1, regras: voz.regras }),
      }),
    }],
    esquemaJson: e.esquema as typeof ESQUEMA_REFINO,
    maxTokensSaida: 4_000,
    timeoutMs: 300_000,
    referencia: { tipo: "estudio_trabalho", id: t.id },
    criadoPor: ch.userId,
  });
  return { json: r.json, custoUsd: r.custoUsd, saldoUsd: r.saldoUsd };
}

/** Hosts dos bancos de vídeo com licença comercial (o vídeo real só vem deles, nunca de link da tela). */
const HOSTS_DOS_VIDEOS_REAIS = /^(videos\.pexels\.com|player\.vimeo\.com|[a-z0-9-]+\.pexels\.com|upload\.wikimedia\.org|archive\.org|[a-z0-9-]+\.us\.archive\.org)$/i;

/** Pexels (Fotos e Vídeos) com a chave do cofre; só as duas APIs públicas do Pexels. */
async function jsonDoPexels(url: string): Promise<unknown> {
  const chave = (await chaveDoCofre("PEXELS_API_KEY").catch(() => "")).trim();
  if (!chave) throw new ErroEstudio(503, "pexels_sem_chave", "Sem a chave do Pexels.");
  if (!url.startsWith("https://api.pexels.com/videos/") && !url.startsWith("https://api.pexels.com/v1/")) throw new Error("pexels_url");
  const res = await fetch(url, { headers: { Authorization: chave, Accept: "application/json" }, signal: AbortSignal.timeout(12_000), redirect: "error" });
  if (!res.ok) { await res.body?.cancel().catch(() => {}); throw new Error(`pexels_${res.status}`); }
  const bytes = await lerComTeto(res, 2 * 1024 * 1024, false);
  if (!bytes) throw new Error("pexels_grande");
  return JSON.parse(new TextDecoder().decode(bytes));
}

/** Há chave do Pexels no cofre? (Sem ela, as buscas seguem nos bancos livres; a chave nova vale na hora.) */
const temPexels = () => chaveDoCofre("PEXELS_API_KEY").then((c) => !!(c || "").trim()).catch(() => false);

/** Internet Archive: só a API pública (busca e metadados), JSON com teto. */
async function jsonDoArquivo(url: string): Promise<unknown> {
  if (!url.startsWith("https://archive.org/advancedsearch.php?") && !url.startsWith("https://archive.org/metadata/")) throw new Error("arquivo_url");
  const res = await fetch(url, { headers: { "User-Agent": "AceleriqEstudio/1.0 (https://aceleriq.com.br)", Accept: "application/json" }, signal: AbortSignal.timeout(12_000), redirect: "error" });
  if (!res.ok) { await res.body?.cancel().catch(() => {}); throw new Error(`arquivo_${res.status}`); }
  const bytes = await lerComTeto(res, 2 * 1024 * 1024, false);
  if (!bytes) throw new Error("arquivo_grande");
  return JSON.parse(new TextDecoder().decode(bytes));
}

/** Texto de página pública (RSS do Bing Notícias e o começo da matéria), com DNS público em cada salto. */
async function textoDaWeb(url: URL, limite: number): Promise<{ url: URL; texto: string } | null> {
  const r = await buscarLinkSeguro(url, limite, "text/html,application/xhtml+xml,application/rss+xml,application/xml;q=0.9,*/*;q=0.5", true, (u) => !!urlDaFonteReal(u.href));
  return r ? { url: r.url, texto: new TextDecoder().decode(r.bytes) } : null;
}

/** Baixa o vídeo real escolhido (só dos hosts dos bancos, com teto de tamanho e redirecionamento conferido). */
async function baixarVideoReal(inicial: string, limite: number): Promise<{ bytes: Uint8Array; mime: string } | null> {
  let url: URL | null = null;
  try { url = new URL(inicial); } catch { return null; }
  for (let salto = 0; url && salto < 4; salto++) {
    if (url.protocol !== "https:" || !HOSTS_DOS_VIDEOS_REAIS.test(url.hostname)) return null;
    let res: Response;
    try {
      res = await fetch(url, { redirect: "manual", headers: { "User-Agent": "AceleriqEstudio/1.0 (https://aceleriq.com.br)", Accept: "video/mp4,video/webm,video/*" }, signal: AbortSignal.timeout(120_000) });
    } catch {
      return null;
    }
    if (res.status >= 300 && res.status < 400) {
      const destino = res.headers.get("location");
      await res.body?.cancel().catch(() => {});
      try { url = destino ? new URL(destino, url) : null; } catch { url = null; }
      continue;
    }
    const tipo = (res.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    const tamanho = Number(res.headers.get("content-length") || 0);
    if (!res.ok || (tipo !== "video/mp4" && tipo !== "video/webm") || tamanho > limite) {
      await res.body?.cancel().catch(() => {});
      return null;
    }
    const bytes = await lerComTeto(res, limite, false);
    return bytes ? { bytes, mime: tipo } : null;
  }
  return null;
}

const ACOES: Record<string, (ch: Chamador, corpo: Record<string, unknown>) => Promise<Response>> = {
  preparar,
  configurar,
  ...acoesDasFontesReais<Chamador, Trabalho>({
    erro: (status, codigo, mensagem, detalhes) => new ErroEstudio(status, codigo, mensagem, detalhes),
    json, trabalhoComAcesso, mutarTrabalho, jsonDoCommons,
    // 21/10: Openverse na busca do Template (mesma leitura JSON com teto; URL fixa da API pública).
    jsonDoOpenverse: jsonDoCommons,
    // 23/10: notícias (RSS do Bing e a og:image da matéria), Pexels Fotos com a chave e o Jev que escolhe a melhor.
    textoDaWeb,
    jsonDoPexels,
    temPexels,
    perguntarJev: async (t, state, questions) => {
      const res = await jevPerguntar({ state, questions: questions as unknown as Record<string, PerguntaJev> });
      const cobrado = await cobrarJev(res, { clientId: t.client_id, tarefa: "estudio", referencia: { tipo: "estudio_trabalho", id: t.id } }).catch(() => null);
      return { answers: res.answers as Record<string, { choice?: string; confidence?: number }>, custoUsd: cobrado?.custoUsd ?? 0 };
    },
    buscarImagem: (url, limite, permitir) => buscarLinkSeguro(url, limite, "image/png,image/jpeg,image/webp", false, permitir),
    validarImagem: (bytes, limite) => {
      const mime = mimeDe(bytes);
      if (defeitoDaImagem(bytes, limite) || (mime !== "image/png" && mime !== "image/jpeg" && mime !== "image/webp")) return null;
      const dimensoes = dimensoesDoCabecalho(bytes);
      if (!dimensoes || dimensoes.largura < 1 || dimensoes.altura < 1 || dimensoes.largura * dimensoes.altura > 40_000_000) return null;
      return mime;
    },
    guardarImagem: async (t, bytes, mime) => {
      const ext = mime === "image/jpeg" ? "jpg" : mime === "image/webp" ? "webp" : "png";
      const caminho = `${t.client_id}/estudio/fontes-reais/${crypto.randomUUID()}.${ext}`;
      const { error } = await servico().storage.from("mesa").upload(caminho, new Blob([new Uint8Array(bytes)], { type: mime }), { contentType: mime, upsert: false });
      if (error) throw new ErroEstudio(503, "imagem_real_nao_guardada", "Não foi possível guardar esta imagem. Tente novamente.");
      return caminho;
    },
    descartarUpload: async (caminho) => { await servico().storage.from("mesa").remove([caminho]); },
    ehPostDeFotos: (t) => ehPostDeFotos(t.direcao),
  }),
  // Composição Profile: mesmo trabalho, arquivos, autorização e entrega; nenhuma cobrança de IA.
  ...acoesDoTemplateProfile<Chamador, Trabalho>({
    erro: (status, codigo, mensagem, detalhes) => new ErroEstudio(status, codigo, mensagem, detalhes),
    json,
    trabalhoComAcesso,
    mutarTrabalho,
    salvarImagem: (t, ordem, proxima, png) => salvarNaMesa(t, ordem, proxima, png, "image/png"),
    descartarUpload: async (caminho) => { await servico().storage.from("mesa").remove([caminho]); },
    quadro: (t) => {
      const formato = formatoDoPost(t.direcao.formato);
      return { formato, ...QUADRO_DO_POST[formato].final };
    },
    ehPostDeFotos: (t) => ehPostDeFotos(t.direcao),
    statusDepoisDeGerar: (t, ordem) => t.direcao.cards.every((c) => c.ordem === ordem || t.cards.some((v) => v.ordem === c.ordem)) ? "pronto" : "dirigido",
    atualizarTexto: (t, ordem, novoTexto) => ({
      ...t.direcao,
      cards: t.direcao.cards.map((c) => c.ordem === ordem ? { ...c, texto_exato: novoTexto, blocos: blocosDoTexto(novoTexto, c.funcao) } : c),
    }),
  }),
  // 12/11/2026: arte final pronta (feita fora) entra na lâmina pelo mesmo caminho de gravação do Gerar, sem IA.
  ...acoesDaArteImportada<Chamador, Trabalho>({
    erro: (status, codigo, mensagem, detalhes) => new ErroEstudio(status, codigo, mensagem, detalhes),
    json,
    trabalhoComAcesso,
    mutarTrabalho,
    salvarImagem: (t, ordem, proxima, bytes, mime) => salvarNaMesa(t, ordem, proxima, bytes, mime),
    descartarUpload: async (caminho) => { await servico().storage.from("mesa").remove([caminho]); },
    gravacaoNaoOcorreu: (e) => e instanceof ErroEstudio && gravacaoNaoOcorreuNoMutar(e),
    quadro: (t) => {
      const formato = formatoDoPost(t.direcao.formato);
      return { formato, ...QUADRO_DO_POST[formato].final };
    },
    ehPostDeFotos: (t) => ehPostDeFotos(t.direcao),
    statusDepoisDeGerar: (t, ordem) => t.direcao.cards.every((c) => c.ordem === ordem || t.cards.some((v) => v.ordem === c.ordem)) ? "pronto" : "dirigido",
  }),
  // 21/10: "Gerar" no Template. Texto pelo redator do refino (base de copy, voz e cérebro); foto pelo gerador do trabalho, sem texto.
  ...acoesDaGeracaoDoTemplate<Chamador, Trabalho>({
    erro: (status, codigo, mensagem, detalhes) => new ErroEstudio(status, codigo, mensagem, detalhes),
    json,
    trabalhoComAcesso,
    mutarTrabalho,
    ehPostDeFotos: (t) => ehPostDeFotos(t.direcao),
    atualizarTexto: (t, ordem, novoTexto) => ({
      ...t.direcao,
      cards: t.direcao.cards.map((c) => c.ordem === ordem ? { ...c, texto_exato: novoTexto, blocos: blocosDoTexto(novoTexto, c.funcao) } : c),
    }),
    estimarTexto: async () => estimarPeloCatalogo(await modeloDoPapel("diretor_arte"), { tokensEntrada: 9_000, tokensSaida: 3_000 }),
    estimarImagem: async (t, proporcao) => estimarPeloCatalogo(await carregarModelo(t.modelo_imagem_id!, "imagem"), {
      imagens: 1,
      qualidade: (QUALIDADES.includes(t.qualidade as Qualidade) ? t.qualidade : QUALIDADE_PADRAO) as Qualidade,
      tokensEntrada: 1_500,
      tamanho: TAMANHO_DA_FOTO[proporcao],
    }),
    escreverTexto,
    gerarFoto: async (ch, t, e) => {
      const img = await chamarImagem({
        clientId: t.client_id,
        modeloId: t.modelo_imagem_id!,
        prompt: e.prompt,
        referencias: [],
        qualidade: (QUALIDADES.includes(t.qualidade as Qualidade) ? t.qualidade : QUALIDADE_PADRAO) as Qualidade,
        tamanho: e.tamanho,
        tamanhoFixo: false,
        referencia: { tipo: "estudio_trabalho", id: t.id },
        criadoPor: ch.userId,
        tarefa: "estudio",
        agente: "gerador_imagem",
      });
      return { bytes: img.png, mime: img.mime, custoUsd: img.custoUsd, saldoUsd: img.saldoUsd };
    },
    guardarFoto: async (t, bytes, mime) => {
      const ext = mime === "image/jpeg" ? "jpg" : mime === "image/webp" ? "webp" : "png";
      const caminho = `${t.client_id}/estudio/template/${crypto.randomUUID()}.${ext}`;
      const { error } = await servico().storage.from("mesa").upload(caminho, new Blob([new Uint8Array(bytes)], { type: mime }), { contentType: mime, upsert: false });
      if (error) throw new ErroEstudio(503, "foto_template_nao_guardada", "A foto foi gerada, mas não foi guardada. Tente novamente.");
      return caminho;
    },
    descartarUpload: async (caminho) => { await servico().storage.from("mesa").remove([caminho]); },
    // Rodada 2 (21/10): os cards da lateral do Template usam as mesmas operações de lâmina do Diretor, sem IA.
    operarLamina: (t, operacao, ordem, novoTexto) => {
      if (!ehAds(t) && t.direcao.carrossel_infinito && t.direcao.cards.length > 1) throw new Error(MOTIVO_CONTINUO_LAMINAS);
      const x = t as unknown as TrabalhoParaAcoes;
      const r = operacao === "tirar" ? tirarLaminaDoTrabalho(x, ordem) : operacao === "duplicar" ? duplicarLaminaDoTrabalho(x, ordem) : adicionarLaminaNoTrabalho(x, ordem, novoTexto);
      return r.patch as unknown as Record<string, unknown>;
    },
  }),
  // 22/10: carrossel estilo post do X. Copy de todas as lâminas pelo mesmo redator do Template, o Jev escolhe a
  // mídia de cada uma, vídeos reais com licença comercial e a lâmina de vídeo em MP4 pela fila de render.
  ...acoesDoCarrossel<Chamador, Trabalho>({
    erro: (status, codigo, mensagem, detalhes) => new ErroEstudio(status, codigo, mensagem, detalhes),
    json,
    trabalhoComAcesso,
    mutarTrabalho,
    ehPostDeFotos: (t) => ehPostDeFotos(t.direcao),
    atualizarTexto: (t, ordem, novoTexto) => ({
      ...t.direcao,
      cards: t.direcao.cards.map((c) => c.ordem === ordem ? { ...c, texto_exato: novoTexto, blocos: blocosDoTexto(novoTexto, c.funcao) } : c),
    }),
    estimarTexto: async () => estimarPeloCatalogo(await modeloDoPapel("diretor_arte"), { tokensEntrada: 9_000, tokensSaida: 3_000 }),
    escreverTexto,
    perguntarJev: async (t, state, questions) => {
      const res = await jevPerguntar({ state, questions: questions as unknown as Record<string, PerguntaJev> });
      const cobrado = await cobrarJev(res, { clientId: t.client_id, tarefa: "estudio", referencia: { tipo: "estudio_trabalho", id: t.id } }).catch(() => null);
      return { answers: res.answers, custoUsd: cobrado?.custoUsd ?? 0 };
    },
    jsonDoCommons,
    jsonDoPexels,
    temPexels,
    jsonDoArquivo,
    // 23/10: as notícias reais do assunto para a manchete e o gráfico por IA (o mesmo RSS da busca de imagens).
    noticiasDoAssunto: async (consulta) => {
      const r = await textoDaWeb(new URL(urlDaBuscaDeNoticias(consulta)), 400_000);
      return r ? noticiasDoRss(r.texto).map((n) => ({ titulo: n.nome, fonte: n.autor || new URL(n.fonte_url).hostname.replace(/^www\./, ""), link: n.fonte_url, ...(n.data ? { data: n.data } : {}), ...(n.resumo ? { resumo: n.resumo } : {}) })) : [];
    },
    baixarVideo: baixarVideoReal,
    guardarVideo: async (t, bytes, mime) => {
      const ext = mime === "video/webm" ? "webm" : "mp4";
      const caminho = `${t.client_id}/estudio/template/videos/fontes/${crypto.randomUUID()}.${ext}`;
      const { error } = await servico().storage.from("mesa").upload(caminho, new Blob([new Uint8Array(bytes)], { type: mime }), { contentType: mime, upsert: false });
      if (error) throw new ErroEstudio(503, "video_real_nao_guardado", "Não foi possível guardar este vídeo. Tente novamente.");
      return caminho;
    },
    descartarUpload: async (caminho) => { await servico().storage.from("mesa").remove([caminho]); },
    pedirRender: async (t, linha) => {
      const campos = "id, estado, etapa, progresso, saida_path, erro_mensagem, entrada, criado_em";
      const ins = await servico().from("render_pedidos").insert({ client_id: t.client_id, estudio_trabalho_id: t.id, tipo: TIPO_DA_LAMINA_EM_VIDEO, uid: linha.uid, entrada: linha.entrada, criado_por: linha.criadoPor }).select(campos).single();
      if (!ins.error && ins.data) return { pedido: ins.data as unknown as PedidoDeRender, ja_existia: false };
      const e = ins.error as { code?: string; message?: string } | null;
      if (e && (e.code === "42703" || e.code === "23514" || e.code === "42P01" || /estudio_trabalho_id|tipo_check|schema cache/i.test(e.message || ""))) throw new ErroEstudio(503, "banco_sem_fila", "A fila da lâmina de vídeo ainda não foi ativada no banco (migration 20261023150000). A lâmina segue em PNG.");
      if (!e || e.code !== "23505") throw new ErroEstudio(503, "banco_indisponivel", "Não foi possível pôr o vídeo na fila agora.");
      const ativo = await servico().from("render_pedidos").select(campos).eq("estudio_trabalho_id", t.id).eq("tipo", TIPO_DA_LAMINA_EM_VIDEO).eq("entrada->>ordem", String(linha.entrada.ordem)).in("estado", ["fila", "rodando"]).order("criado_em", { ascending: false }).limit(1).maybeSingle();
      if (ativo.data) return { pedido: ativo.data as unknown as PedidoDeRender, ja_existia: true };
      const mesmo = await servico().from("render_pedidos").select(campos).eq("client_id", t.client_id).eq("uid", linha.uid).maybeSingle();
      if (mesmo.data) return { pedido: mesmo.data as unknown as PedidoDeRender, ja_existia: true };
      throw new ErroEstudio(409, "pedido_em_conflito", "Já há um vídeo desta lâmina na fila. Consulte o andamento.");
    },
    pedidosDaLamina: async (t, ordem) => {
      const { data, error } = await servico().from("render_pedidos").select("id, estado, etapa, progresso, saida_path, erro_mensagem, entrada, criado_em").eq("estudio_trabalho_id", t.id).eq("tipo", TIPO_DA_LAMINA_EM_VIDEO).eq("entrada->>ordem", String(ordem)).order("criado_em", { ascending: false }).limit(5);
      if (error) {
        if (/estudio_trabalho_id|schema cache|does not exist/i.test(error.message || "")) return [];
        throw new ErroEstudio(503, "banco_indisponivel", "Não foi possível ler a fila agora.");
      }
      return (data || []) as unknown as PedidoDeRender[];
    },
    linkAssinado: async (caminho) => {
      const { data } = await servico().storage.from("mesa").createSignedUrl(caminho, 3600);
      return data?.signedUrl ?? null;
    },
  }),
  preparar_fundo: prepararFundo,
  gerar_card: gerarCard,
  conferir_card: conferirCard,
  ajustar_card: (ch, corpo) => ajustarCard(ch, corpo),
  gif_card: gifDaLamina,
  // Frente AG: texto e cor aplicados na conversa aparecem só na área do texto (sem refazer a lâmina).
  ajustar_texto: ajustarTextoDaLamina,
  corrigir_card: corrigirCard,
  legenda,
  // 24/10: a legenda do Reels da peça de vídeo do Mês (mesmo motor, roteiro da tarefa como base, sem gravar).
  legenda_do_video: legendaDoVideo,
  entregar,
  // Frente EA: entrega na Agenda e data de publicação confirmada pelo dono.
  agenda_sincronizar: agendaSincronizar,
  publicacao_confirmar: (ch, corpo) => publicacaoConfirmar(ch, corpo),
  publicacao_agora: (ch, corpo) => publicacaoConfirmar(ch, corpo, true),
  publicacao_desfazer: publicacaoDesfazer,
  referencias,
  conversar,
  aplicar_mudancas: aplicarMudancas,
  reabrir,
  logos: logosDoTrabalho,
  prancha: pranchaDaReferencia,
  rostos: rostosDisponiveis,
  // Frente R2: navegador de fotos do rosto (sem custo), leitura "tem pessoa" e conferência (só aviso).
  rostos_fotos: fotosParaORosto,
  rostos_marcar: marcarPessoasNasFotos,
  conferir_rosto: conferirRosto,
  refinar_texto: refinarTexto,
  // Frente R5: voltar ao texto original, dividir em 2 lâminas (com confirmação) e juntar de novo (sem custo).
  texto_da_lamina: textoDaLamina,
  executar_acao_agente: executarAcaoDoDiretor,
  desfazer_acao_agente: desfazerAcaoDoDiretor,
  // Frente RO, fase 2: o andamento do plano do diretor, o Desfazer da versão e o "Esquecer" do que aprendeu.
  plano_passo: planoPasso,
  desfazer_versao: desfazerVersao,
  ...rotasDoAprendizado({ mesa: "estudio", servico: () => servico() as never, garantirAcesso: (ch, clientId) => garantirAcesso(ch as Chamador, clientId), json }),
  enfileirar,
  cancelar_fila: cancelarFila,
  processar_fila: processarFila,
  // Frente AE: arte rápida (pedido avulso), levar para a Agenda com a data, arquivar (deletar = arquivar).
  rapida_preparar: (ch, corpo) => rapidaPreparar(ch, corpo, null),
  rapida_para_agenda: rapidaParaAgenda,
  rapida_arquivar: rapidaArquivar,
  // 22/10/2026: a referência da campanha vira o padrão visual dela (uma leitura por visão, custo antes na tela).
  ...acoesDoPadraoDaCampanha({
    servico: () => servico() as never,
    garantirAcesso: (ch, clientId) => garantirAcesso(ch as Chamador, clientId),
    lerCampanhaPorId: async (id) => {
      if (!UUID.test(id)) return null;
      const { data } = await servico().from("mesa_campanhas").select("*").eq("id", id).maybeSingle();
      return (data as never) ?? null;
    },
    referenciasPorId: (clientId, ids) => referenciasPorId(clientId, ids),
    imagemDaReferencia: (r) => imagemDaReferencia(r as Referencia),
    json,
    erro: (status, codigo, mensagem) => new ErroEstudio(status, codigo, mensagem),
  }).acoes,
  // 02/10: o post do Instagram colado no pedido (sem login), com as imagens guardadas na pasta do cliente.
  rapida_instagram: rapidaInstagram,
  // Frente MF: fotos_preparar (post de fotos da Mesa Foto, sem gerar arte).
  ...acoesDasFotosNaAgenda({ servico, garantirAcesso, json, erro: (status, codigo, mensagem) => new ErroEstudio(status, codigo, mensagem) }).acoes,
  // Frente AP: perfis da peça, "não vai postar" e o pedido do cliente entendido (Jev, sem gerar).
  ...acoesDaPublicacaoDaPeca({
    json,
    servico,
    erro: (status, codigo, mensagem) => new ErroEstudio(status, codigo, mensagem),
    trabalhoComAcesso: (ch, id) => trabalhoComAcesso(ch, id) as Promise<TrabalhoDaPublicacao>,
    mutarTrabalho: (id, mudar) => mutarTrabalho(id, (t) => mudar(t as TrabalhoDaPublicacao)) as Promise<TrabalhoDaPublicacao>,
    exigirQuemPublica,
    contextoDaAgenda,
  }).acoes,
  // Frente EN: entrega_concluir (opção 1, pronto para agendar, e opção 3, só Arquivos).
  ...acoesDaEntregaComOpcoes({
    json,
    servico,
    erro: (status, codigo, mensagem) => new ErroEstudio(status, codigo, mensagem),
    trabalhoComAcesso: (ch, id) => trabalhoComAcesso(ch, id) as Promise<TrabalhoDaEntrega>,
    lerTrabalho: (id) => lerTrabalho(id) as Promise<TrabalhoDaEntrega>,
    mutarTrabalho: (id, mudar) => mutarTrabalho(id, (t) => mudar(t as TrabalhoDaEntrega)) as Promise<TrabalhoDaEntrega>,
    exigirQuemPublica,
    contextoDaAgenda,
    levarParaAgenda: (ch, t) => levarParaAgenda(ch, t as unknown as Trabalho),
    agendar: async (ch, trabalhoId, quando) => {
      const r = await publicacaoConfirmar(ch, { trabalho_id: trabalhoId, publicar_em: quando, publicar_ao_aprovar: false });
      const corpo = (await r.json()) as { publicacao?: { quando: string | null; status: string } };
      return { quando: corpo.publicacao?.quando ?? quando, status: corpo.publicacao?.status ?? "scheduled" };
    },
    dataDoConteudo: (t, agora) => dataDoConteudo(servico(), t, agora),
    comHistorico,
  }).acoes,
};

// 19/10: o trabalho do Laboratório nunca passa pela Agenda, pela publicação nem pela aprovação do cliente.
for (const acao of ACOES_SO_DA_MESA) if (ACOES[acao]) ACOES[acao] = soDaMesa(ACOES[acao]);

/** Ações que podem passar de 150 s: geração, ajuste, correção, conferência, preparo, entrega, a conversa com o diretor e o refino do texto. */
const ACOES_LONGAS = new Set(["preparar", "rapida_preparar", "preparar_fundo", "gerar_card", "conferir_card", "ajustar_card", "ajustar_texto", "corrigir_card", "legenda", "legenda_do_video", "entregar", "conversar", "refinar_texto", "rostos_marcar", "conferir_rosto", "campanha_padrao"]);
// 21/10: o texto e a foto gerados no Template também passam de 150 s.
ACOES_LONGAS.add("template_conteudo");
ACOES_LONGAS.add("template_imagem");
// 22/10: o carrossel estilo X (texto de todas as lâminas e o Jev) e o vídeo real baixado também passam de 150 s.
ACOES_LONGAS.add("template_carrossel");
ACOES_LONGAS.add("template_video_aplicar");
// 05/11: GIF é uma imagem com vários quadros, pode passar de 150 s.
ACOES_LONGAS.add("gif_card");

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return erro(405, "metodo_nao_permitido", "Use POST.");

  // 17/10: a rotina das referências do Workspace (agendamento com o x-cron-secret e a chave de serviço).
  if (req.headers.get("x-cron-secret")) {
    const interno = await req.clone().json().catch(() => ({})) as Record<string, unknown>;
    if (interno.acao === "referencias_automaticas_interno") {
      const aut = autorizarChamadaInterna({
        authorization: req.headers.get("Authorization"),
        cronSecretDoPedido: req.headers.get("x-cron-secret"),
        chavesDeServico: [Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")],
        cronSecret: Deno.env.get("CRON_SECRET"),
      });
      if (!aut.ok) return erro(aut.status, aut.codigo, aut.mensagem);
      return respostaComFolego(async () => {
        try {
          return json(await referenciasAutomaticas());
        } catch (e) {
          registrarFalha("estudio-arte: rotina das referências falhou", e, {});
          return erro(500, "erro_interno", "A rotina das referências falhou.");
        }
      }, corsHeaders);
    }
  }

  let ch: Chamador | null = null;
  try {
    ch = await identificar(req);
  } catch {
    ch = null;
  }
  if (!ch) return erro(401, "nao_autorizado", "Sessão expirada ou sem permissão de equipe.");

  let corpo: Record<string, unknown> = {};
  try {
    corpo = await req.json();
  } catch { /* corpo vazio */ }
  const acao = String(corpo.acao ?? "");
  const executar = ACOES[acao];
  if (!executar) return erro(400, "acao_desconhecida", "Ação desconhecida.", { aceitas: Object.keys(ACOES) });

  const chamador = ch;
  const respostaDoErro = (e: unknown): Response => {
    // Frente FS: erro do motor, do Jev e do servidor (5xx) com motivo no log; o 4xx de validação só volta para a tela.
    if (e instanceof IaMotorErro || e instanceof JevErro || (e instanceof ErroEstudio && e.status >= 500)) registrarFalha("estudio-arte: ação falhou", e, { acao });
    if (e instanceof ErroEstudio) return erro(e.status, e.codigo, e.message, e.detalhes);
    if (e instanceof IaMotorErro) return respostaDoMotor(e);
    if (e instanceof JevErro) return erro(502, "jev_indisponivel", "A conferência do Jev não respondeu. Tente de novo.", { codigo: e.codigo });
    // Log so com o codigo e a acao: nada de prompt nem dado de cliente.
    console.error("estudio-arte: falha inesperada", { acao, erro: e instanceof Error ? e.name : "desconhecido" });
    return erro(500, "erro_interno", "Erro inesperado no estúdio. Tente de novo.");
  };
  const rodar = async (): Promise<Response> => {
    try {
      return await executar(chamador, corpo);
    } catch (e) {
      return respostaDoErro(e);
    }
  };
  // 14/11/2026: ajuste, conferência e correção pedidos pela tela com `segundo_plano`: 202 na hora e a ação roda
  // depois da resposta; a tela acompanha pelo banco (o fôlego não sobrevive a "CPU Time exceeded").
  if (pedeSegundoPlano(acao, corpo) && temSegundoPlano()) {
    try {
      const aceito = await aceitarEmSegundoPlano(chamador, acao, corpo, rodar);
      if (aceito) return aceito;
    } catch (e) {
      return respostaDoErro(e);
    }
  }
  // Imagem e conferência passam fácil de 150 s: a resposta começa na hora (resposta-com-folego.ts).
  return ACOES_LONGAS.has(acao) ? respostaComFolego(rodar, corsHeaders) : await rodar();
});
