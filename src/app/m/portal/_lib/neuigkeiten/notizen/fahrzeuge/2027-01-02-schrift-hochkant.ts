// Stilregeln für Notizen: CLAUDE.md, Abschnitt „Release Notes".
import { absatz, type Releasenotiz } from "@/app/m/portal/_lib/neuigkeiten/typen";

const notiz: Releasenotiz = {
  modul: "fahrzeuge",
  slug: "schrift-hochkant",
  datum: "2027-01-02",
  uhrzeit: "18:00",
  titel: "Schmale Stellplätze hochkant beschriftet",
  inhalt: [
    absatz(
      "Im Hallenplan steht die Schrift auf schmalen Stellplätzen jetzt hochkant. " +
        "Unter „Grundriss bearbeiten“ stellst du sie am Stellplatz bei „Schrift“ fest auf quer oder hochkant.",
    ),
  ],
};

export default notiz;
