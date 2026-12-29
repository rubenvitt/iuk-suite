// Stilregeln für Notizen: CLAUDE.md, Abschnitt „Release Notes".
import { absatz, type Releasenotiz } from "@/app/m/portal/_lib/neuigkeiten/typen";

const notiz: Releasenotiz = {
  modul: "lagerbuch",
  slug: "geraete-im-kurzcheck",
  datum: "2026-12-07",
  uhrzeit: "22:02",
  titel: "Geräte im Kurzcheck im Wechsel",
  inhalt: [
    absatz(
      "Der Kurzcheck prüft jetzt nicht mehr alle Geräte, sondern die mit „Im Kurzcheck jedes Mal prüfen“ und vier " +
        "weitere im Wechsel; bei jedem Gerät steht, warum es heute dran ist. Mit „Gerät scannen“ kannst du die " +
        "Nummer prüfen. Gehört das Gerät zu einer anderen Einheit, meldet der Check es als falsches Gerät.",
    ),
  ],
};

export default notiz;
