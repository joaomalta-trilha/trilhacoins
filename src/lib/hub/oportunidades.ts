import type { Papel } from "@/lib/auth/sessao";
import { type TarefaClickUp, mesDe, opcaoDaTarefa } from "./reunioes";
import { capitalizar, normalizarNome } from "./texto";

// Oportunidades de upsell: landing page e audiovisual para quem já é
// cliente. O assessor registra no Hub; o servidor cria a tarefa na lista
// Leads & Oportunidades do ClickUp (espaço e pasta Comercial), na etapa
// "lead", com o campo "Serviço" preenchido. Quem guarda a oportunidade é
// o ClickUp: o Hub não tem tabela própria e lê a lista de volta (com
// cache) para mostrar o andamento. A tarefa chega ao cliente pelo campo
// "Clientes", a mesma regra das reuniões.
//
// IDs do ClickUp não entram no git (o repositório é público): a lista vem
// da configuração do servidor (CLICKUP_LISTA_OPORTUNIDADES) e os campos e
// as opções são achados pelo nome.

export type Categoria = "landing_page" | "audiovisual";

export interface InfoCategoria {
  valor: Categoria;
  rotulo: string;
  sobre: string;
}

/** As duas frentes de upsell estruturadas. */
export const CATEGORIAS: readonly InfoCategoria[] = [
  { valor: "landing_page", rotulo: "Landing page", sobre: "Uma página para uma campanha, um produto ou uma captação." },
  { valor: "audiovisual", rotulo: "Audiovisual", sobre: "Produção de vídeo e foto para uma campanha ou para o institucional." },
];

export const DESCRITIVO_MIN = 15;
export const DESCRITIVO_MAX = 2000;
/** Etapa em que a oportunidade entra no funil do comercial. */
export const STATUS_INICIAL = "lead";
export const CAMPO_SERVICO = "Serviço";
export const CAMPO_ASSESSOR = "Assessor de Marketing";

export function rotuloDaCategoria(c: Categoria): string {
  return CATEGORIAS.find((x) => x.valor === c)?.rotulo ?? c;
}

/** "Cliente Exemplo - Landing page": o mesmo cliente pode ter várias oportunidades na lista. */
export function nomeDaTarefa(cliente: string, categoria: Categoria): string {
  return `${cliente.trim()} - ${rotuloDaCategoria(categoria)}`;
}

const DATA = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Maceio",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});

export interface ContextoDaTarefa {
  cliente: string;
  categoria: Categoria;
  descritivo: string;
  registradoPor: string;
  /** assessor do cliente; vai na descrição e no campo "Assessor de Marketing" */
  assessor: string | null;
  quando: Date;
}

/** Descrição da tarefa: o descritivo de quem registrou e, embaixo, de onde veio. */
export function descricaoDaTarefa(c: ContextoDaTarefa): string {
  const origem = [`Cliente: ${c.cliente.trim()}`, `Serviço: ${rotuloDaCategoria(c.categoria)}`];
  if (c.assessor) origem.push(`Assessor: ${c.assessor.trim()}`);
  return [
    c.descritivo.trim(),
    "",
    "—",
    `Oportunidade de upsell registrada no Trilha Hub por ${c.registradoPor.trim()} em ${DATA.format(c.quando)}.`,
    origem.join(" · "),
  ].join("\n");
}

// ---------------------------------------------------------------
// o que chega do formulário e quem pode registrar
// ---------------------------------------------------------------

export interface NovaOportunidade {
  categoria: Categoria;
  clienteId: string;
  descritivo: string;
}

const RE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A action é um endpoint público: nada do que chega é confiado. */
export function validarOportunidade(entrada: unknown): NovaOportunidade {
  const e = (entrada && typeof entrada === "object" ? entrada : {}) as Record<string, unknown>;
  const categoria = CATEGORIAS.find((c) => c.valor === e.categoria)?.valor;
  if (!categoria) throw new Error("Escolha se é landing page ou audiovisual.");
  if (typeof e.clienteId !== "string" || !RE_UUID.test(e.clienteId)) throw new Error("Escolha o cliente.");
  const descritivo = typeof e.descritivo === "string" ? e.descritivo.trim() : "";
  if (descritivo.length < DESCRITIVO_MIN) {
    throw new Error(`Conte um pouco mais no descritivo: pelo menos ${DESCRITIVO_MIN} caracteres.`);
  }
  if (descritivo.length > DESCRITIVO_MAX) throw new Error(`O descritivo passou de ${DESCRITIVO_MAX} caracteres.`);
  return { categoria, clienteId: e.clienteId, descritivo };
}

