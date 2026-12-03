/**
 * DER RIEGEL DER UNTERLAGEN-ROUTEN (IDA-300, IDA-438) — Host, Herkunft, Verwalterrecht und die Gruppe des Geräts aus
 * der Datenbank (IDOR), einmal für Beginnen, Stücke und Abschließen. Route Handler haben kein Layout.
 */
import { eq } from "drizzle-orm";
import { getDb } from "../_db/client";
import { geraet } from "../_db/schema";
import { idSchema } from "./eingabe";
import { hostAbweisung } from "./host";
import { antwort, fremdeHerkunft, KOPF } from "./koerper";
import { nutzerAus, requireAktion, verwaltetGruppe, type Rechte, type Viewer } from "./zugang";

export interface GeraetZugang { z: { viewer: Viewer; rechte: Rechte }; geraetId: string; sub: string }

/** Entweder die Antwort, mit der die Route sofort endet, oder wer an welchem Gerät hochlädt. */
export async function unterlagenZugang(req: Request, id: string): Promise<Response | GeraetZugang> {
  const ab = hostAbweisung(req);
  if (ab) return ab;
  if (fremdeHerkunft(req)) return new Response(null, { status: 403 });
  let z;
  try {
    z = await requireAktion("verwalter");
  } catch {
    return antwort(403, { ok: false, fehler: "Dafür fehlt dir die Berechtigung." });
  }
  if (!idSchema.safeParse(id).success) return new Response(null, { status: 404 });
  const gruppeId = getDb().select({ g: geraet.gruppeId }).from(geraet).where(eq(geraet.id, id)).get()?.g;
  if (!gruppeId) return antwort(404, { ok: false, fehler: "Dieses Gerät gibt es nicht mehr." });
  if (!verwaltetGruppe(z.rechte, gruppeId)) return antwort(403, { ok: false, fehler: "Dieses Gerät gehört zu einer Gruppe, die du nicht verwaltest." });
  return { z, geraetId: id, sub: nutzerAus(z.viewer) ?? "" };
}

/** Einen kleinen JSON-Körper lesen; `null` bei mehr als `max` Bytes oder kaputtem JSON. */
export async function jsonGelesen(req: Request, max = 16 * 1024): Promise<Record<string, unknown> | null> {
  const angegeben = Number(req.headers.get("content-length") ?? 0);
  if (angegeben > max) return null;
  try {
    const text = await req.text();
    if (text.length > max) return null;
    const wert: unknown = JSON.parse(text);
    return wert && typeof wert === "object" && !Array.isArray(wert) ? (wert as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Was die Eingangs-Routen antworten; die App liest es in `UnterlagenKarte`. */
export type EingangAntwort =
  | { ok: true; eingang?: string; bytes?: number }
  | { ok: false; fehler: string; feld?: string; erwartet?: number };

export function eingangAntwort(status: number, koerper: EingangAntwort): Response {
  return new Response(JSON.stringify(koerper), { status, headers: KOPF });
}
