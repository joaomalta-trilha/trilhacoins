"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { RefreshCw } from "lucide-react";
import {
  atualizarGruposWhatsAppAction,
  ligarGrupoWhatsAppAction,
  marcarRemetenteWhatsAppAction,
} from "@/app/hub-actions";
import { RolagemX } from "@/components/rolagem-x";

export interface LinhaGrupo {
  id: string;
  nome: string;
  participantes: number | null;
  /** "12/11" da última mensagem, quando o serviço informa */
  ultima: string | null;
  /** id do cliente, "nao-e-de-cliente" ou "" (sem vínculo) */
  escolha: string;
  /** o número da Trilha não está mais no grupo (só o vínculo salvo sobrou) */
  saiu: boolean;
  sugestao: { id: string; nome: string } | null;
}

export interface LinhaRemetente {
  id: string;
  nome: string;
  numero: string;
  /** id da pessoa da Trilha ou "" */
  pessoaId: string;
  peloNumero: boolean;
  sugestao: { id: string; nome: string } | null;
}

type Filtro = "sem-vinculo" | "todos";

const NAO_E_DE_CLIENTE = "nao-e-de-cliente";

/**
 * Grupos do WhatsApp ligados a clientes (mudou, gravou) e, embaixo, quem
 * fala nos grupos ligados, para a gestão marcar quem é da Trilha.
 */
