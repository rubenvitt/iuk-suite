import { auditActor, auditDenied } from "@/core/audit/server";
import { auth } from "@/core/auth";
import { getDb } from "../../../../_db/client";
import { istAbstimmenHost } from "../../../../_lib/host";
import { ergebnisFuer, ergebnisWahl, ladeWahl } from "../../../../_lib/wahl/abfragen";
import { bildformatAus, zeichneErgebnisbild } from "../../../../_lib/wahl/bild";
import { bildDateiname } from "../../../../_lib/wahl/ergebnisAnzeige";
import { akteurAus, darfVerwalten, hatAbstimmenZugang } from "../../../../_lib/zugang";

const NICHT_DA = () => new Response("Not found", { status: 404 });

/**
 * Das Ergebnisbild für die Wahlleitung (`?format=hoch|quer`, Vorgabe hoch). Route Handler, also kein Layout
 * davor: Host, Sitzung, Zugang und Besitz prüft er selbst, aus der Datenbank (IDOR). Jede Ablehnung ist ein
 * 404 — wie die Seite der Wahl verrät auch das Bild nicht, ob es die Wahl gibt. Vor „Ausgezählt“ gibt es kein
 * Ergebnis, also auch kein Bild, auch nicht für die Wahlleitung.
 */
export async function GET(req: Request, { params }: { params: Promise<{ wahlId: string }> }) {
  if (!istAbstimmenHost(req.headers)) return NICHT_DA();
  const viewer = (await auth())?.user;
  if (!viewer || !hatAbstimmenZugang(viewer.groups)) return NICHT_DA();
  const { wahlId } = await params;
  const db = getDb();
  const w = typeof wahlId === "string" && wahlId.length <= 64 ? ladeWahl(db, wahlId) : null;
  if (!w) return NICHT_DA();
  if (!darfVerwalten(akteurAus(viewer), w.besitzerSub)) {
    auditDenied("abstimmen", auditActor(viewer));
    return NICHT_DA();
  }
  const ergebnis = ergebnisFuer(db, w.id);
  if (!ergebnis) return NICHT_DA();
  const format = bildformatAus(new URL(req.url).searchParams.get("format"));
  const bild = await zeichneErgebnisbild(ergebnisWahl(db, w), ergebnis, format);
  return new Response(bild.body, {
    headers: {
      "content-type": "image/png",
      "content-disposition": `inline; filename="${bildDateiname(w.titel, format)}"`,
      "cache-control": "private, max-age=300",
    },
  });
}
