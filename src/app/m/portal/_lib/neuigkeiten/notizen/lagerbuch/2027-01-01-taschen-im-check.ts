// Stilregeln für Notizen: CLAUDE.md, Abschnitt „Release Notes".
import { absatz, type Releasenotiz } from "@/app/m/portal/_lib/neuigkeiten/typen";

const notiz: Releasenotiz = {
  modul: "lagerbuch",
  slug: "taschen-im-check",
  datum: "2027-01-01",
  uhrzeit: "23:30",
  titel: "Taschen im Check getrennt vom Fahrzeug",
  inhalt: [
    absatz(
      "Im Check stehen das Fahrzeug und jede Tasche als eigener Abschnitt mit eigenem Umriss. " +
        "Aus einem Fach wird eine Tasche über „Als Tasche einrichten“ in der Verwaltung des Fahrzeugs.",
    ),
  ],
};

export default notiz;
