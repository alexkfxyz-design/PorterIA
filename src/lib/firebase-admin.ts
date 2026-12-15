import { cert, getApps, initializeApp, type App } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";

/** FIREBASE_SERVICE_ACCOUNT: el JSON de la cuenta de servicio (Firebase > Configuración > Cuentas de servicio). */
export const firebaseConfigured = () => !!process.env.FIREBASE_SERVICE_ACCOUNT;

let app: App | undefined;
function adminApp(): App {
  if (app) return app;
  if (getApps().length) return (app = getApps()[0]);
  const sa = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT!);
  return (app = initializeApp({ credential: cert(sa) }));
}
export const adminDb = () => getFirestore(adminApp());
export const adminAuth = () => getAuth(adminApp());
