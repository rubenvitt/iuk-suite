// Stilregeln für Notizen: CLAUDE.md, Abschnitt „Release Notes".
import { absatz, type Releasenotiz } from "@/app/m/portal/_lib/neuigkeiten/typen";

const notiz: Releasenotiz = {
  modul: "fahrzeuge",
  slug: "hallentafel-blaettert",
  datum: "2026-12-22",
  uhrzeit: "15:54",
  titel: "Hallentafel blättert selbst",
  inhalt: [
    absatz(
      "Passen nicht alle Fahrzeuge auf den Bildschirm, zeigt die Hallentafel so viele, wie hineinpassen, und wechselt alle 15 Sekunden zur nächsten Seite. " +
        "Fahrzeuge, die außer Dienst sind, stehen jetzt ebenfalls auf der Tafel, am Ende der Liste und mit der Marke Nicht einsatzbereit.",
    ),
  ],
};

export default notiz;
