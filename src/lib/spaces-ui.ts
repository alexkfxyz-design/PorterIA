import type { SpaceId } from "./rules";

export type UiSpaceId = SpaceId | "piscina";
export type UiSpace = { id: UiSpaceId; n: string; name: string; floor: number; blurb: string };

/** Orden y textos de los hotspots. floor 0 = planta baja, 14 = azotea. */
export const UI_SPACES: UiSpace[] = [
  { id: "terraza", n: "01", name: "Terraza", floor: 14, blurb: "Azotea con pérgola y vista al mar. Reservable." },
  { id: "quincho", n: "02", name: "Quinchos", floor: 13, blurb: "Parrillas y mesas largas para asados de hasta 20 personas." },
  { id: "bar", n: "03", name: "Bar", floor: 13, blurb: "Barra y mesas altas en el piso 13, hasta 20 personas." },
  { id: "lounge", n: "04", name: "Bar Lounge", floor: 10, blurb: "Sofás, barra y ambiente íntimo para hasta 16 personas." },
  { id: "kitchen", n: "05", name: "Demo Kitchen", floor: 9, blurb: "Cocina abierta con isla y comedor para hasta 20 personas." },
  { id: "piscina", n: "06", name: "Piscina", floor: 0, blurb: "Uso libre para todos los residentes. No se reserva." },
];
export const uiSpace = (id: string) => UI_SPACES.find((s) => s.id === id);
