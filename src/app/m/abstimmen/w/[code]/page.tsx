import type { Metadata } from "next";
import { Weiter } from "./Weiter";

/*
 * ALTE LINKS `/w/<CODE>` (schon gedruckte Testzettel): nur noch eine Weiterleitung auf `/w#<CODE>`, im Browser.
 * Diese GET-Zeile nennt den Code noch einmal im Zugriffsprotokoll — hingenommen; alles danach (Stimmzettel
 * öffnen, Abgabe) geht an `/w` mit dem Code im Rumpf. Bewusst OHNE Datenbankzugriff, ohne Action und ohne
 * Routenparameter: die Seite weiß nichts über den Code, also verrät sie auch nichts. Keine Umleitung vom Server: der
 * Server kennt die Basis unter `/m/abstimmen` auf einem fremden Suite-Host nicht verlässlich, der Browser schon.
 */
export const metadata: Metadata = {
  title: "Geheime Wahl",
  referrer: "no-referrer",
  robots: { index: false, follow: false },
};

export default function AlterStimmzettelLink() {
  return <Weiter />;
}
