-- MCP 2.58.0 (10/12/2026): transferir um vínculo de execução entre operadores (PROPOSTA, não aplicada).
--
-- Caso real: o vínculo 78408586 estava in_progress com fred. Uma run documental terminou done, mas o
-- vínculo não fechou, porque operator_report_event preserva o status quando work_kind = documental.
-- Não havia caminho seguro para passar o vínculo a outro operador sem mexer no card do Kanban.
--
-- operator_transfer_task muda SOMENTE a linha do vínculo e grava uma linha na auditoria imutável:
--   operator_id       → operador de destino (ativo e diferente da origem)
--   status            → queued (o destino puxa pela fila e reporta com a própria run_key)
--   agent_run_id      → null (a run_key da origem não casa com o destino em operator_report_event)
--   last_evidence     → null (a evidência anterior vai para a auditoria, campo evidence)
--   block_reason      → null
--   approval_required → false
--   next_step         → a nota, ou "Transferido de <origem> para <destino>: retome pelo diário."
--
-- NÃO muda, por construção: public.tasks (status, assigned_to e qualquer outro campo), operator_runs
-- (runs antigos ficam com a origem), operator_deliveries, operator_participations, operator_approvals,
-- project_memory, editorial e publicação. A resposta devolve card_status_intocado e
-- responsavel_humano_intocado como prova de leitura (nada é escrito em tasks).
--
-- Regras:
--   - staff pelo vínculo (app_private.require_rpc_link_staff); ator de auditoria por rpc_audit_actor;
--   - feature flag operators_layer ligada;
--   - pg_advisory_xact_lock por operador de destino antes do FOR UPDATE e da checagem de duplicidade:
--     só o vínculo de origem é travado pela linha, então dois vínculos diferentes da mesma tarefa
--     transferidos ao mesmo destino em paralelo passariam juntos por destino_ja_tem_vinculo. Com o lock,
--     a segunda transferência espera o commit da primeira e relê (READ COMMITTED: snapshot novo por
--     comando). Escopo: só entre chamadas desta função; outras escritas em operator_task_links
--     (atribuição, fila) não pegam este lock;
--   - FOR UPDATE no vínculo e releitura antes de decidir;
--   - idempotente: vínculo já no destino devolve ok sem escrever nada;
--   - a origem precisa ser o dono atual; o destino precisa existir, estar ativo e ser outro;
--   - só vínculo vivo (queued, in_progress, review, awaiting_input, blocked); done e parado recusam;
--   - recusa se a origem ainda tem run viva (started/progress) no vínculo: o índice
--     operator_runs_uma_viva faria o primeiro started do destino colidir, e esta função não toca runs;
--   - recusa se o destino já tem outro vínculo vivo da mesma tarefa.
--
-- Preflight (somente leitura, antes de aplicar):
--   select to_regprocedure('app_private.require_rpc_link_staff(uuid)') is not null as guarda_vinculo,
--          to_regprocedure('app_private.rpc_audit_actor(text)') is not null as ator_auditoria,
--          to_regprocedure('public.operator_transfer_task(uuid,text,text,text,text)') is null as nome_livre,
--          exists (select 1 from pg_constraint where conname = 'operator_task_links_status_check'
--                   and pg_get_constraintdef(oid) like '%parado%') as status_com_parado,
--          exists (select 1 from pg_trigger where tgname = 'operator_audit_sem_update') as auditoria_imutavel;
--
-- Rollback lógico (não destrutivo para dados):
--   drop function if exists public.operator_transfer_task(uuid, text, text, text, text);
--   Vínculos já transferidos continuam como estão; a auditoria guarda origem, destino, status anterior,
--   run_key e evidência anteriores. Para desfazer uma transferência, transfira de volta com a mesma função
--   antes do drop (ou pela mão humana em operator_human_action).

