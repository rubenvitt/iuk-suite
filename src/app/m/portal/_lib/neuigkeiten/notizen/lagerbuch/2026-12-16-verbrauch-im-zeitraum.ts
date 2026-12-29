// Stilregeln für Notizen: CLAUDE.md, Abschnitt „Release Notes".
import { absatz, type Releasenotiz } from "@/app/m/portal/_lib/neuigkeiten/typen";

const notiz: Releasenotiz = {
  modul: "lagerbuch",
  slug: "verbrauch-im-zeitraum",
  datum: "2026-12-16",
  uhrzeit: "10:45",
  titel: "Verbrauch nach einem Einsatz",
  inhalt: [
    absatz(
      "Unter „Verbrauch“ wählst du einen Ort und die Tage, etwa den Einsatz und den Check danach. " +
        "Du siehst je Artikel, was dort im Check gefehlt hat oder am Regal entnommen wurde, mit Packungen, und lädst die Liste als Excel herunter.",
    ),
  ],
};

export default notiz;
