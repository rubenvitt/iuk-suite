// Stilregeln für Notizen: CLAUDE.md, Abschnitt „Release Notes".
// Zielgruppe: die Einsatzbuch-Verwaltung (switcherGroupSources: ["access"]).
import { absatz, type Releasenotiz } from "@/app/m/portal/_lib/neuigkeiten/typen";

const notiz: Releasenotiz = {
  modul: "einsatzbuch",
  slug: "strassen-zur-plz",
  datum: "2026-12-19",
  uhrzeit: "09:20",
  titel: "Desktop-App: Straßen zur Postleitzahl",
  inhalt: [
    absatz(
      "Im Formular steht unter „Zeit und Einsatzort“ zuerst die PLZ, vorbelegt mit 29525. " +
        "Beim Tippen der Straße schlägt die App die Straßen dieser PLZ vor und trägt den Ort dazu ein.",
    ),
  ],
};

export default notiz;
