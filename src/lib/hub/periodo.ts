// Período dos indicadores do Início do assessor (mês anterior, mês atual,
// trimestre e ano) e a conta de calendário em Maceió que as tarefas também
// usam. Maceió fica em UTC−3 o ano todo (sem horário de verão), então a
// conta é um deslocamento fixo.

export const FUSO_MACEIO = 3 * 3_600_000;

/** Ano, mês (0 a 11) e dia do instante no calendário de Maceió. */
export function diaEmMaceio(instante: number): { a: number; m: number; d: number } {
  const local = new Date(instante - FUSO_MACEIO);
  return { a: local.getUTCFullYear(), m: local.getUTCMonth(), d: local.getUTCDate() };
}

/** Meia-noite de Maceió do dia 1º do mês (o mês pode passar de 11 ou ficar negativo). */
const comecoDoMes = (a: number, m: number) => Date.UTC(a, m, 1) + FUSO_MACEIO;

/** Começo do mês (em Maceió) que contém o instante, e o do mês seguinte. */
export function limitesDoMes(agora: Date): { inicio: number; fim: number } {
  const { a, m } = diaEmMaceio(agora.getTime());
  return { inicio: comecoDoMes(a, m), fim: comecoDoMes(a, m + 1) };
}

export type ChavePeriodo = "mes-anterior" | "mes" | "trimestre" | "ano";

/** As pré-seleções do filtro, na ordem em que aparecem. */
export const OPCOES_DE_PERIODO: readonly { chave: ChavePeriodo; rotulo: string }[] = [
  { chave: "mes-anterior", rotulo: "Mês anterior" },
  { chave: "mes", rotulo: "Mês atual" },
  { chave: "trimestre", rotulo: "Trimestre" },
  { chave: "ano", rotulo: "Ano" },
];

export interface Periodo {
  chave: ChavePeriodo;
  /** meia-noite de Maceió do primeiro dia (ms) */
  inicio: number;
  /** meia-noite do primeiro dia depois do período (ms) */
  fim: number;
  /** no título dos cartões: "dezembro", "4º trimestre", "2026" */
  nome: string;
  /** depois dos números: "no mês", "no trimestre", "no ano" */
  noPeriodo: string;
  /** ao lado do filtro: "dezembro de 2026", "outubro a dezembro de 2026" */
  intervalo: string;
  /** um mês só: as metas mensais do Coins (como a 3.4) valem para o número */
  mensal: boolean;
}

/** O período pedido no endereço (?periodo=trimestre); sem pedido, ou inválido, vale o mês atual. */
export function lerChavePeriodo(pedido: string | string[] | undefined): ChavePeriodo {
  const valor = Array.isArray(pedido) ? pedido[0] : pedido;
  return OPCOES_DE_PERIODO.find((o) => o.chave === valor)?.chave ?? "mes";
}

const NOME_DO_MES = new Intl.DateTimeFormat("pt-BR", { month: "long", timeZone: "UTC" });
const nomeDoMes = (a: number, m: number) => NOME_DO_MES.format(new Date(Date.UTC(a, m, 15)));

/**
 * O período no calendário: trimestre e ano são os do calendário que contém
 * hoje (o 4º trimestre vai de outubro a dezembro), não os últimos 3 ou 12
 * meses.
 */
export function montarPeriodo(chave: ChavePeriodo, agora: Date): Periodo {
  const { a, m } = diaEmMaceio(agora.getTime());
  if (chave === "ano") {
    return {
      chave,
      inicio: comecoDoMes(a, 0),
      fim: comecoDoMes(a + 1, 0),
      nome: String(a),
      noPeriodo: "no ano",
      intervalo: `janeiro a dezembro de ${a}`,
      mensal: false,
    };
  }
  if (chave === "trimestre") {
    const primeiro = m - (m % 3);
    return {
      chave,
      inicio: comecoDoMes(a, primeiro),
      fim: comecoDoMes(a, primeiro + 3),
      nome: `${primeiro / 3 + 1}º trimestre`,
      noPeriodo: "no trimestre",
      intervalo: `${nomeDoMes(a, primeiro)} a ${nomeDoMes(a, primeiro + 2)} de ${a}`,
      mensal: false,
    };
  }
  const inicio = comecoDoMes(a, chave === "mes-anterior" ? m - 1 : m);
  const mes = diaEmMaceio(inicio);
  return {
    chave,
    inicio,
    fim: comecoDoMes(mes.a, mes.m + 1),
    nome: nomeDoMes(mes.a, mes.m),
    noPeriodo: "no mês",
    intervalo: `${nomeDoMes(mes.a, mes.m)} de ${mes.a}`,
    mensal: true,
  };
}
