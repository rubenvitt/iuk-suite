/**
 * Der Rechner holt Orte und Straßen einer Postleitzahl für die Vorschläge im Formular (IDA-480),
 * mit seinem Geräte-Token. Die Suite fragt die OpenPLZ API und hält das Ergebnis vor
 * (`_lib/adressen.ts`). Read-only (Manifest: `excluded`).
 */
import { auditDenied } from "@/core/audit/server";
import { getDb } from "../../_db/client";
import { adressenZurPlz, PLZ_MUSTER } from "../../_lib/adressen";
import { hostAbweisung } from "../../_lib/hostRiegel";
import { kontakt, rechnerAusToken } from "../../_lib/anbindung/geraet";
import { bearerAus } from "../../_lib/anbindung/token";
import { fehler } from "../../_lib/anbindung/vertrag";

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

  const plz = new URL(req.url).searchParams.get("plz") ?? "";
  if (!PLZ_MUSTER.test(plz)) return fehler(400, "plz_ungueltig", "Eine Postleitzahl hat fünf Ziffern.");
  const adressen = await adressenZurPlz(db, plz);
  if (!adressen) return fehler(503, "adressen_nicht_erreichbar", "Das Straßenverzeichnis antwortet gerade nicht.");
  return Response.json(adressen, { headers: { "Cache-Control": "no-store" } });
}
