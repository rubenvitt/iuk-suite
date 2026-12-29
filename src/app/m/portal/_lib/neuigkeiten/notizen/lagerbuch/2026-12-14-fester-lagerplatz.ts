// Stilregeln für Notizen: CLAUDE.md, Abschnitt „Release Notes".
import { absatz, type Releasenotiz } from "@/app/m/portal/_lib/neuigkeiten/typen";

const notiz: Releasenotiz = {
  modul: "lagerbuch",
  slug: "fester-lagerplatz",
  datum: "2026-12-14",
  uhrzeit: "20:26",
  titel: "Fester Lagerplatz und Nachfüllplatz",
  inhalt: [
    absatz(
      "Am Artikel trägst du unter „Stammdaten“ zum Fach auch Schrank und Ebene ein, dazu einen Nachfüllplatz. " +
        "Im Check und auf der Holliste steht dann, wo du holst, und reicht es dort nicht, wo der Rest liegt. " +
        "Für das Bund-Lager geht das über „Platz und Mindestmenge“.",
    ),
  ],
};

export default notiz;
