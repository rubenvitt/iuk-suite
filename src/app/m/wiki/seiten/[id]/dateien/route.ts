/**
 * EINE DATEI AN EINE SEITE HÄNGEN — POST (`_lib/dateiEingang.ts`). Der Editor fügt danach den Markdown-Schnipsel ein.
 */
import { getDb } from "../../../_db/client";
import { dateiAnnehmen } from "../../../_lib/dateiEingang";
import { dateiSpeichern } from "../../../_lib/vorgaenge";

export const dynamic = "force-dynamic";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params;
  return dateiAnnehmen(req, (akteur, datei) => dateiSpeichern(getDb(), akteur, id, datei));
}
