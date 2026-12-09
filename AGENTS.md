<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Trilha Hub

Este repositório é o **Trilha Hub**: o hub da operação da Trilha (carteira,
dossiês, rotinas, Trilha do Assessor, gestão) construído sobre o TrilhaCoins,
que virou o módulo `/coins`. Especificação e decisões em
`BRIEFING-trilhahub.md` (na raiz, **fora do git** — tem nome de cliente e
dado interno; leia antes de mudar regra de negócio do Hub).

Regras do Hub, além das do Coins abaixo:

- **O repositório é público.** Nenhum dado de cliente, pessoa, ID do ClickUp
  ou conteúdo interno entra no git: dado vive no banco; importações e
  material de referência ficam em `data/` (ignorado).
- Papéis continuam três (`diretoria`, `coordenacao`, `assessor`). O gerente
  de performance tem papel `diretoria` (mesmos acessos); `usuarios.cargo` é
  só rótulo.
- Dossiê: o assessor vê os clientes da própria carteira e os liberados pela
  diretoria (`dossie_liberacoes` ou `clientes.dossie_aberto_a_todos`).
  A regra está em `pode_ver_cliente()` (migration 0007).
- Nota de exigência da carteira (os 7 critérios): só a gestão vê. Na
  visão do assessor ela não é desenhada nem enviada ao navegador; capítulo
  da Trilha pode ser "só gestão" (`conteudos.so_gestao`, RLS na migration
  0013).
- Contas de clientes (base ativa, carteira, reuniões do mês, exigência)
  consideram só o status `ativo`: `contaNaBase()` em
  `src/lib/hub/central-clientes.ts`. Pausado é o "stand by" do ClickUp.
- Tarefas do assessor no Início (no prazo, adiadas, atrasadas e pra hoje;
  as duas últimas também em lista na faixa escura, com cliente pelo campo
  Clientes, prazo e prioridade, e minimizam) vêm
  da API do ClickUp, pelas tarefas em que ele é responsável, só nas listas
  de trabalho (Otimizações, Relatórios, Gestão das Campanhas, Trackeamento &
  Integrações, ChatBot & Disparo, Designer, Check-in's e Onboarding &
  Implantação), escolhidas pelo nome (nunca ID do ClickUp no código;
  "Check-in's" com apóstrofo, para não pegar os check-ins da gestão).
  Adiada é a tarefa com a tag "adiado". Regra em `src/lib/hub/tarefas.ts`.
- Cadastro de assessores (fim da aba Assessores, só a diretoria): novo
  assessor, transferir carteira (clientes ativos e pausados; o gatilho da
  0007 registra o histórico) e arquivar (`assessores.ativo = false`, com a
  carteira passada antes). Apagar o usuário não arquiva o assessor.
- Aba Assessores da gestão (`/assessores`): os mesmos indicadores do Início,
  um assessor por linha, por squad (a coordenação da maioria dos clientes
  ativos; sem cliente, o vínculo do Coins), com o filtro de período. Contas
  em `src/lib/hub/assessores.ts`. As tarefas da equipe são lidas de uma vez
  (`buscarTarefasDaEquipe` em `src/lib/data/clickup.ts`), mês a mês e com
  calma (até ~80 consultas por minuto); o último mês fechado é relido por
  dia e os anteriores por semana. Sem terminar a leitura, a tabela avisa e
  se atualiza sozinha, sem mostrar porcentagem parcial. O filtro de período do Início (`?periodo=`:
  mês anterior, mês atual, trimestre e ano do calendário) está em
  `src/lib/hub/periodo.ts`; a chave do ClickUp tem limite de 100
  consultas por minuto para o Hub todo, então os meses fechados são lidos
  numa consulta só e ficam 1 hora em cache. A migration 0014 (avisos do
  ClickUp por webhook) ficou sem uso quando as adiadas passaram para a tag;
  `integracoes_segredos` continua no banco para os próximos avisos, com o
  segredo só lá, nunca no git nem na Vercel.
