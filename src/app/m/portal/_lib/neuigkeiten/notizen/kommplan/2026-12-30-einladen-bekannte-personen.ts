// Stilregeln für Notizen: CLAUDE.md, Abschnitt „Release Notes".
// Zielgruppe: Zugangs- und Admin-Gruppe der Kommunikationspläne (switcherGroupSources: ["access", "admin"]).
import { absatz, type Releasenotiz } from "@/app/m/portal/_lib/neuigkeiten/typen";

const notiz: Releasenotiz = {
  modul: "kommplan",
  slug: "einladen-bekannte-personen",
  datum: "2026-12-30",
  uhrzeit: "17:30",
  titel: "Einladen, wer die Pläne schon kennt",
  inhalt: [
    absatz(
      "Unter „Zum Bearbeiten einladen“ findest du jetzt nur noch Personen, die die Kommunikationspläne schon einmal geöffnet haben. " +
        "Fehlt jemand, bitte die Person, die App einmal zu öffnen. " +
        "Wer die Kommunikationspläne verwaltet, findet weiterhin alle.",
    ),
  ],
};

export default notiz;
