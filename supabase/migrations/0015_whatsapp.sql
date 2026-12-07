-- Trilha Hub — WhatsApp da Trilha (fase 4, etapa 2): grupos, mensagens e quem fala
--
-- O número da Trilha fica nos grupos de clientes como uma instância da
-- Uazapi (aparelho conectado). O Hub só escuta: a instância tem outros
-- usos (automações), e as mensagens que elas mandam chegam marcadas como
-- "pela API". A cada mensagem de grupo, a Uazapi avisa o Hub (webhook em
-- /api/whatsapp/aviso); a rota traduz o aviso e repassa só as mensagens
-- para receber_mensagens_whatsapp, que confere o token da instância e
-- guarda só as de grupos ligados a um cliente: de grupo sem vínculo, nada
-- é guardado. O texto fica 90 dias; depois disso ficam só quem, quando e o
-- tipo, que bastam para SLA e contato proativo.
--
-- O token da instância fica em integracoes_segredos (migration 0014) só
-- como hash SHA-256: entra num SQL à parte, fora do git.
--
-- Idempotente e aditiva: pode rodar de novo no SQL Editor.

create extension if not exists pgcrypto with schema extensions;

-- já existe desde a migration 0014; repetido aqui para esta rodar sozinha
create table if not exists integracoes_segredos (
  nome text primary key,
  segredo text not null,
  atualizado_em timestamptz not null default now()
);
alter table integracoes_segredos enable row level security;
revoke all on integracoes_segredos from anon, authenticated;

-- ---------------------------------------------------------------
-- grupos: cada grupo do WhatsApp ligado a um cliente (ou marcado como
-- "não é de cliente"), pela tela Grupos do WhatsApp da gestão
-- ---------------------------------------------------------------
create table if not exists whatsapp_grupos (
  id text primary key,                                  -- JID do grupo (termina em @g.us)
  nome text,
  cliente_id uuid references clientes (id) on delete set null,
  nao_e_de_cliente boolean not null default false,      -- grupo do time, de fornecedor etc.
  atualizado_por uuid references usuarios (id) on delete set null,
  atualizado_em timestamptz not null default now()
);
create index if not exists whatsapp_grupos_cliente on whatsapp_grupos (cliente_id);

alter table whatsapp_grupos enable row level security;
drop policy if exists whatsapp_grupos_select on whatsapp_grupos;
create policy whatsapp_grupos_select on whatsapp_grupos for select
  using (eh_diretoria_ou_coordenacao());
drop policy if exists whatsapp_grupos_insert on whatsapp_grupos;
create policy whatsapp_grupos_insert on whatsapp_grupos for insert
  with check (eh_diretoria_ou_coordenacao());
drop policy if exists whatsapp_grupos_update on whatsapp_grupos;
create policy whatsapp_grupos_update on whatsapp_grupos for update
  using (eh_diretoria_ou_coordenacao()) with check (eh_diretoria_ou_coordenacao());
drop policy if exists whatsapp_grupos_delete on whatsapp_grupos;
create policy whatsapp_grupos_delete on whatsapp_grupos for delete
  using (eh_diretoria_ou_coordenacao());

-- ---------------------------------------------------------------
-- mensagens dos grupos ligados
-- ---------------------------------------------------------------
create table if not exists whatsapp_mensagens (
  id text primary key,                                  -- id da mensagem no WhatsApp
  grupo_id text not null references whatsapp_grupos (id) on delete cascade,
  cliente_id uuid not null references clientes (id) on delete cascade,
  remetente text,                                       -- número (só dígitos) ou id anônimo (@lid)
  remetente_nome text,                                  -- o nome que a pessoa usa no WhatsApp
  do_numero_da_trilha boolean not null default false,   -- enviada pelo próprio número conectado
  enviada_pela_api boolean not null default false,      -- mandada por automação, não por uma pessoa
  tipo text not null,                                   -- Conversation, ImageMessage, AudioMessage...
  texto text,                                           -- apagado depois de 90 dias
  quando timestamptz not null,
  recebida_em timestamptz not null default now()
);
alter table whatsapp_mensagens add column if not exists enviada_pela_api boolean not null default false;
create index if not exists whatsapp_mensagens_cliente_quando on whatsapp_mensagens (cliente_id, quando desc);
create index if not exists whatsapp_mensagens_com_texto on whatsapp_mensagens (quando) where texto is not null;

