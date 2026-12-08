import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getDb } from "../../_db/client";
import { oeffentlichesErgebnis } from "../../_lib/wahl/abfragen";
import { ergebnisAnzeige } from "../../_lib/wahl/ergebnisAnzeige";
import { ErgebnisKarte } from "../../_ui/wahl/ErgebnisKarte";
import { Teilen } from "../../_ui/wahl/Teilen";
import { Rahmen } from "../../w/Rahmen";

/*
 * DER ÖFFENTLICHE ERGEBNISLINK (`/ergebnis/<geheimnis>`, Spec Teil 1: „gleiche Optik, nur nach Schluss“).
 * Nur wenn die Wahl ausgezählt UND der Schalter in der Verwaltung an ist — sonst ein echtes 404, darum ohne
 * `loading.tsx` (Falle 23). Das Zeichen im Pfad ist ein eigenes Geheimnis (`ergebnisZeichen`), nicht das des Beamers.
 */
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Ergebnis",
  referrer: "no-referrer",
  robots: { index: false, follow: false },
};

export default async function OeffentlichesErgebnisSeite({ params }: { params: Promise<{ geheimnis: string }> }) {
  const { geheimnis } = await params;
  const sicht = await oeffentlichesErgebnis(getDb(), geheimnis);
  if (!sicht) notFound();
  const anzeige = ergebnisAnzeige(sicht.wahl, sicht.ergebnis);
  return (
    <Rahmen kicker="Ergebnis der Wahl" titel={anzeige.titel}>
      <div style={{ display: "flex", flexDirection: "column", gap: 32 }}>
        <ErgebnisKarte anzeige={anzeige} />
        <section aria-label="Als Bild teilen">
          <Teilen bild={`/ergebnis/${geheimnis}/bild.png`} titel={anzeige.titel} abgegeben={anzeige.abgegeben} flaeche="oeffentlich" />
        </section>
      </div>
    </Rahmen>
  );
}
