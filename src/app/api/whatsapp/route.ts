import { after, NextResponse } from "next/server";
import { answer } from "@/lib/agent";
import { store } from "@/lib/db";
import { markRead, sendWhatsApp, validSignature } from "@/lib/whatsapp";

export const runtime = "nodejs";
export const maxDuration = 60;

// Verificación del webhook al configurarlo en Meta.
export async function GET(req: Request) {
  const u = new URL(req.url);
  if (u.searchParams.get("hub.mode") === "subscribe" && u.searchParams.get("hub.verify_token") === process.env.WHATSAPP_VERIFY_TOKEN)
    return new Response(u.searchParams.get("hub.challenge") ?? "", { status: 200 });
  return new Response("forbidden", { status: 403 });
}

type WaText = { from: string; id: string; type: string; text?: { body: string }; interactive?: { button_reply?: { title: string }; list_reply?: { title: string } }; image?: unknown; document?: unknown };

export async function POST(req: Request) {
  const raw = await req.text();
  if (!validSignature(raw, req.headers.get("x-hub-signature-256"))) return new Response("bad signature", { status: 401 });
  const body = JSON.parse(raw);
  const value = body?.entry?.[0]?.changes?.[0]?.value;
  const msg: WaText | undefined = value?.messages?.[0];
  const profile: string | undefined = value?.contacts?.[0]?.profile?.name;
  if (!msg) return NextResponse.json({ ok: true }); // estados de entrega, etc.

  // Responder 200 de inmediato y procesar después, para que Meta no reintente.
  after(async () => {
    if (await store().seenMessage(msg.id)) return;
    await markRead(msg.id);
    let text = msg.text?.body ?? msg.interactive?.button_reply?.title ?? msg.interactive?.list_reply?.title;
    if (!text && (msg.image || msg.document)) text = "[El residente envió un archivo adjunto; probablemente el comprobante de transferencia]";
    if (!text) text = `[Mensaje de tipo ${msg.type} que no puedo leer]`;
    const reply = await answer(msg.from, text, profile);
    await sendWhatsApp(msg.from, reply);
  });
  return NextResponse.json({ ok: true });
}
