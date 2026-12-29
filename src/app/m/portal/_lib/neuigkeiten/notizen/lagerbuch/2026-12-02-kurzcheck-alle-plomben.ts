// Stilregeln für Notizen: CLAUDE.md, Abschnitt „Release Notes".
import { absatz, type Releasenotiz } from "@/app/m/portal/_lib/neuigkeiten/typen";

const notiz: Releasenotiz = {
  modul: "lagerbuch",
  slug: "kurzcheck-alle-plomben",
  datum: "2026-12-02",
  uhrzeit: "19:35",
  titel: "Jede Plombe im Kurzcheck",
  inhalt: [
    absatz(
      "Der Kurzcheck beginnt jetzt immer mit den Plomben, und du trägst jede ein, bevor es weitergeht. " +
        "Ist an einem Fach noch keine Nummer bekannt, trägst du die Nummer ein, die dran ist, oder tippst „Keine Plombe“. " +
        "Trägst du eine neue Plombe ein, zählst du ihr Fach in diesem Kurzcheck mit.",
    ),
  ],
};

export default notiz;
