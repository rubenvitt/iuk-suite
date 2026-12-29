// Stilregeln für Notizen: CLAUDE.md, Abschnitt „Release Notes".
import { absatz, type Releasenotiz } from "@/app/m/portal/_lib/neuigkeiten/typen";

const notiz: Releasenotiz = {
  modul: "lagerbuch",
  slug: "zaehlen-und-auffuellen",
  datum: "2026-12-06",
  uhrzeit: "15:37",
  titel: "Zählen und Auffüllen Fach für Fach",
  inhalt: [
    absatz(
      "Im Check zählst du jetzt ein Fach und tippst auf „Fach gezählt“. Dann siehst du, was in diesem Fach fehlt " +
        "und aus welchem Handlager-Fach es kommt, füllst es gleich auf und tippst auf „Fach fertig“. " +
        "Mit „Später holen“ landet das Fehlende auf der Holliste am Ende, sortiert nach Handlager-Fach.",
    ),
  ],
};

export default notiz;
