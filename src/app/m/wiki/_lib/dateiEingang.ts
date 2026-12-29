/**
 * EINE DATEI AUS DER APP ANNEHMEN — gemeinsam für „an eine Seite hängen“ (`seiten/[id]/dateien`) und „durch eine neue
 * Version ersetzen“ (`dateien/[id]`): `multipart/form-data` mit dem Feld `datei`, höchstens `DATEI_MAX_BYTES`. Ein Route
 * Handler statt einer Server Action, weil eine Action nur 1 MB Körper annimmt. Er riegelt selbst (kein Layout): Host,
 * Sitzung, Modulzugang; das Schreibrecht am Bereich prüft der Vorgang aus der Datenbank. Nur serverseitig.
 */
import { auth } from "@/core/auth";
import { withAuditContext } from "@/core/audit/server";
import { DATEI_MAX_BYTES } from "./dateiGrenzen";
import { hostAbweisung } from "./host";
import { auditAkteur } from "./rechte";
import { httpStatus, WikiFehler, type DateiDTO } from "./typen";
import { wikiAktionFuer, type PersonAkteur } from "./zugang";

const antwort = (status: number, koerper: { ok: true; datei: DateiDTO } | { ok: false; fehler: string }) =>
  Response.json(koerper, { status, headers: { "cache-control": "no-store" } });

export async function dateiAnnehmen(
  req: Request,
  vorgang: (akteur: PersonAkteur, datei: { name: string; bytes: Uint8Array }) => Promise<DateiDTO>,
): Promise<Response> {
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
  const bytes = new Uint8Array(await datei.arrayBuffer());
  try {
    const fertig = await withAuditContext({ actor: auditAkteur(akteur) }, () => vorgang(akteur, { name: datei.name, bytes }));
    return antwort(200, { ok: true, datei: fertig });
  } catch (e) {
    if (e instanceof WikiFehler) return antwort(httpStatus(e.code), { ok: false, fehler: e.message });
    throw e;
  }
}
