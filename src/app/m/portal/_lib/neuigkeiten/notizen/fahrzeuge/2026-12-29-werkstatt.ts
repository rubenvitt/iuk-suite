// Stilregeln für Notizen: CLAUDE.md, Abschnitt „Release Notes".
import { absatz, type Releasenotiz } from "@/app/m/portal/_lib/neuigkeiten/typen";

const notiz: Releasenotiz = {
  modul: "fahrzeuge",
  slug: "werkstatt",
  datum: "2026-12-29",
  uhrzeit: "14:14",
  titel: "Werkstatt und automatisch wieder einsatzbereit",
  inhalt: [
    absatz(
      "In der Akte eines Fahrzeugs stellst du es mit „In die Werkstatt“ auf Werkstatt, das zeigen dann alle Tafeln. " +
        "Hat eine Meldung ein Fahrzeug auf ungeklärt gesetzt, ist es wieder einsatzbereit, sobald der letzte Mangel erledigt ist. " +
        "Ein nicht einsatzbereites Fahrzeug gibst du dann direkt an der erledigten Meldung frei.",
    ),
  ],
};

export default notiz;
