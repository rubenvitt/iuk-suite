/**
 * „ABMELDEN“ AUS DEM RAHMEN DES LAGERBUCHS (IDA-534) — POST `/technik/abmelden`. Räumt die Sitzung dieses Hosts und
 * führt über `/abmelden` des Lagerbuchs, das seine eigene räumt: für die Person am Fahrzeug ist es eine Sitzung.
 * Nur POST, damit kein vorgeladener Link abmeldet.
 */
import { NextResponse } from "next/server";
import { moduleUrl } from "@/core/shell/moduleUrl";
import { sitzungCookieAttribute, TECHNIK_COOKIE } from "../../_lib/technik/sitzung";
import { fremdeHerkunft, hostAbweisung } from "../../_lib/technik/zugriff";

export const dynamic = "force-dynamic";

export function POST(req: Request): Response {
  const ab = hostAbweisung(req);
  if (ab) return ab;
  // Die Seite trägt `no-referrer`: ihr Formular schickt `Origin: null`. Woher es kommt, sagt dann `Sec-Fetch-Site`;
  // das fehlt nur über http (lokal), und dort geht `null` durch.
  const von = req.headers.get("sec-fetch-site");
  if (von ? von !== "same-origin" : req.headers.get("origin") !== "null" && fremdeHerkunft(req)) return new Response("Forbidden", { status: 403 });
  const lagerbuch = moduleUrl("lagerbuch");
  const antw = new NextResponse(null, { status: 303, headers: { Location: lagerbuch ? `${lagerbuch}/abmelden` : "/melden" } });
  antw.cookies.set(TECHNIK_COOKIE, "", sitzungCookieAttribute(0));
  return antw;
}
