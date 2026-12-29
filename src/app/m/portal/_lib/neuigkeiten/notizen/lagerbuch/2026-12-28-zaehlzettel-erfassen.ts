// Stilregeln für Notizen: CLAUDE.md, Abschnitt „Release Notes".
import { absatz, type Releasenotiz } from "@/app/m/portal/_lib/neuigkeiten/typen";

const notiz: Releasenotiz = {
  modul: "lagerbuch",
  slug: "zaehlzettel-erfassen",
  datum: "2026-12-28",
  uhrzeit: "00:01",
  titel: "Zählzettel vom Papier erfassen",
  inhalt: [
    absatz(
      "Unter „Zählung erfassen“ tippst du einen Zählzettel ab: Fahrzeug wählen, Artikel und Anzahl eingeben, Enter. " +
        "Daneben siehst du, was vom Lagerbuch abweicht, und entscheidest je Zeile, ob sich das Soll ändert oder ein neuer Artikel angelegt wird.",
    ),
  ],
};

export default notiz;
