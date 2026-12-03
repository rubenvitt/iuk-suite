/**
 * EINEN EINGANG FÜR EINE UNTERLAGE BEGINNEN (IDA-438) — POST, JSON `{ groesse }` in Bytes. Antwort `{ eingang }`;
 * danach folgen die Stücke (`[eingang]/route.ts`) und der Abschluss (`../route.ts`). Riegel wie dort.
 */
import { beginneEingang } from "../../../../../_lib/eingang";
import { UNTERLAGE_ZU_GROSS } from "../../../../../_lib/vorgaenge";
import { eingangAntwort, jsonGelesen, unterlagenZugang } from "../../../../../_lib/unterlagenZugang";

export const dynamic = "force-dynamic";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const zugang = await unterlagenZugang(req, (await params).id);
  if (zugang instanceof Response) return zugang;
  const koerper = await jsonGelesen(req);
  const groesse = koerper?.groesse;
  if (typeof groesse !== "number" || !Number.isSafeInteger(groesse) || groesse <= 0) {
    return eingangAntwort(400, { ok: false, fehler: "Bitte eine Datei wählen.", feld: "datei" });
  }
  const eingang = await beginneEingang({ geraetId: zugang.geraetId, sub: zugang.sub }, groesse);
  if (!eingang) return eingangAntwort(413, { ok: false, fehler: UNTERLAGE_ZU_GROSS, feld: "datei" });
  return eingangAntwort(200, { ok: true, eingang });
}