create or replace function public.operator_transfer_task(
  _link_id uuid,
  _from_operator_slug text,
  _to_operator_slug text,
  _actor text,
  _note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  _flag boolean;
  _link public.operator_task_links%rowtype;
  _origem public.internal_operators%rowtype;
  _destino public.internal_operators%rowtype;
  _dono_slug text;
  _from text := lower(btrim(coalesce(_from_operator_slug, '')));
  _to text := lower(btrim(coalesce(_to_operator_slug, '')));
  _nota text := nullif(btrim(coalesce(_note, '')), '');
  _tarefa uuid;
  _card_status text;
  _humano uuid;
  _status_velho text;
  _run_velho text;
  _evidencia_velha text;
  _run_viva text;
  _irmao uuid;
begin
  -- rpc-caller-boundary-20260912: admin global; equipe só no cliente da tarefa do vínculo; serviço mantido.
  perform app_private.require_rpc_link_staff(_link_id);
  _actor := app_private.rpc_audit_actor(_actor);

  select enabled into _flag from public.feature_flags where flag_key = 'operators_layer';
  if not coalesce(_flag, false) then
    raise exception 'flag_off: a camada de operadores esta desligada (operators_layer)';
  end if;

  if _from = '' or _to = '' then
    raise exception 'invalid_operator: informe o operador de origem e o de destino';
  end if;
  if _from = _to then
    raise exception 'mesmo_operador: origem e destino sao o mesmo operador (%)', _to;
  end if;

  select * into _destino from public.internal_operators where slug = _to;
  if not found then
    raise exception 'operator_not_found: o destino % nao existe na hierarquia', _to;
  end if;
  if _destino.status <> 'active' then
    raise exception 'operator_inactive: o destino % esta com status % e nao recebe trabalho', _destino.slug, _destino.status;
  end if;

  select * into _origem from public.internal_operators where slug = _from;
  if not found then
    raise exception 'operator_not_found: a origem % nao existe na hierarquia', _from;
  end if;

  -- Serializa por destino ANTES de travar o vínculo e de checar duplicidade: duas transferências de
  -- vínculos diferentes da mesma tarefa para o mesmo destino não podem passar juntas pela checagem
  -- destino_ja_tem_vinculo. O FOR UPDATE abaixo só trava a linha de origem. Lock de transação (sai no
  -- commit/rollback), sem tabela nem índice novo; ordem fixa (destino → vínculo) evita deadlock entre
  -- transferências.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('operator_transfer_task:destino:' || _destino.id::text, 0)
  );

  -- Trava a linha e relê: duas transferências simultâneas do mesmo vínculo decidem em fila.
  select * into _link from public.operator_task_links where id = _link_id for update;
  if not found then
    raise exception 'not_found: vinculo % nao existe', _link_id;
  end if;

  -- O card é só lido, nunca escrito: o valor volta na resposta como prova.
  _tarefa := coalesce(_link.kanban_task_id, _link.painel_task_id);
  if _tarefa is not null then
    select t.status, t.assigned_to into _card_status, _humano from public.tasks t where t.id = _tarefa;
  end if;

  -- Idempotente: já está no destino, nada a escrever.
  if _link.operator_id = _destino.id then
    return jsonb_build_object(
      'ok', true,
      'transferido', false,
      'ja_estava_no_destino', true,
      'link_id', _link.id,
      'to_operator', _destino.slug,
      'status', _link.status,
      'kanban_task_id', _link.kanban_task_id,
      'painel_task_id', _link.painel_task_id,
      'next_step', _link.next_step,
      'card_status_intocado', _card_status,
      'responsavel_humano_intocado', _humano
    );
  end if;

  if _link.operator_id <> _origem.id then
    select o.slug into _dono_slug from public.internal_operators o where o.id = _link.operator_id;
    raise exception 'not_owner: o vinculo % esta com %, nao com %', _link.id, coalesce(_dono_slug, '(desconhecido)'), _origem.slug;
  end if;

  if _link.status not in ('queued', 'in_progress', 'review', 'awaiting_input', 'blocked') then
    raise exception 'link_not_live: o vinculo % esta %; so vinculo vivo (queued, in_progress, review, awaiting_input, blocked) e transferido',
      _link.id, _link.status;
  end if;

  select r.run_key into _run_viva from public.operator_runs r
   where r.task_link_id = _link.id and r.status in ('started', 'progress')
   order by r.started_at desc
   limit 1;
  if found then
    raise exception 'run_viva: a execucao % ainda esta em andamento neste vinculo; a origem fecha (done, failed ou blocked) ou espera o timeout antes de transferir',
      _run_viva;
  end if;

  if _tarefa is not null then
    select l.id into _irmao from public.operator_task_links l
     where l.operator_id = _destino.id
       and l.id <> _link.id
       and l.status in ('queued', 'in_progress', 'review', 'awaiting_input', 'blocked')
       and (
         (_link.kanban_task_id is not null and l.kanban_task_id = _link.kanban_task_id)
         or (_link.painel_task_id is not null and l.painel_task_id = _link.painel_task_id)
       )
     limit 1;
    if found then
      raise exception 'destino_ja_tem_vinculo: % ja tem o vinculo vivo % desta tarefa', _destino.slug, _irmao;
    end if;
  end if;

  _status_velho := _link.status;
  _run_velho := _link.agent_run_id;
  _evidencia_velha := _link.last_evidence;

  update public.operator_task_links set
    operator_id = _destino.id,
    status = 'queued',
    agent_run_id = null,
    last_evidence = null,
    block_reason = null,
    approval_required = false,
    next_step = coalesce(
      _nota,
      'Transferido de ' || _origem.display_name || ' para ' || _destino.display_name || ': retome pelo diário.'
    ),
    updated_at = now()
  where id = _link.id
  returning * into _link;

  insert into public.operator_audit_log
    (actor, operator_id, task_link_id, kanban_task_id, action, old_status, new_status, evidence, from_cron, approval_required, run_key)
  values
    (_actor, _destino.id, _link.id, _link.kanban_task_id,
     left('vinculo transferido de ' || _origem.slug || ' para ' || _destino.slug || coalesce(': ' || _nota, ''), 1000),
     _status_velho, 'queued', _evidencia_velha, false, false, _run_velho);

  return jsonb_build_object(
    'ok', true,
    'transferido', true,
    'ja_estava_no_destino', false,
    'link_id', _link.id,
    'from_operator', _origem.slug,
    'to_operator', _destino.slug,
    'status_anterior', _status_velho,
    'status', _link.status,
    'kanban_task_id', _link.kanban_task_id,
    'painel_task_id', _link.painel_task_id,
    'next_step', _link.next_step,
    'agent_run_id_anterior', _run_velho,
    'runs_preservados', (select count(*) from public.operator_runs r where r.task_link_id = _link.id),
    'aprovacoes_pendentes_preservadas',
      (select count(*) from public.operator_approvals a where a.task_link_id = _link.id and a.status = 'pendente'),
    'card_status_intocado', _card_status,
    'responsavel_humano_intocado', _humano
  );
end;
$function$;

comment on function public.operator_transfer_task(uuid, text, text, text, text) is
  'MCP 2.58.0: transfere um vinculo vivo entre operadores (origem = dono atual; destino ativo e diferente). '
  'So escreve operator_task_links e operator_audit_log; tasks, runs, entregas e publicacao ficam intocados. '
  'Idempotente quando o vinculo ja esta no destino.';

revoke all on function public.operator_transfer_task(uuid, text, text, text, text) from public, anon;
grant execute on function public.operator_transfer_task(uuid, text, text, text, text) to authenticated, service_role;
