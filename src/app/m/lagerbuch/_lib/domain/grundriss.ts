import type { Seite } from "./laufweg";

/**
 * IDA-484 — DIE LAGEKARTE ALS FREI GESTALTETER GRUNDRISS (Ruben 27.12.2026, Entwurf A).
 *
 * Das Fahrzeug von oben, vorn ist rechts; oben liegt also die linke Seite, unten die rechte. Jedes
 * Fach ist ein Kasten auf einem Raster (`GRUNDRISS`), frei verschoben und in der Größe geändert. Die
 * Reihenfolge im Check (`schritt`) ist davon unabhängig.
 *
 * Ein Fach ohne gespeicherten Kasten bekommt die VORGABE aus Seite und Reihenfolge (`vorgabeKaesten`):
 * links oben von vorn nach hinten, rechts unten ebenso, Heck links, innen in der Mitte, tragbar unter
 * dem Fahrzeug. So sieht ein Plan, den noch niemand gezogen hat, aus wie vorher.
 *
 * Kein "use client", kein Import aus dem Schema: Server, Check-Insel und Editor lesen dieselben
 * Funktionen (vgl. Kopf von `laufweg.ts`).
 */
export const GRUNDRISS = { spalten: 30, zeilen: 16 } as const;

export const UMRISSE = ["lang", "kurz", "anhaenger", "ohne"] as const;
export type Umriss = (typeof UMRISSE)[number];
export const UMRISS_LABEL: Record<Umriss, string> = {
  lang: "Langes Fahrzeug",
  kurz: "Kurzes Fahrzeug",
  anhaenger: "Anhänger",
  ohne: "Ohne Umriss",
};

export function istUmriss(wert: unknown): wert is Umriss {
  return typeof wert === "string" && (UMRISSE as readonly string[]).includes(wert);
}

/** Ein Kasten in Rasterfeldern: links oben `x`/`y`, Größe `breite`/`hoehe` (mindestens 1). */
export type Kasten = { x: number; y: number; breite: number; hoehe: number };

/** Hält einen Kasten ganz auf dem Raster, ganzzahlig, mindestens ein Feld groß. */
export function kastenKlemmen(k: Kasten): Kasten {
  const ganz = (n: number) => (Number.isFinite(n) ? Math.round(n) : 0);
  const breite = Math.min(Math.max(1, ganz(k.breite)), GRUNDRISS.spalten);
  const hoehe = Math.min(Math.max(1, ganz(k.hoehe)), GRUNDRISS.zeilen);
  return {
    x: Math.min(Math.max(0, ganz(k.x)), GRUNDRISS.spalten - breite),
    y: Math.min(Math.max(0, ganz(k.y)), GRUNDRISS.zeilen - hoehe),
    breite,
    hoehe,
  };
}

/** Ein gespeicherter Kasten aus den vier Spalten, oder `null`, wenn er (ganz oder teilweise) fehlt. */
export function kastenAusSpalten(f: { x: number | null; y: number | null; breite: number | null; hoehe: number | null }): Kasten | null {
  if (f.x === null || f.y === null || f.breite === null || f.hoehe === null) return null;
  return kastenKlemmen({ x: f.x, y: f.y, breite: f.breite, hoehe: f.hoehe });
}

type Platz = { name: string; seite: Seite; reihenfolge: number };

/** Verteilt `n` Kästen gleich breit über `[von, bis)`; ab dem ersten von `vorn` (rechts) aus. */
function reihe(n: number, von: number, bis: number): { start: number; laenge: number }[] {
  const laenge = Math.max(1, Math.floor((bis - von) / Math.max(1, n)));
  return Array.from({ length: n }, (_, i) => ({ start: von + i * laenge, laenge }));
}

/**
 * Die Vorgabe je Fach (Schlüssel: Name) aus Seite und Reihenfolge, wie die Karte vor IDA-484 lag.
 * Gezählt wird je Seite in der gespeicherten Reihenfolge; „1. Fach“ links oder rechts ist das vorderste.
 */
