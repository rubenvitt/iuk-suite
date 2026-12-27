// Stilregeln für Notizen: CLAUDE.md, Abschnitt „Release Notes".
import { absatz, type Releasenotiz } from "@/app/m/portal/_lib/neuigkeiten/typen";

const notiz: Releasenotiz = {
  modul: "fahrzeuge",
  slug: "motordaten-und-loeschen",
  datum: "2026-12-28",
  titel: "Motordaten erfassen und Fahrzeuge löschen",
  inhalt: [
    absatz(
      "In den technischen Daten einer Fahrzeugakte trägst du jetzt die Art des Motors, die Leistung in Kilowatt, die Türen, die Achsen und die Reifen pro Achse ein. " +
        "Du findest sie über Technische Daten bearbeiten.",
    ),
    absatz(
      "Ein Fahrzeug, das außer Dienst ist, löschst du in der Fahrzeugliste über Aktionen und Löschen. " +
        "Ein Fahrzeug im Dienst stellst du dafür zuerst außer Dienst.",
    ),
  ],
};

export default notiz;
