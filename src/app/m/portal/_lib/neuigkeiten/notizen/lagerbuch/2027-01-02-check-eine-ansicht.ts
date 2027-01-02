// Stilregeln für Notizen: CLAUDE.md, Abschnitt „Release Notes".
import { absatz, type Releasenotiz } from "@/app/m/portal/_lib/neuigkeiten/typen";

const notiz: Releasenotiz = {
  modul: "lagerbuch",
  slug: "check-eine-ansicht",
  datum: "2027-01-02",
  uhrzeit: "19:00",
  titel: "Check sieht angemeldet aus wie mit Karte",
  inhalt: [
    absatz(
      "Wenn du angemeldet eine Einheit prüfst, siehst du jetzt dieselbe Ansicht wie nach dem Scan der Karte, " +
        "mit dem Kurz-Check als großer Fläche. Den Voll-Check findest du dort unter „Mehr“.",
    ),
  ],
};

export default notiz;
