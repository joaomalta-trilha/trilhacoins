import { describe, expect, it } from "vitest";
import {
  type MensagemDeAtendimento,
  contarProativo,
  horasUteisEntre,
  indicadoresPorCliente,
  rotuloDeDuracao,
  contarSla,
  contatosProativos,
  esperasDeResposta,
  inicioDaSemana,
  somarHorasUteis,
} from "./atendimento";

// Horário de Maceió (UTC−3) → instante. Dezembro de 2026: dia 7 é segunda.
const em = (dia: number, hora: number, min = 0) => Date.UTC(2026, 11, dia, hora + 3, min);
const H = 3_600_000;

const cli = (cliente: string, quando: number): MensagemDeAtendimento => ({ cliente, quando, quem: "cliente", assessorDoRemetente: null });
const tri = (cliente: string, quando: number, assessor: string | null = null): MensagemDeAtendimento => ({
  cliente,
  quando,
  quem: "trilha",
  assessorDoRemetente: assessor,
});
const bot = (cliente: string, quando: number): MensagemDeAtendimento => ({ cliente, quando, quem: "automacao", assessorDoRemetente: null });

describe("horas úteis (seg a sex, 8h às 19h)", () => {
  it("dentro do expediente soma direto", () => {
    expect(somarHorasUteis(em(8, 10), 2 * H)).toBe(em(8, 12));
  });
  it("passa do fim do dia para o dia seguinte", () => {
    expect(somarHorasUteis(em(8, 18, 30), 2 * H)).toBe(em(9, 9, 30));
  });
  it("de madrugada começa às 8h", () => {
    expect(somarHorasUteis(em(8, 3), 2 * H)).toBe(em(8, 10));
  });
  it("sexta à noite e fim de semana vão para segunda", () => {
    expect(somarHorasUteis(em(11, 18), 2 * H)).toBe(em(14, 9));
    expect(somarHorasUteis(em(12, 15), 2 * H)).toBe(em(14, 10));
  });
});

describe("SLA de resposta", () => {
  it("mensagens seguidas do cliente são uma espera só; automação não responde", () => {
    const esperas = esperasDeResposta([
      cli("a", em(8, 10)),
      cli("a", em(8, 10, 30)),
      bot("a", em(8, 10, 40)),
      tri("a", em(8, 11)),
      cli("a", em(8, 17)),
    ]);
    expect(esperas).toEqual([
      { cliente: "a", inicio: em(8, 10), prazo: em(8, 12), respondidaEm: em(8, 11) },
      { cliente: "a", inicio: em(8, 17), prazo: em(8, 19), respondidaEm: null },
    ]);
  });

  it("conta no prazo, fora do prazo e quem ainda está esperando", () => {
    const mensagens = [
      cli("a", em(8, 10)),
      tri("a", em(8, 11)), // no prazo
      cli("b", em(8, 10)),
      tri("b", em(8, 15)), // fora
      cli("c", em(9, 9)), // aberta e vencida às 11h: fora
      cli("d", em(10, 14)), // aberta, prazo 16h: esperando
    ];
    expect(contarSla(mensagens, { inicio: em(1, 0), fim: em(31, 0) }, new Date(em(10, 15)))).toEqual({
      decididas: 3,
      noPrazo: 1,
      esperandoAgora: 1,
    });
  });
});

describe("contato proativo", () => {
  const assessorDe = new Map([
    ["a", "ass-1"],
    ["b", "ass-2"],
  ]);

  it("só do assessor do cliente, com o cliente em silêncio há 2h, um por dia", () => {
    const contatos = contatosProativos(
      [
        tri("a", em(8, 9), "ass-1"), // proativo
        tri("a", em(8, 15), "ass-1"), // mesmo dia: não soma
        cli("a", em(9, 10)),
        tri("a", em(9, 11), "ass-1"), // resposta (cliente falou há 1h): não é proativo
        tri("a", em(10, 9), "ass-2"), // outro assessor: não conta
        tri("a", em(10, 10)), // alguém da Trilha que não é assessor: não conta
        bot("a", em(10, 11)),
        tri("a", em(11, 13), "ass-1"), // proativo
      ],
      assessorDe
    );
    expect(contatos).toEqual([
      { cliente: "a", quando: em(8, 9) },
      { cliente: "a", quando: em(11, 13) },
    ]);
  });

  it("semanas na meta: só depois do grupo ligado; a semana em curso entra se já bateu", () => {
    const mensagens = [
      // semana de 7/12: 3 contatos
      tri("a", em(7, 9), "ass-1"),
      tri("a", em(9, 9), "ass-1"),
      tri("a", em(11, 9), "ass-1"),
      // semana de 14/12 (em curso): 1 contato
      tri("a", em(14, 9), "ass-1"),
      // cliente b: semana de 7/12 com 1 contato
      tri("b", em(8, 9), "ass-2"),
    ];
    const conta = contarProativo({
      mensagens,
      assessorDoCliente: assessorDe,
      grupoDesde: new Map([
        ["a", em(7, 0)], // ligado na segunda 0h: a semana conta
        ["b", em(3, 12)], // ligado na quinta anterior: conta a partir de 7/12
      ]),
      periodo: { inicio: em(1, 0), fim: em(32, 0) },
      agora: new Date(em(15, 12)),
    });
    expect(conta).toEqual({ semanas: 2, naMeta: 1, contatos: 5 });
  });

  it("semana começa na segunda 0h de Maceió", () => {
    expect(inicioDaSemana(em(13, 23))).toBe(em(7, 0));
    expect(inicioDaSemana(em(14, 0))).toBe(em(14, 0));
  });
});

describe("visão geral do cliente", () => {
  it("horas úteis entre dois instantes", () => {
    expect(horasUteisEntre(em(8, 10), em(8, 11, 30))).toBe(1.5 * H);
    expect(horasUteisEntre(em(8, 18), em(9, 9))).toBe(2 * H);
    expect(horasUteisEntre(em(11, 18), em(14, 8, 30))).toBe(1.5 * H);
  });

  it("proativo na semana, SLA médio e quem está esperando", () => {
    const mapa = indicadoresPorCliente({
      mensagens: [
        tri("a", em(7, 9), "ass-1"),
        tri("a", em(9, 9), "ass-1"),
        cli("a", em(9, 10)),
        tri("a", em(9, 10, 30)), // 30 min
        cli("a", em(9, 14)),
        tri("a", em(9, 15, 30)), // 1h30
        cli("a", em(10, 14)), // esperando
      ],
      grupoDesde: new Map([["a", em(1, 0)]]),
      clientes: [
        { id: "a", assessorId: "ass-1" },
        { id: "b", assessorId: "ass-1" },
      ],
      periodo: { inicio: em(1, 0), fim: em(32, 0) },
      agora: new Date(em(10, 15)),
    });
    expect(mapa.get("a")).toEqual({
      temGrupo: true,
      proativoNaSemana: 2,
      sla: { decididas: 2, noPrazo: 2, mediaMs: 1 * H, esperandoDesde: em(10, 14) },
    });
    expect(mapa.get("b")?.temGrupo).toBe(false);
  });

  it("rótulo da duração", () => {
    expect(rotuloDeDuracao(45 * 60_000)).toBe("45 min");
    expect(rotuloDeDuracao(70 * 60_000)).toBe("1h10");
    expect(rotuloDeDuracao(3 * H)).toBe("3h");
  });
});
