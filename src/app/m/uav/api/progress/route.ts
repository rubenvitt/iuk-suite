import { auditDenied, auditActor } from "@/core/audit/server";
import { NextResponse } from "next/server";
import { getDb } from "../../_db/client";
import { hostAbweisung } from "../../_lib/hostRiegel";
import { identitaetAus, sidAusCookieHeader } from "../../_lib/identitaet";
import { fortschritt } from "../../_lib/queries";

export const dynamic = "force-dynamic";

const fehler = (status: number, code: string, message: string) => NextResponse.json({ error: { code, message } }, { status });

/** Nur Teilnehmer — Admins sehen den Fortschritt über die Auswertung, nicht diesen Weg. */
export async function GET(req: Request) {
  const abweisung = hostAbweisung(req); if (abweisung) return abweisung;
  const db = getDb();
  const identitaet = await identitaetAus(req, db);
  if (identitaet.kind !== "participant") {
    // Ohne Teilnehmer-Cookie hat niemand einen Zugang versucht: keine Audit-Zeile (IDA-506).
    if (identitaet.kind === "admin") auditDenied("uav", auditActor(identitaet));
    else if (sidAusCookieHeader(req.headers.get("cookie"))) auditDenied("uav");
    return fehler(401, "unauthorized", "Nur für Teilnehmer");
  }
  return NextResponse.json(fortschritt(db, identitaet.id));
}
