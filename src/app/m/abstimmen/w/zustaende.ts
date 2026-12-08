/**
 * Die Endzustände der Stimmabgabe: Wortlaut wie in `_actions/wahl.ts` (`stimmeAbgeben`) — dieselbe Meldung,
 * ob `stimmzettelOeffnen` sie beim Öffnen erkennt oder `stimmeAbgeben` beim Abschicken. `Wahlkabine.test.tsx`
 * prüft, dass jede Überschrift wörtlich in der Action steht. Kein `"use client"` (Falle 6): Wahlkabine und
 * Stimmzettel lesen dieselbe Tabelle.
 *
 * Was hier steht, ist ENDGÜLTIG: der Stimmzettel verschwindet, nichts lädt zum Wiederholen ein. Jede andere
 * Meldung der Action (zu viele Versuche, beschädigter Zettel) ist vorübergehend und lässt die Auswahl stehen.
 */
export const UNBEKANNT = "Diesen Code kennen wir nicht.";
export const BENUTZT = "Dieser Code wurde schon benutzt.";
export const UNGUELTIG = "Dieser Code ist nicht mehr gültig.";
export const NICHT_BEGONNEN = "Die Wahl hat noch nicht begonnen.";
export const BEENDET = "Die Wahl ist beendet.";

export const ENDZUSTAENDE: Readonly<Record<string, string>> = {
  [UNBEKANNT]: "Prüf den Code auf deiner Karte und tippe ihn noch einmal ein. Am sichersten scannst du den QR-Code.",
  [BENUTZT]: "Mit jedem Code geht genau eine Stimme. Wenn du noch nicht gewählt hast, wende dich an die Wahlleitung.",
  [UNGUELTIG]: "Die Wahlleitung hat diesen Code zurückgezogen. Wende dich an sie, wenn du noch wählen möchtest.",
  [NICHT_BEGONNEN]: "Die Wahlleitung hat sie noch nicht geöffnet. Tipp auf „Neu laden“, sobald es losgeht.",
  [BEENDET]: "Es werden keine Stimmen mehr angenommen.",
};

export function istEndzustand(meldung: string): boolean {
  return Object.hasOwn(ENDZUSTAENDE, meldung);
}
