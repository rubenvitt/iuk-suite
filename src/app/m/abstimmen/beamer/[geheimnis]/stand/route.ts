import { getDb } from "../../../_db/client";
import { wahlPerBeamer } from "../../../_lib/wahl/abfragen";
import { beamerStand } from "../../../_lib/wahl/beamer";

/**
 * Der Stand für den Beamer, alle 3 s abgefragt (`Beamer.tsx`). Öffentlich: das Geheimnis im Pfad ist der
 * Zugang (Vorbild `feedback/beamer/[secret]`). Bis „Ausgezählt“ nur Zustand und Beteiligung — der Schlüssel
 * `ergebnis` fehlt dann ganz, nicht bloß sein Wert (`stand/route.test.ts`). Falsches Geheimnis → 404.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ geheimnis: string }> }) {
  const { geheimnis } = await params;
  const ansicht = wahlPerBeamer(getDb(), geheimnis);
  if (!ansicht) return Response.json({ fehler: "unbekannt" }, { status: 404, headers: { "cache-control": "no-store" } });
  return Response.json(beamerStand(ansicht), { headers: { "cache-control": "no-store" } });
}
