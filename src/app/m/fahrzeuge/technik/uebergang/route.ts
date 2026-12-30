/**
 * DER ÜBERGANG AUS DEM LAGERBUCH (IDA-490, Etappe 2) — GET `/technik/uebergang?u=<Token>`. Das Lagerbuch stellt
 * das Token nach dem Fahrzeug-QR aus (`_lib/bereitstellung.ts#technikUebergang`, zwei Minuten gültig); hier wird
 * es gegen eine Sitzung im Cookie dieses Hosts getauscht, die an GENAU EIN Fahrzeug bindet (zwei Stunden).
 * `ziel=melden` führt auf „Mangel melden“ statt in den Check.
 *
 * Antwort 303 mit RELATIVEM `Location` in jedem Zweig, Cookie auf derselben Antwort — dieselbe Bauform wie
 * `lagerbuch/t/[code]/route.ts#antwort`: eine absolute Adresse aus `req.url` trüge nach dem Rewrite den inneren
 * Pfad, eine aus der Konfiguration geriete. Der Browser löst die relative gegen den Host auf, den er sah.
 */
import { NextResponse } from "next/server";
import { auditDenied, auditEvent } from "@/core/audit/server";
import { getDb } from "../../_db/client";
import { fahrzeugDa } from "../../_lib/technik/check";
import { pruefeUebergang, SITZUNG_SEKUNDEN, sitzungCookieAttribute, stelleSitzungAus, TECHNIK_COOKIE } from "../../_lib/technik/sitzung";
import { hostAbweisung } from "../../_lib/technik/zugriff";

export const dynamic = "force-dynamic";

export async function GET(req: Request): Promise<Response> {
  const ab = hostAbweisung(req);
  if (ab) return ab;
  const q = new URL(req.url).searchParams;
  const uebergang = await pruefeUebergang(q.get("u"));
  const ziel = q.get("ziel") === "melden" || uebergang?.umfang === "melden" ? "/melden" : "/technik";
  if (!uebergang || !fahrzeugDa(getDb(), uebergang.stammId)) {
    if (q.get("u")) auditDenied("fahrzeuge");
    return antwort(ziel);
  }
  const antw = antwort(ziel);
  antw.cookies.set(TECHNIK_COOKIE, await stelleSitzungAus(uebergang), sitzungCookieAttribute(SITZUNG_SEKUNDEN));
  auditEvent(
    { module: "fahrzeuge", action: "sign_in", objectType: "session", result: "success", origin: "server" },
    { kind: "access", id: `fahrzeuge:uebergang:${uebergang.stammId}`, name: "Übergang aus dem Lagerbuch" },
  );
  return antw;
}

/** 303 mit relativem Location — bewusst nicht `NextResponse.redirect`, das eine absolute Adresse verlangt. */
function antwort(pfad: string): NextResponse {
  return new NextResponse(null, { status: 303, headers: { Location: pfad } });
}
