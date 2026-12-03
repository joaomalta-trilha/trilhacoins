import { describe, expect, it } from "vitest";
import {
  type CampoClickUp,
  type CamposDaLista,
  type OportunidadeEnxuta,
  andamentoDe,
  camposDaLista,
  campoPorNome,
  categoriaDaOpcao,
  descricaoDaTarefa,
  enxugarCampo,
  enxugarOportunidade,
  montarTarefa,
  nomeDaTarefa,
  opcaoDoAssessor,
  opcaoDoServico,
  podeOcultar,
  podeRegistrar,
  porAssessor,
  registradasNoPeriodo,
  resumirOportunidades,
  rotuloDoStatus,
  semOcultas,
  validarOportunidade,
  vincularOportunidades,
} from "./oportunidades";

// Dados neutros: o repositório é público (nada de cliente, pessoa ou ID real do ClickUp).
const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const SERVICO: CampoClickUp = {
  id: ID(1),
  name: "Serviço",
  type: "drop_down",
  type_config: {
    options: [
      { id: ID(11), name: "Assessoria de Marketing", orderindex: 0 },
      { id: ID(12), name: "Landing Page/Website", orderindex: 1 },
      { id: ID(13), name: "Audiovisual", orderindex: 2 },
    ],
  },
};
const ASSESSOR: CampoClickUp = {
  id: ID(2),
  name: "Assessor de Marketing",
  type: "drop_down",
  type_config: {
    options: [
      { id: ID(21), name: "Fulana Exemplo ", orderindex: 0 },
      { id: ID(22), name: "(ex) Ciclano Exemplo", orderindex: 1 },
      { id: ID(23), name: "Joao Exemplo", orderindex: 2 },
    ],
  },
};
const CLIENTES: CampoClickUp = { id: ID(3), name: "Clientes", type: "drop_down" };
const CAMPOS: CamposDaLista = camposDaLista([SERVICO, ASSESSOR, CLIENTES], ID(3));

describe("tarefa do comercial", () => {
  it("o nome é cliente e categoria", () => {
    expect(nomeDaTarefa(" Cliente Exemplo ", "landing_page")).toBe("Cliente Exemplo - Landing page");
    expect(nomeDaTarefa("Cliente Exemplo", "audiovisual")).toBe("Cliente Exemplo - Audiovisual");
  });

  it("a descrição traz o descritivo e, embaixo, quem registrou e quando (dia de Maceió)", () => {
    const d = descricaoDaTarefa({
      cliente: "Cliente Exemplo",
      categoria: "audiovisual",
      descritivo: "  Vídeos para a campanha de fim de ano.  ",
      registradoPor: "Fulana Exemplo",
      assessor: "Fulana Exemplo",
      // 02h de 01/12 em UTC ainda é 30/11 em Maceió
      quando: new Date("2026-12-01T02:00:00Z"),
    });
    expect(d.split("\n")).toEqual([
      "Vídeos para a campanha de fim de ano.",
      "",
      "—",
      "Oportunidade de upsell registrada no Trilha Hub por Fulana Exemplo em 30/11/2026.",
      "Cliente: Cliente Exemplo · Serviço: Audiovisual · Assessor: Fulana Exemplo",
    ]);
  });

  it("vai na etapa lead com Serviço, Clientes e Assessor de Marketing", () => {
    const t = montarTarefa(
      {
        cliente: "Cliente Exemplo",
        clienteOpcao: ID(31),
        categoria: "landing_page",
        descritivo: "Página para a campanha de inverno.",
        registradoPor: "Fulana Exemplo",
        assessor: "Fulana Exemplo",
        quando: new Date("2026-11-27T15:00:00Z"),
      },
      CAMPOS
    );
    expect(t.name).toBe("Cliente Exemplo - Landing page");
    expect(t.status).toBe("lead");
    expect(t.custom_fields).toEqual([
      { id: ID(1), value: ID(12) },
      { id: ID(3), value: ID(31) },
      { id: ID(2), value: ID(21) },
    ]);
  });

  it("sem opção do cliente ou do assessor, esses campos ficam vazios; sem Serviço, não envia", () => {
    const base = {
      cliente: "Cliente Exemplo",
      clienteOpcao: null,
      categoria: "audiovisual" as const,
      descritivo: "Vídeos para a campanha.",
      registradoPor: "Beltrano",
      assessor: "Alguém Sem Opção",
      quando: new Date("2026-11-27T15:00:00Z"),
    };
    expect(montarTarefa(base, CAMPOS).custom_fields).toEqual([{ id: ID(1), value: ID(13) }]);
    expect(() => montarTarefa(base, camposDaLista([ASSESSOR], null))).toThrow(/campo Serviço/);
  });

  it("o campo Clientes só vai se a lista tiver esse campo", () => {
    const semClientes = camposDaLista([SERVICO], ID(3));
    expect(semClientes.clientesId).toBeNull();
  });
});

