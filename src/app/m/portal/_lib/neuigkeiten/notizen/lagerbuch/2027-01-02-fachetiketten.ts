// Stilregeln für Notizen: CLAUDE.md, Abschnitt „Release Notes".
import { absatz, type Releasenotiz } from "@/app/m/portal/_lib/neuigkeiten/typen";

const notiz: Releasenotiz = {
  modul: "lagerbuch",
  slug: "fachetiketten",
  datum: "2027-01-02",
  uhrzeit: "15:30",
  titel: "Etiketten für die Fächer eines Fahrzeugs",
  inhalt: [
    absatz(
      "Am Fahrzeug findest du unter „Weitere Aktionen“ den Punkt „Fachetiketten drucken“. " +
        "Du bekommst je Fach ein Bild (PNG) für ein Etikett von 37 × 23,8 mm, auf dem nur der Name steht, und speicherst alle oder nur die ausgewählten.",
    ),
  ],
};

export default notiz;
