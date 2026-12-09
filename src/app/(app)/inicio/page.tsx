import Link from "next/link";
import { redirect } from "next/navigation";
import {
  AlarmClock,
  ArrowUpRight,
  CalendarCheck,
  CalendarClock,
  CalendarDays,
  CalendarX,
  Check,
  Coins,
  ExternalLink,
  Flag,
  MessageCircle,
  Send,
  TrendingUp,
} from "lucide-react";
import { obterContexto } from "@/lib/hub/contexto";
import {
  MigracaoPendenteError,
  type ClienteRow,
  clickupDoAssessor,
  lerAtendimento,
  listarClientes,
  listarOportunidadesOcultas,
  obterDossiesDe,
} from "@/lib/data/hub";
import { obterPainelAssessor } from "@/lib/data/repo";
import {
  type LeituraTarefas,
  buscarOpcoesDoCampoClientes,
  buscarOportunidades,
  buscarReunioes,
  buscarTarefasDoAssessor,
} from "@/lib/data/clickup";
import { contaNaBase } from "@/lib/hub/central-clientes";
import { OPCOES_DE_PERIODO, lerChavePeriodo, montarPeriodo } from "@/lib/hub/periodo";
import { type Prioridade, type TarefaDoAssessor, diasDeAtraso, faixaDaMeta, medirTarefas, rotuloPct } from "@/lib/hub/tarefas";
import { metaPorCodigo } from "@/lib/trilhacoins";
import { registradasNoPeriodo, resumirOportunidades, semOcultas, vincularOportunidades } from "@/lib/hub/oportunidades";
import { paraFazerDoAssessor } from "@/lib/hub/inicio";
import { type ResumoDoAtendimento, janelaDoAtendimento, resumirAtendimento } from "@/lib/hub/atendimento";
import {
  contarClientesComReuniao,
  contarReunioesNoPeriodo,
  mesDe,
  montarLinhasDeReunioes,
  nomeDoMes,
  reunioesPorCliente,
  vencidasDoMes,
} from "@/lib/hub/reunioes";
import { agoraEmMaceio, montarRotina, ritosDoDia } from "@/lib/hub/rotina";
import { capitalizar, primeiroNome } from "@/lib/hub/texto";
import { AvisoMigracao, Cena, Faixa, Ic, PaginaTopo, Seta } from "@/components/hub/basicos";
import { DobraLembrada } from "@/components/hub/dobra-lembrada";
import { EsperaDoLink } from "@/components/hub/espera-do-link";
import { SeletorVerComo } from "@/components/hub/ver-como";
import { Barra, fmt } from "@/components/ui";

export const metadata = { title: "Início" };

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

const diaMes = (ms: number) =>
  new Date(ms).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Maceio" });

/** Por que os cartões de tarefas estão sem número. */
function avisoDasTarefas(leitura: LeituraTarefas | null, ehOProprio: boolean): string {
  if (!leitura) return "Sem assessor para ler as tarefas";
  if (leitura.ok) return "";
  if (leitura.motivo === "sem-usuario") {
    return ehOProprio
      ? "Seu usuário do ClickUp não foi achado. Avise a gestão."
      : "Usuário do ClickUp não achado: preencha o ID em Usuários";
  }
  return "O ClickUp não respondeu agora";
}

const ROTULO_DA_PRIORIDADE: Record<Prioridade, string> = {
  urgente: "Urgente",
  alta: "Alta",
  normal: "Normal",
  baixa: "Baixa",
};

/**
 * Tarefas do ClickUp na faixa escura, uma por linha: nome (e a lista),
 * cliente, prazo e prioridade. Cada linha abre a tarefa no ClickUp.
 */
