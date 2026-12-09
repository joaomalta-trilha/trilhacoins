import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { obterContexto } from "@/lib/hub/contexto";
import {
  type ClienteRow,
  MigracaoPendenteError,
  clickupDosAssessores,
  coordenadorasDosAssessores,
  diretorioPessoas,
  lerAtendimento,
  listarClientes,
  listarOportunidadesOcultas,
} from "@/lib/data/hub";
import { listarAssessores, listarAssessoresAtivos, listarPaineisEquipe, listarUsuarios } from "@/lib/data/repo";
import { NIVEIS } from "@/lib/trilhacoins";
import { type LeituraTarefasDaEquipe, buscarOportunidades, buscarReunioes, buscarTarefasDaEquipe } from "@/lib/data/clickup";
import { contaNaBase } from "@/lib/hub/central-clientes";
import { OPCOES_DE_PERIODO, type Periodo, lerChavePeriodo, montarPeriodo } from "@/lib/hub/periodo";
import { contarReunioesNoPeriodo, reunioesPorCliente } from "@/lib/hub/reunioes";
import { registradasNoPeriodo, semOcultas, vincularOportunidades } from "@/lib/hub/oportunidades";
import { medirTarefas } from "@/lib/hub/tarefas";
import { janelaDoAtendimento, resumirAtendimento } from "@/lib/hub/atendimento";
import {
  type GrupoDeAssessores,
  type LinhaDoAssessor,
  type ResumoDeTarefas,
  agruparPorSquad,
  resumirTarefas,
  squadsDosAssessores,
} from "@/lib/hub/assessores";
import { capitalizar } from "@/lib/hub/texto";
import { AvisoMigracao, Cena, PaginaTopo } from "@/components/hub/basicos";
import { AtualizarSozinho } from "@/components/hub/atualizar-sozinho";
import { EsperaDoLink } from "@/components/hub/espera-do-link";
import { type EstadoDasTarefas, SquadsDeAssessores } from "@/components/hub/tabela-assessores";
import { type AssessorDoCadastro, CadastroAssessores } from "@/components/hub/cadastro-assessores";

export const metadata = { title: "Assessores" };

// a leitura das tarefas da equipe vai com calma (limite do ClickUp): a tela pode esperar até ~50 s por ela
export const maxDuration = 60;

/** Por que as colunas de tarefas estão sem número. */
function avisoDasTarefas(leitura: LeituraTarefasDaEquipe): string | null {
  if (leitura.ok) {
    return leitura.mesesFaltando > 0
      ? `Lendo o ClickUp: ${leitura.mesesFaltando === 1 ? "falta 1 mês" : `faltam ${leitura.mesesFaltando} meses`} do período para no prazo e adiadas. A tabela se completa sozinha em instantes.`
      : null;
  }
  if (leitura.motivo === "sem-configuracao") return "A chave do ClickUp não está configurada: as colunas de tarefas ficam vazias.";
  return "O ClickUp não respondeu agora: as colunas de tarefas ficam vazias. Tente de novo em um minuto.";
}

/** As colunas de tarefas: esperam a leitura da equipe e redesenham as tabelas com os números. */
async function SquadsComTarefas({
  grupos,
  promessa,
  periodo,
  agora,
  reunioesOk,
  oportunidadesOk,
}: {
  grupos: GrupoDeAssessores[];
  promessa: Promise<LeituraTarefasDaEquipe>;
  periodo: Periodo;
  agora: Date;
  reunioesOk: boolean;
  oportunidadesOk: boolean;
}) {
  const leitura = await promessa;
  let estado: EstadoDasTarefas = { estado: "indisponivel" };
  if (leitura.ok) {
    const porAssessor = new Map<string, ResumoDeTarefas | null>();
    for (const l of grupos.flatMap((g) => g.linhas)) {
      const usuario = leitura.usuarioDe[l.id] ?? null;
      porAssessor.set(
        l.id,
        usuario === null
          ? null
          : resumirTarefas(medirTarefas({ tarefas: leitura.tarefas.filter((t) => t.responsaveis.includes(usuario)), agora, periodo }))
      );
    }
    estado = { estado: "ok", porAssessor, faltam: leitura.mesesFaltando };
  }
  const aviso = avisoDasTarefas(leitura);
  return (
    <>
      {aviso && (
        <div className="aviso aviso-atencao" role="status" style={{ marginTop: 28 }}>
          {aviso}
        </div>
      )}
      {leitura.ok && leitura.mesesFaltando > 0 && (
        <AtualizarSozinho progresso={`${periodo.chave}-${leitura.mesesFaltando}`} />
      )}
      <SquadsDeAssessores grupos={grupos} estado={estado} reunioesOk={reunioesOk} oportunidadesOk={oportunidadesOk} />
    </>
  );
}

