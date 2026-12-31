"use client";
import Link from "next/link";
import { AnimatePresence, motion } from "motion/react";
import dynamic from "next/dynamic";
import { useEffect, useMemo, useState } from "react";
import ChatPanel from "./ChatPanel";
import { WEATHERS, type Weather } from "./tower/env";
import PhotoStage, { loadManifest, type Manifest } from "./PhotoStage";
import { FEES, SPACES } from "@/lib/rules";
import { UI_SPACES, uiSpace, type UiSpaceId } from "@/lib/spaces-ui";

const Tower3D = dynamic(() => import("./Tower3D"), { ssr: false, loading: () => <div className="loading"><span>Cargando edificio…</span></div> });

type Avail = { today: string; days: string[]; spaces: { id: string; days: { date: string; pct: number; free: [number, number][]; busy: [number, number][]; open: number; close: number }[] }[] };
// foto real de cada ambiente (public/renders), se muestra en la ficha del espacio
const PHOTO: Record<UiSpaceId, string> = { kitchen: "amb-kitchen.jpg", lounge: "amb-lounge.jpg", quincho: "amb-quinchos.jpg", bar: "amb-bar.jpg", terraza: "amb-terraza.jpg", piscina: "amb-piscina.jpg" };
const DAY = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];
const dow = (d: string) => { const [y, m, dd] = d.split("-").map(Number); return new Date(Date.UTC(y, m - 1, dd)).getUTCDay(); };
const hh = (h: number) => (h >= 24 ? "00:00" : `${String(Math.floor(h)).padStart(2, "0")}:00`);

