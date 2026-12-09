import "server-only";

import { cache } from "react";
import { obterUsuarioAutenticado } from "@/lib/auth/sessao";
import type { Papel } from "@/lib/auth/sessao";
import { createClient } from "@/lib/supabase/server";
import { slugificar } from "@/lib/hub/texto";
import { type NotasCriterios, lerNotasCriterios } from "@/lib/hub/exigencia";
import type { MensagemDoGrupo } from "@/lib/hub/whatsapp";
import type { MensagemDeAtendimento } from "@/lib/hub/atendimento";

// Camada de dados do Hub (clientes, dossiês, liberações, conteúdos e
// diretório de pessoas). Mesma regra do repo do Coins: quem decide o
// que cada papel vê é o RLS do banco (migration 0007); aqui só se lê o
// que sobra depois do filtro e se traduz o erro numa mensagem legível.

type Supabase = Awaited<ReturnType<typeof createClient>>;
interface ErroSupabase {
  code?: string;
  message: string;
}

/** O banco ainda não recebeu a migration do Hub (tabela ou função ausente). */
export class MigracaoPendenteError extends Error {
  constructor() {
    super("O banco ainda não tem a atualização mais recente do Hub. Rode as migrations novas de supabase/migrations no Supabase.");
    this.name = "MigracaoPendenteError";
  }
}

function faltaMigracao(e: ErroSupabase): boolean {
  return (
    ["42P01", "42883", "PGRST202", "PGRST205"].includes(e.code ?? "") ||
    /does not exist|schema cache/i.test(e.message)
  );
}

function lancarSeErro(error: ErroSupabase | null): void {
  if (!error) return;
  if (faltaMigracao(error)) throw new MigracaoPendenteError();
  if (/row-level security|permission denied/i.test(error.message)) {
    throw new Error("Sem permissão para esta ação com o seu papel atual.");
  }
  throw new Error(error.message);
}

async function registrarLog(
  supabase: Supabase,
  params: { acao: string; entidade: string; entidadeId?: string | null; valorAnterior?: unknown; valorNovo?: unknown }
): Promise<void> {
  const usuario = await obterUsuarioAutenticado();
  const { error } = await supabase.from("log").insert({
    usuario_id: usuario?.id ?? null,
    acao: params.acao,
    entidade: params.entidade,
    entidade_id: params.entidadeId ?? null,
    valor_anterior: params.valorAnterior ?? null,
    valor_novo: params.valorNovo ?? null,
  });
  if (error) console.error("Falha ao gravar log:", error.message);
}

// ---------------------------------------------------------------
// clientes
// ---------------------------------------------------------------

export type StatusCliente = "ativo" | "pausado" | "saiu";
export type ChaveLink = "relatorio" | "otimizacao" | "checkin" | "recorrencia" | "funil";

export interface ClienteRow {
  id: string;
  slug: string;
  nome: string;
  status: StatusCliente;
  assessorId: string | null;
  assessorImportado: string | null;
  squad: string | null;
  pacote: string | null;
  nicho: string | null;
  frase: string | null;
  objetivo: string | null;
  pedeAtencao: boolean;
  pilotoAssistente: boolean;
  exigenciaPts: number | null;
  /** notas dos sete critérios (migration 0009); null quando só há o total */
  exigenciaCriterios: NotasCriterios | null;
  /**
   * Coordenadora do cliente (migration 0010). `undefined` = o banco ainda
   * não tem a coluna: aí a coordenação continua vindo do assessor.
   */
  coordenacaoId: string | null | undefined;
  /** opção do campo "Clientes" do ClickUp: é por ela que as tarefas chegam ao cliente */
  clickupClienteOpcao: string | null;
  links: Partial<Record<ChaveLink, string>>;
  dossieAbertoATodos: boolean;
  atualizadoEm: string;
}

interface ClienteDB {
  id: string;
  slug: string;
  nome: string;
  status: StatusCliente;
  assessor_id: string | null;
  assessor_importado: string | null;
  squad: string | null;
  pacote: string | null;
  nicho: string | null;
  frase: string | null;
  objetivo: string | null;
  pede_atencao: boolean;
  piloto_assistente: boolean;
  exigencia_pts: number | null;
  /** ausente antes da migration 0009 */
  exigencia_criterios?: unknown;
  /** ausente antes da migration 0010 */
  coordenacao_id?: string | null;
  clickup_cliente_opcao: string | null;
  links: Record<string, unknown> | null;
  dossie_aberto_a_todos: boolean;
  atualizado_em: string;
}

const CHAVES_LINK: ChaveLink[] = ["relatorio", "otimizacao", "checkin", "recorrencia", "funil"];