export function VinculoWhatsApp({
  grupos,
  clientes,
  remetentes,
  pessoas,
  lidosEm,
}: {
  grupos: LinhaGrupo[];
  clientes: { id: string; nome: string }[];
  remetentes: LinhaRemetente[];
  pessoas: { id: string; nome: string }[];
  lidosEm: string | null;
}) {
  const router = useRouter();
  const [filtro, setFiltro] = useState<Filtro>(() => (grupos.some((g) => !g.escolha) ? "sem-vinculo" : "todos"));
  const [local, setLocal] = useState<Record<string, string>>({});
  const [localPessoa, setLocalPessoa] = useState<Record<string, string>>({});
  const [aviso, setAviso] = useState<string | null>(null);
  const [atualizando, iniciarAtualizacao] = useTransition();
  const [, iniciar] = useTransition();

  // lista nova do servidor depois de salvar: as escolhas locais somem
  const [base, setBase] = useState({ grupos, remetentes });
  if (base.grupos !== grupos || base.remetentes !== remetentes) {
    setBase({ grupos, remetentes });
    setLocal({});
    setLocalPessoa({});
  }

  const comLocal = grupos.map((g) => (g.id in local ? { ...g, escolha: local[g.id] } : g));
  const semVinculo = comLocal.filter((g) => !g.escolha).length;
  const visiveis = filtro === "sem-vinculo" ? comLocal.filter((g) => !g.escolha) : comLocal;
  const nomeDoCliente = new Map(clientes.map((c) => [c.id, c.nome]));

  function ligar(g: LinhaGrupo, escolha: string) {
    setAviso(null);
    setLocal((x) => ({ ...x, [g.id]: escolha }));
    iniciar(async () => {
      const r = await ligarGrupoWhatsAppAction({ id: g.id, nome: g.nome }, escolha || null);
      if (!r.ok) {
        setLocal((x) => {
          const resto = { ...x };
          delete resto[g.id];
          return resto;
        });
        setAviso(`Não deu para salvar ${g.nome}: ${r.erro}`);
        return;
      }
      router.refresh();
    });
  }

  function marcar(r: LinhaRemetente, pessoaId: string) {
    setAviso(null);
    setLocalPessoa((x) => ({ ...x, [r.id]: pessoaId }));
    iniciar(async () => {
      const res = await marcarRemetenteWhatsAppAction(r.id, pessoaId || null);
      if (!res.ok) {
        setLocalPessoa((x) => {
          const resto = { ...x };
          delete resto[r.id];
          return resto;
        });
        setAviso(`Não deu para marcar ${r.nome}: ${res.erro}`);
        return;
      }
      router.refresh();
    });
  }

  function atualizar() {
    setAviso(null);
    iniciarAtualizacao(async () => {
      const r = await atualizarGruposWhatsAppAction();
      if (!r.ok) setAviso(r.erro);
      else router.refresh();
    });
  }

  const horaLida = lidosEm
    ? new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Maceio", hour: "2-digit", minute: "2-digit" }).format(new Date(lidosEm))
    : null;

  return (
    <div className="vinculo-clickup">
      <div className="ferramentas">
        <div className="pills sub-pills" role="group" aria-label="Filtrar grupos">
          <button type="button" className="pill" aria-pressed={filtro === "sem-vinculo"} onClick={() => setFiltro("sem-vinculo")}>
            Sem vínculo
            <em>{semVinculo}</em>
          </button>
          <button type="button" className="pill" aria-pressed={filtro === "todos"} onClick={() => setFiltro("todos")}>
            Todos
            <em>{comLocal.length}</em>
          </button>
        </div>
        <div className="atualizar-reunioes">
          <button type="button" className="btn btn-secundario" onClick={atualizar} disabled={atualizando}>
            <RefreshCw strokeWidth={1.6} aria-hidden="true" className={atualizando ? "girando" : undefined} />
            {atualizando ? "Lendo o WhatsApp…" : "Atualizar agora"}
          </button>
          <span className="muted pequeno">{horaLida ? `Grupos lidos às ${horaLida}` : ""}</span>
        </div>
      </div>

      <p role="status" className={aviso ? "aviso aviso-erro central-aviso" : "sr-only"}>
        {aviso ?? ""}
      </p>

      <div className="card caixa-tabela central-caixa">
        <RolagemX>
          <table className="tabela tabela-vinculo">
            <caption className="sr-only">Grupos do WhatsApp da Trilha e o cliente de cada um.</caption>
            <thead>
              <tr>
                <th scope="col">Grupo no WhatsApp</th>
                <th scope="col">Cliente</th>
                <th scope="col">Situação</th>
              </tr>
            </thead>
            <tbody>
              {visiveis.map((g) => (
                <tr key={g.id}>
                  <th scope="row">
                    <span className="grupo-whats">
                      <b>{g.nome}</b>
                      <small>
                        {[g.participantes !== null ? `${g.participantes} pessoas` : null, g.ultima ? `última mensagem ${g.ultima}` : null]
                          .filter(Boolean)
                          .join(" · ")}
                      </small>
                    </span>
                  </th>
                  <td>
                    <select
                      className={`celula-select vinculo-select${g.escolha ? "" : " vazia alerta"}`}
                      value={g.escolha}
                      aria-label={`Cliente do grupo ${g.nome}`}
                      onChange={(e) => ligar(g, e.target.value)}
                    >
                      <option value="">Sem vínculo</option>
                      <option value={NAO_E_DE_CLIENTE}>Não é de cliente</option>
                      {g.escolha && g.escolha !== NAO_E_DE_CLIENTE && !nomeDoCliente.has(g.escolha) && (
                        <option value={g.escolha}>Cliente fora da lista</option>
                      )}
                      {clientes.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.nome}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <div className="vinculo-situacao">
                      {g.saiu ? (
                        <span className="chip chip-atencao">O número da Trilha saiu do grupo</span>
                      ) : !g.escolha ? (
                        <>
                          <span className="chip chip-acento">Sem vínculo: nada é guardado</span>
                          {g.sugestao && (
                            <button type="button" className="btn btn-secundario" onClick={() => ligar(g, g.sugestao!.id)}>
                              Usar {g.sugestao.nome}
                            </button>
                          )}
                        </>
                      ) : g.escolha === NAO_E_DE_CLIENTE ? (
                        <span className="chip">Não é de cliente</span>
                      ) : (
                        <span className="chip chip-ok">Ligado</span>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </RolagemX>
        {visiveis.length === 0 && (
          <div className="vazio central-vazio">
            <b>{comLocal.length === 0 ? "O número da Trilha ainda não está em nenhum grupo" : "Todos os grupos têm vínculo"}</b>
            <p>
              {comLocal.length === 0
                ? "Quando o número entrar nos grupos dos clientes, eles aparecem aqui."
                : "Veja a lista completa em Todos."}
            </p>
          </div>
        )}
      </div>

      <section className="whats-pessoas" aria-labelledby="t-quem-fala">
        <div className="secao-cab">
          <h2 id="t-quem-fala">Quem é da Trilha</h2>
          <p>
            Quem já falou nos grupos ligados. Quem tem o WhatsApp cadastrado em Usuários é reconhecido sozinho; o resto, a
            gestão marca aqui. É assim que o Hub sabe quando o cliente foi respondido.
          </p>
        </div>
        {remetentes.length === 0 ? (
          <div className="vazio central-vazio">
            <b>Ninguém falou ainda nos grupos ligados</b>
            <p>As pessoas aparecem aqui conforme as mensagens chegam.</p>
          </div>
        ) : (
          <div className="card caixa-tabela central-caixa">
            <RolagemX>
              <table className="tabela tabela-vinculo">
                <caption className="sr-only">Quem fala nos grupos e se é da Trilha.</caption>
                <thead>
                  <tr>
                    <th scope="col">Pessoa no WhatsApp</th>
                    <th scope="col">Da Trilha?</th>
                    <th scope="col">Situação</th>
                  </tr>
                </thead>
                <tbody>
                  {remetentes.map((r) => {
                    const pessoaId = r.id in localPessoa ? localPessoa[r.id] : r.pessoaId;
                    const peloNumero = r.peloNumero && !(r.id in localPessoa);
                    return (
                      <tr key={r.id}>
                        <th scope="row">
                          <span className="grupo-whats">
                            <b>{r.nome}</b>
                            <small>{r.numero}</small>
                          </span>
                        </th>
                        <td>
                          <select
                            className="celula-select vinculo-select"
                            value={pessoaId}
                            aria-label={`Quem é ${r.nome}`}
                            onChange={(e) => marcar(r, e.target.value)}
                          >
                            <option value="">Não é da Trilha</option>
                            {pessoas.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.nome}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td>
                          <div className="vinculo-situacao">
                            {pessoaId ? (
                              <span className="chip chip-ok">{peloNumero ? "Pelo WhatsApp de Usuários" : "Da Trilha"}</span>
                            ) : r.sugestao ? (
                              <button type="button" className="btn btn-secundario" onClick={() => marcar(r, r.sugestao!.id)}>
                                É {r.sugestao.nome}?
                              </button>
                            ) : (
                              <span className="chip">Cliente ou outra pessoa</span>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </RolagemX>
          </div>
        )}
      </section>
    </div>
  );
}