export default function Experience({ waNumber }: { waNumber?: string }) {
  const [t, setT] = useState(0.7);
  const [weather, setWeather] = useState<Weather>("despejado");
  const [sel, setSel] = useState<UiSpaceId | null>(null);
  const [chat, setChat] = useState(false);
  const [prefill, setPrefill] = useState<{ text: string; n: number } | null>(null);
  const [avail, setAvail] = useState<Avail | null>(null);
  const [floorMenu, setFloorMenu] = useState(false);
  const [zoomPhoto, setZoomPhoto] = useState<string | null>(null);
  // Si hay imágenes en /public/renders se usa el visor fotorrealista; si no, el edificio 3D.
  const [photos, setPhotos] = useState<Manifest | null | undefined>(undefined);
  useEffect(() => {
    // Portada en 3D interactivo; el visor de fotos queda disponible con ?modo=fotos
    if (new URLSearchParams(location.search).get("modo") !== "fotos") { setPhotos(null); return; }
    loadManifest().then(setPhotos);
  }, []);

  useEffect(() => {
    const load = () => fetch("/api/availability").then((r) => r.json()).then(setAvail).catch(() => {});
    load(); const id = setInterval(load, 30000); return () => clearInterval(id);
  }, []);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const sp = q.get("espacio"), tt = q.get("hora");
    if (sp && uiSpace(sp)) setSel(sp as UiSpaceId);
    if (tt && !Number.isNaN(Number(tt))) setT(Math.min(1, Math.max(0, Number(tt))));
    const cl = q.get("clima") as Weather | null; if (cl && WEATHERS.includes(cl)) setWeather(cl);
    if (q.get("chat") === "1") setChat(true);
  }, []);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") { setSel(null); setFloorMenu(false); } };
    window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k);
  }, []);

  const clock = useMemo(() => { const m = 12 * 60 + Math.round(t * 600); return `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`; }, [t]);
  const s = sel ? uiSpace(sel) : null;
  const sp = sel ? SPACES.find((x) => x.id === sel) : null;
  const week = sel && avail ? avail.spaces.find((x) => x.id === sel)?.days : null;
  const ask = (text: string) => { setPrefill((p) => ({ text, n: (p?.n ?? 0) + 1 })); setChat(true); };
  const article = (id: string, name: string) => (id === "quincho" ? "los Quinchos" : id === "terraza" ? "la Terraza" : `el ${name}`);

  return (
    <>
      <section className="hero" id="edificio" aria-label="Edificio Playa Serena en 3D">
        <div className="canvas">
          {photos === undefined ? <div className="loading"><span>Cargando edificio…</span></div>
            : photos ? <PhotoStage m={photos} t={t} selected={sel} onPick={(id) => setSel((c) => (c === id ? null : id))} />
            : <Tower3D t={t} weather={weather} selected={sel} onPick={(id) => setSel((c) => (c === id ? null : id))} />}
        </div>
        <div className="shade" aria-hidden />

        <header className="top">
          <div className="brand"><b>Playa Serena</b><span>Conserje virtual</span></div>
          <nav className="pills" aria-label="Vistas">
            <button className={!sel ? "on" : ""} onClick={() => setSel(null)}>Edificio</button>
            <button className={sel && sel !== "piscina" ? "on" : ""} onClick={() => setSel("quincho")}>Áreas comunes</button>
            <a href="#agenda">Agenda</a>
          </nav>
          <button className="cta" onClick={() => setChat(true)}>Escribir al conserje</button>
        </header>

        <div className="floorpick">
          <button onClick={() => setFloorMenu((v) => !v)} aria-expanded={floorMenu}>Elegir espacio <span>{s ? s.name : "Todos"}</span></button>
          <AnimatePresence>{floorMenu && (
            <motion.ul initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }}>
              {UI_SPACES.map((x) => <li key={x.id}><button onClick={() => { setSel(x.id); setFloorMenu(false); }}><span>{x.n}</span>{x.name}<em>{x.floor === 0 ? "Planta baja" : x.floor === 14 ? "Azotea" : `Piso ${x.floor}`}</em></button></li>)}
            </motion.ul>
          )}</AnimatePresence>
        </div>

        <AnimatePresence>
          {!sel && (
            <motion.div className="title" initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0, transition: { delay: 0.6, duration: 0.9 } }} exit={{ opacity: 0, y: 12 }}>
              <small>Edificio Playa Serena · frente al mar</small>
              <h1>Tu edificio, atendido por WhatsApp</h1>
              <p>Reservas de áreas comunes, averías y reparaciones, a cualquier hora. Toca un número en la torre para recorrerla.</p>
              <div className="row"><button className="cta big" onClick={() => setChat(true)}>Probar el conserje</button><button className="ghost" onClick={() => setSel("lounge")}>Recorrer áreas comunes</button></div>
            </motion.div>
          )}
        </AnimatePresence>

        <AnimatePresence mode="wait">
          {s && (
            <motion.div key={s.id} className="card" role="dialog" aria-label={s.name}
              initial={{ opacity: 0, y: 30, scale: 0.97, filter: "blur(6px)" }} animate={{ opacity: 1, y: 0, scale: 1, filter: "blur(0px)" }} exit={{ opacity: 0, y: 20, filter: "blur(6px)" }} transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}>
              <button className="x" onClick={() => setSel(null)} aria-label="Cerrar">×</button>
              <button type="button" className="card-photo" onClick={() => setZoomPhoto(PHOTO[s.id])} aria-label={`Ver foto de ${s.name}`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/renders/${PHOTO[s.id]}`} alt="" onError={(e) => { (e.currentTarget.parentElement as HTMLElement).style.display = "none"; }} />
              </button>
              <small>{s.floor === 0 ? "Planta baja" : s.floor === 14 ? "Azotea · piso 13" : `Piso ${s.floor}`} · {s.n}</small>
              <h2>{s.name}</h2>
              <p>{s.blurb}</p>
              {sp ? (
                <>
                  <div className="facts">
                    <div><b>{sp.capacity ?? "—"}</b><span>{sp.capacity ? "personas máx." : "aforo por confirmar"}</span></div>
                    <div><b>{FEES.arrendatario.fee}</b><span>arrendatario + garantía</span></div>
                    <div><b>6 h</b><span>máximo por evento</span></div>
                  </div>
                  {week && (
                    <div className="week" aria-label="Ocupación de los próximos 7 días">
                      {week.map((d, i) => (
                        <button key={d.date} onClick={() => ask(`¿Está disponible ${article(sp.id, sp.name)} el ${DAY[dow(d.date)].toLowerCase()} ${Number(d.date.slice(8))}?`)} title={d.free.length ? `Libre ${d.free.map(([a, b]) => `${hh(a)}–${hh(b)}`).join(", ")}` : "Sin horarios libres"}>
                          <i><motion.em initial={{ height: 0 }} animate={{ height: `${d.pct}%` }} transition={{ delay: 0.2 + i * 0.05 }} /></i>
                          <span>{i === 0 ? "Hoy" : DAY[dow(d.date)]}</span>
                        </button>
                      ))}
                    </div>
                  )}
                  <div className="row">
                    <button className="cta" onClick={() => ask(`Quiero reservar ${article(sp.id, sp.name)}`)}>Reservar por WhatsApp</button>
                    <button className="ghost" onClick={() => ask(`¿Qué horarios tiene libres ${article(sp.id, sp.name)} esta semana?`)}>Ver horarios</button>
                  </div>
                </>
              ) : (
                <div className="row"><button className="cta" onClick={() => ask("¿Puedo reservar la piscina?")}>Preguntar al conserje</button></div>
              )}
            </motion.div>
          )}
        </AnimatePresence>

        <div className="dn">
          <span aria-hidden>☀</span>
          <input type="range" min={0} max={1} step={0.001} value={t} onChange={(e) => setT(Number(e.target.value))} aria-label="Hora del día" />
          <span aria-hidden>☾</span>
          <output>{clock}</output>
          {!photos && <div className="wx" role="group" aria-label="Clima">
            {WEATHERS.map((w) => <button key={w} type="button" className={w === weather ? "on" : ""} aria-pressed={w === weather} onClick={() => setWeather(w)}>{w[0].toUpperCase() + w.slice(1)}</button>)}
          </div>}
        </div>
              <AnimatePresence>
          {zoomPhoto && (
            <motion.div className="ph-modal" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setZoomPhoto(null)}>
              <motion.figure initial={{ y: 24, scale: 0.97 }} animate={{ y: 0, scale: 1 }} exit={{ y: 12 }} onClick={(e) => e.stopPropagation()}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/renders/${zoomPhoto}`} alt={s?.name ?? ""} style={{ aspectRatio: "3 / 2" }} />
                <figcaption><div><small>{s?.n}</small><b>{s?.name}</b><span>{s?.blurb}</span></div>
                  <button type="button" className="x" onClick={() => setZoomPhoto(null)} aria-label="Cerrar">×</button></figcaption>
              </motion.figure>
            </motion.div>
          )}
        </AnimatePresence>
