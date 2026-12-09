import type { FaixaPontuacao, Meta } from "@/lib/trilhacoins";
import { FUSO_MACEIO, diaEmMaceio, limitesDoMes } from "./periodo";
import { type TarefaClickUp, opcaoDaTarefa } from "./reunioes";
import { semAcento } from "./texto";

// Tarefas do assessor no ClickUp, para o Início e para a aba Assessores da
// gestão: entregues no prazo, adiadas e sem vencimento, só nas listas de
// trabalho do assessor. A regra vive aqui, testada; a leitura do ClickUp
// fica em src/lib/data/clickup.ts.

/** O que o Hub guarda de cada tarefa: sem descrição, anexos nem campos. */
export interface TarefaDoAssessor {
  id: string;
  nome: string;
  url: string;
  lista: string;
  concluida: boolean;
  /** quando foi concluída (ms), se foi */
  concluidaEm: number | null;
  /** vencimento no ClickUp (ms); data sem hora chega às 4h de Maceió */
  vencimento: number | null;
  /** tem a tag "adiado", com que o time marca a tarefa que teve o prazo empurrado */
  adiada: boolean;
  /** usuários do ClickUp responsáveis pela tarefa (a leitura da equipe separa por eles) */
  responsaveis: number[];
  /** opção do campo "Clientes" marcada na tarefa (id), quando há */
  clienteOpcao?: string | null;
  /** prioridade no ClickUp, quando há */
  prioridade?: Prioridade | null;
}

export type Prioridade = "urgente" | "alta" | "normal" | "baixa";

/** A ordem de mostrar: urgente primeiro. */
export const ORDEM_DA_PRIORIDADE: Record<Prioridade, number> = { urgente: 0, alta: 1, normal: 2, baixa: 3 };

/** Prioridade do ClickUp ("urgent", "high", "normal", "low", ou o id 1 a 4) em português. */
export function lerPrioridade(p: { id?: string | number | null; priority?: string | null } | null | undefined): Prioridade | null {
  if (!p) return null;
  const nome = (p.priority ?? "").trim().toLowerCase();
  const porNome: Record<string, Prioridade> = { urgent: "urgente", high: "alta", normal: "normal", low: "baixa" };
  if (porNome[nome]) return porNome[nome];
  const porId: Record<string, Prioridade> = { "1": "urgente", "2": "alta", "3": "normal", "4": "baixa" };
  return porId[String(p.id ?? "")] ?? null;
}

/** A tarefa como a API do ClickUp devolve (só o que o Hub usa). */
export interface TarefaClickUpCrua {
  id: string;
  name?: string;
  url?: string;
  status?: { status?: string; type?: string } | null;
  due_date?: string | null;
  date_done?: string | null;
  date_closed?: string | null;
  list?: { id?: string; name?: string } | null;
  tags?: { name?: string | null }[] | null;
  assignees?: { id?: number | string | null }[] | null;
  priority?: { id?: string | number | null; priority?: string | null } | null;
  custom_fields?: TarefaClickUp["custom_fields"];
}

function ms(v: string | null | undefined): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/** A tag que marca a tarefa adiada: "adiado" no ClickUp (vale também "adiada" e o plural). */
export function ehTagDeAdiada(nome: string | null | undefined): boolean {
  return /^adiad[ao]s?$/.test(semAcento(nome ?? "").trim().toLowerCase());
}

export function enxugarTarefaDoAssessor(t: TarefaClickUpCrua, campoClientes: string | null = null): TarefaDoAssessor {
  const tipo = t.status?.type ?? "";
  const concluida = tipo === "done" || tipo === "closed";
  return {
    id: t.id,
    nome: t.name?.trim() || "Tarefa sem nome",
    url: t.url || `https://app.clickup.com/t/${t.id}`,
    lista: t.list?.name ?? "",
    concluida,
    concluidaEm: concluida ? (ms(t.date_done) ?? ms(t.date_closed)) : null,
    vencimento: ms(t.due_date),
    adiada: (t.tags ?? []).some((tag) => ehTagDeAdiada(tag?.name)),
    responsaveis: (t.assignees ?? []).flatMap((a) => {
      const id = Number(a?.id);
      return Number.isFinite(id) && id > 0 ? [id] : [];
    }),
    clienteOpcao: opcaoDaTarefa({ id: t.id, name: "", url: "", status: { status: "" }, custom_fields: t.custom_fields }, campoClientes),
    prioridade: lerPrioridade(t.priority),
  };
}

