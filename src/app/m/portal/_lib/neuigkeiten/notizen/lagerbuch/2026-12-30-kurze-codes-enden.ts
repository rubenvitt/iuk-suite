// Stilregeln für Notizen: CLAUDE.md, Abschnitt „Release Notes".
import { absatz, type Releasenotiz } from "@/app/m/portal/_lib/neuigkeiten/typen";

const notiz: Releasenotiz = {
  modul: "lagerbuch",
  slug: "kurze-codes-enden",
  datum: "2026-12-30",
  uhrzeit: "18:00",
  titel: "Kurze Zugangscodes gelten bis 31. Januar 2027",
  inhalt: [
    absatz(
      "Zugangscodes mit sechs Ziffern lassen sich nach dem 31. Januar 2027 nicht mehr einlösen. " +
        "In der Verwaltung unter Zugangscodes siehst du, welche das sind; lange Codes gelten weiter.",
    ),
  ],
};

export default notiz;
