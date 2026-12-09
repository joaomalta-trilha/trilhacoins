import "server-only";

import { revalidateTag, unstable_cache } from "next/cache";
import { type LeituraBruta, type Reuniao, type TarefaClickUp, type TarefaEnxuta, enxugarTarefa, reuniaoDaTarefa } from "@/lib/hub/reunioes";
import {
  type CampoClickUp,
  type ContextoDaTarefa,
  type OportunidadeEnxuta,
  type TarefaDeOportunidade,
  camposDaLista,
  enxugarCampo,
  enxugarOportunidade,
  montarTarefa,
} from "@/lib/hub/oportunidades";
import { opcoesDoCampo } from "@/lib/hub/clickup";
import { limitesDoMes } from "@/lib/hub/periodo";
import {
  type TarefaClickUpCrua,
  type TarefaDoAssessor,
  acharMembroPeloNome,
  contaComoTarefa,
  enxugarTarefaDoAssessor,
} from "@/lib/hub/tarefas";

// Leitura do ClickUp (fase 3). Só o servidor fala com o ClickUp, com a
// chave guardada na Vercel (CLICKUP_TOKEN); nenhuma tela chama a API
// direto. O que fica em cache por 10 minutos, igual para todos (a API
// limita as chamadas por minuto), é a tarefa enxuta: sem a ata da
// reunião, que é grande e não aparece no Hub. "Atualizar agora" derruba
// o cache pela etiqueta. Quem vê o quê continua decidido pelo banco: as
// telas só mostram reuniões dos clientes que a pessoa já pode ver.

export const TAG_REUNIOES = "clickup-reunioes";
const API = "https://api.clickup.com/api/v2";

export type LeituraReunioes =
  | { ok: true; reunioes: Reuniao[]; lidasEm: string | null }
  | { ok: false; motivo: "sem-configuracao" | "chave-recusada" | "falha"; detalhe?: string };

class ErroClickUp extends Error {
  constructor(
    readonly motivo: "chave-recusada" | "falha",
    detalhe?: string
  ) {
    super(detalhe ?? motivo);
  }
}

/**
 * Janela de busca em meses inteiros (6 para trás, 3 para frente). Fica
 * igual o mês todo, então a chave do cache não muda a cada minuto.
 */
function janela(agora: Date): { desde: number; ate: number } {
  const a = agora.getUTCFullYear();
  const m = agora.getUTCMonth();
  return { desde: Date.UTC(a, m - 6, 1), ate: Date.UTC(a, m + 4, 1) };
}

/**
 * Lê as páginas da API (100 tarefas cada) em ondas: a primeira sozinha e
 * depois 2 e 4 ao mesmo tempo, até a última. Uma página por vez deixava o
 * ano inteiro lento (cada uma leva de 1 a 4 s); a onda às vezes pede até 3
 * páginas vazias a mais, por isso não passa de 4: o limite de 100
 * consultas por minuto do ClickUp é um só para o Hub todo.
 */
async function lerEmOndas<T>(
  lerPagina: (pagina: number) => Promise<{ itens: T[]; ultima: boolean }>,
  maxPaginas: number
): Promise<T[]> {
  const todos: T[] = [];
  let proxima = 0;
  for (let onda = 1; proxima < maxPaginas; onda = Math.min(onda * 2, 4)) {
    const paginas = Array.from({ length: Math.min(onda, maxPaginas - proxima) }, (_, i) => proxima + i);
    const lidas = await Promise.all(paginas.map(lerPagina));
    for (const lida of lidas) {
      todos.push(...lida.itens);
      if (lida.ultima) return todos;
    }
    proxima += paginas.length;
  }
  return todos;
}

