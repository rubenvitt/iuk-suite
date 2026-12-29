// Stilregeln für Notizen: CLAUDE.md, Abschnitt „Release Notes".
import { absatz, type Releasenotiz } from "@/app/m/portal/_lib/neuigkeiten/typen";

const notiz: Releasenotiz = {
  modul: "lagerbuch",
  slug: "fahrzeug-im-check",
  datum: "2026-12-07",
  uhrzeit: "21:01",
  titel: "Das Fahrzeug selbst im Check",
  inhalt: [
    absatz(
      "Im Check eines Fahrzeugs kommt zum Schluss der Schritt „Fahrzeug“: Wasser, Öl, Licht, Kraftstoff, " +
        "Elektrik, Erste Hilfe und Reifen, beim Anhänger Licht, Kupplung und Reifen. Ein „Mangel“ landet bei den " +
        "Mängeln des Fahrzeugs, der Kilometerstand in der Fahrzeugakte.",
    ),
  ],
};

export default notiz;
