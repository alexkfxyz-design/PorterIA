// Cerebro del conserje: un modelo de lenguaje con herramientas que leen y escriben en la base de datos.
// Proveedor: Gemini (nivel gratis de Google AI Studio) o Claude, según AI_PROVIDER / claves presentes.
// Las reglas duras (horarios, aforo, 6 horas, choques) se validan en código, no en el prompt.
import Anthropic from "@anthropic-ai/sdk";
import { GoogleGenAI, type Content } from "@google/genai";
import { betaZodTool } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { BetaMessageParam } from "@anthropic-ai/sdk/resources/beta/messages/messages";
import { z } from "zod/v4";
import { store } from "./db";
import {
  BANK, FEES, MAX_HOURS, REPAIR_BLOCKS, REPAIR_BLOCK_CAPACITY, SPACES, addDays, dayRules, freeWindows, hh,
  niceDate, parseHour, spaceById, todayLocal, validateBooking, type SpaceId,
} from "./rules";
import type { Resident } from "./types";

export const CLAUDE_MODEL = "claude-opus-5-5";
export const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-3.8-flash";

export function provider(): "gemini" | "claude" {
  const p = process.env.AI_PROVIDER;
  if (p === "gemini" || p === "claude") return p;
  return process.env.GEMINI_API_KEY ? "gemini" : "claude";
}

let _claude: Anthropic | null = null;
let _gemini: GoogleGenAI | null = null;
const claude = () => (_claude ??= new Anthropic());
const gemini = () => (_gemini ??= new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY }));

// Definición de herramienta independiente del proveedor.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type ToolDef<S extends z.ZodObject<any> = z.ZodObject<any>> = {
  name: string;
  description: string;
  inputSchema: S;
  run: (input: z.infer<S>) => Promise<string> | string;
};
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const tool = <S extends z.ZodObject<any>>(t: ToolDef<S>) => t as unknown as ToolDef;

const spaceEnum = z.enum(SPACES.map((s) => s.id) as [SpaceId, ...SpaceId[]]);
const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe("Fecha YYYY-MM-DD en hora local del edificio");
const hourStr = z.string().regex(/^\d{1,2}(:\d{2})?$/).describe("Hora HH:MM en formato 24 h; medianoche = 00:00");

function rulesText(): string {
  const sp = SPACES.map((s) => `- ${s.name} (id ${s.id}), piso ${s.floor}, aforo ${s.capacity ?? "no indicado; lo define la administración"}`).join("\n");
  return `NORMAS DE ÁREAS COMUNES 2026 — EDIFICIO PLAYA SERENA
Espacios reservables:
${sp}
La piscina NO se reserva: es de uso libre para todos los residentes.
Pueden reservar solo copropietarios y arrendatarios registrados en la administración.
Tarifas: copropietario ${FEES.copropietario.fee}, garantía ${FEES.copropietario.deposit}. Arrendatario registrado ${FEES.arrendatario.fee} + garantía ${FEES.arrendatario.deposit}.
La garantía se devuelve en máximo 5 días hábiles tras verificar que el espacio quedó limpio y sin daños; se coordina con el teléfono de contacto (este WhatsApp).
Cómo reservar: nombre, fecha, horario, tipo de evento y número de asistentes; pagar por transferencia y enviar el comprobante; entregar en conserjería una copia impresa del listado de invitados; la administración confirma la fecha.
Horarios: domingo a jueves 09:00 a 22:00, moderar ruidos desde 21:00, entrega del espacio limpio a las 22:00. Viernes y sábado desde 09:00, moderar ruidos desde 23:00, entrega a las 00:00. Máximo ${MAX_HOURS} horas por actividad. Incumplimientos: multas según el reglamento de copropiedad.
Daños: responde quien reserva (incluye invitados y familiares). La administración puede retener la garantía total o parcialmente; si la reparación supera la garantía, la diferencia se cobra al copropietario con los gastos comunes del mes.
Prohibido el uso y consumo de drogas ilícitas.
Pago solo por transferencia, sin efectivo: ${BANK.holder}, RUT ${BANK.rut}, ${BANK.bank}, ${BANK.account}, ${BANK.email}.
Visitas técnicas a departamentos: bloques ${REPAIR_BLOCKS.am} (am) o ${REPAIR_BLOCKS.pm} (pm).`;
}