export function vorgabeKaesten(faecher: readonly Platz[]): Map<string, Kasten> {
  const je = new Map<Seite, Platz[]>();
  for (const f of faecher) je.set(f.seite, [...(je.get(f.seite) ?? []), f]);
  for (const liste of je.values()) liste.sort((a, b) => a.reihenfolge - b.reihenfolge || a.name.localeCompare(b.name, "de", { numeric: true }));
  const out = new Map<string, Kasten>();
  const setze = (f: Platz, k: Kasten) => out.set(f.name, kastenKlemmen(k));

  for (const seite of ["links", "rechts"] as const) {
    const liste = je.get(seite) ?? [];
    const plaetze = reihe(liste.length, 3, 22);
    // Von vorn (rechts) nach hinten: das erste Fach bekommt den rechtesten Platz.
    liste.forEach((f, i) => {
      const p = plaetze[liste.length - 1 - i];
      setze(f, { x: p.start, y: seite === "links" ? 2 : 10, breite: p.laenge, hoehe: 2 });
    });
  }
  const heck = je.get("heck") ?? [];
  reihe(heck.length, 4, 10).forEach((p, i) => setze(heck[i], { x: 3, y: p.start, breite: 3, hoehe: p.laenge }));

  const innen = je.get("innen") ?? [];
  const spalten = Math.min(innen.length, 5);
  const zeilen = Math.ceil(innen.length / Math.max(1, spalten));
  const sp = reihe(spalten, 7, 22);
  const ze = reihe(zeilen, 4, 10);
  innen.forEach((f, i) => {
    const s = sp[i % spalten];
    const z = ze[Math.floor(i / spalten)];
    setze(f, { x: s.start, y: z.start, breite: s.laenge, hoehe: z.laenge });
  });

  const tragbar = je.get("tragbar") ?? [];
  const tb = Math.min(5, Math.max(1, Math.floor(GRUNDRISS.spalten / Math.max(1, tragbar.length))));
  tragbar.forEach((f, i) => setze(f, { x: i * tb, y: 13, breite: tb, hoehe: 2 }));
  return out;
}

/** Jedes Fach mit seinem Kasten: der gespeicherte, sonst die Vorgabe. */
export function mitKasten<T extends Platz & { kasten?: Kasten | null }>(faecher: readonly T[]): (T & { kasten: Kasten })[] {
  const vorgabe = vorgabeKaesten(faecher);
  return faecher.map((f) => ({ ...f, kasten: f.kasten ?? vorgabe.get(f.name)! }));
}

/**
 * „Als Rundgang ordnen“: die Fächer so, wie man ums Fahrzeug geht — oben (links) von vorn nach
 * hinten, das Heck, der Innenraum, unten (rechts) von hinten nach vorn, dann vorn. Was weit weg von
 * jedem Rand liegt, zählt als Innenraum. Ein Vorschlag für die Reihenfolge, keine Regel.
 */
export function rundgang<T extends { kasten: Kasten }>(faecher: readonly T[]): T[] {
  const teil = (k: Kasten): [number, number] => {
    const mx = k.x + k.breite / 2;
    const my = k.y + k.hoehe / 2;
    const abstand = [my / GRUNDRISS.zeilen, mx / GRUNDRISS.spalten, 1 - my / GRUNDRISS.zeilen, 1 - mx / GRUNDRISS.spalten];
    const min = Math.min(...abstand);
    if (min > 0.3) return [2, my * 100 + mx];
    return ([[0, -mx], [1, my], [3, mx], [4, my]] as [number, number][])[abstand.indexOf(min)];
  };
  return [...faecher].sort((a, b) => {
    const [ra, ka] = teil(a.kasten);
    const [rb, kb] = teil(b.kasten);
    return ra - rb || ka - kb;
  });
}
