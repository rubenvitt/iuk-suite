// Stilregeln für Notizen: CLAUDE.md, Abschnitt „Release Notes".
import { absatz, type Releasenotiz } from "@/app/m/portal/_lib/neuigkeiten/typen";

const notiz: Releasenotiz = {
  modul: "lagerbuch",
  slug: "nachfuellen-je-zeile",
  datum: "2026-11-29",
  uhrzeit: "21:13",
  titel: "Nachfüllen Zeile für Zeile",
  inhalt: [
    absatz(
      "Im Check gibt es beim Nachfüllen den Knopf „Alles geholt“ nicht mehr: du trägst bei jeder Zeile ein, " +
        "wie viel du geholt hast. Der Schritt ist jetzt in zwei nummerierte Abschnitte geteilt, erst " +
        "„Aus dem Handlager aufs Fahrzeug legen“, dann „Zu viel an Bord“.",
    ),
  ],
};

export default notiz;