- WhatsApp da Trilha (fase 4, etapa 2): o número da Trilha já está nos
  grupos de clientes como instância da Uazapi, que tem outros usos
  (automações); o Hub só escuta. A Uazapi avisa `/api/whatsapp/aviso` (um
  destino a mais na instância, com `action: "add"`); o aviso traz o token
  da instância, que a rota confere com `UAZAPI_TOKEN` e o banco com o hash
  que guarda em `integracoes_segredos`. A rota traduz o aviso
  (`lerAvisoUazapi`) e manda só as mensagens a `receber_mensagens_whatsapp`
  (migration 0015), que guarda só as de grupos ligados a um cliente em
  Clientes → Grupos do WhatsApp (`/clientes/whatsapp`). Mensagem de
  automação chega marcada (`enviada_pela_api`). Texto por 90 dias; grupo
  que perde o vínculo perde as mensagens. Quem é da Trilha: o WhatsApp em
  Usuários (o banco liga pelo número, sem o 55 e o nono dígito, também pelo
  `sender_pn` que vem atrás de um id `@lid`) ou a marcação da gestão.
  `UAZAPI_URL` (https://<conta>.uazapi.com) e `UAZAPI_TOKEN` só no servidor
  (Vercel e `.env.local`).
- SLA de resposta e contato proativo (fase 4, etapa 3): regras em
  `src/lib/hub/atendimento.ts`, decididas pela diretoria em 09/12/2026.
  SLA: qualquer pessoa da Trilha responde o cliente em até 2h úteis (seg a
  sex, 8h às 19h de Maceió); mensagens seguidas do cliente são uma espera.
  Proativo: mensagem do assessor do cliente com o cliente calado há 2h
  (corridas), no máximo uma por dia; meta 3 por semana (seg a dom), contada
  por semana de cliente desde o grupo ligado. Automação não conta. O
  assessor sabe quais clientes têm grupo pela função
  `grupos_whatsapp_dos_clientes()` (migration 0016).
- Regras puras do Hub ficam em `src/lib/hub/` com teste ao lado; o banco só
  é acessado por `src/lib/data/hub.ts` e `src/lib/data/repo.ts`.
- Migrations novas: idempotentes e aditivas — a diretoria roda no SQL
  Editor do Supabase com o Coins em produção.

# TrilhaCoins (módulo /coins)

Sistema interno de gestão do plano de carreira dos Assessores de Marketing
da Trilha Performance Digital. Especificação completa em
`BRIEFING-trilhacoins.md` (na raiz do repo, referenciado aqui pelo mesmo
caminho) — onde o briefing e qualquer protótipo divergirem, **o briefing
vence**.

Ordem de implementação (briefing §11) — não pule etapas:

1. Modelo de dados e tabelas de pontuação (`supabase/migrations/`,
   `supabase/seed.sql`), motor de cálculo com testes — **feito**,
   ver `src/lib/trilhacoins/`.
2. Telas de coordenação sem autenticação, com dados reais de um mês —
   **feito**: Equipe, Lançar mês, Assessor e Ajustes, ver `src/app/(app)/`.
3. Auth Google (domínio `somostrilha.com.br`) + papéis + RLS — **feito**.
   `src/lib/supabase/` (client/server/proxy), `src/lib/auth/sessao.ts`
   (sessão cruzada com `usuarios`), `src/app/login/`, `src/app/auth/`,
   `src/proxy.ts` (renomeado de middleware no Next 16). RLS em
   `supabase/migrations/0002_rls.sql`. `src/lib/data/repo.ts` fala
   direto com o Supabase (RLS filtra por papel) — não existe mais store
   local; a única exceção é a tabela de pontuação (`metas`/`niveis`),
   que ainda vem das constantes de `src/lib/trilhacoins`, não do banco
   (não há tela de edição para elas ainda — ver pendência abaixo).
4. Painel do assessor e ranking — **feito**. `/assessor/[id]` some com
   o seletor e a aba vira "Meu painel" para quem tem papel `assessor`
   (§8.2). O ranking do mês é a function `ranking_mes` do banco
   (`supabase/migrations/0004_nomes_ranking.sql`), não uma query
   direta nas tabelas: uma sessão de assessor não tem RLS para ler o
   lançamento dos colegas e recalcular sozinha, então a function roda
   como security definer e devolve só `id, nome, pct_base` agregado —
   nunca a meta a meta de ninguém. `src/lib/trilhacoins/ranking.ts` tem
   `montarRankingDePctBase` para montar posição/pódio a partir disso
   (`calcularRankingMes`, usado no motor puro, continua existindo para
   quem já tem os lançamentos brutos em mãos). Componente:
   `src/components/ranking-mes.tsx`.
5. Log e fluxo de reabertura — **feito**. Seção "Log" em Ajustes
   (`src/components/ajustes-log.tsx`, `repo.listarLog`), os 50 mais
   recentes. `apuracoes.foi_reaberta` (`supabase/migrations/0005_apuracao_reaberta.sql`)
   é um flag que nunca volta a `false` depois de uma reabertura —
   sinaliza no painel do assessor (Detalhamento do mês) que aquele mês
   foi ajustado depois do fechamento original, atendendo o §9 ("o
   assessor deve ver que houve ajuste").
6. Notificação de fechamento do mês (n8n).

**Provisionamento de acesso** (não é uma das etapas do §11, mas era
pendência): `supabase/migrations/0003_provisionar_usuario.sql` cria
uma linha em `usuarios` automaticamente (inativa, papel `assessor`
por padrão) no primeiro login de qualquer pessoa, via trigger em
`auth.users`. A diretoria aprova — define papel, vincula ao assessor
correspondente se for o caso, marca ativo — na seção "Usuários" de
Gestão → Usuários (`src/app/(app)/gestao/usuarios/`, componente `src/components/ajustes-usuarios.tsx`).
Remover usuário é a função `remover_usuario()` (migration 0008): sem
histórico apaga o login de vez; com histórico no Coins/log só arquiva
(`usuarios.removido_em`), e `restaurar_usuario()` desfaz. Continua valendo o
"quem loga sem cadastro aprovado não entra em nada" do §4.

**Carteira de coordenação** (não é uma das etapas do §11, extensão do
§7 pedida depois): diferente do desenho original, coordenação não vê
mais o time inteiro por padrão — cada coordenador é vinculado a um
subconjunto de assessores (tabela `coordenacoes_assessores`,
`supabase/migrations/0006_carteira_coordenacao.sql`), e o RLS filtra
por essa carteira via `pode_acessar_assessor(id)`. Diretoria continua
sem restrição. Editável em Ajustes → Usuários (multi-seleção quando
papel é coordenação).

**Previsão de promoção na Equipe** (pedido de 04/12/2026): a tabela da
gestão mostra a data provável do §6 (a mesma do painel do assessor) com os
meses a 100% da base; `previsaoDePromocao` em `src/lib/trilhacoins/previsao.ts`.
Acordo de promoção fora da régua (log `acordo_promocao_contratual`, com
`de`, `para` e `a_partir_de`) entra no lugar quando chega antes; como o log
só abre para a diretoria, a coordenação vê só a conta dos coins.

O motor de cálculo (`src/lib/trilhacoins/`) é puro e cobre por teste
todas as fórmulas do §6 do briefing — trate esse contrato como
autoritativo antes de alterar qualquer fórmula. `metas`/`niveis` são
recebidos como parâmetros pelas funções de pontuação (não hardcoded):
a régua vive em dado, nunca em código (§4).