export interface QuemRegistra {
  papel: Papel;
  id: string;
  assessorId: string | null;
}

export interface ClienteDaOportunidade {
  assessorId: string | null;
  /** `undefined` = o banco ainda não tem a coluna (antes da migration 0010) */
  coordenacaoId?: string | null;
  status: string;
}

/**
 * Quem cuida do cliente, a mesma regra de quem edita o cliente no banco:
 * - diretoria: qualquer cliente;
 * - coordenação: os clientes dela (clientes.coordenacao_id);
 * - assessor: só a própria carteira.
 */
function cuidaDoCliente(quem: QuemRegistra, cliente: ClienteDaOportunidade): boolean {
  if (quem.papel === "diretoria") return true;
  if (quem.papel === "coordenacao") return cliente.coordenacaoId === undefined || cliente.coordenacaoId === quem.id;
  return cliente.assessorId !== null && cliente.assessorId === quem.assessorId;
}

/**
 * Quem registra oportunidade para o cliente. O ClickUp não tem RLS, então
 * a trava é esta: quem cuida do cliente. Cliente que saiu não recebe
 * oportunidade de upsell.
 */
export function podeRegistrar(quem: QuemRegistra, cliente: ClienteDaOportunidade): boolean {
  return cliente.status !== "saiu" && cuidaDoCliente(quem, cliente);
}

/**
 * Quem apaga a oportunidade do Hub (no ClickUp ela continua): quem cuida de
 * algum dos clientes dela, mesmo de cliente que saiu (apagar é limpeza).
 * O banco confere a mesma regra em pode_ocultar_oportunidade (migration 0012).
 */
export function podeOcultar(quem: QuemRegistra, clientes: readonly ClienteDaOportunidade[]): boolean {
  return clientes.some((c) => cuidaDoCliente(quem, c));
}

/** Tira as oportunidades apagadas do Hub; no ClickUp elas continuam. */
export function semOcultas<T extends { id: string }>(ops: readonly T[], ocultas: ReadonlySet<string>): T[] {
  return ops.filter((o) => !ocultas.has(o.id));
}

// ---------------------------------------------------------------
// campos da lista do comercial
// ---------------------------------------------------------------

export interface OpcaoDoCampo {
  id: string;
  name?: string;
  orderindex?: number | string;
}

export interface CampoClickUp {
  id: string;
  name?: string;
  type?: string;
  type_config?: { options?: OpcaoDoCampo[] };
}

const COM_OPCOES = [CAMPO_SERVICO, CAMPO_ASSESSOR].map(normalizarNome);

/** O que fica em cache de cada campo: as opções só dos dois que o Hub usa (as do campo "Clientes" são nomes de clientes). */
export function enxugarCampo(c: CampoClickUp): CampoClickUp {
  const base: CampoClickUp = { id: c.id, name: c.name, type: c.type };
  if (!COM_OPCOES.includes(normalizarNome(c.name ?? ""))) return base;
  const options = (c.type_config?.options ?? []).map((o) => ({ id: o.id, name: o.name, orderindex: o.orderindex }));
  return { ...base, type_config: { options } };
}

/** Campo pelo nome, sem contar acento, caixa e espaços ("Serviço" = "servico"). Dois com o mesmo nome = nenhum. */
export function campoPorNome(campos: readonly CampoClickUp[], nome: string): CampoClickUp | null {
  const chave = normalizarNome(nome);
  const achados = campos.filter((c) => normalizarNome(c.name ?? "") === chave);
  return achados.length === 1 ? achados[0] : null;
}

function opcoesDe(campo: CampoClickUp | null): OpcaoDoCampo[] {
  return campo?.type_config?.options ?? [];
}

const PALAVRA_DA_CATEGORIA: Record<Categoria, string> = { landing_page: "landing", audiovisual: "audiovisual" };

/** Opção do campo "Serviço" para a categoria ("Landing Page/Website" é a da landing page). Ambígua = nenhuma. */
export function opcaoDoServico(campo: CampoClickUp | null, categoria: Categoria): string | null {
  const palavra = PALAVRA_DA_CATEGORIA[categoria];
  const achadas = opcoesDe(campo).filter((o) => normalizarNome(o.name ?? "").split(" ").includes(palavra));
  return achadas.length === 1 ? achadas[0].id : null;
}

