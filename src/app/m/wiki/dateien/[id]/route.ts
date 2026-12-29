/**
 * EINE DATEI AN EINER SEITE (Bild, PDF) für die App — so steht sie im Markdown (`/dateien/<id>`, `_lib/pfade.ts`).
 * Ein Route Handler hat kein Layout: Host, Sitzung und Modulzugang prüft er selbst; ob die Person die Seite lesen darf,
 * prüft `dateiLesen` aus der Datenbank. Alles andere ist 404, ohne Auskunft, ob es die Datei gibt.
 *
 * PUT ersetzt den Inhalt durch eine neue Version (`dateiErsetzen`), die Adresse bleibt. Deshalb fragt der Browser vor
 * jeder Anzeige nach (`no-cache` mit `ETag`), statt eine alte Version aus dem Zwischenspeicher zu zeigen.
 */
import { readFile } from "node:fs/promises";
import { withAuditContext } from "@/core/audit/server";
import { auth } from "@/core/auth";
import { getDb } from "../../_db/client";
import { dateiAnnehmen } from "../../_lib/dateiEingang";
import { hostAbweisung } from "../../_lib/host";
import { auditAkteur } from "../../_lib/rechte";
import { WikiFehler } from "../../_lib/typen";
import { dateiErsetzen, dateiLesen } from "../../_lib/vorgaenge";
import { wikiAktionFuer, type PersonAkteur } from "../../_lib/zugang";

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
    const etag = `"${datei.angelegtAm}-${datei.groesse}"`;
    const frisch = { "cache-control": "private, no-cache", etag };
    if (req.headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers: frisch });
    const bytes = await readFile(ablage).catch(() => null);
    if (!bytes) return NICHTS();
    const kopf: Record<string, string> = {
      "content-type": datei.mime,
      ...frisch,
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

/** Ersetzt den Inhalt im Audit-Kontext der Person. */
function ersetze(akteur: PersonAkteur, dateiId: string, datei: { name: string; bytes: Uint8Array }) {
  return withAuditContext({ actor: auditAkteur(akteur) }, () => dateiErsetzen(getDb(), akteur, dateiId, datei));
}

export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params;
  return dateiAnnehmen(req, (akteur, datei) => ersetze(akteur, id, datei));
}
