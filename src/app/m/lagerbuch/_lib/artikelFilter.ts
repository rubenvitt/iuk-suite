import { kategorieNormalisieren, kategorieSchluessel } from "./kategorie";

/** Was die Artikelliste über eine Zeile weiß; alle Urteile sind im Lesepfad vorgerechnet. */
export type ArtikelFilterZeile = {
  name: string;
  fach: string;
  aktiv: boolean;
  /** DRK-294: die Schreibweise am Artikel; `null` heißt „ohne Kategorie". */
  kategorie: string | null;
  /** DER HANDLAGER-BESTAND, nicht die Summe über alle Lagerorte (`lesepfade/artikel.ts`, §5.2.1). */
  bestand: number;
  unterMindest: boolean;
  naechsteCharge: { chargenNr: string; verfall: string } | null;
  /** Die nächste Charge ist rot oder gelb. */
  chargeKritisch: boolean;
};

/**
 * DRK-294 — je Konto ausgeblendete Kategorien. Ein Artikel OHNE Kategorie ist nie ausgeblendet, sonst
 * verschwände, was noch niemand einsortiert hat.
 */
export function artikelSichtbar(z: Pick<ArtikelFilterZeile, "kategorie">, ausgeblendet: ReadonlySet<string>): boolean {
  const kategorie = kategorieNormalisieren(z.kategorie);
  return kategorie === null || !ausgeblendet.has(kategorieSchluessel(kategorie));
}
