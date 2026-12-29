// Stilregeln für Notizen: CLAUDE.md, Abschnitt „Release Notes".
import { absatz, type Releasenotiz } from "@/app/m/portal/_lib/neuigkeiten/typen";

const notiz: Releasenotiz = {
  modul: "fahrzeuge",
  slug: "stellplaetze-ziehen",
  datum: "2026-12-29",
  uhrzeit: "14:56",
  titel: "Fahrzeuge auf ihren Stellplatz ziehen",
  inhalt: [
    absatz(
      "Unter Hallenplan ziehst du ein Fahrzeug auf seinen Stellplatz oder wählst ihn in der Fahrzeugakte. " +
        "Ein Standort kann mehrere Hallen haben, und du vergrößerst den Plan mit zwei Fingern oder dem Mausrad. " +
        "Beim Zeichnen gibt es jetzt auch Türen, Fenster, Säulen und Einrichtung.",
    ),
  ],
};

export default notiz;
