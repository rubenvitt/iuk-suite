// Stilregeln für Notizen: CLAUDE.md, Abschnitt „Release Notes".
import { absatz, type Releasenotiz } from "@/app/m/portal/_lib/neuigkeiten/typen";

const notiz: Releasenotiz = {
  modul: "fahrzeuge",
  slug: "reifengroesse",
  datum: "2026-12-28",
  uhrzeit: "20:42",
  titel: "Reifengröße je Reifensatz",
  inhalt: [
    absatz(
      "Zu jedem Reifensatz in der Fahrzeugakte kannst du jetzt die Reifengröße eintragen, zum Beispiel 235/65 R17. " +
        "Du findest das Feld im Dialog Reifensatz hinzufügen und beim Bearbeiten eines Satzes.",
    ),
  ],
};

export default notiz;
