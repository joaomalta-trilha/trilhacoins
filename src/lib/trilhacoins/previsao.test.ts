import { describe, expect, it } from "vitest";
import { calcularPainelAssessor } from "./painel";
import { lerAcordoDePromocao, previsaoDePromocao } from "./previsao";

describe("lerAcordoDePromocao", () => {
  it("lê de, para e a data do valor gravado no log", () => {
    expect(
      lerAcordoDePromocao({ de: "Júnior III", para: "Pleno I", a_partir_de: "2027-02-09", regra: "texto livre" })
    ).toEqual({ de: "Júnior III", para: "Pleno I", aPartirDe: "2027-02-09" });
  });

  it("recusa valor sem a forma de um acordo", () => {
    expect(lerAcordoDePromocao(null)).toBeNull();
    expect(lerAcordoDePromocao("Pleno I")).toBeNull();
    expect(lerAcordoDePromocao([])).toBeNull();
    expect(lerAcordoDePromocao({ de: "Júnior III", para: "Pleno I" })).toBeNull();
    expect(lerAcordoDePromocao({ de: "", para: "Pleno I", a_partir_de: "2027-02-09" })).toBeNull();
    expect(lerAcordoDePromocao({ de: "Júnior III", para: "Pleno I", a_partir_de: "09/02/2027" })).toBeNull();
  });

  it("recusa data que não existe no calendário", () => {
    expect(lerAcordoDePromocao({ de: "Júnior III", para: "Pleno I", a_partir_de: "2027-02-30" })).toBeNull();
    expect(lerAcordoDePromocao({ de: "Júnior III", para: "Pleno I", a_partir_de: "2027-13-01" })).toBeNull();
  });
});

describe("previsaoDePromocao", () => {
  const acumulando = {
    nivelAtual: "Júnior III",
    proximoNivel: "Pleno I",
    faltaCoins: 6800,
    checkpointProvavel: "2027-06",
    mesesAtePromocao: 6,
  };

  it("sem acordo, é a data provável do §6 com os meses a 100% da base", () => {
    expect(previsaoDePromocao(acumulando)).toEqual({ tipo: "projecao", mes: "2027-06", meses: 6 });
  });

  it("é a mesma data do painel do assessor", () => {
    const painel = calcularPainelAssessor({
      saldoInicial: 0,
      nivelAtual: "Sênior I",
      apuracoesFechadas: [],
      promocoesEfetivadas: [],
      recorrenteJaLancadoNoMesCorrente: 0,
      hoje: new Date(2026, 11, 4),
    });
    // falta 12.200; dezembro ainda rende 1.300; ceil(10.900 / 1.300) = 9 → setembro de 2027
    expect(previsaoDePromocao(painel)).toEqual({ tipo: "projecao", mes: "2027-09", meses: 10 });
  });

  it("acordo para a mesma transição vale quando vem antes da projeção", () => {
    const acordo = { de: "Júnior III", para: "Pleno I", aPartirDe: "2027-02-09" };
    expect(previsaoDePromocao({ ...acumulando, acordo })).toEqual({
      tipo: "acordo",
      mes: "2027-02",
      data: "2027-02-09",
    });
  });

  it("acordo no mesmo mês da projeção também vale", () => {
    const acordo = { de: "Júnior III", para: "Pleno I", aPartirDe: "2027-06-20" };
    expect(previsaoDePromocao({ ...acumulando, acordo })).toMatchObject({ tipo: "acordo", mes: "2027-06" });
  });

  it("acordo depois da projeção não muda nada: os coins chegam antes", () => {
    const acordo = { de: "Júnior III", para: "Pleno I", aPartirDe: "2027-08-01" };
    expect(previsaoDePromocao({ ...acumulando, acordo })).toEqual({ tipo: "projecao", mes: "2027-06", meses: 6 });
  });

  it("acordo de outra transição é ignorado (ex.: já promovido)", () => {
    const acordo = { de: "Júnior III", para: "Pleno I", aPartirDe: "2027-02-09" };
    expect(
      previsaoDePromocao({ ...acumulando, nivelAtual: "Pleno I", proximoNivel: "Pleno II", acordo })
    ).toMatchObject({ tipo: "projecao" });
  });

  it("acentos gravados em outra forma Unicode ainda casam com o nível", () => {
    const acordo = { de: "Júnior III", para: "Pleno I", aPartirDe: "2027-02-09" };
    expect(previsaoDePromocao({ ...acumulando, acordo })).toMatchObject({ tipo: "acordo" });
  });

  it("saldo que já cobre a meta fica com a situação do checkpoint", () => {
    expect(
      previsaoDePromocao({ ...acumulando, faltaCoins: 0, checkpointProvavel: null, mesesAtePromocao: null })
    ).toEqual({ tipo: "saldo-ok" });
  });

  it("no nível máximo não há previsão", () => {
    expect(
      previsaoDePromocao({
        nivelAtual: "Partner",
        proximoNivel: null,
        faltaCoins: 0,
        checkpointProvavel: null,
        mesesAtePromocao: null,
      })
    ).toEqual({ tipo: "nivel-maximo" });
  });
});
