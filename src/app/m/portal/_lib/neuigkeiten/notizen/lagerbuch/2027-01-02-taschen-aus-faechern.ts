// Stilregeln für Notizen: CLAUDE.md, Abschnitt „Release Notes".
import { absatz, type Releasenotiz } from "@/app/m/portal/_lib/neuigkeiten/typen";

const notiz: Releasenotiz = {
  modul: "lagerbuch",
  slug: "taschen-aus-faechern",
  datum: "2027-01-02",
  uhrzeit: "12:00",
  titel: "Aus mehreren Fächern eine Tasche machen",
  inhalt: [
    absatz(
      "In der Verwaltung eines Fahrzeugs wählst du über „Fächer verschieben“ mehrere Fächer aus und machst daraus eine neue Tasche, der Inhalt kommt mit. " +
        "Auf demselben Weg schiebst du Fächer in eine andere Tasche oder zurück ans Fahrzeug.",
    ),
  ],
};

export default notiz;
