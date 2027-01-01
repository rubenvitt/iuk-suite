// Stilregeln für Notizen: CLAUDE.md, Abschnitt „Release Notes".
import { absatz, type Releasenotiz } from "@/app/m/portal/_lib/neuigkeiten/typen";

const notiz: Releasenotiz = {
  modul: "portal",
  slug: "auswahl-tippen",
  datum: "2027-01-01",
  uhrzeit: "16:00",
  titel: "In Auswahlfeldern tippen, klare Fehlermeldungen",
  inhalt: [
    absatz(
      "In Auswahlfeldern tippst du die ersten Buchstaben, und die Liste zeigt nur noch passende Einträge. " +
        "Fehlt beim Speichern eine Angabe, sagt die Meldung, welche, und das Feld ist markiert.",
    ),
  ],
};

export default notiz;
