// Stilregeln für Notizen: CLAUDE.md, Abschnitt „Release Notes".
import { absatz, type Releasenotiz } from "@/app/m/portal/_lib/neuigkeiten/typen";

const notiz: Releasenotiz = {
  modul: "lagerbuch",
  slug: "reihenfolge-selbst-festlegen",
  datum: "2026-12-14",
  uhrzeit: "20:26",
  titel: "Fächer und Fachinhalt in deiner Reihenfolge",
  inhalt: [
    absatz(
      "Im Fachplan legst du mit „Reihenfolge“ fest, in welcher Folge der Check die Fächer durchgeht. " +
        "In einer Vorlage oder an einem Fahrzeug ohne Vorlage ordnest du mit „Reihenfolge“ auch, was in einem Fach " +
        "nacheinander kommt; Fahrzeuge mit Vorlage übernehmen das.",
    ),
  ],
};

export default notiz;
