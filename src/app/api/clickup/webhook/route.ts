import { registrarEventoClickUp } from "@/lib/data/hub";

// Aviso do ClickUp (webhook) a cada mudança de prazo ou de status de
// tarefa: é o que permite contar as tarefas adiadas no Início. Quem confere
// a assinatura (X-Signature, HMAC do corpo) é o banco, com o segredo do
// aviso guardado só lá (migration 0014).
//
// Nunca responde 401 nem 410: com esses códigos o ClickUp suspende o
// aviso. Assinatura errada recebe 400; antes da migration e do segredo, 202.

export async function POST(request: Request): Promise<Response> {
  const corpo = await request.text();
  if (corpo.length > 200_000) return Response.json({ ok: false, motivo: "grande demais" }, { status: 413 });
  try {
    const r = await registrarEventoClickUp(corpo, request.headers.get("x-signature"));
    if (r === "assinatura-invalida") return Response.json({ ok: false, motivo: "assinatura" }, { status: 400 });
    if (r === "nao-configurado") return Response.json({ ok: false, motivo: "ainda não configurado" }, { status: 202 });
    return Response.json({ ok: true });
  } catch (e) {
    console.error("Aviso do ClickUp não gravado:", e instanceof Error ? e.message : e);
    return Response.json({ ok: false }, { status: 500 });
  }
}
