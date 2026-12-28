/**
 * Hilfen am Seitenbaum für die Oberfläche — rein, ohne Node und ohne `"use client"` (Falle 6), damit Server
 * Components und Client-Inseln dieselben lesen.
 */
import type { SeitenKnoten } from "./typen";

/** Alle Seiten eines Baums in Lesereihenfolge, mit Tiefe (für Auswahllisten). */
export function flach(baum: readonly SeitenKnoten[], tiefe = 0): { knoten: SeitenKnoten; tiefe: number }[] {
  return baum.flatMap((k) => [{ knoten: k, tiefe }, ...flach(k.kinder, tiefe + 1)]);
}

/** Die Kennungen einer Seite und aller Seiten darunter. */
export function mitNachkommen(baum: readonly SeitenKnoten[], id: string): Set<string> {
  const k = flach(baum).find((e) => e.knoten.id === id)?.knoten;
  return new Set(k ? flach([k]).map((e) => e.knoten.id) : [id]);
}

/** Die erste Seite eines Baums (oben links), oder `null`. */
export function ersteSeite(baum: readonly SeitenKnoten[]): SeitenKnoten | null {
  return baum[0] ?? null;
}

/** Ist dieser Knoten die Seite oder liegt die Seite darunter? (Aufgeklappte Äste der Seitenleiste.) */
export function enthaelt(k: SeitenKnoten, id: string | null): boolean {
  if (!id) return false;
  return k.id === id || k.kinder.some((c) => enthaelt(c, id));
}

/** `/b/<bereich>/<seite>` aus dem Pfad, auf dem Wiki-Host wie unter `/m/wiki` (Apex). */
export function slugsAusPfad(pfad: string): { bereich: string | null; seite: string | null } {
  const innen = pfad.replace(/^\/m\/wiki(?=\/|$)/, "");
  const m = /^\/b\/([^/]+)(?:\/([^/]+))?/.exec(innen);
  const dekodiert = (t: string | undefined) => {
    if (!t) return null;
    try {
      return decodeURIComponent(t);
    } catch {
      return t;
    }
  };
  return { bereich: dekodiert(m?.[1]), seite: dekodiert(m?.[2]) };
}
