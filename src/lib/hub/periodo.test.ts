import { describe, expect, it } from "vitest";
import { lerChavePeriodo, limitesDoMes, montarPeriodo } from "./periodo";

// Horário de Maceió → instante UTC.
const em = (a: number, mes: number, dia: number, hora = 12) => Date.UTC(a, mes, dia, hora + 3, 0, 0);
const meiaNoite = (a: number, mes: number, dia = 1) => Date.UTC(a, mes, dia, 3, 0, 0);
const AGORA = new Date(em(2026, 11, 3, 15)); // quinta, 03/12/2026, 15h em Maceió

describe("limitesDoMes", () => {
  it("o mês vira à meia-noite de Maceió, não à de Londres", () => {
    expect(limitesDoMes(new Date(em(2026, 11, 1, 1))).inicio).toBe(meiaNoite(2026, 11));
    expect(limitesDoMes(new Date(em(2026, 10, 30, 23))).inicio).toBe(meiaNoite(2026, 10));
    expect(limitesDoMes(new Date(em(2026, 11, 10))).fim).toBe(meiaNoite(2027, 0));
  });
});

describe("lerChavePeriodo", () => {
  it("aceita só as pré-seleções; o resto vira o mês atual", () => {
    expect(lerChavePeriodo("trimestre")).toBe("trimestre");
    expect(lerChavePeriodo(["ano", "mes"])).toBe("ano");
    expect(lerChavePeriodo(undefined)).toBe("mes");
    expect(lerChavePeriodo("semestre")).toBe("mes");
  });
});

describe("montarPeriodo", () => {
  it("mês atual e mês anterior", () => {
    expect(montarPeriodo("mes", AGORA)).toMatchObject({
      inicio: meiaNoite(2026, 11),
      fim: meiaNoite(2027, 0),
      nome: "dezembro",
      noPeriodo: "no mês",
      intervalo: "dezembro de 2026",
      mensal: true,
    });
    expect(montarPeriodo("mes-anterior", AGORA)).toMatchObject({
      inicio: meiaNoite(2026, 10),
      fim: meiaNoite(2026, 11),
      nome: "novembro",
      intervalo: "novembro de 2026",
    });
  });

  it("em janeiro, o mês anterior é dezembro do ano passado", () => {
    expect(montarPeriodo("mes-anterior", new Date(em(2027, 0, 5)))).toMatchObject({
      inicio: meiaNoite(2026, 11),
      fim: meiaNoite(2027, 0),
      intervalo: "dezembro de 2026",
    });
  });

  it("trimestre e ano do calendário", () => {
    expect(montarPeriodo("trimestre", AGORA)).toMatchObject({
      inicio: meiaNoite(2026, 9),
      fim: meiaNoite(2027, 0),
      nome: "4º trimestre",
      noPeriodo: "no trimestre",
      intervalo: "outubro a dezembro de 2026",
      mensal: false,
    });
    expect(montarPeriodo("trimestre", new Date(em(2027, 1, 14))).nome).toBe("1º trimestre");
    expect(montarPeriodo("ano", AGORA)).toMatchObject({
      inicio: meiaNoite(2026, 0),
      fim: meiaNoite(2027, 0),
      nome: "2026",
      intervalo: "janeiro a dezembro de 2026",
    });
  });
});
