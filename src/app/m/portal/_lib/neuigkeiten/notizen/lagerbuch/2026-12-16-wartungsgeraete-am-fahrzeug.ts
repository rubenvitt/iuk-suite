// Stilregeln für Notizen: CLAUDE.md, Abschnitt „Release Notes".
import { absatz, type Releasenotiz } from "@/app/m/portal/_lib/neuigkeiten/typen";

const notiz: Releasenotiz = {
  modul: "lagerbuch",
  slug: "wartungsgeraete-am-fahrzeug",
  datum: "2026-12-16",
  uhrzeit: "08:10",
  titel: "Geräte aus der Wartung am Fahrzeug",
  inhalt: [
    absatz(
      "Geräte, die nur in der Gerätewartung stehen, zeigt das Fahrzeug unter „Bestand & Verfall“ jetzt mit ihrem Fach. " +
        "So siehst du, was wo lagert. Ändern kannst du sie weiterhin nur in der Gerätewartung.",
    ),
  ],
};

export default notiz;
