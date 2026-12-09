/**
 * IDA-417 — DIE FAHRZEUGE FÜR LIFELINE HUB, im Vertrag „Stammdaten-Datei“ (lifeline-hub,
 * `docs/schnittstellen/stammdaten-datei.md`): Blatt `Fahrzeuge`, ASCII-Spaltenköpfe, je Fahrzeug
 * genau eine OPTA und eine ISSI — die des Fahrzeugfunkgeräts. Welches Gerät das ist, entscheidet
 * laut Vertrag der liefernde Export, also diese Datei.
 *
 * Die Fahrzeuge kommen aus `fahrzeuge/_lib/bereitstellung.ts`, die Geräte aus `devices` über
 * `fahrzeugId` (IDA-259). Nur aktive Fahrzeuge, keine Anhänger: Lifeline löscht nie, was einmal
 * eingelesen ist.
 */
import { blatt, type ExportSpalte, type FertigesBlatt } from "@/core/export";
import type { BereitgestelltesFahrzeug } from "@/app/m/fahrzeuge/_lib/bereitstellung";

/**
 * Die Herkunft im Vertrag. Mit `kennung` ist sie der Schlüssel, unter dem Lifeline sich das Fahrzeug
 * merkt — deshalb ein festes Wort und nicht `SUITE_NAME`: eine Umbenennung der Suite machte aus jedem
 * Fahrzeug beim nächsten Einlesen eine neue Herkunft.
 */
export const LIFELINE_HERKUNFT = "Einsatzbereit";

export const LIFELINE_DATEINAME = "fahrzeuge-lifeline-hub.xlsx";

/** Ein Gerät zählt als Fahrzeugfunkgerät, wenn Gerätetyp oder Funktion es so nennen. */
const FAHRZEUGFUNK = /fahrzeug|\bmrt\b/i;

export type LifelineGeraet = {
  fahrzeugId: string | null;
  issi: string;
  opta: string | null;
  deviceType: string | null;
  funktion: string | null;
};

export type LifelineZeile = {
  kennung: string;
  funkrufname: string;
  kennzeichen: string | null;
  typ: string;
  standort: string;
  opta: string | null;
  issi: string | null;
};

/**
 * Je aktivem Fahrzeug eine Zeile. OPTA und ISSI nur, wenn GENAU EIN Fahrzeugfunkgerät am Fahrzeug
 * hängt: bei keinem oder mehreren bleiben beide leer („keine Angabe“ im Vertrag) — eine falsche ISSI
 * führte in Lifeline zu einem falschen Fahrzeugabgleich, eine fehlende nur zu keinem.
 */
export function lifelineZeilen(
  fahrzeuge: readonly BereitgestelltesFahrzeug[],
  geraete: readonly LifelineGeraet[],
): LifelineZeile[] {
  const funk = new Map<string, LifelineGeraet[]>();
  for (const g of geraete) {
    if (!g.fahrzeugId || !FAHRZEUGFUNK.test(`${g.deviceType ?? ""} ${g.funktion ?? ""}`)) continue;
    funk.set(g.fahrzeugId, [...(funk.get(g.fahrzeugId) ?? []), g]);
  }
  return fahrzeuge
    .filter((f) => f.aktiv && f.art === "fahrzeug")
    .sort((a, b) => a.funkrufname.localeCompare(b.funkrufname, "de", { numeric: true }))
    .map((f) => {
      const am = funk.get(f.id) ?? [];
      const g = am.length === 1 ? am[0] : null;
      return {
        kennung: f.id,
        funkrufname: f.funkrufname,
        kennzeichen: f.kennzeichen,
        typ: f.typ,
        standort: f.standort,
        opta: g?.opta?.trim() || null,
        issi: g?.issi.trim() || null,
      };
    });
}

/** Die Spalten in der Reihenfolge der Musterdatei des Vertrags. */
const SPALTEN: readonly ExportSpalte<LifelineZeile>[] = [
  { kopf: "kennung", breite: 24, wert: (z) => z.kennung },
  { kopf: "herkunft", breite: 14, wert: () => LIFELINE_HERKUNFT },
  { kopf: "funkrufname", breite: 30, wert: (z) => z.funkrufname },
  { kopf: "kennzeichen", breite: 14, wert: (z) => z.kennzeichen },
  { kopf: "opta", breite: 16, wert: (z) => z.opta },
  { kopf: "issi", breite: 12, wert: (z) => z.issi },
  { kopf: "typ", breite: 10, wert: (z) => z.typ },
  { kopf: "standort", breite: 20, wert: (z) => z.standort },
];

export function lifelineBlatt(zeilen: readonly LifelineZeile[]): FertigesBlatt {
  return blatt("Fahrzeuge", SPALTEN, zeilen);
}
