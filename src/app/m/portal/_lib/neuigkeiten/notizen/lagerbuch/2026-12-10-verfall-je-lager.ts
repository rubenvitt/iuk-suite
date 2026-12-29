// Stilregeln für Notizen: CLAUDE.md, Abschnitt „Release Notes".
import { absatz, type Releasenotiz } from "@/app/m/portal/_lib/neuigkeiten/typen";

const notiz: Releasenotiz = {
  modul: "lagerbuch",
  slug: "verfall-je-lager",
  datum: "2026-12-10",
  uhrzeit: "07:35",
  titel: "Verfall auch im Bund-Lager",
  inhalt: [
    absatz(
      "Unter „Verfall“ wählst du oben zwischen Handlager und Bund-Lager. Die Liste zeigt dann die Chargen dieses " +
        "Lagers, und „aussondern“ bucht sie dort aus.",
    ),
  ],
};

export default notiz;
