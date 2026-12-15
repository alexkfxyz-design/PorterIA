// Chat web para la demo: el mismo agente que atiende WhatsApp, con un residente de prueba.
import { NextResponse } from "next/server";
import { safe } from "@/lib/api";
import { answer } from "@/lib/agent";
import { store } from "@/lib/db";

export const runtime = "nodejs";
export const maxDuration = 60;
const DEMO_PHONE = process.env.DEMO_PHONE || "56955550142";

export const POST = safe(async (req: Request) => {
  if (process.env.DEMO_CHAT_ENABLED === "false") return NextResponse.json({ error: "demo desactivada" }, { status: 403 });
  const { text } = (await req.json()) as { text?: string };
  if (!text || text.length > 1000) return NextResponse.json({ error: "mensaje inválido" }, { status: 400 });
  const db = store();
  if (!(await db.getResident(DEMO_PHONE)))
    await db.upsertResident({ phone: DEMO_PHONE, name: "Camila Rojas", apartment: "1204", role: "arrendatario", status: "activo", createdAt: Date.now() });
  const reply = await answer(DEMO_PHONE, text);
  return NextResponse.json({ reply });
});
