/**
 * DAS ERGEBNIS ZUM ANZEIGEN — eine Rechnung für vier Flächen: Verwaltung, Beamer, öffentlicher Ergebnislink
 * und Ergebnisbild. Kein `"use client"` (Falle 6) und keine Serverabhängigkeit: der Beamer (Client) rechnet
 * damit aus dem `stand`, die Seiten und `bild.tsx` auf dem Server. Aus `abfragen.ts` nur Typen — das Modul
 * zieht `node:crypto` (`codes.ts`).
 *
 * BALKEN sind Anteile an den GÜLTIGEN Stimmzetteln (abgegeben − ungültig), auch bei der Auswahl: „7 von 10
 * gültigen Zetteln nennen Anna“. Ungültige zählen nicht mit, weil sie niemanden nennen.
 */
import type { WahlArt } from "./art";
import type { Ergebnis } from "./auszaehlung";

export type ErgebnisKandidat = { id: string; name: string; zusatz: string | null };

/** Was das Ergebnis außer der Zählung braucht. `ausgegeben` = nicht ungültig gemachte Codes. */
export type ErgebnisWahl = {
  titel: string;
  art: WahlArt;
  plaetze: number;
  kandidaten: ErgebnisKandidat[];
  ausgegeben: number;
};

export type ErgebnisZeileAnzeige = {
  kandidatId: string;
  name: string;
  zusatz: string | null;
  ja: number;
  nein: number;
  enthaltung: number;
  /** Auswahl: Stimmen; einzeln: Ja-Stimmen. */
  stimmen: number;
  gewaehlt: boolean;
  /** In der Gleichstandsgruppe an der Platzgrenze — über diese Plätze entscheidet die Stichwahl. */
  stichwahl: boolean;
  /** Anteile 0…1 an den gültigen Zetteln: Auswahl nur `anteil`; einzeln Ja/Nein/Enthaltung. */
  anteil: number;
  anteilNein: number;
  anteilEnthaltung: number;
  /** „7 Stimmen“ bzw. „7 Ja · 2 Nein · 1 Enthaltung“. */
  zahlText: string;
};

export type ErgebnisAnzeige = {
  titel: string;
  art: WahlArt;
  plaetze: number;
  abgegeben: number;
  ausgegeben: number;
  gueltig: number;
  ungueltig: number;
  enthaltungen: number;
  gleichstand: boolean;
  zeilen: ErgebnisZeileAnzeige[];
};

export const GLEICHSTAND_TITEL = "Gleichstand — Stichwahl nötig";
export const GLEICHSTAND_TEXT = "An der Grenze haben mehrere gleich viele Stimmen. Über diese Plätze entscheidet eine Stichwahl.";
/** Spec Teil 1: unter 3 abgegebenen Stimmen sind Einzelne erkennbar. */
export const WENIGE_STIMMEN = "Bei so wenigen Stimmen lässt sich erahnen, wer wie gewählt hat.";
export const WENIGE_STIMMEN_GRENZE = 3;

export const stimmenText = (n: number) => (n === 1 ? "1 Stimme" : `${n} Stimmen`);
export const enthaltungenText = (n: number) => (n === 1 ? "1 Enthaltung" : `${n} Enthaltungen`);
export const ungueltigText = (n: number) => (n === 1 ? "1 ungültig" : `${n} ungültig`);

/** „18 von 20“ — die Beteiligung, wie Beamer, Seite und Bild sie zeigen. */
export function beteiligungText(abgegeben: number, ausgegeben: number): string {
  return `${abgegeben} von ${ausgegeben}`;
}

/** Ob der Hinweis auf erkennbare Einzelne gilt (0 Stimmen: es gibt nichts zu erahnen). */
export function wenigeStimmen(abgegeben: number): boolean {
  return abgegeben > 0 && abgegeben < WENIGE_STIMMEN_GRENZE;
}

/**
 * Ob die Summe der Enthaltungen neben dem Ergebnis steht. Bei Ja/Nein je Person nicht: dort steht die
 * Enthaltung schon an jeder Zeile, und die Summe (Zettel, die bei ALLEN enthalten) liest sich daneben wie ein
 * Widerspruch („0 Enthaltungen“ über Zeilen mit Enthaltungen). Karte, Beamer und Bild fragen hier.
 */
export function enthaltungenZeigen(a: Pick<ErgebnisAnzeige, "art">): boolean {
  return a.art !== "einzeln";
}

/** Die Fußzeile aus Zahlen: „Beteiligung 18 von 20 · 2 Enthaltungen · 1 ungültig“ (Ungültige nur, wenn > 0). */
export function zahlenZeile(a: Pick<ErgebnisAnzeige, "art" | "abgegeben" | "ausgegeben" | "enthaltungen" | "ungueltig">): string {
  const teile = [`Beteiligung ${beteiligungText(a.abgegeben, a.ausgegeben)}`];
  if (enthaltungenZeigen(a)) teile.push(enthaltungenText(a.enthaltungen));
  if (a.ungueltig > 0) teile.push(ungueltigText(a.ungueltig));
  return teile.join(" · ");
}

function anteil(n: number, von: number): number {
  return von > 0 ? Math.min(1, Math.max(0, n / von)) : 0;
}

export function ergebnisAnzeige(wahl: ErgebnisWahl, ergebnis: Ergebnis): ErgebnisAnzeige {
  const namen = new Map(wahl.kandidaten.map((k) => [k.id, k]));
  const gueltig = Math.max(0, ergebnis.abgegeben - ergebnis.ungueltig);
  // Die Gleichstandsgruppe: alle mit genau so vielen Stimmen wie der letzte Platz (`zaehle` sortiert absteigend).
  const grenze = ergebnis.gleichstand ? ergebnis.zeilen[wahl.plaetze - 1]?.stimmen : undefined;

  const zeilen = ergebnis.zeilen.map((z): ErgebnisZeileAnzeige => {
    const k = namen.get(z.kandidatId);
    if (wahl.art === "einzeln") {
      const von = Math.max(gueltig, z.ja + z.nein + z.enthaltung);
      return {
        ...z,
        name: k?.name ?? "—",
        zusatz: k?.zusatz ?? null,
        stichwahl: false,
        anteil: anteil(z.ja, von),
        anteilNein: anteil(z.nein, von),
        anteilEnthaltung: anteil(z.enthaltung, von),
        zahlText: `${z.ja} Ja · ${z.nein} Nein · ${enthaltungenText(z.enthaltung)}`,
      };
    }
    return {
      ...z,
      name: k?.name ?? "—",
      zusatz: k?.zusatz ?? null,
      stichwahl: grenze !== undefined && !z.gewaehlt && z.stimmen === grenze,
      anteil: anteil(z.stimmen, gueltig),
      anteilNein: 0,
      anteilEnthaltung: 0,
      zahlText: stimmenText(z.stimmen),
    };
  });

  return {
    titel: wahl.titel,
    art: wahl.art,
    plaetze: wahl.plaetze,
    abgegeben: ergebnis.abgegeben,
    ausgegeben: wahl.ausgegeben,
    gueltig,
    ungueltig: ergebnis.ungueltig,
    enthaltungen: ergebnis.enthaltungen,
    gleichstand: ergebnis.gleichstand,
    zeilen,
  };
}

/** Dateiname des Ergebnisbilds: `ergebnis-<titel-slug>-<hoch|quer>.png`. */
export function bildDateiname(titel: string, format: "hoch" | "quer"): string {
  const slug = titel
    .toLowerCase()
    .replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
    .normalize("NFKD").replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return `ergebnis-${slug || "wahl"}-${format}.png`;
}
