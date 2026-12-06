/**
 * DER WARTUNGSHINWEIS DER SUITE — eine Leiste in jedem Modul, die eine geplante Auszeit ankündigt.
 *
 * Die Portal-Verwaltung schaltet ihn ein und aus und pflegt den Text (`portal/_lib/einstellungen.ts`,
 * Schlüssel `wartungshinweis`). Kein Datum im Datenmodell: der Zeitpunkt einer Wartung steht oft erst
 * kurz vorher fest, und dann ändert man den Text („heute ab 18 Uhr").
 *
 * KEIN "use client" und keine Server-Abhängigkeit (Falle 6): Root-Layout, Verwaltung und Boot lesen
 * diese Datei. Gehalten wird der Zustand wie die Zone in `core/zeit` in einem prozessweiten Speicher
 * auf `globalThis` — der Boot lädt ihn (`instrumentation.ts`), die Speicher-Action setzt ihn nach.
 */

export const STANDARD_WARTUNGSTEXT =
  "Demnächst Wartungsarbeiten: Einsatzbereit ist dann für einige Stunden nicht erreichbar.";

/** Längere Texte passen auf dem Telefon nicht mehr in die Leiste. */
export const WARTUNGSTEXT_MAX = 200;

export type Wartungshinweis = { an: boolean; text: string };

const AUS: Wartungshinweis = { an: false, text: STANDARD_WARTUNGSTEXT };

const SPEICHER = Symbol.for("iuk-suite.wartungshinweis");

function speicher(): { hinweis: Wartungshinweis } {
  const g = globalThis as { [SPEICHER]?: { hinweis: Wartungshinweis } };
  return (g[SPEICHER] ??= { hinweis: AUS });
}

/** Bereinigt Eingabe und gespeicherten Wert gleich: Leerraum zusammengezogen, gekürzt, leer → Standard. */
export function bereinigeWartungshinweis(eingabe: { an?: unknown; text?: unknown } | null | undefined): Wartungshinweis {
  const roh = typeof eingabe?.text === "string" ? eingabe.text.replace(/\s+/g, " ").trim() : "";
  return { an: eingabe?.an === true, text: roh.slice(0, WARTUNGSTEXT_MAX) || STANDARD_WARTUNGSTEXT };
}

/** Der gespeicherte JSON-Wert; ein kaputter Wert gilt als „aus", damit kein Boot daran scheitert. */
export function parseWartungshinweis(wert: string | null | undefined): Wartungshinweis {
  if (!wert) return AUS;
  try {
    return bereinigeWartungshinweis(JSON.parse(wert));
  } catch {
    return AUS;
  }
}

export function setzeAktivenWartungshinweis(hinweis: Wartungshinweis): void {
  speicher().hinweis = bereinigeWartungshinweis(hinweis);
}

/** Der gepflegte Stand, auch wenn er aus ist (für die Verwaltung). */
export function aktuellerWartungshinweis(): Wartungshinweis {
  return speicher().hinweis;
}

/** Der Text, den die Leiste gerade zeigen soll, oder `null`. */
export function wartungshinweisText(): string | null {
  const { an, text } = speicher().hinweis;
  return an ? text : null;
}

/**
 * Kurzer Fingerabdruck des Textes. Wer die Leiste schließt, schließt GENAU diesen Text: ändert die
 * Verwaltung ihn (Zeitpunkt steht fest), erscheint sie wieder.
 */
export function wartungshinweisKennung(text: string): string {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}
