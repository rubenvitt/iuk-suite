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
 * dem Fahrzeug.
 *
 * Kein "use client", kein Import aus dem Schema: Server, Check-Insel und Editor lesen dieselben
 * Funktionen (vgl. Kopf von `laufweg.ts`).
 */
export const GRUNDRISS = { spalten: 30, zeilen: 16 } as const;

export const FAHRZEUG_UMRISSE = ["lang", "kurz", "anhaenger", "abrollbehaelter"] as const;
export type FahrzeugUmriss = (typeof FAHRZEUG_UMRISSE)[number];
/** IDA-540: die Zeichnungen einer Tasche, im Fahrzeug (`taschen.ts`) oder als eigene Einheit. */
export const TASCHEN_UMRISSE = ["rucksack", "rucksack-offen", "tasche", "tragetasche", "koffer"] as const;
export type TaschenUmriss = (typeof TASCHEN_UMRISSE)[number];
export const UMRISSE = [...FAHRZEUG_UMRISSE, ...TASCHEN_UMRISSE, "ohne"] as const;
export type FesterUmriss = (typeof UMRISSE)[number];
/** IDA-545: selbst gezeichnet, aus Rechtecken: `eigen:x,y,breite,hoehe;…` in Rasterfeldern. */
export type EigenerUmriss = `eigen:${string}`;
export type Umriss = FesterUmriss | EigenerUmriss;
export const UMRISS_LABEL: Record<FesterUmriss, string> = {
  lang: "Langes Fahrzeug",
  kurz: "Kurzes Fahrzeug",
  anhaenger: "Anhänger",
  abrollbehaelter: "Abrollbehälter",
  rucksack: "Rucksack",
  "rucksack-offen": "Rucksack offen",
  tasche: "Tasche",
  tragetasche: "Tragetasche",
  koffer: "Koffer",
  ohne: "Ohne Umriss",
};

/** Die Fläche jeder Zeichnung in Einheiten (`UmrissZeichnung`, `_ui/Lagekarte.tsx`). */
export const FLAECHE: Record<Exclude<FesterUmriss, "ohne">, { x: number; y: number; breite: number; hoehe: number }> = {
  lang: { x: 25, y: 15, breite: 265, hoehe: 110 },
  kurz: { x: 55, y: 25, breite: 229, hoehe: 90 },
  anhaenger: { x: 35, y: 25, breite: 248, hoehe: 90 },
  abrollbehaelter: { x: 25, y: 15, breite: 210, hoehe: 110 },
  rucksack: { x: 24, y: 4, breite: 252, hoehe: 114 },
  "rucksack-offen": { x: 5, y: 4, breite: 290, hoehe: 120 },
  tasche: { x: 30, y: 6, breite: 256, hoehe: 112 },
  tragetasche: { x: 40, y: 4, breite: 220, hoehe: 120 },
  koffer: { x: 30, y: 4, breite: 240, hoehe: 114 },
};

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

export const HOECHSTENS_TEILE = 12;
export const istEigen = (u: Umriss): u is EigenerUmriss => u.startsWith("eigen:");
export const eigenerUmriss = (teile: readonly Kasten[]): EigenerUmriss =>
  `eigen:${teile.map(kastenKlemmen).map((k) => [k.x, k.y, k.breite, k.hoehe].join(",")).join(";")}`;

/** Die Rechtecke eines eigenen Umrisses; aus einem unlesbaren wird eine leere Liste. */
export function teileVon(umriss: EigenerUmriss): Kasten[] {
  const teile = umriss.slice("eigen:".length).split(";").map((t) => t.split(",").map(Number));
  if (teile.length > HOECHSTENS_TEILE || teile.some((t) => t.length !== 4 || !t.every(Number.isInteger))) return [];
  return teile.map(([x, y, breite, hoehe]) => kastenKlemmen({ x: x!, y: y!, breite: breite!, hoehe: hoehe! }));
}

/** Nur die eine Schreibweise, die `eigenerUmriss` erzeugt. */
export const istGueltigerEigener = (wert: unknown): wert is EigenerUmriss => {
  if (typeof wert !== "string" || !wert.startsWith("eigen:")) return false;
  const teile = teileVon(wert as EigenerUmriss);
  return teile.length > 0 && eigenerUmriss(teile) === wert;
};

