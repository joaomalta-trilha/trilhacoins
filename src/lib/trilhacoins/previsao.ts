import { compararChaves } from "./mes";

/**
 * Acordo de promoção fora da régua: por exemplo, o combinado na
 * contratação de "vai para o nível X a partir da data Y, sem depender de
 * coins". Fica registrado no log do Coins (ação `acordo_promocao_contratual`),
 * com `de`, `para` e `a_partir_de` no valor novo.
 */
export interface AcordoDePromocao {
  /** nível de origem, como em `niveis.codigo` */
  de: string;
  /** nível de destino */
  para: string;
  /** dia em que a promoção passa a valer, "AAAA-MM-DD" */
  aPartirDe: string;
}

const DATA = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Lê o valor novo de uma linha do log. Devolve null se ele não tiver a forma de um acordo. */
export function lerAcordoDePromocao(valor: unknown): AcordoDePromocao | null {
  if (!valor || typeof valor !== "object" || Array.isArray(valor)) return null;
  const { de, para, a_partir_de: aPartirDe } = valor as Record<string, unknown>;
  if (typeof de !== "string" || typeof para !== "string" || typeof aPartirDe !== "string") return null;
  if (!de.trim() || !para.trim()) return null;

  const partes = DATA.exec(aPartirDe.trim());
  if (!partes) return null;
  const [ano, mes, dia] = partes.slice(1).map(Number);
  const dataReal = new Date(Date.UTC(ano, mes - 1, dia));
  if (
    dataReal.getUTCFullYear() !== ano ||
    dataReal.getUTCMonth() !== mes - 1 ||
    dataReal.getUTCDate() !== dia
  ) {
    return null;
  }

  return { de: de.trim(), para: para.trim(), aPartirDe: aPartirDe.trim() };
}

export type PrevisaoDePromocao =
  /** nível máximo: não há próxima promoção */
  | { tipo: "nivel-maximo" }
  /** o saldo já cobre a meta: vale a situação no checkpoint (apto ou com pendência) */
  | { tipo: "saldo-ok" }
  /** §6: checkpoint em que o saldo cobre a meta batendo 100% da base, e em quantos meses */
  | { tipo: "projecao"; mes: string; meses: number }
  /** acordo de promoção para esta mesma transição, quando chega antes da projeção */
  | { tipo: "acordo"; mes: string; data: string };

const mesmoNivel = (a: string, b: string) => a.normalize("NFC") === b.normalize("NFC");

/**
 * Previsão da próxima promoção na visão da gestão. É a data provável do §6
 * (a mesma do painel do assessor) ou, quando há acordo para a transição
 * atual e ele vem antes, a data do acordo.
 */
export function previsaoDePromocao(p: {
  nivelAtual: string;
  proximoNivel: string | null;
  faltaCoins: number;
  /** `checkpointProvavel` do painel: null quando o saldo já cobre ou no nível máximo */
  checkpointProvavel: string | null;
  mesesAtePromocao: number | null;
  acordo?: AcordoDePromocao | null;
}): PrevisaoDePromocao {
  if (p.proximoNivel === null) return { tipo: "nivel-maximo" };
  if (p.faltaCoins <= 0 || p.checkpointProvavel === null || p.mesesAtePromocao === null) {
    return { tipo: "saldo-ok" };
  }

  const projecao: PrevisaoDePromocao = {
    tipo: "projecao",
    mes: p.checkpointProvavel,
    meses: p.mesesAtePromocao,
  };

  const acordo = p.acordo;
  if (!acordo || !mesmoNivel(acordo.de, p.nivelAtual) || !mesmoNivel(acordo.para, p.proximoNivel)) {
    return projecao;
  }

  const mesDoAcordo = acordo.aPartirDe.slice(0, 7);
  return compararChaves(mesDoAcordo, p.checkpointProvavel) <= 0
    ? { tipo: "acordo", mes: mesDoAcordo, data: acordo.aPartirDe }
    : projecao;
}
