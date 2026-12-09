"use server";

import { revalidatePath, revalidateTag } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import * as hub from "@/lib/data/hub";
import { COOKIE_MODO, COOKIE_VER_COMO, type Modo, paginaInicial } from "@/lib/hub/navegacao";
import { aplicarRespostas, statusDoCadastro, validarRespostas } from "@/lib/hub/formulario-dossie";
import { pontosDosCriterios, validarNotasCriterios } from "@/lib/hub/exigencia";
import { obterSessao } from "@/lib/auth/sessao";
import { atualizarAssessor, criarAssessor } from "@/lib/data/repo";
import { NIVEIS } from "@/lib/trilhacoins";
import {
  TAG_OPORTUNIDADES,
  TAG_REUNIOES,
  buscarOportunidades,
  criarOportunidadeNoClickUp,
  esquecerOpcoesDoCampoClientes,
} from "@/lib/data/clickup";
import { podeOcultar, podeRegistrar, validarOportunidade, vincularOportunidades } from "@/lib/hub/oportunidades";
import { esquecerGruposDoWhatsApp } from "@/lib/data/whatsapp";
import { chaveDoTelefone } from "@/lib/hub/whatsapp";

// Server Actions do Hub. São endpoints públicos: validam a forma do que
// chega e devolvem { ok } previsível; quem decide se a pessoa PODE é o
// RLS do banco (migration 0007) — aqui não há regra de permissão.

type Resultado = { ok: true } | { ok: false; erro: string };

function paraResultado(erro: unknown): Resultado {
  return { ok: false, erro: erro instanceof Error ? erro.message : "Erro inesperado." };
}

const UM_ANO = 60 * 60 * 24 * 365;
const RE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function uuid(v: unknown): string {
  if (typeof v !== "string" || !RE_UUID.test(v)) throw new Error("Identificador inválido.");
  return v;
}

function textoOuNulo(v: unknown, max = 2000): string | null {
  if (v === null || v === undefined) return null;
  if (typeof v !== "string") throw new Error("Valor de texto inválido.");
  const t = v.trim();
  if (t.length > max) throw new Error(`Texto maior que ${max} caracteres.`);
  return t || null;
}

// ---------------------------------------------------------------
// experiência (gestão × assessor)
// ---------------------------------------------------------------

export async function trocarModoAction(modo: Modo): Promise<void> {
  const valor: Modo = modo === "assessor" ? "assessor" : "gestao";
  (await cookies()).set(COOKIE_MODO, valor, { path: "/", httpOnly: true, sameSite: "lax", maxAge: UM_ANO });
  redirect(paginaInicial(valor));
}

