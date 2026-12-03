/**
 * EIN STÜCK EINER UNTERLAGE (IDA-438) — PUT `?ab=<Bytes>`, der Körper sind die rohen Bytes (höchstens
 * `UNTERLAGE_STUECK_BYTES`). Setzt das Stück nicht am Ende des Bisherigen an, antwortet 409 mit `erwartet`; die App
 * macht dort weiter. DELETE verwirft den Eingang (Abbruch). Riegel wie beim Abschluss (`../../route.ts`).
 */
import { haengeAn, istEingangId, verwirfEingang } from "../../../../../../_lib/eingang";
import { UNTERLAGE_STUECK_BYTES } from "../../../../../../_lib/unterlagenGrenzen";
import { eingangAntwort, unterlagenZugang } from "../../../../../../_lib/unterlagenZugang";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string; eingang: string }> };
const ABGEBROCHEN = "Die Datei kam nicht vollständig an. Bitte noch einmal senden.";

/** Den Körper lesen, aber nie mehr als ein Stück; `null`, wenn er größer ist oder abbricht. */
async function stueckGelesen(req: Request): Promise<Uint8Array | null> {
  const angegeben = Number(req.headers.get("content-length") ?? 0);
  if (!Number.isFinite(angegeben) || angegeben > UNTERLAGE_STUECK_BYTES) return null;
  const reader = req.body?.getReader();
  if (!reader) return new Uint8Array(0);
  const teile: Uint8Array[] = [];
  let bytes = 0;
  try {
    while (true) {
      const teil = await reader.read();
      if (teil.done) break;
      bytes += teil.value.byteLength;
      if (bytes > UNTERLAGE_STUECK_BYTES) {
        await reader.cancel();
        return null;
      }
      teile.push(teil.value);
    }
  } catch {
    return null;
  }
  return new Uint8Array(Buffer.concat(teile));
}

export async function PUT(req: Request, { params }: Params): Promise<Response> {
  const { id, eingang } = await params;
  const zugang = await unterlagenZugang(req, id);
  if (zugang instanceof Response) return zugang;
  if (!istEingangId(eingang)) return eingangAntwort(404, { ok: false, fehler: ABGEBROCHEN, feld: "datei" });
  const ab = Number(new URL(req.url).searchParams.get("ab"));
  if (!Number.isSafeInteger(ab) || ab < 0) return eingangAntwort(400, { ok: false, fehler: ABGEBROCHEN, feld: "datei" });
  const stueck = await stueckGelesen(req);
  if (!stueck || stueck.byteLength === 0) return eingangAntwort(400, { ok: false, fehler: ABGEBROCHEN, feld: "datei" });
  const r = await haengeAn(eingang, { geraetId: zugang.geraetId, sub: zugang.sub }, ab, stueck);
  if (r.ok) return eingangAntwort(200, { ok: true, bytes: r.bytes });
  if (r.grund === "versatz") return eingangAntwort(409, { ok: false, fehler: ABGEBROCHEN, feld: "datei", erwartet: r.erwartet });
  return eingangAntwort(r.grund === "unbekannt" ? 404 : 413, { ok: false, fehler: ABGEBROCHEN, feld: "datei" });
}

export async function DELETE(req: Request, { params }: Params): Promise<Response> {
  const { id, eingang } = await params;
  const zugang = await unterlagenZugang(req, id);
  if (zugang instanceof Response) return zugang;
  if (istEingangId(eingang)) await verwirfEingang(eingang, { geraetId: zugang.geraetId, sub: zugang.sub });
  return eingangAntwort(200, { ok: true });
}
