/**
 * EINE DATEI AN EINE SEITE HÄNGEN — POST, `multipart/form-data` mit dem Feld `datei` (Bild oder PDF, höchstens
 * `DATEI_MAX_BYTES`). Der Editor fügt danach den Markdown-Schnipsel ein. Ein Route Handler statt einer Server Action,
 * weil eine Action nur 1 MB Körper annimmt. Er riegelt selbst (kein Layout): Host, Sitzung, Modulzugang; das
 * Schreibrecht am Bereich prüft `dateiSpeichern` aus der Datenbank.
 */
import { auth } from "@/core/auth";
import { withAuditContext } from "@/core/audit/server";
import { getDb } from "../../../_db/client";
import { DATEI_MAX_BYTES } from "../../../_lib/dateiGrenzen";
import { hostAbweisung } from "../../../_lib/host";
import { auditAkteur } from "../../../_lib/rechte";
import { httpStatus, WikiFehler, type DateiDTO } from "../../../_lib/typen";
import { dateiSpeichern } from "../../../_lib/vorgaenge";
import { wikiAktionFuer, type PersonAkteur } from "../../../_lib/zugang";

export const dynamic = "force-dynamic";

const antwort = (status: number, koerper: { ok: true; datei: DateiDTO } | { ok: false; fehler: string }) =>
  Response.json(koerper, { status, headers: { "cache-control": "no-store" } });

/** Legt die Datei im Audit-Kontext der Person ab. */
async function speichere(akteur: PersonAkteur, seiteId: string, name: string, bytes: Uint8Array): Promise<Response> {
  try {
    const datei = await withAuditContext({ actor: auditAkteur(akteur) }, () => dateiSpeichern(getDb(), akteur, seiteId, { name, bytes }));
    return antwort(200, { ok: true, datei });
  } catch (e) {
    if (e instanceof WikiFehler) return antwort(httpStatus(e.code), { ok: false, fehler: e.message });
    throw e;
  }
}

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const ab = hostAbweisung(req);
  if (ab) return ab;
  let akteur: PersonAkteur;
  try {
    akteur = wikiAktionFuer((await auth())?.user);
  } catch {
    return new Response(null, { status: 404 });
  }
  const laenge = Number(req.headers.get("content-length") ?? 0);
  if (laenge > DATEI_MAX_BYTES + 64 * 1024) return antwort(413, { ok: false, fehler: "Die Datei ist zu groß (höchstens 8 MB)." });
  const form = await req.formData().catch(() => null);
  const datei = form?.get("datei");
  if (!(datei instanceof File)) return antwort(422, { ok: false, fehler: "Keine Datei angekommen. Bitte noch einmal." });
  if (datei.size > DATEI_MAX_BYTES) return antwort(413, { ok: false, fehler: "Die Datei ist zu groß (höchstens 8 MB)." });
  const { id } = await params;
  return speichere(akteur, id, datei.name, new Uint8Array(await datei.arrayBuffer()));
}
