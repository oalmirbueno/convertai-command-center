-- Reversão lógica da migration 20261216121000_precisa_arquivo SEM perder a trilha.
-- Desliga as RPCs; a tabela precisa_arquivo_eventos fica como registro (append-only).
-- Efeito no painel: precisa_arquivados some, o painel detecta a ausência
-- (src/lib/precisaArquivo.ts, arquivoDoPrecisaAusente), mostra TODOS os pedidos
-- como antes e esconde os botões Arquivar/Restaurar. Nenhum pedido fica escondido.
-- Nada de aprovação, vínculo, anúncio, acesso ou arquivo é alterado (nunca foi).
begin;
drop function if exists public.precisa_arquivar(text, text, text);
drop function if exists public.precisa_restaurar(text, text, text);
drop function if exists public.precisa_arquivados(text);
drop function if exists public.precisa_arquivo_registrar(text, text, text, text);
commit;
-- A trava de imutabilidade (precisa_arquivo_imutavel) continua ativa de propósito.
--
-- Remoção física (só com autorização explícita e após exportar a trilha):
-- copy (select * from public.precisa_arquivo_eventos order by seq) to stdout with csv header;
-- drop table public.precisa_arquivo_eventos;            -- leva junto os 2 triggers
-- drop function if exists public.precisa_arquivo_imutavel();