export async function verComoAction(assessorId: string): Promise<Resultado> {
  try {
    (await cookies()).set(COOKIE_VER_COMO, uuid(assessorId), {
      path: "/",
      httpOnly: true,
      sameSite: "lax",
      maxAge: UM_ANO,
    });
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (e) {
    return paraResultado(e);
  }
}

// ---------------------------------------------------------------
// reuniões (ClickUp)
// ---------------------------------------------------------------

/** "Atualizar agora": derruba o cache das reuniões; a próxima tela lê o ClickUp de novo. */
export async function atualizarReunioesAction(): Promise<Resultado> {
  try {
    if (!(await obterSessao())) throw new Error("Sua sessão acabou. Entre no Hub de novo.");
    // expire 0: a próxima tela espera a leitura nova em vez de mostrar a antiga
    revalidateTag(TAG_REUNIOES, { expire: 0 });
    revalidatePath("/reunioes");
    return { ok: true };
  } catch (e) {
    return paraResultado(e);
  }
}

// ---------------------------------------------------------------
// oportunidades de upsell (ClickUp do comercial)
// ---------------------------------------------------------------

/**
 * Registra a oportunidade: vira tarefa na lista Leads & Oportunidades do
 * ClickUp, na etapa lead. O ClickUp não tem RLS, então aqui há regra de
 * permissão (`podeRegistrar`, a mesma de quem edita o cliente); o cliente
 * vem pelo RLS, que já esconde quem a pessoa não pode ver.
 */
export async function registrarOportunidadeAction(
  entrada: unknown
): Promise<{ ok: true; nome: string; url: string; semVinculo: boolean } | { ok: false; erro: string }> {
  try {
    const sessao = await obterSessao();
    if (!sessao) throw new Error("Sua sessão acabou. Entre no Hub de novo.");
    const nova = validarOportunidade(entrada);
    const cliente = (await hub.listarClientes()).find((c) => c.id === nova.clienteId);
    if (!cliente) throw new Error("Cliente não encontrado.");
    if (!podeRegistrar(sessao, cliente)) {
      throw new Error(
        cliente.status === "saiu"
          ? "Este cliente saiu da Trilha: oportunidade de upsell é para quem ainda é cliente."
          : "Você registra oportunidades só para os clientes da sua carteira."
      );
    }
    const assessor = cliente.assessorId
      ? ((await hub.diretorioAssessores()).find((a) => a.id === cliente.assessorId)?.nome ?? null)
      : null;
    const criada = await criarOportunidadeNoClickUp({
      cliente: cliente.nome,
      clienteOpcao: cliente.clickupClienteOpcao,
      categoria: nova.categoria,
      descritivo: nova.descritivo,
      registradoPor: sessao.nome,
      assessor,
      quando: new Date(),
    });
    revalidateTag(TAG_OPORTUNIDADES, { expire: 0 });
    revalidatePath("/oportunidades");
    revalidatePath("/inicio");
    return { ok: true, nome: criada.nome, url: criada.url, semVinculo: !cliente.clickupClienteOpcao };
  } catch (e) {
    return paraResultado(e) as { ok: false; erro: string };
  }
}

const RE_TAREFA = /^[a-z0-9]{4,32}$/i;

/**
 * Apaga a oportunidade do Hub; a tarefa continua no ClickUp. Confere na
 * lista do comercial que a tarefa existe e é de um cliente de quem pede;
 * ao gravar, o RLS confere a carteira de novo.
 */
export async function ocultarOportunidadeAction(tarefaId: unknown): Promise<Resultado> {
  try {
    const sessao = await obterSessao();
    if (!sessao) throw new Error("Sua sessão acabou. Entre no Hub de novo.");
    if (typeof tarefaId !== "string" || !RE_TAREFA.test(tarefaId)) throw new Error("Oportunidade inválida.");
    const leitura = await buscarOportunidades();
    if (!leitura.ok) throw new Error("O ClickUp não respondeu agora. Tente de novo em alguns minutos.");
    const oportunidade = leitura.oportunidades.find((o) => o.id === tarefaId);
    if (!oportunidade) throw new Error("Esta oportunidade não está mais na lista do comercial. Atualize a página.");
    const [linha] = vincularOportunidades([oportunidade], await hub.listarClientes());
    const cliente = linha?.clientes.find((c) => podeOcultar(sessao, [c]));
    if (!cliente) throw new Error("Você apaga só as oportunidades dos clientes da sua carteira.");
    await hub.ocultarOportunidade(tarefaId, cliente.id);
    revalidatePath("/oportunidades");
    revalidatePath("/inicio");
    return { ok: true };
  } catch (e) {
    return paraResultado(e);
  }
}

// ---------------------------------------------------------------
// clientes e dossiês
// ---------------------------------------------------------------

const STATUS: hub.StatusCliente[] = ["ativo", "pausado", "saiu"];
const CHAVES_LINK: hub.ChaveLink[] = ["relatorio", "otimizacao", "checkin", "recorrencia", "funil"];

export async function atualizarClienteAction(id: string, slug: string, patch: hub.PatchCliente): Promise<Resultado> {
  try {
    const limpo: hub.PatchCliente = {};
    if (patch.nome !== undefined) {
      const nome = textoOuNulo(patch.nome, 120);
      if (!nome) throw new Error("O cliente precisa de um nome.");
      limpo.nome = nome;
    }
    if (patch.status !== undefined) {
      if (!STATUS.includes(patch.status)) throw new Error("Status inválido.");
      limpo.status = patch.status;
    }
    if (patch.assessorId !== undefined) limpo.assessorId = patch.assessorId === null ? null : uuid(patch.assessorId);
    if (patch.coordenacaoId !== undefined) limpo.coordenacaoId = patch.coordenacaoId === null ? null : uuid(patch.coordenacaoId);
    if (patch.clickupClienteOpcao !== undefined) {
      limpo.clickupClienteOpcao = patch.clickupClienteOpcao === null ? null : uuid(patch.clickupClienteOpcao);
    }
    for (const campo of ["squad", "pacote", "nicho", "frase", "objetivo"] as const) {
      if (patch[campo] !== undefined) limpo[campo] = textoOuNulo(patch[campo], campo === "frase" || campo === "objetivo" ? 600 : 80);
    }
    if (patch.pedeAtencao !== undefined) limpo.pedeAtencao = Boolean(patch.pedeAtencao);
    if (patch.exigenciaPts !== undefined) {
      const p = patch.exigenciaPts;
      if (p !== null && !(Number.isInteger(p) && p >= 7 && p <= 25)) {
        throw new Error("A nota de exigência vai de 7 a 25 pontos.");
      }
      limpo.exigenciaPts = p;
    }
    if (patch.links !== undefined) {
      const links: Partial<Record<hub.ChaveLink, string>> = {};
      for (const k of CHAVES_LINK) {
        const v = textoOuNulo(patch.links?.[k], 500);
        if (v && !/^https?:\/\//i.test(v)) throw new Error("Os atalhos precisam começar com https://");
        if (v) links[k] = v;
      }
      limpo.links = links;
    }
    await hub.atualizarCliente(uuid(id), limpo);
    revalidatePath("/clientes/clickup");
    revalidatePath("/clientes");
    revalidatePath("/assessoria");
    revalidatePath(`/clientes/${encodeURIComponent(slug)}`);
    return { ok: true };
  } catch (e) {
    return paraResultado(e);
  }
}

/** Pop-up da carteira: as sete notas viram o total de exigência do cliente. */
export async function avaliarExigenciaAction(clienteId: string, slug: string, notas: unknown): Promise<Resultado> {
  try {
    const validas = validarNotasCriterios(notas);
    const pts = pontosDosCriterios(validas);
    if (pts === null) throw new Error("Preencha os sete critérios.");
    await hub.avaliarExigencia(uuid(clienteId), validas, pts);
    revalidatePath("/clientes");
    revalidatePath("/assessoria");
    revalidatePath("/gestao");
    revalidatePath(`/clientes/${encodeURIComponent(slug)}`);
    return { ok: true };
  } catch (e) {
    return paraResultado(e);
  }
}

export async function salvarDossieAction(clienteId: string, slug: string, conteudoMd: string): Promise<Resultado> {
  try {
    if (typeof conteudoMd !== "string") throw new Error("Conteúdo inválido.");
    if (conteudoMd.length > 200_000) throw new Error("O dossiê passou de 200 mil caracteres.");
    await hub.salvarDossie(uuid(clienteId), conteudoMd);
    revalidatePath(`/clientes/${encodeURIComponent(slug)}`);
    revalidatePath("/clientes");
    revalidatePath("/assessoria");
    return { ok: true };
  } catch (e) {
    return paraResultado(e);
  }
}

export async function definirLiberacoesAction(
  clienteId: string,
  slug: string,
  assessorIds: string[],
  abertoATodos: boolean
): Promise<Resultado> {
  try {
    if (!Array.isArray(assessorIds)) throw new Error("Lista de assessores inválida.");
    await hub.definirLiberacoes(uuid(clienteId), [...new Set(assessorIds.map(uuid))], Boolean(abertoATodos));
    revalidatePath(`/clientes/${encodeURIComponent(slug)}`);
    revalidatePath("/clientes");
    revalidatePath("/assessoria");
    return { ok: true };
  } catch (e) {
    return paraResultado(e);
  }
}

// ---------------------------------------------------------------
// criar, excluir e preencher o dossiê de clientes
// ---------------------------------------------------------------

export async function criarClienteAction(entrada: {
  nome?: string;
  assessorId?: string | null;
  status?: string;
  squad?: string | null;
  pacote?: string | null;
  nicho?: string | null;
  frase?: string | null;
  exigenciaPts?: number | null;
}): Promise<{ ok: true; slug: string } | { ok: false; erro: string }> {
  try {
    const nome = textoOuNulo(entrada.nome, 120);
    if (!nome) throw new Error("O cliente precisa de um nome.");
    const status = entrada.status ?? "ativo";
    if (!STATUS.includes(status as hub.StatusCliente)) throw new Error("Status inválido.");
    const p = entrada.exigenciaPts ?? null;
    if (p !== null && !(Number.isInteger(p) && p >= 7 && p <= 25)) throw new Error("A nota de exigência vai de 7 a 25 pontos.");
    const criado = await hub.criarCliente({
      nome,
      assessorId: entrada.assessorId ? uuid(entrada.assessorId) : null,
      status: status as hub.StatusCliente,
      squad: textoOuNulo(entrada.squad, 80),
      pacote: textoOuNulo(entrada.pacote, 80),
      nicho: textoOuNulo(entrada.nicho, 80),
      frase: textoOuNulo(entrada.frase, 600),
      exigenciaPts: p,
    });
    revalidatePath("/clientes");
    revalidatePath("/assessoria");
    revalidatePath("/gestao");
    return { ok: true, slug: criado.slug };
  } catch (e) {
    return paraResultado(e) as { ok: false; erro: string };
  }
}

export async function excluirClienteAction(clienteId: string): Promise<Resultado> {
  try {
    await hub.excluirCliente(uuid(clienteId));
    revalidatePath("/clientes");
    revalidatePath("/assessoria");
    revalidatePath("/gestao");
    revalidatePath("/inicio");
    return { ok: true };
  } catch (e) {
    return paraResultado(e);
  }
}

/** Respostas do formulário nativo → linhas do dossiê (o resto do dossiê fica como está). */
export async function salvarFormularioDossieAction(clienteId: string, slug: string, respostas: unknown): Promise<Resultado> {
  try {
    const r = validarRespostas(respostas);
    const dados = await hub.obterClientePorSlug(slug);
    if (!dados || dados.cliente.id !== uuid(clienteId)) throw new Error("Cliente não encontrado.");
    const { cliente, dossie } = dados;
    const assessor = cliente.assessorId
      ? ((await hub.diretorioAssessores()).find((a) => a.id === cliente.assessorId)?.nome ?? null)
      : null;
    const md = aplicarRespostas(dossie?.conteudoMd ?? null, r, {
      nome: cliente.nome,
      squad: cliente.squad,
      assessor,
      frase: cliente.frase,
    });
    if (md.length > 200_000) throw new Error("O dossiê passou de 200 mil caracteres.");
    if (md !== dossie?.conteudoMd) await hub.salvarDossie(cliente.id, md);
    const status = statusDoCadastro(r.status);
    if (status !== cliente.status) await hub.atualizarCliente(cliente.id, { status });
    revalidatePath(`/clientes/${encodeURIComponent(slug)}`);
    revalidatePath("/clientes");
    revalidatePath("/assessoria");
    revalidatePath("/inicio");
    revalidatePath("/gestao");
    return { ok: true };
  } catch (e) {
    return paraResultado(e);
  }
}

// ---------------------------------------------------------------
// pessoas
// ---------------------------------------------------------------

export async function atualizarPessoaAction(
  usuarioId: string,
  patch: { nome?: string | null; cargo?: string | null; clickupUserId?: string | null; telefone?: string | null }
): Promise<Resultado> {
  try {
    const limpo: Parameters<typeof hub.atualizarPessoa>[1] = {};
    if (patch.nome !== undefined) limpo.nome = textoOuNulo(patch.nome, 80);
    if (patch.cargo !== undefined) limpo.cargo = textoOuNulo(patch.cargo, 80);
    if (patch.telefone !== undefined) {
      const t = textoOuNulo(patch.telefone, 30);
      // é por este número que o Hub reconhece a pessoa nos grupos do WhatsApp
      if (t && (!/^[\d\s()+.-]+$/.test(t) || !chaveDoTelefone(t))) {
        throw new Error("Use o WhatsApp com DDD, por exemplo (82) 99999-1234.");
      }
      limpo.telefone = t;
    }
    if (patch.clickupUserId !== undefined) {
      const t = textoOuNulo(patch.clickupUserId, 20);
      if (t && !/^\d+$/.test(t)) throw new Error("O ID do ClickUp tem só números.");
      limpo.clickupUserId = t ? Number(t) : null;
    }
    await hub.atualizarPessoa(uuid(usuarioId), limpo);
    revalidatePath("/gestao/usuarios");
    return { ok: true };
  } catch (e) {
    return paraResultado(e);
  }
}

// ---------------------------------------------------------------
// WhatsApp da Trilha (gestão): grupos ligados a clientes e quem é da Trilha
// ---------------------------------------------------------------

const RE_GRUPO = /^[0-9-]{5,60}@g\.us$/;
const RE_REMETENTE = /^[\w.@:+-]{3,80}$/;

/** Liga o grupo a um cliente (id), marca como "nao-e-de-cliente" ou desfaz o vínculo (null). */
export async function ligarGrupoWhatsAppAction(grupo: { id: string; nome: string }, escolha: string | null): Promise<Resultado> {
  try {
    if (typeof grupo?.id !== "string" || !RE_GRUPO.test(grupo.id)) throw new Error("Grupo inválido.");
    const nome = textoOuNulo(grupo.nome, 200) ?? "Grupo sem nome";
    await hub.salvarGrupoLigado(
      { id: grupo.id, nome },
      escolha === null ? null : escolha === "nao-e-de-cliente" ? "nao-e-de-cliente" : { clienteId: uuid(escolha) }
    );
    revalidatePath("/clientes/whatsapp");
    return { ok: true };
  } catch (e) {
    return paraResultado(e);
  }
}

/** Marca quem fala nos grupos como uma pessoa da Trilha (usuarioId) ou desfaz (null). */
export async function marcarRemetenteWhatsAppAction(remetenteId: string, usuarioId: string | null): Promise<Resultado> {
  try {
    if (typeof remetenteId !== "string" || !RE_REMETENTE.test(remetenteId)) throw new Error("Pessoa inválida.");
    await hub.marcarRemetenteWhatsApp(remetenteId, usuarioId === null ? null : uuid(usuarioId));
    revalidatePath("/clientes/whatsapp");
    return { ok: true };
  } catch (e) {
    return paraResultado(e);
  }
}

/** "Atualizar agora": a lista de grupos é lida de novo na Uazapi. */
/** "Atualizar do ClickUp" na tela Vínculo com o ClickUp: relê as opções do campo Clientes. */
export async function atualizarOpcoesClickUpAction(): Promise<Resultado> {
  try {
    if (!(await obterSessao())) throw new Error("Sua sessão acabou. Entre no Hub de novo.");
    esquecerOpcoesDoCampoClientes();
    revalidatePath("/clientes/clickup");
    return { ok: true };
  } catch (e) {
    return paraResultado(e);
  }
}

export async function atualizarGruposWhatsAppAction(): Promise<Resultado> {
  try {
    if (!(await obterSessao())) throw new Error("Sua sessão acabou. Entre no Hub de novo.");
    esquecerGruposDoWhatsApp();
    revalidatePath("/clientes/whatsapp");
    return { ok: true };
  } catch (e) {
    return paraResultado(e);
  }
}

// ---------------------------------------------------------------
// cadastro de assessores (aba Assessores da gestão; só a diretoria)
// ---------------------------------------------------------------

async function exigirDiretoria(): Promise<void> {
  const sessao = await obterSessao();
  if (!sessao) throw new Error("Sua sessão acabou. Entre no Hub de novo.");
  if (sessao.papel !== "diretoria") throw new Error("Só a diretoria mexe no cadastro de assessores.");
}

function atualizarTelasDeAssessores(): void {
  for (const caminho of ["/assessores", "/clientes", "/assessoria", "/gestao", "/coins/equipe", "/coins/ajustes", "/gestao/usuarios"]) {
    revalidatePath(caminho);
  }
}

export async function criarAssessorAction(entrada: { nome: unknown; nivel: unknown; entrouEm: unknown }): Promise<Resultado> {
  try {
    await exigirDiretoria();
    const nome = typeof entrada.nome === "string" ? entrada.nome.trim().replace(/\s+/g, " ") : "";
    if (nome.length < 2 || nome.length > 80) throw new Error("Escreva o nome do assessor.");
    const nivel = typeof entrada.nivel === "string" ? entrada.nivel : "";
    if (!NIVEIS.some((n) => n.codigo === nivel)) throw new Error("Escolha o nível do assessor.");
    const entrouEm = typeof entrada.entrouEm === "string" ? entrada.entrouEm : "";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(entrouEm) || Number.isNaN(Date.parse(entrouEm))) throw new Error("Escolha a data de entrada.");
    await criarAssessor({ nome, nivel, entrouEm });
    atualizarTelasDeAssessores();
    return { ok: true };
  } catch (e) {
    return paraResultado(e);
  }
}

export async function transferirCarteiraAction(de: unknown, para: unknown): Promise<Resultado> {
  try {
    await exigirDiretoria();
    if (typeof de !== "string" || !RE_UUID.test(de) || typeof para !== "string" || !RE_UUID.test(para)) {
      throw new Error("Escolha quem recebe a carteira.");
    }
    await hub.transferirCarteira(de, para);
    atualizarTelasDeAssessores();
    return { ok: true };
  } catch (e) {
    return paraResultado(e);
  }
}

/**
 * Arquiva o assessor: sai de todas as listas, o histórico do Coins fica.
 * Com carteira, ela vai antes para `para`; sem destino, não arquiva.
 */
export async function arquivarAssessorAction(id: unknown, para: unknown): Promise<Resultado> {
  try {
    await exigirDiretoria();
    if (typeof id !== "string" || !RE_UUID.test(id)) throw new Error("Assessor inválido.");
    if (await hub.contarCarteira(id)) {
      if (typeof para !== "string" || !RE_UUID.test(para)) throw new Error("Escolha quem recebe a carteira antes de arquivar.");
      await hub.transferirCarteira(id, para);
    }
    await atualizarAssessor(id, { ativo: false });
    atualizarTelasDeAssessores();
    return { ok: true };
  } catch (e) {
    return paraResultado(e);
  }
}

export async function restaurarAssessorAction(id: unknown): Promise<Resultado> {
  try {
    await exigirDiretoria();
    if (typeof id !== "string" || !RE_UUID.test(id)) throw new Error("Assessor inválido.");
    await atualizarAssessor(id, { ativo: true });
    atualizarTelasDeAssessores();
    return { ok: true };
  } catch (e) {
    return paraResultado(e);
  }
}

// ---------------------------------------------------------------
// conteúdos da Trilha
// ---------------------------------------------------------------

export async function salvarConteudoAction(
  id: string,
  slug: string,
  patch: { titulo?: string; resumo?: string | null; corpoMd?: string; publicado?: boolean; soGestao?: boolean }
): Promise<Resultado> {
  try {
    const limpo: Parameters<typeof hub.salvarConteudo>[1] = {};
    if (patch.titulo !== undefined) {
      const t = textoOuNulo(patch.titulo, 120);
      if (!t) throw new Error("O conteúdo precisa de um título.");
      limpo.titulo = t;
    }
    if (patch.resumo !== undefined) limpo.resumo = textoOuNulo(patch.resumo, 400);
    if (patch.corpoMd !== undefined) {
      if (typeof patch.corpoMd !== "string" || patch.corpoMd.length > 200_000) throw new Error("Conteúdo inválido.");
      limpo.corpoMd = patch.corpoMd;
    }
    if (patch.publicado !== undefined) limpo.publicado = Boolean(patch.publicado);
    if (patch.soGestao !== undefined) limpo.soGestao = Boolean(patch.soGestao);
    await hub.salvarConteudo(uuid(id), limpo);
    revalidatePath("/trilha");
    revalidatePath(`/trilha/${encodeURIComponent(slug)}`);
    return { ok: true };
  } catch (e) {
    return paraResultado(e);
  }
}

// ---------------------------------------------------------------
// remover e restaurar usuários (só diretoria — a trava é do banco)
// ---------------------------------------------------------------

export async function removerUsuarioAction(
  usuarioId: string
): Promise<{ ok: true; modo: hub.ModoRemocao } | { ok: false; erro: string }> {
  try {
    const modo = await hub.removerUsuario(uuid(usuarioId));
    revalidatePath("/gestao/usuarios");
    revalidatePath("/gestao");
    revalidatePath("/coins/ajustes");
    return { ok: true, modo };
  } catch (e) {
    return paraResultado(e) as { ok: false; erro: string };
  }
}

export async function restaurarUsuarioAction(usuarioId: string): Promise<Resultado> {
  try {
    await hub.restaurarUsuario(uuid(usuarioId));
    revalidatePath("/gestao/usuarios");
    return { ok: true };
  } catch (e) {
    return paraResultado(e);
  }
}
