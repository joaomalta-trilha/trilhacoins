"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";

const MAXIMO_DE_VEZES = 8;

/**
 * Enquanto a leitura do ClickUp não termina, pede a tela de novo depois de
 * alguns segundos. Cada vez lê mais meses (o que já foi lido ficou no
 * cache). `progresso` muda a cada volta; se nada andar, para de pedir.
 */
export function AtualizarSozinho({ progresso, segundos = 6 }: { progresso: string; segundos?: number }) {
  const router = useRouter();
  const vezes = useRef(0);
  useEffect(() => {
    if (vezes.current >= MAXIMO_DE_VEZES) return;
    const espera = setTimeout(() => {
      vezes.current += 1;
      router.refresh();
    }, segundos * 1000);
    return () => clearTimeout(espera);
  }, [router, segundos, progresso]);
  return null;
}
