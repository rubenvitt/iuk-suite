// Stilregeln für Notizen: CLAUDE.md, Abschnitt „Release Notes".
import { absatz, type Releasenotiz } from "@/app/m/portal/_lib/neuigkeiten/typen";

const notiz: Releasenotiz = {
  modul: "lagerbuch",
  slug: "bund-lager-ortsetiketten",
  datum: "2026-12-09",
  uhrzeit: "17:43",
  titel: "Ortsetiketten fürs Bund-Lager",
  inhalt: [
    absatz(
      "Unter Verwaltung → Ortsetiketten bekommen jetzt auch das Bund-Lager und jeder seiner Schränke eine Karte mit Code. " +
        "Neue Schränke im Bund-Lager haben ihre Karte gleich nach dem Anlegen. " +
        "Wer eine dieser Karten scannt, landet in der Artikelliste.",
    ),
  ],
};

export default notiz;
