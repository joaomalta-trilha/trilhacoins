-- Trilha Hub — avisos do ClickUp: mudança de prazo e de status de tarefa
--
-- Para contar as tarefas adiadas no Início do assessor, o Hub recebe um
-- aviso do ClickUp (webhook) a cada mudança de prazo ou de status. O
-- ClickUp não guarda esse histórico de um jeito que o Hub consiga ler,
-- então a conta começa no dia em que o aviso for ligado.
--
-- A assinatura de cada aviso (HMAC do corpo, cabeçalho X-Signature) é
-- conferida aqui, com o segredo do aviso guardado numa tabela que ninguém
-- lê pela API: a rota do Hub só repassa o corpo. O segredo entra depois,
-- num SQL à parte (fora do git), quando o aviso for criado no ClickUp.
--
-- Idempotente e aditiva: pode rodar de novo no SQL Editor.

create table if not exists clickup_eventos_tarefa (
  id bigserial primary key,
  tarefa_id text not null,
  tipo text not null check (tipo in ('prazo', 'status')),
  antes text,             -- prazo: milissegundos; status: nome do status
  depois text,
  depois_tipo text,       -- status: tipo do status novo (open, custom, done, closed)
  quando timestamptz not null,
  autor_clickup bigint,
  recebido_em timestamptz not null default now()
);

create index if not exists clickup_eventos_tarefa_tarefa on clickup_eventos_tarefa (tarefa_id);
-- o ClickUp repete o aviso quando não recebe resposta: o repetido é ignorado
create unique index if not exists clickup_eventos_tarefa_unico
  on clickup_eventos_tarefa (tarefa_id, tipo, quando, coalesce(depois, ''));

alter table clickup_eventos_tarefa enable row level security;
drop policy if exists clickup_eventos_tarefa_select on clickup_eventos_tarefa;
create policy clickup_eventos_tarefa_select on clickup_eventos_tarefa for select
  using (usuario_papel() is not null);

-- Segredos de integração: sem policy nenhuma, só as funções abaixo leem.
create table if not exists integracoes_segredos (
  nome text primary key,
  segredo text not null,
  atualizado_em timestamptz not null default now()
);
alter table integracoes_segredos enable row level security;
revoke all on integracoes_segredos from anon, authenticated;

create or replace function public.registrar_evento_clickup(corpo text, assinatura text)
returns integer
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  segredo_salvo text;
  evento jsonb;
  item jsonb;
  tarefa text;
  quando_item timestamptz;
  autor bigint;
  gravados integer := 0;
begin
  select segredo into segredo_salvo from integracoes_segredos where nome = 'clickup_webhook';
  if segredo_salvo is null then
    raise exception 'aviso do ClickUp ainda sem segredo cadastrado';
  end if;
  if coalesce(assinatura, '') = ''
     or encode(hmac(corpo, segredo_salvo, 'sha256'), 'hex') <> lower(assinatura) then
    raise exception 'assinatura do aviso não confere' using errcode = '28000';
  end if;

  evento := corpo::jsonb;
  tarefa := evento->>'task_id';
  if tarefa is null then
    return 0;
  end if;

  for item in select value from jsonb_array_elements(coalesce(evento->'history_items', '[]'::jsonb)) loop
    quando_item := case
      when (item->>'date') ~ '^[0-9]+$' then to_timestamp((item->>'date')::double precision / 1000.0)
      else now()
    end;
    autor := case when (item->'user'->>'id') ~ '^-?[0-9]+$' then (item->'user'->>'id')::bigint end;

    if item->>'field' = 'due_date' then
      insert into clickup_eventos_tarefa (tarefa_id, tipo, antes, depois, quando, autor_clickup)
      values (
        tarefa,
        'prazo',
        case when jsonb_typeof(item->'before') in ('string', 'number') then item->>'before' end,
        case when jsonb_typeof(item->'after') in ('string', 'number') then item->>'after' end,
        quando_item,
        autor
      )
      on conflict do nothing;
      gravados := gravados + 1;
    elsif item->>'field' = 'status' then
      insert into clickup_eventos_tarefa (tarefa_id, tipo, antes, depois, depois_tipo, quando, autor_clickup)
      values (
        tarefa,
        'status',
        item->'before'->>'status',
        item->'after'->>'status',
        item->'after'->>'type',
        quando_item,
        autor
      )
      on conflict do nothing;
      gravados := gravados + 1;
    end if;
  end loop;

  return gravados;
end;
$$;

revoke all on function public.registrar_evento_clickup(text, text) from public;
grant execute on function public.registrar_evento_clickup(text, text) to anon, authenticated;
