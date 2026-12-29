// Stilregeln für Notizen: CLAUDE.md, Abschnitt „Release Notes".
import { absatz, type Releasenotiz } from "@/app/m/portal/_lib/neuigkeiten/typen";

const notiz: Releasenotiz = {
  modul: "lagerbuch",
  slug: "plombe-deckt-nichts-ab",
  datum: "2026-12-08",
  uhrzeit: "10:20",
  titel: "Eine Plombe verplombt kein Fach mehr",
  inhalt: [
    absatz(
      "Im Kurzcheck liest du jede Plombe weiter ab, gezählt wird aber unabhängig davon: Was neben einer Plombe im Fach " +
        "liegt, kann in der Stichprobe stehen, und eine fehlende oder neue Plombe zieht kein ganzes Fach mehr nach. " +
        "In der Verwaltung trägst du eine neue Plombennummer ein, ohne vorher das Fach zu zählen.",
    ),
  ],
};

export default notiz;
