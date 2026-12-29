/**
 * „FAHRZEUG TECHNISCH PRÜFEN“ (IDA-490, Etappe 2) — GET `/helfer/fahrzeug/technik?fz=<Einheit>`. Prüft den Zugang
 * (Reichweite „check“, Karte an keine oder an diese Einheit gebunden, oder Anmeldung) und die Verknüpfung der
 * Einheit, holt bei der Fahrzeugverwaltung ein Übergangs-Token (zwei Minuten) und leitet mit 303 auf deren Host
 * weiter (`/technik/uebergang?u=…`). Die Adresse dort kommt aus `moduleUrl` — ein anderer Host, also absolut.
 * Ohne Voraussetzung geht es relativ zurück auf die Auswahlseite (die dann direkt in den Lagerbuch-Check führt).
 */
import { NextResponse } from "next/server";
import { auditDenied } from "@/core/audit/server";
import { moduleUrl } from "@/core/shell/moduleUrl";
import { technikUebergang, technikUebergangPfad } from "@/app/m/fahrzeuge/_lib/bereitstellung";
import { getDb } from "../../../_db/client";
import { lagerbuchHostOderNull } from "../../../_lib/host";
import { requireHelferSchreibend } from "../../../_lib/helferZugang";
import { zugangsAkteur } from "../../../_lib/zugangHerkunft";
import { darfTechnikCheck, hatTechnikCheck, technikEinheit, technikQuelle } from "../../../_lib/technikUebergang";

export const dynamic = "force-dynamic";

const antwort = (ziel: string) => new NextResponse(null, { status: 303, headers: { Location: ziel } });

export async function GET(req: Request): Promise<Response> {
  if (!lagerbuchHostOderNull(new Headers(req.headers))) return new Response("Not found", { status: 404 });
  const fz = new URL(req.url).searchParams.get("fz") ?? "";
  const zurueck = `/helfer/fahrzeug?${new URLSearchParams({ fz })}`;
  const db = getDb();
  const z = await requireHelferSchreibend(db);
  if (!z.ok) return antwort("/");
  const einheit = technikEinheit(db, fz);
  const basis = moduleUrl("fahrzeuge");
  if (!hatTechnikCheck(einheit) || !basis) return antwort(zurueck);
  if (!darfTechnikCheck(z.zugang, einheit.id)) {
    auditDenied("lagerbuch", zugangsAkteur(z.zugang), "bereich");
    return antwort(zurueck);
  }
  let token: string | null;
  try {
    token = await technikUebergang(einheit.stammId, technikQuelle(z.zugang));
  } catch {
    token = null;
  }
  if (!token) return antwort(zurueck);
  return antwort(`${basis}${technikUebergangPfad(token)}`);
}
