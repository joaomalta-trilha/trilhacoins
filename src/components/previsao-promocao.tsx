import type { PrevisaoDePromocao } from "@/lib/trilhacoins";
import { rotuloMes } from "./ui";

export type PrevisaoComData = Extract<PrevisaoDePromocao, { tipo: "projecao" | "acordo" }>;

export function temDataDePrevisao(previsao: PrevisaoDePromocao): previsao is PrevisaoComData {
  return previsao.tipo === "projecao" || previsao.tipo === "acordo";
}

/** "5 meses a 100% da base" ou "acordo contratual, a partir de 09/02". */
export function notaDaPrevisao(previsao: PrevisaoComData): string {
  if (previsao.tipo === "acordo") {
    const [, mes, dia] = previsao.data.split("-");
    return `acordo contratual, a partir de ${dia}/${mes}`;
  }
  return `${previsao.meses} ${previsao.meses === 1 ? "mês" : "meses"} a 100% da base`;
}

/** Célula da tabela da Equipe para quem ainda não tem saldo para a próxima promoção. */
export function PrevisaoPromocao({ previsao }: { previsao: PrevisaoComData }) {
  return (
    <div>
      <div style={{ fontWeight: 500 }}>{rotuloMes(previsao.mes)}</div>
      <div style={{ fontSize: 11, color: "var(--texto-suave)", marginTop: 3 }}>{notaDaPrevisao(previsao)}</div>
    </div>
  );
}
