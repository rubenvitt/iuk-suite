// Stilregeln für Notizen: CLAUDE.md, Abschnitt „Release Notes".
import { absatz, type Releasenotiz } from "@/app/m/portal/_lib/neuigkeiten/typen";

const notiz: Releasenotiz = {
  modul: "wartung",
  slug: "wartungsplaene",
  datum: "2026-12-30",
  uhrzeit: "18:00",
  titel: "Ein Wartungsplan je Geräteart",
  inhalt: [
    absatz(
      "Unter Wartungspläne stehen die Schritte jetzt in Spalten: jedes Vierteljahr, jedes Halbjahr, jedes Jahr. Du ziehst sie " +
        "dorthin, wo sie hingehören, und was zur selben Zeit fällig ist, machst du in einem Termin.",
    ),
    absatz(
      "Für Computer, Drucker, Medizinprodukte, Feuerlöscher und mehr gibt es Vorlagen, eigene Pläne kopierst du. Prüfarten und " +
        "Gerätearten sind darin aufgegangen, deine Geräte und ihr Verlauf sind noch da.",
    ),
    absatz("„Wartung starten“ steht jetzt in der Übersicht und in der Akte. Ohne QR-Code geht es auch über die kurze Adresse in der Akte."),
  ],
};

export default notiz;
