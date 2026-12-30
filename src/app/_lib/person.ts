/**
 * DIE MARKE DER PERSON FÜR ENTWÜRFE AUF DEM GERÄT (IDA-509) — `core/entwurf/ablage.ts` legt sie in den
 * Speicherschlüssel. Konto vor Zugangskarte; ohne beides leer.
 *
 * ⚠️ KEIN ZUGRIFFSSCHUTZ. Der Inhalt der Karten-Cookies wird ungeprüft gelesen: die Marke entscheidet nur, welcher
 * Entwurf in diesem Browser erscheint. Über Rechte entscheiden weiter die Riegel der Module.
 *
 * Eine Karte ist ein Gegenstand, kein Mensch: wer nacheinander dieselbe Karte scannt, teilt sich die Marke. Der
 * Server kennt dort auch keinen Unterschied, gebucht wird auf die Karte.
 */
import { createHash } from "node:crypto";
import { cookies } from "next/headers";
import { decodeJwt } from "jose";
import { auth } from "@/core/auth";

/**
 * Die Cookies der Zugangskarten: Lagerbuch, Funkgeräte, Verpflegungslager, technischer Fahrzeugcheck. Alle
 * host-gebunden, je Host höchstens eines. Als Namen und nicht importiert, damit das Wurzel-Layout nicht die
 * Datenbankschicht von vier Modulen mitzieht; `person.test.ts` hält sie gegen die Module.
 */
export const KARTEN_COOKIES = ["helfer_session", "radio_ausleihe", "verpflegung_helfer", "fahrzeuge_technik"] as const;

/** Name des Sitzungscookies von Auth.js, mit und ohne `__Secure-` davor. */
const SITZUNG_COOKIE = "authjs.session-token";

const marke = (art: "k" | "h", kennung: string) =>
  `${art}-${createHash("sha256").update(`iuk-entwurf:${art}:${kennung}`).digest("hex").slice(0, 16)}`;

function karte(wert: string): string | null {
  try {
    const { tokenId, codeId } = decodeJwt(wert);
    const id = tokenId ?? codeId;
    return typeof id === "string" && id !== "" ? id : null;
  } catch {
    return null;
  }
}

export async function personMarkeAusAnfrage(): Promise<string> {
  const keks = await cookies();
  // Ohne Sitzungscookie (Auth.js, auch gestückelt `.0/.1`) kein `auth()`: es hielte das Wurzel-Layout jeder öffentlichen
  // Seite auf, und Next stückelte die Antwort dann je nach Zeitpunkt anders (`e2e/kommplan-teilen.spec.ts`, 404).
  if (keks.getAll().some((k) => k.name.includes(SITZUNG_COOKIE))) {
    const konto = (await auth())?.user?.id;
    if (konto) return marke("k", konto);
  }
  for (const name of KARTEN_COOKIES) {
    const wert = keks.get(name)?.value;
    const id = wert ? karte(wert) : null;
    if (id) return marke("h", `${name}:${id}`);
  }
  return "";
}
