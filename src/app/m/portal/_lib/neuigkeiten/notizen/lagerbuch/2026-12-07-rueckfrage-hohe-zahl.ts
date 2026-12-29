// Stilregeln für Notizen: CLAUDE.md, Abschnitt „Release Notes".
import { absatz, type Releasenotiz } from "@/app/m/portal/_lib/neuigkeiten/typen";

const notiz: Releasenotiz = {
  modul: "lagerbuch",
  slug: "rueckfrage-hohe-zahl",
  datum: "2026-12-07",
  uhrzeit: "19:18",
  titel: "Rückfrage bei sehr hoher Zahl",
  inhalt: [
    absatz(
      "Tippst du im Check eine Zahl ein, die weit über dem liegt, was in das Fach gehört, fragt die App gleich " +
        "unter dem Feld nach, etwa „50 Stk.? Das ist viel mehr als erwartet.“ Korrigiere die Zahl oder tippe auf " +
        "„Stimmt so“.",
    ),
  ],
};

export default notiz;
