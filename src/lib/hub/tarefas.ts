import type { FaixaPontuacao, Meta } from "@/lib/trilhacoins";
import { semAcento } from "./texto";

// Tarefas do assessor no ClickUp, para o Início: atrasadas, adiadas e sem
// vencimento. A regra vive aqui, testada; a leitura do ClickUp fica em
// src/lib/data/clickup.ts e os avisos de mudança de prazo, no banco
// (migration 0014).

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
}

function ms(v: string | null | undefined): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

export function enxugarTarefaDoAssessor(t: TarefaClickUpCrua): TarefaDoAssessor {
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
  };
}

/**
 * Listas que não contam como tarefa do assessor: reuniões (têm cartão
 * próprio), check-ins, OKRs e a produção de outros times (design,
 * audiovisual, landing page), cujo prazo depende de outra pessoa. Pelo
 * nome da lista, para não guardar ID do ClickUp no código.
 */
const LISTAS_FORA = ["reuni", "check-in", "checkin", "okr", "designer", "audio-visual", "audiovisual", "landing page"];

export function contaComoTarefa(lista: string): boolean {
  const nome = semAcento(lista).toLowerCase();
  return !LISTAS_FORA.some((parte) => nome.includes(parte));
}

// Maceió fica em UTC−3 o ano todo (sem horário de verão).
const FUSO = 3 * 3_600_000;

function diaLocal(instante: number): { a: number; m: number; d: number } {
  const local = new Date(instante - FUSO);
  return { a: local.getUTCFullYear(), m: local.getUTCMonth(), d: local.getUTCDate() };
}

/** Fim do dia do vencimento em Maceió: prazo vale até 23h59 daquele dia. */
export function prazoFinal(vencimento: number): number {
  const { a, m, d } = diaLocal(vencimento);
  return Date.UTC(a, m, d + 1) + FUSO - 1;
}

/** Começo do mês (em Maceió) que contém o instante, e o do mês seguinte. */
export function limitesDoMes(agora: Date): { inicio: number; fim: number } {
  const { a, m } = diaLocal(agora.getTime());
  return { inicio: Date.UTC(a, m, 1) + FUSO, fim: Date.UTC(a, m + 1, 1) + FUSO };
}

/** Prazo empurrado: de quando para quando, e em que momento. */
export interface Adiamento {
  tarefaId: string;
  antes: number;
  depois: number;
  quando: number;
}

/** Mudança de status avisada pelo ClickUp; `concluiu` quando foi para concluída. */
export interface MudancaDeStatus {
  tarefaId: string;
  quando: number;
  concluiu: boolean;
}

export interface EventosDeTarefas {
  /** quando chegou o primeiro aviso do ClickUp (null: ainda nenhum) */
  desde: number | null;
  adiamentos: Adiamento[];
  status: MudancaDeStatus[];
}

export interface MetricasDeTarefas {
  /** tarefas do mês já decididas: o prazo passou ou foram concluídas */
  doMes: number;
  atrasadas: number;
  pctAtrasadas: number | null;
  /** o outro lado: entregas no prazo, a meta 3.4 do Coins */
  pctNoPrazo: number | null;
  /** abertas com o prazo vencido, de qualquer mês: o que pede ação agora */
  vencidasAbertas: TarefaDoAssessor[];
  /** abertas sem data */
  semVencimento: TarefaDoAssessor[];
  /** null: o aviso de mudança de prazo do ClickUp ainda não foi ligado */
  adiadas: { doMes: number; adiadas: number; pct: number | null; desde: number | null } | null;
}

// Tarefa recorrente: ao concluir, o próprio ClickUp empurra o prazo para a
// próxima vez. Isso não é adiamento.
const JANELA_RECORRENCIA = 10 * 60_000;

const pct = (parte: number, todo: number) => (todo ? Math.round((parte / todo) * 100) : null);

/**
 * As três contas do Início sobre as tarefas do assessor (já filtradas pelas
 * listas que contam).
 *
 * Atrasada: com vencimento neste mês, concluída depois do fim do dia do
 * prazo ou ainda aberta com o prazo vencido. A que vence hoje e segue
 * aberta ainda não entra na conta. Adiada: o prazo deste mês foi empurrado
 * para frente com a tarefa aberta; ela segue contando no mês do prazo
 * original, mesmo que agora vença depois.
 */
export function medirTarefas(args: {
  tarefas: TarefaDoAssessor[];
  agora: Date;
  eventos: EventosDeTarefas | null;
}): MetricasDeTarefas {
  const { tarefas, agora, eventos } = args;
  const t0 = agora.getTime();
  const { inicio, fim } = limitesDoMes(agora);
  const noMes = (v: number | null): v is number => v !== null && v >= inicio && v < fim;

  const decididas = tarefas.filter(
    (t) => noMes(t.vencimento) && (t.concluida || prazoFinal(t.vencimento as number) < t0)
  );
  const atrasadas = decididas.filter((t) => {
    const limite = prazoFinal(t.vencimento as number);
    return t.concluida ? t.concluidaEm !== null && t.concluidaEm > limite : limite < t0;
  }).length;

  const vencidasAbertas = tarefas
    .filter((t) => !t.concluida && t.vencimento !== null && prazoFinal(t.vencimento) < t0)
    .sort((a, b) => (a.vencimento as number) - (b.vencimento as number) || a.nome.localeCompare(b.nome, "pt-BR"));
  const semVencimento = tarefas
    .filter((t) => !t.concluida && t.vencimento === null)
    .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));

  let adiadas: MetricasDeTarefas["adiadas"] = null;
  if (eventos) {
    const concluiuPerto = (a: Adiamento) =>
      eventos.status.some(
        (s) => s.tarefaId === a.tarefaId && s.concluiu && Math.abs(s.quando - a.quando) <= JANELA_RECORRENCIA
      );
    const conhecidas = new Set(tarefas.map((t) => t.id));
    const adiadasIds = new Set(
      eventos.adiamentos
        .filter((a) => conhecidas.has(a.tarefaId) && a.depois > a.antes && noMes(a.antes) && !concluiuPerto(a))
        .map((a) => a.tarefaId)
    );
    const doMes = new Set([...tarefas.filter((t) => noMes(t.vencimento)).map((t) => t.id), ...adiadasIds]);
    adiadas = { doMes: doMes.size, adiadas: adiadasIds.size, pct: pct(adiadasIds.size, doMes.size), desde: eventos.desde };
  }

  return {
    doMes: decididas.length,
    atrasadas,
    pctAtrasadas: pct(atrasadas, decididas.length),
    pctNoPrazo: pct(decididas.length - atrasadas, decididas.length),
    vencidasAbertas,
    semVencimento,
    adiadas,
  };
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
