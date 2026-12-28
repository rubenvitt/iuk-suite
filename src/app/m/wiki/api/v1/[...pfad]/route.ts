/**
 * DIE HTTP-API DES WIKIS: `https://<wiki-host>/api/v1/…` mit einem Schlüssel aus „Schnittstellen“
 * (`Authorization: Bearer wk_…`). Ohne Anmeldung erreichbar, weil das Modul `requiresAuth: false` trägt; den
 * Schlüssel prüft `apiAnfrage` (`_lib/api/anfrage.ts`), dort steht auch die Liste der Endpunkte. Die Layouts der
 * App gelten für Route Handler nicht — kein Anmelde-Riegel fängt `/api` ab. Erste Anweisung: der Host.
 */
import { auditDenied } from "@/core/audit/server";
import { clientIpAus } from "@/core/ratelimit";
import { getDb } from "../../../_db/client";
import { apiAnfrage, neueApiSchranken } from "../../../_lib/api/anfrage";
import { hostAbweisung } from "../../../_lib/host";
import { auditAkteur } from "../../../_lib/rechte";

export const dynamic = "force-dynamic";

const SCHRANKEN = neueApiSchranken();

async function bearbeite(req: Request, { params }: { params: Promise<{ pfad: string[] }> }): Promise<Response> {
  const ab = hostAbweisung(req);
  if (ab) return ab;
  return apiAnfrage(req, (await params).pfad, {
    db: getDb(), schranken: SCHRANKEN, absender: clientIpAus(new Headers(req.headers)),
    abgelehnt: (akteur) => auditDenied("wiki", auditAkteur(akteur)),
  });
}

export const GET = bearbeite;
export const POST = bearbeite;
export const PUT = bearbeite;
export const DELETE = bearbeite;
