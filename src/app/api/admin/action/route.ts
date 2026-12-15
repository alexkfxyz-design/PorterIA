import { NextResponse } from "next/server";
import { safe } from "@/lib/api";
import { z } from "zod/v4";
import { requireAdmin } from "@/lib/admin-auth";
import { store } from "@/lib/db";
import { REPAIR_BLOCKS, dayRules, hh, niceDate, spaceById } from "@/lib/rules";
import { sendWhatsApp } from "@/lib/whatsapp";

export const runtime = "nodejs";

const Body = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("confirmar_reserva"), id: z.string() }),
  z.object({ kind: z.literal("cancelar_reserva"), id: z.string(), motivo: z.string().max(200).optional() }),
  z.object({ kind: z.literal("agendar_ticket"), id: z.string(), fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), bloque: z.enum(["am", "pm"]) }),
  z.object({ kind: z.literal("resolver_ticket"), id: z.string() }),
  z.object({ kind: z.literal("aprobar_residente"), phone: z.string() }),
]);

async function notify(phone: string, text: string) {
  if (!/^\d{8,15}$/.test(phone)) return;
  await sendWhatsApp(phone, text);
  await store().appendTurns(phone, [{ role: "assistant", text, at: Date.now() }]);
}

export const POST = safe(async (req: Request) => {
  if (!(await requireAdmin(req))) return NextResponse.json({ error: "no autorizado" }, { status: 401 });
  const parsed = Body.safeParse(await req.json());
  if (!parsed.success) return NextResponse.json({ error: "datos inválidos" }, { status: 400 });
  const a = parsed.data, db = store();

  switch (a.kind) {
    case "confirmar_reserva": {
      const r = await db.updateReservation(a.id, { status: "confirmada" });
      if (r) await notify(r.phone, `Buenas noticias: la administración confirmó tu reserva *${r.code}* de ${spaceById(r.space)?.name}, ${niceDate(r.date)} de ${hh(r.start)} a ${hh(r.end)}. Recuerda dejar en conserjería la lista impresa de invitados y entregar el espacio limpio a las ${hh(dayRules(r.date).close)}.`);
      return NextResponse.json({ ok: !!r });
    }
    case "cancelar_reserva": {
      const r = await db.updateReservation(a.id, { status: "cancelada" });
      if (r) await notify(r.phone, `La administración canceló tu reserva *${r.code}* (${spaceById(r.space)?.name}, ${niceDate(r.date)}).${a.motivo ? ` Motivo: ${a.motivo}.` : ""} Si tienes dudas, escríbeme.`);
      return NextResponse.json({ ok: !!r });
    }
    case "agendar_ticket": {
      const t = await db.updateTicket(a.id, { status: "agendado", visitDate: a.fecha, visitBlock: a.bloque });
      if (t) await notify(t.phone, `Tu reporte *${t.code}* («${t.description}») ya tiene visita técnica: ${niceDate(a.fecha)}, de ${REPAIR_BLOCKS[a.bloque]}.`);
      return NextResponse.json({ ok: !!t });
    }
    case "resolver_ticket": {
      const t = await db.updateTicket(a.id, { status: "resuelto" });
      if (t) await notify(t.phone, `Tu reporte *${t.code}* («${t.description}») quedó resuelto. Si el problema sigue, escríbeme y lo reabro.`);
      return NextResponse.json({ ok: !!t });
    }
    case "aprobar_residente": {
      const r = await db.getResident(a.phone);
      if (!r) return NextResponse.json({ ok: false });
      await db.upsertResident({ ...r, status: "activo" });
      await notify(r.phone, `Hola ${r.name.split(" ")[0]}, la administración validó tu registro (depto ${r.apartment}). Ya puedes reservar áreas comunes por aquí.`);
      return NextResponse.json({ ok: true });
    }
  }
});
