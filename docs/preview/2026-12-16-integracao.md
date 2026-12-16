# Sequência para revisão, 16/12

Sem liberação para produção. Cada avanço de main que afeta o front pode publicar automaticamente na Cloudflare. A fila do banco usa um fluxo manual protegido separado.

1. Revisar #228 primeiro. A função Realizado já existe. Comparar sua definição, privilégios e comportamento, sem repetir a criação. Garantir que a compilação a promover não retire o portal já no ar do #229. Preparar os dois juntos em prévia e impedir promoção intermediária incompleta.
2. #229 depois de #228, preservando o indicador. Os seis arquivos executados com Node 26 sem Web Storage experimental, dois workers, retornaram 101 de 104 em main c10b4a5, #228 a67be68 e #229 2bf5dff. Mesmas falhas em comercial-organizacao, compartilhados-no-limite-do-lovable (4.000.599 bytes) e padrao-visual-catraca. Não reproduzidas em mesa-foto-modelos-canvas, mesa-foto-linha-de-producao e mes-trocar-e-formatos. Não é uma suíte global verde.
3. #230 só depois de atualizar sobre os anteriores. Simulação git merge-tree sem conflito, sem merge. O helper semDado.ts tem conteúdo idêntico. Conferir a ausência das funções em prévia e o comportamento depois da atualização. Reter promoção até autorização dos responsáveis.

## Banco

- [x] Preflights em leitura. Tabelas e nomes livres, perfis administrativos disponíveis, nove gatilhos já em tasks. Preservar datas antigas desconhecidas.
- [x] Manifesto de integridade inclui os dois arquivos novos. Não representa autorização de implantação.
- [x] Atestação de esquema passou. A verificação de histórico bloqueou. Das 508 versões previstas, quatro estão ausentes (20261204130611, 20261204130614, 20261204143219 e 20261208124643). Há 511 no servidor, sete fora da base revisada. Nenhuma versão comum com hash divergente.
- [ ] Revisar 20261204205025, 20261207144136 e 20261208144407 (texto semelhante após normalização, sem identidade de bytes), 20261208193628 e 20261208222631 (bytes iguais), 20261214141040 (recuperar fonte versionada), 20261216150522 (corpo da função coincide com #228, revisar instruções e permissões). Normalização ignora comentários, espaços e ponto e vírgula. Serve só para triagem.
- [ ] Validar uma nova base com revisão independente. Os dois arquivos de #230 também antecedem a última versão aplicada. Definir numeração futura e incluir no plano revisado antes de integrar. Nunca preencher lacunas automaticamente, reparar histórico ou marcar aplicação sem prova.
- [x] Ensaio local PGlite com dados fictícios de tarefas, papéis e aprovações. Cópia em memória, controle modificado, restauração em outra instância, mesma assinatura dos dados, função e permissão. Não comprova recuperação do projeto real.
- [ ] Obter cópia verificada do projeto e restaurar em destino isolado autorizado, sem saída para filas e serviços externos. Conferir versões, estrutura, contagens, permissões, histórico, armazenamento e assinaturas. Registrar duração e prova em canal privado. Concluir checklist privado, conferir SHA e simulação sem escrita. Parar em qualquer divergência.
- [ ] Validar como admin, equipe e cliente. Arquivar e restaurar com motivo, conferir auditoria e ausência de alteração na origem. Concluir e reabrir sem datas retroativas. Repetir testes antes da promoção.
- [ ] Reservar uma hora livre de cada lado, registrar versão anterior, conferir assinaturas da agenda antes e depois. Em divergência, retornar ao front anterior. Para o banco, revisar reversão lógica de Precisa e depois Tarefas em docs/preview. Preservar dados e histórico.
