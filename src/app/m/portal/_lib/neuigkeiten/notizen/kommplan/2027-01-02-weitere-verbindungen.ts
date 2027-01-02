// Stilregeln für Notizen: CLAUDE.md, Abschnitt „Release Notes".
// Zielgruppe: Zugangs- und Admin-Gruppe der Kommunikationspläne (switcherGroupSources: ["access", "admin"]).
import { absatz, type Releasenotiz } from "@/app/m/portal/_lib/neuigkeiten/typen";

const notiz: Releasenotiz = {
  modul: "kommplan",
  slug: "weitere-verbindungen",
  datum: "2027-01-02",
  uhrzeit: "16:00",
  titel: "Stellen quer durch den Plan verbinden",
  inhalt: [
    absatz(
      "Im Kommunikationsplan verbindest du eine Stelle jetzt mit jeder anderen, etwa einen Trupp direkt mit der Leitstelle: Stelle auswählen, „Bearbeiten“, „Weitere Verbindungen“. " +
        "Die Linie ist gestrichelt. Ist die Gegenstelle eingeklappt oder auf einem anderen Blatt, steht sie als Zeile auf der Karte.",
    ),
  ],
};

export default notiz;
