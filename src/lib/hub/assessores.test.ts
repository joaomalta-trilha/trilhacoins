import { describe, expect, it } from "vitest";
import {
  type LinhaDoAssessor,
  type ResumoDeTarefas,
  SEM_COORDENACAO,
  agruparPorSquad,
  resumirTarefas,
  somarGrupo,
  squadsDosAssessores,
} from "./assessores";
import { medirTarefas } from "./tarefas";

const cliente = (assessorId: string | null, coordenacaoId: string | null, squad: string | null = null) => ({
  assessorId,
  coordenacaoId,
  coordenacao: coordenacaoId === "c-lia" ? "Lia Souza" : coordenacaoId === "c-nina" ? "Nina Lima" : null,
  squad,
});

describe("squadsDosAssessores", () => {
  const clientes = [
    cliente("fulano", "c-lia", "Norte"),
    cliente("fulano", "c-lia", "Norte"),
    cliente("fulano", "c-nina", "Sul"),
    cliente("beltrano", "c-nina", "Sul"),
    cliente("beltrano", "c-nina", null),
    cliente("ciclano", "c-lia", null),
    cliente("ciclano", "c-nina", "Sul"),
    cliente("sem-coordenacao", null, "Norte"),
  ];
  const squads = squadsDosAssessores(clientes);

  it("o assessor fica no squad da maioria dos clientes dele", () => {
    expect(squads.get("fulano")).toEqual({ chave: "c-lia", rotulo: "Squad Norte", coordenacao: "Lia Souza" });
    expect(squads.get("beltrano")).toMatchObject({ chave: "c-nina", rotulo: "Squad Sul" });
  });

  it("no empate, vale o primeiro squad na ordem do nome", () => {
    expect(squads.get("ciclano")?.rotulo).toBe("Squad Norte");
  });

  it("assessor só com clientes sem coordenação fica sem squad", () => {
    expect(squads.has("sem-coordenacao")).toBe(false);
  });

  it("sem cliente ativo, vale a coordenadora do vínculo do Coins, com o rótulo do squad dela", () => {
    const comVinculo = squadsDosAssessores(
      clientes,
      new Map([
        ["novato", [{ id: "c-nina", nome: "Nina Lima" }]],
        ["outro", [{ id: "c-rui", nome: "Rui Rocha" }]],
        ["fulano", [{ id: "c-nina", nome: "Nina Lima" }]],
      ])
    );
    expect(comVinculo.get("novato")).toMatchObject({ chave: "c-nina", rotulo: "Squad Sul" });
    expect(comVinculo.get("outro")).toEqual({ chave: "c-rui", rotulo: "Squad Rui", coordenacao: "Rui Rocha" });
    // quem tem clientes continua no squad da maioria deles
    expect(comVinculo.get("fulano")?.rotulo).toBe("Squad Norte");
  });

  it("sem squad escrito nos clientes, o rótulo é o primeiro nome da coordenadora", () => {
    const s = squadsDosAssessores([cliente("fulano", "c-nina", null)]);
    expect(s.get("fulano")?.rotulo).toBe("Squad Nina");
  });
});

const linha = (id: string, nome: string, p: Partial<LinhaDoAssessor> = {}): LinhaDoAssessor => ({
  id,
  nome,
  nivel: "Pleno I",
  ativos: 4,
  pausados: 0,
  reunioes: { comReuniao: 2, clientes: 4, reunioes: 3 },
  oportunidades: 1,
  coins: null,
  ...p,
});

describe("agruparPorSquad", () => {
  it("squads em ordem de nome, sem coordenação por último, assessores em ordem de nome", () => {
    const norte = { chave: "c-lia", rotulo: "Squad Norte", coordenacao: "Lia Souza" };
    const leste = { chave: "c-nina", rotulo: "Squad Leste", coordenacao: "Nina Lima" };
    const grupos = agruparPorSquad(
      [linha("1", "Zeca"), linha("2", "Alba"), linha("3", "Ciro"), linha("4", "Bento")],
      new Map([
        ["1", norte],
        ["2", norte],
        ["4", leste],
      ])
    );
    expect(grupos.map((g) => g.squad.rotulo)).toEqual(["Squad Leste", "Squad Norte", SEM_COORDENACAO.rotulo]);
    expect(grupos[1].linhas.map((l) => l.nome)).toEqual(["Alba", "Zeca"]);
  });
});

describe("somarGrupo", () => {
  const tarefas = (p: Partial<ResumoDeTarefas>): ResumoDeTarefas => ({
    decididas: 0,
    noPrazo: 0,
    doPeriodo: 0,
    adiadas: 0,
    semVencimento: 0,
    vencidasAbertas: 0,
    ...p,
  });

  it("soma carteira, reuniões e oportunidades; a porcentagem sai das somas", () => {
    const linhas = [linha("1", "Alba"), linha("2", "Bento", { ativos: 6, reunioes: { comReuniao: 6, clientes: 6, reunioes: 7 } })];
    const t = somarGrupo(
      linhas,
      new Map([
        ["1", tarefas({ decididas: 10, noPrazo: 9, doPeriodo: 12, adiadas: 3, semVencimento: 1 })],
        ["2", tarefas({ decididas: 90, noPrazo: 90, doPeriodo: 100, adiadas: 10 })],
      ])
    );
    expect(t).toMatchObject({ assessores: 2, ativos: 10, oportunidades: 2 });
    expect(t.reunioes).toEqual({ comReuniao: 8, clientes: 10, reunioes: 10 });
    expect(t.tarefas).toMatchObject({ decididas: 100, noPrazo: 99, doPeriodo: 112, adiadas: 13, semVencimento: 1 });
  });

  it("quem não tem a conta de tarefas (sem usuário no ClickUp) fica fora da soma de tarefas", () => {
    const t = somarGrupo([linha("1", "Alba"), linha("2", "Bento")], new Map([["1", tarefas({ decididas: 5, noPrazo: 5 })], ["2", null]]));
    expect(t.tarefas).toMatchObject({ decididas: 5, noPrazo: 5 });
    expect(somarGrupo([linha("1", "Alba")]).tarefas).toBeNull();
  });
});

describe("resumirTarefas", () => {
  it("guarda só os números das contas do Início", () => {
    const agora = new Date(Date.UTC(2026, 11, 10, 18));
    const m = medirTarefas({
      agora,
      tarefas: [
        {
          id: "a",
          nome: "A",
          url: "u",
          lista: "📊 Relatórios",
          concluida: true,
          concluidaEm: Date.UTC(2026, 11, 2, 12),
          vencimento: Date.UTC(2026, 11, 3, 7),
          adiada: true,
          responsaveis: [1],
        },
        { id: "b", nome: "B", url: "u", lista: "📊 Relatórios", concluida: false, concluidaEm: null, vencimento: null, adiada: false, responsaveis: [1] },
      ],
    });
    expect(resumirTarefas(m)).toEqual({ decididas: 1, noPrazo: 1, doPeriodo: 1, adiadas: 1, semVencimento: 1, vencidasAbertas: 0 });
  });
});
