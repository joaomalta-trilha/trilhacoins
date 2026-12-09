import type { ContextoHub } from "@/lib/hub/contexto";
import {
  type ClienteRow,
  MigracaoPendenteError,
  clickupDoAssessor,
  lerAtendimento,
  listarClientes,
  obterDossiesDe,
} from "@/lib/data/hub";
import { inicioDaSemana, indicadoresPorCliente, rotuloDeDuracao } from "@/lib/hub/atendimento";
import { type LeituraTarefas, buscarOpcoesDoCampoClientes, buscarReunioes, buscarTarefasDoAssessor } from "@/lib/data/clickup";
import { FUSO_MACEIO, diaEmMaceio, limitesDoMes } from "@/lib/hub/periodo";
import { type TarefaDoAssessor, clienteDasTarefas, medirTarefas, rotuloPct, tarefasDoDia } from "@/lib/hub/tarefas";
import { contaNaBase } from "@/lib/hub/central-clientes";
import {
  contarClientesComReuniao,
  mesDaTela,
  montarLinhasDeReunioes,
  reunioesPorCliente,
  vencidasDoMes,
} from "@/lib/hub/reunioes";
import { AvisoMigracao, Cena, PaginaTopo } from "@/components/hub/basicos";
import { type DiaDaSemana, TarefasDaSemana } from "@/components/hub/tarefas-da-semana";
import { type LinhaDeTarefa, linhaAtrasada, linhaDoDia } from "@/components/hub/lista-tarefas";
import { type ExtrasDoCliente, ReunioesDoMes } from "@/components/hub/reunioes-mes";
import {
  AvisoLeituraClickUp,
  CartaoReunioesDoMes,
  ListaVencidas,
  NavMeses,
  contasDoCartao,
} from "@/components/hub/reunioes-partes";
import { SeletorVerComo } from "@/components/hub/ver-como";

const CURTOS = ["Seg", "Ter", "Qua", "Qui", "Sex"];

const chaveDoDia = (t: number) => {
  const d = diaEmMaceio(t);
  return `${d.a}-${String(d.m + 1).padStart(2, "0")}-${String(d.d).padStart(2, "0")}`;
};

/** As tarefas da tela: as atrasadas e, por dia de vencimento, as do ClickUp que o Hub já leu. */
function montarTarefasDaTela(
  leitura: LeituraTarefas | null,
  opcoes: { id: string; nome: string }[],
  clientes: ClienteRow[],
  agora: Date
): { hoje: string; semana: DiaDaSemana[]; atrasadas: LinhaDeTarefa[]; porDia: Record<string, LinhaDeTarefa[]>; aviso: string | null } {
  const hoje = chaveDoDia(agora.getTime());
  // segunda a sexta da semana de hoje (no fim de semana, a semana que vem)
  const l = diaEmMaceio(agora.getTime());
  const diaDaSemana = new Date(Date.UTC(l.a, l.m, l.d)).getUTCDay();
  const recuo = diaDaSemana === 0 ? -1 : diaDaSemana === 6 ? -2 : diaDaSemana - 1;
  const semana = CURTOS.map((curto, i) => ({
    curto,
    dia: chaveDoDia(Date.UTC(l.a, l.m, l.d - recuo + i, 12) + FUSO_MACEIO),
  }));

  if (!leitura || !leitura.ok) {
    const aviso = !leitura
      ? "Sem assessor para ler as tarefas."
      : leitura.motivo === "sem-usuario"
        ? "Seu usuário do ClickUp não foi achado. Avise a gestão para preencher o ID do ClickUp em Usuários."
        : "O ClickUp não respondeu agora. Tente de novo em um minuto.";
    return { hoje, semana, atrasadas: [], porDia: {}, aviso };
  }
  const clienteDe = clienteDasTarefas(opcoes, clientes);
  const atrasadas = medirTarefas({ tarefas: leitura.tarefas, agora }).vencidasAbertas.map((t) =>
    linhaAtrasada(t, clienteDe(t), agora)
  );
  const dias = new Set(
    leitura.tarefas.filter((t): t is TarefaDoAssessor & { vencimento: number } => t.vencimento !== null).map((t) => chaveDoDia(t.vencimento))
  );
  const porDia: Record<string, LinhaDeTarefa[]> = {};
  for (const dia of dias) porDia[dia] = tarefasDoDia(leitura.tarefas, dia).map((t) => linhaDoDia(t, clienteDe(t), ""));
  return { hoje, semana, atrasadas, porDia, aviso: null };
}

