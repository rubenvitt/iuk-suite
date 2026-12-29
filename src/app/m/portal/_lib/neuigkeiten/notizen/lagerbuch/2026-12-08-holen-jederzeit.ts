// Stilregeln für Notizen: CLAUDE.md, Abschnitt „Release Notes".
import { absatz, type Releasenotiz } from "@/app/m/portal/_lib/neuigkeiten/typen";

const notiz: Releasenotiz = {
  modul: "lagerbuch",
  slug: "holen-jederzeit",
  datum: "2026-12-08",
  uhrzeit: "10:20",
  titel: "„Holen“ jederzeit im Check",
  inhalt: [
    absatz(
      "Im Check gibt es jetzt den Knopf „Holen“: Er zeigt alles, was in den schon gezählten Fächern noch fehlt, " +
        "sortiert nach Handlager-Fach und mit dem Fach, in das es gehört. „Später holen“ entfällt: Du tippst auf " +
        "„Fach fertig“, und was offen bleibt, steht von selbst auf der Liste.",
    ),
  ],
};

export default notiz;
