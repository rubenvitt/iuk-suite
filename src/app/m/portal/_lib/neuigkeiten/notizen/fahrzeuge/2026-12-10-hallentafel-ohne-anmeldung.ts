// Stilregeln für Notizen: CLAUDE.md, Abschnitt „Release Notes".
import { absatz, type Releasenotiz } from "@/app/m/portal/_lib/neuigkeiten/typen";

const notiz: Releasenotiz = {
  modul: "fahrzeuge",
  slug: "hallentafel-ohne-anmeldung",
  datum: "2026-12-10",
  uhrzeit: "21:03",
  titel: "Hallentafel ohne Anmeldung",
  inhalt: [
    absatz(
      "Der Bildschirm in der Fahrzeughalle braucht kein Konto mehr. Unter Fahrzeugtafel legst du mit Verwaltungsrecht bei Hallentafel ohne Anmeldung einen Link an und öffnest ihn dort; er gilt, bis du ihn widerrufst. " +
        "Erreicht die Tafel den Server nicht, sagt sie das oben und versucht es weiter.",
    ),
  ],
};

export default notiz;
