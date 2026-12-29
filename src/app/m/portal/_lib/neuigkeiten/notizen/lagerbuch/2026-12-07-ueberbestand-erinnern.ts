// Stilregeln für Notizen: CLAUDE.md, Abschnitt „Release Notes".
import { absatz, type Releasenotiz } from "@/app/m/portal/_lib/neuigkeiten/typen";

const notiz: Releasenotiz = {
  modul: "lagerbuch",
  slug: "ueberbestand-erinnern",
  datum: "2026-12-07",
  uhrzeit: "19:18",
  titel: "Erinnerung an zu viel an Bord",
  inhalt: [
    absatz(
      "Bleibt nach einem Check etwas zu viel in einem Fach, merkt sich dein Telefon das zwei Tage lang. " +
        "Unter „Zu viel an Bord“ siehst du es auf der Startseite, bis du „Erledigt“ tippst, und im nächsten Check " +
        "steht es nach „Fach gezählt“ am Fach. Bei „aufgefüllt“ darfst du jetzt auch mehr eintragen, als gefehlt hat.",
    ),
  ],
};

export default notiz;