-- Quem vê a conversa de um cliente: a diretoria, o assessor do cliente e a
-- coordenação (do assessor ou do cliente). Dossiê liberado não abre conversa.
create or replace function public.pode_ver_conversas(cliente_id_alvo uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (
      select
        usuario_papel() = 'diretoria'
        or (c.assessor_id is not null and c.assessor_id = usuario_assessor_id())
        or (
          usuario_papel() = 'coordenacao'
          and (
            (c.assessor_id is not null and pode_acessar_assessor(c.assessor_id))
            or c.coordenacao_id = auth.uid()
          )
        )
      from clientes c
      where c.id = cliente_id_alvo
    ),
    false
  );
$$;
revoke all on function public.pode_ver_conversas(uuid) from public;
grant execute on function public.pode_ver_conversas(uuid) to authenticated;

alter table whatsapp_mensagens enable row level security;
drop policy if exists whatsapp_mensagens_select on whatsapp_mensagens;
create policy whatsapp_mensagens_select on whatsapp_mensagens for select
  using (pode_ver_conversas(cliente_id));
-- sem insert/update/delete pela API: só a função do aviso grava

-- Vínculo mudou: grupo que deixou de ser de cliente perde as mensagens
-- guardadas (de grupo sem vínculo, nada fica); grupo que passou para outro
-- cliente leva as mensagens junto. Apagar o grupo apaga as mensagens (cascade).
create or replace function public.whatsapp_grupo_mudou()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.cliente_id is null or new.nao_e_de_cliente then
    delete from whatsapp_mensagens where grupo_id = new.id;
  elsif new.cliente_id is distinct from old.cliente_id then
    update whatsapp_mensagens set cliente_id = new.cliente_id where grupo_id = new.id;
  end if;
  return new;
end;
$$;
drop trigger if exists whatsapp_grupo_mudou on whatsapp_grupos;
create trigger whatsapp_grupo_mudou
  after update of cliente_id, nao_e_de_cliente on whatsapp_grupos
  for each row execute function whatsapp_grupo_mudou();

-- ---------------------------------------------------------------
-- quem fala nos grupos: a gestão marca quem é da Trilha
-- ---------------------------------------------------------------
create table if not exists whatsapp_remetentes (
  id text primary key,                                  -- número (só dígitos) ou id anônimo (@lid)
  nome text,
  telefone text,                                        -- quando o WhatsApp mostra o número junto do id anônimo
  usuario_id uuid references usuarios (id) on delete set null,  -- preenchido: é da Trilha
  visto_em timestamptz not null default now()
);
alter table whatsapp_remetentes add column if not exists telefone text;
alter table whatsapp_remetentes add column if not exists ligado_pelo_numero boolean not null default false;

-- A forma que casa o número de Usuários com o do WhatsApp: só dígitos, sem
-- o 55 e sem o nono dígito do celular. Espelha chaveDoTelefone em
-- src/lib/hub/whatsapp.ts (testada lá); id anônimo (@lid) não tem número.
create or replace function public.chave_do_telefone(t text)
returns text
language sql
immutable
as $$
  with d as (
    select case when t is null or t like '%@lid' then '' else regexp_replace(t, '[^0-9]', '', 'g') end as x
  ), sem_pais as (
    select case when length(x) >= 12 and left(x, 2) = '55' then substr(x, 3) else x end as y from d
  ), sem_nono as (
    select case when length(y) = 11 and substr(y, 3, 1) = '9' then substr(y, 1, 2) || substr(y, 4) else y end as z from sem_pais
  )
  select case when length(z) = 10 then z end from sem_nono;
$$;

-- Quem tem o WhatsApp cadastrado em Usuários é reconhecido sozinho: ao
-- salvar o número, as pessoas já vistas nos grupos com esse número ficam
-- ligadas a ela (e as que ela tinha pelo número antigo, desligadas).
create or replace function public.whatsapp_usuario_telefone_mudou()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update whatsapp_remetentes
  set usuario_id = null, ligado_pelo_numero = false
  where usuario_id = new.id and ligado_pelo_numero
    and coalesce(chave_do_telefone(new.telefone), '-') not in (
      coalesce(chave_do_telefone(id), ''), coalesce(chave_do_telefone(telefone), '')
    );
  if chave_do_telefone(new.telefone) is not null then
    update whatsapp_remetentes
    set usuario_id = new.id, ligado_pelo_numero = true
    where usuario_id is null
      and chave_do_telefone(new.telefone) in (chave_do_telefone(id), chave_do_telefone(telefone));
  end if;
  return new;
end;
$$;
drop trigger if exists whatsapp_usuario_telefone_mudou on usuarios;
create trigger whatsapp_usuario_telefone_mudou
  after update of telefone on usuarios
  for each row execute function whatsapp_usuario_telefone_mudou();

