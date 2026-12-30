// Stilregeln für Notizen: CLAUDE.md, Abschnitt „Release Notes".
import { absatz, type Releasenotiz } from "@/app/m/portal/_lib/neuigkeiten/typen";

const notiz: Releasenotiz = {
  modul: "fahrzeuge",
  slug: "tore-und-tueren",
  datum: "2026-12-30",
  uhrzeit: "08:30",
  titel: "Tore benennen und Türen drehen",
  inhalt: [
    absatz(
      "Im Hallenplan gibst du einem Tor unter Grundriss bearbeiten einen Namen, er steht dann im Plan und auf der Hallentafel. " +
        "Mit Drehen legst du fest, an welcher Seite eine Tür angeschlagen ist und ob sie nach innen oder außen aufgeht.",
    ),
  ],
};

export default notiz;