export const umrissLabel = (u: Umriss): string => (istEigen(u) ? "Eigener Umriss" : UMRISS_LABEL[u]);
/** Der Buchstabe einer Tasche in der Fachliste. */
export const taschenBuchstabe = (u: Umriss): string => (istEigen(u) ? "T" : UMRISS_LABEL[u].slice(0, 1));

/** Ein Teil in Einheiten: ein halbes Feld größer als sein Kasten, damit Fächer darin Luft haben. */
export function teilRechteck(k: Kasten): { x: number; y: number; breite: number; hoehe: number } {
  const [x, y] = [Math.max(1, k.x * 10 - 5), Math.max(1, k.y * 10 - 5)];
  return {
    x, y,
    breite: Math.min(GRUNDRISS.spalten * 10 - 1, (k.x + k.breite) * 10 + 5) - x,
    hoehe: Math.min(GRUNDRISS.zeilen * 10 - 1, (k.y + k.hoehe) * 10 + 5) - y,
  };
}

/** Die Fläche der Zeichnung, `null` ohne Zeichnung. */
export function flaecheVon(umriss: Umriss): { x: number; y: number; breite: number; hoehe: number } | null {
  if (!istEigen(umriss)) return umriss === "ohne" ? null : FLAECHE[umriss];
  const teile = teileVon(umriss).map(teilRechteck);
  if (teile.length === 0) return null;
  const [x, y] = [Math.min(...teile.map((t) => t.x)), Math.min(...teile.map((t) => t.y))];
  return { x, y, breite: Math.max(...teile.map((t) => t.x + t.breite)) - x, hoehe: Math.max(...teile.map((t) => t.y + t.hoehe)) - y };
}

const kasten = (x: number, y: number, breite: number, hoehe: number): Kasten => ({ x, y, breite, hoehe });
/** Womit das Zeichnen anfängt: der bisherige Umriss, aus Rechtecken nachgebaut. */
const NACHGEBAUT: Record<FesterUmriss, Kasten[]> = {
  lang: [kasten(3, 2, 19, 10), kasten(23, 4, 6, 6)],
  kurz: [kasten(6, 3, 15, 8), kasten(22, 4, 6, 6)],
  anhaenger: [kasten(4, 3, 18, 8), kasten(23, 6, 5, 2)],
  abrollbehaelter: [kasten(3, 2, 19, 10)],
  rucksack: [kasten(8, 2, 14, 9), kasten(3, 6, 4, 5), kasten(23, 6, 4, 5)],
  "rucksack-offen": [kasten(6, 2, 8, 10), kasten(15, 2, 9, 10), kasten(1, 4, 4, 7), kasten(25, 4, 4, 7)],
  tasche: [kasten(4, 5, 15, 6), kasten(20, 5, 8, 6)],
  tragetasche: [kasten(5, 3, 20, 9)],
  koffer: [kasten(4, 2, 22, 10)],
  ohne: [kasten(3, 2, 19, 10)],
};
export function teileZumZeichnen(umriss: Umriss): Kasten[] {
  const teile = istEigen(umriss) ? teileVon(umriss) : NACHGEBAUT[umriss];
  return teile.length > 0 ? teile : NACHGEBAUT.ohne;
}

type Platz = { name: string; seite: Seite; reihenfolge: number };

/** Verteilt `n` Plätze lückenlos über `[von, bis)`, der erste bei `von`; mindestens ein Feld lang. */
function reihe(n: number, von: number, bis: number): { start: number; laenge: number }[] {
  const weite = bis - von;
  if (n > weite) return Array.from({ length: n }, (_, i) => ({ start: von + i, laenge: 1 }));
  const kante = (i: number) => von + Math.round((i * weite) / n);
  return Array.from({ length: n }, (_, i) => ({ start: kante(i), laenge: kante(i + 1) - kante(i) }));
}

/**
 * Die Vorgabe je Fach (Schlüssel: Name) aus Seite und Reihenfolge. Gezählt wird je Seite in der
 * gespeicherten Reihenfolge; „1. Fach“ links oder rechts ist das vorderste. Was eine Seite nicht
 * braucht, bekommt der Innenraum (IDA-529): ohne Heck reicht er bis hinten, ohne linke Fächer bis
 * zur Wand.
 */
