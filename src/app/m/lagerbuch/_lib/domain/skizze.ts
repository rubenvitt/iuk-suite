import { FLAECHE, GRUNDRISS, mitKasten, type Kasten, type Umriss } from "./grundriss";
import type { FachLage } from "./laufweg";

/**
 * IDA-529 — DIE SKIZZE IM CHECK: welches Fach in der Zeichnung steht und welches dort bedient.
 *
 * Am Telefon ist ein Rasterfeld rund 11 px breit. Ein Kasten bedient nur, wenn er groß genug ist;
 * beschriftet ist jeder, notfalls umbrochen, hochkant oder gekürzt (`beschrifte`). Alle anderen Fächer öffnet die Fachliste direkt unter der
 * Skizze; eigene Tasten dafür schoben das erste Fach um vier Zeilen nach unten. Was neben dem
 * Fahrzeug liegt (Rucksack, Koffer), steht nur in der Liste: an der Zeichnung wäre nichts zu finden.
 *
 * Kein "use client" (vgl. `grundriss.ts`).
 */
export type SkizzenFach = FachLage & {
  name: string; kasten?: Kasten | null;
  /** IDA-540: in einer Tasche der kurze Name („Deckelfach“); der Schlüssel bleibt `name`. */
  anzeige?: string;
};
/** `hochkant`: um 90° gedreht, für schmale hohe Kästen. */
export type Beschriftung = { zeilen: string[]; schrift: number; hochkant: boolean };
export type SkizzenKasten = { name: string; anzeige: string; kasten: Kasten; bedient: boolean } & Beschriftung;
export type Skizze = {
  kaesten: SkizzenKasten[];
  ausschnitt: { x: number; y: number; breite: number; hoehe: number };
};

const FELD = 10;
const SCHRIFT_MAX = 12;
const SCHRIFT_MIN = 9;
/** Wenn es anders nicht geht: am Telefon noch gut 8 px. */
const SCHRIFT_KLEIN = 6.5;
/** Archivo halbfett: im Mittel gut 0,6 em je Zeichen. */
const ZEICHEN = 0.62;
export const ZEILE = 1.1;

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

/** Die größte Schrift, mit der die Zeilen in den Kasten passen. */
const passend = (zeilen: string[], k: Kasten, hochkant: boolean): Beschriftung => {
  const [lang, hoch] = hochkant ? [k.hoehe, k.breite] : [k.breite, k.hoehe];
  return {
    zeilen, hochkant,
    schrift: Math.min(SCHRIFT_MAX, (hoch * FELD - 2.5) / (1 + (zeilen.length - 1) * ZEILE), (lang * FELD - 5) / (Math.max(...zeilen.map((z) => z.length)) * ZEICHEN)),
  };
};

/** Wo ein langes Wort getrennt werden darf: „Notfall-rucksack“, „Sauerstoff-tasche“. */
const FUGE = /(?<=\p{L}{3})(?=(?:notfall|rucksack|koffer|tasche|fach|material))/iu;

/** Der Text in einer, zwei oder drei Zeilen, geteilt zwischen Wörtern oder an einer Fuge. */
function umbrueche(text: string): string[][] {
  const teile = text.split(/\s+/).filter((w) => !/^[–—-]$/.test(w))
    .flatMap((wort) => wort.split(FUGE).map((t, i, alle) => ({ t, trennt: i < alle.length - 1 })));
  const zeile = (von: number, bis: number) =>
    teile.slice(von, bis).map(({ t, trennt }, i, alle) => t + (trennt ? (i === alle.length - 1 ? "-" : "") : " ")).join("").trim();
  const ab = (von: number, zeilen: number): string[][] => (zeilen === 1 ? [[zeile(von, teile.length)]]
    : teile.slice(von + 1).flatMap((_, i) => ab(von + 1 + i, zeilen - 1).map((rest) => [zeile(von, von + 1 + i), ...rest])));
  return [[text], ...ab(0, 2), ...ab(0, 3)];
}

/** Irgendetwas steht immer da: erst der ganze Name umbrochen oder hochkant, dann eine Kurzform, zuletzt gekürzt. */
export function beschrifte(voll: string, kurzformen: readonly string[], k: Kasten, kleinste = SCHRIFT_KLEIN): Beschriftung {
  for (const text of [voll, ...kurzformen]) {
    const wege = umbrueche(text).flatMap((z) => [passend(z, k, false), passend(z, k, true)]);
    // Bei gleicher Größe gewinnt der frühere Weg: waagerecht vor hochkant, wenige Zeilen vor vielen.
    const bester = wege.reduce((a, b) => (b.schrift > a.schrift ? b : a));
    const waagerecht = wege.filter((w) => !w.hochkant).reduce((a, b) => (b.schrift > a.schrift ? b : a));
    if (waagerecht.schrift >= kleinste) return waagerecht;
    if (bester.schrift >= kleinste) return bester;
  }
  const text = kurzformen[0] ?? voll;
  const hochkant = k.hoehe > k.breite;
  const zeichen = Math.max(2, Math.floor((Math.max(k.breite, k.hoehe) * FELD - 5) / (kleinste * ZEICHEN)));
  return passend([text.length > zeichen ? `${text.slice(0, zeichen - 1).trimEnd()}…` : text], k, hochkant);
}

const beruehrt = (k: Kasten, f: { x: number; y: number; breite: number; hoehe: number }) =>
  k.x * FELD < f.x + f.breite && (k.x + k.breite) * FELD > f.x
  && k.y * FELD < f.y + f.hoehe && (k.y + k.hoehe) * FELD > f.y;

/** `dran`: die Fächer dieses Checks; was im Kurzcheck nicht gezogen ist, bleibt als leiser Kasten stehen. */
export function skizzeFuer(faecher: readonly SkizzenFach[], umriss: Umriss, dran: ReadonlySet<string>): Skizze {
  const fahrzeug = umriss === "ohne" ? null : FLAECHE[umriss];
  const mitTexten = mitKasten(faecher).map((f) => {
    const anzeige = f.anzeige ?? f.name;
    const texte = [...fachTexte(anzeige), ...(f.anzeige ? [f.anzeige.split(/\s+/).at(-1)!] : [])];
    const gut = texte.map((t) => passend([t], f.kasten, false)).find((b) => b.schrift >= SCHRIFT_MIN) ?? null;
    return { name: f.name, anzeige, kasten: f.kasten, texte, gut };
  });
  // Zweimal „Heck“ sagt nicht, welches gemeint ist: dann lieber der ganze Name, kleiner oder umbrochen.
  const haeufig = new Map<string, number>();
  const zaehle = (t: string) => haeufig.set(t, (haeufig.get(t) ?? 0) + 1);
  for (const f of mitTexten) for (const t of new Set(f.texte)) zaehle(t);
  const eindeutig = (t: string) => haeufig.get(t) === 1;
  const kaesten = mitTexten.filter((f) => fahrzeug === null || beruehrt(f.kasten, fahrzeug)).map(({ texte, gut, ...f }) => {
    const { breite, hoehe } = f.kasten;
    const kurz = texte.filter(eindeutig);
    // „Fach 12 – Infusion“ bleibt 12, solange es nur eine 12 gibt.
    const voll = texte.includes(f.anzeige.trim()) || kurz.length === 0 ? f.anzeige.trim() : kurz[0]!;
    return {
      ...f, ...(gut && eindeutig(gut.zeilen[0]!) ? gut : beschrifte(voll, kurz, f.kasten)),
      bedient: dran.has(f.name) && Math.min(breite, hoehe) >= 2 && breite * hoehe >= 9,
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
