"use client";

import { type ReactNode, useEffect, useRef } from "react";

const CHAVE = (chave: string) => `hub-dobra:${chave}`;

/**
 * Bloco que minimiza e expande (o <details> do navegador) e lembra, neste
 * navegador, se a pessoa deixou fechado. Começa aberto; um link para o id
 * do bloco (o cartão do Início, por exemplo) abre de novo.
 */
export function DobraLembrada({
  chave,
  id,
  className,
  resumo,
  children,
}: {
  chave: string;
  id?: string;
  className?: string;
  resumo: ReactNode;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    try {
      if (localStorage.getItem(CHAVE(chave)) === "fechada") el.open = false;
    } catch {
      // sem acesso ao armazenamento do navegador: fica aberto
    }
    const abrirPeloLink = () => {
      if (id && window.location.hash === `#${id}`) el.open = true;
    };
    // o mesmo link clicado de novo não muda o endereço: abre pelo clique
    const abrirPeloClique = (e: MouseEvent) => {
      if (id && e.target instanceof Element && e.target.closest(`a[href="#${id}"]`)) el.open = true;
    };
    abrirPeloLink();
    window.addEventListener("hashchange", abrirPeloLink);
    document.addEventListener("click", abrirPeloClique);
    return () => {
      window.removeEventListener("hashchange", abrirPeloLink);
      document.removeEventListener("click", abrirPeloClique);
    };
  }, [chave, id]);

  return (
    <details
      ref={ref}
      id={id}
      className={className}
      open
      onToggle={(e) => {
        try {
          localStorage.setItem(CHAVE(chave), e.currentTarget.open ? "aberta" : "fechada");
        } catch {
          // sem acesso ao armazenamento: só não lembra
        }
      }}
    >
      <summary>{resumo}</summary>
      {children}
    </details>
  );
}
