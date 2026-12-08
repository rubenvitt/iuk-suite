/**
 * Wahlart aus Kandidierenden und Plätzen. Reicht die Zahl der Plätze für alle, wird über jede Person
 * einzeln mit Ja/Nein/Enthaltung abgestimmt; sonst wählt man bis zu `plaetze` Namen aus.
 */
export type WahlArt = "einzeln" | "auswahl";

export function wahlArt(kandidierende: number, plaetze: number): WahlArt {
  return kandidierende <= plaetze ? "einzeln" : "auswahl";
}
