"use client";

import { useState } from "react";
import { type LinhaDeTarefa, ListaDeTarefas } from "@/components/hub/lista-tarefas";

export interface DiaDaSemana {
  /** "2026-12-10" */
  dia: string;
  /** "Seg" */
  curto: string;
}

const NOMES = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];

/** "quinta, 10/12" de "2026-12-10". */
function rotuloDoDia(dia: string): string {
  const [a, m, d] = dia.split("-").map(Number);
  const semana = NOMES[new Date(Date.UTC(a, m - 1, d)).getUTCDay()];
  return `${semana}, ${String(d).padStart(2, "0")}/${String(m).padStart(2, "0")}`;
}

/**
 * Tarefas na Assessoria do assessor: as atrasadas e as que vencem num dia,
 * hoje por padrão. As pílulas são os dias úteis da semana; o campo de data
 * escolhe qualquer outro dia. Cada tarefa abre no ClickUp.
 */
export function TarefasDaSemana({
  hoje,
  semana,
  atrasadas,
  porDia,
  aviso,
}: {
  hoje: string;
  semana: DiaDaSemana[];
  atrasadas: LinhaDeTarefa[];
  porDia: Record<string, LinhaDeTarefa[]>;
  /** por que não há tarefas (ClickUp fora do ar, usuário não achado) */
  aviso: string | null;
}) {
  const [dia, setDia] = useState(hoje);
  const doDia = (porDia[dia] ?? []).map((t) => ({ ...t, prazo: dia === hoje ? "Hoje" : rotuloDoDia(dia).split(", ")[1] }));
  const abertas = doDia.filter((t) => !t.concluida).length;
  const titulo = dia === hoje ? "Tarefas pra hoje" : `Tarefas pra ${rotuloDoDia(dia)}`;

  return (
    <>
      <section className="secao" id="atrasadas" aria-labelledby="t-atrasadas">
        <div className="secao-cab">
          <h2 id="t-atrasadas">Tarefas atrasadas</h2>
          {!aviso && (
            <span className="cnt">
              <b>{atrasadas.length}</b>
              {atrasadas.length === 1 ? "tarefa" : "tarefas"}
            </span>
          )}
          <p>
            Abertas com o prazo vencido, nas listas de trabalho do ClickUp (otimizações, relatórios, gestão das campanhas,
            trackeamento, chatbot, designer, check-in&apos;s e onboarding). Cada uma abre no ClickUp.
          </p>
        </div>
        {aviso ? (
          <div className="vazio">
            <b>Tarefas indisponíveis agora</b>
            <p>{aviso}</p>
          </div>
        ) : atrasadas.length ? (
          <ListaDeTarefas tarefas={atrasadas} tom="acento" claro />
        ) : (
          <div className="vazio">
            <b>Nenhuma tarefa atrasada</b>
            <p>Tudo com prazo em dia.</p>
          </div>
        )}
      </section>

      <section className="secao" id="tarefas-do-dia" aria-labelledby="t-do-dia">
        <div className="secao-cab">
          <h2 id="t-do-dia">{titulo}</h2>
          <div className="filtro-dia">
            <div className="pills sub-pills" role="group" aria-label="Dia das tarefas">
              {semana.map((d) => (
                <button key={d.dia} type="button" className="pill" aria-pressed={d.dia === dia} onClick={() => setDia(d.dia)}>
                  {d.curto}
                  {d.dia === hoje && <em className="hoje">hoje</em>}
                </button>
              ))}
            </div>
            <label className="campo-dia">
              <span className="sr-only">Outro dia</span>
              <input
                type="date"
                className="input"
                value={dia}
                onChange={(e) => e.target.value && setDia(e.target.value)}
              />
            </label>
          </div>
          {!aviso && doDia.length > 0 && (
            <p>
              {abertas} {abertas === 1 ? "aberta" : "abertas"}
              {doDia.length > abertas ? ` e ${doDia.length - abertas} concluída${doDia.length - abertas === 1 ? "" : "s"}` : ""},
              da mais urgente para a menos.
            </p>
          )}
        </div>
        {aviso ? null : doDia.length ? (
          <ListaDeTarefas tarefas={doDia} tom="atencao" claro />
        ) : (
          <div className="vazio">
            <b>Nenhuma tarefa {dia === hoje ? "vence hoje" : `para ${rotuloDoDia(dia)}`}</b>
            <p>Use os dias da semana ou escolha outra data.</p>
          </div>
        )}
      </section>
    </>
  );
}
