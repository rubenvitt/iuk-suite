// Stilregeln für Notizen: CLAUDE.md, Abschnitt „Release Notes".
// Zielgruppe: Zugangs- und Admin-Gruppe der Kommunikationspläne (switcherGroupSources: ["access", "admin"]).
import { absatz, type Releasenotiz } from "@/app/m/portal/_lib/neuigkeiten/typen";

const notiz: Releasenotiz = {
  modul: "kommplan",
  slug: "druckauswahl",
  datum: "2026-12-21",
  uhrzeit: "16:13",
  titel: "Stellen beim Drucken weglassen",
  inhalt: [
    absatz(
      "In der Druckansicht eines Plans wählst du unter „Stellen für den Druck auswählen“ Stellen ab, die nicht gedruckt werden sollen. " +
        "Alles unter einer abgewählten Stelle bleibt ebenfalls weg, die Blätter teilen sich neu auf. " +
        "Der Plan selbst ändert sich dabei nicht.",
    ),
  ],
};

export default notiz;
