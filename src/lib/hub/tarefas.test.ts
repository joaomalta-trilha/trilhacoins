import { describe, expect, it } from "vitest";
import type { Meta } from "@/lib/trilhacoins";
import { montarPeriodo } from "./periodo";
import {
  type TarefaDoAssessor,
  acharMembroPeloNome,
  contaComoTarefa,
  ehTagDeAdiada,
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
  return {
    id,
    nome: `Tarefa ${id}`,
    url: `u/${id}`,
    lista: "📊 Relatórios",
    concluida: false,
    concluidaEm: null,
    vencimento: null,
    adiada: false,
    responsaveis: [],
    ...p,
  };
}

const TAREFAS = [
  tarefa("a", { vencimento: venc(5) }), // aberta e vencida: fora do prazo
  tarefa("b", { vencimento: venc(3), concluida: true, concluidaEm: em(3, 20) }), // no prazo (mesmo dia)
  tarefa("c", { vencimento: venc(4), concluida: true, concluidaEm: em(6, 9), adiada: true }), // concluída depois
  tarefa("d", { vencimento: venc(10) }), // vence hoje e segue aberta: ainda não conta
  tarefa("e", { vencimento: venc(20), adiada: true }), // vence depois, com a tag de adiada
  tarefa("f", { vencimento: venc(20), concluida: true, concluidaEm: em(8, 10) }), // adiantada: no prazo
  tarefa("g", { vencimento: venc(25, 10) }), // de novembro, aberta: vencida, fora do mês
  tarefa("h", { adiada: true }), // aberta sem data
  tarefa("i", { concluida: true, concluidaEm: em(2, 10) }), // concluída sem data: não conta
];

describe("contaComoTarefa", () => {
  it("entram só as listas de trabalho do assessor", () => {
    for (const lista of [
      "📈 Otimizações",
      "📊 Relatórios",
      "🔝 Gestão das Campanhas",
      "👨‍💻 Trackeamento & Integrações",
      "📲 ChatBot & Disparo",
      "🎨 Designer",
      "▶️ Check-in's",
      "▶️ Check-in’s",
      "🚩 Onboarding & Implantação",
    ]) {
      expect(contaComoTarefa(lista)).toBe(true);
    }
  });

  it("reuniões, feedback, boletos, a produção de outros times e os check-ins da gestão ficam de fora", () => {
    for (const lista of [
      "🗣️ Reuniões",
      "💬 Feedback",
      "🧾 Boleto & NF's",
      "🎥 Áudio-visual",
      "🖥️ Landing Page",
      "Check-in CS",
      "Check-ins",
    ]) {
      expect(contaComoTarefa(lista)).toBe(false);
    }
  });
});

describe("tag de adiada", () => {
  it("é a tag adiado do ClickUp, no masculino, no feminino ou no plural", () => {
    for (const nome of ["adiado", "Adiada", " adiados "]) expect(ehTagDeAdiada(nome)).toBe(true);
    for (const nome of ["adiar", "prioridade", "", null]) expect(ehTagDeAdiada(nome)).toBe(false);
  });
});

describe("enxugarTarefaDoAssessor", () => {
  it("lê prazo, conclusão, lista e a tag de adiada da API", () => {
    const t = enxugarTarefaDoAssessor({
      id: "x1",
      name: " Relatório ",
      status: { status: "complete", type: "closed" },
      due_date: "1796626800000",
      date_done: null,
      date_closed: "1796630000000",
      list: { name: "📊 Relatórios" },
      tags: [{ name: "cliente novo" }, { name: "adiado" }],
      assignees: [{ id: 101 }, { id: "202" }, { id: null }],
    });
    expect(t).toMatchObject({ nome: "Relatório", concluida: true, concluidaEm: 1796630000000, vencimento: 1796626800000, adiada: true });
    expect(t.responsaveis).toEqual([101, 202]);
    expect(t.url).toBe("https://app.clickup.com/t/x1");
    const sem = enxugarTarefaDoAssessor({ id: "x2", status: { type: "custom" }, due_date: null });
    expect(sem.concluida).toBe(false);
    expect(sem.adiada).toBe(false);
  });
});

describe("prazos em Maceió", () => {
  it("o prazo vale até o fim do dia do vencimento", () => {
    expect(prazoFinal(venc(3))).toBe(Date.UTC(2026, 11, 4, 3, 0, 0) - 1);
  });
});

describe("medirTarefas", () => {
  it("no prazo: das que já venceram ou foram concluídas no mês, as entregues até o dia do prazo", () => {
    const m = medirTarefas({ tarefas: TAREFAS, agora: AGORA });
    expect(m.decididas).toBe(4); // a, b, c, f
    expect(m.noPrazo).toBe(2); // b, f
    expect(m.pctNoPrazo).toBe(50);
  });

  it("no prazo no período: o trimestre soma os meses, o mês anterior fica só com ele", () => {
    const tri = medirTarefas({ tarefas: TAREFAS, agora: AGORA, periodo: montarPeriodo("trimestre", AGORA) });
    expect(tri.decididas).toBe(5); // a, b, c, f + g (novembro)
    expect(tri.noPrazo).toBe(2);
    expect(tri.pctNoPrazo).toBe(40);
    const nov = medirTarefas({ tarefas: TAREFAS, agora: AGORA, periodo: montarPeriodo("mes-anterior", AGORA) });
    expect(nov.decididas).toBe(1); // g
    expect(nov.pctNoPrazo).toBe(0);
  });

  it("lista as vencidas abertas de qualquer mês e as sem data, seja qual for o período", () => {
    const nov = medirTarefas({ tarefas: TAREFAS, agora: AGORA, periodo: montarPeriodo("mes-anterior", AGORA) });
    expect(nov.vencidasAbertas.map((t) => t.id)).toEqual(["g", "a"]);
    expect(nov.semVencimento.map((t) => t.id)).toEqual(["h"]);
  });

  it("sem nada decidido no período, sem porcentagem", () => {
    const m = medirTarefas({ tarefas: [tarefa("z", { vencimento: venc(20) })], agora: AGORA });
    expect(m.pctNoPrazo).toBeNull();
  });

  it("adiadas: as com a tag entre todas as que vencem no período, abertas ou concluídas", () => {
    // dezembro: a, b, c, d, e, f; com a tag: c, e (h tem a tag, mas não tem prazo)
    expect(medirTarefas({ tarefas: TAREFAS, agora: AGORA }).adiadas).toEqual({ doPeriodo: 6, adiadas: 2, pct: 33 });
    // trimestre: + g, de novembro
    const tri = medirTarefas({ tarefas: TAREFAS, agora: AGORA, periodo: montarPeriodo("trimestre", AGORA) });
    expect(tri.adiadas).toEqual({ doPeriodo: 7, adiadas: 2, pct: 29 });
    expect(medirTarefas({ tarefas: [], agora: AGORA }).adiadas.pct).toBeNull();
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
