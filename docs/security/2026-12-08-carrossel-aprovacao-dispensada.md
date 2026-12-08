# Carrossel com aprovação dispensada — 08/12/2026

## Escopo

A migration `20261208124643_approval_waiver_carousel.sql` complementa a regra de
`20261204143219_agenda_respeita_aprovacao_dispensada.sql`. Ela só altera
`public.editorial_file_is_publishable_media`: uma lâmina com `locked_at IS NULL`
passa apenas quando a raiz é elegível à dispensa exata do cadastro e cada filha
está pronta, aprovada pela agência, em `visibility='approval'` e
`approval_status='none'`, sem decisão do cliente, com hash e versão, e
`file_is_editable` retorna falso. Os outros filtros de escopo, arquivo e mídia
permanecem iguais.

Não se escreve em `files`, `profiles`, posts, publicações ou decisões de
aprovação. O `locked_at` continua nulo; o congelamento é garantido pela guarda de
arquivos em revisão/liberados, verificada por `NOT file_is_editable(id)`. O
evento `client_approval_waived` é gravado pela migration base ao inserir ou
agendar a publicação; ele registra a dispensa do cadastro, nunca aprovação da
cliente. A migration base precisa ser aplicada antes desta.

## Evidência lida

As três raízes da Softy estavam prontas, aprovadas pela agência, pendentes no
gate do cliente e com modo `dispensada`. Cada carrossel tinha quatro lâminas
prontas e aprovadas pela agência. Raiz e filhas tinham hash/versão e
`NOT file_is_editable(id)=true`; nenhuma decisão da cliente foi registrada.
As três publicações existentes continuavam `planned`, sem `scheduled_at`.

O pré-voo da migration falha sem a migration base, em caso de mudança no corpo
da função, nos auxiliares ou nos privilégios, ou se o trecho alvo não existir
exatamente uma vez. Ela guarda `pg_get_functiondef` antes de substituir a
função e desfaz a transação se a validação posterior falhar.

## Teste e deploy

O teste pgTAP `supabase/tests/database/aprovacao_dispensada_na_agenda.test.sql`
foi estendido para montar carrosséis sintéticos pela revisão interna oficial,
comprovar que quatro lâminas ficam imutáveis sem aprovação da cliente, manter
portal recusado e recusar filha não aprovada, filha sem hash e raiz editável.
O teste não foi executado neste ambiente: o Docker local recusou acesso ao
daemon (`permission denied`). A comparação só de leitura entre o corpo esperado
e a função de produção passou, mas não substitui a execução pgTAP.

O deploy continua pelo workflow `Deploy Supabase Database` no SHA revisado e
integrado ao `main`, após PR aprovado e backup restaurável confirmado. O
workflow exige `APPLY_DATABASE_PRODUCTION`, `BACKUP_VERIFIED` e
`PRIVATE_SECURITY_CHECKLIST_VERIFIED`; aplicação direta pelo MCP não segue o
procedimento deste repositório.

## Rollback lógico

O bloco comentado no final da migration restaura
`editorial_file_is_publishable_media` da definição salva em
`social_private.autopublish_function_backups`. Ele não remove eventos
append-only. Se houver carrosséis dispensados agendados após o deploy, cancele-os
pela Agenda antes de restaurar a função, pois o envio volta a ser recusado.
