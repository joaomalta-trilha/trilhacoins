import { redirect } from "next/navigation";
import { obterContexto } from "@/lib/hub/contexto";
import {
  type ClienteRow,
  MigracaoPendenteError,
  diretorioAssessores,
  listarClientes,
  listarOportunidadesOcultas,
} from "@/lib/data/hub";
import { type LeituraOportunidades, buscarOportunidades } from "@/lib/data/clickup";
import { mesDe, nomeDoMes } from "@/lib/hub/reunioes";
import {
  type Andamento,
  type LinhaOportunidade,
  ROTULO_ANDAMENTO,
  andamentoDe,
  podeOcultar,
  podeRegistrar,
  porAssessor,
  resumirOportunidades,
  rotuloDaCategoria,
  rotuloDoStatus,
  semOcultas,
  vincularOportunidades,
} from "@/lib/hub/oportunidades";
import { AvisoMigracao, Cena, Chip, Faixa, PaginaTopo } from "@/components/hub/basicos";
import { SeletorVerComo } from "@/components/hub/ver-como";
import { NovaOportunidade } from "@/components/hub/nova-oportunidade";
import { ItemOportunidade } from "@/components/hub/item-oportunidade";

export const metadata = { title: "Oportunidades" };

const DATA_CURTA = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Maceio", day: "2-digit", month: "2-digit" });
const ORDEM: Andamento[] = ["andamento", "fechada", "encerrada"];
/** Ponto da linha: em andamento espera o comercial; fechada é venda (laranja = concluído). */
const TOM: Record<Andamento, string> = { andamento: "tom-atencao", fechada: "tom-acento", encerrada: "" };

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

function motivo(leitura: Extract<LeituraOportunidades, { ok: false }>): string {
  if (leitura.motivo === "sem-configuracao") return "A ligação com o comercial no ClickUp ainda não foi configurada no servidor.";
  if (leitura.motivo === "chave-recusada") return "O ClickUp recusou a chave do Hub. Avise a diretoria.";
  return "O ClickUp não respondeu agora. Tente de novo em alguns minutos.";
}

/**
 * Oportunidades de upsell (landing page e audiovisual). O cadastro vira
 * tarefa no comercial (ClickUp); a lista embaixo lê o andamento de volta.
 * Assessor: a própria carteira (ou a de quem a gestão está vendo). Gestão:
 * os clientes que o RLS deixa ver, com a conta por assessor.
 */
