/**
 * Bilder und PDFs im Editor einer Seite, die es noch nicht gibt: hochladen lässt sich erst an einer gespeicherten Seite.
 * Bis dahin steht im Markdown ein Platzhalter, der aussieht wie ein Dateipfad (`/dateien/<kennung>`), die Datei bleibt
 * im Browser. Nach dem Anlegen lädt der Editor hoch und tauscht die Platzhalter. Rein, ohne `"use client"`.
 */
const ANFANG = "00000000-0000-4000-8000-";
const SCHNIPSEL = /!?\[[^\]\n]*\]\(\/dateien\/(00000000-0000-4000-8000-[0-9a-f]{12})\)/g;

/** Eine Kennung, die keine echte Datei hat (die Nullen am Anfang würfelt `randomUUID` nicht). */
export function platzhalterId(zufall: number = Math.random()): string {
  return ANFANG + Math.floor(zufall * 0xffffffffffff).toString(16).padStart(12, "0");
}

/**
 * Tauscht jeden Platzhalter gegen den Pfad der hochgeladenen Datei. Wofür es keinen gibt (nicht hochgeladen, aus einem
 * alten Entwurf), der Schnipsel fällt weg, samt Zeile, wenn sonst nichts darin steht.
 */
export function setzeDateien(text: string, pfade: ReadonlyMap<string, string> = new Map()): string {
  return text.split("\n").flatMap((zeile) => {
    const neu = zeile.replace(SCHNIPSEL, (schnipsel, id: string) => {
      const pfad = pfade.get(id);
      return pfad ? schnipsel.replace(`/dateien/${id}`, pfad) : "";
    });
    return neu !== zeile && neu.trim() === "" ? [] : [neu];
  }).join("\n");
}
