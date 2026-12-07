import { sugerirOpcao } from "./clickup";
import { normalizarNome } from "./texto";

// WhatsApp da Trilha (fase 4). O número da Trilha fica nos grupos de
// clientes como uma instância da Uazapi (aparelho conectado) e só escuta.
// Cada grupo é ligado a um cliente na tela Grupos do WhatsApp; de grupo sem
// vínculo, nada é guardado. Quem fala nos grupos é reconhecido pelo número
// cadastrado em Usuários ou marcado pela gestão (o WhatsApp às vezes
// esconde o número e manda um id anônimo, o "@lid"). Regras puras aqui;
// a leitura da Uazapi fica em src/lib/data/whatsapp.ts e o banco em
// src/lib/data/hub.ts.

/** Grupo como a Uazapi devolve em POST /group/list (só o que o Hub usa). */
export interface GrupoUazapiCru {
  JID?: string | null;
  Name?: string | null;
  ParticipantCount?: number | null;
  Participants?: unknown[] | null;
}

export interface GrupoDoWhatsApp {
  id: string;
  nome: string;
  participantes: number | null;
  /** última mensagem no grupo (ms), quando o serviço informa */
  ultimaMensagem: number | null;
}

/** O id de um grupo do WhatsApp termina em @g.us. */
export function ehGrupo(chatId: string | null | undefined): boolean {
  return /@g\.us$/.test(chatId ?? "");
}

export function enxugarGrupo(g: GrupoUazapiCru): GrupoDoWhatsApp | null {
  if (!g.JID || !ehGrupo(g.JID)) return null;
  const participantes =
    typeof g.ParticipantCount === "number" && g.ParticipantCount > 0
      ? g.ParticipantCount
      : Array.isArray(g.Participants)
        ? g.Participants.length
        : null;
  return { id: g.JID, nome: g.Name?.trim() || "Grupo sem nome", participantes, ultimaMensagem: null };
}

/** Uma mensagem de grupo, no formato que o banco guarda (sem nada da credencial da instância). */
export interface MensagemDoGrupo {
  id: string;
  grupo: string;
  /** quem mandou, como o WhatsApp identifica: número@s.whatsapp.net ou id@lid */
  remetente: string | null;
  /** só os dígitos do número de quem mandou, quando o serviço informa (mesmo atrás de um @lid) */
  telefone: string | null;
  nome: string | null;
  /** enviada pelo próprio número conectado */
  doNumero: boolean;
  /** enviada por automação pela API (não por uma pessoa no celular) */
  pelaApi: boolean;
  tipo: string;
  texto: string | null;
  /** quando foi enviada (ms) */
  quando: number;
}

const textoOuNulo = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.slice(0, max) : null);

/** Só os dígitos de um JID de número ("5582...@s.whatsapp.net"); id anônimo (@lid) não tem número. */
function digitosDoJid(jid: unknown): string | null {
  if (typeof jid !== "string" || ehIdAnonimo(jid) || ehGrupo(jid)) return null;
  const d = jid.split("@")[0].split(":")[0].replace(/\D/g, "");
  return d.length >= 10 ? d.slice(0, 20) : null;
}

/**
 * Lê o aviso (webhook) da Uazapi: um evento "messages" traz uma mensagem só,
 * no objeto `message`. Devolve as mensagens de grupo no formato do banco;
 * qualquer outro evento, conversa fora de grupo ou corpo estranho vira lista
 * vazia. O token da instância, que vem no aviso, nunca passa adiante.
 */
export function lerAvisoUazapi(corpo: unknown): MensagemDoGrupo[] {
  if (!corpo || typeof corpo !== "object") return [];
  const aviso = corpo as Record<string, unknown>;
  if (aviso.EventType !== "messages" || !aviso.message || typeof aviso.message !== "object") return [];
  const m = aviso.message as Record<string, unknown>;

  const grupo = typeof m.chatid === "string" ? m.chatid : null;
  const id = textoOuNulo(m.messageid, 200) ?? textoOuNulo(m.id, 200);
  if (!grupo || !ehGrupo(grupo) || !id) return [];

  const remetente = textoOuNulo(m.sender, 80);
  const quando = typeof m.messageTimestamp === "number" && m.messageTimestamp > 0 ? m.messageTimestamp : Date.now();
  return [
    {
      id,
      grupo,
      remetente,
      telefone: digitosDoJid(m.sender_pn) ?? digitosDoJid(remetente),
      nome: textoOuNulo(m.senderName, 120),
      doNumero: m.fromMe === true,
      pelaApi: m.wasSentByApi === true,
      tipo: textoOuNulo(m.messageType, 40) ?? "desconhecido",
      texto: textoOuNulo(m.text, 4000),
      // segundos por engano viram milissegundos
      quando: quando < 100_000_000_000 ? quando * 1000 : quando,
    },
  ];
}

