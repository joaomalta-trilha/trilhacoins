import { describe, expect, it } from "vitest";
import {
  chaveDoTelefone,
  ehGrupo,
  ehIdAnonimo,
  enxugarGrupo,
  lerAvisoUazapi,
  mesmoTelefone,
  numeroParaMostrar,
  quemFala,
  sugerirClienteDoGrupo,
} from "./whatsapp";

describe("grupos", () => {
  it("reconhece o id de grupo do WhatsApp", () => {
    expect(ehGrupo("120363000000000000@g.us")).toBe(true);
    expect(ehGrupo("5582999991234@s.whatsapp.net")).toBe(false);
    expect(ehGrupo(null)).toBe(false);
  });

  it("enxuga o grupo da Uazapi: nome e participantes", () => {
    expect(enxugarGrupo({ JID: "1@g.us", Name: " Hotel Exemplo | Trilha ", ParticipantCount: 7 })).toEqual({
      id: "1@g.us",
      nome: "Hotel Exemplo | Trilha",
      participantes: 7,
      ultimaMensagem: null,
    });
    expect(enxugarGrupo({ JID: "2@g.us", Name: "", Participants: [{}, {}] })).toMatchObject({
      nome: "Grupo sem nome",
      participantes: 2,
    });
    expect(enxugarGrupo({ JID: "5582999991234@s.whatsapp.net", Name: "conversa" })).toBeNull();
  });

  it("sugere o cliente pelo nome do grupo, sem chutar", () => {
    const clientes = [
      { id: "c1", nome: "Hotel Exemplo" },
      { id: "c2", nome: "Exemplo" },
      { id: "c3", nome: "Pousada Modelo" },
    ];
    expect(sugerirClienteDoGrupo("Hotel Exemplo | Trilha", clientes)?.id).toBe("c1");
    expect(sugerirClienteDoGrupo("POUSADA MODELO", clientes)?.id).toBe("c3");
    expect(sugerirClienteDoGrupo("Grupo do time", clientes)).toBeNull();
  });
});

describe("lerAvisoUazapi", () => {
  const aviso = (message: Record<string, unknown>, EventType = "messages") => ({
    EventType,
    owner: "5582900000000",
    token: "TOKEN_DA_INSTANCIA",
    BaseUrl: "https://exemplo.uazapi.com",
    message,
  });
  const doGrupo = {
    id: "5582900000000:ABC",
    messageid: "ABC",
    chatid: "120363000000000000@g.us",
    sender: "100000000000001@lid",
    sender_pn: "5582999991234@s.whatsapp.net",
    senderName: "Cliente Exemplo",
    fromMe: false,
    isGroup: true,
    messageType: "Conversation",
    text: "Bom dia, conseguem ver o relatório?",
    messageTimestamp: 1_796_000_000_000,
  };

  it("traduz a mensagem de grupo para o formato do banco, com o número atrás do id anônimo", () => {
    expect(lerAvisoUazapi(aviso(doGrupo))).toEqual([
      {
        id: "ABC",
        grupo: "120363000000000000@g.us",
        remetente: "100000000000001@lid",
        telefone: "5582999991234",
        nome: "Cliente Exemplo",
        doNumero: false,
        pelaApi: false,
        tipo: "Conversation",
        texto: "Bom dia, conseguem ver o relatório?",
        quando: 1_796_000_000_000,
      },
    ]);
  });

  it("o token da instância nunca passa adiante", () => {
    expect(JSON.stringify(lerAvisoUazapi(aviso(doGrupo)))).not.toContain("TOKEN_DA_INSTANCIA");
  });

  it("número do próprio JID, mensagem do número conectado e de automação", () => {
    const [m] = lerAvisoUazapi(
      aviso({ ...doGrupo, sender: "5582988887777@s.whatsapp.net", sender_pn: null, fromMe: true, wasSentByApi: true })
    );
    expect(m).toMatchObject({ telefone: "5582988887777", doNumero: true, pelaApi: true });
  });

  it("timestamp em segundos vira milissegundos", () => {
    expect(lerAvisoUazapi(aviso({ ...doGrupo, messageTimestamp: 1_796_000_000 }))[0].quando).toBe(1_796_000_000_000);
  });

  it("ignora conversa fora de grupo, outros eventos e corpo estranho", () => {
    expect(lerAvisoUazapi(aviso({ ...doGrupo, chatid: "5582999991234@s.whatsapp.net", isGroup: false }))).toEqual([]);
    expect(lerAvisoUazapi(aviso(doGrupo, "messages_update"))).toEqual([]);
    expect(lerAvisoUazapi(aviso({ ...doGrupo, messageid: "", id: "" }))).toEqual([]);
    expect(lerAvisoUazapi(null)).toEqual([]);
    expect(lerAvisoUazapi("texto")).toEqual([]);
  });
});

