// Stilregeln für Notizen: CLAUDE.md, Abschnitt „Release Notes".
import { absatz, type Releasenotiz } from "@/app/m/portal/_lib/neuigkeiten/typen";

const notiz: Releasenotiz = {
  modul: "fahrzeuge",
  slug: "mangel-melden",
  datum: "2026-12-29",
  uhrzeit: "10:22",
  titel: "Mangel am Fahrzeug melden",
  inhalt: [
    absatz(
      "Mit Mangel melden tippst du an, was am Fahrzeug kaputt ist, und schickst mehrere Punkte zusammen ab, auch nach dem Scan des QR-Codes am Fahrzeug. " +
        "Unter Meldungen legst du unter Mangel melden ohne Anmeldung einen QR-Code für die Halle an.",
    ),
  ],
};

export default notiz;
