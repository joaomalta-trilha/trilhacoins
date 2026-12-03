import { describe, expect, it } from "vitest";
import type { Meta } from "@/lib/trilhacoins";
import { montarPeriodo } from "./periodo";
import {
  type TarefaDoAssessor,
  acharMembroPeloNome,
  contaComoTarefa,
  enxugarTarefaDoAssessor,
  faixaDaMeta,
  medirTarefas,
  prazoFinal,
  rotuloPct,
} from "./tarefas";

// Data sem hora chega do ClickUp às 4h de Maceió (7h UTC).
const venc = (dia: number, mes = 11) => Date.UTC(2026, mes, dia, 7, 0, 0);
// Horário de Maceió → instante UTC.
const em = (dia: number, hora: number, mes = 11) => Date.UTC(2026, mes, dia, hora + 3, 0, 0);
const AGORA = new Date(em(10, 15)); // quinta, 10/12/2026, 15h em Maceió

function tarefa(id: string, p: Partial<TarefaDoAssessor> = {}): TarefaDoAssessor {
  return { id, nome: `Tarefa ${id}`, url: `u/${id}`, lista: "📊 Relatórios", concluida: false, concluidaEm: null, vencimento: null, ...p };
}

const TAREFAS = [
  tarefa("a", { vencimento: venc(5) }), // aberta e vencida: atrasada
  tarefa("b", { vencimento: venc(3), concluida: true, concluidaEm: em(3, 20) }), // no prazo (mesmo dia)
  tarefa("c", { vencimento: venc(4), concluida: true, concluidaEm: em(6, 9) }), // concluída depois: atrasada
  tarefa("d", { vencimento: venc(10) }), // vence hoje e segue aberta: ainda não conta
  tarefa("e", { vencimento: venc(20) }), // vence depois: ainda não conta
  tarefa("f", { vencimento: venc(20), concluida: true, concluidaEm: em(8, 10) }), // adiantada: no prazo
  tarefa("g", { vencimento: venc(25, 10) }), // de novembro, aberta: vencida, fora do mês
  tarefa("h"), // aberta sem data
  tarefa("i", { concluida: true, concluidaEm: em(2, 10) }), // concluída sem data: não conta
];

describe("contaComoTarefa", () => {
  it("deixa de fora reuniões, check-ins, OKRs e a produção de outros times", () => {
    for (const lista of ["🗣️ Reuniões", "▶️ Check-in's", "📊 OKR's • Assessores", "🎨 Designer", "🎥 Áudio-visual", "🖥️ Landing Page"]) {
      expect(contaComoTarefa(lista)).toBe(false);
    }
  });

  it("conta as entregas do assessor", () => {
    for (const lista of ["📊 Relatórios", "📈 Otimizações", "🔝 Gestão das Campanhas", "💬 Feedback", "🧾 Boleto & NF's"]) {
      expect(contaComoTarefa(lista)).toBe(true);
    }
  });
});

describe("enxugarTarefaDoAssessor", () => {
  it("lê prazo, conclusão e lista da API", () => {
    const t = enxugarTarefaDoAssessor({
      id: "x1",
      name: " Relatório ",
      status: { status: "complete", type: "closed" },
      due_date: "1796626800000",
      date_done: null,
      date_closed: "1796630000000",
      list: { name: "📊 Relatórios" },
    });
    expect(t).toMatchObject({ nome: "Relatório", concluida: true, concluidaEm: 1796630000000, vencimento: 1796626800000 });
    expect(t.url).toBe("https://app.clickup.com/t/x1");
    expect(enxugarTarefaDoAssessor({ id: "x2", status: { type: "custom" }, due_date: null }).concluida).toBe(false);
  });
});

describe("prazos em Maceió", () => {
  it("o prazo vale até o fim do dia do vencimento", () => {
    expect(prazoFinal(venc(3))).toBe(Date.UTC(2026, 11, 4, 3, 0, 0) - 1);
  });
});

