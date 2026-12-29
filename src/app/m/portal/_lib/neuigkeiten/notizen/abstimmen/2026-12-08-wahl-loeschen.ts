// Stilregeln für Notizen: CLAUDE.md, Abschnitt „Release Notes".
import { absatz, type Releasenotiz } from "@/app/m/portal/_lib/neuigkeiten/typen";

const notiz: Releasenotiz = {
  modul: "abstimmen",
  slug: "wahl-loeschen",
  datum: "2026-12-08",
  uhrzeit: "23:59",
  titel: "Wahlen löschen",
  inhalt: [
    absatz(
      "Einen Entwurf oder eine ausgezählte Wahl löschst du unten auf ihrer Seite mit Wahl löschen. Nach der Auszählung verschwindet dabei auch das Ergebnis, lade vorher das Ergebnisbild herunter oder halte es im Protokoll fest.",
    ),
  ],
};

export default notiz;
