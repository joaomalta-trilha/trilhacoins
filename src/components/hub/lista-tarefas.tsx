import { ExternalLink } from "lucide-react";
import { type Prioridade, type TarefaDoAssessor, diasDeAtraso } from "@/lib/hub/tarefas";

const ROTULO_DA_PRIORIDADE: Record<Prioridade, string> = {
  urgente: "Urgente",
  alta: "Alta",
  normal: "Normal",
  baixa: "Baixa",
};

/** Uma tarefa pronta para a lista: cliente e prazo já resolvidos. */
export interface LinhaDeTarefa {
  id: string;
  nome: string;
  url: string;
  lista: string;
  cliente: string | null;
  prioridade: Prioridade | null;
  prazo: string;
  prazoDetalhe?: string;
  concluida?: boolean;
}

/**
 * Tarefas do ClickUp, uma por linha: nome (e a lista), cliente, prazo e
 * prioridade. Cada linha abre a tarefa no ClickUp. Serve à faixa escura do
 * Início e ao fundo claro da Assessoria (`claro`).
 */
export function ListaDeTarefas({
  tarefas,
  tom,
  claro,
}: {
  tarefas: LinhaDeTarefa[];
  tom: "acento" | "atencao";
  claro?: boolean;
}) {
  return (
    <ul className={`lista-tarefas${claro ? " claro" : ""}`}>
      <li className="lista-tarefas-cab" aria-hidden="true">
        <span />
        <span>Tarefa</span>
        <span>Cliente</span>
        <span>Prazo</span>
        <span>Prioridade</span>
        <span />
      </li>
      {tarefas.map((t) => (
        <li key={t.id}>
          <a
            href={t.url}
            className={`tarefa-linha tom-${t.concluida ? "feita" : tom}`}
            target="_blank"
            rel="noreferrer"
          >
            <i className="para-fazer-ponto" aria-hidden="true" />
            <span className="tarefa-nome">
              <b>{t.nome}</b>
              <small>{[t.lista, t.concluida ? "concluída" : null].filter(Boolean).join(" · ")}</small>
            </span>
            <span className={`tarefa-cliente${t.cliente ? "" : " sem-valor"}`}>
              <span className="sr-only">Cliente: </span>
              {t.cliente ?? "Sem cliente"}
            </span>
            <span className="tarefa-prazo">
              <span className="sr-only">Prazo: </span>
              {t.prazo}
              {t.prazoDetalhe && <small>{t.prazoDetalhe}</small>}
            </span>
            <span className={`prio prio-${t.prioridade ?? "sem"}`}>
              <span className="sr-only">Prioridade: </span>
              {t.prioridade ? ROTULO_DA_PRIORIDADE[t.prioridade] : "Sem prioridade"}
            </span>
            <ExternalLink strokeWidth={1.6} aria-hidden="true" />
            <span className="sr-only">(abre no ClickUp)</span>
          </a>
        </li>
      ))}
    </ul>
  );
}

const diaMes = (ms: number) =>
  new Date(ms).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Maceio" });

/** Tarefa atrasada: o dia em que venceu e há quantos dias. */
export function linhaAtrasada(t: TarefaDoAssessor, cliente: string | null, agora: Date): LinhaDeTarefa {
  const dias = diasDeAtraso(t.vencimento as number, agora);
  return {
    id: t.id,
    nome: t.nome,
    url: t.url,
    lista: t.lista,
    cliente,
    prioridade: t.prioridade ?? null,
    prazo: diaMes(t.vencimento as number),
    prazoDetalhe: dias === 1 ? "há 1 dia" : `há ${dias} dias`,
  };
}

/** Tarefa de um dia: o prazo é o rótulo do dia ("Hoje", "12/12"). */
export function linhaDoDia(t: TarefaDoAssessor, cliente: string | null, prazo: string): LinhaDeTarefa {
  return {
    id: t.id,
    nome: t.nome,
    url: t.url,
    lista: t.lista,
    cliente,
    prioridade: t.prioridade ?? null,
    prazo,
    concluida: t.concluida,
  };
}