/** O inverso: a categoria de uma opção do "Serviço". Os outros serviços (assessoria, CRM…) não são upsell daqui. */
export function categoriaDaOpcao(campo: CampoClickUp | null, opcaoId: string | null): Categoria | null {
  if (!opcaoId) return null;
  const alvo = opcaoId.toLowerCase();
  return CATEGORIAS.find((c) => opcaoDoServico(campo, c.valor)?.toLowerCase() === alvo)?.valor ?? null;
}

/** Opção do "Assessor de Marketing" com o nome do assessor; "(ex) Fulano" não casa com "Fulano". */
export function opcaoDoAssessor(campo: CampoClickUp | null, nome: string | null): string | null {
  if (!nome?.trim()) return null;
  const chave = normalizarNome(nome);
  const achadas = opcoesDe(campo).filter((o) => normalizarNome(o.name ?? "") === chave);
  return achadas.length === 1 ? achadas[0].id : null;
}

export function nomeDaOpcao(campo: CampoClickUp | null, opcaoId: string | null): string | null {
  if (!opcaoId) return null;
  const alvo = opcaoId.toLowerCase();
  return opcoesDe(campo).find((o) => o.id.toLowerCase() === alvo)?.name?.trim() || null;
}

export interface CamposDaLista {
  servico: CampoClickUp | null;
  assessor: CampoClickUp | null;
  /** o campo "Clientes" (CLICKUP_CAMPO_CLIENTES), quando a lista tem */
  clientesId: string | null;
}

export function camposDaLista(campos: readonly CampoClickUp[], campoClientes: string | null): CamposDaLista {
  return {
    servico: campoPorNome(campos, CAMPO_SERVICO),
    assessor: campoPorNome(campos, CAMPO_ASSESSOR),
    clientesId: campoClientes && campos.some((c) => c.id === campoClientes) ? campoClientes : null,
  };
}

/** Corpo do POST que cria a tarefa (nomes de campo da API do ClickUp). */
export interface TarefaNova {
  name: string;
  description: string;
  status: string;
  custom_fields: { id: string; value: string }[];
}

/**
 * A tarefa do comercial: "Cliente - Categoria", na etapa lead, com o
 * "Serviço" preenchido (sem ele, não envia). "Clientes" e "Assessor de
 * Marketing" vão quando dá para achar a opção certa; senão ficam vazios.
 */
export function montarTarefa(c: ContextoDaTarefa & { clienteOpcao: string | null }, campos: CamposDaLista): TarefaNova {
  const servico = opcaoDoServico(campos.servico, c.categoria);
  if (!campos.servico || !servico) {
    throw new Error(
      `A lista do comercial não tem a opção de ${rotuloDaCategoria(c.categoria).toLowerCase()} no campo Serviço. Avise a diretoria.`
    );
  }
  const custom_fields = [{ id: campos.servico.id, value: servico }];
  if (campos.clientesId && c.clienteOpcao) custom_fields.push({ id: campos.clientesId, value: c.clienteOpcao });
  const assessor = opcaoDoAssessor(campos.assessor, c.assessor);
  if (campos.assessor && assessor) custom_fields.push({ id: campos.assessor.id, value: assessor });
  return {
    name: nomeDaTarefa(c.cliente, c.categoria),
    description: descricaoDaTarefa(c),
    status: STATUS_INICIAL,
    custom_fields,
  };
}

// ---------------------------------------------------------------
// leitura de volta: o andamento de cada oportunidade
// ---------------------------------------------------------------

export interface TarefaDeOportunidade extends TarefaClickUp {
  date_created?: string | number | null;
}

/** Só o que o Hub mostra; é isso que fica em cache (sem descrição nem contato). */
export interface OportunidadeEnxuta {
  id: string;
  nome: string;
  url: string;
  status: { status: string; type?: string };
  /** criação em milissegundos */
  criadaEm: number | null;
  categoria: Categoria;
  clienteOpcao: string | null;
  /** nome da opção "Assessor de Marketing" */
  assessor: string | null;
}

/** Tarefas de outros serviços ficam de fora (null). */
export function enxugarOportunidade(t: TarefaDeOportunidade, campos: CamposDaLista): OportunidadeEnxuta | null {
  if (!campos.servico) return null;
  const categoria = categoriaDaOpcao(campos.servico, opcaoDaTarefa(t, campos.servico.id));
  if (!categoria) return null;
  const ms = Number(t.date_created);
  return {
    id: t.id,
    nome: t.name.trim(),
    url: t.url,
    status: { status: t.status.status, type: t.status.type },
    criadaEm: Number.isFinite(ms) && ms > 0 ? ms : null,
    categoria,
    clienteOpcao: campos.clientesId ? opcaoDaTarefa(t, campos.clientesId) : null,
    assessor: campos.assessor ? nomeDaOpcao(campos.assessor, opcaoDaTarefa(t, campos.assessor.id)) : null,
  };
}

