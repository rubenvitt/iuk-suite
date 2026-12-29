// Stilregeln für Notizen: CLAUDE.md, Abschnitt „Release Notes".
import { absatz, type Releasenotiz } from "@/app/m/portal/_lib/neuigkeiten/typen";

const notiz: Releasenotiz = {
  modul: "lagerbuch",
  slug: "ablaufdatum-erste-hilfe-kasten",
  datum: "2026-12-08",
  uhrzeit: "10:20",
  titel: "Ablaufdatum am Erste-Hilfe-Kasten",
  inhalt: [
    absatz(
      "Im Schritt „Fahrzeug“ steht am Erste-Hilfe-Kasten jetzt, bis wann er gilt; den Monat vom Kasten trägst du dort ein " +
        "oder korrigierst ihn. Ein abgelaufener Kasten wird als Mangel gemeldet. Das Feld erscheint, wenn der Kasten unter " +
        "Verwaltung → Geräte als „Objekt“ am Fahrzeug angelegt ist.",
    ),
  ],
};

export default notiz;
