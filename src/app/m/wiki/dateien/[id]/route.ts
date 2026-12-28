/**
 * EINE DATEI AN EINER SEITE (Bild, PDF) für die App — so steht sie im Markdown (`/dateien/<id>`, `_lib/pfade.ts`).
 * Ein Route Handler hat kein Layout: Host, Sitzung und Modulzugang prüft er selbst; ob die Person die Seite lesen darf,
 * prüft `dateiLesen` aus der Datenbank. Alles andere ist 404, ohne Auskunft, ob es die Datei gibt.
 */
import { readFile } from "node:fs/promises";
import { auth } from "@/core/auth";
import { getDb } from "../../_db/client";
import { hostAbweisung } from "../../_lib/host";
import { WikiFehler } from "../../_lib/typen";
import { dateiLesen } from "../../_lib/vorgaenge";
import { wikiAktionFuer } from "../../_lib/zugang";

export const dynamic = "force-dynamic";

const NICHTS = () => new Response(null, { status: 404 });

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const ab = hostAbweisung(req);
  if (ab) return ab;
  let akteur;
  try {
    akteur = wikiAktionFuer((await auth())?.user);
  } catch {
    return NICHTS();
  }
  const { id } = await params;
  try {
    const { datei, ablage } = dateiLesen(getDb(), akteur, id);
    const bytes = await readFile(ablage).catch(() => null);
    if (!bytes) return NICHTS();
    const kopf: Record<string, string> = {
      "content-type": datei.mime,
      "cache-control": "private, max-age=3600",
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; sandbox",
    };
    if (datei.art === "anhang") kopf["content-disposition"] = `attachment; filename*=UTF-8''${encodeURIComponent(datei.name)}`;
    return new Response(new Uint8Array(bytes), { headers: kopf });
  } catch (e) {
    if (e instanceof WikiFehler) return NICHTS();
    throw e;
  }
}
