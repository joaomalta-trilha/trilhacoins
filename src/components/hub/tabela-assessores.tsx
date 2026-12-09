import type { ReactNode } from "react";
import {
  type GrupoDeAssessores,
  type LinhaDoAssessor,
  type ContaDoAtendimento,
  type ResumoDeTarefas,
  type TotaisDoGrupo,
  somarGrupo,
} from "@/lib/hub/assessores";
import { rotuloPct } from "@/lib/hub/tarefas";
import { RolagemX } from "@/components/rolagem-x";
import { fmt } from "@/components/ui";

/** Em que pé está a leitura das tarefas do ClickUp para a tabela. */
export type EstadoDasTarefas =
  | { estado: "carregando" }
  | { estado: "indisponivel" }
  | {
      estado: "ok";
      /** null: o assessor não foi achado no ClickUp */
      porAssessor: ReadonlyMap<string, ResumoDeTarefas | null>;
      /** meses do período ainda não lidos: no prazo e adiadas esperam a próxima visita */
      faltam: number;
    };

const COLUNAS: { titulo: string; quando: string }[] = [
  { titulo: "No prazo", quando: "no período" },
  { titulo: "Adiadas", quando: "no período" },
  { titulo: "Sem vencimento", quando: "hoje" },
  { titulo: "SLA de resposta", quando: "no período" },
  { titulo: "Contato proativo", quando: "no período" },
  { titulo: "Reuniões", quando: "no período" },
  { titulo: "Carteira", quando: "hoje" },
  { titulo: "Coins", quando: "saldo de hoje" },
  { titulo: "Oportunidades", quando: "no período" },
];

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

function Kpi({ valor, nota, children }: { valor: ReactNode; nota?: ReactNode; children?: ReactNode }) {
  return (
    <span className="kpi-cel">
      <b>{valor}</b>
      {nota && <small>{nota}</small>}
      {children}
    </span>
  );
}

const Vazio = ({ nota }: { nota?: string }) => (
  <span className="kpi-cel sem-valor">
    <b>—</b>
    {nota && <small>{nota}</small>}
  </span>
);

const Lendo = () => (
  <span className="kpi-lendo" aria-hidden="true">
    <i />
  </span>
);

/** As três colunas de tarefas de uma linha (ou do total). */
function CelulasDeTarefas({ t, estado }: { t: ResumoDeTarefas | null | undefined; estado: EstadoDasTarefas }) {
  if (estado.estado === "carregando") {
    return (
      <>
        <td>
          <Lendo />
        </td>
        <td>
          <Lendo />
        </td>
        <td>
          <Lendo />
        </td>
      </>
    );
  }
  if (estado.estado === "indisponivel" || t === undefined) {
    return (
      <>
        <td>
          <Vazio />
        </td>
        <td>
          <Vazio />
        </td>
        <td>
          <Vazio />
        </td>
      </>
    );
  }
  if (t === null) {
    return (
      <>
        <td>
          <Vazio nota="sem usuário no ClickUp" />
        </td>
        <td>
          <Vazio />
        </td>
        <td>
          <Vazio />
        </td>
      </>
    );
  }
  const periodoIncompleto = estado.faltam > 0;
  return (
    <>
      <td>
        {periodoIncompleto ? (
          <Vazio nota="lendo o ClickUp" />
        ) : t.decididas ? (
          <Kpi valor={`${rotuloPct(t.noPrazo, t.decididas)}%`} nota={`${t.noPrazo} de ${t.decididas}`} />
        ) : (
          <Vazio nota="nada venceu" />
        )}
      </td>
      <td>
        {periodoIncompleto ? (
          <Vazio nota="lendo o ClickUp" />
        ) : t.doPeriodo ? (
          <Kpi valor={`${rotuloPct(t.adiadas, t.doPeriodo)}%`} nota={`${t.adiadas} de ${t.doPeriodo}`} />
        ) : (
          <Vazio nota="nenhuma tarefa" />
        )}
      </td>
      <td>
        <Kpi valor={t.semVencimento} nota={t.semVencimento === 1 ? "aberta" : "abertas"} />
      </td>
    </>
  );
}