/**
 * As listas de trabalho do assessor, as únicas que entram na análise de
 * tarefas do Início (no prazo, adiadas, sem vencimento e a lista da faixa
 * escura): Otimizações, Relatórios, Gestão das Campanhas, Trackeamento &
 * Integrações, ChatBot & Disparo, Designer, Check-in's e Onboarding &
 * Implantação. Reuniões, feedback, boletos e o resto ficam de fora. Pelo
 * nome da lista, para não guardar ID do ClickUp no código. "Check-in's"
 * vai com o apóstrofo: a gestão tem outras listas de check-in (CS,
 * produtos) que não são do assessor.
 */
const LISTAS_DA_ANALISE = [
  "otimiza",
  "relatorio",
  "gestao das campanhas",
  "trackeamento",
  "traqueamento",
  "chatbot",
  "designer",
  "check-in's",
  "onboarding",
];

export function contaComoTarefa(lista: string): boolean {
  const nome = semAcento(lista).toLowerCase().replace(/[’‘`´]/g, "'");
  return LISTAS_DA_ANALISE.some((parte) => nome.includes(parte));
}

/** Fim do dia do vencimento em Maceió: prazo vale até 23h59 daquele dia. */
export function prazoFinal(vencimento: number): number {
  const { a, m, d } = diaEmMaceio(vencimento);
  return Date.UTC(a, m, d + 1) + FUSO_MACEIO - 1;
}

export interface MetricasDeTarefas {
  /** tarefas do período já decididas: o prazo passou ou foram concluídas */
  decididas: number;
  /** decididas concluídas até o fim do dia do prazo */
  noPrazo: number;
  /** a meta 3.4 do Coins: entregas no prazo sobre as decididas */
  pctNoPrazo: number | null;
  /** abertas com o prazo vencido, de qualquer mês: o que pede ação agora */
  vencidasAbertas: TarefaDoAssessor[];
  /** abertas sem data */
  semVencimento: TarefaDoAssessor[];
  /** abertas que vencem hoje (dia de Maceió), da mais urgente para a menos */
  paraHoje: TarefaDoAssessor[];
  /** todas as tarefas com prazo no período (abertas ou concluídas) e, delas, as com a tag de adiada */
  adiadas: { doPeriodo: number; adiadas: number; pct: number | null };
}

const pct = (parte: number, todo: number) => (todo ? Math.round((parte / todo) * 100) : null);

/**
 * A porcentagem como aparece na tela: arredondada, sem esconder o pouco que
 * existe (1 de 220 atrasada mostra "<1", não "0"; 219 de 220 no prazo
 * mostra ">99", não "100").
 */
export function rotuloPct(parte: number, todo: number): string {
  if (!todo) return "0";
  const arredondado = Math.round((parte / todo) * 100);
  if (arredondado === 0 && parte > 0) return "<1";
  if (arredondado === 100 && parte < todo) return ">99";
  return String(arredondado);
}

/**
 * As contas do Início sobre as tarefas do assessor (já filtradas pelas
 * listas da análise), no período escolhido (sem período, o mês de agora).
 *
 * No prazo: das tarefas com vencimento no período que já foram decididas
 * (concluídas, ou abertas com o prazo vencido), as concluídas até o fim do
 * dia do prazo. A que vence hoje e segue aberta ainda não entra na conta.
 * Adiadas: das tarefas com vencimento no período, abertas ou concluídas,
 * as que têm a tag "adiado". O prazo que conta é o de agora no ClickUp.
 */
export function medirTarefas(args: {
  tarefas: TarefaDoAssessor[];
  agora: Date;
  periodo?: { inicio: number; fim: number };
}): MetricasDeTarefas {
  const { tarefas, agora } = args;
  const t0 = agora.getTime();
  const { inicio, fim } = args.periodo ?? limitesDoMes(agora);
  const noPeriodo = (v: number | null): v is number => v !== null && v >= inicio && v < fim;

  const doPeriodo = tarefas.filter((t) => noPeriodo(t.vencimento));
  const decididas = doPeriodo.filter((t) => t.concluida || prazoFinal(t.vencimento as number) < t0);
  const noPrazo = decididas.filter(
    (t) => t.concluida && (t.concluidaEm === null || t.concluidaEm <= prazoFinal(t.vencimento as number))
  ).length;

  const vencidasAbertas = tarefas
    .filter((t) => !t.concluida && t.vencimento !== null && prazoFinal(t.vencimento) < t0)
    .sort((a, b) => (a.vencimento as number) - (b.vencimento as number) || a.nome.localeCompare(b.nome, "pt-BR"));
  const semVencimento = tarefas
    .filter((t) => !t.concluida && t.vencimento === null)
    .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
  const adiadas = doPeriodo.filter((t) => t.adiada).length;
  const paraHoje = tarefasParaHoje(tarefas, agora);

  return {
    decididas: decididas.length,
    noPrazo,
    pctNoPrazo: pct(noPrazo, decididas.length),
    vencidasAbertas,
    semVencimento,
    paraHoje,
    adiadas: { doPeriodo: doPeriodo.length, adiadas, pct: pct(adiadas, doPeriodo.length) },
  };
}

const ordemDe = (t: TarefaDoAssessor) => (t.prioridade ? ORDEM_DA_PRIORIDADE[t.prioridade] : 4);

/** As abertas que vencem no dia de hoje em Maceió (qualquer hora), da mais urgente para a menos. */
export function tarefasParaHoje(tarefas: readonly TarefaDoAssessor[], agora: Date): TarefaDoAssessor[] {
  const hoje = diaEmMaceio(agora.getTime());
  return tarefas
    .filter((t) => {
      if (t.concluida || t.vencimento === null) return false;
      const d = diaEmMaceio(t.vencimento);
      return d.a === hoje.a && d.m === hoje.m && d.d === hoje.d;
    })
    .sort((a, b) => ordemDe(a) - ordemDe(b) || a.nome.localeCompare(b.nome, "pt-BR"));
}

/** Quantos dias de calendário (em Maceió) se passaram do dia do vencimento até hoje. */
export function diasDeAtraso(vencimento: number, agora: Date): number {
  const v = diaEmMaceio(vencimento);
  const h = diaEmMaceio(agora.getTime());
  return Math.max(0, Math.round((Date.UTC(h.a, h.m, h.d) - Date.UTC(v.a, v.m, v.d)) / 86_400_000));
}

/** Faixa de uma meta percentual do Coins para um valor (a tabela vem de fora). */
export function faixaDaMeta(meta: Meta, valor: number): FaixaPontuacao | null {
  return (
    [...meta.faixas]
      .sort((a, b) => (b.valorMinimo ?? 0) - (a.valorMinimo ?? 0))
      .find((f) => valor >= (f.valorMinimo ?? 0)) ?? null
  );
}

const LIGACOES = new Set(["de", "da", "do", "das", "dos", "e"]);

function partesDoNome(nome: string): string[] {
  return semAcento(nome)
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((p) => p && !LIGACOES.has(p));
}

/**
 * Usuário do ClickUp de uma pessoa do Hub pelo nome, quando o ID não está
 * em Usuários: cada parte do nome do Hub abre uma parte do nome no ClickUp,
 * na mesma ordem ("Ana Souza" acha "Ana Paula Souza Lima"; "Rafa Lima"
 * acha "Rafaela Lima"). Mais de um candidato: nenhum.
 */
export function acharMembroPeloNome<T extends { nome: string }>(nome: string, membros: T[]): T | null {
  const procurado = partesDoNome(nome);
  if (procurado.length === 0) return null;
  const casa = (m: T) => {
    let i = 0;
    for (const parte of partesDoNome(m.nome)) if (i < procurado.length && parte.startsWith(procurado[i])) i++;
    return i === procurado.length;
  };
  const achados = membros.filter(casa);
  return achados.length === 1 ? achados[0] : null;
}

/**
 * O cliente de cada tarefa pela opção do campo Clientes: o nome do cliente
 * do Hub ligado a ela e, sem ele, o nome da opção no ClickUp.
 */
export function clienteDasTarefas(
  opcoes: readonly { id: string; nome: string }[],
  clientes: readonly { nome: string; clickupClienteOpcao: string | null }[]
): (t: Pick<TarefaDoAssessor, "clienteOpcao">) => string | null {
  const nome = new Map<string, string>();
  for (const o of opcoes) nome.set(o.id.toLowerCase(), o.nome);
  for (const c of clientes) if (c.clickupClienteOpcao) nome.set(c.clickupClienteOpcao.toLowerCase(), c.nome);
  return (t) => (t.clienteOpcao ? (nome.get(t.clienteOpcao.toLowerCase()) ?? null) : null);
}

/** As tarefas que vencem num dia de Maceió ("2026-12-10"): abertas primeiro, da mais urgente; concluídas por último. */
export function tarefasDoDia(tarefas: readonly TarefaDoAssessor[], dia: string): TarefaDoAssessor[] {
  const [a, m, d] = dia.split("-").map(Number);
  return tarefas
    .filter((t) => {
      if (t.vencimento === null) return false;
      const v = diaEmMaceio(t.vencimento);
      return v.a === a && v.m === m - 1 && v.d === d;
    })
    .sort((x, y) => Number(x.concluida) - Number(y.concluida) || ordemDe(x) - ordemDe(y) || x.nome.localeCompare(y.nome, "pt-BR"));
}
