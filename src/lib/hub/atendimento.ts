import { FUSO_MACEIO } from "./periodo";

// Atendimento no WhatsApp (fase 4, etapa 3): SLA de resposta e contato
// proativo, a partir das mensagens dos grupos ligados a clientes (migration
// 0015). Regras decididas pela diretoria em 09/12/2026:
//
// - SLA: o cliente falou no grupo e alguém da Trilha (qualquer pessoa)
//   respondeu em até 2 horas úteis. Horário útil: segunda a sexta, 8h às
//   19h de Maceió. Mensagens seguidas do cliente contam como uma espera só,
//   a partir da primeira. Espera ainda aberta dentro do prazo não entra na
//   conta; aberta com o prazo vencido conta como fora do prazo.
// - Contato proativo: mensagem do assessor do cliente no grupo quando o
//   cliente não tinha falado nas 2 horas (corridas) anteriores; no máximo um
//   por dia por cliente. Meta: 3 por semana (segunda a domingo) em cada
//   cliente. A semana conta a partir da primeira semana inteira com o grupo
//   ligado; a semana em curso só entra quando já bateu a meta.
// - Mensagem de automação (enviada pela API) não conta em nada.

const HORA = 3_600_000;
const DIA = 24 * HORA;
export const INICIO_DO_EXPEDIENTE = 8;
export const FIM_DO_EXPEDIENTE = 19;
export const PRAZO_DO_SLA = 2 * HORA;
export const SILENCIO_PARA_PROATIVO = 2 * HORA;
export const META_PROATIVO_POR_SEMANA = 3;

export interface MensagemDeAtendimento {
  cliente: string;
  quando: number;
  quem: "cliente" | "trilha" | "automacao";
  /** assessor (cadastro) da pessoa da Trilha que mandou, quando ela é assessor */
  assessorDoRemetente: string | null;
}

/** Hora local de Maceió (UTC−3, sem horário de verão) como um "relógio" em UTC. */
const local = (t: number) => new Date(t - FUSO_MACEIO);
const deLocal = (a: number, m: number, d: number, h: number) => Date.UTC(a, m, d, h) + FUSO_MACEIO;

function ehDiaUtil(t: number): boolean {
  const dia = local(t).getUTCDay();
  return dia >= 1 && dia <= 5;
}

/** Começo do próximo expediente a partir de t (o próprio t, se já está dentro de um). */
function proximoExpediente(t: number): number {
  let d = local(t);
  for (let i = 0; i < 10; i++) {
    const inicio = deLocal(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), INICIO_DO_EXPEDIENTE);
    const fim = deLocal(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), FIM_DO_EXPEDIENTE);
    if (ehDiaUtil(inicio) && t < fim) return Math.max(t, inicio);
    d = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1));
  }
  return t;
}

/** O instante em que se completam `duracao` ms de expediente a partir de `inicio`. */
export function somarHorasUteis(inicio: number, duracao: number): number {
  let t = proximoExpediente(inicio);
  let falta = duracao;
  for (let i = 0; i < 20; i++) {
    const d = local(t);
    const fim = deLocal(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), FIM_DO_EXPEDIENTE);
    if (fim - t >= falta) return t + falta;
    falta -= fim - t;
    t = proximoExpediente(fim);
  }
  return t + falta;
}

export interface Espera {
  cliente: string;
  /** primeira mensagem do cliente sem resposta */
  inicio: number;
  prazo: number;
  respondidaEm: number | null;
}

const porCliente = (mensagens: readonly MensagemDeAtendimento[]) => {
  const mapa = new Map<string, MensagemDeAtendimento[]>();
  for (const m of mensagens) mapa.set(m.cliente, [...(mapa.get(m.cliente) ?? []), m]);
  for (const lista of mapa.values()) lista.sort((a, b) => a.quando - b.quando);
  return mapa;
};

/** As esperas do cliente: da primeira mensagem dele até a primeira resposta de alguém da Trilha. */
export function esperasDeResposta(mensagens: readonly MensagemDeAtendimento[]): Espera[] {
  const esperas: Espera[] = [];
  for (const [cliente, lista] of porCliente(mensagens)) {
    let inicio: number | null = null;
    for (const m of lista) {
      if (m.quem === "cliente" && inicio === null) inicio = m.quando;
      else if (m.quem === "trilha" && inicio !== null) {
        esperas.push({ cliente, inicio, prazo: somarHorasUteis(inicio, PRAZO_DO_SLA), respondidaEm: m.quando });
        inicio = null;
      }
    }
    if (inicio !== null) esperas.push({ cliente, inicio, prazo: somarHorasUteis(inicio, PRAZO_DO_SLA), respondidaEm: null });
  }
  return esperas;
}

