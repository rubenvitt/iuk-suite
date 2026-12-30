import { personMarkeAusAnfrage } from "@/app/_lib/person";

export const dynamic = "force-dynamic";

/**
 * Wer ist JETZT vor dem Gerät? `core/entwurf/wer.ts` fragt das, bevor eine liegende Sendung von selbst rausgeht
 * (IDA-509). Unter `/api/auth`, weil dieser Pfad auf jedem Modul-Host ohne Anmeldung durchgeht (`core/routing`);
 * das statische Segment gewinnt gegen `[...nextauth]`. Die Antwort trägt nur die Marke, keine Kennung.
 */
export async function GET() {
  return Response.json({ person: await personMarkeAusAnfrage() }, { headers: { "cache-control": "no-store" } });
}