describe("opções do ClickUp", () => {
  it("acha o campo pelo nome, sem acento nem caixa; nome repetido não vale", () => {
    expect(campoPorNome([SERVICO, ASSESSOR], "servico")?.id).toBe(ID(1));
    expect(campoPorNome([SERVICO, { ...SERVICO, id: ID(9) }], "Serviço")).toBeNull();
  });

  it("casa a categoria com a opção do Serviço e volta", () => {
    expect(opcaoDoServico(SERVICO, "landing_page")).toBe(ID(12));
    expect(opcaoDoServico(SERVICO, "audiovisual")).toBe(ID(13));
    expect(categoriaDaOpcao(SERVICO, ID(13).toUpperCase())).toBe("audiovisual");
    expect(categoriaDaOpcao(SERVICO, ID(11))).toBeNull();
    expect(opcaoDoServico(null, "audiovisual")).toBeNull();
  });

  it("acha o assessor pelo nome, sem acento e sem espaço sobrando; ex-assessor não casa", () => {
    expect(opcaoDoAssessor(ASSESSOR, "Fulana Exemplo")).toBe(ID(21));
    expect(opcaoDoAssessor(ASSESSOR, "João Exemplo")).toBe(ID(23));
    expect(opcaoDoAssessor(ASSESSOR, "Ciclano Exemplo")).toBeNull();
    expect(opcaoDoAssessor(ASSESSOR, null)).toBeNull();
  });

  it("o cache guarda opções só do Serviço e do Assessor de Marketing", () => {
    const comOpcoes: CampoClickUp = { ...CLIENTES, type_config: { options: [{ id: ID(31), name: "Cliente Exemplo" }] } };
    expect(enxugarCampo(comOpcoes).type_config).toBeUndefined();
    expect(enxugarCampo(SERVICO).type_config?.options).toHaveLength(3);
  });
});

