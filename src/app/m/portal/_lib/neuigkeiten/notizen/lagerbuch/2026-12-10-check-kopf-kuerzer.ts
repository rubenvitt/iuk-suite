// Stilregeln für Notizen: CLAUDE.md, Abschnitt „Release Notes".
import { absatz, type Releasenotiz } from "@/app/m/portal/_lib/neuigkeiten/typen";

const notiz: Releasenotiz = {
  modul: "lagerbuch",
  slug: "check-kopf-kuerzer",
  datum: "2026-12-10",
  uhrzeit: "00:00",
  titel: "Mehr Platz zum Zählen im Check",
  inhalt: [
    absatz(
      "Im Check steht „Letzter Check“ jetzt neben der Einheit, und die Schritte oben sind schmaler. Die Anleitung " +
        "„Zähl Fach für Fach …“ erscheint nur noch beim ersten Check einer Einheit. So siehst du mehr Zeilen, " +
        "bevor du scrollen musst.",
    ),
  ],
};

export default notiz;