export interface ContaDoSla {
  /** esperas decididas: respondidas, ou abertas com o prazo vencido */
  decididas: number;
  noPrazo: number;
  /** clientes esperando resposta agora, ainda dentro do prazo */
  esperandoAgora: number;
}

/** SLA das esperas que começaram no período. */
export function contarSla(
  mensagens: readonly MensagemDeAtendimento[],
  periodo: { inicio: number; fim: number },
  agora: Date
): ContaDoSla {
  const t0 = agora.getTime();
  let decididas = 0;
  let noPrazo = 0;
  let esperandoAgora = 0;
  for (const e of esperasDeResposta(mensagens)) {
    if (e.respondidaEm === null && e.prazo >= t0) {
      esperandoAgora++;
      continue;
    }
    if (e.inicio < periodo.inicio || e.inicio >= periodo.fim) continue;
    decididas++;
    if (e.respondidaEm !== null && e.respondidaEm <= e.prazo) noPrazo++;
  }
  return { decididas, noPrazo, esperandoAgora };
}

/** Segunda-feira 0h (Maceió) da semana do instante. */
export function inicioDaSemana(t: number): number {
  const d = local(t);
  const recuo = (d.getUTCDay() + 6) % 7;
  return deLocal(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - recuo, 0);
}

const diaDe = (t: number) => {
  const d = local(t);
  return `${d.getUTCFullYear()}-${d.getUTCMonth()}-${d.getUTCDate()}`;
};

/** Os contatos proativos do assessor (no máximo um por dia por cliente), pelo instante. */
export function contatosProativos(
  mensagens: readonly MensagemDeAtendimento[],
  assessorDoCliente: ReadonlyMap<string, string | null>
): { cliente: string; quando: number }[] {
  const contatos: { cliente: string; quando: number }[] = [];
  for (const [cliente, lista] of porCliente(mensagens)) {
    const assessor = assessorDoCliente.get(cliente);
    if (!assessor) continue;
    let ultimaDoCliente = -Infinity;
    const dias = new Set<string>();
    for (const m of lista) {
      if (m.quem === "cliente") {
        ultimaDoCliente = m.quando;
        continue;
      }
      if (m.quem !== "trilha" || m.assessorDoRemetente !== assessor) continue;
      if (m.quando - ultimaDoCliente < SILENCIO_PARA_PROATIVO) continue;
      const dia = diaDe(m.quando);
      if (dias.has(dia)) continue;
      dias.add(dia);
      contatos.push({ cliente, quando: m.quando });
    }
  }
  return contatos;
}

export interface ContaDoProativo {
  /** semanas de cliente que contam: já acabaram, ou já bateram a meta */
  semanas: number;
  naMeta: number;
  contatos: number;
}

/**
 * Semanas de cliente na meta de contato proativo, das semanas que começam
 * (segunda-feira) dentro do período. `grupoDesde` diz desde quando cada
 * cliente tem grupo ligado: só entram as semanas que começam depois disso.
 */
export function contarProativo(args: {
  mensagens: readonly MensagemDeAtendimento[];
  assessorDoCliente: ReadonlyMap<string, string | null>;
  grupoDesde: ReadonlyMap<string, number>;
  periodo: { inicio: number; fim: number };
  agora: Date;
}): ContaDoProativo {
  const t0 = args.agora.getTime();
  const porSemana = new Map<string, number>();
  let contatos = 0;
  for (const c of contatosProativos(args.mensagens, args.assessorDoCliente)) {
    const chave = `${c.cliente}|${inicioDaSemana(c.quando)}`;
    porSemana.set(chave, (porSemana.get(chave) ?? 0) + 1);
    if (c.quando >= args.periodo.inicio && c.quando < args.periodo.fim) contatos++;
  }
  let semanas = 0;
  let naMeta = 0;
  for (const [cliente, desde] of args.grupoDesde) {
    if (!args.assessorDoCliente.get(cliente)) continue;
    // primeira segunda-feira em que o grupo já estava ligado
    const primeira = inicioDaSemana(desde) === desde ? desde : inicioDaSemana(desde) + 7 * DIA;
    for (let s = inicioDaSemana(args.periodo.inicio); s < args.periodo.fim && s <= t0; s += 7 * DIA) {
      if (s < args.periodo.inicio || s < primeira) continue;
      const n = porSemana.get(`${cliente}|${s}`) ?? 0;
      const acabou = s + 7 * DIA <= t0;
      if (n >= META_PROATIVO_POR_SEMANA) {
        semanas++;
        naMeta++;
      } else if (acabou) semanas++;
    }
  }
  return { semanas, naMeta, contatos };
}

export interface ResumoDoAtendimento {
  sla: ContaDoSla;
  proativo: ContaDoProativo;
  /** clientes da conta com grupo ligado */
  clientesComGrupo: number;
}