// Erro não entra no cache (sai como exceção): uma falha passageira não fica presa por 10 minutos.
const lerDoClickUp = unstable_cache(
  async (lista: string, campoClientes: string | null, desde: number, ate: number): Promise<LeituraBruta> => {
    const token = process.env.CLICKUP_TOKEN?.trim();
    if (!token) throw new ErroClickUp("falha", "sem chave");
    const tarefas = await lerEmOndas<TarefaEnxuta>(async (pagina) => {
      const q = new URLSearchParams({
        include_closed: "true",
        subtasks: "true",
        order_by: "due_date",
        due_date_gt: String(desde),
        due_date_lt: String(ate),
        page: String(pagina),
      });
      const res = await fetch(`${API}/list/${encodeURIComponent(lista)}/task?${q}`, {
        headers: { Authorization: token },
        cache: "no-store",
      });
      if (res.status === 401 || res.status === 403) throw new ErroClickUp("chave-recusada");
      if (!res.ok) throw new ErroClickUp("falha", `o ClickUp respondeu ${res.status}`);
      const corpo = (await res.json()) as { tasks?: TarefaClickUp[]; last_page?: boolean };
      const lote = corpo.tasks ?? [];
      return { itens: lote.map((t) => enxugarTarefa(t, campoClientes)), ultima: corpo.last_page === true || lote.length < 100 };
    }, 30);
    return { tarefas, lidasEm: new Date().toISOString() };
  },
  ["clickup-reunioes-v1"],
  { revalidate: 600, tags: [TAG_REUNIOES] }
);

/**
 * Reuniões da lista 🗣️ Reuniões dentro da janela, com a situação calculada
 * agora. `desdeMinimo` alarga a janela para trás (o ano inteiro no Início).
 */
export async function buscarReunioes(agora: Date = new Date(), desdeMinimo?: number): Promise<LeituraReunioes> {
  const lista = process.env.CLICKUP_LISTA_REUNIOES?.trim();
  if (!process.env.CLICKUP_TOKEN?.trim() || !lista) return { ok: false, motivo: "sem-configuracao" };
  const { desde: desdeDaJanela, ate } = janela(agora);
  const desde = desdeMinimo !== undefined ? Math.min(desdeDaJanela, desdeMinimo) : desdeDaJanela;
  try {
    const bruta = await lerDoClickUp(lista, process.env.CLICKUP_CAMPO_CLIENTES?.trim() || null, desde, ate);
    return { ok: true, reunioes: bruta.tarefas.map((t) => reuniaoDaTarefa(t, agora)), lidasEm: bruta.lidasEm };
  } catch (e) {
    if (e instanceof ErroClickUp) return { ok: false, motivo: e.motivo, detalhe: e.message };
    return { ok: false, motivo: "falha", detalhe: e instanceof Error ? e.message : String(e) };
  }
}

// ---------------------------------------------------------------
// Oportunidades de upsell (lista Leads & Oportunidades do comercial)
// ---------------------------------------------------------------
//
// Escrita: o Hub cria a tarefa com a chave do servidor (a mesma das
// reuniões), então a tarefa aparece no ClickUp como criada pelo dono da
// chave; quem registrou vai na descrição. Leitura: as tarefas com o campo
// "Clientes" preenchido, enxutas (sem descrição nem contato), em cache de
// 10 minutos; registrar uma oportunidade derruba o cache.

export const TAG_OPORTUNIDADES = "clickup-oportunidades";

function chave(): string {
  const token = process.env.CLICKUP_TOKEN?.trim();
  if (!token) throw new ErroClickUp("falha", "sem chave");
  return token;
}

function configOportunidades(): { lista: string; campoClientes: string | null } | null {
  const lista = process.env.CLICKUP_LISTA_OPORTUNIDADES?.trim();
  if (!process.env.CLICKUP_TOKEN?.trim() || !lista) return null;
  return { lista, campoClientes: process.env.CLICKUP_CAMPO_CLIENTES?.trim() || null };
}

