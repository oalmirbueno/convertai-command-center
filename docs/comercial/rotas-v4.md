# Funis internos da agência

Rascunho para revisão. Nenhuma ativação de site, n8n, mensagens ou cobrança. Base de reversão do código c10b4a5. A consulta financeira do PR 224 é independente.

## O que muda

| Área | Antes | Proposta |
| --- | --- | --- |
| Laboratório, novo funil da agência | Catálogo antigo | Seis ofertas e 12 rotas em três jornadas. O atalho de criar pelo catálogo antigo sai de Funis. Projetos comuns, mapas já salvos e clientes conservam seus dados. |
| Novo lead manual | Cadastro genérico | Permite indicar rota, empresa e necessidade. Cadastro sem rota continua sem atribuição. |
| Volta | Sem identidade de rota | Mesma empresa e necessidade normalizadas pedem confirmação de retorno. Mudança de telefone ou ângulo não abre outro negócio. Ambiguidade vai para revisão do operador sem criar ou mesclar. |
| Entrada automática | Procura por telefone | Entrada identificada com anuncio.rota_v4 ou anuncio.versao igual a rotas-v4/1 aguarda revisão, sem criar ou atribuir. Também retém se a busca por telefone já encontrou V4. |
| Cobrança | Tabela anterior | O caminho de cobrança do Mercúrio recusa V4 com ou sem desconto. Não concede exceções. O webhook e a tabela do legado não mudam. |

## Conciliação por versão

Para o mapa use entradaV4. Para o negócio use commercial_leads.qualificacao.rota_v4 com prefixo exato rotas-v4/1, origem, rota conhecida (oferta.ângulo), jornada correspondente, vigência em São Paulo e chaves rota_v4_empresa e rota_v4_necessidade. A página de referência é oferta-ângulo.html. Isso identifica a seleção manual, não prova clique ou campanha. Não infira origem por telefone, data sozinha ou campanha vazia.

Início de vigência operacional é o horário UTC da primeira publicação verificada com as proteções instaladas. Ainda não existe marco de produção. Usar created_at do servidor a partir desse marco para o corte e conferir a vigência declarada. Divergências ficam para revisão. Sem marca e anterior ao corte é legado. Sem marca posterior fica sem classificação. Retorno mantém a primeira origem e acrescenta rota_v4_ultima e rota_v4_ultima_em. Conferir apenas contagens por grupo. A base de 118 é sintética no ensaio.

## Ordem antes da ativação

1. Revisão humana do código, cópia protegida e prova de restauração dos registros e vínculos, compatibilidade da versão em produção e conciliação das migrações. Não executar o arquivo de estudo como parte de um deploy. Revisar e autorizar separadamente a migração equivalente, inclusive limite de bloqueio. A chave única vale para identidades normalizadas exatas. Não resolve sinônimos nem empresas homônimas.
2. Validar em ambiente restrito com papéis reais de teste, inclusive edição de contatos, origem, arquivamento, retorno concorrente e tentativas de desconto. Validar o MCP seletivamente antes da interface. Não liberar novos cadastros V4 sem proteção de concorrência e cobrança no servidor. Não usar deploy em lote.
3. Conferir as 12 rotas do Lab e do formulário e a manutenção dos mapas antigos. Contrato exige duas assinaturas. Repasse depende de baixa do Asaas. Saldo confere o indicador. Revisar exceções individualmente com Almir. Nenhuma regra da tela substitui a prova do gateway.
4. Manter as páginas sem captura. Antes da automação, o emissor precisa entregar identificador de rota, origem, empresa, necessidade e chave do evento. Validar que o consumidor respeita so_registrar e lead_id nulo. Sem marcador, outro número ainda pode entrar no caminho antigo. Requer integração e teste próprios, sem ativação nesta etapa.

## Reversão

Retirar primeiro a entrada V4 no painel por reversão do lote em PR revisado. Manter a proteção de cobrança e o índice enquanto houver V4. Não excluir registros, vínculos, chaves ou eventos. Conferir somas por versão e leitura dos mapas. Condicionar reversão do servidor a uma proteção equivalente. A reversão do código não restaura alterações de dados.
