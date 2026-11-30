"use client";

import { Check, Clapperboard, ExternalLink, PanelsTopLeft } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import { registrarOportunidadeAction } from "@/app/hub-actions";
import { CATEGORIAS, type Categoria, DESCRITIVO_MAX, DESCRITIVO_MIN } from "@/lib/hub/oportunidades";

const ICONE: Record<Categoria, typeof PanelsTopLeft> = { landing_page: PanelsTopLeft, audiovisual: Clapperboard };

interface Enviada {
  nome: string;
  url: string;
  semVinculo: boolean;
}

/**
 * Cadastro da oportunidade de upsell: categoria, cliente e descritivo. Ao
 * enviar, o servidor cria a tarefa no comercial (ClickUp) e a tela mostra
 * o link dela; nada fica salvo no Hub.
 */
export function NovaOportunidade({
  clientes,
  clienteInicial,
}: {
  clientes: { id: string; nome: string }[];
  clienteInicial: string | null;
}) {
  const router = useRouter();
  const id = useId();
  const [pendente, iniciar] = useTransition();
  const [categoria, setCategoria] = useState<Categoria | null>(null);
  const [clienteId, setClienteId] = useState(clienteInicial ?? (clientes.length === 1 ? clientes[0].id : ""));
  const [descritivo, setDescritivo] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [enviada, setEnviada] = useState<Enviada | null>(null);
  const tituloEnviada = useRef<HTMLHeadingElement>(null);
  const primeira = useRef<HTMLInputElement>(null);
  const voltarAoFormulario = useRef(false);

  useEffect(() => {
    if (enviada) tituloEnviada.current?.focus();
    else if (voltarAoFormulario.current) {
      voltarAoFormulario.current = false;
      primeira.current?.focus();
    }
  }, [enviada]);

  function enviar(e: React.FormEvent) {
    e.preventDefault();
    setErro(null);
    if (!categoria) return setErro("Escolha se é landing page ou audiovisual.");
    if (!clienteId) return setErro("Escolha o cliente.");
    if (descritivo.trim().length < DESCRITIVO_MIN) {
      return setErro(`Conte um pouco mais no descritivo: pelo menos ${DESCRITIVO_MIN} caracteres.`);
    }
    iniciar(async () => {
      const r = await registrarOportunidadeAction({ categoria, clienteId, descritivo });
      if (!r.ok) {
        setErro(r.erro);
        return;
      }
      setEnviada({ nome: r.nome, url: r.url, semVinculo: r.semVinculo });
      setCategoria(null);
      setDescritivo("");
      router.refresh();
    });
  }

  function registrarOutra() {
    voltarAoFormulario.current = true;
    setEnviada(null);
  }

  if (enviada) {
    return (
      <div className="card oportunidade-enviada">
        <span className="oportunidade-ok" aria-hidden="true">
          <Check strokeWidth={2} />
        </span>
        <h3 ref={tituloEnviada} tabIndex={-1}>
          Enviada ao comercial
        </h3>
        <p>
          <b>{enviada.nome}</b> entrou na lista Leads & Oportunidades do ClickUp, na etapa Lead.
        </p>
        {enviada.semVinculo && (
          <p className="oportunidade-nota">
            Este cliente ainda não está ligado ao ClickUp no Hub, então a oportunidade não aparece na lista daqui. A
            gestão faz a ligação em Clientes → ClickUp.
          </p>
        )}
        <div className="oportunidade-acoes">
          <a href={enviada.url} target="_blank" rel="noreferrer" className="btn btn-secundario">
            <ExternalLink strokeWidth={1.6} aria-hidden="true" />
            Abrir no ClickUp
          </a>
          <button type="button" className="btn btn-primario" onClick={registrarOutra}>
            Registrar outra
          </button>
        </div>
      </div>
    );
  }

  const sobre = CATEGORIAS.find((c) => c.valor === categoria)?.sobre;
  return (
    <form className="card oportunidade-form" onSubmit={enviar} noValidate>
      <fieldset className="oportunidade-campo">
        <legend>O que o cliente quer?</legend>
        <div className="pills">
          {CATEGORIAS.map((c, i) => {
            const Icone = ICONE[c.valor];
            return (
              <label key={c.valor} className="pill pill-escolha">
                <input
                  ref={i === 0 ? primeira : undefined}
                  type="radio"
                  className="sr-only"
                  name={`${id}-categoria`}
                  value={c.valor}
                  checked={categoria === c.valor}
                  onChange={() => setCategoria(c.valor)}
                />
                <Icone strokeWidth={1.6} aria-hidden="true" />
                {c.rotulo}
              </label>
            );
          })}
        </div>
        <p className="oportunidade-sobre">{sobre ?? "Escolha uma das duas frentes de upsell."}</p>
      </fieldset>

      <label className="oportunidade-campo">
        <span>Cliente</span>
        <select className="input" value={clienteId} onChange={(e) => setClienteId(e.target.value)}>
          <option value="">Escolha o cliente</option>
          {clientes.map((c) => (
            <option key={c.id} value={c.id}>
              {c.nome}
            </option>
          ))}
        </select>
      </label>

      <label className="oportunidade-campo">
        <span>
          Descritivo <small>vai na descrição da tarefa do comercial</small>
        </span>
        <textarea
          className="input"
          rows={5}
          value={descritivo}
          onChange={(e) => setDescritivo(e.target.value)}
          maxLength={DESCRITIVO_MAX}
          placeholder="O que o cliente quer, para quando e com quem falar. Ex.: uma página para a campanha de fim de ano, com formulário de reserva."
        />
      </label>

      <div className="oportunidade-rodape">
        <span role="alert" className={erro ? "erro-inline" : "sr-only"}>
          {erro ?? ""}
        </span>
        <button type="submit" className="btn btn-primario" disabled={pendente}>
          {pendente ? "Enviando…" : "Enviar para o comercial"}
        </button>
      </div>
    </form>
  );
}