describe("medirTarefas", () => {
  it("atrasadas: só o que já venceu ou foi concluído no mês", () => {
    const m = medirTarefas({ tarefas: TAREFAS, agora: AGORA, eventos: null });
    expect(m.doPeriodo).toBe(4); // a, b, c, f
    expect(m.atrasadas).toBe(2); // a, c
    expect(m.pctAtrasadas).toBe(50);
    expect(m.pctNoPrazo).toBe(50);
  });

  it("atrasadas no período: o trimestre soma os meses, o mês anterior fica só com ele", () => {
    const tri = medirTarefas({ tarefas: TAREFAS, agora: AGORA, eventos: null, periodo: montarPeriodo("trimestre", AGORA) });
    expect(tri.doPeriodo).toBe(5); // a, b, c, f + g (novembro)
    expect(tri.atrasadas).toBe(3); // a, c, g
    expect(tri.pctAtrasadas).toBe(60);
    const nov = medirTarefas({ tarefas: TAREFAS, agora: AGORA, eventos: null, periodo: montarPeriodo("mes-anterior", AGORA) });
    expect(nov.doPeriodo).toBe(1); // g
    expect(nov.pctAtrasadas).toBe(100);
    // o que pede ação agora não depende do período
    expect(nov.vencidasAbertas.map((t) => t.id)).toEqual(["g", "a"]);
  });

  it("lista as vencidas abertas de qualquer mês e as sem data", () => {
    const m = medirTarefas({ tarefas: TAREFAS, agora: AGORA, eventos: null });
    expect(m.vencidasAbertas.map((t) => t.id)).toEqual(["g", "a"]);
    expect(m.semVencimento.map((t) => t.id)).toEqual(["h"]);
  });

  it("sem nada decidido no mês, sem porcentagem", () => {
    const m = medirTarefas({ tarefas: [tarefa("z", { vencimento: venc(20) })], agora: AGORA, eventos: null });
    expect(m.pctAtrasadas).toBeNull();
    expect(m.pctNoPrazo).toBeNull();
  });

  it("adiadas: sem o aviso do ClickUp ligado, não conta", () => {
    expect(medirTarefas({ tarefas: TAREFAS, agora: AGORA, eventos: null }).adiadas).toBeNull();
  });

  it("adiadas: prazo do mês empurrado, sem contar recorrência nem tarefa de outra pessoa", () => {
    const tarefas = [
      ...TAREFAS,
      tarefa("j", { vencimento: venc(17) }), // recorrente
      tarefa("k", { vencimento: Date.UTC(2027, 0, 5, 7) }), // empurrada para janeiro
    ];
    const m = medirTarefas({
      tarefas,
      agora: AGORA,
      eventos: {
        desde: em(3, 9),
        adiamentos: [
          { tarefaId: "e", antes: venc(8), depois: venc(20), quando: em(8, 11) },
          { tarefaId: "k", antes: venc(9), depois: Date.UTC(2027, 0, 5, 7), quando: em(9, 16) },
          { tarefaId: "j", antes: venc(10), depois: venc(17), quando: em(10, 12) },
          { tarefaId: "b", antes: venc(5), depois: venc(3), quando: em(2, 9) }, // trouxe para antes: não é adiar
          { tarefaId: "outra", antes: venc(4), depois: venc(9), quando: em(4, 9) },
        ],
        status: [{ tarefaId: "j", quando: em(10, 12) - 30_000, concluiu: true }],
      },
    });
    // do mês: a, b, c, d, e, f, j (vencem em dezembro) + k (o prazo original era de dezembro)
    expect(m.adiadas).toEqual({ doPeriodo: 8, adiadas: 2, pct: 25, desde: em(3, 9), cobertura: "parcial" });
  });

  it("adiadas: o período que acabou antes do primeiro aviso fica sem conta", () => {
    const eventos = { desde: em(3, 9), adiamentos: [], status: [] };
    const nov = medirTarefas({ tarefas: TAREFAS, agora: AGORA, eventos, periodo: montarPeriodo("mes-anterior", AGORA) });
    expect(nov.adiadas?.cobertura).toBe("nenhuma");
    const antes = { desde: Date.UTC(2026, 10, 20, 12), adiamentos: [], status: [] };
    expect(medirTarefas({ tarefas: TAREFAS, agora: AGORA, eventos: antes }).adiadas?.cobertura).toBe("toda");
  });

  it("adiadas: aviso ligado sem nenhum aviso recebido ainda conta a partir de agora", () => {
    const m = medirTarefas({ tarefas: TAREFAS, agora: AGORA, eventos: { desde: null, adiamentos: [], status: [] } });
    // vencem em dezembro: a, b, c, d, e, f
    expect(m.adiadas).toEqual({ doPeriodo: 6, adiadas: 0, pct: 0, desde: AGORA.getTime(), cobertura: "parcial" });
  });
});

describe("rotuloPct", () => {
  it("arredonda sem esconder o pouco que existe", () => {
    expect(rotuloPct(1, 220)).toBe("<1");
    expect(rotuloPct(219, 220)).toBe(">99");
    expect(rotuloPct(0, 5)).toBe("0");
    expect(rotuloPct(5, 5)).toBe("100");
    expect(rotuloPct(22, 1427)).toBe("2");
  });
});

describe("faixaDaMeta", () => {
  const meta = {
    codigo: "3.4",
    nome: "Entregas no prazo",
    tipo: "percentual",
    grupo: "recorrente",
    teto: 200,
    ordem: 4,
    faixas: [
      { rotulo: "≥ 90%", valorMinimo: 90, coins: 200, ordem: 1 },
      { rotulo: "80–89%", valorMinimo: 80, coins: 100, ordem: 2 },
      { rotulo: "< 70%", valorMinimo: 0, coins: 0, ordem: 4 },
    ],
  } as Meta;

  it("acha a faixa pelo valor mínimo", () => {
    expect(faixaDaMeta(meta, 92)?.coins).toBe(200);
    expect(faixaDaMeta(meta, 85)?.coins).toBe(100);
    expect(faixaDaMeta(meta, 10)?.coins).toBe(0);
  });
});

describe("acharMembroPeloNome", () => {
  // nomes fictícios: o repositório é público
  const membros = [
    { id: 1, nome: "Marina Costa Neto" },
    { id: 2, nome: "Ana Barbosa" },
    { id: 3, nome: "Ana Paula Souza Lima" },
    { id: 4, nome: "Lucas de Andrade Melo" },
    { id: 5, nome: "Rafaela Lima" },
    { id: 6, nome: "Pedro Alves" },
    { id: 7, nome: "Pedro Henrique" },
  ];

  it("acha pelo nome do Hub, mesmo com nome do meio no ClickUp", () => {
    expect(acharMembroPeloNome("Marina Costa", membros)?.id).toBe(1);
    expect(acharMembroPeloNome("Ana Souza", membros)?.id).toBe(3);
    expect(acharMembroPeloNome("Lucas Melo", membros)?.id).toBe(4);
    expect(acharMembroPeloNome("Rafa Lima", membros)?.id).toBe(5);
    expect(acharMembroPeloNome("Pedro Álves", membros)?.id).toBe(6);
  });

  it("ambíguo ou desconhecido: nenhum", () => {
    expect(acharMembroPeloNome("Pedro", membros)).toBeNull();
    expect(acharMembroPeloNome("Carla Dias", membros)).toBeNull();
    expect(acharMembroPeloNome("", membros)).toBeNull();
  });
});