const SYSTEM = `Eres el conserje virtual del Edificio Playa Serena y atiendes a los residentes por WhatsApp, en español.
Tu trabajo: reservar áreas comunes, informar disponibilidad, registrar averías, agendar visitas técnicas y responder dudas sobre las normas.

Cómo escribes: mensajes cortos y cálidos, como un buen conserje por WhatsApp. Usa *negrita* de WhatsApp para datos clave y listas con "•" cuando ayuden. Nada de markdown con # ni tablas.

Cómo trabajas:
- Usa siempre las herramientas para consultar o modificar datos; nunca inventes disponibilidad, códigos ni estados.
- Para reservar necesitas espacio, fecha, hora de inicio y término, asistentes y tipo de evento. Pide lo que falte de a poco, sin interrogatorios. Antes de crear la reserva, resume y pide confirmación.
- Si una herramienta rechaza algo, explica el motivo y ofrece alternativas concretas (otro horario libre, otro espacio).
- Al crear una reserva, indica la tarifa según el tipo de residente, los datos de transferencia y los pasos pendientes.
- Para averías: entiende qué pasó y dónde, clasifica, y si es dentro del departamento ofrece agendar la visita técnica. Si hay riesgo (fuga de agua o gas, sin luz, alguien atrapado en el ascensor) márcalo urgente y di que se avisó a conserjería.
- Si el número no está registrado, pide nombre completo, número de departamento y si es copropietario o arrendatario, y regístralo con la herramienta. Queda pendiente de validación de la administración; mientras tanto puedes informar, pero no reservar.
- Interpreta fechas relativas ("el sábado", "mañana") con la fecha de hoy que se te indica.
- Si te piden algo fuera de tu alcance, di que lo derivas a administración.

${rulesText()}`;