/**
 * Assessores (gestão): os indicadores que cada assessor vê no Início, lado
 * a lado e por squad, com o mesmo filtro de período. Tarefas no prazo,
 * adiadas, reuniões e oportunidades seguem o período; sem vencimento,
 * carteira e coins são o retrato de hoje. SLA de resposta e contato
 * proativo entram quando o WhatsApp for conectado.
 */
export default async function AssessoresPage({ searchParams }: { searchParams: Promise<{ periodo?: string | string[] }> }) {
  const ctx = await obterContexto();
  if (!ctx) redirect("/");
  if (ctx.modo === "assessor") redirect("/inicio");

  const agora = new Date();
  const periodo = montarPeriodo(lerChavePeriodo((await searchParams).periodo), agora);

  let clientes: ClienteRow[];
  try {
    clientes = await listarClientes();
  } catch (e) {
    if (e instanceof MigracaoPendenteError) {
      return (
        <Cena>
          <PaginaTopo titulo="Assessores" />
          <div style={{ marginTop: 28 }}>
            <AvisoMigracao />
          </div>
        </Cena>
      );
    }
    throw e;
  }

  const [assessores, pessoas, paineis, reunioes, oportunidades, ocultas, clickupIds, vinculos] = await Promise.all([
    listarAssessoresAtivos(),
    diretorioPessoas().catch(() => []),
    listarPaineisEquipe(agora).catch(() => []),
    buscarReunioes(agora, periodo.inicio),
    buscarOportunidades(),
    listarOportunidadesOcultas().catch(() => new Set<string>()),
    clickupDosAssessores().catch(() => new Map<string, number>()),
    coordenadorasDosAssessores().catch(() => new Map<string, { id: string; nome: string | null }[]>()),
  ]);

  // a leitura do ClickUp começa já e chega por último, sem segurar o resto da tela
  const tarefas = buscarTarefasDaEquipe(
    assessores.map((a) => ({ assessorId: a.id, nome: a.nome, clickupUserId: clickupIds.get(a.id) ?? null })),
    periodo,
    agora
  );

  // só o cliente ativo entra nas contas, como no Início; pausado (stand by) fica de fora
  const ativos = clientes.filter(contaNaBase);
  const nomeDaPessoa = new Map(pessoas.map((p) => [p.id, p.nome]));
  const squads = squadsDosAssessores(
    ativos.map((c) => ({
      assessorId: c.assessorId,
      coordenacaoId: c.coordenacaoId ?? null,
      coordenacao: c.coordenacaoId ? (nomeDaPessoa.get(c.coordenacaoId) ?? null) : null,
      squad: c.squad,
    })),
    vinculos
  );
  const { porCliente } = reunioesPorCliente(reunioes.ok ? reunioes.reunioes : [], clientes);
  const semApagadas = oportunidades.ok ? semOcultas(oportunidades.oportunidades, ocultas) : [];
  const painelDe = new Map(paineis.map((p) => [p.assessorId, p]));
  // SLA e contato proativo: uma leitura das mensagens de todos os clientes ativos
  const janela = janelaDoAtendimento(periodo, agora);
  const whats = await lerAtendimento(
    ativos.map((c) => c.id),
    janela.desde,
    janela.ate
  ).catch(() => null);

  const contaDoAtendimento = (doAssessor: ClienteRow[], assessorId: string) => {
    if (!whats?.ok) return null;
    const r = resumirAtendimento({
      mensagens: whats.mensagens,
      grupoDesde: whats.grupoDesde,
      clientes: doAssessor.map((c) => ({ id: c.id, assessorId })),
      periodo,
      agora,
    });
    return {
      slaNoPrazo: r.sla.noPrazo,
      slaDecididas: r.sla.decididas,
      proativoNaMeta: r.proativo.naMeta,
      proativoSemanas: r.proativo.semanas,
      clientesComGrupo: r.clientesComGrupo,
    };
  };

  const linhas: LinhaDoAssessor[] = assessores.map((a) => {
    const daCarteira = clientes.filter((c) => c.assessorId === a.id);
    const doAssessor = daCarteira.filter(contaNaBase);
    const painel = painelDe.get(a.id);
    return {
      id: a.id,
      nome: a.nome,
      nivel: a.nivel ?? null,
      ativos: doAssessor.length,
      pausados: daCarteira.filter((c) => c.status === "pausado").length,
      reunioes: contarReunioesNoPeriodo(porCliente, doAssessor, periodo),
      oportunidades: registradasNoPeriodo(
        vincularOportunidades(semApagadas, doAssessor).map((l) => l.oportunidade),
        periodo
      ),
      coins: painel ? { saldo: painel.saldo, pctNivel: painel.pctNivel, proximoNivel: painel.proximoNivel } : null,
      atendimento: whats?.ok ? contaDoAtendimento(doAssessor, a.id) : null,
    };
  });
  const grupos = agruparPorSquad(linhas, squads);

  const props = { grupos, reunioesOk: reunioes.ok, oportunidadesOk: oportunidades.ok };

  // cadastro (criar, transferir carteira, arquivar): só a diretoria grava em assessores
  let cadastro: AssessorDoCadastro[] | null = null;
  if (ctx.sessao.papel === "diretoria") {
    const [todos, usuarios] = await Promise.all([listarAssessores().catch(() => []), listarUsuarios().catch(() => [])]);
    cadastro = todos.map((a) => {
      const usuario = usuarios.find((u) => u.assessorId === a.id && u.ativo && !u.removidoEm);
      return {
        id: a.id,
        nome: a.nome,
        nivel: a.nivel,
        carteira: clientes.filter((c) => c.assessorId === a.id && (c.status === "ativo" || c.status === "pausado")).length,
        acesso: usuario ? (usuario.nome ?? usuario.email) : null,
        ativo: a.ativo,
      };
    });
  }

  return (
    <Cena>
      <PaginaTopo
        titulo="Assessores"
        lede="Os indicadores que cada assessor vê no Início, lado a lado e por squad. O squad é a coordenação da maioria dos clientes ativos do assessor; sem cliente ativo, a coordenadora ligada a ele em Usuários."
      />

      <div className="periodo">
        <nav className="pills sub-pills" aria-label="Período dos indicadores">
          {OPCOES_DE_PERIODO.map((o) => (
            <Link
              key={o.chave}
              href={o.chave === "mes" ? "/assessores" : `/assessores?periodo=${o.chave}`}
              className="pill"
              aria-current={o.chave === periodo.chave ? "page" : undefined}
              scroll={false}
              prefetch={false}
            >
              {o.rotulo}
              <EsperaDoLink />
            </Link>
          ))}
        </nav>
        <span className="periodo-intervalo">{capitalizar(periodo.intervalo)}</span>
      </div>
      <p className="assessores-nota">
        No prazo, adiadas, SLA, contato proativo, reuniões e oportunidades seguem o período; sem vencimento, carteira e
        coins são o retrato de hoje. Tarefas só das listas de trabalho do assessor no ClickUp. SLA e contato proativo vêm
        dos grupos do WhatsApp ligados aos clientes ativos.
      </p>

      {assessores.length === 0 ? (
        <div className="vazio central-vazio" style={{ marginTop: 28 }}>
          <b>Nenhum assessor para mostrar</b>
          <p>Quem aparece aqui são os assessores ativos que você pode acompanhar.</p>
        </div>
      ) : (
        <Suspense fallback={<SquadsDeAssessores {...props} estado={{ estado: "carregando" }} />}>
          <SquadsComTarefas {...props} promessa={tarefas} periodo={periodo} agora={agora} />
        </Suspense>
      )}

      {cadastro && <CadastroAssessores assessores={cadastro} niveis={NIVEIS.map((n) => n.codigo)} />}
    </Cena>
  );
}
