// Diagnóstico: qué está configurado y si Firestore y el modelo responden. No muestra ningún valor secreto.
import { NextResponse } from "next/server";
import { friendlyError } from "@/lib/api";
import { provider } from "@/lib/agent";
import { adminDb, firebaseConfigured, parseServiceAccount } from "@/lib/firebase-admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const has = (k: string) => !!process.env[k]?.trim();

export async function GET() {
  const out: Record<string, unknown> = {
    node: process.version,
    variables: Object.fromEntries([
      "AI_PROVIDER", "GEMINI_API_KEY", "GEMINI_MODEL", "ANTHROPIC_API_KEY", "FIREBASE_SERVICE_ACCOUNT", "ADMIN_EMAILS",
      "NEXT_PUBLIC_FIREBASE_API_KEY", "NEXT_PUBLIC_FIREBASE_PROJECT_ID", "WHATSAPP_TOKEN", "WHATSAPP_PHONE_NUMBER_ID",
      "WHATSAPP_APP_SECRET", "WHATSAPP_VERIFY_TOKEN",
    ].map((k) => [k, has(k) ? "ok" : "falta"])),
    modelo: provider(),
  };
  if (!firebaseConfigured()) out.firestore = "sin configurar (se usan datos de demostración en memoria)";
  else {
    try {
      const sa = parseServiceAccount(process.env.FIREBASE_SERVICE_ACCOUNT!);
      out.firebase_proyecto = sa.project_id;
      if (process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID && process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID !== sa.project_id)
        out.aviso = `El proyecto de la cuenta de servicio (${sa.project_id}) no coincide con NEXT_PUBLIC_FIREBASE_PROJECT_ID (${process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID}).`;
      await adminDb().collection("meta").doc("health").set({ at: Date.now() });
      out.firestore = "ok";
    } catch (e) {
      out.firestore = `error: ${friendlyError(e)}`;
    }
  }
  if (provider() === "gemini") {
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${process.env.GEMINI_MODEL || "gemini-3.8-flash"}?key=${process.env.GEMINI_API_KEY ?? ""}`);
      out.gemini = r.ok ? "ok" : `error ${r.status}: ${(await r.text()).slice(0, 200)}`;
    } catch (e) { out.gemini = `error: ${friendlyError(e)}`; }
  }
  return NextResponse.json(out, { headers: { "cache-control": "no-store" } });
}
