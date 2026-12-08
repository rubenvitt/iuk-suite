import { auditActor, auditDelivery, auditDenied } from "@/core/audit/server";
import { auth } from "@/core/auth";
import { blatt, datierterDateiname, dateinameSlug } from "@/core/export";
import { xlsxAntwort } from "@/core/export/server";
import { getDb } from "../../../../_db/client";
import { istAbstimmenHost } from "../../../../_lib/host";
import { ladeUmfrage } from "../../../../_lib/umfrage/abfragen";
import { exportAntwortenVon, exportSpalten } from "../../../../_lib/umfrage/export";
import { akteurAus, darfVerwalten, hatAbstimmenZugang } from "../../../../_lib/zugang";

const NICHT_DA = () => new Response("Not found", { status: 404 });

/**
 * Die Antworten einer Umfrage als Excel-Mappe: Blatt „Antworten“, eine Zeile je Antwort in stabil
 * durchmischter Reihenfolge, Spalten = Fragen, hinten der Tag. Route Handler, also kein Layout davor: Host,
 * Sitzung, Zugang und Besitz prüft er selbst, aus der Datenbank (IDOR). Jede Ablehnung ist ein 404 und
 * verrät nicht, ob es die Umfrage gibt; die Abweisung einer fremden Umfrage steht im Audit. Ohne Antworten
 * entsteht trotzdem eine Mappe — nur mit der Kopfzeile.
 */
export async function GET(req: Request, { params }: { params: Promise<{ umfrageId: string }> }) {
  if (!istAbstimmenHost(req.headers)) return NICHT_DA();
  const viewer = (await auth())?.user;
  if (!viewer || !hatAbstimmenZugang(viewer.groups)) return NICHT_DA();
  const { umfrageId } = await params;
  const db = getDb();
  const u = typeof umfrageId === "string" && umfrageId.length <= 64 ? ladeUmfrage(db, umfrageId) : null;
  if (!u) return NICHT_DA();
  if (!darfVerwalten(akteurAus(viewer), u.besitzerSub)) {
    auditDenied("abstimmen", auditActor(viewer));
    return NICHT_DA();
  }
  return auditDelivery("abstimmen", "export", "umfrage_export", auditActor(viewer), async (target) => {
    target(u.id);
    const name = datierterDateiname(`umfrage-${dateinameSlug(u.titel).slice(0, 40)}`, new Date());
    return xlsxAntwort(name, [blatt("Antworten", exportSpalten(u.fragen), exportAntwortenVon(db, u.id))]);
  });
}