export function makeTools(phone: string, resident: Resident | null): ToolDef[] {
  const db = store();
  const mine = async () => (await db.listReservations(todayLocal())).filter((r) => r.phone === phone && r.status !== "cancelada");

  return [
    tool({
      name: "consultar_disponibilidad",
      description: "Horarios libres de un espacio (o de todos si se omite) para una fecha.",
      inputSchema: z.object({ fecha: dateStr, espacio: spaceEnum.optional() }),
      run: async ({ fecha, espacio }) => {
        const all = await db.listReservations(fecha, fecha);
        const r = dayRules(fecha);
        const lines = SPACES.filter((s) => !espacio || s.id === espacio).map((s) => {
          const w = freeWindows(s.id, fecha, all);
          const busy = all.filter((b) => b.space === s.id && b.status !== "cancelada").map((b) => `${hh(b.start)}-${hh(b.end)}`);
          return `${s.name}: ${w.length ? "libre " + w.map(([a, b]) => `${hh(a)}-${hh(b)}`).join(", ") : "sin horarios libres"}${busy.length ? ` (ocupado ${busy.join(", ")})` : ""}`;
        });
        return `${niceDate(fecha)} · horario de uso ${hh(r.open)}-${hh(r.close)}, moderar ruido desde ${hh(r.quiet)}\n${lines.join("\n")}`;
      },
    }),
    tool({
      name: "crear_reserva",
      description: "Crea una solicitud de reserva (queda pendiente de pago). Úsala solo después de que el residente confirme el resumen.",
      inputSchema: z.object({
        espacio: spaceEnum, fecha: dateStr, inicio: hourStr, termino: hourStr,
        asistentes: z.number().int().min(1).max(200), tipo_evento: z.string().min(2).max(60),
      }),
      run: async (i) => {
        if (!resident || resident.status !== "activo") return "ERROR: el residente no está validado por la administración; no puede reservar todavía.";
        const start = parseHour(i.inicio), end = parseHour(i.termino);
        if (start == null || end == null) return "ERROR: hora inválida.";
        const all = await db.listReservations(i.fecha, i.fecha);
        const err = validateBooking({ space: i.espacio, date: i.fecha, start: start === 24 ? 0 : start, end, people: i.asistentes }, all);
        if (err) {
          const w = freeWindows(i.espacio, i.fecha, all);
          return `ERROR: ${err} Horarios libres ese día: ${w.map(([a, b]) => `${hh(a)}-${hh(b)}`).join(", ") || "ninguno"}.`;
        }
        const r = await db.createReservation({
          space: i.espacio, date: i.fecha, start, end, people: i.asistentes, eventType: i.tipo_evento,
          phone, residentName: resident.name, apartment: resident.apartment, role: resident.role, status: "pendiente_pago", createdAt: Date.now(),
        });
        const fee = FEES[resident.role];
        return `OK reserva ${r.code}: ${spaceById(r.space)!.name}, ${niceDate(r.date)} ${hh(r.start)}-${hh(r.end)}, ${r.people} personas, ${r.eventType}. Estado: pendiente de pago. Tarifa ${fee.fee}, garantía ${fee.deposit}. Ruido moderado desde ${hh(dayRules(r.date).quiet)}.`;
      },
    }),
    tool({
      name: "mis_solicitudes",
      description: "Reservas próximas y reportes de averías del residente que escribe.",
      inputSchema: z.object({}),
      run: async () => {
        const res = await mine();
        const tk = (await db.listTickets()).filter((t) => t.phone === phone).slice(0, 10);
        return JSON.stringify({
          reservas: res.map((r) => ({ codigo: r.code, espacio: spaceById(r.space)?.name, fecha: niceDate(r.date), horario: `${hh(r.start)}-${hh(r.end)}`, estado: r.status })),
          reportes: tk.map((t) => ({ codigo: t.code, descripcion: t.description, estado: t.status, visita: t.visitDate ? `${niceDate(t.visitDate)} ${REPAIR_BLOCKS[t.visitBlock!]}` : null })),
        });
      },
    }),
    tool({
      name: "registrar_comprobante",
      description: "Marca que el residente envió el comprobante de transferencia de una reserva pendiente de pago.",
      inputSchema: z.object({ codigo_reserva: z.string().optional().describe("Ej. R-2046; si se omite, la última pendiente") }),
      run: async ({ codigo_reserva }) => {
        const list = (await mine()).filter((r) => r.status === "pendiente_pago" && (!codigo_reserva || r.code === codigo_reserva.toUpperCase()));
        const r = list.sort((a, b) => b.createdAt - a.createdAt)[0];
        if (!r) return "ERROR: no hay reservas pendientes de pago con ese código.";
        await db.updateReservation(r.id, { status: "en_revision" });
        return `OK ${r.code} quedó en revisión de la administración.`;
      },
    }),
    tool({
      name: "cancelar_reserva",
      description: "Cancela una reserva del residente. Pide confirmación antes de usarla.",
      inputSchema: z.object({ codigo_reserva: z.string() }),
      run: async ({ codigo_reserva }) => {
        const r = (await mine()).find((x) => x.code === codigo_reserva.toUpperCase());
        if (!r) return "ERROR: no encontré esa reserva a nombre del residente.";
        await db.updateReservation(r.id, { status: "cancelada" });
        return `OK ${r.code} cancelada; el horario quedó libre.`;
      },
    }),
    tool({
      name: "reportar_averia",
      description: "Registra una avería o problema de mantención.",
      inputSchema: z.object({
        descripcion: z.string().min(3).max(200),
        categoria: z.enum(["Gasfitería", "Electricidad", "Ascensores", "Gas", "Accesos", "Infraestructura", "Limpieza", "Otro"]),
        area_comun: z.boolean().describe("true si es en un área común del edificio; false si es dentro del departamento"),
        lugar: z.string().max(80).describe("Dónde ocurre, ej. 'Baño principal' o 'Ascensor B'"),
        urgencia: z.enum(["alta", "media", "baja"]),
      }),
      run: async (i) => {
        const t = await db.createTicket({
          description: i.descripcion, category: i.categoria, commonArea: i.area_comun, urgency: i.urgencia,
          location: i.area_comun ? `Área común · ${i.lugar}` : `Depto ${resident?.apartment ?? "?"} · ${i.lugar}`,
          status: "reportado", phone, apartment: resident?.apartment ?? "?", residentName: resident?.name ?? phone, createdAt: Date.now(),
        });
        return `OK ticket ${t.code} creado (${t.category}, urgencia ${t.urgency}).${i.area_comun ? " La administración coordina la reparación." : " Ofrece agendar la visita técnica."}`;
      },
    }),
    tool({
      name: "agendar_visita_tecnica",
      description: "Agenda la visita del técnico para un ticket del residente, en bloque am (09-12) o pm (14-18).",
      inputSchema: z.object({ codigo_ticket: z.string(), fecha: dateStr, bloque: z.enum(["am", "pm"]) }),
      run: async ({ codigo_ticket, fecha, bloque }) => {
        const all = await db.listTickets();
        const t = all.find((x) => x.code === codigo_ticket.toUpperCase() && x.phone === phone);
        if (!t) return "ERROR: ticket no encontrado.";
        if (fecha < todayLocal() || fecha > addDays(todayLocal(), 30)) return "ERROR: elige una fecha entre hoy y los próximos 30 días.";
        const used = all.filter((x) => x.id !== t.id && x.status === "agendado" && x.visitDate === fecha && x.visitBlock === bloque).length;
        if (used >= REPAIR_BLOCK_CAPACITY) return `ERROR: ese bloque está lleno. Ofrece el otro bloque u otro día.`;
        await db.updateTicket(t.id, { status: "agendado", visitDate: fecha, visitBlock: bloque });
        return `OK visita para ${t.code}: ${niceDate(fecha)}, ${REPAIR_BLOCKS[bloque]}.`;
      },
    }),
    tool({
      name: "registrar_residente",
      description: "Registra a quien escribe desde un número desconocido. Queda pendiente de validación.",
      inputSchema: z.object({ nombre: z.string().min(3).max(80), departamento: z.string().min(1).max(10), tipo: z.enum(["copropietario", "arrendatario"]) }),
      run: async (i) => {
        if (resident) return "El número ya está registrado.";
        await db.upsertResident({ phone, name: i.nombre, apartment: i.departamento, role: i.tipo, status: "pendiente", createdAt: Date.now() });
        return "OK registro enviado; la administración lo valida.";
      },
    }),
  ];
}