export function vorgabeKaesten(faecher: readonly Platz[]): Map<string, Kasten> {
  const je = new Map<Seite, Platz[]>();
  for (const f of faecher) je.set(f.seite, [...(je.get(f.seite) ?? []), f]);
  for (const liste of je.values()) liste.sort((a, b) => a.reihenfolge - b.reihenfolge || a.name.localeCompare(b.name, "de", { numeric: true }));
  const out = new Map<string, Kasten>();
  const setze = (f: Platz, k: Kasten) => out.set(f.name, kastenKlemmen(k));
  const links = je.get("links") ?? [];
  const rechts = je.get("rechts") ?? [];
  const heck = je.get("heck") ?? [];
  const innen = je.get("innen") ?? [];
  const tragbar = je.get("tragbar") ?? [];

  const hinten = heck.length > 0 ? 6 : 3;
  for (const [liste, y] of [[links, 2], [rechts, 9]] as const) {
    // Von vorn (rechts) nach hinten: das erste Fach bekommt den rechtesten Platz.
    const plaetze = reihe(liste.length, hinten, 22);
    liste.forEach((f, i) => {
      const p = plaetze[liste.length - 1 - i];
      setze(f, { x: p.start, y, breite: p.laenge, hoehe: 3 });
    });
  }
  reihe(heck.length, 2, 12).forEach((p, i) => setze(heck[i], { x: 3, y: p.start, breite: 3, hoehe: p.laenge }));

  const oben = links.length > 0 ? 5 : 2;
  const unten = rechts.length > 0 ? 9 : 12;
  const zeilen = Math.min(Math.ceil(innen.length / 5), Math.floor((unten - oben) / 3));
  const spalten = Math.ceil(innen.length / Math.max(1, zeilen));
  const ze = reihe(zeilen, oben, unten);
  innen.forEach((f, i) => {
    const zeile = Math.floor(i / spalten);
    // Auch die letzte, kürzere Zeile füllt die Breite.
    const s = reihe(Math.min(spalten, innen.length - zeile * spalten), hinten, 22)[i % spalten];
    setze(f, { x: s.start, y: ze[zeile].start, breite: s.laenge, hoehe: ze[zeile].laenge });
  });

  // Unter dem Fahrzeug: bis sechs nebeneinander, mehr in zwei oder drei flachen Reihen.
  const reihen = Math.min(3, Math.ceil(tragbar.length / 6));
  const jeReihe = Math.ceil(tragbar.length / Math.max(1, reihen));
  const tb = Math.min(5, Math.max(1, Math.floor(GRUNDRISS.spalten / Math.max(1, jeReihe))));
  tragbar.forEach((f, i) => setze(f, {
    x: (i % jeReihe) * tb, y: 13 + Math.floor(i / jeReihe), breite: tb, hoehe: reihen > 1 ? 1 : 2,
  }));
  return out;
}

/** Jedes Fach mit seinem Kasten: der gespeicherte, sonst die Vorgabe. */
export function mitKasten<T extends Platz & { kasten?: Kasten | null }>(faecher: readonly T[]): (T & { kasten: Kasten })[] {
  const vorgabe = vorgabeKaesten(faecher);
  return faecher.map((f) => ({ ...f, kasten: f.kasten ?? vorgabe.get(f.name)! }));
}

const ueberlappt = (a: Kasten, b: Kasten): boolean =>
  a.x < b.x + b.breite && a.x + a.breite > b.x && a.y < b.y + b.hoehe && a.y + a.hoehe > b.y;

/** Der erste freie Platz für ein weiteres Fach: erst die `wunsch`-Plätze, dann Reihe für Reihe auf dem Umriss. */
export function freierPlatz(belegt: readonly Kasten[], wunsch: readonly Kasten[] = []): Kasten {
  const frei = (k: Kasten) => !belegt.some((b) => ueberlappt(k, b));
  const gewuenscht = wunsch.find(frei);
  if (gewuenscht) return gewuenscht;
  const [breite, hoehe] = [4, 3];
  for (const [x0, x1, y0, y1] of [[3, 22, 2, 12], [0, GRUNDRISS.spalten, 0, GRUNDRISS.zeilen]] as const) {
    for (let y = y0; y + hoehe <= y1; y++) for (let x = x0; x + breite <= x1; x++) {
      if (frei({ x, y, breite, hoehe })) return { x, y, breite, hoehe };
    }
  }
  return { x: 11, y: 6, breite, hoehe };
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
