/**
 * EINE UNTERLAGE AN EIN GERÄT HÄNGEN (IDA-300) — POST, JSON `{ titel, eingang }`: schließt einen Eingang ab, den die
 * App vorher in Stücken hochgeladen hat (`eingang/route.ts`, IDA-438), prüft die Datei und legt sie ab. Nur für
 * Verwalter der Gruppe des Geräts; die Gruppe kommt aus der Datenbank (IDOR). Ein Route Handler und keine Server
 * Action, weil der Abschluss eine Datei bis 200 MB prüft. Er riegelt selbst (kein Layout).
 */
import { auditActor, withAuditContext } from "@/core/audit/server";
import { istEingangId } from "../../../../_lib/eingang";
import { unterlageHochladenVorgang } from "../../../../_lib/vorgaenge";
import { eingangAntwort, jsonGelesen, unterlagenZugang } from "../../../../_lib/unterlagenZugang";

export const dynamic = "force-dynamic";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const zugang = await unterlagenZugang(req, (await params).id);
  if (zugang instanceof Response) return zugang;
  const koerper = await jsonGelesen(req);
  if (!koerper || !istEingangId(koerper.eingang)) {
    return eingangAntwort(400, { ok: false, fehler: "Die Datei kam nicht vollständig an. Bitte noch einmal senden.", feld: "datei" });
  }
  // Dieselben Prüfungen wie das MCP-Werkzeug (`_lib/vorgaenge.ts`).
  const { z, geraetId } = zugang;
  const eingang = koerper.eingang;
  const r = await withAuditContext({ actor: auditActor(z.viewer) }, () =>
    unterlageHochladenVorgang(z, geraetId, koerper.titel, { eingang }));
  if (r.ok) return eingangAntwort(200, { ok: true });
  return eingangAntwort(400, { ok: false, fehler: r.fehler, feld: Object.keys(r.feldFehler ?? {})[0] });
}
