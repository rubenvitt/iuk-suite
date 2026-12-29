// Stilregeln für Notizen: CLAUDE.md, Abschnitt „Release Notes".
import { absatz, type Releasenotiz } from "@/app/m/portal/_lib/neuigkeiten/typen";

const notiz: Releasenotiz = {
  modul: "lagerbuch",
  slug: "faecher-mit-lage",
  datum: "2026-12-06",
  uhrzeit: "11:04",
  titel: "Fächer mit Lage am Fahrzeug",
  inhalt: [
    absatz(
      "Unter „Fachpläne“ legst du fest, auf welcher Seite des Fahrzeugs welches Fach liegt. " +
        "Der Check führt dich dann einmal um das Fahrzeug: links nach hinten, Heck, rechts nach vorn, innen und zuletzt Tragbares. " +
        "Geräte und Flaschen auf einer Einheit brauchen jetzt ein Fach.",
    ),
  ],
};

export default notiz;
