// Stilregeln für Notizen: CLAUDE.md, Abschnitt „Release Notes".
import { absatz, type Releasenotiz } from "@/app/m/portal/_lib/neuigkeiten/typen";

const notiz: Releasenotiz = {
  modul: "lagerbuch",
  slug: "bund-lager",
  datum: "2026-12-07",
  uhrzeit: "23:20",
  titel: "Bund-Lager für die Bund-KTWs",
  inhalt: [
    absatz(
      "Neben dem Handlager gibt es jetzt das Bund-Lager. An der Einheit stellst du unter „Versorgt aus“ ein, " +
        "woraus der Check nachfüllt; zu viel bleibt dann an Bord. Fach, Mindestmenge und Umbuchen stehen unter " +
        "„Bund-Lager“, Bestellung und Lagerorte haben oben einen Umschalter.",
    ),
  ],
};

export default notiz;
