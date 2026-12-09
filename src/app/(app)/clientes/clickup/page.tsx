import { exigirGestao } from "@/lib/auth/sessao";
import { type ClienteRow, MigracaoPendenteError, guardarOpcoesClickUp, listarClientes, listarOpcoesClickUp } from "@/lib/data/hub";
import { buscarOpcoesDoCampoClientes } from "@/lib/data/clickup";
import { juntarOpcoes, sugerirOpcao } from "@/lib/hub/clickup";
import { AvisoMigracao, Cena, PaginaTopo, Voltar } from "@/components/hub/basicos";
import { type LinhaVinculo, VinculoClickUp } from "@/components/hub/vinculo-clickup";

export const metadata = { title: "Vínculo com o ClickUp" };

/**
 * Vínculo com o ClickUp: cada cliente do Hub ligado à opção dele no campo
 * "Clientes". É por essa opção que reuniões, check-ins e tarefas chegam ao
 * cliente certo, nunca pelo nome da tarefa.
 */
export default async function VinculoClickUpPage() {
  await exigirGestao();

  let clientes: ClienteRow[];
  let doBanco: { id: string; nome: string }[];
  try {
    [clientes, doBanco] = await Promise.all([listarClientes(), listarOpcoesClickUp()]);
  } catch (e) {
    if (e instanceof MigracaoPendenteError) {
      return (
        <Cena>
          <div className="acoes-topo">
            <Voltar href="/clientes">Clientes</Voltar>
          </div>
          <PaginaTopo titulo="Vínculo com o ClickUp" />
          <div style={{ marginTop: 28 }}>
            <AvisoMigracao />
          </div>
        </Cena>
      );
    }
    throw e;
  }

  // as opções vêm do ClickUp na hora (opção criada lá aparece aqui); as novas ficam guardadas no banco
  const leitura = await buscarOpcoesDoCampoClientes();
  const { opcoes, novas } = juntarOpcoes(doBanco, leitura.ok ? leitura.opcoes : []);
  if (leitura.ok && novas.length > 0) {
    await guardarOpcoesClickUp(leitura.opcoes.filter((o) => novas.some((n) => n.id === o.id))).catch(() => false);
  }

  const existe = new Set(opcoes.map((o) => o.id));
  const porOpcao = new Map<string, string[]>();
  for (const c of clientes) {
    if (c.clickupClienteOpcao) porOpcao.set(c.clickupClienteOpcao, [...(porOpcao.get(c.clickupClienteOpcao) ?? []), c.nome]);
  }

  const linhas: LinhaVinculo[] = clientes.map((c) => {
    const sugestao = c.clickupClienteOpcao ? null : sugerirOpcao(c.nome, opcoes);
    return {
      id: c.id,
      slug: c.slug,
      nome: c.nome,
      inativo: c.status === "saiu",
      opcaoId: c.clickupClienteOpcao,
      opcaoSumiu: !!c.clickupClienteOpcao && !existe.has(c.clickupClienteOpcao),
      compartilhaCom: c.clickupClienteOpcao
        ? (porOpcao.get(c.clickupClienteOpcao) ?? []).filter((n) => n !== c.nome)
        : [],
      sugestao: sugestao ? { id: sugestao.opcao.id, nome: sugestao.opcao.nome.trim() } : null,
    };
  });
  const ligados = linhas.filter((l) => l.opcaoId).length;

  return (
    <Cena>
      <div className="acoes-topo">
        <Voltar href="/clientes">Clientes</Voltar>
      </div>
      <PaginaTopo
        titulo="Vínculo com o ClickUp"
        lede={`Toda tarefa de cliente no ClickUp (reunião, check-in, entrega) traz o cliente no campo Clientes. Aqui cada cliente do Hub fica ligado à opção dele nesse campo: é por ela, e não pelo nome da tarefa, que as reuniões chegam ao cliente certo. ${ligados} de ${linhas.length} clientes ligados.`}
      />
      {!leitura.ok && (
        <div className="aviso aviso-atencao" style={{ marginTop: 28 }}>
          {leitura.motivo === "sem-configuracao"
            ? "O Hub não está configurado para ler o campo Clientes do ClickUp: a lista mostra só as opções guardadas no banco."
            : "O ClickUp não respondeu agora: a lista mostra as opções guardadas no banco. Opções criadas há pouco podem faltar; tente Atualizar do ClickUp em um minuto."}
        </div>
      )}
      {opcoes.length === 0 && (
        <div className="aviso aviso-atencao" style={{ marginTop: 28 }}>
          O banco ainda não tem as opções do campo Clientes do ClickUp. Rode a carga do vínculo no Supabase.
        </div>
      )}
      <VinculoClickUp linhas={linhas} opcoes={opcoes} />
    </Cena>
  );
}
