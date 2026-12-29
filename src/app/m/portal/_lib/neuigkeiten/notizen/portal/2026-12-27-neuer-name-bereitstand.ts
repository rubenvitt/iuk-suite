// Stilregeln für Notizen: CLAUDE.md, Abschnitt „Release Notes".
// Wie bei „Sammelhaus", „IDA" und „Einsatzbereit": die älteren Namensnotizen bleiben stehen.
import { absatz, type Releasenotiz } from "@/app/m/portal/_lib/neuigkeiten/typen";

const notiz: Releasenotiz = {
  modul: "portal",
  slug: "neuer-name-bereitstand",
  datum: "2026-12-27",
  uhrzeit: "21:56",
  titel: "Die Suite heißt jetzt Bereitstand",
  inhalt: [
    absatz(
      "Wo bisher „Einsatzbereit“ stand, steht jetzt „Bereitstand“: auf der Anmeldung, im Menü, im Titel " +
        "der Seiten und auf Aushängen. Adressen, Lesezeichen, Anmeldung und Daten bleiben, wie sie " +
        "waren; Aushänge mit dem alten Namen gelten weiter.",
    ),
  ],
};

export default notiz;
