import type { ContaDoGrupo } from "./reunioes";
import { rotuloDoSquad } from "./reunioes";
import type { MetricasDeTarefas } from "./tarefas";

// Aba Assessores da gestão: os indicadores do Início de cada assessor,
// lado a lado e por squad. As contas são as do Início (tarefas, reuniões,
// carteira, coins e oportunidades); aqui só se junta por assessor e por
// squad, e se soma o total de cada squad.

export interface ClienteDoSquad {
  assessorId: string | null;
  coordenacaoId: string | null;
  /** nome da coordenadora */
  coordenacao: string | null;
  /** squad escrito no cadastro do cliente ("Norte") */
  squad: string | null;
}

export interface Squad {
  chave: string;
  /** "Squad Norte", como na tela de Reuniões */
  rotulo: string;
  coordenacao: string | null;
}

export const SEM_COORDENACAO: Squad = { chave: "sem-coordenacao", rotulo: "Sem coordenação", coordenacao: null };

/**
 * O squad de cada assessor: a coordenação da maioria dos clientes ativos
 * dele (empate: a primeira na ordem do rótulo). Sem cliente ativo com
 * coordenação, vale o vínculo do Coins (a coordenadora que acompanha o
 * assessor em Gestão → Usuários). O rótulo é o da tela de Reuniões: o squad
 * mais escrito nos clientes daquela coordenação ou, sem nenhum, "Squad" e o
 * primeiro nome da coordenadora.
 */
export function squadsDosAssessores(
  clientes: readonly ClienteDoSquad[],
  vinculos: ReadonlyMap<string, readonly { id: string; nome: string | null }[]> = new Map()
): Map<string, Squad> {
  const daCoordenacao = new Map<string, ClienteDoSquad[]>();
  for (const c of clientes) {
    if (c.coordenacaoId) daCoordenacao.set(c.coordenacaoId, [...(daCoordenacao.get(c.coordenacaoId) ?? []), c]);
  }
  const squads = new Map<string, Squad>();
  for (const [id, doSquad] of daCoordenacao) {
    const coordenacao = doSquad.find((c) => c.coordenacao)?.coordenacao ?? null;
    squads.set(id, { chave: id, rotulo: rotuloDoSquad(doSquad, coordenacao), coordenacao });
  }

  const contas = new Map<string, Map<string, number>>();
  for (const c of clientes) {
    if (!c.assessorId || !c.coordenacaoId) continue;
    const doAssessor = contas.get(c.assessorId) ?? new Map<string, number>();
    doAssessor.set(c.coordenacaoId, (doAssessor.get(c.coordenacaoId) ?? 0) + 1);
    contas.set(c.assessorId, doAssessor);
  }

  const resultado = new Map<string, Squad>();
  for (const [assessorId, porCoordenacao] of contas) {
    const [maior] = [...porCoordenacao.entries()]
      .map(([id, n]) => ({ squad: squads.get(id) as Squad, n }))
      .sort((a, b) => b.n - a.n || a.squad.rotulo.localeCompare(b.squad.rotulo, "pt-BR"));
    if (maior) resultado.set(assessorId, maior.squad);
  }

  for (const [assessorId, coordenadoras] of vinculos) {
    if (resultado.has(assessorId)) continue;
    const [escolhida] = coordenadoras
      .map((c) => squads.get(c.id) ?? { chave: c.id, rotulo: rotuloDoSquad([], c.nome), coordenacao: c.nome })
      .filter((sq) => sq.coordenacao)
      .sort((x, y) => x.rotulo.localeCompare(y.rotulo, "pt-BR"));
    if (escolhida) resultado.set(assessorId, escolhida);
  }
  return resultado;
}

/** As contas de tarefas do Início, só os números (a lista de tarefas não vai para a tabela). */
export interface ResumoDeTarefas {
  decididas: number;
  noPrazo: number;
  doPeriodo: number;
  adiadas: number;
  semVencimento: number;
  vencidasAbertas: number;
}

export function resumirTarefas(m: MetricasDeTarefas): ResumoDeTarefas {
  return {
    decididas: m.decididas,
    noPrazo: m.noPrazo,
    doPeriodo: m.adiadas.doPeriodo,
    adiadas: m.adiadas.adiadas,
    semVencimento: m.semVencimento.length,
    vencidasAbertas: m.vencidasAbertas.length,
  };
}

