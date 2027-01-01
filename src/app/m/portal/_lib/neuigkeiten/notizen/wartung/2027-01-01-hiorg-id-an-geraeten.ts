// Stilregeln für Notizen: CLAUDE.md, Abschnitt „Release Notes".
import { absatz, type Releasenotiz } from "@/app/m/portal/_lib/neuigkeiten/typen";

const notiz: Releasenotiz = {
  modul: "wartung",
  slug: "hiorg-id-an-geraeten",
  datum: "2027-01-01",
  uhrzeit: "23:00",
  titel: "HiOrg-ID an Geräten",
  inhalt: [
    absatz(
      "Geräte haben jetzt ein Feld HiOrg-ID, in der Gerätewartung und im Lagerbuch, auch BZ-Geräte. " +
        "Du kannst die Nummer beim Anlegen oder später eintragen, und die Suche findet das Gerät darüber. " +
        "Kommt ein Gerät aus dem Lagerbuch, trägst du die Nummer dort ein.",
    ),
  ],
};

export default notiz;
