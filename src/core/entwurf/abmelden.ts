import { signOut } from "next-auth/react";
import { loescheAlleEntwuerfe } from "./ablage";

/** Vorsatz des Feedback-Entwurfs im `sessionStorage` (`core/rueckmeldung/RueckmeldungFlyin.tsx`). */
export const RUECKMELDUNG_ENTWURF = "iuk-rueckmeldung-entwurf";

/**
 * DAS ABMELDEN DER SUITE — der eine Weg für Nutzermenü und Profilseite (IDA-509): Sitzung beenden, dann die
 * Entwürfe und liegenden Sendungen von diesem Host nehmen.
 *
 * Danach und nicht davor: scheitert das Abmelden (kein Netz), bleibt die Person angemeldet und behält ihre
 * Eingaben. `signOut` stößt den Seitenwechsel nur an, diese Zeile läuft noch vorher.
 *
 * ⚠️ NUR DIESER HOST. Der Speicher eines Modul-Hosts ist von einem anderen aus nicht erreichbar; dort greift die
 * Bindung an die Person (`ablage.ts`). Kein `Clear-Site-Data: "storage"`: das nähme auch, was keiner Person gehört
 * (QR-Verlauf, Tabellenspalten, Service Worker), und reichte ebenfalls nur für einen Host.
 */
export async function meldeAb(): Promise<void> {
  await signOut({ callbackUrl: "/api/auth/oidc-signout" });
  loescheAlleEntwuerfe();
  try {
    const s = globalThis.sessionStorage;
    for (const k of Object.keys(s)) if (k.startsWith(RUECKMELDUNG_ENTWURF)) s.removeItem(k);
  } catch {
    /* kein Speicher */
  }
}
