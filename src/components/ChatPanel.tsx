"use client";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState } from "react";

type Msg = { from: "me" | "bot"; text: string; at: string };
const now = () => new Date().toLocaleTimeString("es-CL", { hour: "2-digit", minute: "2-digit" });

/** Convierte el formato de WhatsApp (*negrita*, saltos de línea) en elementos seguros. */
function WaText({ text }: { text: string }) {
  return <>{text.split("\n").map((line, i) => (
    <span key={i}>{line.split(/(\*[^*]+\*)/g).map((p, j) => (p.startsWith("*") && p.endsWith("*") && p.length > 2 ? <b key={j}>{p.slice(1, -1)}</b> : p))}{"\n"}</span>
  ))}</>;
}

const SUGGESTIONS = ["¿Está libre el quincho el sábado?", "Quiero reservar el Bar Lounge", "Se rompió la llave del baño", "¿Cuánto cuesta reservar?", "¿Puedo reservar la piscina?"];

export default function ChatPanel({ open, onClose, prefill, waNumber }: { open: boolean; onClose: () => void; prefill: { text: string; n: number } | null; waNumber?: string }) {
  const [msgs, setMsgs] = useState<Msg[]>([{ from: "bot", at: now(), text: "Hola Camila, soy el conserje virtual del Edificio Playa Serena. Puedo reservarte un área común, revisar disponibilidad, registrar una avería o agendar una reparación. ¿En qué te ayudo?" }]);
  const [busy, setBusy] = useState(false);
  const [input, setInput] = useState("");
  const feed = useRef<HTMLDivElement>(null);
  const sentPrefill = useRef(0);

  useEffect(() => { feed.current?.scrollTo({ top: feed.current.scrollHeight, behavior: "smooth" }); }, [msgs, busy]);

  async function send(text: string) {
    if (!text.trim() || busy) return;
    setMsgs((m) => [...m, { from: "me", text, at: now() }]);
    setInput(""); setBusy(true);
    try {
      const r = await fetch("/api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }) });
      const txt = await r.text();
      let j: { reply?: string; error?: string } = {};
      try { j = JSON.parse(txt); } catch { j = { error: `el servidor respondió ${r.status}` }; }
      setMsgs((m) => [...m, { from: "bot", text: j.reply ?? `No pude responder ahora (${j.error ?? "error desconocido"}).`, at: now() }]);
    } catch {
      setMsgs((m) => [...m, { from: "bot", text: "Sin conexión. Intenta de nuevo.", at: now() }]);
    } finally { setBusy(false); }
  }
  useEffect(() => { if (open && prefill && !busy && sentPrefill.current !== prefill.n) { sentPrefill.current = prefill.n; send(prefill.text); } }); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <AnimatePresence>
      {open && (
        <motion.aside className="chat" initial={{ x: 40, opacity: 0, scale: 0.98 }} animate={{ x: 0, opacity: 1, scale: 1 }} exit={{ x: 40, opacity: 0 }} transition={{ type: "spring", stiffness: 260, damping: 30 }} aria-label="Chat con el conserje">
          <header className="chat-h">
            <div className="chat-av" aria-hidden>PS</div>
            <div className="chat-who"><b>Conserje Playa Serena</b><span>{busy ? "escribiendo…" : "en línea"}</span></div>
            {waNumber && <a className="chat-wa" href={`https://wa.me/${waNumber}`} target="_blank" rel="noreferrer">Abrir en WhatsApp</a>}
            <button className="x" onClick={onClose} aria-label="Cerrar chat">×</button>
          </header>
          <div className="chat-feed" ref={feed}>
            {msgs.map((m, i) => (
              <motion.div key={i} className={`bub ${m.from}`} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
                <WaText text={m.text} /><time>{m.at}</time>
              </motion.div>
            ))}
            {busy && <div className="bub bot typing" aria-label="Escribiendo"><i /><i /><i /></div>}
          </div>
          <div className="chat-sug">{SUGGESTIONS.map((s) => <button key={s} onClick={() => send(s)} disabled={busy}>{s}</button>)}</div>
          <form className="chat-f" onSubmit={(e) => { e.preventDefault(); send(input); }}>
            <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="Escribe un mensaje" aria-label="Mensaje" maxLength={1000} />
            <button type="submit" disabled={busy || !input.trim()} aria-label="Enviar">➤</button>
          </form>
        </motion.aside>
      )}
    </AnimatePresence>
  );
}
