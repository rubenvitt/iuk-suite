/**
 * EINE DATEI AN EINE SEITE HÄNGEN — POST (`_lib/dateiEingang.ts`). Der Editor fügt danach den Markdown-Schnipsel ein.
 */
import { withAuditContext } from "@/core/audit/server";
import { getDb } from "../../../_db/client";
import { dateiAnnehmen } from "../../../_lib/dateiEingang";
import { auditAkteur } from "../../../_lib/rechte";
import { dateiSpeichern } from "../../../_lib/vorgaenge";
import type { PersonAkteur } from "../../../_lib/zugang";

export const dynamic = "force-dynamic";

/** Legt die Datei im Audit-Kontext der Person ab. */
function speichere(akteur: PersonAkteur, seiteId: string, datei: { name: string; bytes: Uint8Array }) {
  return withAuditContext({ actor: auditAkteur(akteur) }, () => dateiSpeichern(getDb(), akteur, seiteId, datei));
}

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params;
  return dateiAnnehmen(req, (akteur, datei) => speichere(akteur, id, datei));
}
