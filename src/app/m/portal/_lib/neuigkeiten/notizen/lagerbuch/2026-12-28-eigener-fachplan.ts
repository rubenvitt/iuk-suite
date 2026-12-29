// Stilregeln für Notizen: CLAUDE.md, Abschnitt „Release Notes".
import { absatz, type Releasenotiz } from "@/app/m/portal/_lib/neuigkeiten/typen";

const notiz: Releasenotiz = {
  modul: "lagerbuch",
  slug: "eigener-fachplan",
  datum: "2026-12-28",
  uhrzeit: "00:02",
  titel: "Eigener Fachplan für ein Fahrzeug",
  inhalt: [
    absatz(
      "Ein Fahrzeug kann jetzt einen eigenen Fachplan haben. Am Fahrzeug unter „Fachplan“ wählst du „Eigenen Plan anlegen“ " +
        "und startest mit dem gemeinsamen Plan, mit den Fächern des Fahrzeugs oder leer. Danach änderst du Fächer, Lage und Reihenfolge nur für dieses Fahrzeug.",
    ),
  ],
};

export default notiz;
