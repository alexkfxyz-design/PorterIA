// Envuelve un handler de API: cualquier error se devuelve como JSON con su causa (nunca una página HTML).
import { NextResponse } from "next/server";

export function friendlyError(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  if (/FIREBASE_SERVICE_ACCOUNT/.test(msg)) return msg;
  if (/PERMISSION_DENIED|Cloud Firestore API has not been used|SERVICE_DISABLED/i.test(msg)) return `Firestore rechazó el acceso: ${msg}`;
  if (/NOT_FOUND.*database|database .* does not exist/i.test(msg)) return "No existe la base de datos (default) de Firestore en el proyecto de la cuenta de servicio.";
  if (/invalid_grant|private key|PEM/i.test(msg)) return `La clave privada de FIREBASE_SERVICE_ACCOUNT no es válida: ${msg}`;
  return msg.slice(0, 400);
}

export function safe<A extends unknown[]>(fn: (...args: A) => Promise<Response>) {
  return async (...args: A): Promise<Response> => {
    try {
      return await fn(...args);
    } catch (e) {
      console.error("api error", e);
      return NextResponse.json({ error: friendlyError(e) }, { status: 500 });
    }
  };
}
