/**
 * Form und Prüfung eines Stimmzettels. Der Server sieht den Klartext erst beim Auszählen (Spec
 * „Wahlgeheimnis — technische Deckung"); dort und im Browser vor dem Verschlüsseln läuft diese Prüfung.
 * Kein `"use client"` (Falle 6).
 */
import type { WahlArt } from "./art";

export type Votum = "ja" | "nein" | "enthaltung";

/** Schlüssel sind Kandidaten-IDs. */
export type Stimmzettel =
  | { art: "einzeln"; je: Record<string, Votum> }
  | { art: "auswahl"; gewaehlt: string[] }
  | { art: "auswahl"; enthaltung: true };

export type WahlRahmen = { art: WahlArt; kandidatenIds: string[]; plaetze: number };

const VOTEN: readonly string[] = ["ja", "nein", "enthaltung"];

function istObjekt(x: unknown): x is Record<string, unknown> {
  return typeof x === "object" && x !== null && !Array.isArray(x);
}

/**
 * Fremde Eingabe → kanonischer Stimmzettel, oder `null`, wenn er für diese Wahl ungültig ist. Wirft nie.
 * `einzeln`: genau ein Votum je Kandidat; `auswahl`: 1..`plaetze` verschiedene bekannte IDs oder Enthaltung.
 * Überzählige Felder fallen weg.
 */
export function pruefeStimmzettel(z: unknown, wahl: WahlRahmen): Stimmzettel | null {
  if (!istObjekt(z) || z.art !== wahl.art) return null;
  const bekannt = new Set(wahl.kandidatenIds);

  if (wahl.art === "einzeln") {
    const je = z.je;
    if (!istObjekt(je)) return null;
    const schluessel = Object.keys(je);
    if (schluessel.length !== bekannt.size) return null;
    const ergebnis: Record<string, Votum> = {};
    for (const id of wahl.kandidatenIds) {
      if (!Object.hasOwn(je, id)) return null;
      const v = je[id];
      if (typeof v !== "string" || !VOTEN.includes(v)) return null;
      ergebnis[id] = v as Votum;
    }
    return { art: "einzeln", je: ergebnis };
  }

  if (Object.hasOwn(z, "enthaltung")) {
    if (z.enthaltung !== true || Object.hasOwn(z, "gewaehlt")) return null;
    return { art: "auswahl", enthaltung: true };
  }
  const g = z.gewaehlt;
  if (!Array.isArray(g) || g.length < 1 || g.length > wahl.plaetze) return null;
  if (!g.every((id): id is string => typeof id === "string" && bekannt.has(id))) return null;
  if (new Set(g).size !== g.length) return null;
  return { art: "auswahl", gewaehlt: [...g] };
}
