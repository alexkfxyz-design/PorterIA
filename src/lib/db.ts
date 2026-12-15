// Acceso a datos. Usa Firestore si FIREBASE_SERVICE_ACCOUNT está definido;
// si no, una memoria local con datos de ejemplo (solo para desarrollo).
import { FieldValue } from "firebase-admin/firestore";
import { adminDb, firebaseConfigured } from "./firebase-admin";
import { addDays, todayLocal } from "./rules";
import type { ChatTurn, Conversation, Reservation, Resident, Ticket } from "./types";

export interface Store {
  getResident(phone: string): Promise<Resident | null>;
  upsertResident(r: Resident): Promise<void>;
  listResidents(): Promise<Resident[]>;
  listReservations(from?: string, to?: string): Promise<Reservation[]>;
  createReservation(r: Omit<Reservation, "id" | "code">): Promise<Reservation>;
  updateReservation(id: string, patch: Partial<Reservation>): Promise<Reservation | null>;
  listTickets(): Promise<Ticket[]>;
  createTicket(t: Omit<Ticket, "id" | "code">): Promise<Ticket>;
  updateTicket(id: string, patch: Partial<Ticket>): Promise<Ticket | null>;
  getConversation(phone: string): Promise<Conversation | null>;
  appendTurns(phone: string, turns: ChatTurn[], name?: string): Promise<void>;
  listConversations(): Promise<Conversation[]>;
  /** true si el id de mensaje ya se procesó (Meta reintenta los webhooks). */
  seenMessage(id: string): Promise<boolean>;
}

const MAX_TURNS = 40;

class FirestoreStore implements Store {
  db = adminDb();
  private async nextCode(kind: "R" | "RT"): Promise<string> {
    const ref = this.db.collection("meta").doc("counters");
    const n = await this.db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const cur = (snap.data()?.[kind] as number | undefined) ?? (kind === "R" ? 2000 : 100);
      tx.set(ref, { [kind]: cur + 1 }, { merge: true });
      return cur + 1;
    });
    return `${kind}-${n}`;
  }
  async getResident(phone: string) { const s = await this.db.collection("residents").doc(phone).get(); return s.exists ? (s.data() as Resident) : null; }
  async upsertResident(r: Resident) { await this.db.collection("residents").doc(r.phone).set(r, { merge: true }); }
  async listResidents() { return (await this.db.collection("residents").get()).docs.map((d) => d.data() as Resident); }
  async listReservations(from?: string, to?: string) {
    let q: FirebaseFirestore.Query = this.db.collection("reservations");
    if (from) q = q.where("date", ">=", from);
    if (to) q = q.where("date", "<=", to);
    return (await q.get()).docs.map((d) => ({ ...(d.data() as Reservation), id: d.id }));
  }
  async createReservation(r: Omit<Reservation, "id" | "code">) {
    const code = await this.nextCode("R");
    const ref = await this.db.collection("reservations").add({ ...r, code });
    return { ...r, code, id: ref.id };
  }
  async updateReservation(id: string, patch: Partial<Reservation>) {
    const ref = this.db.collection("reservations").doc(id);
    await ref.update(patch);
    const s = await ref.get();
    return s.exists ? ({ ...(s.data() as Reservation), id }) : null;
  }
  async listTickets() { return (await this.db.collection("tickets").orderBy("createdAt", "desc").limit(200).get()).docs.map((d) => ({ ...(d.data() as Ticket), id: d.id })); }
  async createTicket(t: Omit<Ticket, "id" | "code">) {
    const code = await this.nextCode("RT");
    const clean = Object.fromEntries(Object.entries(t).filter(([, v]) => v !== undefined));
    const ref = await this.db.collection("tickets").add({ ...clean, code });
    return { ...t, code, id: ref.id };
  }
  async updateTicket(id: string, patch: Partial<Ticket>) {
    const ref = this.db.collection("tickets").doc(id);
    await ref.update(patch);
    const s = await ref.get();
    return s.exists ? ({ ...(s.data() as Ticket), id }) : null;
  }
  async getConversation(phone: string) { const s = await this.db.collection("conversations").doc(phone).get(); return s.exists ? (s.data() as Conversation) : null; }
  async appendTurns(phone: string, turns: ChatTurn[], name?: string) {
    const ref = this.db.collection("conversations").doc(phone);
    await this.db.runTransaction(async (tx) => {
      const s = await tx.get(ref);
      const prev = (s.data()?.turns as ChatTurn[] | undefined) ?? [];
      tx.set(ref, { phone, ...(name ? { name } : {}), turns: [...prev, ...turns].slice(-MAX_TURNS), updatedAt: Date.now() }, { merge: true });
    });
  }
  async listConversations() { return (await this.db.collection("conversations").orderBy("updatedAt", "desc").limit(50).get()).docs.map((d) => d.data() as Conversation); }
  async seenMessage(id: string) {
    const ref = this.db.collection("processed").doc(id);
    try { await ref.create({ at: FieldValue.serverTimestamp() }); return false; } catch { return true; }
  }
}

