import Link from "next/link";
import {
  type AcordoDePromocao,
  BASE_MENSAL,
  ehCheckpoint,
  mesAtualChave,
  previsaoDePromocao,
} from "@/lib/trilhacoins";
import { exigirGestao } from "@/lib/auth/sessao";
import {
  listarAcordosDePromocao,
  listarMesesRecentes,
  listarPaineisEquipe,
  mesReferenciaPadrao,
  obterResumoMesEquipe,
  statusDoMes,
} from "@/lib/data/repo";
import { Barra, Card, Resumo, Tag, fmt, fmtPct, rotuloMes } from "@/components/ui";
import { SeletorMes } from "@/components/seletor-mes";
import { SituacaoPromocao } from "@/components/situacao-promocao";
import { PrevisaoPromocao, temDataDePrevisao } from "@/components/previsao-promocao";

export default async function EquipePage({
  searchParams,
}: {
  searchParams: Promise<{ mes?: string }>;
}) {
  await exigirGestao();
  const { mes: mesParam } = await searchParams;
  const mes = mesParam ?? mesReferenciaPadrao();

  const hoje = new Date();
  const mesCorrenteReal = mesAtualChave(hoje);
  const ehCheckpointAgora = ehCheckpoint(mesCorrenteReal);

  const [paineis, resumoMes, status, acordos] = await Promise.all([
    listarPaineisEquipe(hoje),
    obterResumoMesEquipe(mes),
    statusDoMes(mes),
    // Acordo contratual é um extra da previsão: se a leitura falhar, a
    // tabela segue só com a régua de coins.
    listarAcordosDePromocao().catch((): Record<string, AcordoDePromocao> => ({})),
  ]);

  const meses = listarMesesRecentes(14, hoje);
  const proximoCheckpointReal = paineis[0]?.proximoCheckpoint ?? mesCorrenteReal;
  const aptos = paineis.filter((p) => p.aptoPorSaldo);
  const ranking = [...paineis]
    .sort((a, b) => b.pctNivel - a.pctNivel)
    .map((p) => ({ ...p, previsao: previsaoDePromocao({ ...p, acordo: acordos[p.assessorId] }) }));
  const algumAcordo = ranking.some((p) => p.previsao.tipo === "acordo");

  const lancados = resumoMes.filter((r) => r.lancado).length;
  const totalMesEquipe = resumoMes.reduce((s, r) => s + r.totalMes, 0);

  const badgeStatus =
    status === "fechada" ? "Fechado" : status === "sem-apuracao" ? "Sem apuração" : "Aberto";
  const badgeCor = status === "fechada" ? "var(--ok-ink)" : "var(--accent-ink)";

  return (
    <>
      {status === "sem-apuracao" && ehCheckpoint(mes) && (
        <div className="aviso aviso-atencao" style={{ marginBottom: 14 }}>
          {rotuloMes(mes)} é mês de checkpoint e ainda não tem nenhuma apuração lançada. Mês sem
          lançamento não é o mesmo que mês com zero coins — vale conferir antes que passe o
          checkpoint (§9 do briefing).
        </div>
      )}

      <section
        style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 16 }}
      >
        <Resumo
          titulo="Prontos por saldo"
          valor={`${aptos.length}/${paineis.length}`}
          nota="saldo já cobre a próxima transição"
          destaque={aptos.length > 0}
        />
        <Resumo
          titulo="Próximo checkpoint"
          valor={rotuloMes(proximoCheckpointReal)}
          nota="quando as promoções são efetivadas"
        />
      </section>

      <Card style={{ marginTop: 16, padding: 0, overflow: "hidden" }}>
        <div style={{ overflowX: "auto" }}>
          <table className="tabela" style={{ minWidth: 900 }}>
            <thead>
              <tr>
                <th>Assessor</th>
                <th>Nível atual</th>
                <th>Próximo nível</th>
                <th style={{ textAlign: "right" }}>Saldo</th>
                <th style={{ textAlign: "right" }}>Meta</th>
                <th style={{ width: 190 }}>Progresso</th>
                <th>Previsão de promoção</th>
              </tr>
            </thead>
            <tbody>
              {ranking.map((p) => (
                <tr key={p.assessorId}>
                  <td>
                    <Link href={`/coins/assessor/${p.assessorId}`} className="btn-link">
                      {p.nome}
                    </Link>
                  </td>
                  <td style={{ color: "var(--texto-suave)" }}>{p.nivelAtual}</td>
                  <td>{p.proximoNivel ?? "—"}</td>
                  <td style={{ textAlign: "right", fontWeight: 500 }}>{fmt(p.saldo)}</td>
                  <td style={{ textAlign: "right", color: "var(--texto-suave)" }}>
                    {p.custoProximaTransicao ? fmt(p.custoProximaTransicao) : "—"}
                  </td>
                  <td>
                    {p.custoProximaTransicao ? (
                      <>
                        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                          <div style={{ flex: 1 }}>
                            <Barra
                              pct={p.pctNivel}
                              cor={p.aptoPorSaldo ? "var(--ok)" : undefined}
                            />
                          </div>
                          <span style={{ fontWeight: 600, minWidth: 38, textAlign: "right" }}>
                            {fmtPct(p.pctNivel)}%
                          </span>
                        </div>
                        <div style={{ fontSize: 11, color: "var(--texto-suave)", marginTop: 3 }}>
                          {p.faltaCoins > 0 ? `faltam ${fmt(p.faltaCoins)} coins` : "saldo suficiente"}
                        </div>
                      </>
                    ) : (
                      <span style={{ color: "var(--texto-suave)" }}>nível máximo</span>
                    )}
                  </td>
                  <td>
                    {temDataDePrevisao(p.previsao) ? (
                      <PrevisaoPromocao previsao={p.previsao} />
                    ) : (
                      <SituacaoPromocao
                        assessorId={p.assessorId}
                        custoProximaTransicao={p.custoProximaTransicao}
                        aptoPorSaldo={p.aptoPorSaldo}
                        aptoParaPromover={p.aptoParaPromover}
                        requisitoMacro={p.requisitoMacro}
                        ehCheckpointAgora={ehCheckpointAgora}
                        proximoCheckpointReal={proximoCheckpointReal}
                      />
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <p className="nota-rodape" style={{ marginTop: 12 }}>
        A previsão é o checkpoint (março, junho, setembro ou dezembro) em que o saldo cobre a meta
        batendo 100% da base recorrente (1.300 coins/mês), sem bônus, contando o mês corrente ainda
        aberto; os meses são o tempo até o saldo chegar lá. Upsell, indicação e certificação
        antecipam a data.
        {algumAcordo && " Quem tem acordo contratual de promoção aparece com a data do acordo."}
      </p>

      <div
        style={{
          marginTop: 48,
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 12,
          flexWrap: "wrap",
        }}
      >
        <div>
          <h2 style={{ font: "400 26px/1.1 var(--fonte)", letterSpacing: "-0.01em", display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
            Apuração de {rotuloMes(mes)}
            <Tag texto={badgeStatus} cor={badgeCor} />
          </h2>
          <div style={{ fontSize: 13, color: "var(--texto-suave)", marginTop: 6 }}>
            {lancados}/{resumoMes.length} assessores lançados · {fmt(totalMesEquipe)} coins gerados
            de um teto recorrente de {fmt(BASE_MENSAL * resumoMes.length)}
          </div>
        </div>
        <SeletorMes meses={meses} mesAtual={mes} />
      </div>

      <Card style={{ marginTop: 16, padding: 0, overflow: "hidden" }}>
        <div style={{ overflowX: "auto" }}>
          <table className="tabela" style={{ minWidth: 760 }}>
            <thead>
              <tr>
                <th>Assessor</th>
                <th style={{ width: 240 }}>Base do mês (teto 1.300)</th>
                <th style={{ textAlign: "right" }}>Bônus</th>
                <th style={{ textAlign: "right" }}>Total do mês</th>
                <th>Situação no checkpoint</th>
              </tr>
            </thead>
            <tbody>
              {resumoMes.map((r) => {
                const painel = paineis.find((p) => p.assessorId === r.assessorId);
                return (
                  <tr key={r.assessorId}>
                    <td>
                      <Link href={`/coins/assessor/${r.assessorId}`} className="btn-link">
                        {r.nome}
                      </Link>
                      <div style={{ fontSize: 11, color: "var(--texto-suave)" }}>{r.nivel}</div>
                    </td>
                    <td>
                      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <div style={{ flex: 1 }}>
                          <Barra pct={r.pctBase} />
                        </div>
                        <span style={{ minWidth: 78, textAlign: "right" }}>
                          {fmt(r.coinsRecorrente)}{" "}
                          <span style={{ color: "var(--texto-suave)" }}>
                            · {Math.round(r.pctBase)}%
                          </span>
                        </span>
                      </div>
                      {!r.lancado && (
                        <span style={{ fontSize: 11, color: "var(--accent-ink)" }}>sem lançamento</span>
                      )}
                    </td>
                    <td style={{ textAlign: "right" }}>{r.coinsBonus ? `+${fmt(r.coinsBonus)}` : "—"}</td>
                    <td style={{ textAlign: "right", fontWeight: 600 }}>{fmt(r.totalMes)}</td>
                    <td>
                      {painel && (
                        <SituacaoPromocao
                          assessorId={painel.assessorId}
                          custoProximaTransicao={painel.custoProximaTransicao}
                          aptoPorSaldo={painel.aptoPorSaldo}
                          aptoParaPromover={painel.aptoParaPromover}
                          requisitoMacro={painel.requisitoMacro}
                          ehCheckpointAgora={ehCheckpointAgora}
                          proximoCheckpointReal={proximoCheckpointReal}
                        />
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  );
}