/** Só links http(s) passam — o campo é texto livre no banco. */
function linksSeguros(bruto: Record<string, unknown> | null): Partial<Record<ChaveLink, string>> {
  const out: Partial<Record<ChaveLink, string>> = {};
  for (const k of CHAVES_LINK) {
    const v = bruto?.[k];
    if (typeof v === "string" && /^https?:\/\//i.test(v)) out[k] = v;
  }
  return out;
}

function paraCliente(r: ClienteDB): ClienteRow {
  return {
    id: r.id,
    slug: r.slug,
    nome: r.nome,
    status: r.status,
    assessorId: r.assessor_id,
    assessorImportado: r.assessor_importado,
    squad: r.squad,
    pacote: r.pacote,
    nicho: r.nicho,
    frase: r.frase,
    objetivo: r.objetivo,
    pedeAtencao: r.pede_atencao,
    pilotoAssistente: r.piloto_assistente,
    exigenciaPts: r.exigencia_pts,
    exigenciaCriterios: lerNotasCriterios(r.exigencia_criterios),
    coordenacaoId: r.coordenacao_id,
    clickupClienteOpcao: r.clickup_cliente_opcao,
    links: linksSeguros(r.links),
    dossieAbertoATodos: r.dossie_aberto_a_todos,
    atualizadoEm: r.atualizado_em,
  };
}

/** Todos os clientes que a pessoa logada pode ver (o RLS filtra). */
export const listarClientes = cache(async (): Promise<ClienteRow[]> => {
  const supabase = await createClient();
  const { data, error } = await supabase.from("clientes").select("*").order("nome");
  lancarSeErro(error);
  return ((data ?? []) as ClienteDB[]).map(paraCliente);
});

/** Ids dos clientes que já têm dossiê escrito (entre os visíveis). */
export const clientesComDossie = cache(async (): Promise<Set<string>> => {
  const supabase = await createClient();
  const { data, error } = await supabase.from("dossies").select("cliente_id");
  lancarSeErro(error);
  return new Set(((data ?? []) as { cliente_id: string }[]).map((d) => d.cliente_id));
});

export interface DossieRow {
  clienteId: string;
  conteudoMd: string;
  versao: number;
  atualizadoEm: string;
}

// cache: a página do cliente e o título da aba pedem o mesmo cliente
export const obterClientePorSlug = cache(async function obterClientePorSlug(
  slug: string
): Promise<{ cliente: ClienteRow; dossie: DossieRow | null } | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("clientes").select("*").eq("slug", slug).maybeSingle();
  lancarSeErro(error);
  if (!data) return null;
  const cliente = paraCliente(data as ClienteDB);

  const d = await supabase
    .from("dossies")
    .select("cliente_id, conteudo_md, versao, atualizado_em")
    .eq("cliente_id", cliente.id)
    .maybeSingle();
  lancarSeErro(d.error);
  const dossie = d.data
    ? {
        clienteId: d.data.cliente_id as string,
        conteudoMd: d.data.conteudo_md as string,
        versao: d.data.versao as number,
        atualizadoEm: d.data.atualizado_em as string,
      }
    : null;
  return { cliente, dossie };
});

export interface PatchCliente {
  nome?: string;
  status?: StatusCliente;
  assessorId?: string | null;
  squad?: string | null;
  pacote?: string | null;
  nicho?: string | null;
  frase?: string | null;
  objetivo?: string | null;
  pedeAtencao?: boolean;
  exigenciaPts?: number | null;
  exigenciaCriterios?: NotasCriterios | null;
  coordenacaoId?: string | null;
  clickupClienteOpcao?: string | null;
  links?: Partial<Record<ChaveLink, string>>;
}

export async function atualizarCliente(id: string, patch: PatchCliente): Promise<void> {
  const supabase = await createClient();
  const db: Record<string, unknown> = {};
  if (patch.nome !== undefined) db.nome = patch.nome.trim();
  if (patch.status !== undefined) db.status = patch.status;
  if (patch.assessorId !== undefined) db.assessor_id = patch.assessorId;
  if (patch.squad !== undefined) db.squad = patch.squad;
  if (patch.pacote !== undefined) db.pacote = patch.pacote;
  if (patch.nicho !== undefined) db.nicho = patch.nicho;
  if (patch.frase !== undefined) db.frase = patch.frase;
  if (patch.objetivo !== undefined) db.objetivo = patch.objetivo;
  if (patch.pedeAtencao !== undefined) db.pede_atencao = patch.pedeAtencao;
  if (patch.exigenciaPts !== undefined) db.exigencia_pts = patch.exigenciaPts;
  if (patch.exigenciaCriterios !== undefined) db.exigencia_criterios = patch.exigenciaCriterios;
  if (patch.coordenacaoId !== undefined) db.coordenacao_id = patch.coordenacaoId;
  if (patch.clickupClienteOpcao !== undefined) db.clickup_cliente_opcao = patch.clickupClienteOpcao;
  if (patch.links !== undefined) db.links = linksSeguros(patch.links as Record<string, unknown>);

  // `.select()` devolve as linhas afetadas: zero linhas = o RLS barrou.
  const { data, error } = await supabase.from("clientes").update(db).eq("id", id).select("id");
  lancarSeErro(error);
  if (!data?.length) throw new Error("Sem permissão para editar este cliente.");
  await registrarLog(supabase, { acao: "atualizar_cliente", entidade: "cliente", entidadeId: id, valorNovo: patch });
}