class MemoryStore implements Store {
  residents = new Map<string, Resident>();
  reservations: Reservation[] = [];
  tickets: Ticket[] = [];
  convs = new Map<string, Conversation>();
  seen = new Set<string>();
  r = 2040; t = 118;
  constructor() {
    const d = todayLocal(), now = Date.now();
    const demo: Resident = { phone: "56955550142", name: "Camila Rojas", apartment: "1204", role: "arrendatario", status: "activo", createdAt: now };
    this.residents.set(demo.phone, demo);
    const base = { people: 14, role: "copropietario" as const, status: "confirmada" as const, createdAt: now, phone: "56955550100" };
    this.reservations.push(
      { ...base, id: "s1", code: "R-2038", space: "kitchen", date: addDays(d, 1), start: 11, end: 14, eventType: "Clase de cocina", residentName: "Vecino 503", apartment: "503" },
      { ...base, id: "s2", code: "R-2039", space: "quincho", date: addDays(d, 3), start: 13, end: 19, eventType: "Cumpleaños", residentName: "Vecino 803", apartment: "803" },
      { ...base, id: "s3", code: "R-2040", space: "lounge", date: addDays(d, 4), start: 20, end: 24, eventType: "Celebración", residentName: "Vecino 1101", apartment: "1101", status: "en_revision" },
    );
    this.tickets.push({ id: "t1", code: "RT-118", description: "El ascensor B hace ruido al frenar", category: "Ascensores", location: "Área común · Ascensor B", urgency: "media", commonArea: true, status: "agendado", visitDate: addDays(d, 1), visitBlock: "am", phone: "conserjeria", apartment: "-", residentName: "Conserjería", createdAt: now });
  }
  async getResident(p: string) { return this.residents.get(p) ?? null; }
  async upsertResident(r: Resident) { this.residents.set(r.phone, { ...this.residents.get(r.phone), ...r }); }
  async listResidents() { return [...this.residents.values()]; }
  async listReservations(from?: string, to?: string) { return this.reservations.filter((r) => (!from || r.date >= from) && (!to || r.date <= to)); }
  async createReservation(r: Omit<Reservation, "id" | "code">) { const x = { ...r, id: crypto.randomUUID(), code: `R-${++this.r}` }; this.reservations.push(x); return x; }
  async updateReservation(id: string, patch: Partial<Reservation>) { const x = this.reservations.find((r) => r.id === id); if (!x) return null; Object.assign(x, patch); return x; }
  async listTickets() { return [...this.tickets].sort((a, b) => b.createdAt - a.createdAt); }
  async createTicket(t: Omit<Ticket, "id" | "code">) { const x = { ...t, id: crypto.randomUUID(), code: `RT-${++this.t}` }; this.tickets.push(x); return x; }
  async updateTicket(id: string, patch: Partial<Ticket>) { const x = this.tickets.find((r) => r.id === id); if (!x) return null; Object.assign(x, patch); return x; }
  async getConversation(p: string) { return this.convs.get(p) ?? null; }
  async appendTurns(phone: string, turns: ChatTurn[], name?: string) {
    const c = this.convs.get(phone) ?? { phone, turns: [], updatedAt: 0 };
    c.turns = [...c.turns, ...turns].slice(-MAX_TURNS); c.updatedAt = Date.now(); if (name) c.name = name;
    this.convs.set(phone, c);
  }
  async listConversations() { return [...this.convs.values()].sort((a, b) => b.updatedAt - a.updatedAt); }
  async seenMessage(id: string) { if (this.seen.has(id)) return true; this.seen.add(id); return false; }
}

const g = globalThis as unknown as { __store?: Store };
export function store(): Store {
  if (!g.__store) g.__store = firebaseConfigured() ? new FirestoreStore() : new MemoryStore();
  return g.__store;
}