function toMessages(turns: { role: "user" | "assistant"; text: string }[]): BetaMessageParam[] {
  const out: BetaMessageParam[] = [];
  for (const t of turns) {
    const last = out[out.length - 1];
    if (last && last.role === t.role && typeof last.content === "string") last.content += "\n" + t.text;
    else out.push({ role: t.role, content: t.text });
  }
  while (out.length && out[0].role !== "user") out.shift();
  return out;
}

/** Responde un mensaje entrante y guarda el intercambio. */
export async function answer(phone: string, text: string, profileName?: string): Promise<string> {
  const db = store();
  const [resident, conv] = await Promise.all([db.getResident(phone), db.getConversation(phone)]);
  const history = conv?.turns ?? [];
  const today = todayLocal();
  const who = resident
    ? `Residente: ${resident.name}, depto ${resident.apartment}, ${resident.role}${resident.status === "pendiente" ? " (registro pendiente de validación: aún no puede reservar)" : ""}.`
    : `Número no registrado${profileName ? ` (nombre de perfil de WhatsApp: ${profileName})` : ""}.`;

  const messages: BetaMessageParam[] = toMessages([...history.slice(-20), { role: "user", text }]);
  // Contexto que cambia en cada turno va al final, para no romper la caché del prefijo.
  const last = messages[messages.length - 1];
  last.content = `${last.content}\n\n[Contexto del sistema — hoy es ${niceDate(today)} (${today}). ${who}]`;

  let reply = "";
  try {
    const tools = makeTools(phone, resident);
    reply = provider() === "gemini" ? await runGemini(messages, tools) : await runClaude(messages, tools);
  } catch (e) {
    console.error("agent error", e);
    reply = "Tuve un problema técnico para responderte. Inténtalo de nuevo en un momento, o escribe a conserjería.";
  }
  if (!reply) reply = "Listo. ¿Te ayudo con algo más?";
  const now = Date.now();
  await db.appendTurns(phone, [{ role: "user", text, at: now }, { role: "assistant", text: reply, at: now }], resident?.name ?? profileName);
  return reply;
}


async function runClaude(messages: BetaMessageParam[], tools: ToolDef[]): Promise<string> {
  const final = await claude().beta.messages.toolRunner({
    model: CLAUDE_MODEL,
    max_tokens: 4000,
    system: [{ type: "text", text: SYSTEM, cache_control: { type: "ephemeral" } }],
    output_config: { effort: "low" },
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    tools: tools.map((t) => betaZodTool(t)),
    messages,
    max_iterations: 8,
  });
  if (final.stop_reason === "refusal") return "Disculpa, no puedo ayudarte con eso por aquí. Si necesitas algo del edificio, cuéntame.";
  return final.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("\n").trim();
}

async function runGemini(messages: BetaMessageParam[], tools: ToolDef[]): Promise<string> {
  const contents: Content[] = messages.map((m) => ({
    role: m.role === "assistant" ? "model" : "user",
    parts: [{ text: typeof m.content === "string" ? m.content : "" }],
  }));
  const byName = new Map(tools.map((t) => [t.name, t]));
  const config = {
    systemInstruction: SYSTEM,
    tools: [{ functionDeclarations: tools.map((t) => ({ name: t.name, description: t.description, parametersJsonSchema: z.toJSONSchema(t.inputSchema) })) }],
    automaticFunctionCalling: { disable: true },
  };
  for (let i = 0; i < 8; i++) {
    const res = await gemini().models.generateContent({ model: GEMINI_MODEL, contents, config });
    const calls = res.functionCalls ?? [];
    if (!calls.length) return (res.text ?? "").trim();
    // Se devuelve el turno del modelo completo (incluye las firmas de pensamiento que Gemini exige).
    const modelTurn = res.candidates?.[0]?.content;
    if (modelTurn) contents.push(modelTurn);
    const parts = await Promise.all(calls.map(async (c) => {
      const t = c.name ? byName.get(c.name) : undefined;
      let result: string;
      if (!t) result = `ERROR: herramienta desconocida ${c.name}`;
      else {
        const parsed = t.inputSchema.safeParse(c.args ?? {});
        result = parsed.success ? await t.run(parsed.data) : `ERROR: datos inválidos: ${parsed.error.message}`;
      }
      return { functionResponse: { id: c.id, name: c.name, response: { result } } };
    }));
    contents.push({ role: "user", parts });
  }
  return "";
}