/**
 * Passa os clientes ativos e pausados de um assessor para outro (os que
 * saíram ficam com quem os atendeu, como histórico). O gatilho da migration
 * 0007 fecha o vínculo antigo e abre o novo em clientes_historico_assessor.
 * Devolve quantos clientes mudaram.
 */
export async function transferirCarteira(deAssessorId: string, paraAssessorId: string): Promise<number> {
  if (deAssessorId === paraAssessorId) throw new Error("Escolha outro assessor para receber a carteira.");
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("clientes")
    .update({ assessor_id: paraAssessorId })
    .eq("assessor_id", deAssessorId)
    .in("status", ["ativo", "pausado"])
    .select("id");
  lancarSeErro(error);
  const ids = (data ?? []).map((r) => (r as { id: string }).id);
  await registrarLog(supabase, {
    acao: "transferir_carteira",
    entidade: "assessor",
    entidadeId: deAssessorId,
    valorNovo: { para: paraAssessorId, clientes: ids },
  });
  return ids.length;
}

/** Quantos clientes ativos ou pausados o assessor tem (a carteira que precisa de dono antes de arquivar). */
export async function contarCarteira(assessorId: string): Promise<number> {
  const supabase = await createClient();
  const { count, error } = await supabase
    .from("clientes")
    .select("id", { count: "exact", head: true })
    .eq("assessor_id", assessorId)
    .in("status", ["ativo", "pausado"]);
  lancarSeErro(error);
  return count ?? 0;
}

/**
 * Grava a nota de exigência pelos sete critérios (total + notas). O log
 * guarda a nota anterior e a nova: é o histórico de revisões da carteira.
 */
export async function avaliarExigencia(id: string, notas: NotasCriterios, pts: number): Promise<void> {
  const supabase = await createClient();
  // nota anterior só para o log; se a leitura falhar, a gravação decide
  const { data: antes } = await supabase
    .from("clientes")
    .select("exigencia_pts, exigencia_criterios")
    .eq("id", id)
    .maybeSingle<{ exigencia_pts: number | null; exigencia_criterios: unknown }>();
  const { data, error } = await supabase
    .from("clientes")
    .update({ exigencia_pts: pts, exigencia_criterios: notas })
    .eq("id", id)
    .select("id");
  lancarSeErro(error);
  if (!data?.length) throw new Error("Sem permissão para avaliar este cliente.");
  await registrarLog(supabase, {
    acao: "avaliar_exigencia",
    entidade: "cliente",
    entidadeId: id,
    valorAnterior: antes ? { pts: antes.exigencia_pts, criterios: antes.exigencia_criterios ?? null } : null,
    valorNovo: { pts, criterios: notas },
  });
}

export async function salvarDossie(clienteId: string, conteudoMd: string): Promise<void> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("dossies")
    .upsert({ cliente_id: clienteId, conteudo_md: conteudoMd }, { onConflict: "cliente_id" })
    .select("versao");
  lancarSeErro(error);
  if (!data?.length) throw new Error("Sem permissão para editar este dossiê.");
  await registrarLog(supabase, {
    acao: "salvar_dossie",
    entidade: "cliente",
    entidadeId: clienteId,
    valorNovo: { versao: data[0].versao },
  });
}

// ---------------------------------------------------------------
// criar e excluir clientes (quem pode: RLS da migration 0007 —
// gestão cria na própria carteira; só a diretoria exclui)
// ---------------------------------------------------------------

export interface NovoCliente {
  nome: string;
  assessorId: string | null;
  status: StatusCliente;
  squad: string | null;
  pacote: string | null;
  nicho: string | null;
  frase: string | null;
  exigenciaPts: number | null;
}

/** "novo" é a página de cadastro: nenhum cliente pode ter esse endereço. */
// endereços de páginas que moram em /clientes/… e não podem virar cliente
const SLUGS_RESERVADOS = new Set(["novo", "clickup"]);

export async function criarCliente(novo: NovoCliente): Promise<{ id: string; slug: string }> {
  const supabase = await createClient();
  const base = slugificar(novo.nome) || "cliente";
  for (let n = 1; n <= 20; n++) {
    const slug = n === 1 && !SLUGS_RESERVADOS.has(base) ? base : `${base}-${n}`;
    // O id nasce aqui e o insert não pede a linha de volta: a regra de
    // leitura (pode_ver_cliente) consulta a própria tabela e não enxerga,
    // na mesma instrução, a linha recém-criada.
    const id = crypto.randomUUID();
    const { error } = await supabase.from("clientes").insert({
      id,
      slug,
      nome: novo.nome,
      status: novo.status,
      assessor_id: novo.assessorId,
      squad: novo.squad,
      pacote: novo.pacote,
      nicho: novo.nicho,
      frase: novo.frase,
      exigencia_pts: novo.exigenciaPts,
    });
    // endereço já usado (às vezes por um cliente que esta pessoa não enxerga): tenta o próximo
    if (error?.code === "23505") continue;
    if (error?.code === "42501") throw new Error("Sem permissão para criar cliente nessa carteira.");
    lancarSeErro(error);
    const criado = { id, slug };
    await registrarLog(supabase, {
      acao: "criar_cliente",
      entidade: "cliente",
      entidadeId: criado.id,
      valorNovo: { nome: novo.nome, slug: criado.slug, status: novo.status },
    });
    return criado;
  }
  throw new Error("Não deu para gerar um endereço para esse cliente. Tente um nome um pouco diferente.");
}

