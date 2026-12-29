// Stilregeln für Notizen: CLAUDE.md, Abschnitt „Release Notes".
import { absatz, type Releasenotiz } from "@/app/m/portal/_lib/neuigkeiten/typen";

const notiz: Releasenotiz = {
  modul: "lagemonitor",
  slug: "ohne-blitzer",
  datum: "2026-12-08",
  uhrzeit: "13:55",
  titel: "Keine Blitzer mehr auf der Karte",
  inhalt: [
    absatz(
      "Die festen Blitzer sind aus dem Lagemonitor verschwunden. Unter Verkehrslage schaltest du weiter den Verkehrsfluss und die Baustellen und Sperrungen.",
    ),
  ],
};

export default notiz;
