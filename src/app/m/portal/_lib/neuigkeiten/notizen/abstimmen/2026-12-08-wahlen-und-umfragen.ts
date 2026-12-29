// Stilregeln für Notizen: CLAUDE.md, Abschnitt „Release Notes".
import { absatz, type Releasenotiz } from "@/app/m/portal/_lib/neuigkeiten/typen";

const notiz: Releasenotiz = {
  modul: "abstimmen",
  slug: "wahlen-und-umfragen",
  datum: "2026-12-08",
  uhrzeit: "17:56",
  titel: "Geheime Wahlen und Umfragen in der App Abstimmen",
  inhalt: [
    absatz(
      "In der neuen App Abstimmen legst du unter Wahlen eine geheime Wahl an, gibst die Wahlcodes als Zettel oder Link aus und zählst nach dem Schließen mit deinem Auszählschlüssel aus. Unter Umfragen baust du eine anonyme Umfrage, teilst sie per Link oder QR-Code und siehst die Auswertung.",
    ),
  ],
};

export default notiz;
