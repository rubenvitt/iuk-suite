// Stilregeln für Notizen: CLAUDE.md, Abschnitt „Release Notes".
import { absatz, type Releasenotiz } from "@/app/m/portal/_lib/neuigkeiten/typen";

const notiz: Releasenotiz = {
  modul: "lagerbuch",
  slug: "geraete-im-fach",
  datum: "2026-12-28",
  uhrzeit: "00:02",
  titel: "Geräte im Check direkt im Fach",
  inhalt: [
    absatz(
      "Im Check prüfst du ein Gerät jetzt beim Zählen in seinem Fach, also dort, wo es liegt. " +
        "Nur Geräte ohne Fach stehen noch im Schritt „Geräte“. Das Fach legst du am Gerät fest.",
    ),
  ],
};

export default notiz;
