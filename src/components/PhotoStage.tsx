"use client";
// Visor fotorrealista al estilo del video de referencia: fachada día/noche con puntos numerados,
// zoom hacia el piso elegido y su corte visto desde arriba, y fichas con la foto de cada ambiente.
// Las imágenes y posiciones viven en /public/renders/manifest.json (ver public/renders/LEEME.md).
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";
import { UI_SPACES, type UiSpaceId } from "@/lib/spaces-ui";

type Pt = { x: number; y: number };
type Room = Pt & { n: string; name: string; sub?: string; img?: string };
type Cut = { day: string; night?: string; rooms?: Room[]; focus?: Pt & { s: number } };
export type Manifest = {
  /** ancho/alto de las imágenes (3:4 = 0.75, 16:9 = 1.78) */
  aspect?: number;
  exterior: { day: string; night?: string };
  hotspots: Partial<Record<UiSpaceId, Pt>>;
  cuts: Partial<Record<UiSpaceId, Cut>>;
};

export async function loadManifest(): Promise<Manifest | null> {
  try {
    const r = await fetch("/renders/manifest.json", { cache: "no-store" });
    if (!r.ok) return null;
    const m = (await r.json()) as Manifest;
    if (!m?.exterior?.day) return null;
    // se comprueba qué imágenes existen: lo que falte se omite (sin corte, sin noche o sin foto de ambiente)
    const files = new Set<string>([m.exterior.day, m.exterior.night ?? ""]);
    for (const c of Object.values(m.cuts)) { if (!c) continue; files.add(c.day); files.add(c.night ?? ""); c.rooms?.forEach((r) => files.add(r.img ?? "")); }
    files.delete("");
    const ok = new Set<string>();
    await Promise.all([...files].map(async (f) => { try { if ((await fetch(`/renders/${f}`, { method: "HEAD" })).ok) ok.add(f); } catch { /* falta */ } }));
    if (!ok.has(m.exterior.day)) return null;
    if (m.exterior.night && !ok.has(m.exterior.night)) m.exterior.night = undefined;
    for (const [k, c] of Object.entries(m.cuts)) {
      if (!c) continue;
      if (!ok.has(c.day)) { delete m.cuts[k as UiSpaceId]; continue; }
      if (c.night && !ok.has(c.night)) c.night = undefined;
      c.rooms?.forEach((r) => { if (r.img && !ok.has(r.img)) r.img = undefined; });
    }
    return m;
  } catch { return null; }
}

const src = (f?: string) => (f ? `/renders/${f}` : undefined);
const nightAmt = (t: number) => Math.min(1, Math.max(0, (t - 0.45) / 0.4));

function DayNight({ day, night, t }: { day: string; night?: string; t: number }) {
  return (
    <>
      <img className="ph-img" src={src(day)} alt="" draggable={false} />
      {night && <img className="ph-img" src={src(night)} alt="" draggable={false} style={{ opacity: nightAmt(t) }} />}
      {!night && <div className="ph-img ph-dusk" style={{ opacity: nightAmt(t) * 0.55 }} />}
    </>
  );
}

