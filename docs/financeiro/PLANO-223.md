# Plano da revisão financeira 223

**Somente para revisão. Nenhuma execução autorizada.** A publicação da interface e a das funções de servidor têm caminhos diferentes. A interface pode subir automaticamente ao integrar na main. Antes da integração, demonstrar que o recurso fica indisponível até todo o conjunto estar pronto. O fluxo atual de publicação interna inclui funções de outros produtos. Preparar uma publicação seletiva revisada, sem acionar esse pacote inteiro.

## Antes da janela

1. O responsável pelo banco confere o catálogo específico do projeto com o histórico oficial, incluindo hashes dos comandos e efeitos no esquema. A leitura anterior encontrou 504 entradas revistas, seis adicionais no banco e quatro propostas anteriores ausentes no banco. Tratar em revisão independente, inclusive a trava de filas de 14/12. Não executar lacunas, reescrever histórico ou usar o manifesto geral como prova. Exigir uma simulação com exatamente as duas propostas abaixo, nessa ordem.
2. Conferir tipos e permissões das tabelas, gatilhos de baixa, vínculo com extras, funções de CRM, fila, renovação e restrições de status. Registrar as definições anteriores e verificar que nenhum consumidor troca saldo dispensado por recebimento. Comprovar cópia posterior à última alteração e ensaio isolado de recuperação autorizado. A existência do botão de restauração não basta.
3. Almir ou revisor humano indicado confere administrador, não administrador e dois titulares fictícios. Validar a passagem dezembro/janeiro, baixa parcial, valor exato, motivo privado, caixa estável, pausa, encerramento e retomada sem retroativos. O revisor técnico confere isolamento, auditoria, concorrência e a saída de cada fila. Exigir testes de autenticação e telas financeiras em ambiente descartável, sem transporte externo.
4. Antes de solicitar autorização, resolver o risco de recriação das parcelas na edição de projeto, revisar MCP, API e automações externas. Em especial, confirmar o que acontece com o acesso ao CRM quando existe apenas perdão e nunca houve pagamento. Perdão não concede, por si, um período pago.
5. Agendar fora do horário das 5h de Brasília e dos demais geradores. Inventariar mensagens já retiradas e envios em curso. Exigir garantia de que o executor antigo não usará cópias locais. Se houver incerteza, não iniciar. Uma consulta antes do envio não desfaz uma entrega que o provedor já aceitou.

## Duas alterações propostas no banco

1. **20261214181400_financeiro_ciclos_e_perdao.sql** adiciona registro de perdão, referências, proteções de escrita e operação administrativa com confirmação de título e saldo. Ajusta as leituras de CRM, central de e-mail e régua. Nenhum perdão em lote. Conferir após a aplicação apenas metadados, permissões, índices e definições previstas. Manter a operação administrativa sem uso até verificar os consumidores. Monitorar esperas por bloqueios nas tabelas de cobrança e parcelas.
2. **20261214181500_financeiro_ciclo_ativo.sql** depende da anterior. Registra a retomada, atualiza renovação e geração de adicionais e limita a leitura do portal ao titular. Os geradores passam a observar o estado ativo. Pausa de avisos e suspensão do plano são controles distintos. Não rodar gerador manual, criar títulos ou simular uma baixa em produção.

**Sequência dos consumidores.** Em janela controlada, proteger primeiro a última saída de e-mail, depois a entrada da fila e o verificador de renovação. Conferir CFO e demais leitores antes de expor o perdão. A mensagem antiga sem prova de título deve ficar retida. O executor de WhatsApp sem revalidação deixa de receber cobranças, inclusive legítimas, até existir uma integração segura. Preservar os demais lembretes. Essa mudança operacional precisa de revisão humana antes da ativação.

## Verificação e retorno

- Só no ambiente isolado, retirar um aviso da fila e então perdoar, quitar, pausar, inativar, mudar destinatário ou valor. Exigir zero chamadas ao transporte falso para cada caso. Confirmar o caso válido e a manutenção do histórico. Não incluir parcelas na régua.
- Interromper diante de mudança de catálogo, acesso indevido, reabertura, falha em função ou envio sem prova. Se apenas a primeira alteração entrou, preservar seus objetos e impedir o uso do perdão. Não marcar a segunda como aplicada.
- Depois da segunda, uma correção incremental autorizada pode restaurar definições atestadas dos geradores e restringir o acesso às funções. Preservar registros, colunas, comprovantes e leitores que reconhecem perdão. Não retornar a um executor que confie na fila antiga. Desfazer um perdão individual e restaurar o banco inteiro exigem decisões separadas. Não executar nenhuma dessas ações nesta revisão.

## Reserva de aviso no primeiro SQL

A fila antiga e a conferência por ID continuam sem autorizar cobranças. O servidor do executor de WhatsApp deve vincular a identidade verificada ao operador e usar o adaptador de servidor em `supabase/functions/_shared/despacho-cobranca.ts`. Ele foi ligado somente ao transporte simulado. Não expor credencial privilegiada, ficha ou conteúdo aos clientes.

1. Chamar `cobranca_despacho_v1` com o operador, o aviso e ficha nula. A reserva dura até 30 segundos, limitada à validade do aviso. Não autoriza despacho. Uma reserva vencida e nunca consumida pode ser retomada com outra ficha.
2. No último ponto de saída, consumir a ficha em nova transação. A função bloqueia os títulos em ordem, aguarda baixas e perdões em andamento e verifica novamente a composição, o perfil e o prazo. Só chamar o transporte depois da confirmação da transação e com a resposta positiva recém-obtida. A reserva consumida não expira para fins de repetição.
3. Usar a chave estável por aviso no provedor. Nunca reaproveitar respostas nem reenviar por conta própria. Se o processo cair ou faltar recibo, conferir o aceite no provedor e registrar a evidência antes de qualquer decisão. A autorização não prova entrega. Uma falha após consumo pode reter um aviso legítimo. Não há liberação automática. Preservar a tabela de reservas na reversão e revogar a nova função se necessário.
4. O banco serializa até o consumo. Entre esse ponto e o aceite externo ainda existe uma janela. Exigir do responsável pelo processo externo prova de deduplicação, tratamento de cópias já retiradas e coordenação de cancelamento com o provedor. Sem essa prova manter a retenção.

Ensaio reproduzível com Node 26 e PostgreSQL 16 no PATH, usuário sem privilégios de sistema, a partir da raiz do repositório. Executar `node supabase/testes/financeiro_concorrencia.mjs`. Usa somente um diretório temporário privado, duas sessões concorrentes, uma terceira sessão de controle e transporte fictício.

Para comprovar recuperação, o administrador autorizado do Supabase precisa identificar uma cópia posterior à última alteração, obter uma cópia separada dos objetos e seus hashes e disponibilizar destino segregado com saídas bloqueadas. Exigir autorização específica para restaurar nesse destino ou relatório de ensaio equivalente. Conferir títulos, baixas, auditoria, permissões, vínculos e conteúdo dos arquivos pelos hashes. Registrar o ponto recuperado, tempo e divergências. Não restaurar sobre a origem.
