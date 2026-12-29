// Stilregeln für Notizen: CLAUDE.md, Abschnitt „Release Notes".
import { absatz, type Releasenotiz } from "@/app/m/portal/_lib/neuigkeiten/typen";

const notiz: Releasenotiz = {
  modul: "lagerbuch",
  slug: "zaehlstand-eine-leiste",
  datum: "2026-12-03",
  uhrzeit: "08:23",
  titel: "Beim Zählen nur noch eine Leiste",
  inhalt: [
    absatz(
      "Im Schritt „Zählen“ zeigt dir unten eine Leiste, wie viel du noch zählen musst. " +
        "„Weiterzählen“ bringt dich zur nächsten Zeile, die noch fehlt. " +
        "„Weiter“ erscheint erst, wenn alles gezählt ist.",
    ),
  ],
};

export default notiz;
