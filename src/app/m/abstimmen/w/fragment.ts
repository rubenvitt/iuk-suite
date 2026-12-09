/*
 * DER WAHLCODE IM FRAGMENT. Ein Link lautet `<basis>/w#<CODE>`: den Teil hinter `#` schickt der Browser an keinen
 * Server, also steht er in keinem Zugriffsprotokoll (Server, Reverse Proxy). Den Server erreicht der Code nur im
 * Rumpf einer Server Action (`stimmzettelOeffnen`, `stimmeAbgeben`), nie in Pfad oder Query.
 *
 * Kein `"use client"` (Falle 6): reine Funktionen, die Client-Inseln und Tests teilen.
 */

/** `location.hash` → der getippte Code (noch nicht kanonisch), oder `null` ohne Inhalt. */
export function codeAusFragment(hash: string): string | null {
  const roh = hash.startsWith("#") ? hash.slice(1) : hash;
  let code = roh;
  try {
    code = decodeURIComponent(roh);
  } catch {
    // Kaputte Prozentkodierung: dann eben roh — `leseWahlcode` lehnt es ab.
  }
  return code.trim() === "" ? null : code;
}

/**
 * Pfad eines alten Links (`…/w/<CODE>`) → dieselbe Stelle mit dem Code im Fragment (`…/w#<CODE>`). Relativ zum
 * eigenen Pfad, damit es auf dem Modulhost und unter `/m/abstimmen` auf einem fremden Suite-Host gilt.
 */
export function fragmentZiel(pfad: string): string {
  const ohneSchraegstrich = pfad.replace(/\/+$/, "");
  const schnitt = ohneSchraegstrich.lastIndexOf("/");
  return `${ohneSchraegstrich.slice(0, schnitt)}#${ohneSchraegstrich.slice(schnitt + 1)}`;
}
