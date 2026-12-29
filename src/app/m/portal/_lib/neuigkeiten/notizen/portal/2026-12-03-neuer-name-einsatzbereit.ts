// Stilregeln für Notizen: CLAUDE.md, Abschnitt „Release Notes".
// Wie bei „Sammelhaus" und „IDA": die älteren Namensnotizen bleiben stehen.
import { absatz, type Releasenotiz } from "@/app/m/portal/_lib/neuigkeiten/typen";

const notiz: Releasenotiz = {
  modul: "portal",
  slug: "neuer-name-einsatzbereit",
  datum: "2026-12-03",
  uhrzeit: "13:58",
  titel: "Die Suite heißt jetzt Einsatzbereit",
  inhalt: [
    absatz(
      "Wo bisher „IDA“ stand, steht jetzt „Einsatzbereit“: auf der Anmeldung, im Menü, im Titel " +
        "der Seiten und auf Aushängen. Adressen, Lesezeichen, Anmeldung und Daten bleiben, wie sie " +
        "waren; Aushänge mit dem alten Namen gelten weiter.",
    ),
  ],
};

export default notiz;
