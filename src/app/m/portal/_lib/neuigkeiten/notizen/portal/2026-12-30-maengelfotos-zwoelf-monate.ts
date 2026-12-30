// Stilregeln für Notizen: CLAUDE.md, Abschnitt „Release Notes".
import { absatz, type Releasenotiz } from "@/app/m/portal/_lib/neuigkeiten/typen";

const notiz: Releasenotiz = {
  modul: "portal",
  slug: "maengelfotos-zwoelf-monate",
  datum: "2026-12-30",
  uhrzeit: "18:00",
  titel: "Fotos erledigter Mängel bleiben zwölf Monate",
  inhalt: [
    absatz(
      "Fotos zu erledigten Mängeln im Lagerbuch, bei den Fahrzeugen und in der Gerätewartung werden nach zwölf Monaten gelöscht. " +
        "Die Meldung selbst bleibt stehen. Brauchst du ein Foto länger, sichere es vorher.",
    ),
  ],
};

export default notiz;
