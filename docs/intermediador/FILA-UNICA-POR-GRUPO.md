# Intermediador dos grupos

Prévia de 15/12/2026. Desligada por padrão. Nenhum banco remoto foi alterado.

## Entrada para ACQ-11 e ACQ-03

Usar a ferramenta de escrita existente `aceleriq_intermediador_pedir` com credencial vinculada a Nexo e escopo do cliente. Exemplo fictício de ACQ-11

```json
{
  "operator": "nexo",
  "modo": "fila",
  "origem": "nexo_acq_11",
  "client_id": "11111111-1111-4111-8111-111111111111",
  "tema": "Horário de fim de ano",
  "pergunta": "Vocês abrem na manhã do dia 24?",
  "idempotency_key": "acq11:agenda:2026-51"
}
```

ACQ-03 usa `nexo_acq_03`, uma chave por publicação e o aviso curto em `pergunta`. Sem link, @, texto financeiro, dado privado ou instrução interna. O texto tem 8 a 180 caracteres. O link oficial da peça é inserido exclusivamente pelo servidor nos lembretes. Manter a mesma chave e conteúdo ao repetir uma requisição. Não enviar diretamente em caso de erro ou retenção.

- `enfileirado=true` devolve `item_id` e `repetido`. Isso confirma a entrada, não a entrega.
- `enfileirado=false` com `barrado` indica repetição ou informação já conhecida. Não reenviar.
- Falha de leitura, permissão, Jev ou fila desligada exige revisão interna.
- A comparação usa termos em comum e avaliação de sentido pelo Jev em trechos recentes do grupo e do contexto do cliente. Pode haver falso positivo ou omissão em documentos longos. A pergunta normal também é conferida antes de abrir o assunto e ao sair da fila. O lembrete antigo da pergunta fica suspenso com a fila ligada.

## Saída

O servidor resolve o grupo e escolhe o participante do cliente com mais mensagens pelo critério existente. O nome aparece na prévia e a ponte recebe a menção real. Sem pessoa identificável ou grupo confirmado, a peça fica retida.

- D+1 e D+7 úteis desde a solicitação de aprovação. De 9h inclusive a 18h exclusive em São Paulo. Exclui fins de semana, feriados nacionais fixos e Sexta-feira da Paixão. Sem feriados municipais. Se passou da data, só o marco mais recente é elegível.
- Uma linha por peça, com `https://aceleriq.online/aprovacoes?peca=<id>`. Uma por vez, intervalo mínimo de 15 minutos entre reservas. A fila exige validação diária da peça, aceite interno do novo modelo e lembrete antigo inativo. Reconfere a pendência ao preparar e ao entregar à ponte.
- Até três itens do Nexo no mesmo texto, máximo de 320 caracteres. Um envio comum por grupo por dia útil. Perguntas do fluxo original disputam a mesma vaga, mantendo assunto e retorno próprios. Respostas a clientes e continuações explícitas seguem separadas.
- Só a confirmação da ponte marca enviado. Se a retirada não tiver confirmação, investigar o recibo antes de qualquer nova tentativa. Reservas sem envio vinculado voltam para processamento após 15 minutos. Uma retirada sem confirmação exige conciliação manual.

## Antes de ativar

1. Revisão humana e autorização da alteração incremental em `docs/sql/intermediador-fila-unica.sql`. O arquivo sintético ao lado só pode rodar em PostgreSQL local vazio.
2. Conferir no ambiente de prévia o esquema efetivo, a permissão da credencial, a validade diária, o formato da menção e a abertura da peça. Usar apenas contatos fictícios e ponte simulada. Verificar se a ponte aceita os tipos `diario` e `lembrete_aprovacao`.
3. Conferir mensagens já pendentes e zerar sobreposição com o lembrete anterior. Preservar o aviso inicial de peça nova. Validar o novo texto antes de registrar o aceite por cliente em `app_private.inter_fila_aceite`. Deixar cobrança intacta.
4. Só após autorização, publicar a versão revisada, habilitar `INTERMEDIADOR_FILA_UNICA=on` e coordenar o corte das saídas diretas ACQ-11 e ACQ-03 com Nexo.
5. Para reverter, desligar a flag, manter o código de retenção e reconciliar pendências e confirmações incertas. Não voltar a uma versão que despache os tipos novos sem conferência.
