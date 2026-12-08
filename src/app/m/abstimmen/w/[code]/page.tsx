import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getDb } from "../../_db/client";
import { leseWahlcode, wahlFuerCode } from "../../_lib/wahl/abfragen";
import { Rahmen, Zustand } from "../Rahmen";
import { BEENDET, BENUTZT, ENDZUSTAENDE, NICHT_BEGONNEN, UNBEKANNT, UNGUELTIG } from "../zustaende";
import s from "../stimmzettel.module.css";
import { Stimmzettel } from "./Stimmzettel";

/*
 * Der Stimmzettel hinter einem Wahlcode (QR oder Link). Keine Anmeldung: der Code ist die einzige
 * Berechtigung. Bewusst KEINE `loading.tsx` (Falle 23) — und kein `notFound()`: ein unbekannter Code bekommt
 * eine ruhige Seite statt der 404 der Suite und verrät dabei keine Wahl (`wahlFuerCode` liefert `null`).
 *
 * Der Code steht im Pfad. Damit er nicht über den Referrer an eine fremde Adresse wandert, sendet die Seite
 * keinen (`referrer: "no-referrer"`); nach der Abgabe ersetzt der Stimmzettel den Verlaufseintrag.
 */
export const metadata: Metadata = {
  title: "Geheime Wahl",
  referrer: "no-referrer",
  robots: { index: false, follow: false },
};

function zustand(titel: string, weg?: { href: string; text: string }) {
  return <Zustand titel={titel} text={ENDZUSTAENDE[titel]} weg={weg} />;
}

export default async function StimmzettelSeite({ params }: { params: Promise<{ code: string }> }) {
  const { code: roh } = await params;
  let getippt = roh;
  try {
    getippt = decodeURIComponent(roh);
  } catch {
    // Kaputte Prozentkodierung: dann eben roh — `leseWahlcode` lehnt es ab.
  }

  const kanonisch = leseWahlcode(getippt);
  if (!kanonisch) return zustand(UNBEKANNT, { href: "/w", text: "Code eingeben" });
  // Kleinbuchstaben, fehlende Bindestriche, O statt 0 … → die eine Schreibweise im Pfad.
  if (kanonisch !== getippt) redirect(`/w/${kanonisch}`);

  const wahl = await wahlFuerCode(getDb(), kanonisch);
  if (!wahl) return zustand(UNBEKANNT, { href: "/w", text: "Code eingeben" });
  // Reihenfolge wie in `stimmeAbgeben`: Zustand der Wahl vor dem Zustand des Codes.
  if (wahl.status === "entwurf" || !wahl.oeffentlicherSchluessel) {
    return zustand(NICHT_BEGONNEN, { href: `/w/${kanonisch}`, text: "Neu laden" });
  }
  if (wahl.status !== "offen") return zustand(BEENDET);
  if (wahl.codeStatus === "ungueltig") return zustand(UNGUELTIG);
  if (wahl.codeStatus === "benutzt") return zustand(BENUTZT);

  return (
    <Rahmen kicker="Geheime Wahl" titel={wahl.titel}>
      {wahl.beschreibung && <p className={s.beschreibung}>{wahl.beschreibung}</p>}
      <noscript>
        <p className={s.meldung}>Zum Abstimmen braucht diese Seite JavaScript — deine Stimme wird im Browser verschlüsselt.</p>
      </noscript>
      <Stimmzettel
        code={kanonisch}
        wahlId={wahl.wahlId}
        art={wahl.art}
        plaetze={wahl.plaetze}
        kandidaten={wahl.kandidaten}
        oeffentlicherSchluessel={wahl.oeffentlicherSchluessel}
      />
    </Rahmen>
  );
}