</section>

      <section className="band how">
        <h2>Así trabaja el conserje</h2>
        <div className="steps">
          {[
            ["El residente escribe", "Por WhatsApp, como le escribiría al conserje: «¿está libre el quincho el sábado?» o «se rompió la llave del baño»."],
            ["El agente resuelve", "Consulta la agenda real, aplica las normas del edificio (horarios, aforo, 6 horas máximo) y registra la reserva o el reporte."],
            ["La administración confirma", "Desde el panel valida pagos, agenda técnicos y cierra tickets. El residente recibe cada aviso en su WhatsApp."],
          ].map(([h, p], i) => (
            <motion.article key={h} initial={{ opacity: 0, y: 30 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: "-80px" }} transition={{ delay: i * 0.12, duration: 0.6 }}>
              <span>{String(i + 1).padStart(2, "0")}</span><h3>{h}</h3><p>{p}</p>
            </motion.article>
          ))}
        </div>
      </section>

      <section className="band" id="agenda">
        <div className="bh"><h2>Disponibilidad en vivo</h2><p>Esta agenda se lee de la base de datos real. Lo que se reserva por WhatsApp aparece aquí al instante.</p></div>
        <div className="scroll">
          <table className="agenda">
            <thead><tr><th>Espacio</th>{avail?.days.map((d, i) => <th key={d}>{i === 0 ? "Hoy" : DAY[dow(d)]} <span>{Number(d.slice(8))}</span></th>)}</tr></thead>
            <tbody>
              {SPACES.map((x) => (
                <tr key={x.id}>
                  <th><button onClick={() => { setSel(x.id); document.getElementById("edificio")?.scrollIntoView({ behavior: "smooth" }); }}>{x.name}</button><span>Piso {x.floor}</span></th>
                  {avail?.spaces.find((a) => a.id === x.id)?.days.map((d) => (
                    <td key={d.date}>
                      <div className="bar" title={`${d.pct}% reservado`}>
                        {d.busy.map(([a, b], k) => <i key={k} style={{ left: `${((a - d.open) / (d.close - d.open)) * 100}%`, width: `${((b - a) / (d.close - d.open)) * 100}%` }} />)}
                      </div>
                      <small>{d.free.length ? `Libre desde ${hh(d.free[0][0])}` : "Completo"}</small>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <footer className="foot">
        <div><b>Edificio Playa Serena</b><span>Normas de uso de áreas comunes 2026</span></div>
        <Link href="/admin">Panel de administración</Link>
      </footer>

      <ChatPanel open={chat} onClose={() => setChat(false)} prefill={prefill} waNumber={waNumber} />
    </>
  );
}