export async function excluirCliente(id: string): Promise<{ nome: string }> {
  const supabase = await createClient();
  // o dossiê, as versões, as liberações e o histórico saem junto (on delete cascade)
  const { data, error } = await supabase.from("clientes").delete().eq("id", id).select("id, nome, slug");
  lancarSeErro(error);
  if (!data?.length) throw new Error("Só a diretoria exclui clientes.");
  const excluido = data[0] as { id: string; nome: string; slug: string };
  await registrarLog(supabase, {
    acao: "excluir_cliente",
    entidade: "cliente",
    entidadeId: id,
    valorAnterior: { nome: excluido.nome, slug: excluido.slug },
  });
  return { nome: excluido.nome };
}

// ---------------------------------------------------------------
// liberação de dossiês (só diretoria escreve — RLS)
// ---------------------------------------------------------------

export async function listarLiberacoes(clienteId: string): Promise<string[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("dossie_liberacoes").select("assessor_id").eq("cliente_id", clienteId);
  lancarSeErro(error);
  return ((data ?? []) as { assessor_id: string }[]).map((l) => l.assessor_id);
}

export async function definirLiberacoes(
  clienteId: string,
  assessorIds: string[],
  abertoATodos: boolean
): Promise<void> {
  const supabase = await createClient();
  const anteriores = await listarLiberacoes(clienteId);
  const sair = anteriores.filter((a) => !assessorIds.includes(a));
  const entrar = assessorIds.filter((a) => !anteriores.includes(a));

  if (sair.length) {
    const { error } = await supabase
      .from("dossie_liberacoes")
      .delete()
      .eq("cliente_id", clienteId)
      .in("assessor_id", sair);
    lancarSeErro(error);
  }
  if (entrar.length) {
    const { error } = await supabase
      .from("dossie_liberacoes")
      .insert(entrar.map((assessorId) => ({ cliente_id: clienteId, assessor_id: assessorId })));
    lancarSeErro(error);
  }
  const { data, error } = await supabase
    .from("clientes")
    .update({ dossie_aberto_a_todos: abertoATodos })
    .eq("id", clienteId)
    .select("id");
  lancarSeErro(error);
  if (!data?.length) throw new Error("Sem permissão para liberar este dossiê.");

  await registrarLog(supabase, {
    acao: "liberar_dossie",
    entidade: "cliente",
    entidadeId: clienteId,
    valorAnterior: { assessorIds: anteriores },
    valorNovo: { assessorIds, abertoATodos },
  });
}

// ---------------------------------------------------------------
// diretório (nomes de quem está ativo — sem nível nem saldo)
// ---------------------------------------------------------------

export interface PessoaDiretorio {
  id: string;
  nome: string;
  cargo: string | null;
  papel: Papel;
  assessorId: string | null;
}

export const diretorioAssessores = cache(async (): Promise<{ id: string; nome: string }[]> => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("diretorio_assessores");
  lancarSeErro(error);
  return (data ?? []) as { id: string; nome: string }[];
});

export const diretorioPessoas = cache(async (): Promise<PessoaDiretorio[]> => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("diretorio_pessoas");
  lancarSeErro(error);
  return ((data ?? []) as { id: string; nome: string; cargo: string | null; papel: Papel; assessor_id: string | null }[]).map(
    (p) => ({ id: p.id, nome: p.nome, cargo: p.cargo, papel: p.papel, assessorId: p.assessor_id })
  );
});

// ---------------------------------------------------------------
// ClickUp: opções do campo "Clientes" (migration 0011)
// ---------------------------------------------------------------

export interface OpcaoClickUpRow {
  id: string;
  nome: string;
}

/** Opções do campo "Clientes" do ClickUp, em ordem de nome. Só a gestão lê. */
export const listarOpcoesClickUp = cache(async (): Promise<OpcaoClickUpRow[]> => {
  const supabase = await createClient();
  const { data, error } = await supabase.from("clickup_opcoes_clientes").select("id, nome");
  lancarSeErro(error);
  return ((data ?? []) as OpcaoClickUpRow[])
    .map((o) => ({ id: o.id, nome: o.nome.trim() }))
    .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
});

/**
 * Guarda no banco as opções novas ou renomeadas do campo "Clientes" (lidas
 * do ClickUp). Só a diretoria escreve nessa tabela (RLS da migration 0011);
 * para a coordenação a gravação é recusada e a tela segue com a leitura do
 * ClickUp. Devolve se gravou.
 */
