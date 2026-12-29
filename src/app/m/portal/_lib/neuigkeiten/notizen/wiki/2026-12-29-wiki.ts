// Stilregeln für Notizen: CLAUDE.md, Abschnitt „Release Notes".
import { absatz, type Releasenotiz } from "@/app/m/portal/_lib/neuigkeiten/typen";

const notiz: Releasenotiz = {
  modul: "wiki",
  slug: "wiki",
  datum: "2026-12-29",
  uhrzeit: "00:00",
  titel: "Das Wiki ist da",
  inhalt: [
    absatz(
      "Anleitungen und Nachschlagewissen stehen jetzt in der App Wiki, geordnet in Bereichen mit Seiten und Unterseiten. " +
        "Du schreibst in Markdown mit Vorschau daneben, jede Fassung bleibt im Verlauf, und mit Strg+K suchst du über alle Seiten.",
    ),
    absatz(
      "Einen ganzen Bereich kannst du über einen Freigabelink ohne Anmeldung lesbar machen, zum Beispiel für Gäste oder andere Einheiten.",
    ),
  ],
};

export default notiz;
