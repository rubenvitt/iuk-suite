// Stilregeln für Notizen: CLAUDE.md, Abschnitt „Release Notes".
import { absatz, type Releasenotiz } from "@/app/m/portal/_lib/neuigkeiten/typen";

const notiz: Releasenotiz = {
  modul: "lagerbuch",
  slug: "ortsetiketten-drucker",
  datum: "2027-01-02",
  uhrzeit: "15:00",
  titel: "Ortsetiketten auf dem Etikettendrucker",
  inhalt: [
    absatz(
      "Unter „Ortsetiketten“ wählst du jetzt zwischen „A4-Blatt“ und „Etikettendrucker“. " +
        "Für den Etikettendrucker speicherst du je Ort ein Bild (PNG) für ein Etikett von 62 × 100 mm, passend für die 62-mm-Rolle im Brother QL-800. " +
        "Der Code zum Abtippen steht auf beiden jetzt groß unter der Adresse.",
    ),
  ],
};

export default notiz;
