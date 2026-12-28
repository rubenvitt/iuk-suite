/**
 * Ein Bild oder Anhang einer Seite des freigegebenen Bereichs (`/o/<token>/dateien/<id>`). Nur Dateien an Seiten
 * dieses Bereichs: `dateiLesen` mit dem Akteur der Freigabe. Falscher Link, fremde Datei, Papierkorb: dasselbe 404.
 * Zählt keinen Aufruf (eine Seite mit fünf Bildern ist ein Aufruf). Host, Notbremse und Token prüft
 * `freigabeAbruf` (`_lib/leseansicht.ts`).
 */
import { getDb } from "../../../../../_db/client";
import { dateiAntwort } from "../../../../../_lib/dateiAntwort";
import { freigabeAbruf } from "../../../../../_lib/leseansicht";
import { WikiFehler } from "../../../../../_lib/typen";
import { dateiLesen } from "../../../../../_lib/vorgaenge";

export const dynamic = "force-dynamic";

const NICHT_DA = () => new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });

export async function GET(_req: Request, { params }: { params: Promise<{ token: string; id: string }> }): Promise<Response> {
  const { token, id } = await params;
  const f = await freigabeAbruf(token);
  if (!f) return NICHT_DA();
  try {
    const { datei, ablage } = dateiLesen(getDb(), f.akteur, id);
    return (await dateiAntwort(datei, ablage)) ?? NICHT_DA();
  } catch (e) {
    if (e instanceof WikiFehler) return NICHT_DA();
    throw e;
  }
}
