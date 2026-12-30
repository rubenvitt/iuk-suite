import { GRUNDRISS, mitKasten, type Kasten, type Umriss } from "./grundriss";
import type { FachLage } from "./laufweg";

/**
 * IDA-529 — DIE SKIZZE IM CHECK: welches Fach in der Zeichnung steht und welches als Taste darunter.
 *
 * Am Telefon ist ein Rasterfeld rund 12 px breit. Ein Plan mit 20 Fächern hatte damit Kästen, deren
 * Zahlen übereinander lagen und die niemand traf. Regel: ein Kasten bedient nur, wenn seine
 * Beschriftung lesbar hineinpasst und er groß genug ist. Sonst bekommt sein Fach eine Taste.
 *
 * Nummerierte Fächer am Fahrzeug und alles neben dem Fahrzeug bleiben dabei je zusammen: eine Reihe,
 * in der 4 bis 9 in der Zeichnung stehen und ab 10 darunter, wäre schwerer zu lesen als jede für
 * sich. Ein Fach mit Namen („Fahrerraum“) wandert am Fahrzeug allein.
 *
 * Kein "use client" (vgl. `grundriss.ts`).
 */
export type SkizzenFach = FachLage & { name: string; kasten?: Kasten | null };
export type SkizzenKasten = { name: string; kasten: Kasten; text: string | null; schrift: number };
export type Skizze = {
  kaesten: SkizzenKasten[];
  /** Zeilen aus Tasten, jede füllt die Breite. */
  tasten: { name: string; text: string }[][];
  ausschnitt: { x: number; y: number; breite: number; hoehe: number };
};

const FELD = 10;
const SCHRIFT_MAX = 12;
const SCHRIFT_MIN = 9;

/** Die Fläche der Zeichnung in Einheiten (`UmrissZeichnung`, `_ui/Lagekarte.tsx`). */
const FAHRZEUG: Record<Exclude<Umriss, "ohne">, { x: number; y: number; breite: number; hoehe: number }> = {
  lang: { x: 25, y: 15, breite: 265, hoehe: 110 },
  kurz: { x: 55, y: 25, breite: 229, hoehe: 90 },
  anhaenger: { x: 35, y: 25, breite: 248, hoehe: 90 },
};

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

/** Gleichmäßige Zeilen: 13 Tasten werden 5, 4, 4. */
function zeilen<T>(liste: readonly T[], jeZeile: number): T[][] {
  const n = Math.ceil(liste.length / jeZeile);
  return Array.from({ length: n }, (_, i) =>
    liste.slice(Math.ceil((i * liste.length) / n), Math.ceil(((i + 1) * liste.length) / n)));
}

/**
 * `faecher` kommt in Laufweg-Folge, so stehen auch die Tasten. `dran`: die Fächer dieses Checks; was
 * im Kurzcheck nicht gezogen ist, bleibt am Fahrzeug als leiser Kasten stehen und bekommt keine Taste.
 */
export function skizzeFuer(faecher: readonly SkizzenFach[], umriss: Umriss, dran: ReadonlySet<string>): Skizze {
  const fahrzeug = umriss === "ohne" ? null : FAHRZEUG[umriss];
  const beschriftet = mitKasten(faecher).map((f) => {
    const text = fachTexte(f.name).find((t) => schriftFuer(t, f.kasten) >= SCHRIFT_MIN) ?? null;
    return { name: f.name, kasten: f.kasten, text };
  });
  // Zweimal „Heck“ sagt nicht, welches gemeint ist.
  const haeufig = new Map<string, number>();
  for (const f of beschriftet) if (f.text) haeufig.set(f.text, (haeufig.get(f.text) ?? 0) + 1);
  const alle = beschriftet.map((f) => {
    const text = f.text !== null && haeufig.get(f.text) === 1 ? f.text : null;
    return {
      ...f, text,
      schrift: text === null ? 0 : schriftFuer(text, f.kasten),
      nummer: NUMMER.test(f.name.trim()),
      bedienbar: text !== null && Math.min(f.kasten.breite, f.kasten.hoehe) >= 2 && f.kasten.breite * f.kasten.hoehe >= 9,
      am: fahrzeug === null || beruehrt(f.kasten, fahrzeug),
    };
  });
  const reicht = (gruppe: typeof alle) => gruppe.every((f) => f.bedienbar || !dran.has(f.name));
  const nummernReichen = reicht(alle.filter((f) => f.am && f.nummer));
  const nebenReicht = reicht(alle.filter((f) => !f.am));

  const kaesten = alle.filter((f) => f.am || (nebenReicht && dran.has(f.name)));
  const mitTaste = alle.filter((f) => dran.has(f.name) && !(f.am ? f.bedienbar && (nummernReichen || !f.nummer) : nebenReicht));
  const tasten = mitTaste.map((f) => ({ name: f.name, text: fachTexte(f.name)[0] }));
  const laengster = Math.max(0, ...tasten.map((t) => t.text.length));

  const flaechen = [
    ...(fahrzeug ? [fahrzeug] : []),
    ...kaesten.map(({ kasten: k }) => ({ x: k.x * FELD, y: k.y * FELD, breite: k.breite * FELD, hoehe: k.hoehe * FELD })),
  ];
  const x = Math.min(...flaechen.map((f) => f.x), GRUNDRISS.spalten * FELD);
  const y = Math.min(...flaechen.map((f) => f.y), GRUNDRISS.zeilen * FELD);
  return {
    kaesten: kaesten.map(({ name, kasten, text, schrift }) => ({ name, kasten, text, schrift })),
    tasten: zeilen(tasten, laengster <= 3 ? 6 : laengster <= 8 ? 3 : 2),
    ausschnitt: {
      x: x - 2, y: y - 2,
      breite: Math.max(0, ...flaechen.map((f) => f.x + f.breite)) - x + 4,
      hoehe: Math.max(0, ...flaechen.map((f) => f.y + f.hoehe)) - y + 4,
    },
  };
}
