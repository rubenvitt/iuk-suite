// Stilregeln für Notizen: CLAUDE.md, Abschnitt „Release Notes".
import { absatz, type Releasenotiz } from "@/app/m/portal/_lib/neuigkeiten/typen";

const notiz: Releasenotiz = {
  modul: "lagerbuch",
  slug: "entnahme-aus-bund-lager",
  datum: "2026-12-10",
  uhrzeit: "07:57",
  titel: "Entnahme aus dem Bund-Lager",
  inhalt: [
    absatz(
      "Wenn du die Karte am Bund-Lager oder an einem seiner Schränke gescannt hast, bucht die Entnahme jetzt aus dem Bund-Lager. " +
        "Ohne Karte am Regal nimmt sie aus dem Lager, das die gewählte Einheit versorgt. " +
        "Über der Menge steht, aus welchem Lager gebucht wird.",
    ),
  ],
};

export default notiz;
