// Stilregeln für Notizen: CLAUDE.md, Abschnitt „Release Notes".
import { absatz, type Releasenotiz } from "@/app/m/portal/_lib/neuigkeiten/typen";

const notiz: Releasenotiz = {
  modul: "fahrzeuge",
  slug: "hallentafel-einstellen",
  datum: "2026-12-30",
  uhrzeit: "09:00",
  titel: "Hallentafel für den Bildschirm einstellen",
  inhalt: [
    absatz(
      "Was ein Bildschirm in der Halle zeigt, stellst du jetzt unter Fahrzeugtafel bei seinem Link ein. " +
        "Wählst du mehrere Ansichten, wechseln sie sich ab. Die Knöpfe auf der Tafel sind weg, und nach einem Update lädt sie selbst neu.",
    ),
  ],
};

export default notiz;
