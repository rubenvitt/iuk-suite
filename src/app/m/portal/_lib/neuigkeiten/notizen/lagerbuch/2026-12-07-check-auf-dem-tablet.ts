// Stilregeln für Notizen: CLAUDE.md, Abschnitt „Release Notes".
import { absatz, type Releasenotiz } from "@/app/m/portal/_lib/neuigkeiten/typen";

const notiz: Releasenotiz = {
  modul: "lagerbuch",
  slug: "check-auf-dem-tablet",
  datum: "2026-12-07",
  uhrzeit: "21:38",
  titel: "Der Check auf dem Tablet",
  inhalt: [
    absatz(
      "Auf dem Tablet stehen beim Zählen links alle Fächer mit ihrem Stand; tippst du eins an, klappt es auf. " +
        "Hältst du das Tablet quer, steht „Weiterzählen“ oben über den Fächern, hochkant als Leiste am unteren Rand. " +
        "Der Kopf mit Sitzung und Restzeit braucht jetzt auch am Telefon nur noch zwei schmale Zeilen.",
    ),
  ],
};

export default notiz;