/** Proativo na semana, SLA médio e tarefas de cada cliente da carteira, prontos para a tabela. */
function montarExtras(
  carteira: ClienteRow[],
  assessorId: string,
  whats: Awaited<ReturnType<typeof lerAtendimento>> | null,
  leituraTarefas: LeituraTarefas | null,
  periodo: { inicio: number; fim: number },
  agora: Date
): Record<string, ExtrasDoCliente> {
  const atendimento = whats?.ok
    ? indicadoresPorCliente({
        mensagens: whats.mensagens,
        grupoDesde: whats.grupoDesde,
        clientes: carteira.map((c) => ({ id: c.id, assessorId })),
        periodo,
        agora,
      })
    : null;
  const tarefas = leituraTarefas?.ok ? medirTarefas({ tarefas: leituraTarefas.tarefas, agora }) : null;
  const doCliente = (lista: TarefaDoAssessor[], opcao: string | null) =>
    opcao ? lista.filter((t) => t.clienteOpcao && t.clienteOpcao.toLowerCase() === opcao.toLowerCase()).length : 0;
  const extras: Record<string, ExtrasDoCliente> = {};
  for (const c of carteira) {
    const a = atendimento?.get(c.id);
    extras[c.id] = {
      proativo: a?.temGrupo ? a.proativoNaSemana : null,
      sla: a?.temGrupo
        ? {
            media: a.sla.mediaMs !== null ? rotuloDeDuracao(a.sla.mediaMs) : null,
            pct: a.sla.decididas ? rotuloPct(a.sla.noPrazo, a.sla.decididas) : null,
            noPrazo: a.sla.noPrazo,
            decididas: a.sla.decididas,
            esperando: a.sla.esperandoDesde !== null ? `há ${rotuloDeDuracao(agora.getTime() - a.sla.esperandoDesde)}` : null,
          }
        : null,
      tarefas: tarefas
        ? {
            atrasadas: doCliente(tarefas.vencidasAbertas, c.clickupClienteOpcao),
            hoje: doCliente(tarefas.paraHoje, c.clickupClienteOpcao),
          }
        : null,
    };
  }
  return extras;
}

/**
 * Assessoria, na experiência do assessor: o trabalho da semana com a
 * carteira. Primeiro as tarefas do ClickUp (as atrasadas e as de um dia,
 * hoje por padrão), depois as reuniões do mês, lidas do ClickUp.
 */
