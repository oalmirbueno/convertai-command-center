-- Grupos para os agentes (02/12/2026). Dono: "dar poder total de visão dos grupos ao Elo".
-- O Elo e os outros agentes só viam o resumo no dossiê e os arquivos guardados; quando o leitor parou em 30/11,
-- ninguém conseguiu saber o que a Simone e a SKC tinham mandado. Esta função entrega ao MCP (aceleriq_grupos_ler):
--   sem cliente: o panorama de todos os grupos (quem espera resposta, movimento, saúde do leitor);
--   com cliente: a conversa (texto, áudio transcrito, imagem e vídeo descritos, arquivo guardado no painel),
--                a situação do grupo e os resumos dos últimos dias.
-- Só leitura, só service_role (o MCP confere quem pode ver qual cliente). Nunca devolve número de telefone.
-- Onde o schema acq_n8n não existe (banco de teste) responde { "disponivel": false }.

create or replace function public.grupos_para_agentes(
  p_client_id uuid default null,
  p_desde timestamptz default null,
  p_limite integer default 80,
  p_busca text default null,
  p_so_midia boolean default false
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  _saude jsonb;
  _grupo record;
  _desde timestamptz := greatest(coalesce(p_desde, now() - interval '3 days'), now() - interval '45 days');
  _limite integer := least(greatest(coalesce(p_limite, 80), 1), 200);
  _busca text := nullif(btrim(coalesce(p_busca, '')), '');
  _mensagens jsonb;
  _total integer;
begin
  if to_regclass('acq_n8n.mensagens_entrada') is null or to_regprocedure('acq_n8n.grupos_situacao(integer)') is null then
    return jsonb_build_object('disponivel', false);
  end if;

  select jsonb_build_object(
    'ultima_mensagem_recebida_em', max(m.received_at),
    'minutos_sem_receber', round(extract(epoch from now() - max(m.received_at)) / 60),
    'mensagens_24h', count(*) filter (where m.received_at > now() - interval '24 hours'),
    'midias_24h', count(*) filter (where m.received_at > now() - interval '24 hours' and m.tipo in ('imagem', 'video', 'documento')),
    'midias_descritas_24h', count(*) filter (where m.received_at > now() - interval '24 hours' and m.midia_em is not null),
    'ultimo_resumo_em', (select max(r.gerado_em) from acq_n8n.resumos_dia r where r.estado = 'ok')
  ) into _saude
  from acq_n8n.mensagens_entrada m where m.provedor = 'baileys_3429' and m.received_at > now() - interval '10 days';

  if p_client_id is null then
    return jsonb_build_object('disponivel', true, 'gerado_em', now(), 'saude', _saude, 'grupos', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'client_id', g.client_id, 'cliente', btrim(split_part(g.rotulo, ' - ', 1)),
        'esperando_resposta_desde', s.esperando_desde, 'esperando_quem', s.esperando_quem, 'esperando_texto', s.esperando_texto,
        'ultima_do_cliente', s.ultima_do_cliente, 'ultima_da_agencia', s.ultima_da_agencia,
        'conversas_7d', coalesce(s.conversas, 0), 'respondidas_7d', coalesce(s.respondidas, 0), 'mediana_resposta_min', s.mediana_resposta_min,
        'mensagens_24h', (select count(*) from acq_n8n.mensagens_entrada m where m.provedor = g.provedor and m.group_id = g.group_id and m.occurred_at > now() - interval '24 hours'),
        'midias_3d', (select count(*) from acq_n8n.mensagens_entrada m where m.provedor = g.provedor and m.group_id = g.group_id and m.occurred_at > now() - interval '3 days' and m.tipo in ('imagem', 'video', 'documento') and m.papel like 'cliente%')
      ) order by s.esperando_desde nulls last, g.rotulo), '[]'::jsonb)
      from acq_n8n.grupos_cliente g
      left join acq_n8n.grupos_situacao(7) s on s.client_id = g.client_id
      where g.provedor = 'baileys_3429' and g.leitura_liberada));
  end if;

  select g.provedor, g.group_id, btrim(split_part(g.rotulo, ' - ', 1)) as cliente into _grupo
    from acq_n8n.grupos_cliente g where g.client_id = p_client_id and g.provedor = 'baileys_3429' and g.leitura_liberada limit 1;
  if not found then
    return jsonb_build_object('disponivel', true, 'gerado_em', now(), 'saude', _saude, 'tem_grupo', false);
  end if;

  with base as (
    select m.* from acq_n8n.mensagens_entrada m
     where m.provedor = _grupo.provedor and m.group_id = _grupo.group_id and m.occurred_at >= _desde
       and (not coalesce(p_so_midia, false) or m.tipo in ('imagem', 'video', 'documento'))
       and (_busca is null or coalesce(m.transcricao, m.texto, '') ilike '%' || _busca || '%' or coalesce(m.descricao_midia, '') ilike '%' || _busca || '%')
  ), ultimas as (
    select * from base order by occurred_at desc limit _limite
  )
  select (select count(*) from base),
         (select coalesce(jsonb_agg(jsonb_build_object(
            'id', u.provider_message_id,
            'quando', to_char(u.occurred_at at time zone 'America/Sao_Paulo', 'YYYY-MM-DD"T"HH24:MI'),
            'quem', case when u.papel like 'cliente%' then 'cliente' when u.papel = 'agencia' then 'agencia' when u.papel = 'bot' then 'aviso_automatico' else 'outro' end,
            'nome', u.remetente_nome,
            'tipo', u.tipo,
            'texto', left(coalesce(u.transcricao, u.texto), 4000),
            'veio_de_audio', u.tipo = 'audio',
            'descricao_do_arquivo', left(u.descricao_midia, 1500),
            'arquivo_id', u.midia->>'arquivo_id',
            'arquivo_nome', u.midia->>'nome',
            'responde_a', u.resposta_a,
            'conversa_social', coalesce(u.classificacao->>'tipo', '') = 'ruido' and u.descricao_midia is null
          ) order by u.occurred_at), '[]'::jsonb) from ultimas u)
    into _total, _mensagens;

  return jsonb_build_object(
    'disponivel', true, 'gerado_em', now(), 'saude', _saude, 'tem_grupo', true,
    'client_id', p_client_id, 'cliente', _grupo.cliente,
    'desde', _desde, 'total_no_periodo', _total, 'devolvidas', jsonb_array_length(_mensagens),
    'situacao', (select to_jsonb(s) - 'client_id' - 'cliente' from acq_n8n.grupos_situacao(7) s where s.client_id = p_client_id),
    'resumos', (select coalesce(jsonb_agg(jsonb_build_object('dia', r.dia, 'gerado_em', r.gerado_em, 'itens', coalesce(r.conteudo->'itens', '[]'::jsonb) , 'sugestoes', coalesce(r.conteudo->'sugestoes', '[]'::jsonb)) order by r.dia desc), '[]'::jsonb)
                  from (select * from acq_n8n.resumos_dia r where r.client_id = p_client_id and r.estado = 'ok' and r.dia >= (now() at time zone 'America/Sao_Paulo')::date - 6 order by r.dia desc limit 4) r),
    'mensagens', _mensagens);
end;
$$;

revoke all on function public.grupos_para_agentes(uuid, timestamptz, integer, text, boolean) from public, anon, authenticated;
grant execute on function public.grupos_para_agentes(uuid, timestamptz, integer, text, boolean) to service_role;
