import { describe, expect, it } from "vitest";
import { type OpcaoClickUp, juntarOpcoes, nomeDaOpcao, opcoesDoCampo, sugerirOpcao } from "./clickup";

// Opções fictícias, no formato do campo "Clientes" do ClickUp.
const OPCOES: OpcaoClickUp[] = [
  { id: "a", nome: "Exemplo Imóveis " },
  { id: "b", nome: "Hotel Exemplo" },
  { id: "c", nome: "Clínica São Teste" },
  { id: "d", nome: "Grupo Norte Empreendimentos" },
  { id: "e", nome: "Grupo Norte Vacation" },
  { id: "f", nome: "Loja Modelo" },
];

describe("sugerirOpcao", () => {
  it("nome igual, sem contar acento, caixa, espaço e pontuação", () => {
    expect(sugerirOpcao("Exemplo Imóveis", OPCOES)).toEqual({ opcao: OPCOES[0], como: "nome-igual" });
    expect(sugerirOpcao("clinica sao teste.", OPCOES)?.opcao.id).toBe("c");
  });

  it("nome contido: o cliente do Hub é uma parte do que o ClickUp trata como um cliente só", () => {
    expect(sugerirOpcao("Hotel Exemplo Centro", OPCOES)).toEqual({ opcao: OPCOES[1], como: "nome-contido" });
    expect(sugerirOpcao("Hotel Exemplo Praia", OPCOES)?.opcao.id).toBe("b");
    expect(sugerirOpcao("Grupo Norte Vacation Club / Resort", OPCOES)?.opcao.id).toBe("e");
  });

  it("na dúvida não chuta: duas candidatas, erro de digitação ou nada parecido", () => {
    expect(sugerirOpcao("Grupo Norte", OPCOES)).toBeNull(); // cabe em duas opções
    expect(sugerirOpcao("Exemplo Imoveiss", OPCOES)).toBeNull(); // digitação
    expect(sugerirOpcao("Cliente Novo", OPCOES)).toBeNull();
    expect(sugerirOpcao("", OPCOES)).toBeNull();
  });

  it("duas opções com o mesmo nome também ficam para a gestão decidir", () => {
    expect(sugerirOpcao("Loja Modelo", [...OPCOES, { id: "g", nome: "Loja  Modelo" }])).toBeNull();
  });

  it("mostra o nome da opção sem os espaços que sobram", () => {
    expect(nomeDaOpcao(OPCOES[0])).toBe("Exemplo Imóveis");
  });
});

describe("opções do campo Clientes lidas do ClickUp", () => {
  const campos = [
    { id: "outro", type_config: { options: [{ id: "x", name: "Não é este" }] } },
    {
      id: "campo-clientes",
      type_config: {
        options: [
          { id: "a", name: " Hotel Exemplo ", orderindex: 0 },
          { id: "b", name: "Pousada Modelo", orderindex: "1" },
          { id: null, name: "sem id" },
          { id: "c", name: "  " },
        ],
      },
    },
  ];

  it("pega só as do campo certo, com nome", () => {
    expect(opcoesDoCampo(campos, "campo-clientes")).toEqual([
      { id: "a", nome: "Hotel Exemplo", ordem: 0 },
      { id: "b", nome: "Pousada Modelo", ordem: 1 },
    ]);
    expect(opcoesDoCampo(campos, "nao-existe")).toEqual([]);
  });

  it("junta com o banco: nova entra, renomeada atualiza, a que só o banco tem fica", () => {
    const r = juntarOpcoes(
      [
        { id: "a", nome: "Hotel Exemplo" },
        { id: "b", nome: "Pousada Antiga" },
        { id: "z", nome: "Cliente Arquivado" },
      ],
      [
        { id: "a", nome: "Hotel Exemplo" },
        { id: "b", nome: "Pousada Modelo" },
        { id: "n", nome: "Empresa Nova" },
      ]
    );
    expect(r.opcoes.map((o) => o.nome)).toEqual(["Cliente Arquivado", "Empresa Nova", "Hotel Exemplo", "Pousada Modelo"]);
    expect(r.novas).toEqual([
      { id: "b", nome: "Pousada Modelo" },
      { id: "n", nome: "Empresa Nova" },
    ]);
  });
});
