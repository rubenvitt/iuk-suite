// Stilregeln für Notizen: CLAUDE.md, Abschnitt „Release Notes".
import { absatz, type Releasenotiz } from "@/app/m/portal/_lib/neuigkeiten/typen";

const notiz: Releasenotiz = {
  modul: "fahrzeuge",
  slug: "fahrzeugliste-als-excel",
  datum: "2026-12-28",
  uhrzeit: "17:56",
  titel: "Fahrzeugliste als Excel",
  inhalt: [
    absatz(
      "In der Fahrzeugliste lädst du über Excel herunterladen alle Fahrzeuge mit ihren technischen Daten und den nächsten Terminen für HU, UVV und Service herunter.",
    ),
    absatz(
      "Hast du einen KI-Assistenten mit der Suite verbunden, liest er jetzt auch die Fahrzeuge, ihre Akten und was bei ihnen ansteht.",
    ),
  ],
};

export default notiz;
