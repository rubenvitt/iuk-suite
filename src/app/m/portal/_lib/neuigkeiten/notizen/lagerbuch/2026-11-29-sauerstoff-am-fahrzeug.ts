// Stilregeln für Notizen: CLAUDE.md, Abschnitt „Release Notes".
import { absatz, type Releasenotiz } from "@/app/m/portal/_lib/neuigkeiten/typen";

const notiz: Releasenotiz = {
  modul: "lagerbuch",
  slug: "sauerstoff-am-fahrzeug",
  datum: "2026-11-29",
  uhrzeit: "21:33",
  titel: "Sauerstoff am Fahrzeug",
  inhalt: [
    absatz(
      "Unter Fahrzeuge & Taschen hat jede Einheit jetzt den Reiter Sauerstoff: dort siehst du ihre Flaschen " +
        "mit Druck, Füllstand und wann zuletzt gemessen wurde. Ist ein Wechsel fällig, zeigt das Fahrzeug es " +
        "schon oben in den Kennzahlen.",
    ),
  ],
};

export default notiz;
