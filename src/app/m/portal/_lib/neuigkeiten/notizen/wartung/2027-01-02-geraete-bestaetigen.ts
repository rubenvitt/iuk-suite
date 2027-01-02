// Stilregeln für Notizen: CLAUDE.md, Abschnitt „Release Notes".
import { absatz, type Releasenotiz } from "@/app/m/portal/_lib/neuigkeiten/typen";

const notiz: Releasenotiz = {
  modul: "wartung",
  slug: "geraete-bestaetigen",
  datum: "2027-01-02",
  uhrzeit: "15:05",
  titel: "Geräte aus dem Lagerbuch bestätigen",
  inhalt: [
    absatz(
      "Neue Geräte aus dem Lagerbuch warten jetzt oben in der Übersicht und unter Geräte, auch Medizingeräte. " +
        "Über „Bestätigen“ wählst du Gruppe und Wartungsplan und trägst Hersteller, Typ und Seriennummer nach. " +
        "Bis dahin erinnert das Lagerbuch weiter an MTK und Ablaufdatum.",
    ),
  ],
};

export default notiz;
