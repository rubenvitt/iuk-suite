// Stilregeln für Notizen: CLAUDE.md, Abschnitt „Release Notes".
import { absatz, type Releasenotiz } from "@/app/m/portal/_lib/neuigkeiten/typen";

const notiz: Releasenotiz = {
  modul: "fahrzeuge",
  slug: "hallenplan",
  datum: "2026-12-29",
  uhrzeit: "11:12",
  titel: "Hallenplan mit Stellplätzen",
  inhalt: [
    absatz(
      "Unter Hallenplan zeichnest du je Standort den Grundriss der Fahrzeughalle und stellst Fahrzeuge auf ihre Stellplätze. " +
        "Ist ein Fahrzeug laut Akte zu lang, zu breit oder zu hoch, steht das am Platz. " +
        "Die Hallentafel zeigt den Grundriss oben über Halle und den Namen des Standorts.",
    ),
  ],
};

export default notiz;