export default async function OportunidadesPage({ searchParams }: { searchParams: Promise<{ cliente?: string }> }) {
  const ctx = await obterContexto();
  if (!ctx) redirect("/");
  const { cliente: pedido } = await searchParams;
  const gestao = ctx.modo === "gestao";
  const alvo = ctx.assessorAlvo;

  let visiveis: ClienteRow[] = [];
  let migracaoPendente = false;
  try {
    visiveis = await listarClientes();
  } catch (e) {
    if (!(e instanceof MigracaoPendenteError)) throw e;
    migracaoPendente = true;
  }
  const [nomes, leitura, ocultas] = await Promise.all([
    diretorioAssessores()
      .then((l) => new Map(l.map((a) => [a.id, a.nome])))
      .catch(() => new Map<string, string>()),
    buscarOportunidades(),
    listarOportunidadesOcultas().catch(() => new Set<string>()),
  ]);

  const daTela = gestao ? visiveis : visiveis.filter((c) => alvo && c.assessorId === alvo.id);
  const quem = { papel: ctx.sessao.papel, id: ctx.sessao.id, assessorId: ctx.sessao.assessorId };
  const paraRegistrar = daTela.filter((c) => podeRegistrar(quem, c)).map((c) => ({ id: c.id, nome: c.nome, slug: c.slug }));
  const inicial = pedido ? (paraRegistrar.find((c) => c.slug === pedido)?.id ?? null) : null;
  const semConfiguracao = !leitura.ok && leitura.motivo === "sem-configuracao";

  const mes = mesDe(new Date());
  const nomeMes = nomeDoMes(mes).replace(/ de \d{4}$/, "");
  // as apagadas do Hub saem da lista e de todas as contas (no ClickUp continuam)
  const linhas = leitura.ok ? vincularOportunidades(semOcultas(leitura.oportunidades, ocultas), daTela) : [];
  const resumo = resumirOportunidades(
    linhas.map((l) => l.oportunidade),
    mes
  );
  const assessorDa = (l: LinhaOportunidade<ClienteRow>) =>
    l.oportunidade.assessor ?? (l.clientes[0]?.assessorId ? nomes.get(l.clientes[0].assessorId) : undefined) ?? "Sem assessor";
  const ranking = gestao ? porAssessor(linhas.map((l) => ({ assessor: assessorDa(l), oportunidade: l.oportunidade })), mes) : [];

  return (
    <>
      <Cena>
        <PaginaTopo
          titulo="Oportunidades de upsell"
          lede={
            <>
              Landing page e audiovisual para quem já é cliente. Quando o cliente demonstrar interesse, registre aqui: a
              oportunidade vai direto para o comercial, no ClickUp.
              {!gestao && alvo && ctx.sessao.papel !== "assessor" ? ` Você está vendo o Hub como ${alvo.nome} vê.` : ""}
            </>
          }
          lado={
            <div className="placar">
              <div>
                <div className="k">Registradas em {nomeMes}</div>
                <b>{leitura.ok ? resumo.noMes : "–"}</b>
              </div>
              <small>
                {leitura.ok ? (
                  <>
                    {resumo.andamento} em andamento
                    <br />
                    {plural(resumo.fechadas, "fechada", "fechadas")} no total
                  </>
                ) : (
                  "o ClickUp não respondeu"
                )}
              </small>
            </div>
          }
        >
          {!gestao && <SeletorVerComo opcoes={ctx.opcoesVerComo} selecionadoId={alvo?.id ?? null} />}
        </PaginaTopo>

        {migracaoPendente && (
          <div style={{ marginTop: 28 }}>
            <AvisoMigracao />
          </div>
        )}

        <section id="nova" className="secao" aria-labelledby="t-nova">
          <h2 id="t-nova">Nova oportunidade</h2>
          <div className="oportunidade-grade">
            {semConfiguracao ? (
              <div className="aviso aviso-atencao">
                A ligação com o comercial ainda não foi configurada no servidor: falta a lista do ClickUp. Avise a
                diretoria.
              </div>
            ) : paraRegistrar.length ? (
              <NovaOportunidade key={inicial ?? "nova"} clientes={paraRegistrar} clienteInicial={inicial} />
            ) : (
              <div className="card calma">
                <b>Nenhum cliente para registrar agora</b>
                <p>
                  {gestao
                    ? "As oportunidades são registradas para os clientes que você coordena."
                    : "Quando houver clientes ativos na carteira, eles aparecem aqui."}
                </p>
              </div>
            )}
            <aside className="card oportunidade-como" aria-labelledby="t-como">
              <h3 id="t-como">Como funciona</h3>
              <ol className="passos">
                <li>
                  <span>
                    <b>Você registra aqui</b> quando o cliente demonstrar interesse numa landing page ou numa produção
                    audiovisual.
                  </span>
                </li>
                <li>
                  <span>
                    <b>Vira tarefa no comercial:</b> lista Leads & Oportunidades do ClickUp, etapa Lead, com o serviço e
                    o cliente preenchidos.
                  </span>
                </li>
                <li>
                  <span>
                    <b>O comercial segue com a proposta</b>, e o andamento aparece aqui embaixo, lido do ClickUp a cada
                    10 minutos.
                  </span>
                </li>
              </ol>
            </aside>
          </div>
        </section>
      </Cena>

      <Faixa rotulo="Oportunidades registradas">
        <div className="faixa-bloco">
          <div className="secao-cab">
            <h2 id="t-registradas" tabIndex={-1}>
              {gestao ? "Oportunidades da operação" : "Oportunidades da carteira"}
            </h2>
            {leitura.ok && linhas.length > 0 && (
              <span className="cnt">
                <b>{resumo.total}</b>
                {resumo.total === 1 ? "oportunidade" : "oportunidades"}
              </span>
            )}
            <p>O andamento é o do comercial, no ClickUp. Clique numa oportunidade para abrir a tarefa.</p>
          </div>

          {!leitura.ok ? (
            <p className="vazio-escuro">{motivo(leitura)}</p>
          ) : linhas.length === 0 ? (
            <p className="vazio-escuro">
              Nenhuma oportunidade registrada ainda. Quando um cliente demonstrar interesse, registre acima.
            </p>
          ) : (
            <>
              {gestao && (
                <div className="ranking oportunidades-ranking" aria-label="Oportunidades por assessor">
                  {ranking.map((r, i) => (
                    <div key={r.assessor} className={`rrow compacta${i === 0 && r.noMes > 0 ? " p1" : ""}`}>
                      <span className="pos">{i + 1}</span>
                      <span>
                        <span className="nm">{r.assessor}</span>
                        <span className="nv">{plural(r.total, "oportunidade", "oportunidades")} no total</span>
                      </span>
                      <span className="sc">
                        {r.noMes}
                        <small>em {nomeMes}</small>
                      </span>
                      <span className="rchips">
                        {r.andamento > 0 && <Chip tom="atencao">{r.andamento} em andamento</Chip>}
                        {r.fechadas > 0 && <Chip tom="ok">{plural(r.fechadas, "fechada", "fechadas")}</Chip>}
                        {r.encerradas > 0 && <Chip>{plural(r.encerradas, "não avançou", "não avançaram")}</Chip>}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {ORDEM.map((a) => {
                const doGrupo = linhas.filter((l) => andamentoDe(l.oportunidade.status) === a);
                if (!doGrupo.length) return null;
                return (
                  <section key={a} className="oportunidades-grupo" aria-labelledby={`t-${a}`}>
                    <h3 id={`t-${a}`}>
                      {ROTULO_ANDAMENTO[a]} <span className="cnt">{doGrupo.length}</span>
                    </h3>
                    <ul className="para-fazer">
                      {doGrupo.map((l) => {
                        const o = l.oportunidade;
                        return (
                          <ItemOportunidade
                            key={o.id}
                            id={o.id}
                            url={o.url}
                            tom={TOM[a]}
                            titulo={`${l.clientes.map((c) => c.nome).join(" · ")} · ${rotuloDaCategoria(o.categoria)}`}
                            detalhe={[
                              rotuloDoStatus(o.status.status),
                              o.criadaEm ? `registrada em ${DATA_CURTA.format(o.criadaEm)}` : null,
                              gestao ? assessorDa(l) : null,
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                            podeApagar={podeOcultar(quem, l.clientes)}
                            focoAposApagar="t-registradas"
                          />
                        );
                      })}
                    </ul>
                  </section>
                );
              })}
            </>
          )}
        </div>
      </Faixa>
    </>
  );
}
