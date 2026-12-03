import Link from "next/link";
import { redirect } from "next/navigation";
import {
  AlarmClock,
  ArrowUpRight,
  Briefcase,
  CalendarClock,
  CalendarDays,
  CalendarOff,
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
  listarClientes,
  listarEventosDeTarefas,
  listarOportunidadesOcultas,
  obterDossiesDe,
} from "@/lib/data/hub";
import { obterPainelAssessor } from "@/lib/data/repo";
import { type LeituraTarefas, buscarOportunidades, buscarReunioes, buscarTarefasDoAssessor } from "@/lib/data/clickup";
import { contaNaBase } from "@/lib/hub/central-clientes";
import { OPCOES_DE_PERIODO, lerChavePeriodo, montarPeriodo } from "@/lib/hub/periodo";
import { type TarefaDoAssessor, faixaDaMeta, medirTarefas, rotuloPct } from "@/lib/hub/tarefas";
import { metaPorCodigo } from "@/lib/trilhacoins";
import { registradasNoPeriodo, resumirOportunidades, semOcultas, vincularOportunidades } from "@/lib/hub/oportunidades";
import { paraFazerDoAssessor } from "@/lib/hub/inicio";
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

/** Uma tarefa do ClickUp na lista da faixa escura (abre no ClickUp). */
function ItemTarefa({ t, detalhe, tom }: { t: TarefaDoAssessor; detalhe: string; tom: "acento" | "neutro" }) {
  return (
    <li>
      <a href={t.url} className={`para-fazer-item tom-${tom}`} target="_blank" rel="noreferrer">
        <i className="para-fazer-ponto" aria-hidden="true" />
        <span className="para-fazer-texto">
          <b>{t.nome}</b>
          <small>{detalhe}</small>
        </span>
        <ExternalLink strokeWidth={1.6} aria-hidden="true" />
        <span className="sr-only">(abre no ClickUp)</span>
      </a>
    </li>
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
 * Tarefas do ClickUp (atrasadas, adiadas, sem vencimento), atendimento no
 * WhatsApp (SLA e contato proativo, quando o número estiver conectado),
 * reuniões, carteira, coins e oportunidades; na faixa escura, o que pede
 * ação agora e as tarefas vencidas. A rotina da semana fica na Assessoria.
 *
 * O filtro de período (?periodo=) muda só os cartões com o período no
 * título (atrasadas, adiadas, reuniões, oportunidades); o resto é o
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
  const pausados = daCarteira.filter((c) => c.status === "pausado").length;

  // tarefas do ClickUp do assessor: o usuário vem de Usuários ou, sem ele, do nome
  const lerTarefas = async (): Promise<LeituraTarefas | null> => {
    if (!alvo || migracaoPendente) return null;
    const clickupUserId = await clickupDoAssessor(alvo.id).catch(() => null);
    return buscarTarefasDoAssessor({ nome: alvo.nome, clickupUserId }, periodo, agora);
  };

  const [painel, dossies, leitura, oportunidades, ocultas, leituraTarefas] = await Promise.all([
    alvo ? obterPainelAssessor(alvo.id).catch(() => undefined) : Promise.resolve(undefined),
    migracaoPendente ? Promise.resolve(new Map<string, string>()) : obterDossiesDe(clientes.map((c) => c.id)),
    alvo && !migracaoPendente ? buscarReunioes(agora, periodo.inicio) : Promise.resolve(null),
    alvo && !migracaoPendente ? buscarOportunidades() : Promise.resolve(null),
    alvo && !migracaoPendente
      ? listarOportunidadesOcultas().catch(() => new Set<string>())
      : Promise.resolve(new Set<string>()),
    lerTarefas(),
  ]);

  // atrasadas (o outro lado da meta 3.4), adiadas e sem vencimento
  const eventos = leituraTarefas?.ok
    ? await listarEventosDeTarefas(leituraTarefas.tarefas.map((t) => t.id)).catch(() => null)
    : null;
  const tarefas = leituraTarefas?.ok ? medirTarefas({ tarefas: leituraTarefas.tarefas, agora, eventos, periodo }) : null;
  const avisoTarefas = avisoDasTarefas(leituraTarefas, ehOProprio);
  // a meta 3.4 do Coins é mensal: a faixa só vale para um mês
  const faixa34 =
    periodo.mensal && tarefas?.pctNoPrazo != null ? faixaDaMeta(metaPorCodigo("3.4"), tarefas.pctNoPrazo) : null;
  const vencidasNaLista = tarefas?.vencidasAbertas.slice(0, 8) ?? [];
  const semDataNaLista = tarefas?.semVencimento.slice(0, 6) ?? [];
  const foraDaLista =
    (tarefas?.vencidasAbertas.length ?? 0) + (tarefas?.semVencimento.length ?? 0) - vencidasNaLista.length - semDataNaLista.length;
  const adiadas = tarefas?.adiadas ?? null;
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
            <a href="#tarefas" className="card">
              <div className="card-hd">
                <Ic ponto={(tarefas?.vencidasAbertas.length ?? 0) > 0}>
                  <AlarmClock strokeWidth={1.6} />
                </Ic>
                <Seta />
              </div>
              <div className="card-t">
                Tarefas atrasadas · {periodo.nome}
                <small>
                  {tarefas?.pctNoPrazo == null
                    ? "entregas no prazo, a meta 3.4 do Coins"
                    : `${rotuloPct(tarefas.doPeriodo - tarefas.atrasadas, tarefas.doPeriodo)}% no prazo${
                        faixa34
                          ? `, faixa de ${fmt(faixa34.coins)} coins na meta 3.4`
                          : "; a meta 3.4 do Coins vale mês a mês"
                      }`}
                </small>
              </div>
              <div className="card-ft">
                {tarefas ? (
                  tarefas.pctAtrasadas !== null ? (
                    <span className="num">
                      {rotuloPct(tarefas.atrasadas, tarefas.doPeriodo)}%
                      <small>
                        {tarefas.atrasadas} de {tarefas.doPeriodo} {periodo.noPeriodo}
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
                <small>
                  {adiadas?.cobertura === "parcial"
                    ? `prazo empurrado, contando desde ${diaMes(adiadas.desde)}`
                    : "prazo empurrado com a tarefa aberta"}
                </small>
              </div>
              <div className="card-ft">
                {adiadas ? (
                  adiadas.cobertura === "nenhuma" ? (
                    <span className="em-breve-rotulo">O aviso do ClickUp começou a contar em {diaMes(adiadas.desde)}</span>
                  ) : adiadas.pct !== null ? (
                    <span className="num">
                      {rotuloPct(adiadas.adiadas, adiadas.doPeriodo)}%
                      <small>
                        {adiadas.adiadas} de {adiadas.doPeriodo} {periodo.noPeriodo}
                      </small>
                    </span>
                  ) : (
                    <span className="num palavra">Nenhuma {periodo.noPeriodo}</span>
                  )
                ) : (
                  <span className="em-breve-rotulo">
                    {tarefas ? "Começa a contar quando o aviso do ClickUp for ligado" : avisoTarefas}
                  </span>
                )}
              </div>
            </div>

            <a href="#tarefas" className="card">
              <div className="card-hd">
                <Ic ponto={(tarefas?.semVencimento.length ?? 0) > 0}>
                  <CalendarOff strokeWidth={1.6} />
                </Ic>
                <Seta />
              </div>
              <div className="card-t">
                Tarefas sem vencimento
                <small>toda entrega precisa de um prazo no ClickUp</small>
              </div>
              <div className="card-ft">
                {tarefas ? (
                  <span className="num">
                    {tarefas.semVencimento.length}
                    <small>{tarefas.semVencimento.length === 1 ? "tarefa aberta" : "tarefas abertas"}</small>
                  </span>
                ) : (
                  <span className="em-breve-rotulo">{avisoTarefas}</span>
                )}
              </div>
            </a>

            <div className="card">
              <div className="card-hd">
                <Ic>
                  <MessageCircle strokeWidth={1.6} />
                </Ic>
              </div>
              <div className="card-t">
                SLA de resposta no grupo
                <small>meta: responder o cliente em até 2h úteis</small>
              </div>
              <div className="card-ft">
                <span className="em-breve-rotulo">Aguardando a conexão do WhatsApp</span>
              </div>
            </div>

            <div className="card">
              <div className="card-hd">
                <Ic>
                  <Send strokeWidth={1.6} />
                </Ic>
              </div>
              <div className="card-t">
                Contato proativo
                <small>meta: 3 por semana em cada cliente</small>
              </div>
              <div className="card-ft">
                <span className="em-breve-rotulo">Aguardando a conexão do WhatsApp</span>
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

            <Link href="/clientes" className="card">
              <div className="card-hd">
                <Ic>
                  <Briefcase strokeWidth={1.6} />
                </Ic>
                <Seta />
              </div>
              <div className="card-t">
                Carteira{alvo?.nivel ? ` · ${alvo.nivel}` : ""}
                <small>
                  {pausados > 0
                    ? `${plural(pausados, "pausado fica", "pausados ficam")} fora da conta`
                    : "Dossiê, contatos e rotina de cada cliente"}
                </small>
              </div>
              <div className="card-ft">
                <span className="num">
                  {clientes.length}
                  <small>{clientes.length === 1 ? "cliente ativo" : "clientes ativos"}</small>
                </span>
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
          </div>
        </section>
      </Cena>

      <Faixa rotulo="Para fazer e tarefas">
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

        <div className="faixa-bloco" id="tarefas">
          <div className="secao-cab">
            <h2>Tarefas no ClickUp</h2>
            {tarefas && tarefas.vencidasAbertas.length > 0 && (
              <span className="cnt">
                <b>{tarefas.vencidasAbertas.length}</b>
                {tarefas.vencidasAbertas.length === 1 ? "vencida" : "vencidas"}
              </span>
            )}
            <p>As abertas com o prazo vencido e as que estão sem data. Cada uma abre no ClickUp.</p>
          </div>
          {!tarefas ? (
            <p className="vazio-escuro">{avisoTarefas}</p>
          ) : vencidasNaLista.length + semDataNaLista.length > 0 ? (
            <>
              <ul className="para-fazer">
                {vencidasNaLista.map((t) => (
                  <ItemTarefa
                    key={t.id}
                    t={t}
                    tom="acento"
                    detalhe={`venceu em ${diaMes(t.vencimento as number)}${t.lista ? ` · ${t.lista}` : ""}`}
                  />
                ))}
                {semDataNaLista.map((t) => (
                  <ItemTarefa key={t.id} t={t} tom="neutro" detalhe={`sem vencimento${t.lista ? ` · ${t.lista}` : ""}`} />
                ))}
              </ul>
              {foraDaLista > 0 && (
                <p className="vazio-escuro">E mais {plural(foraDaLista, "tarefa", "tarefas")} no ClickUp.</p>
              )}
            </>
          ) : (
            <p className="vazio-escuro">Nenhuma tarefa vencida nem sem data: tudo com prazo e em dia.</p>
          )}
        </div>
      </Faixa>
    </>
  );
}
