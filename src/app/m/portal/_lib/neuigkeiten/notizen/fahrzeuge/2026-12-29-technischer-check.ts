// Stilregeln für Notizen: CLAUDE.md, Abschnitt „Release Notes".
import { absatz, type Releasenotiz } from "@/app/m/portal/_lib/neuigkeiten/typen";

const notiz: Releasenotiz = {
  modul: "fahrzeuge",
  slug: "technischer-check",
  datum: "2026-12-29",
  uhrzeit: "10:07",
  titel: "Technischer Check am Fahrzeug",
  inhalt: [
    absatz(
      "Mit Technischen Check starten in der Akte prüfst du ein Fahrzeug am Telefon: Kilometerstand, jeden Prüfpunkt und neue Mängel mit Fotos. " +
        "Bekannte Mängel stehen gleich am passenden Punkt, und mit Mangel melden und Fahrzeug sperren ist das Fahrzeug sofort nicht einsatzbereit.",
    ),
  ],
};

export default notiz;