describe("telefones", () => {
  it("casa o número do Hub com o do WhatsApp, com ou sem 55 e nono dígito", () => {
    expect(chaveDoTelefone("+55 (82) 99999-1234")).toBe("8299991234");
    expect(chaveDoTelefone("558299991234")).toBe("8299991234");
    expect(chaveDoTelefone("82 9999-1234")).toBe("8299991234");
    expect(mesmoTelefone("(82) 99999-1234", "5582999991234")).toBe(true);
    expect(mesmoTelefone("(82) 99999-1234", "5581999991234")).toBe(false);
  });

  it("id anônimo e número sem DDD não servem para casar", () => {
    expect(ehIdAnonimo("100000000000001@lid")).toBe(true);
    expect(chaveDoTelefone("100000000000001@lid")).toBeNull();
    expect(chaveDoTelefone("99999-1234")).toBeNull();
    expect(mesmoTelefone(null, null)).toBe(false);
  });

  it("mostra só o DDD e o fim do número", () => {
    expect(numeroParaMostrar("5582999991234", null)).toBe("(82) •••• 1234");
    expect(numeroParaMostrar("100000000000001@lid", null)).toBe("número oculto");
    expect(numeroParaMostrar("100000000000001@lid", "5582988887777")).toBe("(82) •••• 7777");
  });
});

describe("quemFala", () => {
  const pessoas = [
    { id: "u1", nome: "Fulano de Tal", telefone: "(82) 99999-1234" },
    { id: "u2", nome: "Beltrana Souza", telefone: null },
    { id: "u3", nome: "Ciclano Lima", telefone: null },
  ];

  it("é da Trilha quando a gestão marcou", () => {
    expect(quemFala({ id: "9@lid", nome: "B.", telefone: null, usuarioId: "u2" }, pessoas)).toMatchObject({
      tipo: "trilha",
      como: "marcado",
      pessoa: { id: "u2" },
    });
  });

  it("é da Trilha quando o número bate com o de Usuários, também pelo número mostrado junto do id anônimo", () => {
    expect(quemFala({ id: "558299991234", nome: null, telefone: null, usuarioId: null }, pessoas)).toMatchObject({
      tipo: "trilha",
      como: "numero",
    });
    expect(quemFala({ id: "77@lid", nome: null, telefone: "5582999991234", usuarioId: null }, pessoas)).toMatchObject({
      tipo: "trilha",
      pessoa: { id: "u1" },
    });
  });

  it("o nome igual ao de alguém do time é só sugestão", () => {
    expect(quemFala({ id: "88@lid", nome: "Ciclano", telefone: null, usuarioId: null }, pessoas)).toMatchObject({
      tipo: "sugestao",
      pessoa: { id: "u3" },
    });
    expect(quemFala({ id: "89@lid", nome: "Cliente Qualquer", telefone: null, usuarioId: null }, pessoas)).toEqual({ tipo: "fora" });
  });
});
