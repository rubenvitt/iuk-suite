// Stilregeln für Notizen: CLAUDE.md, Abschnitt „Release Notes".
import { absatz, type Releasenotiz } from "@/app/m/portal/_lib/neuigkeiten/typen";

const notiz: Releasenotiz = {
  modul: "lagerbuch",
  slug: "tragetasche",
  datum: "2027-01-02",
  uhrzeit: "13:00",
  titel: "Neue Umrisse für Taschen und Abrollbehälter",
  inhalt: [
    absatz(
      "Taschen gibt es jetzt auch mit den Umrissen „Rucksack offen“ (aufgeklappt, zwei Wände und die Seitentaschen) und „Tragetasche“ (ein Rechteck mit Trageband, ohne Außentaschen). " +
        "Für Fahrzeuge kommt „Abrollbehälter“ dazu. Du wechselst den Umriss unter „Anordnen“. In der Zeichnung ist jetzt jedes Fach beschriftet.",
    ),
  ],
};

export default notiz;