export async function guardarOpcoesClickUp(opcoes: { id: string; nome: string; ordem?: number | null }[]): Promise<boolean> {
  if (opcoes.length === 0) return true;
  const supabase = await createClient();
  const { error } = await supabase.from("clickup_opcoes_clientes").upsert(
    opcoes.map((o) => ({ id: o.id, nome: o.nome, ordem: o.ordem ?? null, atualizado_em: new Date().toISOString() })),
    { onConflict: "id" }
  );
  return !error;
}

// ---------------------------------------------------------------
// oportunidades de upsell apagadas do Hub (no ClickUp continuam)
// ---------------------------------------------------------------

/**
 * IDs das tarefas do ClickUp que o Hub não mostra mais. Antes da migration
 * 0012 a tabela não existe e nada foi apagado: devolve vazio, para as telas
 * seguirem de pé. São poucas linhas (bem abaixo do teto de 1000 por leitura).
 */
export const listarOportunidadesOcultas = cache(async (): Promise<Set<string>> => {
  const supabase = await createClient();
  const { data, error } = await supabase.from("oportunidades_ocultas").select("tarefa_id");
  if (error && faltaMigracao(error)) return new Set();
  lancarSeErro(error);
  return new Set(((data ?? []) as { tarefa_id: string }[]).map((r) => r.tarefa_id));
});

/** Apaga a oportunidade do Hub. O RLS confere que a pessoa cuida do cliente. */
export async function ocultarOportunidade(tarefaId: string, clienteId: string): Promise<void> {
  const supabase = await createClient();
  const { error } = await supabase.from("oportunidades_ocultas").insert({ tarefa_id: tarefaId, cliente_id: clienteId });
  if (error?.code === "23505") return; // já estava apagada
  lancarSeErro(error);
}

/**
 * Quem coordena cada assessor (nomes). A coordenação de um cliente é a
 * do assessor dele (briefing do Hub §7). A diretoria vê todos os vínculos;
 * a coordenação, pelo RLS, só os próprios.
 */
export const coordenacaoPorAssessor = cache(async (): Promise<Map<string, string[]>> => {
  const supabase = await createClient();
  const [vinculos, pessoas] = await Promise.all([
    supabase.from("coordenacoes_assessores").select("usuario_id, assessor_id"),
    diretorioPessoas(),
  ]);
  lancarSeErro(vinculos.error);
  const nomeDe = new Map(pessoas.filter((p) => p.papel === "coordenacao").map((p) => [p.id, p.nome]));
  const out = new Map<string, string[]>();
  for (const v of (vinculos.data ?? []) as { usuario_id: string; assessor_id: string }[]) {
    const nome = nomeDe.get(v.usuario_id);
    if (nome) out.set(v.assessor_id, [...(out.get(v.assessor_id) ?? []), nome].sort((a, b) => a.localeCompare(b)));
  }
  return out;
});

/**
 * As coordenadoras de cada assessor pelo vínculo do Coins (Gestão →
 * Usuários), com id e nome. A aba Assessores usa para pôr no squad quem
 * ainda não tem cliente ativo. Mesmo RLS de coordenacaoPorAssessor.
 */
export const coordenadorasDosAssessores = cache(async (): Promise<Map<string, { id: string; nome: string | null }[]>> => {
  const supabase = await createClient();
  const [vinculos, pessoas] = await Promise.all([
    supabase.from("coordenacoes_assessores").select("usuario_id, assessor_id"),
    diretorioPessoas(),
  ]);
  lancarSeErro(vinculos.error);
  const nomeDe = new Map(pessoas.map((p) => [p.id, p.nome]));
  const out = new Map<string, { id: string; nome: string | null }[]>();
  for (const v of (vinculos.data ?? []) as { usuario_id: string; assessor_id: string }[]) {
    out.set(v.assessor_id, [...(out.get(v.assessor_id) ?? []), { id: v.usuario_id, nome: nomeDe.get(v.usuario_id) ?? null }]);
  }
  return out;
});

export async function atualizarPessoa(
  usuarioId: string,
  patch: { nome?: string | null; cargo?: string | null; clickupUserId?: number | null; telefone?: string | null }
): Promise<void> {
  const supabase = await createClient();
  const db: Record<string, unknown> = {};
  if (patch.nome !== undefined) db.nome = patch.nome?.trim() || null;
  if (patch.cargo !== undefined) db.cargo = patch.cargo?.trim() || null;
  if (patch.clickupUserId !== undefined) db.clickup_user_id = patch.clickupUserId;
  if (patch.telefone !== undefined) db.telefone = patch.telefone?.trim() || null;
  const { data, error } = await supabase.from("usuarios").update(db).eq("id", usuarioId).select("id");
  lancarSeErro(error);
  if (!data?.length) throw new Error("Sem permissão para editar esta pessoa.");
  await registrarLog(supabase, { acao: "atualizar_pessoa", entidade: "usuario", entidadeId: usuarioId, valorNovo: patch });
}

