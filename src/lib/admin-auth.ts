import { adminAuth, firebaseConfigured } from "./firebase-admin";

/** Valida el ID token de Firebase y que el correo esté en ADMIN_EMAILS. Sin Firebase (desarrollo) deja pasar. */
export async function requireAdmin(req: Request): Promise<string | null> {
  if (!firebaseConfigured()) return "dev@local";
  const token = req.headers.get("authorization")?.replace(/^Bearer /, "");
  if (!token) return null;
  try {
    const t = await adminAuth().verifyIdToken(token);
    const allow = (process.env.ADMIN_EMAILS || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
    return t.email && allow.includes(t.email.toLowerCase()) ? t.email : null;
  } catch { return null; }
}
