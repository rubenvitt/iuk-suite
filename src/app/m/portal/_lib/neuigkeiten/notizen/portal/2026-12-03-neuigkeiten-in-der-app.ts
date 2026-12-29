// Stilregeln für Notizen: CLAUDE.md, Abschnitt „Release Notes".
import { absatz, type Releasenotiz } from "@/app/m/portal/_lib/neuigkeiten/typen";

const notiz: Releasenotiz = {
  modul: "portal",
  slug: "neuigkeiten-in-der-app",
  datum: "2026-12-03",
  uhrzeit: "14:17",
  titel: "Neuigkeiten stehen in der App",
  inhalt: [
    absatz(
      "Gibt es in einer App etwas Neues, das du noch nicht gelesen hast, steht oben „Neu in …“. " +
        "Tipp darauf, um es aufzuklappen. Danach oder mit dem Kreuz verschwindet die Zeile.",
    ),
  ],
};

export default notiz;
