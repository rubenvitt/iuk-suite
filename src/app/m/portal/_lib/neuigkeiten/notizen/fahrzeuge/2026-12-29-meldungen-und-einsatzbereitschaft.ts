// Stilregeln für Notizen: CLAUDE.md, Abschnitt „Release Notes".
import { absatz, type Releasenotiz } from "@/app/m/portal/_lib/neuigkeiten/typen";

const notiz: Releasenotiz = {
  modul: "fahrzeuge",
  slug: "meldungen-und-einsatzbereitschaft",
  datum: "2026-12-29",
  uhrzeit: "08:04",
  titel: "Meldungen und Einsatzbereitschaft",
  inhalt: [
    absatz(
      "Unter Meldungen bearbeitest du gemeldete Mängel an Fahrzeugen: Status, Zuständig, Notizen und beim Erledigen die Maßnahme. " +
        "Fahrzeugliste, Fahrzeugtafel, Akte und Hallentafel zeigen die Einsatzbereitschaft und offene Meldungen, mit Einsatzbereitschaft ändern setzt du sie.",
    ),
  ],
};

export default notiz;