// ---------------------------------------------------------------
// conteúdos (Trilha do Assessor)
// ---------------------------------------------------------------

export interface ConteudoRow {
  id: string;
  slug: string;
  secao: string;
  ordem: number;
  etapa: string | null;
  titulo: string;
  resumo: string | null;
  corpoMd: string;
  publicado: boolean;
  /** só diretoria e coordenação leem (migration 0013); o assessor nem recebe a linha */
  soGestao: boolean;
  atualizadoEm: string;
}

interface ConteudoDB {
  id: string;
  slug: string;
  secao: string;
  ordem: number;
  etapa: string | null;
  titulo: string;
  resumo: string | null;
  corpo_md: string;
  publicado: boolean;
  /** ausente até a migration 0013 rodar */
  so_gestao?: boolean | null;
  atualizado_em: string;
}

function paraConteudo(r: ConteudoDB): ConteudoRow {
  return {
    id: r.id,
    slug: r.slug,
    secao: r.secao,
    ordem: r.ordem,
    etapa: r.etapa,
    titulo: r.titulo,
    resumo: r.resumo,
    corpoMd: r.corpo_md,
    publicado: r.publicado,
    soGestao: r.so_gestao === true,
    atualizadoEm: r.atualizado_em,
  };
}

export const listarConteudos = cache(async (secao = "trilha"): Promise<ConteudoRow[]> => {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("conteudos")
    .select("*")
    .eq("secao", secao)
    .order("ordem")
    .order("titulo");
  lancarSeErro(error);
  return ((data ?? []) as ConteudoDB[]).map(paraConteudo);
});

export const obterConteudo = cache(async function obterConteudo(slug: string): Promise<ConteudoRow | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("conteudos").select("*").eq("slug", slug).maybeSingle();
  lancarSeErro(error);
  return data ? paraConteudo(data as ConteudoDB) : null;
});

export async function salvarConteudo(
  id: string,
  patch: {
    titulo?: string;
    resumo?: string | null;
    etapa?: string | null;
    corpoMd?: string;
    publicado?: boolean;
    soGestao?: boolean;
  }
): Promise<void> {
  const supabase = await createClient();
  const db: Record<string, unknown> = {};
  if (patch.titulo !== undefined) db.titulo = patch.titulo.trim();
  if (patch.resumo !== undefined) db.resumo = patch.resumo;
  if (patch.etapa !== undefined) db.etapa = patch.etapa;
  if (patch.corpoMd !== undefined) db.corpo_md = patch.corpoMd;
  if (patch.publicado !== undefined) db.publicado = patch.publicado;
  if (patch.soGestao !== undefined) db.so_gestao = patch.soGestao;
  const { data, error } = await supabase.from("conteudos").update(db).eq("id", id).select("id");
  lancarSeErro(error);
  if (!data?.length) throw new Error("Sem permissão para editar este conteúdo.");
  await registrarLog(supabase, {
    acao: "salvar_conteudo",
    entidade: "conteudo",
    entidadeId: id,
    valorNovo: { ...patch, corpoMd: patch.corpoMd ? `${patch.corpoMd.length} caracteres` : undefined },
  });
}

/** Pares (cliente, assessor) liberados que a pessoa pode ler — assessor só vê os dele (RLS). */
export const listarTodasLiberacoes = cache(async (): Promise<{ clienteId: string; assessorId: string }[]> => {
  const supabase = await createClient();
  const { data, error } = await supabase.from("dossie_liberacoes").select("cliente_id, assessor_id");
  lancarSeErro(error);
  return ((data ?? []) as { cliente_id: string; assessor_id: string }[]).map((l) => ({
    clienteId: l.cliente_id,
    assessorId: l.assessor_id,
  }));
});

/** Texto dos dossiês de vários clientes de uma vez (para a rotina do dia). */
export async function obterDossiesDe(clienteIds: string[]): Promise<Map<string, string>> {
  if (clienteIds.length === 0) return new Map();
  const supabase = await createClient();
  const { data, error } = await supabase.from("dossies").select("cliente_id, conteudo_md").in("cliente_id", clienteIds);
  lancarSeErro(error);
  return new Map(((data ?? []) as { cliente_id: string; conteudo_md: string }[]).map((d) => [d.cliente_id, d.conteudo_md]));
}

// ---------------------------------------------------------------
// remover e restaurar usuários (migration 0008) — a regra (quem pode,
// apagar de vez ou só arquivar) vive nas funções do banco
// ---------------------------------------------------------------

export type ModoRemocao = "excluido" | "arquivado";

export async function removerUsuario(usuarioId: string): Promise<ModoRemocao> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("remover_usuario", { usuario_id_alvo: usuarioId });
  lancarSeErro(error);
  return data === "arquivado" ? "arquivado" : "excluido";
}

export async function restaurarUsuario(usuarioId: string): Promise<void> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("restaurar_usuario", { usuario_id_alvo: usuarioId });
  lancarSeErro(error);
}

// ---------------------------------------------------------------
// Tarefas do ClickUp no Início
// ---------------------------------------------------------------

