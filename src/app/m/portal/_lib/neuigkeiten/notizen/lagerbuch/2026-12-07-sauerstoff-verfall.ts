// Stilregeln für Notizen: CLAUDE.md, Abschnitt „Release Notes".
import { absatz, type Releasenotiz } from "@/app/m/portal/_lib/neuigkeiten/typen";

const notiz: Releasenotiz = {
  modul: "lagerbuch",
  slug: "sauerstoff-verfall",
  datum: "2026-12-07",
  uhrzeit: "22:26",
  titel: "Verfall der Sauerstoffflaschen",
  inhalt: [
    absatz(
      "Im Check zeigt jede Sauerstoffflasche ihren Verfall: rot, wenn sie abgelaufen ist, gelb, wenn es bald so " +
        "weit ist. Nach einem Tausch tippst du „Flasche getauscht“ und trägst den Verfall der neuen Flasche ein. " +
        "Bleibt eine abgelaufene drin, meldet der Check einen Mangel.",
    ),
  ],
};

export default notiz;
