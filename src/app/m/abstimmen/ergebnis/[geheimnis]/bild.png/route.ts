import { getDb } from "../../../_db/client";
import { oeffentlichesErgebnis } from "../../../_lib/wahl/abfragen";
import { bildformatAus, zeichneErgebnisbild } from "../../../_lib/wahl/bild";
import { bildDateiname } from "../../../_lib/wahl/ergebnisAnzeige";

/**
 * Das Ergebnisbild hinter dem öffentlichen Ergebnislink — nur, solange der Schalter an und die Wahl
 * ausgezählt ist (`oeffentlichesErgebnis`); sonst 404. Kurz zwischengespeichert, damit ein ausgeschalteter
 * Link bald auch kein Bild mehr liefert.
 */
export async function GET(req: Request, { params }: { params: Promise<{ geheimnis: string }> }) {
  const { geheimnis } = await params;
  const db = getDb();
  const sicht = oeffentlichesErgebnis(db, geheimnis);
  if (!sicht) return new Response("Not found", { status: 404 });
  const format = bildformatAus(new URL(req.url).searchParams.get("format"));
  const bild = await zeichneErgebnisbild(sicht.wahl, sicht.ergebnis, format);
  return new Response(bild.body, {
    headers: {
      "content-type": "image/png",
      "content-disposition": `inline; filename="${bildDateiname(sicht.wahl.titel, format)}"`,
      "cache-control": "public, max-age=60",
    },
  });
}
