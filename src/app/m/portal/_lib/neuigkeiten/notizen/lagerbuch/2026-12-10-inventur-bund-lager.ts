// Stilregeln für Notizen: CLAUDE.md, Abschnitt „Release Notes".
import { absatz, type Releasenotiz } from "@/app/m/portal/_lib/neuigkeiten/typen";

const notiz: Releasenotiz = {
  modul: "lagerbuch",
  slug: "inventur-bund-lager",
  datum: "2026-12-10",
  uhrzeit: "07:46",
  titel: "Inventur im Bund-Lager",
  inhalt: [
    absatz(
      "Die Inventur hat oben denselben Umschalter wie die Bestellung. Wähle „Bund-Lager“, dann zählst du " +
        "das ganze Bund-Lager oder einen seiner Schränke und korrigierst dessen Bestand.",
    ),
  ],
};

export default notiz;
