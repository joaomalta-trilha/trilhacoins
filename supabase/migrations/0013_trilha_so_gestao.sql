-- Trilha Hub — capítulo da Trilha do Assessor só para a gestão
--
-- A nota de exigência da carteira (os 7 critérios e o teto de cada nível)
-- passou a ser só da gestão. Um capítulo da Trilha pode agora ser marcado
-- "só gestão": diretoria e coordenação continuam lendo; o assessor não
-- recebe a linha (RLS), nem pela tela nem pelo link direto. A marca se
-- liga no editor do capítulo.
--
-- Idempotente e aditiva: pode rodar de novo no SQL Editor sem efeito
-- colateral, e nenhum capítulo muda de visibilidade até alguém marcar.

alter table conteudos add column if not exists so_gestao boolean not null default false;

drop policy if exists conteudos_select on conteudos;
create policy conteudos_select on conteudos for select
  using (
    usuario_papel() = 'diretoria'
    or (publicado and usuario_papel() = 'coordenacao')
    or (publicado and not so_gestao and usuario_papel() is not null)
  );
