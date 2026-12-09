"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { Archive, ArrowLeftRight, Plus, RotateCcw, X } from "lucide-react";
import {
  arquivarAssessorAction,
  criarAssessorAction,
  restaurarAssessorAction,
  transferirCarteiraAction,
} from "@/app/hub-actions";
import { RolagemX } from "@/components/rolagem-x";

export interface AssessorDoCadastro {
  id: string;
  nome: string;
  nivel: string;
  /** clientes ativos e pausados */
  carteira: number;
  /** quem entra no Hub como este assessor (usuário ativo ligado em Usuários) */
  acesso: string | null;
  ativo: boolean;
}

type Pedido =
  | { tipo: "novo" }
  | { tipo: "transferir"; assessor: AssessorDoCadastro }
  | { tipo: "arquivar"; assessor: AssessorDoCadastro };

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

const hoje = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/**
 * Cadastro de assessores na aba Assessores (só a diretoria): criar,
 * transferir a carteira para outro assessor e arquivar. Arquivar tira o
 * assessor de todas as listas e guarda o histórico do Coins; quem tem
 * carteira passa os clientes para alguém antes.
 */
export function CadastroAssessores({ assessores, niveis }: { assessores: AssessorDoCadastro[]; niveis: string[] }) {
  const router = useRouter();
  const [pedido, setPedido] = useState<Pedido | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [restaurando, iniciar] = useTransition();

  const ativos = assessores.filter((a) => a.ativo);
  const arquivados = assessores.filter((a) => !a.ativo);

  function restaurar(a: AssessorDoCadastro) {
    setAviso(null);
    iniciar(async () => {
      const r = await restaurarAssessorAction(a.id);
      if (!r.ok) setAviso(`Não deu para restaurar ${a.nome}: ${r.erro}`);
      else router.refresh();
    });
  }

  return (
    <section className="cadastro-assessores" aria-labelledby="t-cadastro">
      <div className="secao-cab">
        <h2 id="t-cadastro">Cadastro de assessores</h2>
        <button type="button" className="btn btn-primario" onClick={() => setPedido({ tipo: "novo" })}>
          <Plus strokeWidth={1.8} aria-hidden="true" />
          Novo assessor
        </button>
        <p>
          Quem aparece como assessor no Hub e no Coins. Apagar o usuário em Usuários tira só o acesso; para o assessor
          sair das listas, arquive aqui. O histórico do Coins fica guardado.
        </p>
      </div>

      <p role="status" className={aviso ? "aviso aviso-erro central-aviso" : "sr-only"}>
        {aviso ?? ""}
      </p>

      <div className="card caixa-tabela central-caixa">
        <RolagemX>
          <table className="tabela tabela-cadastro">
            <caption className="sr-only">Assessores ativos, a carteira e o acesso de cada um.</caption>
            <thead>
              <tr>
                <th scope="col">Assessor</th>
                <th scope="col">Carteira</th>
                <th scope="col">Acesso no Hub</th>
                <th scope="col">
                  <span className="sr-only">Ações</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {ativos.map((a) => (
                <tr key={a.id}>
                  <th scope="row">
                    <span className="grupo-whats">
                      <b>{a.nome}</b>
                      <small>{a.nivel}</small>
                    </span>
                  </th>
                  <td>{a.carteira ? plural(a.carteira, "cliente", "clientes") : <span className="muted">sem clientes</span>}</td>
                  <td>
                    {a.acesso ? (
                      a.acesso
                    ) : (
                      <span className="chip chip-atencao">Sem usuário ativo</span>
                    )}
                  </td>
                  <td>
                    <div className="acoes-cadastro">
                      <button
                        type="button"
                        className="btn btn-secundario"
                        disabled={!a.carteira}
                        onClick={() => setPedido({ tipo: "transferir", assessor: a })}
                      >
                        <ArrowLeftRight strokeWidth={1.6} aria-hidden="true" />
                        Transferir carteira
                        <span className="sr-only"> de {a.nome}</span>
                      </button>
                      <button
                        type="button"
                        className="btn btn-secundario"
                        onClick={() => setPedido({ tipo: "arquivar", assessor: a })}
                      >
                        <Archive strokeWidth={1.6} aria-hidden="true" />
                        Arquivar
                        <span className="sr-only"> {a.nome}</span>
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </RolagemX>
      </div>

      {arquivados.length > 0 && (
        <details className="card dobra arquivados-cadastro">
          <summary>
            Arquivados <span className="muted">{arquivados.length}</span>
          </summary>
          <ul>
            {arquivados.map((a) => (
              <li key={a.id}>
                <span>
                  <b>{a.nome}</b> <small className="muted">{a.nivel}</small>
                </span>
                <button type="button" className="btn btn-secundario" disabled={restaurando} onClick={() => restaurar(a)}>
                  <RotateCcw strokeWidth={1.6} aria-hidden="true" />
                  Restaurar
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}

      {pedido && (
        <DialogoAssessor
          key={pedido.tipo + ("assessor" in pedido ? pedido.assessor.id : "")}
          pedido={pedido}
          outros={ativos.filter((a) => !("assessor" in pedido) || a.id !== pedido.assessor.id)}
          niveis={niveis}
          aoFechar={() => setPedido(null)}
        />
      )}
    </section>
  );
}

function DialogoAssessor({
  pedido,
  outros,
  niveis,
  aoFechar,
}: {
  pedido: Pedido;
  outros: AssessorDoCadastro[];
  niveis: string[];
  aoFechar: () => void;
}) {
  const router = useRouter();
  const caixa = useRef<HTMLDialogElement>(null);
  const [nome, setNome] = useState("");
  const [nivel, setNivel] = useState(niveis[0] ?? "");
  const [entrouEm, setEntrouEm] = useState(hoje);
  const [para, setPara] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [pendente, iniciar] = useTransition();

  useEffect(() => {
    const d = caixa.current;
    if (d && !d.open) d.showModal();
  }, []);

  const fechar = () => caixa.current?.close();
  const assessor = "assessor" in pedido ? pedido.assessor : null;
  const precisaDestino = pedido.tipo === "transferir" || (pedido.tipo === "arquivar" && !!assessor?.carteira);

  const titulo =
    pedido.tipo === "novo"
      ? "Novo assessor"
      : pedido.tipo === "transferir"
        ? `Transferir a carteira de ${assessor?.nome}`
        : `Arquivar ${assessor?.nome}`;

  const explica =
    pedido.tipo === "novo"
      ? "O assessor entra no Hub e no Coins com saldo zero. Para ele entrar no Hub, ligue o usuário dele em Usuários."
      : pedido.tipo === "transferir"
        ? `Os ${plural(assessor?.carteira ?? 0, "cliente ativo ou pausado passa", "clientes ativos e pausados passam")} para o assessor escolhido. Os que saíram ficam no histórico de ${assessor?.nome}.`
        : assessor?.carteira
          ? `${assessor.nome} sai das listas do Hub e do Coins; o histórico de coins fica guardado. Antes, a carteira (${plural(assessor.carteira, "cliente", "clientes")}) passa para outro assessor.`
          : `${assessor?.nome} sai das listas do Hub e do Coins; o histórico de coins fica guardado. Dá para restaurar depois.`;

  function enviar(e: React.FormEvent) {
    e.preventDefault();
    setErro(null);
    iniciar(async () => {
      const r =
        pedido.tipo === "novo"
          ? await criarAssessorAction({ nome, nivel, entrouEm })
          : pedido.tipo === "transferir"
            ? await transferirCarteiraAction(pedido.assessor.id, para)
            : await arquivarAssessorAction(pedido.assessor.id, para || null);
      if (!r.ok) {
        setErro(r.erro);
        return;
      }
      fechar();
      router.refresh();
    });
  }

  const pronto = pedido.tipo === "novo" ? nome.trim().length >= 2 && !!nivel && !!entrouEm : !precisaDestino || !!para;

  return (
    <dialog
      ref={caixa}
      className="dialogo dialogo-estreito"
      aria-labelledby="cadastro-titulo"
      aria-describedby="cadastro-explica"
      onClose={aoFechar}
      onClick={(e) => {
        if (e.target === caixa.current) fechar();
      }}
    >
      <form className="dialogo-form" onSubmit={enviar}>
        <header className="dialogo-topo">
          <div>
            <h2 id="cadastro-titulo">{titulo}</h2>
            <p id="cadastro-explica">{explica}</p>
          </div>
          <button type="button" className="btn-circulo dialogo-fechar" aria-label="Fechar sem salvar" onClick={fechar}>
            <X strokeWidth={1.8} aria-hidden="true" />
          </button>
        </header>

        <div className="dialogo-rolagem" hidden={pedido.tipo !== "novo" && !precisaDestino}>
          <div className="form-grade">
            {pedido.tipo === "novo" ? (
              <>
                <label className="largo">
                  Nome
                  <input
                    className="input"
                    value={nome}
                    onChange={(e) => setNome(e.target.value)}
                    required
                    maxLength={80}
                    autoFocus
                    placeholder="Como aparece para a equipe"
                  />
                </label>
                <label>
                  Nível
                  <select className="input" value={nivel} onChange={(e) => setNivel(e.target.value)}>
                    {niveis.map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Entrou em
                  <input className="input" type="date" value={entrouEm} onChange={(e) => setEntrouEm(e.target.value)} required />
                </label>
              </>
            ) : precisaDestino ? (
              <label className="largo">
                Quem recebe a carteira
                <select className="input" value={para} onChange={(e) => setPara(e.target.value)} required autoFocus>
                  <option value="">Escolha o assessor</option>
                  {outros.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.nome}
                      {o.carteira ? ` (${plural(o.carteira, "cliente", "clientes")})` : ""}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
          </div>
        </div>

        <footer className="dialogo-rodape">
          <span />
          <div className="dialogo-acoes">
            {erro && (
              <span role="alert" className="erro-inline">
                {erro}
              </span>
            )}
            <button type="button" className="btn btn-secundario" onClick={fechar}>
              Cancelar
            </button>
            <button type="submit" className="btn btn-primario" disabled={!pronto || pendente}>
              {pendente
                ? "Salvando…"
                : pedido.tipo === "novo"
                  ? "Criar assessor"
                  : pedido.tipo === "transferir"
                    ? "Transferir carteira"
                    : precisaDestino
                      ? "Transferir e arquivar"
                      : "Arquivar"}
            </button>
          </div>
        </footer>
      </form>
    </dialog>
  );
}
