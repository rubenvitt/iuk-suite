// Stilregeln für Notizen: CLAUDE.md, Abschnitt „Release Notes".
import { absatz, type Releasenotiz } from "@/app/m/portal/_lib/neuigkeiten/typen";

const notiz: Releasenotiz = {
  modul: "lagerbuch",
  slug: "verwaltung-nach-faechern",
  datum: "2027-01-01",
  uhrzeit: "20:00",
  titel: "Fahrzeuge Fach für Fach einrichten",
  inhalt: [
    absatz(
      "Die Verwaltung hat noch fünf Bereiche: Heute, Fahrzeuge, Lager, Geräte und Verlauf, dazu Einrichten. " +
        "Auf der Seite eines Fahrzeugs oder einer Tasche tippst du ein Fach an und legst dort Material, Geräte und Plomben ab. " +
        "Die Vorlagen stehen jetzt unter Fahrzeuge.",
    ),
  ],
};

export default notiz;
