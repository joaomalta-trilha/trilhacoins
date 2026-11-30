-- Oportunidades de upsell apagadas do Hub.
--
-- A oportunidade vive no ClickUp, na lista do comercial; o Hub só lê. Quando
-- alguém apaga uma oportunidade no Hub, a tarefa continua no ClickUp com o
-- comercial: o Hub guarda aqui o ID da tarefa e deixa de mostrá-la (lista,
-- contagens do mês, conta por assessor e cartão do Início).
--
-- Quem apaga é quem cuida do cliente da oportunidade, a mesma regra de quem
-- registra: diretoria em todos, coordenação nos clientes dela, assessor na
-- própria carteira. O servidor confere no ClickUp que a tarefa é daquele
-- cliente antes de gravar; o banco confere a carteira.
--
-- Idempotente e aditiva: pode rodar de novo sem efeito.

create table if not exists oportunidades_ocultas (
  tarefa_id text primary key,  -- ID da tarefa no ClickUp
  cliente_id uuid not null references clientes (id) on delete cascade,
  oculta_por uuid default auth.uid() references usuarios (id) on delete set null,
  oculta_em timestamptz not null default now()
);

comment on table oportunidades_ocultas is
  'Oportunidades de upsell (tarefas do ClickUp) que o Hub deixou de mostrar. No ClickUp elas continuam.';

-- Pode apagar do Hub as oportunidades deste cliente?
create or replace function public.pode_ocultar_oportunidade(cliente_id_alvo uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    usuario_papel() = 'diretoria'
    or (
      select
        (c.assessor_id is not null and c.assessor_id = usuario_assessor_id())
        or (usuario_papel() = 'coordenacao' and c.coordenacao_id = auth.uid())
      from clientes c
      where c.id = cliente_id_alvo
    ),
    false
  );
$$;

alter table oportunidades_ocultas enable row level security;

drop policy if exists oportunidades_ocultas_select on oportunidades_ocultas;
create policy oportunidades_ocultas_select on oportunidades_ocultas for select
  using (usuario_papel() is not null);

drop policy if exists oportunidades_ocultas_insert on oportunidades_ocultas;
create policy oportunidades_ocultas_insert on oportunidades_ocultas for insert
  with check (oculta_por = auth.uid() and pode_ocultar_oportunidade(cliente_id));
