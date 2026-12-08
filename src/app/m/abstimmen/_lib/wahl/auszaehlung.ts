/**
 * Auszählung geprüfter Stimmzettel. Läuft im Browser der Wahlleitung und zur Gegenprobe auf dem Server.
 *
 * `einzeln`: gewählt ⇔ `ja > nein`; `stimmen` = Ja-Stimmen; `enthaltungen` zählt Zettel, die bei allen
 * Personen „Enthaltung" tragen.
 * `auswahl`: Zeilen absteigend nach Stimmen (bei gleicher Zahl in Kandidatenreihenfolge), die ersten
 * `plaetze` mit mindestens einer Stimme gewählt. Haben Platz `plaetze` und `plaetze + 1` gleich viele
 * Stimmen (> 0), ist `gleichstand` gesetzt und niemand aus dieser Gleichstandsgruppe gewählt — wer
 * darüber liegt, bleibt gewählt. Über den Gleichstand entscheidet die Versammlung (Stichwahl).
 *
 * `zettel` sind nur die gültigen Zettel; ungültige oder unlesbare zählt der Aufrufer und gibt ihre Zahl
 * als `ungueltig` mit — sie blockieren die Auszählung nie. `abgegeben` = gültige + ungültige.
 */
import type { Stimmzettel, WahlRahmen } from "./stimmzettel";


export type ErgebnisZeile = {
  kandidatId: string;
  ja: number;
  nein: number;
  enthaltung: number;
  stimmen: number;
  gewaehlt: boolean;
};

export type Ergebnis = {
  abgegeben: number;
  ungueltig: number;
  enthaltungen: number;
  zeilen: ErgebnisZeile[];
  gleichstand: boolean;
};

export function zaehle(zettel: Stimmzettel[], wahl: WahlRahmen, ungueltig = 0): Ergebnis {
  const abgegeben = zettel.length + ungueltig;
  const zeilen = new Map<string, ErgebnisZeile>(
    wahl.kandidatenIds.map((id) => [id, { kandidatId: id, ja: 0, nein: 0, enthaltung: 0, stimmen: 0, gewaehlt: false }]),
  );
  let enthaltungen = 0;

  for (const z of zettel) {
    if (z.art === "einzeln") {
      let alleEnthalten = true;
      for (const [id, v] of Object.entries(z.je)) {
        const zeile = zeilen.get(id);
        if (!zeile) continue;
        zeile[v] += 1;
        if (v !== "enthaltung") alleEnthalten = false;
      }
      if (alleEnthalten) enthaltungen += 1;
    } else if ("enthaltung" in z) {
      enthaltungen += 1;
    } else {
      for (const id of z.gewaehlt) {
        const zeile = zeilen.get(id);
        if (zeile) zeile.stimmen += 1;
      }
    }
  }

  const liste = [...zeilen.values()];
  if (wahl.art === "einzeln") {
    for (const z of liste) {
      z.stimmen = z.ja;
      z.gewaehlt = z.ja > z.nein;
    }
    return { abgegeben, ungueltig, enthaltungen, zeilen: liste, gleichstand: false };
  }

  // Array.prototype.sort ist stabil: Gleichplatzierte bleiben in Kandidatenreihenfolge.
  liste.sort((a, b) => b.stimmen - a.stimmen);
  const p = wahl.plaetze;
  const grenze = liste[p - 1];
  const naechster = liste[p];
  const gleichstand = p >= 1 && !!grenze && !!naechster && grenze.stimmen > 0 && grenze.stimmen === naechster.stimmen;
  liste.forEach((z, i) => {
    z.gewaehlt = gleichstand ? z.stimmen > grenze.stimmen : i < p && z.stimmen > 0;
  });
  return { abgegeben, ungueltig, enthaltungen, zeilen: liste, gleichstand };
}