/** SLA de resposta e contato proativo: as duas colunas do WhatsApp. */
function CelulasDoAtendimento({ a }: { a: ContaDoAtendimento | null | undefined }) {
  if (!a || a.clientesComGrupo === 0) {
    const nota = a ? "sem grupo ligado" : undefined;
    return (
      <>
        <td>
          <Vazio nota={nota} />
        </td>
        <td>
          <Vazio nota={nota} />
        </td>
      </>
    );
  }
  return (
    <>
      <td>
        {a.slaDecididas ? (
          <Kpi valor={`${rotuloPct(a.slaNoPrazo, a.slaDecididas)}%`} nota={`${a.slaNoPrazo} de ${a.slaDecididas}`} />
        ) : (
          <Vazio nota="sem mensagem" />
        )}
      </td>
      <td>
        {a.proativoSemanas ? (
          <Kpi
            valor={`${rotuloPct(a.proativoNaMeta, a.proativoSemanas)}%`}
            nota={`${a.proativoNaMeta} de ${a.proativoSemanas} semanas`}
          />
        ) : (
          <Vazio nota="semana em curso" />
        )}
      </td>
    </>
  );
}

function CelulaReunioes({ conta }: { conta: LinhaDoAssessor["reunioes"] | null }) {
  if (!conta) return <Vazio />;
  if (!conta.clientes) return <Vazio nota="sem cliente ativo" />;
  const pct = Math.round((conta.comReuniao / conta.clientes) * 100);
  return (
    <Kpi valor={`${conta.comReuniao} de ${conta.clientes}`}>
      <span className="conta-barra" aria-hidden="true">
        <i style={{ width: `${pct}%` }} />
      </span>
    </Kpi>
  );
}

function LinhaDaTabela({
  l,
  estado,
  reunioesOk,
  oportunidadesOk,
}: {
  l: LinhaDoAssessor;
  estado: EstadoDasTarefas;
  reunioesOk: boolean;
  oportunidadesOk: boolean;
}) {
  const t = estado.estado === "ok" ? estado.porAssessor.get(l.id) : undefined;
  return (
    <tr>
      <th scope="row">
        <span className="assessor-cel">
          <b>{l.nome}</b>
          {l.nivel && <small>{l.nivel}</small>}
        </span>
      </th>
      <CelulasDeTarefas t={t} estado={estado} />
      <CelulasDoAtendimento a={l.atendimento} />
      <td>
        <CelulaReunioes conta={reunioesOk ? l.reunioes : null} />
      </td>
      <td>
        <Kpi valor={l.ativos} nota={l.pausados ? `${plural(l.pausados, "pausado", "pausados")} fora` : "ativos"} />
      </td>
      <td>
        {l.coins ? (
          <Kpi
            valor={fmt(l.coins.saldo)}
            nota={l.coins.proximoNivel ? `${Math.round(l.coins.pctNivel)}% até ${l.coins.proximoNivel}` : "nível máximo"}
          />
        ) : (
          <Vazio />
        )}
      </td>
      <td>{oportunidadesOk ? <Kpi valor={l.oportunidades} nota={l.oportunidades === 1 ? "registrada" : "registradas"} /> : <Vazio />}</td>
    </tr>
  );
}

