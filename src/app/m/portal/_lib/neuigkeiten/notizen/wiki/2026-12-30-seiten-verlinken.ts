// Stilregeln für Notizen: CLAUDE.md, Abschnitt „Release Notes".
import { absatz, type Releasenotiz } from "@/app/m/portal/_lib/neuigkeiten/typen";

const notiz: Releasenotiz = {
  modul: "wiki",
  slug: "seiten-verlinken",
  datum: "2026-12-30",
  uhrzeit: "17:30",
  titel: "Seiten verlinken, Bilder gleich beim Anlegen",
  inhalt: [
    absatz(
      "Im Wiki verlinkst du beim Bearbeiten über Seite verlinken eine andere Seite. " +
        "Bilder und PDFs fügst du schon beim Anlegen einer Seite ein und löschst sie unten auf der Seite. " +
        "Admins löschen im Papierkorb endgültig und ändern unter Bereiche mit Umbenennen auch die Adresse; die alte führt weiter ans Ziel.",
    ),
  ],
};

export default notiz;
