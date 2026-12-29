// Stilregeln für Notizen: CLAUDE.md, Abschnitt „Release Notes".
import { absatz, type Releasenotiz } from "@/app/m/portal/_lib/neuigkeiten/typen";

const notiz: Releasenotiz = {
  modul: "radio",
  slug: "fahrzeuge-fuer-lifeline-hub",
  datum: "2026-12-09",
  uhrzeit: "23:36",
  titel: "Fahrzeuge für Lifeline Hub",
  inhalt: [
    absatz(
      "„Fahrzeuge für Lifeline Hub“ unter Verwaltung → Geräte lädt die aktiven Fahrzeuge als Excel-Datei, " +
        "mit OPTA und ISSI, wenn genau ein Fahrzeugfunkgerät („Fahrzeugfunk“ oder „MRT“) am Fahrzeug hängt. " +
        "In Lifeline Hub liest du sie unter Stammdaten → Fahrzeuge mit „Stammdaten einlesen“ ein.",
    ),
  ],
};

export default notiz;
