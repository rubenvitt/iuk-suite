// Stilregeln für Notizen: CLAUDE.md, Abschnitt „Release Notes".
import { absatz, type Releasenotiz } from "@/app/m/portal/_lib/neuigkeiten/typen";

const notiz: Releasenotiz = {
  modul: "wiki",
  slug: "gruppen-im-wiki",
  datum: "2026-12-29",
  uhrzeit: "09:05",
  titel: "Gruppen im Wiki",
  inhalt: [
    absatz(
      "Wer einen Bereich lesen und schreiben darf, regelt das Wiki jetzt über eigene Gruppen. " +
        "Als Admin legst du sie unter Verwaltung → Gruppen an, nimmst Personen auf und wählst sie danach im Zugriff eines Bereichs.",
    ),
  ],
};

export default notiz;