function ListaDeTarefas({
  tarefas,
  clienteDe,
  prazo,
  tom,
}: {
  tarefas: TarefaDoAssessor[];
  clienteDe: (t: TarefaDoAssessor) => string | null;
  prazo: (t: TarefaDoAssessor) => { texto: string; detalhe?: string };
  tom: "acento" | "atencao";
}) {
  return (
    <ul className="lista-tarefas">
      <li className="lista-tarefas-cab" aria-hidden="true">
        <span />
        <span>Tarefa</span>
        <span>Cliente</span>
        <span>Prazo</span>
        <span>Prioridade</span>
        <span />
      </li>
      {tarefas.map((t) => {
        const cliente = clienteDe(t);
        const p = prazo(t);
        return (
          <li key={t.id}>
            <a href={t.url} className={`tarefa-linha tom-${tom}`} target="_blank" rel="noreferrer">
              <i className="para-fazer-ponto" aria-hidden="true" />
              <span className="tarefa-nome">
                <b>{t.nome}</b>
                {t.lista && <small>{t.lista}</small>}
              </span>
              <span className={`tarefa-cliente${cliente ? "" : " sem-valor"}`}>
                <span className="sr-only">Cliente: </span>
                {cliente ?? "Sem cliente"}
              </span>
              <span className="tarefa-prazo">
                <span className="sr-only">Prazo: </span>
                {p.texto}
                {p.detalhe && <small>{p.detalhe}</small>}
              </span>
              <span className={`prio prio-${t.prioridade ?? "sem"}`}>
                <span className="sr-only">Prioridade: </span>
                {t.prioridade ? ROTULO_DA_PRIORIDADE[t.prioridade] : "Sem prioridade"}
              </span>
              <ExternalLink strokeWidth={1.6} aria-hidden="true" />
              <span className="sr-only">(abre no ClickUp)</span>
            </a>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Os clientes marcados com "pede atenção", apresentados ao assessor como a
 * prioridade da semana: o texto fala do foco, não de quem marcou.
 */
function CartaoAtencao({ clientes }: { clientes: ClienteRow[] }) {
  if (clientes.length === 0) {
    return (
      <div className="card calma">
        <Ic>
          <Check strokeWidth={1.6} />
        </Ic>
        <b style={{ marginTop: 10 }}>Nenhum cliente prioritário agora</b>
        <p>Quando um cliente da carteira precisar de atenção redobrada, ele aparece aqui antes de tudo.</p>
      </div>
    );
  }
  const visiveis = clientes.slice(0, 6);
  const resto = clientes.length - visiveis.length;
  return (
    <div className="card quente">
      <div className="card-hd">
        <Ic>
          <Flag strokeWidth={1.6} />
        </Ic>
        <span className="num">{clientes.length}</span>
      </div>
      <div className="card-t">
        Prioridade da semana
        <small>
          {clientes.length === 1
            ? "Este cliente precisa de atenção redobrada. Comece por ele."
            : "Estes clientes precisam de atenção redobrada. Comece por eles."}
        </small>
      </div>
      <div className={`lista-chips${visiveis.length > 3 ? " duas" : ""}`}>
        {visiveis.map((c) => (
          <Link key={c.id} href={`/clientes/${c.slug}`} className="chip-linha">
            <span>{c.nome}</span>
            <ArrowUpRight strokeWidth={1.8} aria-hidden="true" />
          </Link>
        ))}
        {resto > 0 && (
          <Link href="/clientes?filtro=atencao" className="chip-linha mais">
            e mais {resto}
          </Link>
        )}
      </div>
    </div>
  );
}

/**
 * Início do assessor: o que importa para a rotina e para o Trilha Coins.
 * Tarefas do ClickUp (no prazo, adiadas, atrasadas e pra hoje), atendimento
 * no WhatsApp (SLA e contato proativo, quando o número estiver conectado),
 * reuniões, coins e oportunidades; na faixa escura, as listas de tarefas
 * atrasadas e pra hoje (que minimizam) e o que pede ação agora. A rotina da semana fica na Assessoria.
 *
 * O filtro de período (?periodo=) muda só os cartões com o período no
 * título (no prazo, adiadas, reuniões, oportunidades); o resto é o
 * retrato de agora.
 */
export default async function InicioPage({ searchParams }: { searchParams: Promise<{ periodo?: string | string[] }> }) {
  const ctx = await obterContexto();
  if (!ctx) redirect("/");
  if (ctx.modo === "gestao") redirect("/gestao");

  const alvo = ctx.assessorAlvo;
  const agora = new Date();
  const periodo = montarPeriodo(lerChavePeriodo((await searchParams).periodo), agora);
  const { saudacao, diaUtil, rotuloDia } = agoraEmMaceio(agora);
  const ehOProprio = ctx.sessao.papel === "assessor";
  const nomeNaTela = ehOProprio ? primeiroNome(ctx.sessao.nome) : alvo ? primeiroNome(alvo.nome) : "";

  let visiveis: ClienteRow[] = [];
  let migracaoPendente = false;
  try {
    visiveis = await listarClientes();
  } catch (e) {
    if (!(e instanceof MigracaoPendenteError)) throw e;
    migracaoPendente = true;
  }
  // só o cliente ativo entra nas contas e no que o Início cobra; pausado (stand by) fica de fora
  const daCarteira = visiveis.filter((c) => alvo && c.assessorId === alvo.id);
  const clientes = daCarteira.filter(contaNaBase);

  // tarefas do ClickUp do assessor: o usuário vem de Usuários ou, sem ele, do nome
  const lerTarefas = async (): Promise<LeituraTarefas | null> => {
    if (!alvo || migracaoPendente) return null;
    const clickupUserId = await clickupDoAssessor(alvo.id).catch(() => null);
    return buscarTarefasDoAssessor({ nome: alvo.nome, clickupUserId }, periodo, agora);
  };

  const janela = janelaDoAtendimento(periodo, agora);
  const [painel, dossies, leitura, oportunidades, ocultas, leituraTarefas, opcoesClickUp, leituraWhats] = await Promise.all([
    alvo ? obterPainelAssessor(alvo.id).catch(() => undefined) : Promise.resolve(undefined),
    migracaoPendente ? Promise.resolve(new Map<string, string>()) : obterDossiesDe(clientes.map((c) => c.id)),
    alvo && !migracaoPendente ? buscarReunioes(agora, periodo.inicio) : Promise.resolve(null),
    alvo && !migracaoPendente ? buscarOportunidades() : Promise.resolve(null),
    alvo && !migracaoPendente
      ? listarOportunidadesOcultas().catch(() => new Set<string>())
      : Promise.resolve(new Set<string>()),
    lerTarefas(),
    alvo && !migracaoPendente ? buscarOpcoesDoCampoClientes() : Promise.resolve(null),
    alvo && !migracaoPendente
      ? lerAtendimento(
          clientes.map((c) => c.id),
          janela.desde,
          janela.ate
        ).catch(() => null)
      : Promise.resolve(null),
  ]);
  // SLA de resposta e contato proativo nos grupos do WhatsApp ligados aos clientes ativos
  const atendimento: ResumoDoAtendimento | null =
    leituraWhats?.ok && alvo
      ? resumirAtendimento({
          mensagens: leituraWhats.mensagens,
          grupoDesde: leituraWhats.grupoDesde,
          clientes: clientes.map((c) => ({ id: c.id, assessorId: alvo.id })),
          periodo,
          agora,
        })
      : null;
  const avisoWhats = !leituraWhats
    ? "O WhatsApp não respondeu agora"
    : !leituraWhats.ok
      ? "Aguardando a atualização do banco"
      : atendimento && atendimento.clientesComGrupo === 0
        ? "Nenhum grupo dos seus clientes ligado ainda"
        : null;

  // no prazo (a meta 3.4), adiadas (tag "adiado") e sem vencimento, só nas listas de trabalho do assessor
  const tarefas = leituraTarefas?.ok ? medirTarefas({ tarefas: leituraTarefas.tarefas, agora, periodo }) : null;
  const avisoTarefas = avisoDasTarefas(leituraTarefas, ehOProprio);
  // a meta 3.4 do Coins é mensal: a faixa só vale para um mês
  const faixa34 =
    periodo.mensal && tarefas?.pctNoPrazo != null ? faixaDaMeta(metaPorCodigo("3.4"), tarefas.pctNoPrazo) : null;
  // o cliente da tarefa: o do Hub ligado à opção do campo Clientes; sem ele, o nome da opção no ClickUp
  const nomeDaOpcao = new Map<string, string>();
  if (opcoesClickUp?.ok) for (const o of opcoesClickUp.opcoes) nomeDaOpcao.set(o.id.toLowerCase(), o.nome);
  for (const c of visiveis) if (c.clickupClienteOpcao) nomeDaOpcao.set(c.clickupClienteOpcao.toLowerCase(), c.nome);
  const clienteDaTarefa = (t: TarefaDoAssessor) => (t.clienteOpcao ? (nomeDaOpcao.get(t.clienteOpcao) ?? null) : null);
  const periodoJaAcabou = periodo.fim <= agora.getTime();

  const pedemAtencao = clientes
    .filter((c) => c.pedeAtencao)
    .sort((a, b) => (b.exigenciaPts ?? 0) - (a.exigenciaPts ?? 0) || a.nome.localeCompare(b.nome));

  // rotina de hoje e reuniões do mês, para os indicadores e o "Para fazer"
  const hoje = ritosDoDia(montarRotina(clientes, dossies), diaUtil);
  const mes = mesDe(agora);
  const nomeMes = nomeDoMes(mes).replace(/ de \d{4}$/, "");
  const { porCliente } = reunioesPorCliente(leitura?.ok ? leitura.reunioes : [], visiveis);
  const linhas = montarLinhasDeReunioes({
    clientes,
    porCliente,
    dossies,
    nomeDoAssessor: new Map(),
    nomeDaPessoa: new Map(),
    mes,
    agora,
  });
  const conta = contarClientesComReuniao(linhas);
  const vencidas = vencidasDoMes(porCliente, clientes, mes);
  const itens = paraFazerDoAssessor({ vencidas, linhas, ritosHoje: hoje, diaUtil, nomeDoMes: nomeMes });
  // o cartão de reuniões segue o período; o texto do topo e o "Para fazer" ficam no mês de hoje
  const contaPeriodo = contarReunioesNoPeriodo(porCliente, clientes, periodo);
  const pctReunioes = contaPeriodo.clientes ? Math.round((contaPeriodo.comReuniao / contaPeriodo.clientes) * 100) : 0;
  const linkReunioes =
    periodo.chave === "mes-anterior" ? `/assessoria?mes=${mesDe(new Date(periodo.inicio))}#reunioes` : "/assessoria#reunioes";
  const dasMinhas = oportunidades?.ok
    ? vincularOportunidades(semOcultas(oportunidades.oportunidades, ocultas), clientes).map((l) => l.oportunidade)
    : null;
  const upsell = dasMinhas
    ? { ...resumirOportunidades(dasMinhas, mes), noPeriodo: registradasNoPeriodo(dasMinhas, periodo) }
    : null;

  const resumoDoDia = [
    !diaUtil
      ? "Fim de semana, sem ritos. Na segunda, o relatório sai até 10h20."
      : hoje.ritos
        ? `Hoje são ${plural(hoje.ritos, "rito", "ritos")} em ${plural(hoje.clientes, "cliente", "clientes")}.`
        : "Nenhum rito marcado para hoje nos dossiês da carteira.",
    leitura?.ok && conta.clientes
      ? `Em ${nomeMes}, ${conta.comReuniao} de ${plural(conta.clientes, "cliente", "clientes")} já tiveram reunião.`
      : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <>
      <Cena>
        <PaginaTopo
          titulo={`${saudacao}${nomeNaTela ? `, ${nomeNaTela}` : ""}`}
          lede={
            <>
              {rotuloDia}. {resumoDoDia}
              {!ehOProprio && alvo ? ` Você está vendo o Hub como ${alvo.nome} vê.` : ""}
            </>
          }
          lado={<CartaoAtencao clientes={pedemAtencao} />}
        >
          <SeletorVerComo opcoes={ctx.opcoesVerComo} selecionadoId={alvo?.id ?? null} />
        </PaginaTopo>

        {!alvo && (
          <div className="aviso aviso-atencao" style={{ marginTop: 28 }}>
            Seu acesso está liberado, mas ainda não foi vinculado a um assessor. Peça à diretoria para escolher o seu nome
            em Usuários.
          </div>
        )}
        {migracaoPendente && (
          <div style={{ marginTop: 28 }}>
            <AvisoMigracao />
          </div>
        )}

        <section aria-labelledby="t-indicadores">
          <h2 id="t-indicadores" className="sr-only">
            Indicadores da rotina e do Trilha Coins
          </h2>
          <div className="periodo">
            <nav className="pills sub-pills" aria-label="Período dos indicadores">
              {OPCOES_DE_PERIODO.map((o) => (
                <Link
                  key={o.chave}
                  href={o.chave === "mes" ? "/inicio" : `/inicio?periodo=${o.chave}`}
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
          <div className="grade6">
            <a href="#atrasadas" className="card">
              <div className="card-hd">
                <Ic ponto={(tarefas?.vencidasAbertas.length ?? 0) > 0}>
                  <CalendarX strokeWidth={1.6} />
                </Ic>
                <Seta />
              </div>
              <div className="card-t">
                Tarefas atrasadas
                <small>abertas com o prazo vencido, de qualquer mês</small>
              </div>
              <div className="card-ft">
                {tarefas ? (
                  <span className="num">
                    {tarefas.vencidasAbertas.length}
                    <small>{tarefas.vencidasAbertas.length === 1 ? "tarefa atrasada" : "tarefas atrasadas"}</small>
                  </span>
                ) : (
                  <span className="em-breve-rotulo">{avisoTarefas}</span>
                )}
              </div>
            </a>

            <a href="#hoje" className="card">
              <div className="card-hd">
                <Ic ponto={(tarefas?.paraHoje.length ?? 0) > 0}>
                  <AlarmClock strokeWidth={1.6} />
                </Ic>
                <Seta />
              </div>
              <div className="card-t">
                Tarefas pra hoje
                <small>abertas que vencem hoje no ClickUp</small>
              </div>
              <div className="card-ft">
                {tarefas ? (
                  <span className="num">
                    {tarefas.paraHoje.length}
                    <small>{tarefas.paraHoje.length === 1 ? "tarefa pra hoje" : "tarefas pra hoje"}</small>
                  </span>
                ) : (
                  <span className="em-breve-rotulo">{avisoTarefas}</span>
                )}
              </div>
            </a>

            <a href="#atrasadas" className="card">
              <div className="card-hd">
                <Ic ponto={(tarefas?.vencidasAbertas.length ?? 0) > 0}>
                  <CalendarCheck strokeWidth={1.6} />
                </Ic>
                <Seta />
              </div>
              <div className="card-t">
                Tarefas no prazo · {periodo.nome}
                <small>
                  {faixa34
                    ? `faixa de ${fmt(faixa34.coins)} coins na meta 3.4 do Coins`
                    : periodo.mensal
                      ? "entregues até o dia do prazo, a meta 3.4 do Coins"
                      : "entregues até o dia do prazo; a meta 3.4 vale mês a mês"}
                </small>
              </div>
              <div className="card-ft">
                {tarefas ? (
                  tarefas.pctNoPrazo !== null ? (
                    <span className="num">
                      {rotuloPct(tarefas.noPrazo, tarefas.decididas)}%
                      <small>
                        {tarefas.noPrazo} de {tarefas.decididas} {periodo.noPeriodo}
                      </small>
                    </span>
                  ) : (
                    <span className="num palavra">
                      {periodoJaAcabou ? `Nenhuma com prazo ${periodo.noPeriodo}` : "Nada venceu ainda"}
                    </span>
                  )
                ) : (
                  <span className="em-breve-rotulo">{avisoTarefas}</span>
                )}
              </div>
            </a>

            <div className="card">
              <div className="card-hd">
                <Ic>
                  <CalendarClock strokeWidth={1.6} />
                </Ic>
              </div>
              <div className="card-t">
                Tarefas adiadas · {periodo.nome}
                <small>com a tag adiado no ClickUp</small>
              </div>
              <div className="card-ft">
                {tarefas ? (
                  tarefas.adiadas.pct !== null ? (
                    <span className="num">
                      {rotuloPct(tarefas.adiadas.adiadas, tarefas.adiadas.doPeriodo)}%
                      <small>
                        {tarefas.adiadas.adiadas} de {tarefas.adiadas.doPeriodo} {periodo.noPeriodo}
                      </small>
                    </span>
                  ) : (
                    <span className="num palavra">Nenhuma tarefa {periodo.noPeriodo}</span>
                  )
                ) : (
                  <span className="em-breve-rotulo">{avisoTarefas}</span>
                )}
              </div>
            </div>

            <div className="card">
              <div className="card-hd">
                <Ic ponto={(atendimento?.sla.esperandoAgora ?? 0) > 0}>
                  <MessageCircle strokeWidth={1.6} />
                </Ic>
              </div>
              <div className="card-t">
                SLA de resposta no grupo · {periodo.nome}
                <small>
                  {atendimento && atendimento.sla.esperandoAgora > 0
                    ? `${plural(atendimento.sla.esperandoAgora, "cliente esperando", "clientes esperando")} resposta agora`
                    : "meta: responder o cliente em até 2h úteis"}
                </small>
              </div>
              <div className="card-ft">
                {atendimento && !avisoWhats ? (
                  atendimento.sla.decididas > 0 ? (
                    <span className="num">
                      {rotuloPct(atendimento.sla.noPrazo, atendimento.sla.decididas)}%
                      <small>
                        {atendimento.sla.noPrazo} de {atendimento.sla.decididas} {periodo.noPeriodo}
                      </small>
                    </span>
                  ) : (
                    <span className="num palavra">
                      {atendimento.sla.esperandoAgora > 0
                        ? "Respostas ainda dentro do prazo"
                        : `Nenhuma mensagem de cliente ${periodo.noPeriodo}`}
                    </span>
                  )
                ) : (
                  <span className="em-breve-rotulo">{avisoWhats}</span>
                )}
              </div>
            </div>

            <div className="card">
              <div className="card-hd">
                <Ic>
                  <Send strokeWidth={1.6} />
                </Ic>
              </div>
              <div className="card-t">
                Contato proativo · {periodo.nome}
                <small>meta: 3 por semana em cada cliente</small>
              </div>
              <div className="card-ft">
                {atendimento && !avisoWhats ? (
                  atendimento.proativo.semanas > 0 ? (
                    <span className="num">
                      {rotuloPct(atendimento.proativo.naMeta, atendimento.proativo.semanas)}%
                      <small>
                        {atendimento.proativo.naMeta} de {atendimento.proativo.semanas} semanas de cliente na meta
                      </small>
                    </span>
                  ) : (
                    <span className="num palavra">
                      {plural(atendimento.proativo.contatos, "contato", "contatos")}
                      <small>a primeira semana fecha no domingo</small>
                    </span>
                  )
                ) : (
                  <span className="em-breve-rotulo">{avisoWhats}</span>
                )}
              </div>
            </div>

            <Link href={linkReunioes} className="card">
              <div className="card-hd">
                <Ic ponto={vencidas.length > 0}>
                  <CalendarDays strokeWidth={1.6} />
                </Ic>
                <Seta />
              </div>
              <div className="card-t">
                Reuniões · {periodo.nome}
                <small>clientes com pelo menos uma reunião feita</small>
              </div>
              <div className="card-ft">
                {leitura?.ok ? (
                  <span className="num">
                    {contaPeriodo.comReuniao}
                    <small>de {plural(contaPeriodo.clientes, "cliente", "clientes")}</small>
                  </span>
                ) : (
                  <span className="em-breve-rotulo">O ClickUp não respondeu agora</span>
                )}
              </div>
              {leitura?.ok && <Barra pct={pctReunioes} />}
            </Link>

            <Link href="/oportunidades" className="card">
              <div className="card-hd">
                <Ic>
                  <TrendingUp strokeWidth={1.6} />
                </Ic>
                <Seta />
              </div>
              <div className="card-t">
                Oportunidades de upsell · {periodo.nome}
                <small>o cliente quer landing page ou audiovisual? registre aqui</small>
              </div>
              <div className="card-ft">
                {upsell ? (
                  <span className="num">
                    {upsell.noPeriodo}
                    <small>
                      {upsell.noPeriodo === 1 ? "registrada" : "registradas"}
                      {upsell.andamento ? ` · ${upsell.andamento} em andamento` : ""}
                    </small>
                  </span>
                ) : (
                  <span className="em-breve-rotulo">O ClickUp não respondeu agora</span>
                )}
              </div>
            </Link>

            {painel ? (
              <Link href="/coins" className="card">
                <div className="card-hd">
                  <Ic>
                    <Coins strokeWidth={1.6} />
                  </Ic>
                  <Seta />
                </div>
                <div className="card-t">
                  Trilha Coins · {painel.nivelAtual}
                  <small>
                    {painel.proximoNivel
                      ? `${Math.round(painel.pctNivel)}% do caminho até ${painel.proximoNivel}`
                      : "nível máximo da trilha"}
                  </small>
                </div>
                <div className="card-ft">
                  <span className="num">
                    {fmt(painel.saldo)}
                    <small>coins</small>
                  </span>
                </div>
                {painel.proximoNivel && <Barra pct={painel.pctNivel} />}
              </Link>
            ) : (
              <div className="card">
                <div className="card-hd">
                  <Ic>
                    <Coins strokeWidth={1.6} />
                  </Ic>
                </div>
                <div className="card-t">
                  Trilha Coins
                  <small>o painel de coins aparece quando houver um mês fechado</small>
                </div>
              </div>
            )}
          </div>
        </section>
      </Cena>

      <Faixa rotulo="Tarefas e para fazer">
        <p className="faixa-nota">
          Tarefas abertas nas listas de trabalho do ClickUp (otimizações, relatórios, gestão das campanhas, trackeamento,
          chatbot, designer, check-in&apos;s e onboarding). Cada uma abre no ClickUp.
        </p>
        <DobraLembrada
          chave="inicio-atrasadas"
          id="atrasadas"
          className="faixa-bloco dobra-tarefas"
          resumo={
            <span className="secao-cab">
              <h2>Tarefas atrasadas</h2>
              {tarefas && (
                <span className="cnt">
                  <b>{tarefas.vencidasAbertas.length}</b>
                  {tarefas.vencidasAbertas.length === 1 ? "tarefa" : "tarefas"}
                </span>
              )}
            </span>
          }
        >
          {!tarefas ? (
            <p className="vazio-escuro">{avisoTarefas}</p>
          ) : tarefas.vencidasAbertas.length > 0 ? (
            <ListaDeTarefas
              tarefas={tarefas.vencidasAbertas}
              clienteDe={clienteDaTarefa}
              tom="acento"
              prazo={(t) => {
                const dias = diasDeAtraso(t.vencimento as number, agora);
                return { texto: diaMes(t.vencimento as number), detalhe: dias === 1 ? "há 1 dia" : `há ${dias} dias` };
              }}
            />
          ) : (
            <p className="vazio-escuro">Nenhuma tarefa atrasada. Tudo em dia.</p>
          )}
        </DobraLembrada>

        <DobraLembrada
          chave="inicio-hoje"
          id="hoje"
          className="faixa-bloco dobra-tarefas"
          resumo={
            <span className="secao-cab">
              <h2>Tarefas pra hoje</h2>
              {tarefas && (
                <span className="cnt">
                  <b>{tarefas.paraHoje.length}</b>
                  {tarefas.paraHoje.length === 1 ? "tarefa" : "tarefas"}
                </span>
              )}
            </span>
          }
        >
          {!tarefas ? (
            <p className="vazio-escuro">{avisoTarefas}</p>
          ) : tarefas.paraHoje.length > 0 ? (
            <ListaDeTarefas
              tarefas={tarefas.paraHoje}
              clienteDe={clienteDaTarefa}
              tom="atencao"
              prazo={() => ({ texto: "Hoje" })}
            />
          ) : (
            <p className="vazio-escuro">Nenhuma tarefa vence hoje.</p>
          )}
        </DobraLembrada>

        <div className="faixa-bloco">
          <div className="secao-cab">
            <h2>Para fazer</h2>
            {itens.length > 0 && (
              <span className="cnt">
                <b>{itens.length}</b>
                {itens.length === 1 ? "item" : "itens"}
              </span>
            )}
            <p>O que pede ação agora, pelas reuniões do mês e pela rotina de hoje. O detalhe de tudo está na Assessoria.</p>
          </div>
          {itens.length ? (
            <ul className="para-fazer">
              {itens.map((i) => (
                <li key={i.chave}>
                  <a
                    href={i.href}
                    className={`para-fazer-item tom-${i.tom}`}
                    {...(i.externo ? { target: "_blank", rel: "noreferrer" } : {})}
                  >
                    <i className="para-fazer-ponto" aria-hidden="true" />
                    <span className="para-fazer-texto">
                      <b>{i.titulo}</b>
                      <small>{i.detalhe}</small>
                    </span>
                    {i.externo ? (
                      <ExternalLink strokeWidth={1.6} aria-hidden="true" />
                    ) : (
                      <ArrowUpRight strokeWidth={1.8} aria-hidden="true" />
                    )}
                    {i.externo && <span className="sr-only">(abre no ClickUp)</span>}
                  </a>
                </li>
              ))}
            </ul>
          ) : (
            <p className="vazio-escuro">Nada pedindo ação agora: reuniões do mês em dia e nenhum rito para hoje.</p>
          )}
        </div>

      </Faixa>
    </>
  );
}
