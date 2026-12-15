"use client";
import Link from "next/link";
import { onAuthStateChanged, signInWithEmailAndPassword, signOut, type User } from "firebase/auth";
import { useCallback, useEffect, useMemo, useState } from "react";
import { clientAuth, clientFirebaseConfigured } from "@/lib/firebase-client";
import { REPAIR_BLOCKS, SPACES, addDays, hh, niceDate, spaceById } from "@/lib/rules";
import type { Conversation, Reservation, Resident, Ticket } from "@/lib/types";

type Data = { today: string; reservations: Reservation[]; tickets: Ticket[]; residents: Resident[]; conversations: Conversation[] };
const ST: Record<string, string> = { pendiente_pago: "Pendiente de pago", en_revision: "Comprobante en revisión", confirmada: "Confirmada", cancelada: "Cancelada" };
const TABS = ["Agenda", "Averías", "Conversaciones", "Residentes"] as const;

export default function Admin() {
  const [user, setUser] = useState<User | null | undefined>(clientFirebaseConfigured ? undefined : null);
  const [data, setData] = useState<Data | null>(null);
  const [tab, setTab] = useState<(typeof TABS)[number]>("Agenda");
  const [err, setErr] = useState("");
  const [open, setOpen] = useState<Reservation | null>(null);
  const [conv, setConv] = useState<string | null>(null);

  useEffect(() => { if (clientFirebaseConfigured) return onAuthStateChanged(clientAuth(), setUser); }, []);
  const authed = !clientFirebaseConfigured || !!user;

  const call = useCallback(async (url: string, init?: RequestInit) => {
    const token = user ? await user.getIdToken() : "";
    const r = await fetch(url, { ...init, headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) } });
    if (r.status === 401) throw new Error("Tu cuenta no tiene permiso de administración (revisa ADMIN_EMAILS en Vercel).");
    const txt = await r.text();
    let j: { error?: string } & Record<string, unknown>;
    try { j = JSON.parse(txt); } catch { throw new Error(`El servidor respondió ${r.status} sin datos. Abre /api/health para ver la causa.`); }
    if (!r.ok) throw new Error(j.error ?? `Error ${r.status}`);
    return j;
  }, [user]);
  const load = useCallback(() => call("/api/admin/data").then((d) => { setData(d as never); setErr(""); }).catch((e) => setErr(e.message)), [call]);
  useEffect(() => { if (authed) { load(); const id = setInterval(load, 15000); return () => clearInterval(id); } }, [authed, load]);
  const act = async (body: object) => { await call("/api/admin/action", { method: "POST", body: JSON.stringify(body) }); setOpen(null); load(); };

  if (user === undefined) return <main className="adm"><p className="muted">Cargando…</p></main>;
  if (!authed) return <Login onError={setErr} err={err} />;

  const days = data ? Array.from({ length: 7 }, (_, i) => addDays(data.today, i)) : [];
  const pending = data?.reservations.filter((r) => r.status === "pendiente_pago" || r.status === "en_revision").length ?? 0;
  const openT = data?.tickets.filter((t) => t.status !== "resuelto") ?? [];

  return (
    <main className="adm">
      <header className="adm-h">
        <div><b>Playa Serena</b><span>Administración</span></div>
        <nav className="pills">{TABS.map((t) => <button key={t} className={tab === t ? "on" : ""} onClick={() => setTab(t)}>{t}</button>)}</nav>
        <div className="row">{user && <button className="ghost" onClick={() => signOut(clientAuth())}>Salir</button>}<Link className="ghost" href="/">Ver sitio</Link></div>
      </header>
      {!clientFirebaseConfigured && <p className="warn">Modo desarrollo: sin Firebase configurado, los datos viven en memoria y no hay login.</p>}
      {err && <p className="warn">{err}</p>}
      {data && (
        <section className="kpis">
          <div><b>{data.reservations.filter((r) => r.status !== "cancelada" && days.includes(r.date)).length}</b><span>reservas en 7 días</span></div>
          <div className="hot"><b>{pending}</b><span>pagos por confirmar</span></div>
          <div><b>{openT.length}</b><span>averías abiertas{openT.some((t) => t.urgency === "alta") ? `, ${openT.filter((t) => t.urgency === "alta").length} urgentes` : ""}</span></div>
          <div><b>{data.residents.filter((r) => r.status === "pendiente").length}</b><span>residentes por validar</span></div>
        </section>
      )}

      {data && tab === "Agenda" && (
        <div className="scroll"><div className="grid">
          <div className="gh">Espacio</div>
          {days.map((d, i) => <div key={d} className="gh"><b>{i === 0 ? "Hoy" : niceDate(d).split(" ")[0]}</b> {Number(d.slice(8))}</div>)}
          {SPACES.map((s) => (
            <Row key={s.id} label={s.name} sub={`Piso ${s.floor}`}>
              {days.map((d) => (
                <div key={d}>{data.reservations.filter((r) => r.space === s.id && r.date === d && r.status !== "cancelada").sort((a, b) => a.start - b.start).map((r) => (
                  <button key={r.id} className={`rv st-${r.status}`} onClick={() => setOpen(r)}>{hh(r.start)}–{hh(r.end)}<small>Depto {r.apartment}</small></button>
                ))}</div>
              ))}
            </Row>
          ))}
        </div></div>
      )}

      {data && tab === "Averías" && (
        <div className="kan">{(["reportado", "agendado", "resuelto"] as const).map((st) => {
          const list = data.tickets.filter((t) => t.status === st);
          return (
            <div key={st} className="col"><h3>{st === "reportado" ? "Reportado" : st === "agendado" ? "Visita agendada" : "Resuelto"}<span>{list.length}</span></h3>
              {list.map((t) => (
                <article key={t.id} className="tk">
                  <header><span>{t.code} · {t.category}</span><span className={`tag ${t.urgency}`}>{t.urgency === "alta" ? "Urgente" : t.urgency}</span></header>
                  <h4>{t.description}</h4><p>{t.location} · {t.residentName}</p>
                  {t.visitDate && <p>Visita {niceDate(t.visitDate)}, {REPAIR_BLOCKS[t.visitBlock!]}</p>}
                  {st === "reportado" && <div className="row"><button className="ghost" onClick={() => act({ kind: "agendar_ticket", id: t.id, fecha: addDays(data.today, 1), bloque: "am" })}>Agendar mañana am</button><button className="ghost" onClick={() => act({ kind: "agendar_ticket", id: t.id, fecha: addDays(data.today, 1), bloque: "pm" })}>Mañana pm</button></div>}
                  {st === "agendado" && <button className="ghost" onClick={() => act({ kind: "resolver_ticket", id: t.id })}>Marcar resuelto</button>}
                </article>
              ))}
            </div>
          );
        })}</div>
      )}

      {data && tab === "Conversaciones" && (
        <div className="convs">
          <ul>{data.conversations.map((c) => <li key={c.phone}><button className={conv === c.phone ? "on" : ""} onClick={() => setConv(c.phone)}><b>{c.name ?? `+${c.phone}`}</b><span>{c.turns.at(-1)?.text.slice(0, 70)}</span></button></li>)}</ul>
          <div className="thread">{data.conversations.find((c) => c.phone === conv)?.turns.map((t, i) => <div key={i} className={`bub ${t.role === "user" ? "me" : "bot"}`}>{t.text}<time>{new Date(t.at).toLocaleString("es-CL")}</time></div>) ?? <p className="muted">Elige una conversación.</p>}</div>
        </div>
      )}

      {data && tab === "Residentes" && (
        <table className="tbl"><thead><tr><th>Nombre</th><th>Depto</th><th>Tipo</th><th>WhatsApp</th><th>Estado</th><th /></tr></thead>
          <tbody>{data.residents.map((r) => (
            <tr key={r.phone}><td>{r.name}</td><td>{r.apartment}</td><td>{r.role}</td><td>+{r.phone}</td><td>{r.status}</td>
              <td>{r.status === "pendiente" && <button className="ghost" onClick={() => act({ kind: "aprobar_residente", phone: r.phone })}>Validar</button>}</td></tr>
          ))}</tbody></table>
      )}

      {open && (
        <div className="modal" onClick={(e) => e.target === e.currentTarget && setOpen(null)}>
          <div className="mbox">
            <button className="x" onClick={() => setOpen(null)} aria-label="Cerrar">×</button>
            <h3>{open.code} · {spaceById(open.space)?.name}</h3>
            <dl>
              <dt>Fecha</dt><dd>{niceDate(open.date)}</dd><dt>Horario</dt><dd>{hh(open.start)} a {hh(open.end)}</dd>
              <dt>Residente</dt><dd>{open.residentName}, depto {open.apartment} ({open.role})</dd><dt>Asistentes</dt><dd>{open.people}</dd>
              <dt>Evento</dt><dd>{open.eventType}</dd><dt>Estado</dt><dd>{ST[open.status]}</dd>
            </dl>
            <div className="row">
              {open.status !== "confirmada" && <button className="cta" onClick={() => act({ kind: "confirmar_reserva", id: open.id })}>Confirmar pago y reserva</button>}
              <button className="ghost" onClick={() => act({ kind: "cancelar_reserva", id: open.id })}>Cancelar reserva</button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}

function Row({ label, sub, children }: { label: string; sub: string; children: React.ReactNode }) {
  return <><div className="gs"><b>{label}</b><span>{sub}</span></div>{children}</>;
}

function Login({ onError, err }: { onError: (s: string) => void; err: string }) {
  const [email, setEmail] = useState(""), [pass, setPass] = useState(""), [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); onError("");
    try { await signInWithEmailAndPassword(clientAuth(), email, pass); } catch { onError("Correo o contraseña incorrectos."); } finally { setBusy(false); }
  };
  return useMemo(() => (
    <main className="adm login">
      <form onSubmit={submit} className="mbox">
        <h3>Administración</h3><p className="muted">Edificio Playa Serena</p>
        <label>Correo<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" /></label>
        <label>Contraseña<input type="password" value={pass} onChange={(e) => setPass(e.target.value)} required autoComplete="current-password" /></label>
        {err && <p className="warn">{err}</p>}
        <button className="cta" disabled={busy}>{busy ? "Entrando…" : "Entrar"}</button>
      </form>
    </main>
  ), [email, pass, busy, err]); // eslint-disable-line react-hooks/exhaustive-deps
}