describe("formulário e permissão", () => {
  const valida = { categoria: "landing_page", clienteId: ID(40), descritivo: "Página para a campanha de inverno." };

  it("aceita o formulário certo e limpa o descritivo", () => {
    expect(validarOportunidade({ ...valida, descritivo: `  ${valida.descritivo}  ` })).toEqual(valida);
  });

  it("recusa categoria, cliente ou descritivo inválidos", () => {
    expect(() => validarOportunidade({ ...valida, categoria: "trafego" })).toThrow(/landing page ou audiovisual/);
    expect(() => validarOportunidade({ ...valida, clienteId: "x" })).toThrow(/cliente/);
    expect(() => validarOportunidade({ ...valida, descritivo: "curto" })).toThrow(/pelo menos/);
    expect(() => validarOportunidade({ ...valida, descritivo: "a".repeat(2001) })).toThrow(/2000/);
    expect(() => validarOportunidade(null)).toThrow();
  });

  const cliente = { assessorId: ID(50), coordenacaoId: ID(60), status: "ativo" };

  it("assessor só na própria carteira; coordenação nos clientes dela; diretoria em todos", () => {
    expect(podeRegistrar({ papel: "assessor", id: ID(70), assessorId: ID(50) }, cliente)).toBe(true);
    expect(podeRegistrar({ papel: "assessor", id: ID(70), assessorId: ID(51) }, cliente)).toBe(false);
    expect(podeRegistrar({ papel: "assessor", id: ID(70), assessorId: null }, { ...cliente, assessorId: null })).toBe(false);
    expect(podeRegistrar({ papel: "coordenacao", id: ID(60), assessorId: null }, cliente)).toBe(true);
    expect(podeRegistrar({ papel: "coordenacao", id: ID(61), assessorId: null }, cliente)).toBe(false);
    expect(podeRegistrar({ papel: "diretoria", id: ID(80), assessorId: null }, cliente)).toBe(true);
  });

  it("cliente que saiu não recebe oportunidade; pausado recebe", () => {
    expect(podeRegistrar({ papel: "diretoria", id: ID(80), assessorId: null }, { ...cliente, status: "saiu" })).toBe(false);
    expect(podeRegistrar({ papel: "assessor", id: ID(70), assessorId: ID(50) }, { ...cliente, status: "pausado" })).toBe(true);
  });

  it("apaga do Hub quem cuida de algum dos clientes da oportunidade, mesmo de cliente que saiu", () => {
    const outro = { assessorId: ID(51), coordenacaoId: ID(61), status: "ativo" };
    expect(podeOcultar({ papel: "assessor", id: ID(70), assessorId: ID(50) }, [cliente])).toBe(true);
    expect(podeOcultar({ papel: "assessor", id: ID(70), assessorId: ID(50) }, [{ ...cliente, status: "saiu" }])).toBe(true);
    expect(podeOcultar({ papel: "assessor", id: ID(70), assessorId: ID(51) }, [cliente])).toBe(false);
    expect(podeOcultar({ papel: "assessor", id: ID(70), assessorId: ID(51) }, [cliente, outro])).toBe(true);
    expect(podeOcultar({ papel: "coordenacao", id: ID(60), assessorId: null }, [cliente])).toBe(true);
    expect(podeOcultar({ papel: "coordenacao", id: ID(61), assessorId: null }, [cliente])).toBe(false);
    expect(podeOcultar({ papel: "diretoria", id: ID(80), assessorId: null }, [outro])).toBe(true);
    expect(podeOcultar({ papel: "diretoria", id: ID(80), assessorId: null }, [])).toBe(false);
  });
});

describe("apagadas do Hub", () => {
  it("somem da lista e das contas; as outras ficam na mesma ordem", () => {
    const ops = [{ id: "a1", criadaEm: 3 }, { id: "b2", criadaEm: 2 }, { id: "c3", criadaEm: 1 }];
    expect(semOcultas(ops, new Set(["b2"])).map((o) => o.id)).toEqual(["a1", "c3"]);
    expect(semOcultas(ops, new Set())).toEqual(ops);
    expect(semOcultas(ops, new Set(["zz"]))).toHaveLength(3);
    expect(ops).toHaveLength(3);
  });
});

