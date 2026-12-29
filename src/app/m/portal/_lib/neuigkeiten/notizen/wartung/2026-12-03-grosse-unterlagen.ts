// Stilregeln für Notizen: CLAUDE.md, Abschnitt „Release Notes".
import { absatz, type Releasenotiz } from "@/app/m/portal/_lib/neuigkeiten/typen";

const notiz: Releasenotiz = {
  modul: "wartung",
  slug: "grosse-unterlagen",
  datum: "2026-12-03",
  uhrzeit: "18:59",
  titel: "Größere Unterlagen am Gerät",
  inhalt: [
    absatz(
      "Unter Unterlagen hängst du jetzt Anleitungen und Handbücher bis 200 MB an ein Gerät. " +
        "Während eine große Datei hochlädt, zeigt das Fenster, wie weit sie ist.",
    ),
  ],
};

export default notiz;
