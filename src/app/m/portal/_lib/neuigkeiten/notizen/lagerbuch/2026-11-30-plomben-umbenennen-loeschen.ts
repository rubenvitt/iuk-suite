// Stilregeln für Notizen: CLAUDE.md, Abschnitt „Release Notes".
import { absatz, type Releasenotiz } from "@/app/m/portal/_lib/neuigkeiten/typen";

const notiz: Releasenotiz = {
  modul: "lagerbuch",
  slug: "plomben-umbenennen-loeschen",
  datum: "2026-11-30",
  uhrzeit: "00:00",
  titel: "Plomben umbenennen und löschen",
  inhalt: [
    absatz(
      "Im Reiter „Plomben“ einer Einheit steht jede Plombe jetzt in einer Zeile mit Status und Fach. " +
        "Über „Aktionen“ kannst du sie bearbeiten, also auch umbenennen, stilllegen oder löschen. " +
        "Löschen geht, solange noch kein Check die Plombe abgelesen oder gesetzt hat.",
    ),
  ],
};

export default notiz;
