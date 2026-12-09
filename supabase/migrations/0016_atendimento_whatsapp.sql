-- Atendimento no WhatsApp (fase 4, etapa 3): SLA de resposta e contato
-- proativo no Início do assessor e na aba Assessores.
--
-- A tabela whatsapp_grupos (migration 0015) só abre para a gestão. As
-- contas precisam saber, para cada cliente que a pessoa já pode ver, desde
-- quando ele tem grupo ligado (a semana antes disso não conta como falta de
-- contato). Esta função devolve só isso: cliente e data, sem o grupo nem o
-- nome, para os clientes que a pessoa pode ver (pode_ver_conversas).
--
-- Idempotente e aditiva: pode rodar de novo no SQL Editor.

create or replace function public.grupos_whatsapp_dos_clientes()
returns table (cliente_id uuid, desde timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  select g.cliente_id, min(g.atualizado_em) as desde
  from whatsapp_grupos g
  where g.cliente_id is not null
    and not g.nao_e_de_cliente
    and pode_ver_conversas(g.cliente_id)
  group by g.cliente_id
$$;

revoke all on function public.grupos_whatsapp_dos_clientes() from public;
grant execute on function public.grupos_whatsapp_dos_clientes() to authenticated;

select 'Atendimento do WhatsApp pronto' as resultado;
