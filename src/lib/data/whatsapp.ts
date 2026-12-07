import "server-only";

import { revalidateTag, unstable_cache } from "next/cache";
import { type GrupoDoWhatsApp, type GrupoUazapiCru, enxugarGrupo } from "@/lib/hub/whatsapp";

// Leitura da Uazapi, o serviço que mantém o WhatsApp da Trilha conectado.
// Só o servidor fala com a Uazapi: o endereço do servidor da conta
// (UAZAPI_URL, https://<conta>.uazapi.com) e o token da instância
// (UAZAPI_TOKEN) ficam na Vercel e no .env.local. O token dá acesso total
// ao WhatsApp do número, então nunca vai para o navegador nem para o git.
// A lista de grupos fica 10 minutos em cache; "Atualizar agora" derruba o
// cache pela etiqueta.

export const TAG_WHATSAPP_GRUPOS = "whatsapp-grupos";

export type LeituraGrupos =
  | { ok: true; grupos: GrupoDoWhatsApp[]; lidosEm: string }
  | { ok: false; motivo: "sem-configuracao" | "chave-recusada" | "falha"; detalhe?: string };

class ErroUazapi extends Error {
  constructor(
    readonly motivo: "chave-recusada" | "falha",
    detalhe?: string
  ) {
    super(detalhe ?? motivo);
  }
}

/** O servidor da conta na Uazapi; só aceita https://<conta>.uazapi.com. */
function servidor(): string | null {
  const url = process.env.UAZAPI_URL?.trim().replace(/\/+$/, "");
  return url && /^https:\/\/[a-z0-9-]+\.uazapi\.com$/i.test(url) ? url : null;
}

const token = () => process.env.UAZAPI_TOKEN?.trim() || null;

// Erro não entra no cache (sai como exceção): uma falha passageira não fica presa por 10 minutos.
const lerGrupos = unstable_cache(
  async (base: string): Promise<{ grupos: GrupoDoWhatsApp[]; lidosEm: string }> => {
    const chave = token();
    if (!chave) throw new ErroUazapi("falha", "sem token");
    const grupos: GrupoDoWhatsApp[] = [];
    let offset = 0;
    for (let pagina = 0; pagina < 10; pagina++) {
      const res = await fetch(`${base}/group/list`, {
        method: "POST",
        headers: { token: chave, "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ limit: 1000, offset, noParticipants: true }),
        cache: "no-store",
        signal: AbortSignal.timeout(20_000),
      });
      if (res.status === 401 || res.status === 403) throw new ErroUazapi("chave-recusada");
      if (!res.ok) throw new ErroUazapi("falha", `a Uazapi respondeu ${res.status}`);
      const corpo = (await res.json()) as {
        groups?: GrupoUazapiCru[] | null;
        pagination?: { hasMore?: boolean; nextOffset?: number } | null;
      };
      for (const g of corpo.groups ?? []) {
        const grupo = enxugarGrupo(g);
        if (grupo && !grupos.some((x) => x.id === grupo.id)) grupos.push(grupo);
      }
      if (!corpo.pagination?.hasMore || typeof corpo.pagination.nextOffset !== "number") break;
      offset = corpo.pagination.nextOffset;
    }
    grupos.sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
    return { grupos, lidosEm: new Date().toISOString() };
  },
  ["uazapi-grupos-v1"],
  { revalidate: 600, tags: [TAG_WHATSAPP_GRUPOS] }
);

/** Os grupos em que o número da Trilha está, direto da Uazapi. */
export async function buscarGruposDoWhatsApp(): Promise<LeituraGrupos> {
  const base = servidor();
  if (!base || !token()) return { ok: false, motivo: "sem-configuracao" };
  try {
    return { ok: true, ...(await lerGrupos(base)) };
  } catch (e) {
    if (e instanceof ErroUazapi) return { ok: false, motivo: e.motivo, detalhe: e.message };
    return { ok: false, motivo: "falha", detalhe: e instanceof Error ? e.message : String(e) };
  }
}

/** "Atualizar agora": a próxima visita lê os grupos de novo. */
export function esquecerGruposDoWhatsApp(): void {
  revalidateTag(TAG_WHATSAPP_GRUPOS, { expire: 0 });
}
