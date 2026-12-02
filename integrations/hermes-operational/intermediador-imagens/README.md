# Intermediador: uma imagem aprovada por vez

Envia uma imagem já aprovada, com a legenda exata, a um grupo liberado. Vem desligado.

## Como funciona

1. O runner avisa o painel que aceita `imagem_v1` e manda `grupos_imagem_disponiveis`, a lista de grupos que podem receber imagem agora. Só avisa no modo `grupos`, com a opção ligada e a ponte anunciando o mesmo no `/health`. Sem nenhum grupo disponível, o pedido fica igual ao antigo.
   - Um grupo entra na lista se tiver cliente, se passaram 10 minutos do último envio automático (`FOLGA_DE_OUTRO_ENVIO_MS`) e se estiver em `INTERMEDIADOR_IMAGENS_GRUPOS`.
   - O painel só manda imagem para os grupos da lista. A ponte confere o grupo de novo.
2. O painel devolve o envio com `anexo: { prova }`. A prova é assinada e vale no máximo 60 segundos. Por isso a imagem sai antes dos textos, e as escritas da reserva ficam para a próxima rodada.
3. O runner confere o envio, o grupo e o cliente. Depois manda `{ chatId, prova }` para `POST /intermediador/send-image`.
4. A ponte confere a assinatura, baixa o arquivo e compara tamanho, tipo e SHA-256.
5. A ponte confere de novo remetente, grupo e prazo, grava a aprovação como usada e envia uma vez.

Sem suporte, o envio é pulado: a legenda nunca sai sozinha e a imagem nunca vai na prévia ao dono.

## Configuração

Se um item for inválido, tudo fica desligado.

| Variável | Regra |
| --- | --- |
| `INTERMEDIADOR_IMAGENS_ENABLED` | Exatamente `1`. Vale no painel, na ponte e no runner. |
| `INTERMEDIADOR_IMAGENS_PROCESS_SUBJECT` | Identificador da chave dedicada ao processo no painel. |
| `INTERMEDIADOR_IMAGENS_HMAC` | 32 a 512 caracteres ASCII, sem espaço. Só na ponte e no painel. |
| `INTERMEDIADOR_IMAGENS_STORAGE_ORIGIN` | Origem HTTPS, sem barra no fim e sem porta. |
| `INTERMEDIADOR_IMAGENS_GRUPOS` | IDs separados por vírgula. Vazio desliga. Cada grupo já precisa estar na lista da ponte, com nome e cliente. Use o mesmo valor na ponte e no runner. |

A URL precisa ser `/storage/v1/object/sign/<files ou mcp-files>/<client_id>/...` e ter só o parâmetro `token`. O limite é 5 MiB, em PNG ou JPEG, igual ao painel. O painel aceita legendas de 8 a 400 caracteres. A ponte tem teto de 1.024 e recusa caracteres invisíveis e menções numéricas nesta versão.

A via de imagem só chama a ponte em `http://` com `127.0.0.1`, `localhost` ou `[::1]`, sem usuário ou senha na URL. Com outro endereço em `INTERMEDIADOR_PONTE`, a capacidade não é anunciada. O texto não muda.

Antes de ligar, o painel precisa aceitar `grupos_imagem_disponiveis`: o esquema dele recusa campo desconhecido, e a rodada inteira falharia.

O runner lê `INTERMEDIADOR_IMAGENS_GRUPOS` com as mesmas regras da ponte. Se a lista faltar, estiver vazia ou tiver um item inválido ou repetido, ele não manda nenhum campo novo no pedido. O texto não muda.

## Respostas da ponte

| Código | Significado | O que o runner faz |
| --- | --- | --- |
| 200 | Enviado, com um `messageId` | Confirma como enviado |
| 400, 403, 503 | Nada saiu | Anota a recusa; após 3, marca como incerto |
| 409 | Aprovação já usada | Marca como incerto, sem reenviar |
| 500 | Pode ter saído | Marca como incerto, sem reenviar |

Cada aprovação usada fica reservada em `<estado da ponte>/intermediador-imagens/`. Preserve esse registro no backup e na volta de versão. Em resultado incerto, confira o grupo pelo identificador do envio antes de qualquer nova ação.

## Pedido e conferência na prévia

1. Use o vínculo de execução do cliente e a aprovação humana existente (`aceleriq_operator_request_approval`, ação `contatar_cliente`). O conteúdo aprovado precisa ter exatamente `finalidade` igual a `intermediador_imagem`, `client_id`, `group_id`, `arquivo_id`, `sha256`, `legenda` e `idempotency_key`. Em `o_que` e `destino`, mostre ao dono a imagem dos Arquivos, a legenda e o grupo que ele está aprovando.
2. Depois da decisão no painel, chame `aceleriq_intermediador_pedir` com o cliente, a pergunta igual à legenda, a mesma chave e `anexo` com `arquivo_id` e `aprovacao_id`. O arquivo deve ser a versão autorizada e compartilhável do próprio cliente. `responder_para` indica a caixa que recebe a resposta.
3. Só habilite o envio num ambiente isolado com credenciais e grupo próprios de teste. Confira a legenda exibida, o arquivo baixado pelo destinatário e o retorno de uma resposta citando a imagem. Compare o SHA-256 do original com o do arquivo recebido.

## Componentes da prévia

O painel é versionado neste repositório. `runtime.patch` complementa `bridge.js`, `pilot_guard.mjs` e `intermediador.mjs` sobre as revisões registradas em `runtime-base.sha256`. Prepare cópias dos três em uma pasta isolada, com esses nomes. Nela, confira `sha256sum -c /caminho/runtime-base.sha256`, rode `git apply --check --unidiff-zero /caminho/runtime.patch` e depois aplique o patch na pasta. Copie `intermediador-imagem.mjs` ao lado da ponte. Se o hash da base divergir, traga as diferenças para revisão.

A migração aditiva `20261202194500_intermediador_imagem.sql` precisa estar aplicada no banco isolado antes da versão nova do painel. Deixe a configuração de imagem desligada até conferir o painel, a ponte, o processo e o grupo de teste.

## Testes

Usam transporte simulado e dados inventados, sem rede. Em `copias.test.mjs`, use versões sanitizadas da ponte, da guarda e do processo, com remetente sintético. Aponte `INTERMEDIADOR_COPIAS` para a versão com a mudança e `INTERMEDIADOR_LEGADO` para a versão anterior.

```bash
node --test integrations/hermes-operational/intermediador-imagens/*.test.mjs
INTERMEDIADOR_COPIAS=/pasta/copias INTERMEDIADOR_LEGADO=/pasta/legado \
  node --test integrations/hermes-operational/intermediador-imagens/copias.test.mjs
```

## Para desligar

Sem `INTERMEDIADOR_IMAGENS_ENABLED=1`, a ponte recusa a rota e o painel deixa de receber a capacidade. O texto normal não depende deste módulo.

Para voltar à versão anterior, desligue as imagens, encerre ou confira os assuntos e envios de imagem que ainda estão em aberto, preserve o registro de aprovações usadas e restaure cópias verificadas dos três componentes. A migração é aditiva e pode ficar aplicada. O ensaio de restauração da cópia real e a revisão do Fred precedem qualquer implantação.
