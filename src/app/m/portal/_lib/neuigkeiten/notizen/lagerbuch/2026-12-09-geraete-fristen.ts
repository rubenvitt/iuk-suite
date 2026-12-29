// Stilregeln für Notizen: CLAUDE.md, Abschnitt „Release Notes".
import { absatz, type Releasenotiz } from "@/app/m/portal/_lib/neuigkeiten/typen";

const notiz: Releasenotiz = {
  modul: "lagerbuch",
  slug: "geraete-fristen",
  datum: "2026-12-09",
  uhrzeit: "23:19",
  titel: "Gerätefristen unter Was steht an",
  inhalt: [
    absatz(
      "Unter Was steht an siehst du jetzt auch Geräte, deren MTK oder Ablaufdatum in den nächsten 30 Tagen fällig " +
        "oder schon vorbei ist, etwa den Erste-Hilfe-Kasten. Soll das nicht aufs Telefon, wählst du dort Gerät ab.",
    ),
  ],
};

export default notiz;
