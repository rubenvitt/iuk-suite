// Stilregeln für Notizen: CLAUDE.md, Abschnitt „Release Notes".
import { absatz, type Releasenotiz } from "@/app/m/portal/_lib/neuigkeiten/typen";

const notiz: Releasenotiz = {
  modul: "fahrzeuge",
  slug: "fuhrparkcheck",
  datum: "2026-12-29",
  uhrzeit: "10:38",
  titel: "Fuhrparkcheck alle sechs Monate",
  inhalt: [
    absatz(
      "In der Akte gibt es die Karte Fuhrparkcheck mit letztem Abschluss und nächstem Termin. " +
        "Unter Eigene Prüfpunkte ergänzt du, was nur an diesem Fahrzeug geprüft wird, etwa die Ladebordwand. " +
        "Fällige Checks, ungeklärte Fahrzeuge und Meldungen ohne Zuständigkeit stehen über der Fahrzeugliste.",
    ),
  ],
};

export default notiz;