/** Campos da lista (mudam pouco: cache de 1 hora). */
const lerCamposDaLista = unstable_cache(
  async (lista: string): Promise<CampoClickUp[]> => {
    const res = await fetch(`${API}/list/${encodeURIComponent(lista)}/field`, {
      headers: { Authorization: chave() },
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
    if (res.status === 401 || res.status === 403) throw new ErroClickUp("chave-recusada");
    if (!res.ok) throw new ErroClickUp("falha", `o ClickUp respondeu ${res.status}`);
    const corpo = (await res.json()) as { fields?: CampoClickUp[] };
    return (corpo.fields ?? []).map(enxugarCampo);
  },
  ["clickup-campos-oportunidades-v1"],
  { revalidate: 3600, tags: [TAG_OPORTUNIDADES] }
);

const lerOportunidadesDoClickUp = unstable_cache(
  async (lista: string, campoClientes: string | null): Promise<{ oportunidades: OportunidadeEnxuta[]; lidasEm: string }> => {
    const campos = camposDaLista(await lerCamposDaLista(lista), campoClientes);
    if (!campos.servico) throw new ErroClickUp("falha", "a lista não tem o campo Serviço");
    if (!campos.clientesId) return { oportunidades: [], lidasEm: new Date().toISOString() };
    const token = chave();
    const oportunidades: OportunidadeEnxuta[] = [];
    for (let pagina = 0; pagina < 20; pagina++) {
      const q = new URLSearchParams({
        include_closed: "true",
        order_by: "created",
        page: String(pagina),
        // só quem já é cliente: os leads de fora nem saem do ClickUp
        custom_fields: JSON.stringify([{ field_id: campos.clientesId, operator: "IS NOT NULL" }]),
      });
      const res = await fetch(`${API}/list/${encodeURIComponent(lista)}/task?${q}`, {
        headers: { Authorization: token },
        cache: "no-store",
        signal: AbortSignal.timeout(15_000),
      });
      if (res.status === 401 || res.status === 403) throw new ErroClickUp("chave-recusada");
      if (!res.ok) throw new ErroClickUp("falha", `o ClickUp respondeu ${res.status}`);
      const corpo = (await res.json()) as { tasks?: TarefaDeOportunidade[]; last_page?: boolean };
      const lote = corpo.tasks ?? [];
      for (const t of lote) {
        const o = enxugarOportunidade(t, campos);
        if (o?.clienteOpcao) oportunidades.push(o);
      }
      if (corpo.last_page === true || lote.length < 100) break;
    }
    return { oportunidades, lidasEm: new Date().toISOString() };
  },
  ["clickup-oportunidades-v1"],
  { revalidate: 600, tags: [TAG_OPORTUNIDADES] }
);

export type LeituraOportunidades =
  | { ok: true; oportunidades: OportunidadeEnxuta[]; lidasEm: string }
  | { ok: false; motivo: "sem-configuracao" | "chave-recusada" | "falha"; detalhe?: string };

/** Oportunidades de upsell da lista do comercial (todas; cada tela filtra pelos clientes que a pessoa vê). */
export async function buscarOportunidades(): Promise<LeituraOportunidades> {
  const config = configOportunidades();
  if (!config) return { ok: false, motivo: "sem-configuracao" };
  try {
    return { ok: true, ...(await lerOportunidadesDoClickUp(config.lista, config.campoClientes)) };
  } catch (e) {
    if (e instanceof ErroClickUp) return { ok: false, motivo: e.motivo, detalhe: e.message };
    return { ok: false, motivo: "falha", detalhe: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * Cria a oportunidade no comercial: tarefa "Cliente - Categoria" na etapa
 * lead. As mensagens de erro já saem em português, para a tela.
 */
export async function criarOportunidadeNoClickUp(
  c: ContextoDaTarefa & { clienteOpcao: string | null }
): Promise<{ id: string; nome: string; url: string }> {
  const config = configOportunidades();
  if (!config) {
    throw new Error("A ligação com o comercial no ClickUp ainda não foi configurada no servidor. Avise a diretoria.");
  }
  let campos: ReturnType<typeof camposDaLista>;
  try {
    campos = camposDaLista(await lerCamposDaLista(config.lista), config.campoClientes);
  } catch (e) {
    throw new Error(
      e instanceof ErroClickUp && e.motivo === "chave-recusada"
        ? "O ClickUp recusou a chave do Hub. Avise a diretoria."
        : "Não deu para falar com o ClickUp agora. Tente de novo em alguns minutos."
    );
  }
  const tarefa = montarTarefa(c, campos);

  let res: Response;
  try {
    res = await fetch(`${API}/list/${encodeURIComponent(config.lista)}/task`, {
      method: "POST",
      headers: { Authorization: chave(), "Content-Type": "application/json" },
      body: JSON.stringify(tarefa),
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    // pode ter criado e só a resposta não ter chegado
    throw new Error("O ClickUp demorou para responder. Confira a lista do comercial antes de tentar de novo.");
  }
  if (res.status === 401 || res.status === 403) throw new Error("O ClickUp recusou a chave do Hub. Avise a diretoria.");
  if (!res.ok) {
    // campo ou opção mudou no ClickUp: a próxima tentativa lê os campos de novo
    revalidateTag(TAG_OPORTUNIDADES, { expire: 0 });
    const detalhe = await res
      .json()
      .then((j: { err?: unknown }) => (typeof j.err === "string" ? j.err : null))
      .catch(() => null);
    throw new Error(
      `O ClickUp não aceitou a oportunidade (${res.status}${detalhe ? `: ${detalhe}` : ""}). Tente de novo em alguns minutos.`
    );
  }
  const criada = (await res.json().catch(() => ({}))) as { id?: string; url?: string };
  if (!criada.id) throw new Error("O ClickUp não confirmou a tarefa. Confira a lista do comercial antes de tentar de novo.");
  return { id: criada.id, nome: tarefa.name, url: criada.url ?? `https://app.clickup.com/t/${criada.id}` };
}

// ---------------------------------------------------------------
// Tarefas do assessor (Início): no prazo, adiadas e sem vencimento
// ---------------------------------------------------------------
//
// Lê as tarefas em que o assessor é responsável, em toda a equipe: as
// abertas (para as vencidas e as sem data) e, mês a mês, as que vencem no
// período escolhido no Início, inclusive concluídas (para a conta do
// período). Cada mês fica em cache à parte por 10 minutos, por pessoa: o
// trimestre e o ano reaproveitam os meses já lidos. A equipe e os membros
// mudam pouco: 1 hora.

export const TAG_TAREFAS = "clickup-tarefas";

export type LeituraTarefas =
  | { ok: true; tarefas: TarefaDoAssessor[]; lidasEm: string }
  | { ok: false; motivo: "sem-configuracao" | "sem-usuario" | "chave-recusada" | "falha"; detalhe?: string };

const lerEquipe = unstable_cache(
  async (): Promise<{ id: string; membros: { id: number; nome: string }[] }> => {
    const res = await fetch(`${API}/team`, {
      headers: { Authorization: chave() },
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
    if (res.status === 401 || res.status === 403) throw new ErroClickUp("chave-recusada");
    if (!res.ok) throw new ErroClickUp("falha", `o ClickUp respondeu ${res.status}`);
    const corpo = (await res.json()) as {
      teams?: { id: string | number; members?: { user?: { id?: number; username?: string | null } }[] }[];
    };
    const equipe = corpo.teams?.[0];
    if (!equipe) throw new ErroClickUp("falha", "a chave não enxerga nenhuma equipe");
    const membros = (equipe.members ?? []).flatMap((m) =>
      m.user?.id && m.user.username ? [{ id: m.user.id, nome: m.user.username }] : []
    );
    return { id: String(equipe.id), membros };
  },
  ["clickup-equipe-v1"],
  { revalidate: 3600 }
);

async function tarefasDaEquipe(equipe: string, filtros: Record<string, string>): Promise<TarefaClickUpCrua[]> {
  return lerEmOndas(async (pagina) => {
    const q = new URLSearchParams({ ...filtros, page: String(pagina) });
    const res = await fetch(`${API}/team/${encodeURIComponent(equipe)}/task?${q}`, {
      headers: { Authorization: chave() },
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    });
    if (res.status === 401 || res.status === 403) throw new ErroClickUp("chave-recusada");
    if (!res.ok) throw new ErroClickUp("falha", `o ClickUp respondeu ${res.status}`);
    const corpo = (await res.json()) as { tasks?: TarefaClickUpCrua[]; last_page?: boolean };
    const lote = corpo.tasks ?? [];
    return { itens: lote, ultima: corpo.last_page === true || lote.length < 100 };
  }, 20);
}

type LoteDeTarefas = { tarefas: TarefaDoAssessor[]; lidasEm: string };

function loteQueConta(cruas: TarefaClickUpCrua[]): LoteDeTarefas {
  const campo = process.env.CLICKUP_CAMPO_CLIENTES?.trim() || null;
  const tarefas = cruas.map((t) => enxugarTarefaDoAssessor(t, campo)).filter((t) => contaComoTarefa(t.lista));
  return { tarefas, lidasEm: new Date().toISOString() };
}

const lerAbertasDoUsuario = unstable_cache(
  async (equipe: string, usuario: number): Promise<LoteDeTarefas> =>
    loteQueConta(
      await tarefasDaEquipe(equipe, { "assignees[]": String(usuario), subtasks: "true", include_closed: "false" })
    ),
  ["clickup-tarefas-abertas-v4"],
  { revalidate: 600, tags: [TAG_TAREFAS] }
);

/** As que vencem de `inicio` até antes de `fim`, abertas e concluídas, numa leitura só. */
async function tarefasNoIntervalo(equipe: string, usuario: number, inicio: number, fim: number): Promise<LoteDeTarefas> {
  return loteQueConta(
    await tarefasDaEquipe(equipe, {
      "assignees[]": String(usuario),
      subtasks: "true",
      include_closed: "true",
      due_date_gt: String(inicio - 1),
      due_date_lt: String(fim),
    })
  );
}

// o mês de hoje (e o que vem depois dele) muda o dia todo: 10 minutos de cache
const lerTarefasRecentes = unstable_cache(tarefasNoIntervalo, ["clickup-tarefas-recentes-v4"], {
  revalidate: 600,
  tags: [TAG_TAREFAS],
});

// os meses que já acabaram mudam pouco (uma conclusão atrasada, um prazo corrigido): 1 hora de cache
const lerTarefasDeMesesFechados = unstable_cache(tarefasNoIntervalo, ["clickup-tarefas-fechadas-v4"], {
  revalidate: 3600,
  tags: [TAG_TAREFAS],
});

/**
 * Tarefas do assessor no ClickUp: as abertas, as do mês de hoje (a mesma
 * leitura do Início padrão) e, numa leitura só, as dos meses do período que
 * já acabaram e as dos meses do período que ainda virão. O mês de hoje
 * entra sempre: a tarefa do mês anterior adiada para este mês e já
 * concluída também precisa ser conhecida. Ler mês a mês gastava o dobro de
 * consultas (cada mês termina numa página pela metade) e o ano inteiro
 * estourava o limite de 100 por minuto do ClickUp, que é o mesmo para o Hub
 * todo. O usuário vem do "ID do ClickUp" em Usuários; sem ele, o Hub acha
 * pelo nome entre os membros da equipe.
 */
export async function buscarTarefasDoAssessor(
  pessoa: { nome: string; clickupUserId: number | null },
  periodo: { inicio: number; fim: number },
  agora: Date = new Date()
): Promise<LeituraTarefas> {
  if (!process.env.CLICKUP_TOKEN?.trim()) return { ok: false, motivo: "sem-configuracao" };
  try {
    const equipe = await lerEquipe();
    const usuario = pessoa.clickupUserId ?? acharMembroPeloNome(pessoa.nome, equipe.membros)?.id ?? null;
    if (!usuario) return { ok: false, motivo: "sem-usuario" };
    const mesDeHoje = limitesDoMes(agora);
    const leituras = [
      lerAbertasDoUsuario(equipe.id, usuario),
      lerTarefasRecentes(equipe.id, usuario, mesDeHoje.inicio, mesDeHoje.fim),
    ];
    if (periodo.inicio < mesDeHoje.inicio) {
      leituras.push(lerTarefasDeMesesFechados(equipe.id, usuario, periodo.inicio, mesDeHoje.inicio));
    }
    if (periodo.fim > mesDeHoje.fim) {
      leituras.push(lerTarefasRecentes(equipe.id, usuario, mesDeHoje.fim, periodo.fim));
    }
    const lotes = await Promise.all(leituras);
    // a mesma tarefa pode vir nas abertas e no mês dela: fica a leitura do mês, que sabe se já foi concluída
    const porId = new Map<string, TarefaDoAssessor>();
    for (const lote of lotes) for (const t of lote.tarefas) porId.set(t.id, t);
    const lidasEm = lotes.map((l) => l.lidasEm).sort()[0];
    return { ok: true, tarefas: [...porId.values()], lidasEm };
  } catch (e) {
    if (e instanceof ErroClickUp) return { ok: false, motivo: e.motivo, detalhe: e.message };
    return { ok: false, motivo: "falha", detalhe: e instanceof Error ? e.message : String(e) };
  }
}

// ---------------------------------------------------------------
// tarefas da equipe (aba Assessores da gestão)
// ---------------------------------------------------------------
//
// A mesma leitura do Início, de todos os assessores de uma vez (o filtro
// de responsáveis do ClickUp aceita vários): as abertas, o mês de hoje, os
// meses do período que ainda virão e cada mês do período que já acabou,
// um por um. A equipe tem perto de 1.300 tarefas por mês (13 páginas da
// API; 60 consultas para o ano inteiro), e o limite de 100 consultas por
// minuto é um só para o Hub todo. Por isso a leitura vai com calma: até
// três páginas por vez e uma onda a cada 2,25 s, no máximo umas 80 por
// minuto. O mês que acabou por último é relido uma vez por dia (ainda
// recebe conclusão atrasada e tag); os mais antigos, uma vez por semana. A
// data entra na chave do cache, para nunca disparar a releitura de todos
// os meses juntos. O mês de hoje e as abertas: a cada 10 minutos. Se o
// tempo da tela acabar antes de ler todos os meses, ela avisa o que falta
// e se atualiza sozinha: o que já foi lido ficou no cache.

const PAUSA_DA_ONDA = 2_250;
const PAGINAS_POR_ONDA = 3;

async function lerComCalma<T>(
  lerPagina: (pagina: number) => Promise<{ itens: T[]; ultima: boolean }>,
  maxPaginas: number
): Promise<T[]> {
  const todos: T[] = [];
  let proxima = 0;
  for (let onda = 1; proxima < maxPaginas; onda = PAGINAS_POR_ONDA) {
    const comeco = Date.now();
    const paginas = Array.from({ length: Math.min(onda, maxPaginas - proxima) }, (_, i) => proxima + i);
    const lidas = await Promise.all(paginas.map(lerPagina));
    for (const lida of lidas) {
      todos.push(...lida.itens);
      if (lida.ultima) return todos;
    }
    proxima += paginas.length;
    const espera = PAUSA_DA_ONDA - (Date.now() - comeco);
    if (espera > 0) await new Promise((r) => setTimeout(r, espera));
  }
  return todos;
}

async function tarefasDaEquipeComCalma(
  equipe: string,
  usuarios: number[],
  filtros: Record<string, string>,
  maxPaginas: number
): Promise<TarefaClickUpCrua[]> {
  return lerComCalma(async (pagina) => {
    const q = new URLSearchParams({ ...filtros, page: String(pagina) });
    for (const u of usuarios) q.append("assignees[]", String(u));
    const res = await fetch(`${API}/team/${encodeURIComponent(equipe)}/task?${q}`, {
      headers: { Authorization: chave() },
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    });
    if (res.status === 401 || res.status === 403) throw new ErroClickUp("chave-recusada");
    if (res.status === 429) throw new ErroClickUp("falha", "limite de consultas do ClickUp");
    if (!res.ok) throw new ErroClickUp("falha", `o ClickUp respondeu ${res.status}`);
    const corpo = (await res.json()) as { tasks?: TarefaClickUpCrua[]; last_page?: boolean };
    const lote = corpo.tasks ?? [];
    return { itens: lote, ultima: corpo.last_page === true || lote.length < 100 };
  }, maxPaginas);
}

const lerAbertasDaEquipe = unstable_cache(
  async (equipe: string, usuarios: number[]): Promise<LoteDeTarefas> =>
    loteQueConta(await tarefasDaEquipeComCalma(equipe, usuarios, { subtasks: "true", include_closed: "false" }, 20)),
  ["clickup-equipe-abertas-v1"],
  { revalidate: 600, tags: [TAG_TAREFAS] }
);

async function tarefasDaEquipeNoIntervalo(
  equipe: string,
  usuarios: number[],
  inicio: number,
  fim: number
): Promise<LoteDeTarefas> {
  return loteQueConta(
    await tarefasDaEquipeComCalma(
      equipe,
      usuarios,
      { subtasks: "true", include_closed: "true", due_date_gt: String(inicio - 1), due_date_lt: String(fim) },
      30
    )
  );
}

const lerEquipeNoMesDeHoje = unstable_cache(tarefasDaEquipeNoIntervalo, ["clickup-equipe-recentes-v1"], {
  revalidate: 600,
  tags: [TAG_TAREFAS],
});

// `frescor` só entra na chave: o dia (mês que acabou por último) ou a semana (os mais antigos)
const lerEquipeNoMesFechado = unstable_cache(
  async (equipe: string, usuarios: number[], inicio: number, fim: number, frescor: string): Promise<LoteDeTarefas> => {
    void frescor;
    return tarefasDaEquipeNoIntervalo(equipe, usuarios, inicio, fim);
  },
  ["clickup-equipe-mes-fechado-v1"],
  { revalidate: 8 * 86_400, tags: [TAG_TAREFAS] }
);

/** Até quando a leitura de um mês fechado vale: o dia, para o último mês fechado; a semana, para os outros. */
function frescorDoMes(mes: { inicio: number }, ultimoFechado: { inicio: number }, agora: Date): string {
  const emMaceio = agora.getTime() - 3 * 3_600_000;
  if (mes.inicio >= ultimoFechado.inicio) return new Date(emMaceio).toISOString().slice(0, 10);
  return `semana-${Math.floor((emMaceio / 86_400_000 + 3) / 7)}`;
}

export type LeituraTarefasDaEquipe =
  | {
      ok: true;
      tarefas: TarefaDoAssessor[];
      /** usuário do ClickUp de cada assessor (null: não achado pelo nome nem em Usuários) */
      usuarioDe: Record<string, number | null>;
      lidasEm: string;
      /** meses do período que ainda não deu tempo de ler (a conta do período fica para a próxima visita) */
      mesesFaltando: number;
    }
  | { ok: false; motivo: "sem-configuracao" | "chave-recusada" | "falha"; detalhe?: string };

/** Começo de cada mês (em Maceió) de `inicio` até antes de `fim`, do mais recente para o mais antigo. */
function mesesEntre(inicio: number, fim: number): { inicio: number; fim: number }[] {
  const meses: { inicio: number; fim: number }[] = [];
  for (let m = limitesDoMes(new Date(inicio)); m.inicio < fim; m = limitesDoMes(new Date(m.fim))) {
    meses.push({ inicio: m.inicio, fim: Math.min(m.fim, fim) });
  }
  return meses.reverse();
}

/**
 * Tarefas de todos os assessores, para a aba Assessores: as abertas, as do
 * mês de hoje, as dos meses do período que ainda virão e as dos meses que
 * já acabaram, mês a mês e com calma (ver acima). `prazo` é quanto tempo a
 * tela espera pelos meses que ainda não estão no cache.
 */
export async function buscarTarefasDaEquipe(
  pessoas: { assessorId: string; nome: string; clickupUserId: number | null }[],
  periodo: { inicio: number; fim: number },
  agora: Date = new Date(),
  prazo = 25_000
): Promise<LeituraTarefasDaEquipe> {
  if (!process.env.CLICKUP_TOKEN?.trim()) return { ok: false, motivo: "sem-configuracao" };
  const comeco = Date.now();
  try {
    const equipe = await lerEquipe();
    const usuarioDe: Record<string, number | null> = {};
    for (const p of pessoas) {
      usuarioDe[p.assessorId] = p.clickupUserId ?? acharMembroPeloNome(p.nome, equipe.membros)?.id ?? null;
    }
    const usuarios = [...new Set(Object.values(usuarioDe).filter((u): u is number => u !== null))].sort((a, b) => a - b);
    if (usuarios.length === 0) {
      return { ok: true, tarefas: [], usuarioDe, lidasEm: new Date().toISOString(), mesesFaltando: 0 };
    }

    const mesDeHoje = limitesDoMes(agora);
    const lotes: LoteDeTarefas[] = [];
    // as abertas e o mês de hoje valem para qualquer período; vêm primeiro
    lotes.push(await lerAbertasDaEquipe(equipe.id, usuarios));
    lotes.push(await lerEquipeNoMesDeHoje(equipe.id, usuarios, mesDeHoje.inicio, mesDeHoje.fim));
    if (periodo.fim > mesDeHoje.fim) {
      lotes.push(await lerEquipeNoMesDeHoje(equipe.id, usuarios, mesDeHoje.fim, periodo.fim));
    }

    const fechados = periodo.inicio < mesDeHoje.inicio ? mesesEntre(periodo.inicio, mesDeHoje.inicio) : [];
    const ultimoFechado = limitesDoMes(new Date(mesDeHoje.inicio - 1));
    let mesesFaltando = 0;
    for (const [i, mes] of fechados.entries()) {
      if (Date.now() - comeco > prazo) {
        mesesFaltando = fechados.length - i;
        break;
      }
      try {
        lotes.push(
          await lerEquipeNoMesFechado(equipe.id, usuarios, mes.inicio, mes.fim, frescorDoMes(mes, ultimoFechado, agora))
        );
      } catch (e) {
        // o limite do ClickUp acabou no meio: o que já foi lido fica, o resto espera a próxima visita
        if (e instanceof ErroClickUp && e.motivo === "falha" && lotes.length >= 2) {
          mesesFaltando = fechados.length - i;
          break;
        }
        throw e;
      }
    }

    // a mesma tarefa pode vir nas abertas e no mês dela: fica a leitura do mês, que sabe se já foi concluída
    const porId = new Map<string, TarefaDoAssessor>();
    for (const lote of lotes) for (const t of lote.tarefas) porId.set(t.id, t);
    const lidasEm = lotes.map((l) => l.lidasEm).sort()[0];
    return { ok: true, tarefas: [...porId.values()], usuarioDe, lidasEm, mesesFaltando };
  } catch (e) {
    if (e instanceof ErroClickUp) return { ok: false, motivo: e.motivo, detalhe: e.message };
    return { ok: false, motivo: "falha", detalhe: e instanceof Error ? e.message : String(e) };
  }
}

// ---------------------------------------------------------------
// Opções do campo "Clientes" (tela Vínculo com o ClickUp)
// ---------------------------------------------------------------

export const TAG_OPCOES_CLIENTES = "clickup-opcoes-clientes";

export type LeituraOpcoesClientes =
  | { ok: true; opcoes: { id: string; nome: string; ordem: number | null }[] }
  | { ok: false; motivo: "sem-configuracao" | "chave-recusada" | "falha" };

// Erro não entra no cache: uma falha passageira não fica presa.
const lerOpcoesClientes = unstable_cache(
  async (lista: string, campo: string) => {
    const res = await fetch(`${API}/list/${encodeURIComponent(lista)}/field`, {
      headers: { Authorization: chave() },
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
    if (res.status === 401 || res.status === 403) throw new ErroClickUp("chave-recusada");
    if (!res.ok) throw new ErroClickUp("falha", `o ClickUp respondeu ${res.status}`);
    const corpo = (await res.json()) as { fields?: Parameters<typeof opcoesDoCampo>[0] };
    return opcoesDoCampo(corpo.fields ?? [], campo);
  },
  ["clickup-opcoes-clientes-v1"],
  { revalidate: 600, tags: [TAG_OPCOES_CLIENTES] }
);

/** As opções do campo "Clientes" como estão agora no ClickUp (10 minutos em cache). */
export async function buscarOpcoesDoCampoClientes(): Promise<LeituraOpcoesClientes> {
  const lista = process.env.CLICKUP_LISTA_REUNIOES?.trim();
  const campo = process.env.CLICKUP_CAMPO_CLIENTES?.trim();
  if (!process.env.CLICKUP_TOKEN?.trim() || !lista || !campo) return { ok: false, motivo: "sem-configuracao" };
  try {
    return { ok: true, opcoes: await lerOpcoesClientes(lista, campo) };
  } catch (e) {
    return { ok: false, motivo: e instanceof ErroClickUp ? e.motivo : "falha" };
  }
}

/** "Atualizar do ClickUp": a próxima visita lê as opções de novo. */
export function esquecerOpcoesDoCampoClientes(): void {
  revalidateTag(TAG_OPCOES_CLIENTES, { expire: 0 });
}