describe("leitura de volta e contas", () => {
  const tarefa = (over: Record<string, unknown> = {}) => ({
    id: "t1",
    name: " Cliente Exemplo - Audiovisual ",
    url: "https://app.clickup.com/t/t1",
    status: { status: "proposta comercial", type: "custom" },
    date_created: String(Date.parse("2026-11-10T12:00:00Z")),
    custom_fields: [
      { id: ID(1), type: "drop_down", value: ID(13) },
      { id: ID(3), type: "drop_down", value: ID(31) },
      // valor antigo de suspenso: a posição da opção
      { id: ID(2), type: "drop_down", value: 0, type_config: { options: [{ id: ID(21), orderindex: 0 }] } },
    ],
    ...over,
  });

  it("enxuga a tarefa com categoria, cliente, assessor e data", () => {
    expect(enxugarOportunidade(tarefa(), CAMPOS)).toEqual({
      id: "t1",
      nome: "Cliente Exemplo - Audiovisual",
      url: "https://app.clickup.com/t/t1",
      status: { status: "proposta comercial", type: "custom" },
      criadaEm: Date.parse("2026-11-10T12:00:00Z"),
      categoria: "audiovisual",
      clienteOpcao: ID(31),
      assessor: "Fulana Exemplo",
    });
  });

  it("tarefa de outro serviço fica de fora", () => {
    expect(enxugarOportunidade(tarefa({ custom_fields: [{ id: ID(1), value: ID(11) }] }), CAMPOS)).toBeNull();
  });

  it("status do ClickUp vira andamento e rótulo", () => {
    expect(andamentoDe({ status: "lead", type: "open" })).toBe("andamento");
    expect(andamentoDe({ status: "fechamento", type: "closed" })).toBe("fechada");
    expect(andamentoDe({ status: "perda", type: "done" })).toBe("encerrada");
    expect(rotuloDoStatus("follow up")).toBe("Follow-up");
    expect(rotuloDoStatus("Fechamento")).toBe("Fechada");
    expect(rotuloDoStatus("nova etapa")).toBe("Nova etapa");
  });

  const op = (criadaEm: string, type: string, clienteOpcao = ID(31)): OportunidadeEnxuta => ({
    id: criadaEm,
    nome: "x",
    url: "u",
    status: { status: type, type },
    criadaEm: Date.parse(criadaEm),
    categoria: "landing_page",
    clienteOpcao,
    assessor: null,
  });

  it("conta o mês pelo fuso de Maceió e separa andamento, fechadas e encerradas", () => {
    const ops = [
      op("2026-11-03T12:00:00Z", "open"),
      // 01/12 às 01h em UTC ainda é 30/11 em Maceió
      op("2026-12-01T01:00:00Z", "closed"),
      op("2026-10-20T12:00:00Z", "done"),
    ];
    expect(resumirOportunidades(ops, "2026-11")).toEqual({ noMes: 2, andamento: 1, fechadas: 1, encerradas: 1, total: 3 });
  });

  it("conta as registradas no período pela data de criação", () => {
    const ops = [
      op("2026-10-20T12:00:00Z", "open"),
      op("2026-11-03T12:00:00Z", "open"),
      // 01/12 às 01h em UTC ainda é 30/11 em Maceió
      op("2026-12-01T01:00:00Z", "closed"),
    ];
    const novembro = { inicio: Date.UTC(2026, 10, 1, 3), fim: Date.UTC(2026, 11, 1, 3) };
    const trimestre = { inicio: Date.UTC(2026, 9, 1, 3), fim: Date.UTC(2027, 0, 1, 3) };
    expect(registradasNoPeriodo(ops, novembro)).toBe(2);
    expect(registradasNoPeriodo(ops, trimestre)).toBe(3);
  });

  it("liga a oportunidade aos clientes da tela pela opção, as mais novas primeiro", () => {
    const clientes = [
      { nome: "A", clickupClienteOpcao: ID(31) },
      { nome: "B", clickupClienteOpcao: ID(31).toUpperCase() },
      { nome: "C", clickupClienteOpcao: null },
    ];
    const linhas = vincularOportunidades(
      [op("2026-11-03T12:00:00Z", "open"), op("2026-11-05T12:00:00Z", "open"), op("2026-11-06T12:00:00Z", "open", ID(99))],
      clientes
    );
    expect(linhas.map((l) => l.oportunidade.id)).toEqual(["2026-11-05T12:00:00Z", "2026-11-03T12:00:00Z"]);
    expect(linhas[0].clientes.map((c) => c.nome)).toEqual(["A", "B"]);
  });

  it("resume por assessor, quem mais registrou no mês primeiro", () => {
    const r = porAssessor(
      [
        { assessor: "Beltrano", oportunidade: op("2026-10-03T12:00:00Z", "closed") },
        { assessor: "Fulana", oportunidade: op("2026-11-03T12:00:00Z", "open") },
        { assessor: "Fulana", oportunidade: op("2026-11-04T12:00:00Z", "open") },
      ],
      "2026-11"
    );
    expect(r.map((x) => [x.assessor, x.noMes, x.total])).toEqual([
      ["Fulana", 2, 2],
      ["Beltrano", 0, 1],
    ]);
  });
});