export async function AssessoriaDoAssessor({ ctx, pedido }: { ctx: ContextoHub; pedido?: string }) {
  const alvo = ctx.assessorAlvo;
  const agora = new Date();
  const { mes, mesAtual, anterior, seguinte } = mesDaTela(pedido, agora);

  let visiveis: ClienteRow[] = [];
  let migracaoPendente = false;
  try {
    visiveis = await listarClientes();
  } catch (e) {
    if (!(e instanceof MigracaoPendenteError)) throw e;
    migracaoPendente = true;
  }
  // rotina e reuniões contam só o cliente ativo; pausado (stand by) fica de fora
  const carteira = visiveis.filter((c) => alvo && c.assessorId === alvo.id && contaNaBase(c));

  // tarefas do ClickUp do assessor: o usuário vem de Usuários ou, sem ele, do nome
  const lerTarefas = async (): Promise<LeituraTarefas | null> => {
    if (!alvo || migracaoPendente) return null;
    const clickupUserId = await clickupDoAssessor(alvo.id).catch(() => null);
    return buscarTarefasDoAssessor({ nome: alvo.nome, clickupUserId }, limitesDoMes(agora), agora);
  };
  // o mês da tela (para o SLA) e a semana de hoje (para o contato proativo)
  const [anoTela, mesTela] = mes.split("-").map(Number);
  const periodoDoMes = { inicio: Date.UTC(anoTela, mesTela - 1, 1) + FUSO_MACEIO, fim: Date.UTC(anoTela, mesTela, 1) + FUSO_MACEIO };
  const desdeWhats = Math.min(periodoDoMes.inicio, inicioDaSemana(agora.getTime())) - 86_400_000;
  const [dossies, leitura, leituraTarefas, opcoes, whats] = await Promise.all([
    migracaoPendente ? Promise.resolve(new Map<string, string>()) : obterDossiesDe(carteira.map((c) => c.id)),
    alvo && !migracaoPendente ? buscarReunioes(agora) : Promise.resolve(null),
    lerTarefas(),
    alvo && !migracaoPendente ? buscarOpcoesDoCampoClientes() : Promise.resolve(null),
    alvo && !migracaoPendente
      ? lerAtendimento(
          carteira.map((c) => c.id),
          desdeWhats,
          agora.getTime() + 3_600_000
        ).catch(() => null)
      : Promise.resolve(null),
  ]);
  const tarefasDaTela = montarTarefasDaTela(leituraTarefas, opcoes?.ok ? opcoes.opcoes : [], visiveis, agora);
  // o vínculo considera todos os clientes visíveis (um grupo pode ter cliente fora da carteira)
  const { porCliente } = reunioesPorCliente(leitura?.ok ? leitura.reunioes : [], visiveis);
  const linhas = montarLinhasDeReunioes({
    clientes: carteira,
    porCliente,
    dossies,
    nomeDoAssessor: new Map(),
    nomeDaPessoa: new Map(),
    mes,
    agora,
  });
  const conta = contarClientesComReuniao(linhas);
  const { esperadas, cumpridas } = contasDoCartao(linhas);
  const vencidas = vencidasDoMes(porCliente, carteira, mes);
  const extras = alvo ? montarExtras(carteira, alvo.id, whats, leituraTarefas, periodoDoMes, agora) : undefined;

  return (
    <Cena>
      <PaginaTopo
        titulo="Assessoria"
        lede="O trabalho da semana com a carteira: as tarefas atrasadas e as de cada dia, e as reuniões do mês, direto do ClickUp."
        lado={
          leitura?.ok && conta.clientes > 0 ? (
            <CartaoReunioesDoMes
              conta={conta}
              mes={mes}
              esperadas={esperadas}
              cumpridas={cumpridas}
              vencidas={vencidas.length}
              ehMesAtual={mes === mesAtual}
            />
          ) : undefined
        }
      >
        <SeletorVerComo opcoes={ctx.opcoesVerComo} selecionadoId={alvo?.id ?? null} />
      </PaginaTopo>

      {!alvo && (
        <div className="aviso aviso-atencao" style={{ marginTop: 28 }}>
          Seu acesso está liberado, mas ainda não foi vinculado a um assessor. Peça à diretoria para escolher o seu nome em
          Usuários.
        </div>
      )}
      {migracaoPendente && (
        <div style={{ marginTop: 28 }}>
          <AvisoMigracao />
        </div>
      )}

      {alvo && <TarefasDaSemana {...tarefasDaTela} />}

      {alvo && (
        <section className="reunioes-secao" id="reunioes" aria-labelledby="t-reunioes">
          <div className="reunioes-cab">
            <h2 id="t-reunioes">Visão geral dos clientes</h2>
            <NavMeses
              caminho="/assessoria"
              ancora="#reunioes"
              mes={mes}
              mesAtual={mesAtual}
              anterior={anterior}
              seguinte={seguinte}
            />
          </div>
          {leitura && !leitura.ok && <AvisoLeituraClickUp motivo={leitura.motivo} detalhe={leitura.detalhe} />}
          {leitura?.ok && <ReunioesDoMes linhas={linhas} gestao={false} lidasEm={leitura.lidasEm} extras={extras} />}
        </section>
      )}

      <ListaVencidas vencidas={vencidas} />
    </Cena>
  );
}
