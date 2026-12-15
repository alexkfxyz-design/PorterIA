// Reglas del Edificio Playa Serena, tomadas de "Normas de uso de áreas comunes 2026".
// Todo lo que el agente decide sobre reservas sale de aquí, no del modelo.

export const TZ = process.env.BUILDING_TZ || "America/Santiago";

export type SpaceId = "kitchen" | "lounge" | "quincho" | "bar" | "terraza";
export type Space = { id: SpaceId; name: string; floor: number; capacity: number | null };

export const SPACES: Space[] = [
  { id: "kitchen", name: "Demo Kitchen", floor: 9, capacity: 20 },
  { id: "lounge", name: "Bar Lounge", floor: 10, capacity: 16 },
  { id: "quincho", name: "Quinchos", floor: 13, capacity: 20 },
  { id: "bar", name: "Bar", floor: 13, capacity: 20 },
  { id: "terraza", name: "Terraza", floor: 13, capacity: null }, // aforo no indicado en las normas
];
export const spaceById = (id: string) => SPACES.find((s) => s.id === id);

export const MAX_HOURS = 6;
export const REPAIR_BLOCKS = { am: "09:00 a 12:00", pm: "14:00 a 18:00" } as const;
export const REPAIR_BLOCK_CAPACITY = 2;

export const FEES = {
  arrendatario: { fee: "2 UF", deposit: "2 UF" },
  copropietario: { fee: "$15.00 (valor único)", deposit: "por confirmar por la administración" },
} as const;
export type Role = keyof typeof FEES;

export const BANK = {
  holder: "Edificio Playa Serena",
  rut: "53.327.571-0",
  bank: "Scotiabank",
  account: "Cuenta corriente 993393862",
  email: "condominioplayaserena@gmail.com",
};

/** Domingo a jueves 09–22 (ruido 21). Viernes y sábado 09–24 (ruido 23). */
export function dayRules(date: string) {
  const dow = weekday(date);
  return dow >= 5 ? { open: 9, close: 24, quiet: 23 } : { open: 9, close: 22, quiet: 21 };
}

// ---------- fechas en la zona horaria del edificio ----------
export function todayLocal(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}
export function nowHourLocal(now = new Date()): number {
  const p = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now);
  const h = Number(p.find((x) => x.type === "hour")?.value), m = Number(p.find((x) => x.type === "minute")?.value);
  return h + m / 60;
}
export function weekday(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}
export function addDays(date: string, n: number): string {
  const [y, m, d] = date.split("-").map(Number);
  const x = new Date(Date.UTC(y, m - 1, d + n));
  return x.toISOString().slice(0, 10);
}
const DAYS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
export function niceDate(date: string): string {
  const [, m, d] = date.split("-").map(Number);
  return `${DAYS[weekday(date)]} ${d} de ${MONTHS[m - 1]}`;
}
export const hh = (h: number) => (h >= 24 ? "00:00" : `${String(Math.floor(h)).padStart(2, "0")}:${String(Math.round((h % 1) * 60)).padStart(2, "0")}`);
export function parseHour(s: string): number | null {
  const m = /^(\d{1,2})(?::(\d{2}))?$/.exec(s.trim());
  if (!m) return null;
  const h = Number(m[1]) + Number(m[2] || 0) / 60;
  return h === 0 ? 24 : h <= 24 ? h : null;
}

export type Booking = { space: SpaceId; date: string; start: number; end: number; status: string };

export function freeWindows(space: SpaceId, date: string, bookings: Booking[], now = new Date()): [number, number][] {
  const r = dayRules(date);
  let cursor = r.open;
  if (date === todayLocal(now)) cursor = Math.max(cursor, Math.ceil(nowHourLocal(now)));
  const out: [number, number][] = [];
  const list = bookings.filter((b) => b.space === space && b.date === date && b.status !== "cancelada").sort((a, b) => a.start - b.start);
  for (const b of list) {
    if (b.start > cursor) out.push([cursor, b.start]);
    cursor = Math.max(cursor, b.end);
  }
  if (r.close > cursor) out.push([cursor, r.close]);
  return out.filter(([a, b]) => b - a >= 1);
}

/** Valida una solicitud de reserva. Devuelve null si está bien, o el motivo en español. */
export function validateBooking(req: { space: SpaceId; date: string; start: number; end: number; people: number }, bookings: Booking[], now = new Date()): string | null {
  const sp = spaceById(req.space);
  if (!sp) return "Ese espacio no existe o no se puede reservar.";
  const today = todayLocal(now);
  if (req.date < today) return "La fecha ya pasó.";
  if (req.date === today && req.start < nowHourLocal(now)) return "Esa hora de hoy ya pasó.";
  const r = dayRules(req.date);
  if (req.start < r.open || req.end > r.close) return `Ese día el horario de uso es de ${hh(r.open)} a ${hh(r.close)}.`;
  if (req.end <= req.start) return "La hora de término debe ser posterior al inicio.";
  if (req.end - req.start > MAX_HOURS) return `Cada actividad puede durar máximo ${MAX_HOURS} horas.`;
  if (sp.capacity && req.people > sp.capacity) return `${sp.name} admite máximo ${sp.capacity} personas.`;
  const clash = bookings.find((b) => b.space === req.space && b.date === req.date && b.status !== "cancelada" && b.start < req.end && req.start < b.end);
  if (clash) return `Choca con otra reserva de ${hh(clash.start)} a ${hh(clash.end)}.`;
  return null;
}
