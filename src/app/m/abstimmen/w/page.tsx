import type { Metadata } from "next";
import { Wahlkabine } from "./Wahlkabine";

/*
 * Die Stimmabgabe: Link (`/w#<CODE>`, Code im Fragment) oder Code von Hand. Keine Anmeldung: der Code ist die
 * einzige Berechtigung. Diese Seite sieht ihn nie — er reist im Fragment und erreicht den Server nur im Rumpf der
 * Actions (`w/fragment.ts`), also in keinem Zugriffsprotokoll. Bewusst KEINE `loading.tsx` (Falle 23) und keine
 * Umleitung: alles Weitere entscheidet die `Wahlkabine` im Browser.
 */
export const metadata: Metadata = {
  title: "Geheime Wahl",
  referrer: "no-referrer",
  robots: { index: false, follow: false },
};

export default function WahlSeite() {
  return <Wahlkabine />;
}
