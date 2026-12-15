// Disponibilidad pública de los próximos días (sin datos personales).
import { NextResponse } from "next/server";
import { safe } from "@/lib/api";
import { store } from "@/lib/db";
import { SPACES, addDays, dayRules, freeWindows, todayLocal } from "@/lib/rules";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = safe(async () => {
  const t = todayLocal(), to = addDays(t, 6);
  const all = await store().listReservations(t, to);
  const days = Array.from({ length: 7 }, (_, i) => addDays(t, i));
  const spaces = SPACES.map((s) => ({
    id: s.id,
    days: days.map((d) => {
      const r = dayRules(d);
      const busy = all.filter((b) => b.space === s.id && b.date === d && b.status !== "cancelada").map((b) => [b.start, b.end] as [number, number]);
      const booked = busy.reduce((a, [x, y]) => a + (y - x), 0);
      return { date: d, open: r.open, close: r.close, busy, free: freeWindows(s.id, d, all), pct: Math.round((booked / (r.close - r.open)) * 100) };
    }),
  }));
  return NextResponse.json({ today: t, days, spaces });
});
