// Stilregeln für Notizen: CLAUDE.md, Abschnitt „Release Notes".
import { absatz, type Releasenotiz } from "@/app/m/portal/_lib/neuigkeiten/typen";

const notiz: Releasenotiz = {
  modul: "lagerbuch",
  slug: "lagekarte-zeichnen",
  datum: "2026-12-28",
  uhrzeit: "00:02",
  titel: "Lagekarte frei gestalten",
  inhalt: [
    absatz(
      "Die Lagekarte eines Fachplans gestaltest du jetzt selbst: Zieh jedes Fach an seinen Platz, ändere seine Größe am Eck " +
        "und wähle den Umriss, etwa Anhänger. Mit „Lagekarte speichern“ gilt sie, und im Check siehst du sie über den Fächern.",
    ),
  ],
};

export default notiz;
