// Stilregeln für Notizen: CLAUDE.md, Abschnitt „Release Notes".
import { absatz, type Releasenotiz } from "@/app/m/portal/_lib/neuigkeiten/typen";

const notiz: Releasenotiz = {
  modul: "lagerbuch",
  slug: "packung-und-stueck",
  datum: "2026-12-07",
  uhrzeit: "23:01",
  titel: "Packung und Stück beim Zählen",
  inhalt: [
    absatz(
      "Hat ein Artikel eine Packung, legt beim Zählen ein Knopf wie „+1 Dose“ eine ganze Packung auf den Zähler. " +
        "In der Verwaltung stellst du einen Artikel unter „Stammdaten“ mit „Auf Stück umstellen“ auf Stück um, " +
        "Bestand und Soll werden dabei umgerechnet. Die Einheit wählst du aus einer Liste oder tippst sie ein.",
    ),
  ],
};

export default notiz;
