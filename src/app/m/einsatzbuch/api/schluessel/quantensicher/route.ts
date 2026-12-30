/**
 * Der Rechner holt mit seinem Geräte-Token den öffentlichen ML-KEM-768-Teil seines Suite-Schlüssels
 * (IDA-481, Umschlag v2). Ein echter Rechner bekommt den des echten Paars, ein Test-Rechner den
 * seines eigenen Test-Paars. Read-only und öffentliches Material (Manifest: `excluded`); kein
 * Audit-Eintrag, wie `stammdaten`. 404 `quantenteil_fehlt`, solange das Paar keinen hat: dann
 * versiegelt der Rechner weiter v1.
 */
import { and, eq } from "drizzle-orm";
import { auditDenied } from "@/core/audit/server";
import { getDb } from "../../../_db/client";
import { schluesselpaar } from "../../../_db/schema";
import { hostAbweisung } from "../../../_lib/hostRiegel";
import { kontakt, rechnerAusToken } from "../../../_lib/anbindung/geraet";
import { bearerAus } from "../../../_lib/anbindung/token";
import { fehler, type QuantenteilAntwort } from "../../../_lib/anbindung/vertrag";
import { echtesPaar } from "../../../_lib/schluessel/paar";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const ab = hostAbweisung(req); if (ab) return ab;
  const db = getDb();
  const r = rechnerAusToken(db, bearerAus(req));
  if (!r) {
    if (bearerAus(req)) auditDenied("einsatzbuch");
    return fehler(401, "geraet_ungueltig", "Das Geräte-Token gilt nicht mehr.");
  }
  kontakt(db, r.id, new Date());
  const paar = r.art === "echt"
    ? echtesPaar(db)
    : db.select().from(schluesselpaar).where(and(eq(schluesselpaar.art, "test"), eq(schluesselpaar.rechnerId, r.id))).get();
  if (!paar) return fehler(404, "schluessel_unbekannt", "Zu diesem Rechner gibt es in der Suite kein Schlüsselpaar.");
  if (paar.mlkemOeffentlich === null) {
    return fehler(404, "quantenteil_fehlt", `Das Schlüsselpaar ${paar.schluesselId} hat noch keinen quantensicheren Teil.`);
  }
  const antwort: QuantenteilAntwort = { schluesselId: paar.schluesselId, mlkemOeffentlich: paar.mlkemOeffentlich };
  return Response.json(antwort, { headers: { "Cache-Control": "no-store" } });
}