/** O intervalo de mensagens que as contas do período precisam ler. */
export function janelaDoAtendimento(periodo: { inicio: number; fim: number }, agora: Date): { desde: number; ate: number } {
  return { desde: periodo.inicio - DIA, ate: Math.min(agora.getTime() + HORA, periodo.fim + 8 * DIA) };
}

/** SLA e contato proativo dos clientes dados (os de um assessor, ou de um squad). */
export function resumirAtendimento(args: {
  mensagens: readonly MensagemDeAtendimento[];
  grupoDesde: ReadonlyMap<string, number>;
  clientes: readonly { id: string; assessorId: string | null }[];
  periodo: { inicio: number; fim: number };
  agora: Date;
}): ResumoDoAtendimento {
  const ids = new Set(args.clientes.map((c) => c.id));
  const mensagens = args.mensagens.filter((m) => ids.has(m.cliente));
  const grupoDesde = new Map([...args.grupoDesde].filter(([id]) => ids.has(id)));
  const assessorDoCliente = new Map(args.clientes.map((c) => [c.id, c.assessorId]));
  return {
    sla: contarSla(mensagens, args.periodo, args.agora),
    proativo: contarProativo({ mensagens, assessorDoCliente, grupoDesde, periodo: args.periodo, agora: args.agora }),
    clientesComGrupo: grupoDesde.size,
  };
}

/** Quanto de expediente (seg a sex, 8h às 19h) há entre dois instantes. */
export function horasUteisEntre(de: number, ate: number): number {
  let total = 0;
  let t = proximoExpediente(de);
  for (let i = 0; i < 400 && t < ate; i++) {
    const d = local(t);
    const fim = deLocal(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), FIM_DO_EXPEDIENTE);
    total += Math.min(fim, ate) - t;
    t = proximoExpediente(fim);
  }
  return total;
}

export interface IndicadoresDoCliente {
  temGrupo: boolean;
  /** contatos proativos do assessor na semana de hoje */
  proativoNaSemana: number;
  sla: {
    decididas: number;
    noPrazo: number;
    /** tempo médio de resposta, em ms de expediente, das esperas respondidas */
    mediaMs: number | null;
    /** a espera aberta agora, quando o cliente está sem resposta */
    esperandoDesde: number | null;
  };
}

/**
 * Os indicadores de atendimento de cada cliente para a visão geral da
 * carteira: contato proativo na semana de hoje e o SLA das esperas que
 * começaram no período (o mês da tela).
 */
export function indicadoresPorCliente(args: {
  mensagens: readonly MensagemDeAtendimento[];
  grupoDesde: ReadonlyMap<string, number>;
  clientes: readonly { id: string; assessorId: string | null }[];
  periodo: { inicio: number; fim: number };
  agora: Date;
}): Map<string, IndicadoresDoCliente> {
  const t0 = args.agora.getTime();
  const semana = inicioDaSemana(t0);
  const assessorDoCliente = new Map(args.clientes.map((c) => [c.id, c.assessorId]));
  const proativos = contatosProativos(args.mensagens, assessorDoCliente);
  const esperas = esperasDeResposta(args.mensagens);
  const resultado = new Map<string, IndicadoresDoCliente>();
  for (const c of args.clientes) {
    const doCliente = esperas.filter((e) => e.cliente === c.id);
    const doPeriodo = doCliente.filter((e) => e.inicio >= args.periodo.inicio && e.inicio < args.periodo.fim);
    const decididas = doPeriodo.filter((e) => e.respondidaEm !== null || e.prazo < t0);
    const respondidas = doPeriodo.filter((e): e is Espera & { respondidaEm: number } => e.respondidaEm !== null);
    const aberta = doCliente.find((e) => e.respondidaEm === null);
    resultado.set(c.id, {
      temGrupo: args.grupoDesde.has(c.id),
      proativoNaSemana: proativos.filter((p) => p.cliente === c.id && p.quando >= semana).length,
      sla: {
        decididas: decididas.length,
        noPrazo: decididas.filter((e) => e.respondidaEm !== null && e.respondidaEm <= e.prazo).length,
        mediaMs: respondidas.length
          ? Math.round(respondidas.reduce((s, e) => s + horasUteisEntre(e.inicio, e.respondidaEm), 0) / respondidas.length)
          : null,
        esperandoDesde: aberta ? aberta.inicio : null,
      },
    });
  }
  return resultado;
}

/** "45 min", "1h10", "12h" de uma duração em ms. */
export function rotuloDeDuracao(ms: number): string {
  const min = Math.max(1, Math.round(ms / 60_000));
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const resto = min % 60;
  return resto ? `${h}h${String(resto).padStart(2, "0")}` : `${h}h`;
}
