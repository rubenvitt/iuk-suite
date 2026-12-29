// Stilregeln für Notizen: CLAUDE.md, Abschnitt „Release Notes".
import { absatz, type Releasenotiz } from "@/app/m/portal/_lib/neuigkeiten/typen";

const notiz: Releasenotiz = {
  modul: "wiki",
  slug: "datei-ersetzen",
  datum: "2026-12-29",
  uhrzeit: "14:20",
  titel: "Neue Version, gleiche Adresse",
  inhalt: [
    absatz(
      "Ein PDF oder Bild im Wiki kannst du jetzt ersetzen: Öffne die Seite und tippe unter Dateien auf Neue Version. " +
        "Die Adresse bleibt gleich, auch die ohne Anmeldung, ein gedruckter QR-Code führt also immer zur aktuellen Version.",
    ),
  ],
};

export default notiz;