/**
 * "ID do ClickUp" da pessoa ligada ao assessor, em Usuários. O RLS só deixa
 * ler a própria linha (e a diretoria, todas); sem acesso ou sem ID, volta
 * null e o Hub acha a pessoa pelo nome entre os membros do ClickUp.
 */
export const clickupDoAssessor = cache(async (assessorId: string): Promise<number | null> => {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("usuarios")
    .select("clickup_user_id")
    .eq("assessor_id", assessorId)
    .not("clickup_user_id", "is", null)
    .limit(1);
  if (error) return null;
  const valor = Number((data?.[0] as { clickup_user_id?: number | string | null } | undefined)?.clickup_user_id);
  return Number.isFinite(valor) && valor > 0 ? valor : null;
});

/**
 * O "ID do ClickUp" de cada assessor que tem a pessoa ligada em Usuários,
 * para a aba Assessores. Mesma regra de leitura de clickupDoAssessor: quem
 * não vem aqui é achado pelo nome entre os membros do ClickUp.
 */
export const clickupDosAssessores = cache(async (): Promise<Map<string, number>> => {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("usuarios")
    .select("assessor_id, clickup_user_id")
    .not("assessor_id", "is", null)
    .not("clickup_user_id", "is", null);
  if (error) return new Map();
  const ids = new Map<string, number>();
  for (const linha of (data ?? []) as { assessor_id: string | null; clickup_user_id: number | string | null }[]) {
    const valor = Number(linha.clickup_user_id);
    if (linha.assessor_id && Number.isFinite(valor) && valor > 0 && !ids.has(linha.assessor_id)) ids.set(linha.assessor_id, valor);
  }
  return ids;
});

// ---------------------------------------------------------------
// WhatsApp da Trilha (migration 0015): grupos ligados a clientes, quem
// fala nos grupos e o aviso da Uazapi com as mensagens
// ---------------------------------------------------------------

export interface GrupoLigadoRow {
  id: string;
  nome: string | null;
  clienteId: string | null;
  naoEDeCliente: boolean;
}

/** Os vínculos de grupo salvos. Só a gestão lê. */
export async function listarGruposLigados(): Promise<GrupoLigadoRow[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("whatsapp_grupos").select("id, nome, cliente_id, nao_e_de_cliente");
  lancarSeErro(error);
  return ((data ?? []) as { id: string; nome: string | null; cliente_id: string | null; nao_e_de_cliente: boolean }[]).map(
    (g) => ({ id: g.id, nome: g.nome, clienteId: g.cliente_id, naoEDeCliente: g.nao_e_de_cliente })
  );
}

/**
 * Liga um grupo a um cliente, marca como "não é de cliente" ou desfaz o
 * vínculo (escolha null). Quem cuida das mensagens já guardadas é o banco
 * (migration 0015): grupo que deixa de ser de cliente perde as mensagens,
 * e grupo que passa para outro cliente leva as mensagens junto.
 */
export async function salvarGrupoLigado(
  grupo: { id: string; nome: string },
  escolha: { clienteId: string } | "nao-e-de-cliente" | null
): Promise<void> {
  const supabase = await createClient();
  const usuario = await obterUsuarioAutenticado();
  if (escolha === null) {
    const { error } = await supabase.from("whatsapp_grupos").delete().eq("id", grupo.id);
    lancarSeErro(error);
  } else {
    const { error } = await supabase.from("whatsapp_grupos").upsert({
      id: grupo.id,
      nome: grupo.nome,
      cliente_id: escolha === "nao-e-de-cliente" ? null : escolha.clienteId,
      nao_e_de_cliente: escolha === "nao-e-de-cliente",
      atualizado_por: usuario?.id ?? null,
      atualizado_em: new Date().toISOString(),
    });
    lancarSeErro(error);
  }
  await registrarLog(supabase, {
    acao: "vincular_grupo_whatsapp",
    entidade: "whatsapp_grupo",
    valorNovo: {
      grupo: grupo.nome,
      cliente_id: escolha && escolha !== "nao-e-de-cliente" ? escolha.clienteId : null,
      nao_e_de_cliente: escolha === "nao-e-de-cliente",
    },
  });
}

export interface RemetenteRow {
  id: string;
  nome: string | null;
  telefone: string | null;
  usuarioId: string | null;
  /** ligado sozinho pelo WhatsApp cadastrado em Usuários (não por alguém da gestão) */
  ligadoPeloNumero: boolean;
  vistoEm: string;
}

/** Quem já falou nos grupos ligados, do mais recente para o mais antigo. */
export async function listarRemetentesWhatsApp(): Promise<RemetenteRow[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("whatsapp_remetentes")
    .select("id, nome, telefone, usuario_id, ligado_pelo_numero, visto_em")
    .order("visto_em", { ascending: false })
    .limit(500);
  lancarSeErro(error);
  return (
    (data ?? []) as {
      id: string;
      nome: string | null;
      telefone: string | null;
      usuario_id: string | null;
      ligado_pelo_numero: boolean;
      visto_em: string;
    }[]
  ).map((r) => ({
    id: r.id,
    nome: r.nome,
    telefone: r.telefone,
    usuarioId: r.usuario_id,
    ligadoPeloNumero: r.ligado_pelo_numero,
    vistoEm: r.visto_em,
  }));
}

