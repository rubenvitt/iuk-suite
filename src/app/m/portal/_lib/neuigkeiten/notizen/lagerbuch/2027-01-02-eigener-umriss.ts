// Stilregeln für Notizen: CLAUDE.md, Abschnitt „Release Notes".
import { absatz, type Releasenotiz } from "@/app/m/portal/_lib/neuigkeiten/typen";

const notiz: Releasenotiz = {
  modul: "lagerbuch",
  slug: "eigener-umriss",
  datum: "2027-01-02",
  uhrzeit: "14:00",
  titel: "Eigener Umriss",
  inhalt: [
    absatz(
      "Passt keiner der Umrisse, zeichnest du in der Verwaltung unter „Anordnen“ und „Eigener Umriss“ selbst einen, für Fahrzeuge und Taschen. " +
        "Er besteht aus Rechtecken, die du ziehst und an der Ecke größer machst. Die Fächer bleiben, wo sie sind.",
    ),
  ],
};

export default notiz;