export type Andamento = "andamento" | "fechada" | "encerrada";

/** Pelo tipo do status no ClickUp: "closed" é a venda fechada; "done" é perda, desqualificação ou espera. */
export function andamentoDe(status: { status: string; type?: string }): Andamento {
  if (status.type === "closed") return "fechada";
  if (status.type === "done") return "encerrada";
  return "andamento";
}

export const ROTULO_ANDAMENTO: Record<Andamento, string> = {
  andamento: "Em andamento",
  fechada: "Fechadas",
  encerrada: "Não avançaram",
};

const ROTULO_STATUS: Record<string, string> = {
  lead: "Lead",
  "proposta comercial": "Proposta comercial",
  "follow up": "Follow-up",
  contrato: "Contrato",
  fechamento: "Fechada",
  "stand by": "Em espera",
  desqualificado: "Desqualificada",
  perda: "Perdida",
};

/** O status do ClickUp como aparece no Hub. */
export function rotuloDoStatus(status: string): string {
  return ROTULO_STATUS[normalizarNome(status)] ?? capitalizar(status.trim());
}

export interface ResumoOportunidades {
  /** registradas no mês (data de criação, no fuso de Maceió) */
  noMes: number;
  andamento: number;
  fechadas: number;
  encerradas: number;
  total: number;
}

export function resumirOportunidades(
  ops: readonly Pick<OportunidadeEnxuta, "criadaEm" | "status">[],
  mes: string
): ResumoOportunidades {
  const r: ResumoOportunidades = { noMes: 0, andamento: 0, fechadas: 0, encerradas: 0, total: ops.length };
  for (const o of ops) {
    if (o.criadaEm !== null && mesDe(new Date(o.criadaEm)) === mes) r.noMes++;
    const a = andamentoDe(o.status);
    if (a === "andamento") r.andamento++;
    else if (a === "fechada") r.fechadas++;
    else r.encerradas++;
  }
  return r;
}

/** Registradas no período (data de criação), de `inicio` até antes de `fim`. */
export function registradasNoPeriodo(
  ops: readonly Pick<OportunidadeEnxuta, "criadaEm">[],
  periodo: { inicio: number; fim: number }
): number {
  return ops.filter((o) => o.criadaEm !== null && o.criadaEm >= periodo.inicio && o.criadaEm < periodo.fim).length;
}

export interface LinhaOportunidade<C> {
  oportunidade: OportunidadeEnxuta;
  clientes: C[];
}

/**
 * Cada oportunidade vai para os clientes da tela pela opção do campo
 * "Clientes" (dois clientes podem dividir uma opção). Sem cliente na
 * tela, fica de fora. As mais novas primeiro.
 */
export function vincularOportunidades<C extends { clickupClienteOpcao: string | null }>(
  ops: readonly OportunidadeEnxuta[],
  clientes: readonly C[]
): LinhaOportunidade<C>[] {
  const porOpcao = new Map<string, C[]>();
  for (const c of clientes) {
    const k = c.clickupClienteOpcao?.toLowerCase();
    if (k) porOpcao.set(k, [...(porOpcao.get(k) ?? []), c]);
  }
  return ops
    .flatMap((o) => {
      const cs = o.clienteOpcao ? porOpcao.get(o.clienteOpcao.toLowerCase()) : undefined;
      return cs?.length ? [{ oportunidade: o, clientes: cs }] : [];
    })
    .sort((a, b) => (b.oportunidade.criadaEm ?? 0) - (a.oportunidade.criadaEm ?? 0));
}

export interface ResumoDoAssessor extends ResumoOportunidades {
  assessor: string;
}

/** Conta por assessor para a gestão: quem mais registrou no mês primeiro. */
export function porAssessor(
  linhas: readonly { assessor: string; oportunidade: Pick<OportunidadeEnxuta, "criadaEm" | "status"> }[],
  mes: string
): ResumoDoAssessor[] {
  const grupos = new Map<string, Pick<OportunidadeEnxuta, "criadaEm" | "status">[]>();
  for (const l of linhas) grupos.set(l.assessor, [...(grupos.get(l.assessor) ?? []), l.oportunidade]);
  return [...grupos]
    .map(([assessor, ops]) => ({ assessor, ...resumirOportunidades(ops, mes) }))
    .sort((a, b) => b.noMes - a.noMes || b.total - a.total || a.assessor.localeCompare(b.assessor));
}
