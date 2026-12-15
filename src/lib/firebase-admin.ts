import { cert, getApps, initializeApp, type App } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";

/** FIREBASE_SERVICE_ACCOUNT: el JSON de la cuenta de servicio (Firebase > Configuración > Cuentas de servicio). */
export const firebaseConfigured = () => !!process.env.FIREBASE_SERVICE_ACCOUNT;

let app: App | undefined;
function adminApp(): App {
  if (app) return app;
  if (getApps().length) return (app = getApps()[0]);
  const sa = parseServiceAccount(process.env.FIREBASE_SERVICE_ACCOUNT!);
  return (app = initializeApp({ credential: cert({ projectId: sa.project_id, clientEmail: sa.client_email, privateKey: sa.private_key }), projectId: sa.project_id }));
}
export const adminDb = () => getFirestore(adminApp());
export const adminAuth = () => getAuth(adminApp());

/** Acepta el JSON tal cual, entre comillas, en base64 o con los saltos de línea de la clave escapados dos veces. */
export function parseServiceAccount(raw: string): { project_id: string; client_email: string; private_key: string } {
  let t = raw.trim();
  if ((t.startsWith("'") && t.endsWith("'")) || (t.startsWith('"') && t.endsWith('"') && !t.startsWith('"{'))) t = t.slice(1, -1).trim();
  if (!t.startsWith("{")) {
    try { t = Buffer.from(t, "base64").toString("utf8").trim(); } catch { /* sigue abajo */ }
  }
  let sa: Record<string, string>;
  try {
    sa = JSON.parse(t);
    if (typeof sa === "string") sa = JSON.parse(sa);
  } catch {
    throw new Error("FIREBASE_SERVICE_ACCOUNT no es un JSON válido. Pega el contenido completo del archivo .json, desde { hasta }.");
  }
  if (!sa.project_id || !sa.client_email || !sa.private_key)
    throw new Error("FIREBASE_SERVICE_ACCOUNT está incompleto: faltan project_id, client_email o private_key.");
  sa.private_key = sa.private_key.replace(/\\n/g, "\n");
  return sa as { project_id: string; client_email: string; private_key: string };
}
