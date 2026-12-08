/**
 * Ist die Umfrage fertig genug für Teilnehmende? Rein, kein `"use client"` (Falle 6): dieselbe Prüfung läuft
 * in `umfrageOeffnen`, in `umfrageSpeichern` (solange die Umfrage offen ist) und im Baukasten neben „Öffnen“.
 *
 * Das Schema (`fragenSchema`) prüft die Form; hier steht, was es bewusst erlaubt, weil es beim Bauen ein
 * normaler Zwischenstand ist: leere Fragetexte und leere Optionen. Eine offene Umfrage darf so nicht aussehen.
 */
import type { Frage } from "./fragen";

export type Problem = {
  /** Die Frage, an der es liegt; `null`, wenn es die Umfrage als Ganzes betrifft. */
  frageId: string | null;
  text: string;
};

const MIT_OPTIONEN = new Set<Frage["art"]>(["einfach", "mehrfach", "liste"]);

/** Die Probleme in Fragenreihenfolge; leer heißt: bereit. Nummern zählen nur Fragen, keine Zwischenüberschriften. */
export function bereitZumOeffnen(fragen: readonly Frage[]): Problem[] {
  const probleme: Problem[] = [];
  let nummer = 0;
  for (const f of fragen) {
    if (f.art === "abschnitt") {
      if (f.titel.trim() === "") probleme.push({ frageId: f.id, text: "Eine Zwischenüberschrift braucht einen Text." });
      continue;
    }
    nummer += 1;
    if (f.titel.trim() === "") probleme.push({ frageId: f.id, text: `Frage ${nummer} braucht einen Text.` });
    if (MIT_OPTIONEN.has(f.art)) {
      (f.optionen ?? []).forEach((o, i) => {
        if (o.text.trim() === "") probleme.push({ frageId: f.id, text: `Frage ${nummer}: Option ${i + 1} ist leer.` });
      });
    }
  }
  if (nummer === 0) probleme.unshift({ frageId: null, text: "Die Umfrage braucht mindestens eine Frage." });
  return probleme;
}
