// Stilregeln für Notizen: CLAUDE.md, Abschnitt „Release Notes".
import { absatz, type Releasenotiz } from "@/app/m/portal/_lib/neuigkeiten/typen";

const notiz: Releasenotiz = {
  modul: "wartung",
  slug: "geraete-aus-dem-lagerbuch",
  datum: "2026-12-14",
  uhrzeit: "20:26",
  titel: "Geräte aus dem Lagerbuch",
  inhalt: [
    absatz(
      "Medizingeräte aus dem Lagerbuch stehen jetzt von selbst unter Geräte, in der Gruppe Sanität mit der MTK als Prüfung. " +
        "Andere Geräte holst du über „Aus dem Lagerbuch“ dazu. Name, Fahrzeug und Fach kommen aus dem Lagerbuch, " +
        "und für Trinkwasserschläuche gibt es die Prüfung Desinfektion.",
    ),
  ],
};

export default notiz;
