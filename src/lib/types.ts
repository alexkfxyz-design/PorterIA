import type { Role, SpaceId } from "./rules";

export type Resident = { phone: string; name: string; apartment: string; role: Role; status: "activo" | "pendiente"; createdAt: number };
export type ReservationStatus = "pendiente_pago" | "en_revision" | "confirmada" | "cancelada";
export type Reservation = {
  id: string; code: string; space: SpaceId; date: string; start: number; end: number; people: number; eventType: string;
  phone: string; residentName: string; apartment: string; role: Role; status: ReservationStatus; createdAt: number;
};
export type TicketStatus = "reportado" | "agendado" | "resuelto";
export type Ticket = {
  id: string; code: string; description: string; category: string; location: string; urgency: "alta" | "media" | "baja";
  commonArea: boolean; status: TicketStatus; visitDate?: string; visitBlock?: "am" | "pm";
  phone: string; apartment: string; residentName: string; createdAt: number;
};
export type ChatTurn = { role: "user" | "assistant"; text: string; at: number };
export type Conversation = { phone: string; name?: string; turns: ChatTurn[]; updatedAt: number };