/** A gestão marca quem é da Trilha (usuarioId) ou desfaz (null). */
export async function marcarRemetenteWhatsApp(remetenteId: string, usuarioId: string | null): Promise<void> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("whatsapp_remetentes")
    .update({ usuario_id: usuarioId, ligado_pelo_numero: false })
    .eq("id", remetenteId)
    .select("id");
  lancarSeErro(error);
  if (!data?.length) throw new Error("Sem permissão para marcar esta pessoa.");
}

export type ResultadoAvisoWhatsApp = "gravado" | "chave-invalida" | "nao-configurado";

/**
 * Repassa ao banco as mensagens de grupo de um aviso da Uazapi, já
 * traduzidas (lerAvisoUazapi). Quem confere o token da instância e escolhe
 * o que guardar é a função receber_mensagens_whatsapp (migration 0015): só
 * mensagens de grupos ligados a um cliente entram.
 */
export async function receberMensagensWhatsApp(
  token: string,
  mensagens: MensagemDoGrupo[]
): Promise<ResultadoAvisoWhatsApp> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("receber_mensagens_whatsapp", { chave: token, mensagens });
  if (!error) return "gravado";
  if (error.code === "28000") return "chave-invalida";
  if (faltaMigracao(error) || error.code === "P0001") return "nao-configurado";
  throw new Error(error.message);
}

// ---------------------------------------------------------------
// atendimento no WhatsApp: SLA e contato proativo (migration 0016)
// ---------------------------------------------------------------

export type LeituraAtendimento =
  | { ok: true; mensagens: MensagemDeAtendimento[]; grupoDesde: Map<string, number> }
  | { ok: false; motivo: "migracao" };

/**
 * As mensagens dos grupos dos clientes entre `desde` e `ate`, já com quem
 * falou (cliente, Trilha ou automação; para a Trilha, o assessor da pessoa),
 * e desde quando cada cliente tem grupo ligado. O texto não sai do banco.
 * O RLS só deixa ler os clientes que a pessoa pode ver.
 */
export async function lerAtendimento(clienteIds: readonly string[], desde: number, ate: number): Promise<LeituraAtendimento> {
  if (clienteIds.length === 0) return { ok: true, mensagens: [], grupoDesde: new Map() };
  const supabase = await createClient();
  const grupos = await supabase.rpc("grupos_whatsapp_dos_clientes");
  if (grupos.error) {
    if (faltaMigracao(grupos.error)) return { ok: false, motivo: "migracao" };
    lancarSeErro(grupos.error);
  }
  const quero = new Set(clienteIds);
  const grupoDesde = new Map<string, number>();
  for (const g of (grupos.data ?? []) as { cliente_id: string; desde: string }[]) {
    if (quero.has(g.cliente_id)) grupoDesde.set(g.cliente_id, Date.parse(g.desde));
  }
  const comGrupo = [...grupoDesde.keys()];
  if (comGrupo.length === 0) return { ok: true, mensagens: [], grupoDesde };

  const [remetentes, pessoas] = await Promise.all([listarRemetentesWhatsApp(), diretorioPessoas().catch(() => [])]);
  const assessorDaPessoa = new Map(pessoas.map((p) => [p.id, p.assessorId]));
  const daTrilha = new Map(remetentes.filter((r) => r.usuarioId).map((r) => [r.id, r.usuarioId as string]));

  type Linha = { cliente_id: string; remetente: string | null; do_numero_da_trilha: boolean; enviada_pela_api: boolean; quando: string };
  const linhas: Linha[] = [];
  for (let de = 0; de < 50_000; de += 1000) {
    const { data, error } = await supabase
      .from("whatsapp_mensagens")
      .select("cliente_id, remetente, do_numero_da_trilha, enviada_pela_api, quando")
      .in("cliente_id", comGrupo)
      .gte("quando", new Date(desde).toISOString())
      .lt("quando", new Date(ate).toISOString())
      .order("quando")
      .range(de, de + 999);
    lancarSeErro(error);
    linhas.push(...((data ?? []) as Linha[]));
    if (!data || data.length < 1000) break;
  }

  const mensagens: MensagemDeAtendimento[] = linhas.map((l) => {
    const usuario = l.remetente ? daTrilha.get(l.remetente) : undefined;
    const quem = l.enviada_pela_api ? "automacao" : usuario || l.do_numero_da_trilha ? "trilha" : "cliente";
    return {
      cliente: l.cliente_id,
      quando: Date.parse(l.quando),
      quem,
      assessorDoRemetente: usuario ? (assessorDaPessoa.get(usuario) ?? null) : null,
    };
  });
  return { ok: true, mensagens, grupoDesde };
}
