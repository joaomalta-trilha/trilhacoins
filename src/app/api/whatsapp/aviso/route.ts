import { timingSafeEqual } from "node:crypto";
import { receberMensagensWhatsApp } from "@/lib/data/hub";
import { lerAvisoUazapi } from "@/lib/hub/whatsapp";

// Aviso da Uazapi (webhook) a cada mensagem de grupo no WhatsApp da
// Trilha. O aviso traz o token da instância: a rota confere com o
// UAZAPI_TOKEN da Vercel e o banco confere de novo com o hash que guarda
// (migration 0015), porque a função do banco pode ser chamada por fora. A
// rota traduz o aviso (lerAvisoUazapi) e manda ao banco só as mensagens,
// nunca o token; o banco guarda só as de grupos ligados a um cliente.
//
// Respostas: 200 recebido; 403 token errado; 202 antes da migration e do
// token no banco; 400 corpo que não é JSON. A Uazapi não repete o aviso que
// falhou e desliga o destino depois de 24 horas sem nenhuma entrega boa,
// então tudo o que é válido recebe 2xx, mesmo quando não há o que guardar.

const LIMITE = 1_000_000;

function mesmoToken(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export async function POST(request: Request): Promise<Response> {
  const texto = await request.text();
  if (texto.length > LIMITE) return Response.json({ ok: false, motivo: "grande demais" }, { status: 413 });
  let corpo: unknown;
  try {
    corpo = JSON.parse(texto);
  } catch {
    return Response.json({ ok: false, motivo: "corpo inválido" }, { status: 400 });
  }

  const token = corpo && typeof corpo === "object" ? (corpo as { token?: unknown }).token : undefined;
  const esperado = process.env.UAZAPI_TOKEN?.trim();
  if (typeof token !== "string" || !token || (esperado && !mesmoToken(token, esperado))) {
    return Response.json({ ok: false, motivo: "token" }, { status: 403 });
  }

  const mensagens = lerAvisoUazapi(corpo);
  if (mensagens.length === 0) return Response.json({ ok: true, guardadas: 0 });

  try {
    const r = await receberMensagensWhatsApp(token, mensagens);
    if (r === "chave-invalida") return Response.json({ ok: false, motivo: "token" }, { status: 403 });
    if (r === "nao-configurado") return Response.json({ ok: false, motivo: "ainda não configurado" }, { status: 202 });
    return Response.json({ ok: true });
  } catch (e) {
    // a mensagem do erro vai para o log da Vercel; o texto das conversas e o token, nunca
    console.error("Aviso do WhatsApp não gravado:", e instanceof Error ? e.message : "erro desconhecido");
    return Response.json({ ok: false }, { status: 500 });
  }
}