/**
 * Sugere o cliente de um grupo pelo nome, com a regra do vínculo do
 * ClickUp: nome igual ou contido ("Hotel Exemplo | Trilha" acha "Hotel
 * Exemplo"); com dois candidatos empatados, nenhum. O Hub nunca chuta.
 */
export function sugerirClienteDoGrupo<C extends { id: string; nome: string }>(nomeDoGrupo: string, clientes: readonly C[]): C | null {
  const sugestao = sugerirOpcao(nomeDoGrupo, clientes.map((c) => ({ id: c.id, nome: c.nome })));
  return sugestao ? (clientes.find((c) => c.id === sugestao.opcao.id) ?? null) : null;
}

/** O id anônimo que o WhatsApp usa no lugar do número em alguns grupos. */
export function ehIdAnonimo(id: string | null | undefined): boolean {
  return /@lid$/.test(id ?? "");
}

/**
 * A forma que casa um número do Hub com o do WhatsApp: só os dígitos, sem o
 * 55 do Brasil e sem o nono dígito do celular (o WhatsApp guarda muitos
 * números brasileiros sem ele). "+55 (82) 99999-1234" e "558299991234" dão
 * "8299991234". Número curto demais (sem DDD) não serve.
 */
export function chaveDoTelefone(telefone: string | null | undefined): string | null {
  if (!telefone || ehIdAnonimo(telefone)) return null;
  let d = telefone.replace(/\D/g, "");
  if (d.length >= 12 && d.startsWith("55")) d = d.slice(2);
  if (d.length === 11 && d[2] === "9") d = d.slice(0, 2) + d.slice(3);
  return d.length === 10 ? d : null;
}

export function mesmoTelefone(a: string | null | undefined, b: string | null | undefined): boolean {
  const x = chaveDoTelefone(a);
  return x !== null && x === chaveDoTelefone(b);
}

export interface RemetenteVisto {
  id: string;
  nome: string | null;
  /** número que o WhatsApp mostra junto do id anônimo, quando mostra */
  telefone: string | null;
  /** pessoa da Trilha marcada pela gestão */
  usuarioId: string | null;
}

export interface PessoaDaTrilha {
  id: string;
  nome: string;
  telefone: string | null;
}

export type QuemFala =
  | { tipo: "trilha"; pessoa: PessoaDaTrilha; como: "marcado" | "numero" }
  | { tipo: "sugestao"; pessoa: PessoaDaTrilha }
  | { tipo: "fora" };

/**
 * Quem é a pessoa que fala no grupo. É da Trilha quando a gestão marcou ou
 * quando o número bate com o WhatsApp cadastrado em Usuários. Sem isso, o
 * nome igual ao de alguém do time vira só sugestão (nome não prova nada).
 */
export function quemFala(r: RemetenteVisto, pessoas: readonly PessoaDaTrilha[]): QuemFala {
  if (r.usuarioId) {
    const marcada = pessoas.find((p) => p.id === r.usuarioId);
    if (marcada) return { tipo: "trilha", pessoa: marcada, como: "marcado" };
  }
  const peloNumero = pessoas.filter((p) => mesmoTelefone(p.telefone, r.id) || mesmoTelefone(p.telefone, r.telefone));
  if (peloNumero.length === 1) return { tipo: "trilha", pessoa: peloNumero[0], como: "numero" };

  const nome = normalizarNome(r.nome ?? "");
  if (nome) {
    const pelosNomes = pessoas.filter((p) => {
      const daPessoa = normalizarNome(p.nome);
      return daPessoa === nome || daPessoa.startsWith(`${nome} `);
    });
    if (pelosNomes.length === 1) return { tipo: "sugestao", pessoa: pelosNomes[0] };
  }
  return { tipo: "fora" };
}

/** Número para mostrar à gestão sem expor tudo: "(82) •••• 1234"; id anônimo vira "número oculto". */
export function numeroParaMostrar(id: string, telefone: string | null): string {
  const chave = chaveDoTelefone(telefone) ?? chaveDoTelefone(id);
  if (!chave) return "número oculto";
  return `(${chave.slice(0, 2)}) •••• ${chave.slice(-4)}`;
}
