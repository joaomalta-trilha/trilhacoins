import { normalizarNome } from "./texto";

// Vínculo cliente do Hub ↔ ClickUp (fase 3).
//
// A regra padrão: toda tarefa do ClickUp que é de um cliente (reunião,
// check-in, entrega) leva o cliente no campo suspenso "Clientes". Cada
// cliente do Hub guarda o ID da opção desse campo
// (clientes.clickup_cliente_opcao). A tarefa chega ao cliente por esse ID,
// nunca pelo nome da tarefa: nomes mudam, têm apelido e erro de digitação;
// o ID da opção não muda nem quando a opção é renomeada no ClickUp.
//
// Mais de um cliente do Hub pode apontar para a mesma opção (um grupo que
// o ClickUp trata como um cliente só); a tarefa vale para todos eles.
//
// IDs do ClickUp (campo, listas, opções) não entram no git, que é público:
// as opções vivem no banco (clickup_opcoes_clientes) e os IDs de campo e
// lista virão da configuração do servidor quando a sincronização existir.

export interface OpcaoClickUp {
  id: string;
  nome: string;
}

export type ComoSugeriu = "nome-igual" | "nome-contido";

export interface Sugestao {
  opcao: OpcaoClickUp;
  como: ComoSugeriu;
}

function palavras(nome: string): string[] {
  return normalizarNome(nome).split(" ").filter(Boolean);
}

function contem(maior: string[], menor: string[]): boolean {
  return menor.length > 0 && menor.every((p) => maior.includes(p));
}

/**
 * Sugere a opção do campo "Clientes" para um cliente do Hub:
 * 1. nome igual, sem contar acento, caixa, espaço e pontuação;
 * 2. senão, nome contido: todas as palavras de um estão no outro
 *    ("Hotel Exemplo" ↔ "Hotel Exemplo Centro"). Vale a candidata com mais
 *    palavras em comum; empate entre duas = sem sugestão.
 * Sem sugestão, quem decide é a gestão: o Hub nunca chuta.
 */
export function sugerirOpcao(nomeCliente: string, opcoes: OpcaoClickUp[]): Sugestao | null {
  const chave = normalizarNome(nomeCliente);
  if (!chave) return null;
  const iguais = opcoes.filter((o) => normalizarNome(o.nome) === chave);
  if (iguais.length === 1) return { opcao: iguais[0], como: "nome-igual" };
  if (iguais.length > 1) return null;

  const doCliente = palavras(nomeCliente);
  let melhor: OpcaoClickUp[] = [];
  let melhorTamanho = 0;
  for (const o of opcoes) {
    const daOpcao = palavras(o.nome);
    if (!contem(doCliente, daOpcao) && !contem(daOpcao, doCliente)) continue;
    const emComum = daOpcao.filter((p) => doCliente.includes(p)).length;
    if (emComum > melhorTamanho) {
      melhor = [o];
      melhorTamanho = emComum;
    } else if (emComum === melhorTamanho) {
      melhor.push(o);
    }
  }
  return melhor.length === 1 ? { opcao: melhor[0], como: "nome-contido" } : null;
}

/** Nome da opção como o ClickUp mostra, sem os espaços que sobram nas pontas. */
export function nomeDaOpcao(o: OpcaoClickUp): string {
  return o.nome.trim();
}

/** Opção do campo "Clientes" como o ClickUp devolve em GET /list/{id}/field. */
export interface OpcaoCruaDoCampo {
  id?: string | null;
  name?: string | null;
  orderindex?: number | string | null;
}

/** As opções do campo pelo id do campo; sem o campo ou sem opções, lista vazia. */
export function opcoesDoCampo(
  campos: readonly { id?: string | null; type_config?: { options?: OpcaoCruaDoCampo[] | null } | null }[],
  campoId: string
): { id: string; nome: string; ordem: number | null }[] {
  const campo = campos.find((c) => c.id === campoId);
  return (campo?.type_config?.options ?? [])
    .filter((o): o is OpcaoCruaDoCampo & { id: string; name: string } => !!o.id && !!o.name?.trim())
    .map((o) => {
      const ordem = Number(o.orderindex);
      return { id: o.id, nome: o.name.trim(), ordem: Number.isFinite(ordem) ? ordem : null };
    });
}

/**
 * Junta as opções guardadas no banco com as lidas agora do ClickUp: a do
 * ClickUp vence (nome renomeado), a nova entra, e a que só o banco tem
 * continua (um cliente pode estar ligado a ela). Em ordem de nome.
 * `novas` são as que o banco ainda não tem ou tem com outro nome.
 */
export function juntarOpcoes(
  doBanco: readonly { id: string; nome: string }[],
  doClickUp: readonly { id: string; nome: string }[]
): { opcoes: { id: string; nome: string }[]; novas: { id: string; nome: string }[] } {
  const porId = new Map(doBanco.map((o) => [o.id, o.nome]));
  const novas = doClickUp.filter((o) => porId.get(o.id) !== o.nome);
  const todas = new Map(doBanco.map((o) => [o.id, o]));
  for (const o of doClickUp) todas.set(o.id, { id: o.id, nome: o.nome });
  const opcoes = [...todas.values()].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
  return { opcoes, novas: novas.map((o) => ({ id: o.id, nome: o.nome })) };
}
