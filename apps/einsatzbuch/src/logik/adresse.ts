/**
 * Einsatzort mit Postleitzahl zuerst (IDA-480). Das Einsatzformat kennt keine eigene PLZ: Sie steht
 * vorn im Ort („29525 Uelzen“), wie bisher von Hand getippt. Das Formular trennt beides zum
 * Bearbeiten und setzt es wieder zusammen. Eine PLZ ohne Ortsnamen wird nicht gespeichert, damit
 * die vorbelegte PLZ allein nicht schon als Einsatzort zählt.
 */
import type { Adressen } from "../typen";

export const STANDARD_PLZ = "29525";
export const PLZ_MUSTER = /^\d{5}$/;

/** Teilt „29525 Uelzen“ in PLZ und Namen; ohne PLZ vorn ist alles Name. */
export function teileOrt(ort: string): { plz: string | null; name: string } {
  const m = /^(\d{5})(?: (.*))?$/s.exec(ort);
  return m ? { plz: m[1], name: m[2] ?? "" } : { plz: null, name: ort };
}

/** PLZ, mit der das Formular startet: die aus dem Ort, sonst bei leerem Ort die Vorgabe. */
export function startPlz(ort: string): string {
  return teileOrt(ort).plz ?? (ort.trim() ? "" : STANDARD_PLZ);
}

/** Setzt den Ort zusammen; eine halbe PLZ bleibt draußen, ein leerer Name ergibt einen leeren Ort. */
export function fuegeOrt(plz: string, name: string): string {
  if (!name.trim()) return "";
  return PLZ_MUSTER.test(plz) ? `${plz} ${name}` : name;
}

/** Nur Ziffern, höchstens fünf: So landet in der PLZ nichts, was sie später nicht mehr erkennt. */
export function plzEingabe(wert: string): string {
  return wert.replace(/\D/g, "").slice(0, 5);
}

/** Straßennamen für die Vorschläge, je Name einmal. */
export function strassenNamen(a: Adressen | null): string[] {
  return a ? [...new Set(a.strassen.map((s) => s.name))] : [];
}

/**
 * Der Ort zur getippten Straße („Bahnhofstraße 12“ → Uelzen): die längste Straße, mit der die
 * Eingabe beginnt, gefolgt von Ende, Leerzeichen oder Komma. `null`, wenn keine passt.
 */
export function ortZurStrasse(eingabe: string, a: Adressen | null): string | null {
  if (!a) return null;
  const text = eingabe.trim().toLocaleLowerCase("de");
  let treffer: { name: string; ort: string } | null = null;
  for (const s of a.strassen) {
    const name = s.name.toLocaleLowerCase("de");
    if (!text.startsWith(name)) continue;
    const danach = text.charAt(name.length);
    if (danach !== "" && danach !== " " && danach !== ",") continue;
    if (!treffer || s.name.length > treffer.name.length) treffer = s;
  }
  return treffer?.ort ?? null;
}