export interface LinhaDoAssessor {
  id: string;
  nome: string;
  nivel: string | null;
  /** clientes ativos da carteira (pausado fica de fora, como no Início) */
  ativos: number;
  pausados: number;
  /** clientes com pelo menos uma reunião feita no período */
  reunioes: ContaDoGrupo;
  /** oportunidades de upsell registradas no período */
  oportunidades: number;
  coins: { saldo: number; pctNivel: number; proximoNivel: string | null } | null;
  /** SLA de resposta e contato proativo no WhatsApp; null sem a leitura */
  atendimento?: ContaDoAtendimento | null;
}

/** O que a tabela mostra do atendimento no WhatsApp (somável no total). */
export interface ContaDoAtendimento {
  slaNoPrazo: number;
  slaDecididas: number;
  proativoNaMeta: number;
  proativoSemanas: number;
  clientesComGrupo: number;
}

export interface GrupoDeAssessores {
  squad: Squad;
  linhas: LinhaDoAssessor[];
}

/** Squads em ordem de nome, "Sem coordenação" por último; dentro, assessores em ordem de nome. */
export function agruparPorSquad(linhas: readonly LinhaDoAssessor[], squads: ReadonlyMap<string, Squad>): GrupoDeAssessores[] {
  const grupos = new Map<string, GrupoDeAssessores>();
  for (const l of linhas) {
    const squad = squads.get(l.id) ?? SEM_COORDENACAO;
    const grupo = grupos.get(squad.chave) ?? { squad, linhas: [] };
    grupo.linhas.push(l);
    grupos.set(squad.chave, grupo);
  }
  const semCoordenacao = (g: GrupoDeAssessores) => Number(g.squad.chave === SEM_COORDENACAO.chave);
  return [...grupos.values()]
    .map((g) => ({ ...g, linhas: [...g.linhas].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR")) }))
    .sort((a, b) => semCoordenacao(a) - semCoordenacao(b) || a.squad.rotulo.localeCompare(b.squad.rotulo, "pt-BR"));
}

export interface TotaisDoGrupo {
  assessores: number;
  ativos: number;
  reunioes: ContaDoGrupo;
  oportunidades: number;
  /** soma das tarefas de quem tem a conta; null se ninguém do grupo tem */
  tarefas: ResumoDeTarefas | null;
  /** soma do atendimento de quem tem a conta; null se ninguém do grupo tem */
  atendimento: ContaDoAtendimento | null;
}

/**
 * Total de um squad (ou da operação toda). As porcentagens saem das somas,
 * não da média das porcentagens: quem tem mais tarefas pesa mais. Reunião
 * de grupo pode contar em dois assessores; o total de reuniões aqui é a
 * soma das contas de cada um.
 */
export function somarGrupo(
  linhas: readonly LinhaDoAssessor[],
  tarefas?: ReadonlyMap<string, ResumoDeTarefas | null>
): TotaisDoGrupo {
  const comTarefas = tarefas ? linhas.map((l) => tarefas.get(l.id)).filter((t): t is ResumoDeTarefas => !!t) : [];
  const somar = (campo: keyof ResumoDeTarefas) => comTarefas.reduce((s, t) => s + t[campo], 0);
  return {
    assessores: linhas.length,
    ativos: linhas.reduce((s, l) => s + l.ativos, 0),
    reunioes: {
      comReuniao: linhas.reduce((s, l) => s + l.reunioes.comReuniao, 0),
      clientes: linhas.reduce((s, l) => s + l.reunioes.clientes, 0),
      reunioes: linhas.reduce((s, l) => s + l.reunioes.reunioes, 0),
    },
    oportunidades: linhas.reduce((s, l) => s + l.oportunidades, 0),
    atendimento: somarAtendimento(linhas.map((l) => l.atendimento).filter((a): a is ContaDoAtendimento => !!a)),
    tarefas: comTarefas.length
      ? {
          decididas: somar("decididas"),
          noPrazo: somar("noPrazo"),
          doPeriodo: somar("doPeriodo"),
          adiadas: somar("adiadas"),
          semVencimento: somar("semVencimento"),
          vencidasAbertas: somar("vencidasAbertas"),
        }
      : null,
  };
}

function somarAtendimento(contas: readonly ContaDoAtendimento[]): ContaDoAtendimento | null {
  if (contas.length === 0) return null;
  const somar = (campo: keyof ContaDoAtendimento) => contas.reduce((s, c) => s + c[campo], 0);
  return {
    slaNoPrazo: somar("slaNoPrazo"),
    slaDecididas: somar("slaDecididas"),
    proativoNaMeta: somar("proativoNaMeta"),
    proativoSemanas: somar("proativoSemanas"),
    clientesComGrupo: somar("clientesComGrupo"),
  };
}
