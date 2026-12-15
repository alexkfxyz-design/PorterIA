import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin-auth";
import { store } from "@/lib/db";
import { addDays, todayLocal } from "@/lib/rules";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  if (!(await requireAdmin(req))) return NextResponse.json({ error: "no autorizado" }, { status: 401 });
  const db = store(), t = todayLocal();
  const [reservations, tickets, residents, conversations] = await Promise.all([
    db.listReservations(addDays(t, -7), addDays(t, 60)), db.listTickets(), db.listResidents(), db.listConversations(),
  ]);
  return NextResponse.json({ today: t, reservations, tickets, residents, conversations });
}
