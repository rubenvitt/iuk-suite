/**
 * EIN FOTO EINER MELDUNG ODER ERGÄNZUNG (IDA-490) — GET `/technik/foto?m=<meldungId>&n=<0..2>` bzw. `?e=<ergänzungId>&n=…`.
 * Angemeldet mit Zugang zum Modul: jedes Foto (Verwaltung, Meldungsdetail). Die Sitzung aus dem Übergang: nur
 * Fotos offener Meldungen IHRES Fahrzeugs („Bekannte Mängel“ im Check), keine Ergänzungen. Die Zugehörigkeit
 * kommt aus der Datenbank, der Pfad nur aus einer geprüften Kennung (`fotos.ts`).
 */
import { getDb } from "../../_db/client";
import { fotoAnzahl, meldungFuerSitzung } from "../../_lib/technik/check";
import { istFotoId, leseFoto, MAX_FOTOS } from "../../_lib/technik/fotos";
import { cookieAus, hostAbweisung, technikZugriff } from "../../_lib/technik/zugriff";

export const dynamic = "force-dynamic";

const nichtDa = () => new Response("Not found", { status: 404, headers: { "cache-control": "no-store" } });

export async function GET(req: Request): Promise<Response> {
  const ab = hostAbweisung(req);
  if (ab) return ab;
  const zugriff = await technikZugriff(cookieAus(req));
  if (!zugriff) return nichtDa();
  const q = new URL(req.url).searchParams;
  const m = q.get("m");
  const e = q.get("e");
  const n = Number(q.get("n") ?? "0");
  if (!Number.isInteger(n) || n < 0 || n >= MAX_FOTOS) return nichtDa();
  const art = m ? "meldungen" : e ? "ergaenzungen" : null;
  const id = m ?? e;
  if (!art || !id || !istFotoId(id) || (m && e)) return nichtDa();
  const db = getDb();
  let anzahl: number | null;
  if (zugriff.art === "konto") anzahl = fotoAnzahl(db, art, id);
  else anzahl = art === "meldungen" ? meldungFuerSitzung(db, id, zugriff.sitzung.stammId)?.fotos ?? null : null;
  if (anzahl === null || n >= anzahl) return nichtDa();
  const bild = await leseFoto(art, id, n);
  if (!bild) return nichtDa();
  return new Response(new Uint8Array(bild), {
    status: 200,
    headers: { "content-type": "image/jpeg", "cache-control": "private, no-store", "x-content-type-options": "nosniff" },
  });
}
