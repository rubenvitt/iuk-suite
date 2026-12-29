// Stilregeln für Notizen: CLAUDE.md, Abschnitt „Release Notes".
import { absatz, type Releasenotiz } from "@/app/m/portal/_lib/neuigkeiten/typen";

const notiz: Releasenotiz = {
  modul: "portal",
  slug: "wartungshinweis",
  datum: "2026-12-06",
  uhrzeit: "11:40",
  titel: "Hinweis vor Wartungsarbeiten",
  inhalt: [
    absatz(
      "Steht eine Wartung an, zeigt jede App unten einen Hinweis. Mit dem Kreuz schließt du ihn. " +
        "Ein- und ausschalten lässt er sich im Portal unter „Dienste verwalten“, Abschnitt „Wartungshinweis“.",
    ),
  ],
};

export default notiz;
