"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { ExternalLink, Trash2 } from "lucide-react";
import { ocultarOportunidadeAction } from "@/app/hub-actions";

/**
 * Uma oportunidade na faixa escura. A linha abre a tarefa no ClickUp; quem
 * cuida do cliente pode apagá-la do Hub, confirmando na própria linha. No
 * ClickUp a tarefa continua com o comercial.
 */
export function ItemOportunidade({
  id,
  url,
  titulo,
  detalhe,
  tom,
  podeApagar,
  focoAposApagar,
}: {
  id: string;
  url: string;
  titulo: string;
  detalhe: string;
  /** classe do ponto: tom-atencao, tom-acento ou vazio */
  tom: string;
  podeApagar: boolean;
  /** id do elemento que recebe o foco quando a linha some */
  focoAposApagar: string;
}) {
  const router = useRouter();
  const [pendente, iniciar] = useTransition();
  const [confirmando, setConfirmando] = useState(false);
  const [apagada, setApagada] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const grupo = useRef<HTMLDivElement>(null);
  const botaoApagar = useRef<HTMLButtonElement>(null);
  const devolverFoco = useRef(false);

  // a pergunta recebe o foco ao abrir; ao fechar, o foco volta para a lixeira
  useEffect(() => {
    if (confirmando) grupo.current?.focus();
    else if (devolverFoco.current) {
      devolverFoco.current = false;
      botaoApagar.current?.focus();
    }
  }, [confirmando]);

  function fechar() {
    devolverFoco.current = true;
    setConfirmando(false);
  }

  function apagar() {
    setErro(null);
    iniciar(async () => {
      const r = await ocultarOportunidadeAction(id);
      if (!r.ok) {
        setErro(r.erro);
        fechar();
        return;
      }
      setApagada(true);
      document.getElementById(focoAposApagar)?.focus();
      router.refresh();
    });
  }

  if (apagada) return null;

  return (
    <li className={`oportunidade-item${confirmando ? " confirmando" : ""}`}>
      {confirmando ? (
        <div
          ref={grupo}
          className="oportunidade-confirma"
          role="group"
          aria-label={`Apagar ${titulo} do Hub`}
          tabIndex={-1}
          onKeyDown={(e) => {
            if (e.key === "Escape" && !pendente) fechar();
          }}
        >
          <span className="para-fazer-texto">
            <b>Apagar {titulo} do Hub?</b>
            <small>Ela sai da lista e das contagens do Hub. No ClickUp, a tarefa continua com o comercial.</small>
          </span>
          <span className="oportunidade-confirma-acoes">
            <button type="button" className="btn btn-perigo" disabled={pendente} onClick={apagar}>
              {pendente ? "Apagando…" : "Sim, apagar"}
            </button>
            <button type="button" className="btn btn-secundario" disabled={pendente} onClick={fechar}>
              Cancelar
            </button>
          </span>
        </div>
      ) : (
        <>
          <a href={url} target="_blank" rel="noreferrer" className={`para-fazer-item ${tom}`}>
            <i className="para-fazer-ponto" aria-hidden="true" />
            <span className="para-fazer-texto">
              <b>{titulo}</b>
              <small>{detalhe}</small>
            </span>
            <ExternalLink strokeWidth={1.6} aria-hidden="true" />
            <span className="sr-only">(abre no ClickUp)</span>
          </a>
          {podeApagar && (
            <button
              ref={botaoApagar}
              type="button"
              className="oportunidade-apagar"
              aria-label={`Apagar ${titulo} do Hub`}
              title="Apagar do Hub"
              onClick={() => {
                setErro(null);
                setConfirmando(true);
              }}
            >
              <Trash2 strokeWidth={1.6} aria-hidden="true" />
            </button>
          )}
        </>
      )}
      {erro && (
        <p role="alert" className="oportunidade-erro">
          {erro}
        </p>
      )}
    </li>
  );
}
