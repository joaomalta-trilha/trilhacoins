import { BASE_MENSAL, type PrevisaoDePromocao, ehCheckpoint } from "@/lib/trilhacoins";
import { notaDaPrevisao } from "./previsao-promocao";
import { fmt, rotuloMes } from "./ui";

export function MetricaEscura({ rotulo, valor, nota }: { rotulo: string; valor: string; nota: string }) {
  return (
    <div className="metrica-escura">
      <span>{rotulo}</span>
      <b>{valor}</b>
      <small>{nota}</small>
    </div>
  );
}

/**
 * Coins por mês: colunas finas com o total no topo, a base recorrente
 * embaixo e o bônus em cima, e a linha da base de 1.300 rotulada ao lado.
 * Passar o mouse ou o teclado numa coluna mostra base e bônus; o leitor
 * de tela lê a mesma conta numa frase por mês.
 */
export function GraficoHistorico({
  historico,
}: {
  historico: { mes: string; coinsRecorrente: number; coinsBonus: number }[];
}) {
  const totais = historico.map((h) => h.coinsRecorrente + h.coinsBonus);
  const teto = Math.max(BASE_MENSAL, ...totais, 1);
  const pct = (v: number) => `${(v / teto) * 100}%`;

  return (
    <div className="hist">
      <div className="hist-plot" style={{ ["--meses" as string]: historico.length }}>
        <div className="hist-base" style={{ bottom: pct(BASE_MENSAL) }} aria-hidden="true">
          <span>base {fmt(BASE_MENSAL)}</span>
        </div>
        <ol className="hist-colunas" aria-label="Histórico mensal de coins">
          {historico.map((h, i) => {
            const total = totais[i];
            const checkpoint = ehCheckpoint(h.mes);
            return (
              <li key={h.mes} className="hist-coluna" tabIndex={0}>
                <span className="sr-only">
                  {rotuloMes(h.mes)}
                  {checkpoint ? " (checkpoint)" : ""}: {fmt(total)} coins, sendo {fmt(h.coinsRecorrente)} da base
                  recorrente e {fmt(h.coinsBonus)} de bônus.
                </span>
                <span className="hist-pilha" style={{ height: pct(total) }} aria-hidden="true">
                  {h.coinsBonus > 0 && <i className="hist-bonus" style={{ flexGrow: h.coinsBonus }} />}
                  {h.coinsRecorrente > 0 && <i className="hist-recorrente" style={{ flexGrow: h.coinsRecorrente }} />}
                </span>
                <b className="hist-valor" style={{ bottom: `calc(${pct(total)} + 8px)` }} aria-hidden="true">
                  {fmt(total)}
                </b>
                <span className={`hist-mes${checkpoint ? " checkpoint" : ""}`} aria-hidden="true">
                  {rotuloMes(h.mes)}
                  {checkpoint && <small>checkpoint</small>}
                </span>
                <span className="hist-dica" aria-hidden="true">
                  <small>
                    {rotuloMes(h.mes)}
                    {checkpoint ? " · checkpoint" : ""}
                  </small>
                  <b>{fmt(total)} coins</b>
                  <span>
                    <i style={{ ["--c" as string]: "var(--ink)" }} />
                    <b>{fmt(h.coinsRecorrente)}</b> base recorrente
                  </span>
                  <span>
                    <i style={{ ["--c" as string]: "var(--accent)" }} />
                    <b>{fmt(h.coinsBonus)}</b> bônus
                  </span>
                </span>
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
}

export function BlocoCheckpoint({
  proximoCheckpoint,
  projetadoNoCheckpoint,
  custoProximaTransicao,
  mesesAtePromocao,
  checkpointProvavel,
  saldoSuficiente,
  acordo,
}: {
  proximoCheckpoint: string;
  projetadoNoCheckpoint: number;
  custoProximaTransicao: number | null;
  mesesAtePromocao: number | null;
  checkpointProvavel: string | null;
  saldoSuficiente: boolean;
  /** acordo contratual que chega antes da projeção (só a diretoria lê o log de onde ele vem) */
  acordo?: Extract<PrevisaoDePromocao, { tipo: "acordo" }> | null;
}) {
  if (custoProximaTransicao === null) {
    return (
      <div className="card">
        <div className="card-t" style={{ marginTop: 0 }}>
          Checkpoint
          <small>Nível máximo da trilha: não há próxima transição a projetar.</small>
        </div>
      </div>
    );
  }

  return (
    <div className="card">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 16, flexWrap: "wrap" }}>
        <div>
          <div className="rotulo">Próximo checkpoint</div>
          <div className="resumo-num">{rotuloMes(proximoCheckpoint)}</div>
        </div>
        <div>
          <div className="rotulo">Projeção a 100% no checkpoint</div>
          <div className="resumo-num">
            {fmt(projetadoNoCheckpoint)}
            <span style={{ fontSize: 13, color: "var(--muted)", letterSpacing: 0, marginLeft: 6 }}>
              de {fmt(custoProximaTransicao)}
            </span>
          </div>
        </div>
      </div>

      <div className={`checkpoint-data${saldoSuficiente ? " ok" : ""}`}>
        <span>Data provável da promoção</span>
        {acordo ? (
          <b>
            {rotuloMes(acordo.mes)}
            <small>{notaDaPrevisao(acordo)}</small>
          </b>
        ) : (
          <b>
            {checkpointProvavel ? rotuloMes(checkpointProvavel) : "—"}
            {mesesAtePromocao !== null && (
              <small>
                {mesesAtePromocao} {mesesAtePromocao === 1 ? "mês" : "meses"} a 100% da base
              </small>
            )}
          </b>
        )}
      </div>
    </div>
  );
}
