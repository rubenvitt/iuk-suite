// Stilregeln für Notizen: CLAUDE.md, Abschnitt „Release Notes".
import { absatz, type Releasenotiz } from "@/app/m/portal/_lib/neuigkeiten/typen";

const notiz: Releasenotiz = {
  modul: "lagerbuch",
  slug: "verwaltung-nach-faechern",
  datum: "2027-01-01",
  uhrzeit: "21:00",
  titel: "Neue Verwaltung im Lagerbuch",
  inhalt: [
    absatz(
      "Die Verwaltung hat noch fünf Bereiche: Heute, Fahrzeuge, Lager, Geräte und Verlauf, dazu Einrichten. " +
        "Heute zeigt, was zu tun ist. Auf der Seite eines Fahrzeugs oder einer Tasche tippst du ein Fach an und legst dort Material, Geräte und Plomben ab. " +
        "Die Vorlagen stehen jetzt unter Fahrzeuge, Blutzucker und Sauerstoff unter Geräte.",
    ),
  ],
};

export default notiz;
