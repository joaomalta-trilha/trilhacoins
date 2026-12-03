"use client";

import { useLinkStatus } from "next/link";

/**
 * Sinal discreto no link clicado enquanto a página nova é montada no
 * servidor (o Início com o ano inteiro pode levar alguns segundos). Fica
 * sempre no lugar e só acende: não mexe no layout. Vai dentro do <Link>.
 */
export function EsperaDoLink() {
  const { pending } = useLinkStatus();
  return <i className="espera-link" data-pendente={pending || undefined} aria-hidden="true" />;
}