alter table whatsapp_remetentes enable row level security;
drop policy if exists whatsapp_remetentes_select on whatsapp_remetentes;
create policy whatsapp_remetentes_select on whatsapp_remetentes for select
  using (usuario_papel() is not null);
drop policy if exists whatsapp_remetentes_update on whatsapp_remetentes;
create policy whatsapp_remetentes_update on whatsapp_remetentes for update
  using (eh_diretoria_ou_coordenacao()) with check (eh_diretoria_ou_coordenacao());

-- ---------------------------------------------------------------
-- o aviso da Uazapi: confere o token e guarda as mensagens dos grupos ligados.
-- `mensagens` chega já traduzida pela rota (lerAvisoUazapi em
-- src/lib/hub/whatsapp.ts): id, grupo, remetente, telefone, nome,
-- doNumero, pelaApi, tipo, texto e quando (ms).
-- ---------------------------------------------------------------
drop function if exists public.receber_mensagens_whatsapp(text, jsonb);
create or replace function public.receber_mensagens_whatsapp(chave text, mensagens jsonb)
returns integer
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  hash_salvo text;
  msg jsonb;
  grupo_alvo text;
  cliente_alvo uuid;
  quem text;
  nome_de_quem text;
  telefone_de_quem text;
  inseridas integer;
  gravadas integer := 0;
begin
  select segredo into hash_salvo from integracoes_segredos where nome = 'whatsapp_aviso';
  if hash_salvo is null then
    raise exception 'aviso do WhatsApp ainda sem o token cadastrado';
  end if;
  if coalesce(chave, '') = '' or encode(digest(chave, 'sha256'), 'hex') <> lower(hash_salvo) then
    raise exception 'token do aviso não confere' using errcode = '28000';
  end if;

  for msg in select value from jsonb_array_elements(
    case when jsonb_typeof(mensagens) = 'array' then mensagens else '[]'::jsonb end
  ) loop
    continue when coalesce(msg->>'grupo', '') not like '%@g.us' or coalesce(msg->>'id', '') = '';

    select g.id, g.cliente_id into grupo_alvo, cliente_alvo
    from whatsapp_grupos g
    where g.id = msg->>'grupo' and g.cliente_id is not null and not g.nao_e_de_cliente;
    continue when grupo_alvo is null;

    quem := nullif(left(msg->>'remetente', 80), '');
    nome_de_quem := nullif(left(msg->>'nome', 120), '');
    telefone_de_quem := nullif(left(regexp_replace(coalesce(msg->>'telefone', ''), '[^0-9]', '', 'g'), 20), '');

    insert into whatsapp_mensagens (
      id, grupo_id, cliente_id, remetente, remetente_nome, do_numero_da_trilha, enviada_pela_api, tipo, texto, quando
    )
    values (
      left(msg->>'id', 200),
      grupo_alvo,
      cliente_alvo,
      quem,
      nome_de_quem,
      coalesce((msg->>'doNumero')::boolean, false),
      coalesce((msg->>'pelaApi')::boolean, false),
      left(coalesce(msg->>'tipo', 'desconhecido'), 40),
      left(msg->>'texto', 4000),
      case when (msg->>'quando') ~ '^[0-9]+$' then to_timestamp((msg->>'quando')::bigint / 1000.0) else now() end
    )
    on conflict (id) do nothing;
    get diagnostics inseridas = row_count;
    gravadas := gravadas + inseridas;

    if quem is not null then
      insert into whatsapp_remetentes (id, nome, telefone, visto_em)
      values (quem, nome_de_quem, telefone_de_quem, now())
      on conflict (id) do update
        set nome = coalesce(excluded.nome, whatsapp_remetentes.nome),
            telefone = coalesce(excluded.telefone, whatsapp_remetentes.telefone),
            visto_em = now();

      update whatsapp_remetentes r
      set usuario_id = u.id, ligado_pelo_numero = true
      from usuarios u
      where r.id = quem and r.usuario_id is null and u.ativo
        and chave_do_telefone(u.telefone) is not null
        and chave_do_telefone(u.telefone) in (chave_do_telefone(r.id), chave_do_telefone(r.telefone));
    end if;

    grupo_alvo := null;
    cliente_alvo := null;
  end loop;

  -- o texto só fica 90 dias; quem, quando e o tipo continuam
  update whatsapp_mensagens set texto = null
  where texto is not null and quando < now() - interval '90 days';

  return gravadas;
end;
$$;

revoke all on function public.receber_mensagens_whatsapp(text, jsonb) from public;
grant execute on function public.receber_mensagens_whatsapp(text, jsonb) to anon, authenticated;