export default function PhotoStage({ m, t, selected, onPick }: { m: Manifest; t: number; selected: UiSpaceId | null; onPick: (id: UiSpaceId) => void }) {
  const [room, setRoom] = useState<Room | null>(null);
  const [edit, setEdit] = useState(false);
  const [mark, setMark] = useState<string>("");
  useEffect(() => { setEdit(new URLSearchParams(location.search).get("editar") === "1"); }, []);
  useEffect(() => { setRoom(null); }, [selected]);

  const cut = selected ? m.cuts[selected] : undefined;
  const zoomed = !!(selected && cut);
  const f = cut?.focus ?? { x: 50, y: 50, s: 1 };
  const ar = m.aspect ?? 16 / 9;

  // modo edición: clic en la imagen muestra x,y en % para copiarlos al manifest
  const pick = (e: React.MouseEvent<HTMLDivElement>, inCut = false) => {
    if (!edit) return;
    const r = e.currentTarget.getBoundingClientRect();
    let x = ((e.clientX - r.left) / r.width) * 100, y = ((e.clientY - r.top) / r.height) * 100;
    if (inCut) { x = f.x + (x - 50) / f.s; y = f.y + (y - 50) / f.s; } // a coordenadas de la imagen
    const v = `{ "x": ${x.toFixed(1)}, "y": ${y.toFixed(1)} }`;
    setMark(v); navigator.clipboard?.writeText(v).catch(() => {});
  };

  return (
    <div className="ph" style={{ ["--ar" as string]: ar }}>
      <div className="ph-bg" aria-hidden><DayNight day={m.exterior.day} night={m.exterior.night} t={t} /></div>
      {/* fachada */}
      <div className="ph-frame" onClick={(e) => pick(e)}><motion.div className="ph-fill"
        animate={zoomed ? { opacity: 0, transition: { duration: 0.9, delay: 0.3 } } : { opacity: 1, transition: { duration: 0.6 } }}
>
        <div className="ph-kb"><DayNight day={m.exterior.day} night={m.exterior.night} t={t} /></div>
        {UI_SPACES.map((s) => {
          const p = m.hotspots[s.id]; if (!p) return null;
          const left = p.x < 45;
          return (
            <button key={s.id} type="button" className={`hs ${left ? "hs-l" : "hs-r"} ph-hs ${selected === s.id ? "on" : ""}`}
              style={{ left: `${p.x}%`, top: `${p.y}%`, visibility: selected ? "hidden" : "visible" }}
              onClick={(e) => { e.stopPropagation(); onPick(s.id); }} aria-label={`${s.name}, ${s.floor === 0 ? "planta baja" : `piso ${s.floor}`}`}>
              <span className="hs-n">{s.n}</span><span className="hs-t">{s.name}</span>
            </button>
          );
        })}
      </motion.div></div>

      {/* corte del piso elegido */}
      <AnimatePresence>
        {zoomed && cut && (
          <motion.div key={selected} className="ph-frame ph-cut" onClick={(e) => pick(e, true)}
            initial={{ opacity: 0 }} animate={{ opacity: 1, transition: { duration: 0.9 } }}
            exit={{ opacity: 0, transition: { duration: 0.6 } }}>
            <motion.div className="ph-fill" style={{ transformOrigin: `${f.x}% ${f.y}%` }}
              initial={{ x: 0, y: 0, scale: 1 }}
              animate={{ x: `${50 - f.x}%`, y: `${50 - f.y}%`, scale: f.s, transition: { duration: 1.8, delay: 0.6, ease: [0.65, 0, 0.35, 1] } }}>
              <DayNight day={cut.day} night={cut.night} t={t} />
            </motion.div>
            {cut.rooms?.map((r, i) => (
              <motion.button key={r.n} type="button" className="ph-pt" style={{ left: `${50 + (r.x - f.x) * f.s}%`, top: `${50 + (r.y - f.y) * f.s}%`, x: "-50%", y: "-50%" }}
                initial={{ opacity: 0, scale: 0.6 }} animate={{ opacity: 1, scale: 1, transition: { delay: 1.9 + i * 0.12 } }}
                onClick={(e) => { e.stopPropagation(); setRoom(r); }} aria-label={r.name}>
                <span>{r.n}</span><em>{r.name}</em>
              </motion.button>
            ))}
          </motion.div>
        )}
      </AnimatePresence>

      {/* ficha del ambiente */}
      <AnimatePresence>
        {room && (
          <motion.div className="ph-modal" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setRoom(null)}>
            <motion.figure initial={{ y: 24, scale: 0.97 }} animate={{ y: 0, scale: 1 }} exit={{ y: 12, scale: 0.98 }} onClick={(e) => e.stopPropagation()}>
              {room.img && <img src={src(room.img)} alt={room.name} />}
              <figcaption><div><small>{room.n}</small><b>{room.name}</b>{room.sub && <span>{room.sub}</span>}</div>
                <button type="button" className="x" onClick={() => setRoom(null)} aria-label="Cerrar">×</button></figcaption>
            </motion.figure>
          </motion.div>
        )}
      </AnimatePresence>

      {edit && <div className="ph-edit">Modo edición: haz clic en la imagen para copiar la posición. {mark && <code>{mark}</code>}</div>}
    </div>
  );
}
