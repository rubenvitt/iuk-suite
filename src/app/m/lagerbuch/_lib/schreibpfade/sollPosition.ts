/**
 * EINE SOLL-POSITION VON DER EINHEIT NEHMEN — der eine Weg für den Soll-Editor
 * (`sollPositionEntfernen`) und den Zählzettel (`zaehlzettelSpeichern`, IDA-485).
 *
 * Vorlagen-Positionen bleiben als Grabsteine erhalten, damit der nächste Sync sie nicht wieder
 * anlegt. Manuelle Positionen werden hart gelöscht. Bleibt für den Artikel kein aktives Fach an
 * der Einheit, wird auch dessen gegenstandslose Verfall-Angabe entfernt.
 */
import { and, eq } from "drizzle-orm";
import { sollPositionen } from "../../_db/schema";
import type { Tx } from "./abbuchung";
import { loescheFachVerfallDerPosition } from "./fachVerfall";
import { loescheVerfallEintrag } from "./lagerortVerfall";

export function entferneSollPosition(tx: Tx, id: string): typeof sollPositionen.$inferSelect | undefined {
  const gefunden = tx.select().from(sollPositionen).where(eq(sollPositionen.id, id)).get();

  if (gefunden?.templatePositionId) {
    tx.update(sollPositionen).set({ entfernt: true }).where(eq(sollPositionen.id, id)).run();
  } else {
    tx.delete(sollPositionen).where(eq(sollPositionen.id, id)).run();
  }

  if (gefunden) {
    const restPositionen = tx
      .select({ id: sollPositionen.id, entfernt: sollPositionen.entfernt })
      .from(sollPositionen)
      .where(and(
        eq(sollPositionen.fahrzeugId, gefunden.fahrzeugId),
        eq(sollPositionen.artikelId, gefunden.artikelId),
      ))
      .all()
      .filter((position) => position.id !== id && !position.entfernt);

    if (restPositionen.length === 0) {
      loescheVerfallEintrag(tx, gefunden.fahrzeugId, gefunden.artikelId);
    } else if (gefunden.templatePositionId) {
      // IDA-412: der Grabstein trägt kein Fachdatum mehr (hart gelöscht nimmt es die Kaskade mit).
      loescheFachVerfallDerPosition(tx, gefunden.id);
    }
  }

  return gefunden;
}
