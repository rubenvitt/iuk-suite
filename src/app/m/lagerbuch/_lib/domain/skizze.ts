import { FLAECHE, GRUNDRISS, mitKasten, type Kasten, type Umriss } from "./grundriss";
import type { FachLage } from "./laufweg";

/**
 * IDA-529 — DIE SKIZZE IM CHECK: welches Fach in der Zeichnung steht und welches dort bedient.
 *
 * Am Telefon ist ein Rasterfeld rund 11 px breit. Ein Kasten bedient nur, wenn seine Beschriftung
 * lesbar hineinpasst und er groß genug ist. Alle anderen Fächer öffnet die Fachliste direkt unter der
 * Skizze; eigene Tasten dafür schoben das erste Fach um vier Zeilen nach unten. Was neben dem
 * Fahrzeug liegt (Rucksack, Koffer), steht nur in der Liste: an der Zeichnung wäre nichts zu finden.
 *
 * Kein "use client" (vgl. `grundriss.ts`).
 */
export type SkizzenFach = FachLage & {
  name: string; kasten?: Kasten | null;
  /** IDA-540: in einer Tasche der kurze Name („Deckelfach“); der Schlüssel bleibt `name`. */
  anzeige?: string;
  /** Die kürzeste Beschriftung, wenn kein Teil des Namens passt: „Rucksack“ an einer Tasche. */
  notfalls?: string;
};
export type SkizzenKasten = { name: string; anzeige: string; kasten: Kasten; text: string | null; schrift: number; bedient: boolean };
export type Skizze = {
  kaesten: SkizzenKasten[];
  ausschnitt: { x: number; y: number; breite: number; hoehe: number };
};

const FELD = 10;
const SCHRIFT_MAX = 12;
const SCHRIFT_MIN = 9;

const NUMMER = /^fach\s*(\d+\s?[a-z]?)(?![\p{L}\d])/iu;

/**
 * Die Beschriftungen eines Fachs, die beste zuerst. „Fach 12 – Infusion“ heißt 12: am Fahrzeug steht
 * die Zahl auf dem Fach, die Stelle im Laufweg kennt niemand.
 */
export function fachTexte(name: string): string[] {
  const nummer = NUMMER.exec(name.trim())?.[1].replace(/\s/g, "");
  if (nummer) return [nummer];
  const teil = name.split(/\s[–—-]\s|:\s/)[0].trim();
  return [...new Set([name.trim(), teil, teil.split(/\s+/)[0]])];
}

/** Archivo halbfett: im Mittel gut 0,6 em je Zeichen. */
const schriftFuer = (text: string, k: Kasten) =>
  Math.min(SCHRIFT_MAX, k.hoehe * FELD - 6, (k.breite * FELD - 5) / (text.length * 0.62));

const beruehrt = (k: Kasten, f: { x: number; y: number; breite: number; hoehe: number }) =>
  k.x * FELD < f.x + f.breite && (k.x + k.breite) * FELD > f.x
  && k.y * FELD < f.y + f.hoehe && (k.y + k.hoehe) * FELD > f.y;

/** `dran`: die Fächer dieses Checks; was im Kurzcheck nicht gezogen ist, bleibt als leiser Kasten stehen. */
export function skizzeFuer(faecher: readonly SkizzenFach[], umriss: Umriss, dran: ReadonlySet<string>): Skizze {
  const fahrzeug = umriss === "ohne" ? null : FLAECHE[umriss];
  const beschriftet = mitKasten(faecher).map((f) => {
    const text = [...fachTexte(f.anzeige ?? f.name), ...(f.anzeige ? [f.anzeige.split(/\s+/).at(-1)!] : []), ...(f.notfalls ? [f.notfalls] : [])]
      .find((t) => schriftFuer(t, f.kasten) >= SCHRIFT_MIN) ?? null;
    return { name: f.name, anzeige: f.anzeige ?? f.name, kasten: f.kasten, text };
  });
  // Zweimal „Heck“ sagt nicht, welches gemeint ist.
  const haeufig = new Map<string, number>();
  for (const f of beschriftet) if (f.text) haeufig.set(f.text, (haeufig.get(f.text) ?? 0) + 1);
  const kaesten = beschriftet.filter((f) => fahrzeug === null || beruehrt(f.kasten, fahrzeug)).map((f) => {
    const { breite, hoehe } = f.kasten;
    const text = f.text !== null && haeufig.get(f.text) === 1 ? f.text : null;
    return {
      ...f, text,
      schrift: text === null ? 0 : schriftFuer(text, f.kasten),
      bedient: dran.has(f.name) && text !== null && Math.min(breite, hoehe) >= 2 && breite * hoehe >= 9,
    };
  });

  const flaechen = [
    ...(fahrzeug ? [fahrzeug] : []),
    ...kaesten.map(({ kasten: k }) => ({ x: k.x * FELD, y: k.y * FELD, breite: k.breite * FELD, hoehe: k.hoehe * FELD })),
  ];
  const x = Math.min(...flaechen.map((f) => f.x), GRUNDRISS.spalten * FELD);
  const y = Math.min(...flaechen.map((f) => f.y), GRUNDRISS.zeilen * FELD);
  return {
    kaesten,
    ausschnitt: {
      x: x - 2, y: y - 2,
      breite: Math.max(0, ...flaechen.map((f) => f.x + f.breite)) - x + 4,
      hoehe: Math.max(0, ...flaechen.map((f) => f.y + f.hoehe)) - y + 4,
    },
  };
}