function LinhaDeTotal({
  rotulo,
  total,
  estado,
  reunioesOk,
  oportunidadesOk,
}: {
  rotulo: string;
  total: TotaisDoGrupo;
  estado: EstadoDasTarefas;
  reunioesOk: boolean;
  oportunidadesOk: boolean;
}) {
  return (
    <tr className="linha-total">
      <th scope="row">
        <span className="assessor-cel">
          <b>{rotulo}</b>
          <small>{plural(total.assessores, "assessor", "assessores")}</small>
        </span>
      </th>
      <CelulasDeTarefas t={estado.estado === "ok" ? total.tarefas : undefined} estado={estado} />
      <CelulasDoAtendimento a={total.atendimento} />
      <td>
        <CelulaReunioes conta={reunioesOk ? total.reunioes : null} />
      </td>
      <td>
        <Kpi valor={total.ativos} nota="ativos" />
      </td>
      <td>
        <Vazio />
      </td>
      <td>{oportunidadesOk ? <Kpi valor={total.oportunidades} nota={total.oportunidades === 1 ? "registrada" : "registradas"} /> : <Vazio />}</td>
    </tr>
  );
}

function Cabecalho() {
  return (
    <thead>
      <tr>
        <th scope="col">Assessor</th>
        {COLUNAS.map((c) => (
          <th key={c.titulo} scope="col">
            {c.titulo}
            <small>{c.quando}</small>
          </th>
        ))}
      </tr>
    </thead>
  );
}

/**
 * Os assessores por squad, cada squad com a sua tabela e o total. As
 * colunas de tarefas chegam por último (a leitura do ClickUp é a mais
 * lenta): a mesma tabela é desenhada primeiro com elas "lendo".
 */
export function SquadsDeAssessores({
  grupos,
  estado,
  reunioesOk,
  oportunidadesOk,
}: {
  grupos: GrupoDeAssessores[];
  estado: EstadoDasTarefas;
  reunioesOk: boolean;
  oportunidadesOk: boolean;
}) {
  const porAssessor = estado.estado === "ok" ? estado.porAssessor : undefined;
  const todos = grupos.flatMap((g) => g.linhas);
  return (
    <>
      {grupos.map((g) => (
        <section key={g.squad.chave} className="squad" aria-labelledby={`sq-${g.squad.chave}`}>
          <div className="squad-cab">
            <div>
              <h2 id={`sq-${g.squad.chave}`}>{g.squad.rotulo}</h2>
              {g.squad.coordenacao && <p>Coordenação de {g.squad.coordenacao}</p>}
            </div>
          </div>
          <div className="card caixa-tabela">
            <RolagemX>
              <table className="tabela tabela-assessores" aria-busy={estado.estado === "carregando" || undefined}>
                <caption className="sr-only">{g.squad.rotulo}: indicadores de cada assessor no período.</caption>
                <Cabecalho />
                <tbody>
                  {g.linhas.map((l) => (
                    <LinhaDaTabela key={l.id} l={l} estado={estado} reunioesOk={reunioesOk} oportunidadesOk={oportunidadesOk} />
                  ))}
                  {g.linhas.length > 1 && (
                    <LinhaDeTotal
                      rotulo="Total do squad"
                      total={somarGrupo(g.linhas, porAssessor)}
                      estado={estado}
                      reunioesOk={reunioesOk}
                      oportunidadesOk={oportunidadesOk}
                    />
                  )}
                </tbody>
              </table>
            </RolagemX>
          </div>
        </section>
      ))}
      {grupos.length > 1 && (
        <section className="squad" aria-labelledby="sq-operacao">
          <div className="squad-cab">
            <div>
              <h2 id="sq-operacao">Toda a operação</h2>
              <p>Todos os squads juntos</p>
            </div>
          </div>
          <div className="card caixa-tabela">
            <RolagemX>
              <table className="tabela tabela-assessores" aria-busy={estado.estado === "carregando" || undefined}>
                <caption className="sr-only">Toda a operação: indicadores somados no período.</caption>
                <Cabecalho />
                <tbody>
                  <LinhaDeTotal
                    rotulo="Operação"
                    total={somarGrupo(todos, porAssessor)}
                    estado={estado}
                    reunioesOk={reunioesOk}
                    oportunidadesOk={oportunidadesOk}
                  />
                </tbody>
              </table>
            </RolagemX>
          </div>
        </section>
      )}
    </>
  );
}
