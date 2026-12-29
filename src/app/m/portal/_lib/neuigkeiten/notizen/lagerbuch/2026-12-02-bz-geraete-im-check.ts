// Stilregeln für Notizen: CLAUDE.md, Abschnitt „Release Notes".
import { absatz, type Releasenotiz } from "@/app/m/portal/_lib/neuigkeiten/typen";

const notiz: Releasenotiz = {
  modul: "lagerbuch",
  slug: "bz-geraete-im-check",
  datum: "2026-12-02",
  uhrzeit: "20:39",
  titel: "BZ-Geräte im Fahrzeug-Check",
  inhalt: [
    absatz(
      "BZ-Geräte stehen jetzt im Check beim Zählen in ihrem Fach, und du tippst nur vorhanden oder fehlt an. " +
        "Das Fach trägst du am BZ-Gerät unter Fach ein. Im Kurzcheck kommen BZ-Geräte wie anderes Material in " +
        "die Stichprobe, und ein fehlendes Gerät landet unter Mängel.",
    ),
  ],
};

export default notiz;
