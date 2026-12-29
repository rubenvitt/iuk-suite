// Stilregeln für Notizen: CLAUDE.md, Abschnitt „Release Notes".
import { absatz, type Releasenotiz } from "@/app/m/portal/_lib/neuigkeiten/typen";

const notiz: Releasenotiz = {
  modul: "lagerbuch",
  slug: "fahrzeug-technisch-pruefen",
  datum: "2026-12-29",
  uhrzeit: "10:07",
  titel: "Fahrzeug technisch prüfen",
  inhalt: [
    absatz(
      "Nach dem QR-Code am Fahrzeug startest du den Kurz-Check mit einem Tipp; daneben stehen Mangel melden, Technik prüfen und unter Mehr der Voll-Check. " +
        "Der Schritt „Fahrzeug“ im Check ist weggefallen; der Erste-Hilfe-Kasten steht mit seinem Ablaufdatum im Schritt „Geräte“.",
    ),
  ],
};

export default notiz;
